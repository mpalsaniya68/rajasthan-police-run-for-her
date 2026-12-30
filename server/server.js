import http from "http";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { pipeline } from "stream/promises";
import { fileURLToPath } from "url";
import { handleApiRequest } from "./apiRouter.js";
import { initDatabase, getDbStatus } from "./db.js";
import { flushTimingQueue } from "./timingQueue.js";
import { selectResponseEncoding } from "./security.js";
import { dispatchOutboxMessage } from "./notifications.js";
import { startSmsOutboxWorker, stopSmsOutboxWorker } from "./smsOutbox.js";
import { drainActiveBroadcasts, signalBroadcastShutdown } from "./routes/broadcastAndVolunteerRoutes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const distDir = path.resolve(projectRoot, "dist");

const PORT = Number(process.env.PORT) || 3030;
const HOST = process.env.HOST || "0.0.0.0";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".pdf": "application/pdf"
};

/**
 * Static file server for production build (dist directory)
 */
function serveStaticFile(req, res, pathname) {
  let safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  if (safePath === "/" || safePath === "") {
    safePath = "/index.html";
  }

  let filePath = path.resolve(distDir, "." + safePath);

  // Security: Prevent Path / Directory Traversal attacks outside dist directory
  const relPath = path.relative(distDir, filePath);
  if (relPath.startsWith("..") || path.isAbsolute(relPath)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403: Forbidden");
    return;
  }

  // If file doesn't exist, fallback to dist/index.html (SPA client-side routing)
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, "index.html");
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404: Not Found. Please run 'npm run build' first.");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const isCompressible = [".html", ".js", ".mjs", ".css", ".json", ".svg"].includes(ext);
  const encoding = selectResponseEncoding(req.headers["accept-encoding"], isCompressible ? ["br", "gzip"] : []);
  if (encoding === false) {
    res.writeHead(406, {
      "Content-Type": "text/plain; charset=utf-8",
      "Vary": "Accept-Encoding"
    });
    if ((req.method || "GET").toUpperCase() === "HEAD") {
      res.end();
    } else {
      res.end("406 Not Acceptable");
    }
    return;
  }

  const stat = fs.statSync(filePath);
  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}-${encoding || "raw"}"`;
  const headers = {
    "Content-Type": contentType,
    "ETag": etag,
    "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; require-trusted-types-for 'script'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-XSS-Protection": "1; mode=block",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
    ...(isCompressible ? { "Vary": "Accept-Encoding" } : {}),
    ...(encoding ? { "Content-Encoding": encoding } : {})
  };

  const ifNoneMatch = req.headers["if-none-match"];
  if (ifNoneMatch && ifNoneMatch.split(",").map((s) => s.trim()).includes(etag)) {
    res.writeHead(304, headers);
    res.end();
    return;
  }

  res.writeHead(200, headers);
  if ((req.method || "GET").toUpperCase() === "HEAD") {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  const cleanupStreamErr = (err) => {
    if (err && err.code !== "ERR_STREAM_PREMATURE_CLOSE") {
      console.warn("[Static Stream Error]:", err.message);
    }
    if (!res.destroyed) res.destroy();
  };
  if (encoding === "br") {
    pipeline(stream, zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }), res).catch(cleanupStreamErr);
  } else if (encoding === "gzip") {
    pipeline(stream, zlib.createGzip({ level: 6 }), res).catch(cleanupStreamErr);
  } else {
    pipeline(stream, res).catch(cleanupStreamErr);
  }
}

let retryTimeout = null;
let isRetrying = false;

/**
 * Schedule bounded, serialized retries for database initialization
 */
function scheduleDatabaseRetries(maxRetries = 10, initialDelayMs = 2000) {
  let attempt = 0;

  const runRetry = () => {
    if (isRetrying) return;
    const { isInitialized } = getDbStatus();
    if (isInitialized) return;

    if (attempt >= maxRetries) {
      console.warn(`[DB Retries]: Reached maximum database initialization retry attempts (${maxRetries}). Halting automatic retries.`);
      return;
    }

    attempt += 1;
    const delay = Math.min(initialDelayMs * Math.pow(1.5, attempt - 1), 30000);

    retryTimeout = setTimeout(async () => {
      isRetrying = true;
      try {
        console.log(`[DB Retry ${attempt}/${maxRetries}]: Attempting database initialization...`);
        await initDatabase();
        console.log(`[DB Retry Success]: Database initialized successfully on attempt ${attempt}. Service readiness recovered.`);
      } catch (err) {
        console.warn(`[DB Retry Notice ${attempt}/${maxRetries}]: ${err.message}`);
        isRetrying = false;
        runRetry();
        return;
      }
      isRetrying = false;
    }, delay);
  };

  runRetry();
}

/**
 * Main Standalone Production HTTP Server
 */
async function startServer() {
  // Check if frontend production bundle is built
  if (!fs.existsSync(distDir)) {
    console.warn(`\n⚠️  [DEPLOYMENT NOTICE]: 'dist/' folder was not found at ${distDir}.\n    Please ensure 'npm run build' is executed before 'npm start'.\n`);
  }

  // 1. Initialize Edge / MySQL Database schema & connection
  try {
    await initDatabase();
  } catch (dbErr) {
    console.warn(`[DB Notice]: Initial database initialization failed: ${dbErr.message}`);
    scheduleDatabaseRetries();
  }

  // 2. Create HTTP Server
  const server = http.createServer((req, res) => {
    const method = (req.method || "GET").toUpperCase();
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || "/", "http://localhost");
    } catch {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ success: false, error: "Invalid request URL" }));
      return;
    }
    const pathname = parsedUrl.pathname;

    // Public lightweight health probe for Load Balancers & Uptime Monitors (GET/HEAD)
    if ((pathname === "/ping" || pathname === "/api/ping") && (method === "GET" || method === "HEAD")) {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "X-Content-Type-Options": "nosniff"
      });
      res.end(method === "HEAD" ? undefined : JSON.stringify({ ok: true, service: "rajpol-marathon-2027" }));
      return;
    }

    // Security: Block unnecessary/dangerous HTTP methods (OPTIONS, TRACE, TRACK, DEBUG, etc.)
    const isApiPath = pathname.startsWith("/api") || pathname === "/health";
    const allowedMethods = isApiPath ? ["GET", "POST", "PUT", "DELETE"] : ["GET", "HEAD"];
    if (!allowedMethods.includes(method)) {
      res.writeHead(405, {
        "Content-Type": isApiPath ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
        "Allow": allowedMethods.join(", "),
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
        "Cache-Control": "no-store, no-cache, must-revalidate"
      });
      res.end(isApiPath ? JSON.stringify({ success: false, error: "405 Method Not Allowed" }) : "405 Method Not Allowed");
      return;
    }

    // Route /api/* and /health requests to Centralized API Router
    if (isApiPath) {
      handleApiRequest(req, res);
      return;
    }

    // Serve Frontend Assets & SPA Routes
    serveStaticFile(req, res, pathname);
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(`\n❌ [PORT CONFLICT]: Port ${PORT} is already in use by another running process.`);
      console.error(`   To free port ${PORT} on Linux, run:\n     fuser -k ${PORT}/tcp\n   or:\n     kill -9 $(lsof -t -i:${PORT})\n`);
    } else {
      console.error("\n❌ [HTTP Server Error]:", err);
    }
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    startSmsOutboxWorker(dispatchOutboxMessage);
    console.log(`
╔════════════════════════════════════════════════════════════════════════╗
║  🏛️  RAJASTHAN POLICE MARATHON 2027 - PRODUCTION SERVER ONLINE          ║
╚════════════════════════════════════════════════════════════════════════╝
  ► Portal URL:      http://localhost:${PORT}
  ► API Endpoints:   http://localhost:${PORT}/api/health
  ► Environment:     Production Standalone Node.js
  ► Security:        OWASP Compliant, Rate-Limited, PII Masked
  ► Concurrency:     Optimized for 4,00,000+ Participants
──────────────────────────────────────────────────────────────────────────
`);
  });

  // Graceful shutdown
  const shutdown = () => {
    signalBroadcastShutdown();
    if (retryTimeout) {
      clearTimeout(retryTimeout);
      retryTimeout = null;
    }
    console.log("\n[Server] Shutting down Rajasthan Police Marathon Server gracefully...");
    server.close(async () => {
      try {
        const flushed = await flushTimingQueue();
        if (flushed?.flushed > 0) {
          console.log(`[TimingQueue] Flushed ${flushed.flushed} buffered timing scans before exit.`);
        }
      } catch (err) {
        console.error("[TimingQueue] Error flushing on shutdown:", err.message);
      }
      try {
        await drainActiveBroadcasts();
      } catch (err) {
        console.error("[Broadcast] Error draining on shutdown:", err.message);
      }
      try {
        await stopSmsOutboxWorker();
      } catch (err) {
        console.error("[SMS Outbox] Error draining on shutdown:", err.message);
      }
      console.log("[Server] Closed all active connections. Safe exit.");
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startServer().catch((err) => {
  console.error("[Fatal Server Error]:", err);
  process.exit(1);
});
