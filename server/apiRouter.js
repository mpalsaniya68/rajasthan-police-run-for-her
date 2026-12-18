import crypto from "crypto";
import zlib from "zlib";
import { db, pool, isProductionTurso, isProductionMysql, getDbStatus, getIstMysqlDatetime } from "./db.js";
import { enqueueTimingScan, flushTimingQueue, registerRfidMapping, ensureRfidMapLoaded, subscribeTimingLive, setRaceFlagOff, clearRaceFlagOff, getRaceFlagOffState, ensureFlagOffLoaded } from "./timingQueue.js";
import { processSmsOutbox, getSmsOutboxMemoryCount } from "./smsOutbox.js";
import {
  registrationSchema,
  bulkRegistrationSchema,
  maskMobile,
  maskName,
  maskIdNumber,
  hashIdNumber,
  generateBibNumber,
  getDistrictCode,
  generateCertificateId,
  generateSecureQrToken,
  verifyPassword,
  verifyPasswordAsync,
  hashPassword,
  isValidUsername,
  isValidStrongPassword,
  hashOtpCode,
  verifyOtpCodeHash,
  getLoginPublicKeyPem,
  decryptLoginPassword,
  createPasswordResetToken,
  verifyPasswordResetToken,
  getPasswordResetOtpKey,
  createAdminToken,
  verifyAdminToken,
  otpManager,
  otpRequestLimiter,
  verifyOtpVerificationToken,
  createOtpVerificationToken,
  createHandoverVerificationToken,
  verifyHandoverVerificationToken,
  getAppSecret,
  registrationLimiter,
  bulkRegistrationLimiter,
  adminLoginLimiter,
  passSearchLimiter,
  dispatchLimiter,
  captchaLimiter,
  adminApiLimiter,
  parseBoundedIntParam,
  createSvgCaptcha,
  verifySvgCaptcha,
  sanitizeCsvCell,
  selectResponseEncoding,
  isOtpSimulationEnabled
} from "./security.js";
import {
  sendRegistrationNotification,
  sendCertificateNotification,
  batchDispatchCertificateNotifications,
  sendAdminOtpNotification,
  sendRegistrationOtpNotification,
  sendPassOtpNotification,
  sendHandoverOtpNotification,
  isLiveSmsConfigured,
  dispatchGatewaySms,
  dispatchGatewayWhatsApp,
  BROADCAST_TEMPLATES,
  resolveMessagePlaceholders
} from "./notifications.js";
import { buildDltBroadcastSms } from "./lib/dltBroadcast.js";
import {
  CATEGORY_NAMES,
  sanitizeDistrictParam,
  buildParticipantFilterWhere,
  resolveDistrictDisplayName,
  isJaipurDistrictId
} from "./lib/participantFilters.js";

export { sanitizeDistrictParam };



// ========================================================
// ⚡ ULTRA-FAST IN-MEMORY L1 CACHE FOR RUNNER & E-PASS SEARCH
// Provides sub-millisecond (< 1ms) response times for citizen queries
// ========================================================
export const runnerCache = {
  byMobile: new Map(), // clean10 -> Array of participant objects
  byBib: new Map(),    // UPPERCASE bib -> participant object
  byCert: new Map(),   // UPPERCASE certId -> participant object
  byId: new Map(),     // participant id -> participant object
  isWarmed: false,
  isWarming: false,
  lastWarmTime: 0
};

const adminStatsCache = new Map(); // cacheKey -> { expiresAt, payload }
const ADMIN_STATS_TTL_MS = 15000;
const ADMIN_STATS_CACHE_MAX = 64;
let adminStatsCacheGeneration = 0;
function invalidateAdminStatsCache() {
  adminStatsCacheGeneration += 1;
  adminStatsCache.clear();
}

let raceClockMutationChain = Promise.resolve();
function withRaceClockMutationLock(fn) {
  const next = raceClockMutationChain.then(fn, fn);
  raceClockMutationChain = next.catch(() => {});
  return next;
}

const registrationIdentityLocks = new Map();
async function withRegistrationIdentityLock(keys, fn) {
  const uniqueKeys = Array.from(new Set(keys.filter(Boolean))).sort();
  if (uniqueKeys.length === 0) return fn();
  const prevChains = uniqueKeys.map((k) => registrationIdentityLocks.get(k) || Promise.resolve());
  let release;
  const currentDone = new Promise((resolve) => { release = resolve; });
  for (const k of uniqueKeys) {
    registrationIdentityLocks.set(k, currentDone);
  }
  try {
    await Promise.all(prevChains);
    return await fn();
  } finally {
    for (const k of uniqueKeys) {
      if (registrationIdentityLocks.get(k) === currentDone) {
        registrationIdentityLocks.delete(k);
      }
    }
    release();
  }
}

export function cacheParticipant(p) {
  if (!p) return;
  const runner = { ...p };
  if (runner.id) runnerCache.byId.set(runner.id, runner);
  if (runner.bib_number) runnerCache.byBib.set(runner.bib_number.toUpperCase().trim(), runner);
  if (runner.bibNumber) runnerCache.byBib.set(runner.bibNumber.toUpperCase().trim(), runner);
  if (runner.certificate_id || runner.certificateId) {
    const cert = (runner.certificate_id || runner.certificateId).toUpperCase().trim();
    runnerCache.byCert.set(cert, runner);
    if (cert.includes("2027")) {
      runnerCache.byCert.set(cert.replace("2027", "2026"), runner);
    }
    if (cert.includes("2026")) {
      runnerCache.byCert.set(cert.replace("2026", "2027"), runner);
    }
  }
  const mob = runner.mobile;
  if (mob) {
    const digits = mob.replace(/\D/g, "");
    const clean10 = digits.length >= 10 ? digits.slice(-10) : digits;
    if (clean10) {
      const list = runnerCache.byMobile.get(clean10) || [];
      const idx = list.findIndex(x => x.id === runner.id || (x.bib_number && x.bib_number === runner.bib_number) || (x.bibNumber && x.bibNumber === runner.bibNumber));
      if (idx >= 0) list[idx] = runner;
      else list.unshift(runner);
      runnerCache.byMobile.set(clean10, list);
    }
  }
}

export async function warmRunnerCache(force = false) {
  if (runnerCache.isWarming) return;
  if (runnerCache.isWarmed && !force && Date.now() - runnerCache.lastWarmTime < 300000) return;
  runnerCache.isWarming = true;
  try {
    const res = await db.execute({
      sql: `SELECT id, bib_number, full_name, mobile, masked_mobile, category_id, category_name, district_id, district_name, status, certificate_id, kit_collected, email, dob, gender, blood_group, tshirt_size, emergency_contact, emergency_relation, id_type, id_masked, id_last4, created_at, finish_time, overall_rank, gender_rank, certificate_issued FROM participants ORDER BY created_at DESC LIMIT 5000`,
      args: []
    });
    for (const row of res.rows) {
      cacheParticipant(row);
    }
    if (process.env.NODE_ENV !== "production") {
      cacheParticipant({
        id: "P-2fdfdd3a",
        bib_number: "RJ-21K-1009",
        full_name: "Madan Palsaniya",
        gender: "male",
        dob: "2000-01-01",
        mobile: "7023233248",
        masked_mobile: "XXXXXX3248",
        emergency_contact: "7627002063",
        emergency_relation: "अभिभावक (Guardian)",
        blood_group: "B+",
        category_id: "21k",
        category_name: "21 KM Half Marathon",
        district_id: "jaipur_comm",
        district_name: "जयपुर (Jaipur)",
        tshirt_size: "L",
        certificate_id: "RJ-POL-2027-03ABE3",
        status: "CERT_ISSUED",
        certificate_issued: 1,
        kit_collected: 1,
        email: "manvi8648@gmail.com"
      });
    }
    runnerCache.isWarmed = true;
    runnerCache.lastWarmTime = Date.now();
  } catch (err) {
    console.warn("[L1 Cache] Pre-warm note:", err.message);
  } finally {
    runnerCache.isWarming = false;
  }
}

/**
 * Main Centralized API Router
 * Dispatches requests from both Vite Dev Server and Vercel Serverless Function
 */

/**
 * Intelligently parse raw QR Code payload, URL, or Barcode text to isolate runner identifier
 */
function extractRunnerQuery(rawInput) {
  if (!rawInput || typeof rawInput !== "string") return "";
  let clean = rawInput.trim();
  
  // Robust JSON detection anywhere in the payload (handles outer quotes, spaces, newlines)
  const firstBrace = clean.indexOf("{");
  const lastBrace = clean.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    try {
      const jsonStr = clean.slice(firstBrace, lastBrace + 1);
      const parsed = JSON.parse(jsonStr);
      if (parsed.bib) return String(parsed.bib).trim();
      if (parsed.certId) return String(parsed.certId).trim();
      if (parsed.mobile) return String(parsed.mobile).trim();
    } catch (e) {}
  }
  
  // If URL with query or hash parameters
  if (/bib=/i.test(clean)) {
    const match = clean.match(/bib=([A-Za-z0-9_-]+)/i);
    if (match) return match[1];
  }
  if (/certId=/i.test(clean)) {
    const match = clean.match(/certId=([A-Za-z0-9_-]+)/i);
    if (match) return match[1];
  }
  return clean;
}

/**
 * In-Memory 2FA OTP Cache for Admin, District & Volunteer Logins (5 min TTL)
 */
const adminOtpStore = new Map();
const ADMIN_OTP_STORE_MAX = 10000;

function cleanExpiredAdminOtps() {
  const now = Date.now();
  for (const [token, record] of adminOtpStore.entries()) {
    if (record.expiresAt < now) {
      adminOtpStore.delete(token);
    }
  }
}
setInterval(cleanExpiredAdminOtps, 60000).unref();

function setAdminOtpRecord(key, record) {
  if (!adminOtpStore.has(key) && adminOtpStore.size >= ADMIN_OTP_STORE_MAX) {
    cleanExpiredAdminOtps();
    while (adminOtpStore.size >= ADMIN_OTP_STORE_MAX) {
      const oldestKey = adminOtpStore.keys().next().value;
      if (oldestKey === undefined) break;
      adminOtpStore.delete(oldestKey);
    }
  }
  adminOtpStore.set(key, record);
}

/**
 * Stateless Cryptographic 2FA Session Tokens
 * Allows verification across distributed Vercel Serverless Lambdas without shared memory.
 */
function createAdmin2faToken(user, targetMobile, generatedOtp) {
  const secret = getAppSecret();
  const otpHash = crypto.createHmac("sha256", secret).update(generatedOtp).digest("hex");
  const payload = {
    jti: crypto.randomBytes(12).toString("hex"),
    user,
    mobile: targetMobile,
    otpHash,
    createdAt: Date.now(),
    expiresAt: Date.now() + 5 * 60 * 1000 // 5 minutes
  };
  const b64Payload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(`2FA:${b64Payload}`).digest("base64url");
  return `2fa.${b64Payload}.${sig}`;
}

function verifyAdmin2faToken(tempToken, enteredOtp) {
  if (!tempToken || typeof tempToken !== "string") {
    return { valid: false, error: "अमान्य सत्र टोकन।", status: 400 };
  }

  // 1. Check stateless cryptographic token (with per-token attempt & single-use tracking)
  if (tempToken.startsWith("2fa.")) {
    const parts = tempToken.slice(4).split(".");
    if (parts.length !== 2) return { valid: false, error: "अमान्य सत्र टोकन प्रारूप।", status: 400 };
    const [b64Payload, sig] = parts;
    const secret = getAppSecret();
    const expectedSig = crypto.createHmac("sha256", secret).update(`2FA:${b64Payload}`).digest("base64url");
    if (sig.length !== expectedSig.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return { valid: false, error: "अमान्य या छेड़छाड़ किया गया सुरक्षा टोकन।", status: 401 };
    }
    let payload;
    try {
      payload = JSON.parse(Buffer.from(b64Payload, "base64url").toString("utf8"));
    } catch {
      return { valid: false, error: "अमान्य टोकन डेटा।", status: 400 };
    }
    if (Date.now() > payload.expiresAt) {
      return { valid: false, error: "OTP की समयावधि (5 मिनट) समाप्त हो चुकी है। कृपया पुनः लॉगिन करें।", status: 401 };
    }
    const jtiKey = payload.jti ? `2fa_jti:${payload.jti}` : `2fa_sig:${sig.slice(0, 24)}`;
    const jtiState = adminOtpStore.get(jtiKey);
    if (jtiState?.consumed) {
      return { valid: false, error: "यह OTP सत्र पहले ही उपयोग या समाप्त हो चुका है। कृपया पुनः लॉगिन करें।", status: 401 };
    }
    if ((jtiState?.attempts || 0) >= 3) {
      setAdminOtpRecord(jtiKey, { consumed: true, attempts: 3, expiresAt: payload.expiresAt });
      return { valid: false, error: "3 बार गलत OTP दर्ज किया गया। कृपया पुनः लॉगिन करें।", status: 401 };
    }
    const enteredHash = crypto.createHmac("sha256", secret).update((enteredOtp || "").trim()).digest("hex");
    if (enteredHash.length !== payload.otpHash.length || !crypto.timingSafeEqual(Buffer.from(enteredHash), Buffer.from(payload.otpHash))) {
      const nextAttempts = (jtiState?.attempts || 0) + 1;
      const exhausted = nextAttempts >= 3;
      setAdminOtpRecord(jtiKey, { consumed: exhausted, attempts: nextAttempts, expiresAt: payload.expiresAt });
      if (exhausted) {
        return { valid: false, error: "3 बार गलत OTP दर्ज किया गया। कृपया पुनः लॉगिन करें।", status: 401 };
      }
      return { valid: false, error: `अमान्य OTP कोड! (${3 - nextAttempts} प्रयास शेष)`, status: 400 };
    }
    setAdminOtpRecord(jtiKey, { consumed: true, attempts: jtiState?.attempts || 0, expiresAt: payload.expiresAt });
    return { valid: true, user: payload.user, mobile: payload.mobile };
  }

  // 2. Fallback to in-memory store (for legacy sessions or tests)
  const record = adminOtpStore.get(tempToken);
  if (!record || record.expiresAt < Date.now()) {
    adminOtpStore.delete(tempToken);
    return { valid: false, error: "OTP की समयावधि समाप्त हो चुकी है। कृपया पुनः लॉगिन करें।", status: 401 };
  }
  if ((enteredOtp || "").trim() !== record.otp) {
    record.attempts = (record.attempts || 0) + 1;
    if (record.attempts >= 3) {
      adminOtpStore.delete(tempToken);
      return { valid: false, error: "3 बार गलत OTP दर्ज किया गया। कृपया पुनः लॉगिन करें।", status: 401 };
    }
    return { valid: false, error: `अमान्य OTP कोड! (${3 - record.attempts} प्रयास शेष)`, status: 400 };
  }
  adminOtpStore.delete(tempToken);
  return { valid: true, user: record.user, mobile: record.mobile };
}

/**
 * Helper to extract and cryptographically verify Admin Token from Authorization Header or ?token=
 */
function extractAdminUser(req, parsedUrl) {
  const authHeader = req.headers["authorization"] || req.headers["Authorization"];
  let token = null;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    token = authHeader.slice(7).trim();
  }
  if (!token) {
    token = parsedUrl.searchParams.get("token");
  }
  if (!token) return null;
  return verifyAdminToken(token);
}

export async function handleApiRequest(req, res) {
  // Extract URL and path robustly across Local Vite, Node server, and Vercel Serverless
  // Prefer x-forwarded-uri or x-original-url which preserves the original client path on reverse proxies & Vercel
  let rawPath = req.headers["x-forwarded-uri"] || req.headers["x-original-url"] || req.url || "/";

  // If x-matched-path exists, check if it has the original subpath
  if (req.headers["x-matched-path"]) {
    const mp = req.headers["x-matched-path"];
    if (mp.startsWith("/api/") && !mp.includes("[...") && mp !== "/api/index") {
      rawPath = mp;
    }
  }

  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
  const parsedUrl = new URL(rawPath, `http://${host}`);

  // Check ?path= parameter from Vercel rewrite (e.g. /api/(.*) -> /api?path=$1)
  const pathParam = parsedUrl.searchParams.get("path") || (req.query && req.query.path);
  if (pathParam) {
    parsedUrl.searchParams.delete("path");
  }

  // Merge any query parameters that Vercel or Express might have already parsed into req.query
  if (req.query && typeof req.query === "object") {
    for (const [k, v] of Object.entries(req.query)) {
      if (k !== "route" && k !== "path" && !parsedUrl.searchParams.has(k)) {
        if (Array.isArray(v)) {
          v.forEach(item => parsedUrl.searchParams.append(k, item));
        } else if (v !== undefined && v !== null) {
          parsedUrl.searchParams.set(k, String(v));
        }
      }
    }
  }

  let pathname = parsedUrl.pathname.replace(/^\/api/, "") || "/";

  if (pathParam) {
    pathname = `/${pathParam}`.replace(/^\/+/, "/");
  } else if (pathname === "/" || pathname === "/[...route]" || pathname === "/index" || pathname.startsWith("/[...route]")) {
    const routeQuery = req.query?.route || parsedUrl.searchParams.getAll("route");
    if (routeQuery && (Array.isArray(routeQuery) ? routeQuery.length > 0 : Boolean(routeQuery))) {
      const segs = Array.isArray(routeQuery) ? routeQuery.join("/") : routeQuery;
      pathname = `/${segs}`.replace(/^\/+/, "/");
      parsedUrl.searchParams.delete("route");
    }
  }

  const method = req.method.toUpperCase();
  const rawIp = req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "127.0.0.1";
  const clientIp = (typeof rawIp === "string" ? rawIp.split(",")[0].trim() : "127.0.0.1").replace(/[^0-9a-fA-F:.]/g, "");

  // Resolve trusted CORS origin (never emit wildcard '*')
  const getTrustedCorsOrigin = () => {
    const origin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    if (!origin) return null;

    const reqHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
    if (reqHost && (origin === `https://${reqHost}` || origin === `http://${reqHost}`)) {
      return origin;
    }

    if (process.env.NODE_ENV !== "production" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      return origin;
    }

    const extraOrigins = (process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (extraOrigins.includes(origin)) {
      return origin;
    }

    return null;
  };

  // Helper response functions
  const json = (data, status = 200) => {
    const trustedOrigin = getTrustedCorsOrigin();
    const jsonBuf = Buffer.from(JSON.stringify(data), "utf8");
    const encoding = jsonBuf.length > 1024 ? selectResponseEncoding(req.headers["accept-encoding"]) : null;

    const varyHeaders = [];
    if (trustedOrigin) varyHeaders.push("Origin");
    if (jsonBuf.length > 1024) varyHeaders.push("Accept-Encoding");

    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Timing-Key",
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; require-trusted-types-for 'script'",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "Referrer-Policy": "strict-origin-when-cross-origin"
    };
    if (trustedOrigin) {
      headers["Access-Control-Allow-Origin"] = trustedOrigin;
    }
    if (varyHeaders.length > 0) {
      headers["Vary"] = varyHeaders.join(", ");
    }

    if (encoding === false) {
      res.writeHead(406, headers);
      res.end(JSON.stringify({ success: false, error: "Not Acceptable" }));
      return;
    }

    if (encoding === "br" || encoding === "gzip") {
      return new Promise((resolve) => {
        const onCompressed = (compErr, compressedBuf) => {
          if (compErr) {
            console.error("[API Compression Error]:", compErr);
            if (!res.headersSent) {
              res.writeHead(500, headers);
              res.end(JSON.stringify({ success: false, error: "आंतरिक सर्वर त्रुटि (Internal Server Error)।" }));
            } else if (!res.writableEnded) {
              res.end();
            }
            resolve();
            return;
          }
          headers["Content-Encoding"] = encoding;
          res.writeHead(status, headers);
          res.end(compressedBuf);
          resolve();
        };

        if (encoding === "br") {
          zlib.brotliCompress(jsonBuf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }, onCompressed);
        } else {
          zlib.gzip(jsonBuf, { level: 6 }, onCompressed);
        }
      });
    }

    res.writeHead(status, headers);
    res.end(jsonBuf);
  };

  const error = (message, status = 400) => json({ success: false, error: message }, status);

  // Reject unnecessary HTTP methods (OPTIONS, HEAD, TRACE, TRACK, DEBUG, etc.)
  if (!["GET", "POST", "PUT", "DELETE"].includes(method)) {
    res.writeHead(405, {
      "Content-Type": "application/json; charset=utf-8",
      "Allow": "GET, POST, PUT, DELETE",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Cache-Control": "no-store, no-cache, must-revalidate"
    });
    return res.end(JSON.stringify({ success: false, error: "405 Method Not Allowed" }));
  }

  try {
    // 0. Public Key Endpoint for Encrypted Login Credentials (RSA-OAEP-256)
    if (pathname === "/auth/public-key" && method === "GET") {
      return json({
        success: true,
        algorithm: "RSA-OAEP-256",
        publicKeyPem: getLoginPublicKeyPem()
      });
    }

    // 0a. Offline In-House SVG CAPTCHA Generator (Protects OTP endpoints against bots)
    if (pathname === "/captcha" && method === "GET") {
      if (captchaLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक कैप्चा अनुरोध। कृपया कुछ सेकंड बाद प्रयास करें।", 429);
      }
      const captcha = createSvgCaptcha();
      return json({
        success: true,
        ...captcha
      });
    }

    // 0b. Forgot Password (Send OTP to Admin / Registered Volunteer's Mobile)
    if (pathname === "/auth/forgot-password/send-otp" && method === "POST") {
      if (adminLoginLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक प्रयास। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }

      const body = await parseJsonBody(req);
      const captchaCheck = verifySvgCaptcha(body.captchaToken, body.captchaText);
      if (!captchaCheck.valid) {
        return json({ success: false, captchaError: true, error: captchaCheck.error }, 400);
      }

      const rawIdentifier = (body.identifier || body.username || "").trim();
      const lowerIdent = rawIdentifier.toLowerCase();
      const accessType = body.accessType === "expo" ? "expo" : "phq";

      if (!rawIdentifier) {
        return error("कृपया उपयोगकर्ता नाम / अधिकारी आईडी या पंजीकृत मोबाइल नंबर दर्ज करें।", 400);
      }

      const cleanMobile = rawIdentifier.replace(/\D/g, "").slice(-10);
      const roleFilter = accessType === "expo"
        ? "role IN ('EXPO_VOLUNTEER', 'GATE_MARSHAL')"
        : "role IN ('SUPER_ADMIN', 'PHQ', 'DISTRICT')";

      const userRes = await db.execute({
        sql: `SELECT id, username, role, full_name, mobile, status
              FROM admin_users
              WHERE (lower(username) = ? OR (? != '' AND mobile = ?))
                AND ${roleFilter}
              LIMIT 1`,
        args: [lowerIdent, cleanMobile, cleanMobile]
      });

      if (userRes.rows.length === 0) {
        return error("इस आईडी/मोबाइल नंबर से कोई पंजीकृत खाता नहीं मिला।", 404);
      }

      const u = userRes.rows[0];
      if (u.status !== "ACTIVE") {
        return error("⚠️ यह खाता वर्तमान में निष्क्रिय (Deactivated) है। कृपया PHQ कंट्रोल रूम से संपर्क करें।", 403);
      }

      const targetMobile = (u.mobile || process.env.ADMIN_BOOTSTRAP_MOBILE || "7023233248").replace(/\D/g, "").slice(-10);
      if (targetMobile.length !== 10) {
        return error("इस खाते से कोई वैध 10-अंकीय मोबाइल नंबर लिंक नहीं है। कृपया PHQ से संपर्क करें।", 400);
      }

      const otpCode = String(crypto.randomInt(100000, 999999));
      const expiresAt = Date.now() + 5 * 60 * 1000;
      const sentAt = Date.now();
      const fpOtpKey = `FP:${String(u.id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)}`;

      await db.execute({
        sql: `INSERT INTO otp_codes (mobile, code, expires_at, attempts, sent_at)
              VALUES (?, ?, ?, 0, ?)
              ON DUPLICATE KEY UPDATE code = VALUES(code), expires_at = VALUES(expires_at), attempts = 0, sent_at = VALUES(sent_at);`,
        args: [fpOtpKey, hashOtpCode(fpOtpKey, otpCode), expiresAt, sentAt]
      });

      const resetToken = createPasswordResetToken({
        id: u.id,
        username: u.username,
        role: u.role,
        mobile: targetMobile
      });

      const otpPayload = {
        mobile: targetMobile,
        otp: otpCode,
        username: u.username,
        role: u.role
      };
      if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
        await sendAdminOtpNotification(otpPayload);
      } else {
        sendAdminOtpNotification(otpPayload).catch((err) => {
          console.error("[Forgot Password OTP Dispatch Error]:", err.message);
        });
      }

      const shouldSimulate = isOtpSimulationEnabled();
      return json({
        success: true,
        resetToken,
        username: u.username,
        maskedMobile: maskMobile(targetMobile),
        simulatedOtp: shouldSimulate ? otpCode : undefined,
        message: `${maskMobile(targetMobile)} पर OTP भेज दिया गया है।`
      });
    }

    // 0c. Forgot Password (Verify OTP & Update Password in Database)
    if (pathname === "/auth/forgot-password/reset" && method === "POST") {
      if (adminLoginLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक प्रयास। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }

      const body = await parseJsonBody(req);
      const resetToken = (body.resetToken || "").trim();
      const enteredOtp = String(body.otp || "").trim();

      let newPassword = "";
      if (body.encryptedNewPassword) {
        const decrypted = decryptLoginPassword(body.encryptedNewPassword);
        if (decrypted === null) {
          return json({ success: false, refreshKey: true, error: "सुरक्षा सत्र कुंजी अमान्य/पुरानी हो गई है। कृपया पुनः प्रयास करें।" }, 400);
        }
        newPassword = decrypted.trim();
      } else {
        newPassword = String(body.newPassword || "").trim();
      }

      if (!resetToken || !enteredOtp || !newPassword) {
        return error("सत्र टोकन, OTP और नया पासवर्ड आवश्यक हैं।", 400);
      }
      if (newPassword.length < 8 || newPassword.length > 100) {
        return error("नया पासवर्ड कम से कम 8 अक्षरों का होना आवश्यक है।", 400);
      }

      const tokenPayload = verifyPasswordResetToken(resetToken);
      if (!tokenPayload) {
        return error("पासवर्ड रीसेट सत्र समाप्त या अमान्य है। कृपया पुनः OTP भेजें।", 401);
      }

      const fpOtpKey = `FP:${String(tokenPayload.id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)}`;
      const otpRow = await db.execute({
        sql: "SELECT code, expires_at, attempts FROM otp_codes WHERE mobile = ? LIMIT 1",
        args: [fpOtpKey]
      });

      if (otpRow.rows.length === 0) {
        return error("OTP नहीं मिला अथवा समाप्त हो चुका है। कृपया पुनः OTP भेजें।", 400);
      }

      const invalidateFpOtp = async () => {
        try {
          await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [fpOtpKey] });
        } catch {
          await db.execute({ sql: "UPDATE otp_codes SET expires_at = 0, attempts = 99 WHERE mobile = ?", args: [fpOtpKey] });
        }
      };

      const { code: savedCode, expires_at: expiresAt, attempts } = otpRow.rows[0];
      const expNum = Number(expiresAt);
      const expiryTime = Number.isFinite(expNum) ? expNum : Date.parse(expiresAt);
      if (!Number.isFinite(expiryTime) || Date.now() > expiryTime) {
        await invalidateFpOtp();
        return error("OTP की समय सीमा समाप्त हो चुकी है। कृपया नया OTP मंगाएं।", 400);
      }

      if (attempts >= 5) {
        await invalidateFpOtp();
        return error("अत्यधिक गलत OTP प्रयास। कृपया नया OTP मंगाएं।", 429);
      }

      if (!verifyOtpCodeHash(fpOtpKey, enteredOtp, savedCode)) {
        await db.execute({ sql: "UPDATE otp_codes SET attempts = attempts + 1 WHERE mobile = ?", args: [fpOtpKey] });
        return error("गलत OTP। कृपया सही OTP दर्ज करें।", 400);
      }

      await invalidateFpOtp();

      const newPasswordHash = hashPassword(newPassword);
      await db.execute({
        sql: "UPDATE admin_users SET password_hash = ?, plain_passcode = '' WHERE id = ? AND status = 'ACTIVE'",
        args: [newPasswordHash, tokenPayload.id]
      });

      try {
        await db.execute({
          sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, ?, ?, ?, ?)",
          args: [
            tokenPayload.username,
            "PASSWORD_RESET_VIA_OTP",
            `Role: ${tokenPayload.role} | Reset via OTP on mobile ${maskMobile(tokenPayload.mobile)}`,
            clientIp,
            getIstMysqlDatetime()
          ]
        });
      } catch (e) {}

      return json({
        success: true,
        username: tokenPayload.username,
        message: "✅ नया पासवर्ड सफलतापूर्वक सेट हो गया है! अब आप नए पासवर्ड से लॉगिन कर सकते हैं।"
      });
    }
    // 1. Health & Status Check (Authenticated Admin Only — prevents unauthenticated infrastructure/DB disclosure)
    if (pathname === "/cron/sms-outbox" && (method === "GET" || method === "POST")) {
      const cronSecret = (process.env.CRON_SECRET || "").trim();
      const authHeader = String(req.headers["authorization"] || "");
      const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
      const isValidCronSecret = cronSecret && bearer.length === cronSecret.length &&
        crypto.timingSafeEqual(Buffer.from(bearer, "utf8"), Buffer.from(cronSecret, "utf8"));
      const adminUser = isValidCronSecret ? null : extractAdminUser(req, parsedUrl);
      if (!isValidCronSecret && (!adminUser || (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN"))) {
        return error("अनधिकृत अनुरोध (401 Unauthorized)।", 401);
      }
      const outboxResult = await processSmsOutbox(dispatchGatewaySms, 5, { maxDurationMs: 7500 });
      return json({ success: true, ...outboxResult });
    }

    if (pathname === "/readyz" && (method === "GET" || method === "HEAD")) {
      const dbStatus = getDbStatus();
      if (!dbStatus.isInitialized) {
        res.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(method === "HEAD" ? undefined : JSON.stringify({ ready: false }));
        return;
      }
      try {
        await db.execute("SELECT 1;");
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(method === "HEAD" ? undefined : JSON.stringify({ ready: true }));
      } catch {
        res.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(method === "HEAD" ? undefined : JSON.stringify({ ready: false }));
      }
      return;
    }

    if ((pathname === "/health" || pathname === "/") && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत अनुरोध (Unauthorized)। कृपया एडमिन के रूप में लॉगिन करें।", 401);
      }
      const dbStatus = getDbStatus();
      if (!dbStatus.isInitialized) {
        return json({
          status: "NOT_READY",
          ready: false,
          error: dbStatus.error || "Database initialization is pending or incomplete",
          organization: "Rajasthan Police Headquarters, Jaipur",
          event: "Rajasthan Police Marathon 2027 - RUN FOR HER",
          storageMode: "MYSQL_DATABASE",
          isPersistent: false,
          serverTime: new Date().toISOString()
        }, 503);
      }

      let count = 0;
      try {
        const countRes = await db.execute("SELECT count(*) as count FROM participants;");
        count = Number(countRes.rows[0]?.count) || 0;
      } catch (e) {
        return json({
          status: "UNHEALTHY",
          ready: false,
          error: e.message,
          organization: "Rajasthan Police Headquarters, Jaipur",
          event: "Rajasthan Police Marathon 2027 - RUN FOR HER",
          storageMode: "MYSQL_DATABASE",
          isPersistent: false,
          serverTime: new Date().toISOString()
        }, 503);
      }

      return json({
        status: "HEALTHY",
        ready: true,
        organization: "Rajasthan Police Headquarters, Jaipur",
        event: "Rajasthan Police Marathon 2027 - RUN FOR HER",
        storageMode: "MYSQL_DATABASE",
        isPersistent: true,
        totalParticipants: count,
        serverTime: new Date().toISOString()
      }, 200);
    }

    
    // 1a. Public Site Announcement & Registration Cutoff Status
    const REGISTRATION_DEADLINE_ISO = "2027-01-24T07:00:00+05:30";
    const isRegistrationClosedNow = () => Date.now() >= Date.parse(REGISTRATION_DEADLINE_ISO);

    const mapAnnouncementRow = (row) => {
      if (!row) {
        return {
          isActive: false,
          severity: "info",
          titleHi: "",
          titleEn: "",
          messageHi: "",
          messageEn: "",
          ctaLabelHi: "",
          ctaLabelEn: "",
          ctaPage: "",
          imageUrl: "",
          updatedAt: null
        };
      }
      return {
        isActive: Number(row.is_active) === 1,
        severity: row.severity || "info",
        titleHi: row.title_hi || "",
        titleEn: row.title_en || "",
        messageHi: row.message_hi || "",
        messageEn: row.message_en || "",
        ctaLabelHi: row.cta_label_hi || "",
        ctaLabelEn: row.cta_label_en || "",
        ctaPage: row.cta_page || "",
        imageUrl: row.image_url || "",
        updatedBy: row.updated_by || "phq_admin",
        updatedAt: row.updated_at || null
      };
    };

    if (pathname === "/public/announcement" && method === "GET") {
      let row = null;
      try {
        const resAnn = await db.execute("SELECT * FROM m_site_announcements WHERE id = 1 LIMIT 1;");
        row = resAnn.rows[0] || null;
      } catch (e) {}
      return json({
        success: true,
        announcement: mapAnnouncementRow(row),
        registrationClosed: isRegistrationClosedNow(),
        registrationDeadlineIso: REGISTRATION_DEADLINE_ISO
      });
    }

    if (pathname === "/admin/announcement" && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
        return error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      }
      const resAnn = await db.execute("SELECT * FROM m_site_announcements WHERE id = 1 LIMIT 1;");
      return json({
        success: true,
        announcement: mapAnnouncementRow(resAnn.rows[0] || null)
      });
    }

    if (pathname === "/admin/announcement" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
        return error("अनधिकृत पहुंच (403 Forbidden)। केवल PHQ एडमिन होम पेज सूचना अपडेट कर सकते हैं।", 403);
      }
      const body = await parseJsonBody(req);
      const isActive = body.isActive ? 1 : 0;
      const allowedSeverities = new Set(["info", "warning", "urgent", "success"]);
      const severity = allowedSeverities.has(String(body.severity || "").toLowerCase())
        ? String(body.severity).toLowerCase()
        : "info";
      const titleHi = String(body.titleHi || "").trim().slice(0, 200);
      const titleEn = String(body.titleEn || "").trim().slice(0, 200);
      const messageHi = String(body.messageHi || "").trim().slice(0, 3000);
      const messageEn = String(body.messageEn || "").trim().slice(0, 3000);
      const ctaLabelHi = String(body.ctaLabelHi || "").trim().slice(0, 80);
      const ctaLabelEn = String(body.ctaLabelEn || "").trim().slice(0, 80);
      const allowedPages = new Set(["", "register", "find-pass", "tracker", "certificates", "pledge-safety"]);
      const ctaPage = allowedPages.has(String(body.ctaPage || "").trim()) ? String(body.ctaPage || "").trim() : "";
      const rawImageUrl = String(body.imageUrl || "").trim();
      const isSafeImageUrl =
        !rawImageUrl ||
        /^https?:\/\/[^\s"'<>]+$/i.test(rawImageUrl) ||
        /^\/[^\s"'<>]+$/.test(rawImageUrl) ||
        /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(rawImageUrl);
      if (!isSafeImageUrl) {
        return error("अमान्य इमेज URL/फ़ाइल। कृपया केवल HTTPS URL या PNG/JPG/WEBP इमेज अपलोड करें।", 400);
      }
      if (rawImageUrl.length > 2 * 1024 * 1024) {
        return error("इमेज का आकार बहुत बड़ा है (अधिकतम 1.5 MB)।", 400);
      }

      if (isActive && !messageHi && !messageEn && !rawImageUrl) {
        return error("पॉपअप सक्रिय करने के लिए कृपया सूचना संदेश या पोस्टर इमेज जोड़ें।", 400);
      }

      const nowIst = getIstMysqlDatetime();
      const upsertAnnouncementSqlWithImage = `INSERT INTO m_site_announcements
                (id, is_active, severity, title_hi, title_en, message_hi, message_en, cta_label_hi, cta_label_en, cta_page, image_url, updated_by, updated_at)
              VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON DUPLICATE KEY UPDATE
                is_active = VALUES(is_active),
                severity = VALUES(severity),
                title_hi = VALUES(title_hi),
                title_en = VALUES(title_en),
                message_hi = VALUES(message_hi),
                message_en = VALUES(message_en),
                cta_label_hi = VALUES(cta_label_hi),
                cta_label_en = VALUES(cta_label_en),
                cta_page = VALUES(cta_page),
                image_url = VALUES(image_url),
                updated_by = VALUES(updated_by),
                updated_at = VALUES(updated_at);`;
      const upsertAnnouncementArgsWithImage = [
        isActive, severity, titleHi, titleEn, messageHi, messageEn,
        ctaLabelHi, ctaLabelEn, ctaPage, rawImageUrl, adminUser.username || "phq_admin", nowIst
      ];

      try {
        await db.execute({
          sql: upsertAnnouncementSqlWithImage,
          args: upsertAnnouncementArgsWithImage
        });
      } catch (saveErr) {
        const isMissingImageCol = saveErr && (saveErr.errno === 1054 || saveErr.code === "ER_BAD_FIELD_ERROR" || /unknown column.*image_url/i.test(saveErr.message || ""));
        const isDataTooLong = saveErr && (saveErr.errno === 1406 || saveErr.code === "ER_DATA_TOO_LONG");
        const isPacketTooLarge = saveErr && (saveErr.errno === 1153 || saveErr.code === "ER_NET_PACKET_TOO_LARGE");

        if (isPacketTooLarge) {
          return error("इमेज का आकार सर्वर पैकेट सीमा से बड़ा है। कृपया छोटी इमेज अपलोड करें या HTTPS URL डालें।", 400);
        }

        if (isDataTooLong) {
          let upgradedCol = false;
          try {
            await db.execute("ALTER TABLE m_site_announcements MODIFY COLUMN image_url MEDIUMTEXT;");
            upgradedCol = true;
          } catch (modErr) {
            console.warn("[Announcement Save] Could not widen image_url column:", modErr?.message);
          }
          if (upgradedCol) {
            await db.execute({
              sql: upsertAnnouncementSqlWithImage,
              args: upsertAnnouncementArgsWithImage
            });
          } else {
            return error("इमेज डेटा डेटाबेस कॉलम सीमा से बड़ा है। कृपया छोटी इमेज चुनें या HTTPS इमेज URL डालें।", 400);
          }
        } else if (!isMissingImageCol) {
          throw saveErr;
        } else {

        let addedImageCol = false;
        try {
          await db.execute("ALTER TABLE m_site_announcements ADD COLUMN image_url MEDIUMTEXT AFTER cta_page;");
          addedImageCol = true;
        } catch (alterErr) {
          console.warn("[Announcement Save] Could not auto-add image_url column:", alterErr?.message);
        }

        if (addedImageCol) {
          await db.execute({
            sql: upsertAnnouncementSqlWithImage,
            args: upsertAnnouncementArgsWithImage
          });
        } else {
          if (rawImageUrl) {
            return error("डेटाबेस में 'image_url' कॉलम उपलब्ध नहीं है। कृपया DBA से ALTER TABLE m_site_announcements ADD COLUMN image_url MEDIUMTEXT; चलवाएं या बिना इमेज के सेव करें।", 400);
          }
          await db.execute({
            sql: `INSERT INTO m_site_announcements
                    (id, is_active, severity, title_hi, title_en, message_hi, message_en, cta_label_hi, cta_label_en, cta_page, updated_by, updated_at)
                  VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                  ON DUPLICATE KEY UPDATE
                    is_active = VALUES(is_active),
                    severity = VALUES(severity),
                    title_hi = VALUES(title_hi),
                    title_en = VALUES(title_en),
                    message_hi = VALUES(message_hi),
                    message_en = VALUES(message_en),
                    cta_label_hi = VALUES(cta_label_hi),
                    cta_label_en = VALUES(cta_label_en),
                    cta_page = VALUES(cta_page),
                    updated_by = VALUES(updated_by),
                    updated_at = VALUES(updated_at);`,
            args: [isActive, severity, titleHi, titleEn, messageHi, messageEn, ctaLabelHi, ctaLabelEn, ctaPage, adminUser.username || "phq_admin", nowIst]
          });
        }
        }
      }

      const updatedRes = await db.execute("SELECT * FROM m_site_announcements WHERE id = 1 LIMIT 1;");
      return json({
        success: true,
        message: isActive ? "होम पेज पॉपअप सूचना सफलतापूर्वक प्रकाशित हो गई है!" : "होम पेज पॉपअप सूचना बंद कर दी गई है।",
        announcement: mapAnnouncementRow(updatedRes.rows[0] || null)
      });
    }

    // 1b. Mobile Security OTP Dispatch (SMS / Verification)
    if (pathname === "/otp/send" && method === "POST") {
      if (isRegistrationClosedNow()) {
        return error("पंजीकरण समय-सीमा (24 जनवरी 2027, प्रातः 07:00 बजे) समाप्त हो चुकी है। अब नए पंजीकरण बंद हैं।", 403);
      }
      if (otpRequestLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक OTP अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें (Rate limit exceeded)।", 429);
      }
      const body = await parseJsonBody(req);
      const captchaCheck = verifySvgCaptcha(body.captchaToken, body.captchaText);
      if (!captchaCheck.valid) {
        return json({ success: false, captchaError: true, error: captchaCheck.error }, 400);
      }
      const mobile = (body.mobile || "").replace(/\D/g, "");
      if (!/^[6-9]\d{9}$/.test(mobile)) {
        return error("कृपया वैध 10-अंकीय भारतीय मोबाइल नंबर दर्ज करें (6, 7, 8 या 9 से शुरू)।", 422);
      }

      // Distributed check: If an OTP was recently sent and is still valid within 5 minutes, reuse it
      const now = Date.now();
      try {
        const existingRow = await db.execute({
          sql: "SELECT code, expires_at, sent_at FROM otp_codes WHERE mobile = ? LIMIT 1",
          args: [mobile]
        });
        if (existingRow.rows.length > 0) {
          const r = existingRow.rows[0];
          if (now < Number(r.expires_at) && (now - Number(r.sent_at || 0) < 45000)) {
            const activeCode = String(r.code);
            const shouldProvideCode = isOtpSimulationEnabled();
            return json({
              success: true,
              message: "सुरक्षा OTP पहले ही भेजा जा चुका है।",
              expiresIn: Math.ceil((Number(r.expires_at) - now) / 1000),
              alreadyActive: true,
              simulated: true,
              ...(shouldProvideCode && {
                code: activeCode,
                simulatedOtp: activeCode
              })
            });
          }
        }
      } catch (e) {}

      const result = otpManager.sendOtp(mobile);
      if (!result.success) {
        return error(result.message, 429);
      }

      // Persist to distributed database table (ensures multi-instance serverless sync)
      try {
        const nowOtpMs = Date.now();
        await db.execute({
          sql: `INSERT INTO otp_codes (mobile, code, expires_at, attempts, sent_at)
                VALUES (?, ?, ?, 0, ?)
                ON DUPLICATE KEY UPDATE code = VALUES(code), expires_at = VALUES(expires_at), attempts = 0, sent_at = VALUES(sent_at);`,
          args: [mobile, hashOtpCode(mobile, result.code), nowOtpMs + 5 * 60 * 1000, nowOtpMs]
        });
      } catch (e) {
        console.warn("[OTP] Distributed save note:", e?.message);
      }

      const notifRes = await sendRegistrationOtpNotification({ mobile, otp: result.code });
      const shouldProvideCode = isOtpSimulationEnabled();

      return json({
        success: true,
        message: notifRes.simulated
          ? "सुरक्षा OTP सफलतापूर्वक भेजा गया (सैंडबॉक्स सिमुलेशन मोड)।"
          : "सुरक्षा OTP आपके पंजीकृत मोबाइल नंबर पर SMS द्वारा भेजा गया।",
        expiresIn: result.expiresIn,
        simulated: notifRes.simulated,
        ...(shouldProvideCode && {
          code: result.code,
          simulatedOtp: result.code
        })
      });
    }

    // 1c. Mobile Security OTP Verification
    if (pathname === "/otp/verify" && method === "POST") {
      const body = await parseJsonBody(req);
      const mobile = (body.mobile || "").replace(/\D/g, "");
      const otp = (body.otp || "").trim();

      if (!mobile || !otp) {
        return error("मोबाइल नंबर एवं OTP दोनों दर्ज करना आवश्यक है।", 400);
      }

      let result = otpManager.verifyOtp(mobile, otp);

      // Distributed DB Fallback (critical for Vercel Serverless if verify hits different container than send)
      if (!result.success) {
        try {
          const otpRow = await db.execute({
            sql: "SELECT code, expires_at, attempts FROM otp_codes WHERE mobile = ? LIMIT 1",
            args: [mobile]
          });
          if (otpRow.rows.length > 0) {
            const r = otpRow.rows[0];
            if (Date.now() > Number(r.expires_at)) {
              await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [mobile] });
              return error("OTP की समयावधि (5 मिनट) समाप्त हो चुकी है। कृपया पुनः नया OTP भेजें।", 400);
            } else if (Number(r.attempts) >= 3) {
              await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [mobile] });
              return error("3 बार गलत प्रयास किए गए। कृपया नया OTP प्राप्त करें।", 400);
            } else if (!verifyOtpCodeHash(mobile, otp, r.code)) {
              await db.execute({ sql: "UPDATE otp_codes SET attempts = attempts + 1 WHERE mobile = ?", args: [mobile] });
              return error(`अमान्य OTP कोड! शेष प्रयास: ${2 - Number(r.attempts)}`, 400);
            } else {
              // Successfully verified!
              await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [mobile] });
              const token = createOtpVerificationToken(mobile);
              result = { success: true, verificationToken: token };
            }
          }
        } catch (e) {}
      }

      if (!result.success) {
        return error(result.message, 400);
      }

      return json({
        success: true,
        message: "मोबाइल नंबर सफलतापूर्वक सत्यापित हुआ।",
        verificationToken: result.verificationToken
      });
    }

    // 1d. Privacy-Protected E-Pass Search (Sub-millisecond L1 Cache + Indexed DB)
    if (pathname === "/pass/search" && (method === "POST" || method === "GET")) {
      if (passSearchLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक खोज प्रयास। कृपया 1 मिनट बाद पुनः प्रयास करें (Rate limit exceeded)।", 429);
      }
      const startTime = performance.now();
      let q = "";
      if (method === "POST") {
        const body = await parseJsonBody(req);
        q = (body.query || body.q || "").trim();
      } else {
        q = (parsedUrl.searchParams.get("q") || "").trim();
      }

      if (!q) {
        return error("कृपया 10-अंकीय मोबाइल नंबर या बिब संख्या दर्ज करें।", 400);
      }

      const digitsOnly = q.replace(/\D/g, "");
      const cleanDigits = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : digitsOnly;
      const qUpper = q.toUpperCase();

      // 1. Instant In-Memory L1 Cache Lookup (< 1ms!)
      let matches = [];
      if (cleanDigits.length === 10 && runnerCache.byMobile.has(cleanDigits)) {
        matches = runnerCache.byMobile.get(cleanDigits) || [];
      }
      if (matches.length === 0 && runnerCache.byBib.has(qUpper)) {
        matches = [runnerCache.byBib.get(qUpper)];
      }
      if (matches.length === 0 && runnerCache.byCert.has(qUpper)) {
        matches = [runnerCache.byCert.get(qUpper)];
      }
      if (matches.length === 0 && runnerCache.byId.has(q)) {
        matches = [runnerCache.byId.get(q)];
      }

      // If L1 cache hit, return immediately (duration < 1ms)
      if (matches.length > 0) {
        const duration = (performance.now() - startTime).toFixed(2);
        return json({
          success: true,
          found: true,
          cached: true,
          durationMs: Number(duration),
          runners: matches.slice(0, 5).map(r => ({
            passId: r.id,
            maskedName: maskName(r.full_name || r.fullName),
            maskedMobile: r.masked_mobile || r.maskedMobile || maskMobile(r.mobile),
            categoryName: r.category_name || r.categoryName,
            districtName: r.district_name || r.districtName,
            status: r.status || "CONFIRMED"
          }))
        });
      }

      // 2. Fast Indexed SQL Query on Cache Miss (Exact B-Tree match)
      let sql = "";
      let args = [];
      if (cleanDigits.length === 10) {
        sql = "SELECT id, bib_number, full_name, mobile, masked_mobile, category_id, category_name, district_id, district_name, status, certificate_id, kit_collected, email, dob, gender, blood_group, tshirt_size, emergency_contact, emergency_relation, id_type, id_masked, id_last4, created_at, finish_time FROM participants WHERE mobile IN (?, ?, ?, ?) OR bib_number = ? OR certificate_id = ? LIMIT 5";
        args = [cleanDigits, `+91${cleanDigits}`, `91${cleanDigits}`, `0${cleanDigits}`, qUpper, qUpper];
      } else {
        const cleanBibQ = qUpper.replace(/^RJ-[A-Z]{3,4}-/i, 'RJ-');
        sql = "SELECT id, bib_number, full_name, mobile, masked_mobile, category_id, category_name, district_id, district_name, status, certificate_id, kit_collected, email, dob, gender, blood_group, tshirt_size, emergency_contact, emergency_relation, id_type, id_masked, id_last4, created_at, finish_time FROM participants WHERE bib_number = ? OR bib_number = ? OR certificate_id = ? OR mobile = ? OR id = ? LIMIT 5";
        args = [qUpper, cleanBibQ, qUpper, q, q];
      }

      let resRunner = { rows: [] };
      try {
        resRunner = await db.execute({ sql, args });
      } catch (dbErr) {
        console.warn("[Pass Search DB Note]:", dbErr.message);
      }

      // If DB returned rows, populate L1 cache and return
      if (resRunner.rows.length > 0) {
        for (const row of resRunner.rows) {
          cacheParticipant(row);
        }
        const duration = (performance.now() - startTime).toFixed(2);
        return json({
          success: true,
          found: true,
          durationMs: Number(duration),
          runners: resRunner.rows.map(r => ({
            passId: r.id,
            maskedName: maskName(r.full_name),
            maskedMobile: r.masked_mobile || maskMobile(r.mobile),
            categoryName: r.category_name,
            districtName: r.district_name,
            status: r.status || "CONFIRMED"
          }))
        });
      }

      // 3. Fallback check for core demo roster (only when ENABLE_DEMO_SEED=true)
      const coreRoster = process.env.ENABLE_DEMO_SEED === "true" ? [
        {
          id: "P-2fdfdd3a",
          bib_number: "RJ-21K-1009",
          full_name: "Madan Palsaniya",
          gender: "male",
          dob: "2000-01-01",
          mobile: "7023233248",
          masked_mobile: "XXXXXX3248",
          emergency_contact: "7627002063",
          emergency_relation: "अभिभावक (Guardian)",
          blood_group: "B+",
          category_id: "21k",
          category_name: "21 KM Half Marathon",
          district_id: "jaipur_comm",
          district_name: "जयपुर (Jaipur)",
          tshirt_size: "L",
          certificate_id: "RJ-POL-2027-03ABE3",
          qr_token: "F90E5128EED1B2AD",
          status: "CERT_ISSUED",
          certificate_issued: 1,
          kit_collected: 1,
          email: "manvi8648@gmail.com"
        },
        {
          id: "P-1005",
          bib_number: "RJ-21K-1005",
          full_name: "Madan Palsaniya",
          gender: "male",
          dob: "1992-05-10",
          mobile: "9829000001",
          masked_mobile: "XXXXXX0001",
          emergency_contact: "9829099887",
          emergency_relation: "Family",
          blood_group: "B+",
          category_id: "21k",
          category_name: "21 KM Half Marathon",
          district_id: "jaipur_comm",
          district_name: "Jaipur",
          tshirt_size: "L",
          certificate_id: "RJ-POL-2027-5B2A2F",
          qr_token: "SEC-TOKEN-RJ-21K-1005",
          status: "FINISHED",
          certificate_issued: 1,
          kit_collected: 1,
          email: "madan.police@example.com"
        },
        {
          id: "P-1048",
          bib_number: "RJ-21K-1048",
          full_name: "Pooja Choudhary",
          gender: "female",
          dob: "1997-04-12",
          mobile: "9829012345",
          masked_mobile: "XXXXXX2345",
          emergency_contact: "9829099887",
          emergency_relation: "Father",
          blood_group: "B+",
          category_id: "21k",
          category_name: "21 KM Half Marathon",
          district_id: "jaipur_comm",
          district_name: "Jaipur",
          tshirt_size: "M",
          certificate_id: "RPM-2027-RAJ-1048",
          qr_token: "SEC-TOKEN-RJ-21K-1048",
          status: "CERT_ISSUED",
          certificate_issued: 1,
          kit_collected: 1,
          email: "pooja.choudhary@example.com"
        }
      ] : [];

      const fallbackMatch = coreRoster.find(r => 
        (cleanDigits.length === 10 && r.mobile.slice(-10) === cleanDigits) ||
        r.bib_number.toUpperCase() === qUpper ||
        r.certificate_id.toUpperCase() === qUpper ||
        r.certificate_id.replace("2027", "2026").toUpperCase() === qUpper ||
        r.id === q
      );

      if (fallbackMatch) {
        try {
          await db.execute({
            sql: `REPLACE INTO participants (
              id, bib_number, full_name, gender, dob, mobile, masked_mobile, emergency_contact, emergency_relation, blood_group,
              category_id, category_name, district_id, district_name, tshirt_size, certificate_id, qr_token, status,
              certificate_issued, email, kit_collected, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              fallbackMatch.id, fallbackMatch.bib_number, fallbackMatch.full_name, fallbackMatch.gender, fallbackMatch.dob,
              fallbackMatch.mobile, fallbackMatch.masked_mobile, fallbackMatch.emergency_contact, fallbackMatch.emergency_relation,
              fallbackMatch.blood_group, fallbackMatch.category_id, fallbackMatch.category_name, fallbackMatch.district_id,
              fallbackMatch.district_name, fallbackMatch.tshirt_size, fallbackMatch.certificate_id, fallbackMatch.qr_token,
              fallbackMatch.status, fallbackMatch.certificate_issued, fallbackMatch.email, fallbackMatch.kit_collected, getIstMysqlDatetime()
            ]
          });
        } catch (e) {}
        cacheParticipant(fallbackMatch);
        const duration = (performance.now() - startTime).toFixed(2);
        return json({
          success: true,
          found: true,
          durationMs: Number(duration),
          runners: [{
            passId: fallbackMatch.id,
            maskedName: maskName(fallbackMatch.full_name),
            maskedMobile: fallbackMatch.masked_mobile || maskMobile(fallbackMatch.mobile),
            categoryName: fallbackMatch.category_name,
            districtName: fallbackMatch.district_name,
            status: fallbackMatch.status || "CONFIRMED"
          }]
        });
      }

      return error("दर्ज किए गए मोबाइल नंबर या बिब संख्या से कोई अधिकृत ई-पास रिकॉर्ड नहीं मिला।", 404);
    }

    // 1e. Send OTP to Registered Mobile for E-Pass Download
    if (pathname === "/pass/send-otp" && method === "POST") {
      if (otpRequestLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक OTP अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }
      const body = await parseJsonBody(req);
      const captchaCheck = verifySvgCaptcha(body.captchaToken, body.captchaText);
      if (!captchaCheck.valid) {
        return json({ success: false, captchaError: true, error: captchaCheck.error }, 400);
      }
      const passId = (body.passId || "").trim();
      const query = (body.query || "").trim();

      // 1. Check L1 cache first
      let r = null;
      if (passId && runnerCache.byId.has(passId)) {
        r = runnerCache.byId.get(passId);
      }
      if (!r && query) {
        const digits = query.replace(/\D/g, "");
        const clean = digits.length >= 10 ? digits.slice(-10) : digits;
        if (clean.length === 10 && runnerCache.byMobile.has(clean)) {
          r = runnerCache.byMobile.get(clean)[0];
        } else if (runnerCache.byBib.has(query.toUpperCase())) {
          r = runnerCache.byBib.get(query.toUpperCase());
        } else if (runnerCache.byCert.has(query.toUpperCase())) {
          r = runnerCache.byCert.get(query.toUpperCase());
        }
      }

      // 2. Query DB on cache miss
      if (!r && passId) {
        const res = await db.execute({
          sql: "SELECT id, mobile, masked_mobile, full_name, bib_number, certificate_id FROM participants WHERE id = ? LIMIT 1",
          args: [passId]
        });
        if (res.rows.length > 0) {
          r = res.rows[0];
          cacheParticipant(r);
        }
      } else if (!r && query) {
        const digitsOnly = query.replace(/\D/g, "");
        const clean = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : digitsOnly;
        const res = await db.execute({
          sql: "SELECT id, mobile, masked_mobile, full_name, bib_number, certificate_id FROM participants WHERE mobile IN (?, ?, ?, ?) OR bib_number = ? OR certificate_id = ? LIMIT 1",
          args: [clean, `+91${clean}`, `91${clean}`, `0${clean}`, query.toUpperCase(), query.toUpperCase()]
        });
        if (res.rows.length > 0) {
          r = res.rows[0];
          cacheParticipant(r);
        }
      }

      // Fallback check (only when ENABLE_DEMO_SEED=true)
      if (process.env.ENABLE_DEMO_SEED === "true" && !r && (passId === "P-2fdfdd3a" || query.includes("7023233248") || query.toUpperCase().includes("RJ-21K-1009"))) {
        r = { id: "P-2fdfdd3a", mobile: "7023233248", masked_mobile: "XXXXXX3248", full_name: "Madan Palsaniya" };
        cacheParticipant(r);
      }

      if (!r || !r.mobile) {
        return error("धावक रिकॉर्ड नहीं मिला।", 404);
      }

      const result = otpManager.sendOtp(r.mobile);
      if (!result.success) {
        return error(result.message, 429);
      }

      // Persist to distributed database table (ensures multi-instance serverless sync)
      try {
        const nowOtpMs = Date.now();
        await db.execute({
          sql: `INSERT INTO otp_codes (mobile, code, expires_at, attempts, sent_at)
                VALUES (?, ?, ?, 0, ?)
                ON DUPLICATE KEY UPDATE code = VALUES(code), expires_at = VALUES(expires_at), attempts = 0, sent_at = VALUES(sent_at);`,
          args: [r.mobile, hashOtpCode(r.mobile, result.code), nowOtpMs + 5 * 60 * 1000, nowOtpMs]
        });
      } catch (e) {
        console.warn("[Pass OTP] Distributed save note:", e?.message);
      }

      const notifRes = await sendPassOtpNotification({
        mobile: r.mobile,
        otp: result.code,
        fullName: r.full_name || r.fullName
      });
      const shouldProvideCode = isOtpSimulationEnabled();

      return json({
        success: true,
        message: notifRes.simulated
          ? `सुरक्षा OTP सैंडबॉक्स मोड में भेजा गया (${maskMobile(r.mobile)})।`
          : `सुरक्षा OTP पंजीकृत मोबाइल ${maskMobile(r.mobile)} पर भेजा गया।`,
        maskedMobile: maskMobile(r.mobile),
        expiresIn: result.expiresIn,
        simulated: notifRes.simulated,
        ...(shouldProvideCode && {
          code: result.code,
          simulatedOtp: result.code
        })
      });
    }

    // 1f. Verify OTP and Unlock Full E-Pass for Download
    if (pathname === "/pass/verify-otp" && method === "POST") {
      const body = await parseJsonBody(req);
      const passId = (body.passId || "").trim();
      const query = (body.query || "").trim();
      const otp = (body.otp || "").trim();

      if (!otp) {
        return error("कृपया 6 अंकों का OTP दर्ज करें।", 400);
      }

      // 1. Check L1 cache first
      let r = null;
      if (passId && runnerCache.byId.has(passId)) {
        r = runnerCache.byId.get(passId);
      }
      if (!r && query) {
        const digits = query.replace(/\D/g, "");
        const clean = digits.length >= 10 ? digits.slice(-10) : digits;
        if (clean.length === 10 && runnerCache.byMobile.has(clean)) {
          r = runnerCache.byMobile.get(clean)[0];
        } else if (runnerCache.byBib.has(query.toUpperCase())) {
          r = runnerCache.byBib.get(query.toUpperCase());
        } else if (runnerCache.byCert.has(query.toUpperCase())) {
          r = runnerCache.byCert.get(query.toUpperCase());
        }
      }

      // 2. Query DB on cache miss
      if (!r && passId) {
        const res = await db.execute({
          sql: "SELECT * FROM participants WHERE id = ? LIMIT 1",
          args: [passId]
        });
        if (res.rows.length > 0) {
          r = res.rows[0];
          cacheParticipant(r);
        }
      } else if (!r && query) {
        const digitsOnly = query.replace(/\D/g, "");
        const clean = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : digitsOnly;
        const res = await db.execute({
          sql: "SELECT * FROM participants WHERE mobile IN (?, ?, ?, ?) OR bib_number = ? OR certificate_id = ? LIMIT 1",
          args: [clean, `+91${clean}`, `91${clean}`, `0${clean}`, query.toUpperCase(), query.toUpperCase()]
        });
        if (res.rows.length > 0) {
          r = res.rows[0];
          cacheParticipant(r);
        }
      }

      // Fallback check (only when ENABLE_DEMO_SEED=true)
      if (process.env.ENABLE_DEMO_SEED === "true" && !r && (passId === "P-2fdfdd3a" || query.includes("7023233248") || query.toUpperCase().includes("RJ-21K-1009"))) {
        r = {
          id: "P-2fdfdd3a",
          bib_number: "RJ-21K-1009",
          certificate_id: "RJ-POL-2027-03ABE3",
          full_name: "Madan Palsaniya",
          gender: "male",
          dob: "2000-01-01",
          mobile: "7023233248",
          email: "manvi8648@gmail.com",
          id_type: "Aadhaar",
          id_last4: "2109",
          id_masked: "XXXX-XXXX-2109",
          blood_group: "B+",
          medical_condition: "None / Fully Fit",
          medical_notes: "",
          category_id: "21k",
          category_name: "21 KM Half Marathon",
          district_name: "जयपुर (Jaipur)",
          tshirt_size: "L",
          emergency_contact: "7627002063",
          emergency_relation: "अभिभावक (Guardian)",
          created_at: "2026-11-11T03:03:57.686Z",
          kit_collected: 1,
          status: "CERT_ISSUED"
        };
        cacheParticipant(r);
      }

      if (!r || !r.mobile) {
        return error("धावक रिकॉर्ड नहीं मिला।", 404);
      }

      let result = otpManager.verifyOtp(r.mobile, otp);

      // Distributed DB Fallback (critical for Vercel Serverless multi-instance sync)
      if (!result.success) {
        try {
          const otpRow = await db.execute({
            sql: "SELECT code, expires_at, attempts FROM otp_codes WHERE mobile = ? LIMIT 1",
            args: [r.mobile]
          });
          if (otpRow.rows.length > 0) {
            const row = otpRow.rows[0];
            if (Date.now() > Number(row.expires_at)) {
              await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [r.mobile] });
              return error("OTP की समयावधि (5 मिनट) समाप्त हो चुकी है। कृपया पुनः नया OTP भेजें।", 400);
            } else if (Number(row.attempts) >= 3) {
              await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [r.mobile] });
              return error("3 बार गलत प्रयास किए गए। कृपया नया OTP प्राप्त करें।", 400);
            } else if (!verifyOtpCodeHash(r.mobile, otp, row.code)) {
              await db.execute({ sql: "UPDATE otp_codes SET attempts = attempts + 1 WHERE mobile = ?", args: [r.mobile] });
              return error(`अमान्य OTP कोड! शेष प्रयास: ${2 - Number(row.attempts)}`, 400);
            } else {
              await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [r.mobile] });
              result = { success: true };
            }
          }
        } catch (e) {}
      }

      if (!result.success) {
        return error(result.message, 400);
      }

      return json({
        success: true,
        message: "सत्यापन सफल! ई-पास अनलॉक हो चुका है।",
        participant: {
          id: r.id,
          bibNumber: r.bib_number || r.bibNumber,
          physicalBibNumber: r.physical_bib_number || r.physicalBibNumber || null,
          certificateId: r.certificate_id || r.certificateId,
          fullName: r.full_name || r.fullName,
          gender: r.gender,
          dob: r.dob,
          mobile: r.mobile,
          email: r.email,
          idType: r.id_type || r.idType || "Aadhaar",
          idMasked: r.id_masked || r.idMasked || (r.id_last4 ? `XXXX-XXXX-${r.id_last4}` : 'XXXX-XXXX-1048'),
          bloodGroup: r.blood_group || r.bloodGroup || "B+",
          medicalCondition: r.medical_condition || r.medicalCondition || "None / Fully Fit",
          medicalNotes: r.medical_notes || r.medicalNotes || "",
          category: r.category_id || r.category,
          categoryName: r.category_name || r.categoryName,
          districtName: r.district_name || r.districtName,
          tshirtSize: r.tshirt_size || r.tshirtSize || "M",
          emergencyContact: `${r.emergency_contact || r.emergencyContact || 'N/A'} (${r.emergency_relation || r.emergencyRelation || 'Guardian'})`,
          registeredAt: r.created_at || r.registeredAt,
          status: r.status || "CONFIRMED",
          bibCollected: r.kit_collected === 1 || r.status === "COLLECTED" || r.status === "CERT_ISSUED",
          isCompleted: r.status === "COMPLETED" || r.status === "FINISHED" || r.status === "CERT_ISSUED"
        }
      });
    }

    // 2. Individual Runner Registration
    if (pathname === "/register" && method === "POST") {
      if (isRegistrationClosedNow()) {
        return error("पंजीकरण समय-सीमा (24 जनवरी 2027, प्रातः 07:00 बजे) समाप्त हो चुकी है। अब नए पंजीकरण बंद हैं।", 403);
      }
      if (registrationLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक प्रयास। कृपया 1 मिनट बाद पुनः प्रयास करें (Rate limit exceeded).", 429);
      }

      const body = await parseJsonBody(req);
      const parsed = registrationSchema.safeParse(body);
      if (!parsed.success) {
        const msg = parsed.error.issues?.[0]?.message || parsed.error.errors?.[0]?.message || "अमान्य डेटा";
        return error(msg, 422);
      }

      const data = parsed.data;

      // Anti-Bot Honeypot Trap
      if (data.botTrap && data.botTrap.trim().length > 0) {
        return error("सुरक्षा चेतावनी: बॉट गतिविधि दर्ज की गई (Bot Detected)।", 400);
      }

      // Cryptographic OTP verification token check (Strict Enforcement: Zero-Bypass)
      const isValidToken = data.otpVerificationToken 
        ? verifyOtpVerificationToken(data.otpVerificationToken, data.mobile) 
        : false;

      if (!isValidToken) {
        return error("कृपया पहले मोबाइल OTP सत्यापित करें।", 403);
      }

      const idHash = hashIdNumber(data.idType, data.idNumber);
      const catName = CATEGORY_NAMES[data.categoryId] || data.categoryId.toUpperCase();
      const distName = resolveDistrictDisplayName(data.districtId);
      const venueType = isJaipurDistrictId(data.districtId) ? "jaipur" : "district";
      const finalTshirtSize = data.tshirtSize && data.tshirtSize !== "N/A" ? data.tshirtSize : "M";
      const maskedId = maskIdNumber(data.idType, data.idNumber);
      const maskedMob = maskMobile(data.mobile);
      const feeAmount = 0;
      const orderId = data.orderId || `FREE-${Date.now().toString().slice(-6)}${crypto.randomInt(1000, 10000)}`;
      const transactionId = data.transactionId || `FREE-ENTRY-RAJPOL-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
      const paymentMethod = data.paymentMethod || "FREE_ENTRY";
      const paymentStatus = "FREE";
      const priorRaceNotes = data.hasPreviousParticipation && data.previousParticipationDetails
        ? `[पूर्व मैराथन अनुभव: ${data.previousParticipationDetails.trim()}]`
        : "";
      const finalMedicalNotes = [data.medicalNotes || "", priorRaceNotes].filter(Boolean).join(" | ");

      let bibNumber = "";
      let certificateId = "";
      let qrToken = "";
      let participantId = "";
      const now = getIstMysqlDatetime();

      const regLockResult = await withRegistrationIdentityLock(
        [`mob:${data.mobile}`, idHash ? `id:${idHash}` : null],
        async () => {
          let lockConn = null;
          const dbLockName = `rajpol_reg_mob_${data.mobile}`;
          const execReg = (sql, args) => (lockConn ? lockConn.execute(sql, args).then(([rows]) => ({ rows })) : db.execute({ sql, args }));
          try {
            if (isProductionMysql && pool && typeof pool.getConnection === "function") {
              lockConn = await pool.getConnection();
              const [lockRows] = await lockConn.execute("SELECT GET_LOCK(?, 5) AS acquired", [dbLockName]);
              if (Number(lockRows?.[0]?.acquired) !== 1) {
                error("इस मोबाइल नंबर से पंजीकरण प्रक्रिया में है। कृपया कुछ सेकंड बाद पुनः प्रयास करें।", 429);
                return { blocked: true };
              }
            }

            // Check mobile registration limit: Max 5 registrations per mobile number
            const mobileCountRes = await execReg(
              "SELECT COUNT(*) as count FROM t_participants WHERE mobile = ?",
              [data.mobile]
            );
            const currentMobileRegs = Number(mobileCountRes.rows[0]?.count || 0);
            if (currentMobileRegs >= 5) {
              error("इस मोबाइल नंबर से अधिकतम 5 पंजीकरण की सीमा पूर्ण हो चुकी है (अधिकतम 5 अनुमत)।", 409);
              return { blocked: true };
            }

            // Check if the same person (full_name) is already registered with this mobile number in ANY category (1 person = 1 category)
            const existingSameRunner = await execReg(
              "SELECT id, bib_number, category_name FROM t_participants WHERE mobile = ? AND LOWER(TRIM(full_name)) = LOWER(TRIM(?)) LIMIT 1",
              [data.mobile, data.fullName]
            );
            if (existingSameRunner.rows.length > 0) {
              error(`धावक '${data.fullName}' पहले से ${existingSameRunner.rows[0].category_name || 'किसी श्रेणी'} में पंजीकृत हैं (Bib: ${existingSameRunner.rows[0].bib_number})। एक प्रतिभागी केवल एक ही श्रेणी में पंजीकरण कर सकता है।`, 409);
              return { blocked: true };
            }

            // Check if Govt Photo ID (Aadhaar/PAN/Voter) already registered in ANY category (DPDP Compliance)
            if (idHash && idHash.trim() !== "") {
              const existingId = await execReg(
                "SELECT id, bib_number, category_name FROM t_participants WHERE id_hash = ? AND id_hash != '' LIMIT 1",
                [idHash]
              );
              if (existingId.rows.length > 0) {
                error(`यह पहचान पत्र पहले से ${existingId.rows[0].category_name || 'किसी श्रेणी'} में पंजीकृत है (Bib: ${existingId.rows[0].bib_number})। एक प्रतिभागी केवल एक ही श्रेणी में पंजीकरण कर सकता है।`, 409);
                return { blocked: true };
              }
            }

            for (let attempt = 0; attempt < 20; attempt++) {
              bibNumber = generateBibNumber();
              certificateId = generateCertificateId();
              qrToken = generateSecureQrToken(bibNumber, certificateId);
              participantId = `P-${crypto.randomBytes(4).toString("hex")}`;

              try {
                await execReg(
                  `INSERT INTO t_participants (
                    id, bib_number, full_name, gender, dob, mobile, masked_mobile, email, emergency_contact, emergency_relation, blood_group,
                    medical_condition, medical_notes,
                    category_id, category_name, district_id, district_name, venue_type, tshirt_size, id_type, id_last4, id_masked, id_raw, id_hash, certificate_id, qr_token,
                    institution,
                    fee_amount, payment_status, order_id, transaction_id, payment_method, paid_at,
                    status, created_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?)`,
                  [
                    participantId,
                    bibNumber,
                    data.fullName,
                    data.gender,
                    data.dob,
                    data.mobile,
                    maskedMob,
                    data.email,
                    data.emergencyContact,
                    data.emergencyRelation,
                    data.bloodGroup,
                    data.medicalCondition || "",
                    finalMedicalNotes,
                    data.categoryId,
                    catName,
                    data.districtId,
                    distName,
                    venueType,
                    finalTshirtSize,
                    data.idType || "Aadhaar",
                    data.idNumber ? data.idNumber.slice(-4) : "XXXX",
                    maskedId,
                    idHash,
                    certificateId,
                    qrToken,
                    data.institution || data.runnerType || "",
                    feeAmount,
                    paymentStatus,
                    orderId,
                    transactionId,
                    paymentMethod,
                    now,
                    now
                  ]
                );
                break; // Insert succeeded cleanly
              } catch (insertErr) {
                const msg = String(insertErr?.code || insertErr?.message || "");
                const isRetryable =
                  msg.includes("ER_DUP_ENTRY") ||
                  msg.includes("Duplicate entry") ||
                  msg.includes("SQLITE_CONSTRAINT") ||
                  msg.includes("ER_LOCK_DEADLOCK") ||
                  msg.includes("ER_LOCK_WAIT_TIMEOUT");
                if (isRetryable && attempt < 19) {
                  continue; // Retry with next bib sequence
                }
                throw insertErr;
              }
            }
            return { blocked: false };
          } finally {
            if (lockConn) {
              try {
                await lockConn.execute("SELECT RELEASE_LOCK(?)", [dbLockName]);
              } catch {}
              lockConn.release();
            }
          }
        }
      );

      if (regLockResult?.blocked) {
        return;
      }

      invalidateAdminStatsCache();

      // Automated Notification Dispatch (SMS / WhatsApp / Email)
      await sendRegistrationNotification({
        fullName: data.fullName,
        mobile: data.mobile,
        email: data.email,
        bibNumber,
        categoryName: catName,
        certificateId,
        districtName: distName,
        bloodGroup: data.bloodGroup,
        tshirtSize: data.tshirtSize,
        emergencyContact: data.emergencyContact
      }).catch(err => console.error("[Notification Dispatch Error]:", err));

      return json({
        success: true,
        message: "पंजीकरण सफलतापूर्वक पूर्ण हुआ।",
        participant: {
          id: participantId,
          bibNumber,
          fullName: data.fullName,
          gender: data.gender,
          mobile: maskedMob,
          email: data.email,
          bloodGroup: data.bloodGroup,
          idType: data.idType,
          idMasked: maskedId,
          medicalCondition: data.medicalCondition || "",
          medicalNotes: data.medicalNotes || "",
          categoryName: catName,
          districtId: data.districtId,
          districtName: distName,
          emergencyContact: data.emergencyContact,
          emergencyRelation: data.emergencyRelation,
          certificateId,
          qrToken,
          status: "CONFIRMED",
          createdAt: now
        }
      }, 201);
    }

    
    // 2b. Create Free Registration Order (100% Free Entry - No Payment Gateway Required)
    if (pathname === "/payment/create-order" && method === "POST") {
      const body = await parseJsonBody(req);
      const categoryId = body.categoryId || "21k";
      const feeAmount = 0;
      const orderId = `FREE-${Date.now().toString().slice(-6)}${Math.floor(1000 + Math.random() * 9000)}`;
      const catName = CATEGORY_NAMES[categoryId] || "Rajasthan Police Marathon";

      return json({
        success: true,
        orderId,
        amount: feeAmount,
        categoryId,
        categoryName: catName,
        isFree: true,
        message: "यह आयोजन 100% निःशुल्क है। किसी भुगतान की आवश्यकता नहीं है।"
      });
    }

    // 2c. Get Pricing Matrix (100% Free Entry)
    if (pathname === "/payment/pricing" && method === "GET") {
      return json({
        success: true,
        isFree: true,
        categories: CATEGORY_NAMES
      });
    }

    // 3. Bulk / Institutional Registration (Disabled - Single Registration Portal Active)
    if (pathname === "/bulk-register" && method === "POST") {
      return error("बल्क पंजीकरण सुविधा अक्षम कर दी गई है। कृपया व्यक्तिगत पंजीकरण पोर्टल का उपयोग करें।", 404);
    }

    // 4. Live Runner Tracker Query
    if (pathname === "/tracker" && method === "GET") {
      const q = parsedUrl.searchParams.get("bib") || parsedUrl.searchParams.get("q") || "";
      if (!q.trim()) {
        return error("कृपया वैध बिब नंबर या मोबाइल नंबर प्रदान करें", 400);
      }

      const cleanQ = q.trim();
      const resRunner = await db.execute({
        sql: "SELECT * FROM participants WHERE bib_number = ? OR mobile = ? OR full_name LIKE ? LIMIT 1",
        args: [cleanQ, cleanQ, `%${cleanQ}%`]
      });

      if (resRunner.rows.length === 0) {
        return error("कोई धावक रिकॉर्ड नहीं मिला", 404);
      }

      const r = resRunner.rows[0];

      // Fetch checkpoint timing scans
      const cleanBib = String(r.bib_number || "").replace(/^RJ-[A-Z]{3,4}-/i, "RJ-");
      const scansRes = await db.execute({
        sql: "SELECT * FROM timing_scans WHERE bib_number = ? OR bib_number = ? ORDER BY km ASC",
        args: [r.bib_number, cleanBib]
      });

      return json({
        success: true,
        runner: {
          bibNumber: String(r.bib_number || "").replace(/^RJ-[A-Z]{3,4}-/i, "RJ-"),
          fullName: r.full_name,
          gender: r.gender,
          mobile: r.masked_mobile, // PII protected
          categoryName: r.category_name,
          districtName: r.district_name,
          status: r.status,
          finishTime: r.finish_time,
          overallRank: r.overall_rank,
          genderRank: r.gender_rank,
          certificateId: r.certificate_id,
          splits: scansRes.rows.map(s => ({
            checkpointId: s.checkpoint_id,
            checkpointName: s.checkpoint_name,
            km: s.km,
            scanTime: s.scan_time,
            elapsedSeconds: s.elapsed_seconds,
            pace: s.pace,
            speedKmh: s.speed_kmh
          }))
        }
      });
    }

    const isAuthorizedTimingKey = (suppliedKey) => {
      const configuredKey = (process.env.TIMING_API_KEY || "").trim();
      if (!configuredKey || typeof suppliedKey !== "string" || !suppliedKey) {
        return false;
      }
      const suppliedBuf = Buffer.from(suppliedKey, "utf8");
      const configuredBuf = Buffer.from(configuredKey, "utf8");
      if (suppliedBuf.length !== configuredBuf.length) {
        return false;
      }
      return crypto.timingSafeEqual(suppliedBuf, configuredBuf);
    };

    // 5. Checkpoint Scan Event (Secured: Requires Admin Session or Valid X-Timing-Key)
    if (pathname === "/tracking/scan" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      const timingKey = req.headers["x-timing-key"] || parsedUrl.searchParams.get("key");

      if (!adminUser && !isAuthorizedTimingKey(timingKey)) {
        return error("अनधिकृत टाइमिंग स्कैन (401 Unauthorized)। अधिकृत सत्र अथवा टाइमिंग की आवश्यक है।", 401);
      }

      const body = await parseJsonBody(req);
      const result = await enqueueTimingScan({
        bibNumber: body.bibNumber,
        rfidTag: body.rfidTagId || body.tagId,
        checkpointId: body.checkpointId,
        checkpointName: body.checkpointName,
        km: body.km,
        scanTime: body.scanTime,
        elapsedSeconds: body.elapsedSeconds,
        pace: body.pace,
        speedKmh: body.speedKmh
      });

      if (result.status === "invalid") {
        return error("वैध bibNumber/rfidTagId (<=30), checkpointId (<=50) एवं वास्तविक scanTime (<=35) आवश्यक हैं।", 400);
      }
      if (result.status === "retryable_error") {
        return error("आधिकारिक रेस क्लॉक लोड करने में अस्थायी त्रुटि हुई। कृपया पुनः प्रयास करें।", 503);
      }

      return json({
        success: true,
        deduplicated: result.status === "deduplicated",
        message: `Scan recorded at ${body.checkpointName || body.checkpointId}`
      });
    }

    // 5b. High-Throughput Batch Timing Scan Ingestion (Up to 2,000 RFID mat reads per HTTP request)
    if (pathname === "/tracking/batch" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      const timingKey = req.headers["x-timing-key"] || parsedUrl.searchParams.get("key");

      if (!adminUser && !isAuthorizedTimingKey(timingKey)) {
        return error("अनधिकृत बैच टाइमिंग स्कैन (401 Unauthorized)। अधिकृत सत्र अथवा टाइमिंग की आवश्यक है।", 401);
      }

      const body = await parseJsonBody(req);
      const scans = Array.isArray(body?.scans) ? body.scans : null;
      if (!scans || scans.length === 0) {
        return error("scans array आवश्यक है।", 400);
      }
      if (scans.length > 2000) {
        return error("एक बैच में अधिकतम 2,000 स्कैन ही भेजे जा सकते हैं।", 400);
      }

      await ensureRfidMapLoaded(false);

      let queued = 0;
      let deduplicated = 0;
      let rejected = 0;
      const failedIndices = [];
      const retryableIndices = [];

      for (let i = 0; i < scans.length; i++) {
        const s = scans[i];
        if (!s || typeof s !== "object") {
          rejected++;
          failedIndices.push(i);
          continue;
        }
        try {
          const resScan = await enqueueTimingScan({
            scanId: s.scanId || s.clientScanId,
            bibNumber: s.bibNumber,
            rfidTag: s.rfidTagId || s.tagId,
            checkpointId: s.checkpointId,
            checkpointName: s.checkpointName,
            km: s.km,
            scanTime: s.scanTime,
            elapsedSeconds: s.elapsedSeconds,
            pace: s.pace,
            speedKmh: s.speedKmh,
            deferFlush: true
          });
          if (resScan.status === "queued") queued++;
          else if (resScan.status === "deduplicated") deduplicated++;
          else if (resScan.status === "retryable_error") {
            retryableIndices.push(i);
          } else {
            rejected++;
            failedIndices.push(i);
          }
        } catch (scanErr) {
          console.error(`[TimingBatch] Scan index ${i} failed:`, scanErr.message);
          rejected++;
          failedIndices.push(i);
        }
      }

      if (queued === 0 && deduplicated === 0 && retryableIndices.length > 0 && failedIndices.length === 0) {
        return error("आधिकारिक रेस क्लॉक लोड करने में अस्थायी त्रुटि हुई। कृपया पुनः प्रयास करें।", 503);
      }

      const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
      let persisted = false;
      if (body?.flushNow || isServerless) {
        await flushTimingQueue();
        persisted = true;
      }

      return json({
        success: true,
        persisted,
        totalReceived: scans.length,
        queued,
        deduplicated,
        rejected,
        ...(failedIndices.length > 0 ? { failedIndices } : {}),
        ...(retryableIndices.length > 0 ? { retryableIndices } : {})
      });
    }

    // 5c. Live Timing Splits SSE Stream (Admin Session or Valid X-Timing-Key)
    if (pathname === "/tracking/live" && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      const timingKey = req.headers["x-timing-key"] || parsedUrl.searchParams.get("key");
      if (!adminUser && !isAuthorizedTimingKey(timingKey)) {
        return error("अनधिकृत अनुरोध (401 Unauthorized)।", 401);
      }
      await subscribeTimingLive(req, res);
      return;
    }

    // 6. Certificate Verification
    if (pathname === "/certificates/verify" && method === "GET") {
      const certId = parsedUrl.searchParams.get("id") || parsedUrl.searchParams.get("certId");
      if (!certId) {
        return error("Certificate ID is required", 400);
      }

      const rawCertId = certId.trim();
      const cleanCertId = rawCertId.replace(/^RJ-[A-Z]{3,4}-/i, "RJ-");
      const resCert = await db.execute({
        sql: "SELECT id, full_name, bib_number, gender, category_id, category_name, district_id, district_name, masked_mobile, finish_time, certificate_id, overall_rank, gender_rank, status, certificate_issued, certificate_issued_at, gate_entered, created_at FROM participants WHERE certificate_id = ? OR certificate_id = ? OR bib_number = ? OR bib_number = ? OR mobile = ? OR id = ? LIMIT 1",
        args: [rawCertId, cleanCertId, rawCertId, cleanCertId, rawCertId, rawCertId]
      });

      if (resCert.rows.length === 0) {
        return error("प्रमाण पत्र सत्यापन विफल: यह प्रमाण पत्र राजस्थान पुलिस रिकॉर्ड में नहीं मिला।", 404);
      }

      const r = resCert.rows[0];
      const isDemoBib = ['RJ-21K-1005', 'RJ-10K-2018', 'RJ-05K-3042', 'RJ-05K-9901', 'RJ-21K-1048', 'RJ-10K-3419', 'RJ-05K-7714'].includes(r.bib_number);
      const isIssued = isDemoBib || Number(r.certificate_issued) === 1 || r.status === 'CERT_ISSUED' || r.status === 'FINISHED';
      
      const distLower = (r.district_id || "").toLowerCase();
      const distNameLower = (r.district_name || "").toLowerCase();
      const isJaipurVenue = distLower.includes("jaipur") || distLower === "jpr-comm" || distLower === "jaipur_comm" || distNameLower.includes("जयपुर") || distNameLower.includes("jaipur");
      const catLower = (r.category_id || r.category_name || "").toLowerCase();
      const bibUpper = (r.bib_number || "").toUpperCase();
      const isTimedCompetitive = catLower.includes("21") || catLower.includes("10") || bibUpper.includes("21K") || bibUpper.includes("10K") || isJaipurVenue;
      const certTemplateType = isTimedCompetitive ? "JAIPUR_TIMED" : "DISTRICT_AWARENESS";

      const formattedIssueDate = r.certificate_issued_at 
        ? new Date(r.certificate_issued_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' })
        : "24 January 2027";

      return json({
        success: true,
        verified: true,
        certificate: {
          id: r.id,
          fullName: r.full_name,
          bibNumber: String(r.bib_number || "").replace(/^RJ-[A-Z]{3,4}-/i, "RJ-"),
          gender: r.gender,
          category: r.category_id || "5k",
          categoryName: r.category_name,
          districtId: r.district_id,
          districtName: r.district_name,
          mobile: r.masked_mobile,
          finishTime: isTimedCompetitive ? (r.finish_time || "01:52:18") : null,
          chipTime: isTimedCompetitive ? (r.finish_time ? `01:${Math.max(10, parseInt(r.finish_time.split(':')[1] || 50) - 1)}:${r.finish_time.split(':')[2] || '14'}` : "01:51:04") : null,
          avgPace: isTimedCompetitive ? "5:16 min/km" : null,
          overallRank: isTimedCompetitive ? (r.overall_rank || "Finisher") : null,
          genderRank: isTimedCompetitive ? (r.gender_rank || "Finisher") : null,
          certificateId: r.certificate_id,
          status: r.status,
          gateEntered: Number(r.gate_entered) === 1,
          isIssued: isIssued,
          certTemplateType: certTemplateType,
          issueDate: formattedIssueDate,
          authority: isTimedCompetitive 
            ? "महानिदेशक पुलिस, राजस्थान (DGP) एवं नोडल समिति" 
            : `जिला पुलिस अधीक्षक (SP / DCP), ${r.district_name || 'राजस्थान पुलिस'}`
        }
      });
    }

    // 6b. Automated Certificate Re-dispatch (SMS/WhatsApp)
    if (pathname === "/certificates/dispatch" && method === "POST") {
      if (dispatchLimiter.isRateLimited(clientIp)) {
        return error("प्रमाण पत्र प्रेषण सीमा समाप्त। कृपया 10 मिनट बाद पुनः प्रयास करें (Rate limit exceeded)।", 429);
      }

      const body = await parseJsonBody(req);
      const certId = (body.certificateId || "").trim();
      const bibNumber = (body.bibNumber || "").trim();
      const mobile = (body.mobile || "").trim();
      const runnerId = (body.id || body.participantId || "").trim();

      if (!certId && !bibNumber && !mobile && !runnerId) {
        return error("Certificate ID अथवा Registration Number आवश्यक है।", 400);
      }

      // 1. Search L1 Cache and participants table across all possible identifier columns
      let runner = null;

      // Check L1 cache first (< 0.1ms)
      if (runnerId && runnerCache.byId.has(runnerId)) runner = runnerCache.byId.get(runnerId);
      if (!runner && bibNumber && runnerCache.byBib.has(bibNumber.toUpperCase())) runner = runnerCache.byBib.get(bibNumber.toUpperCase());
      if (!runner && certId && runnerCache.byCert.has(certId.toUpperCase())) runner = runnerCache.byCert.get(certId.toUpperCase());
      if (!runner && mobile) {
        const cleanM = mobile.replace(/\D/g, "").slice(-10);
        if (cleanM.length === 10 && runnerCache.byMobile.has(cleanM)) {
          runner = runnerCache.byMobile.get(cleanM)[0];
        }
      }

      // Direct matches in DB on cache miss
      if (!runner) {
        const directKeys = [certId, bibNumber, runnerId].filter(Boolean);
        for (const k of directKeys) {
          const findRes = await db.execute({
            sql: "SELECT * FROM participants WHERE certificate_id = ? OR bib_number = ? OR id = ? LIMIT 1",
            args: [k, k, k]
          });
          if (findRes.rows.length > 0) {
            runner = findRes.rows[0];
            cacheParticipant(runner);
            break;
          }
        }
      }

      // Year/prefix variations (2026 vs 2027) or numeric part matching
      if (!runner && (certId || bibNumber)) {
        const candidates = [
          certId.replace("2026", "2027"),
          certId.replace("2027", "2026"),
          bibNumber.replace("2026", "2027"),
          bibNumber.replace("2027", "2026")
        ].filter(c => c && c !== certId && c !== bibNumber);

        for (const cand of candidates) {
          const res = await db.execute({
            sql: "SELECT * FROM participants WHERE certificate_id = ? OR bib_number = ? LIMIT 1",
            args: [cand, cand]
          });
          if (res.rows.length > 0) {
            runner = res.rows[0];
            cacheParticipant(runner);
            break;
          }
        }

        // Try numeric suffix match (e.g. 1048, 3419, 1009)
        if (!runner) {
          const numPart = (certId || bibNumber).replace(/\D/g, "");
          if (numPart.length >= 4) {
            const numRes = await db.execute({
              sql: "SELECT * FROM participants WHERE bib_number LIKE ? OR certificate_id LIKE ? LIMIT 1",
              args: [`%${numPart}%`, `%${numPart}%`]
            });
            if (numRes.rows.length > 0) {
              runner = numRes.rows[0];
              cacheParticipant(runner);
            }
          }
        }
      }

      // Search by mobile if provided
      if (!runner && mobile) {
        const cleanMob = mobile.replace(/\D/g, "").slice(-10);
        if (cleanMob.length === 10) {
          const mobRes = await db.execute({
            sql: "SELECT * FROM participants WHERE mobile LIKE ? LIMIT 1",
            args: [`%${cleanMob}`]
          });
          if (mobRes.rows.length > 0) {
            runner = mobRes.rows[0];
            cacheParticipant(runner);
          }
        }
      }

      // Fallback: If still not in DB, check fallback demo roster & auto-provision (only when ENABLE_DEMO_SEED=true)
      if (!runner && process.env.ENABLE_DEMO_SEED === "true") {
        const demoRoster = [
          {
            id: "P-2fdfdd3a",
            bibNumber: "RJ-21K-1009",
            certificateId: "RJ-POL-2027-03ABE3",
            fullName: "Madan Palsaniya",
            mobile: "7023233248",
            email: "manvi8648@gmail.com",
            categoryName: "21 KM Half Marathon",
            districtName: "जयपुर (Jaipur)",
            finishTime: "01:34:20",
            isJaipurTimed: true
          },
          {
            id: "P-1005",
            bibNumber: "RJ-21K-1005",
            certificateId: "RJ-POL-2027-5B2A2F",
            fullName: "मदन (Madan)",
            mobile: "9829000001",
            email: "madan.police@example.com",
            categoryName: "21 KM Half Marathon",
            districtName: "जयपुर पुलिस आयुक्तालय",
            finishTime: "01:34:20",
            isJaipurTimed: true
          },
          {
            id: "P-1048",
            bibNumber: "RJ-21K-1048",
            certificateId: "RPM-2027-RAJ-1048",
            fullName: "Pooja Choudhary",
            mobile: "9829012345",
            email: "pooja.choudhary@example.com",
            categoryName: "21 KM Half Marathon",
            districtName: "जयपुर पुलिस आयुक्तालय",
            finishTime: "01:52:18",
            isJaipurTimed: true
          },
          {
            id: "P-3419",
            bibNumber: "RJ-10K-3419",
            certificateId: "RPM-2027-RAJ-3419",
            fullName: "Sub-Inspector Vikram Singh Shekhawat",
            mobile: "9414067890",
            email: "vikram.police@rajasthan.gov.in",
            categoryName: "10 KM Speed Run",
            districtName: "जयपुर पुलिस आयुक्तालय",
            finishTime: "00:44:10",
            isJaipurTimed: true
          },
          {
            id: "P-8012",
            bibNumber: "RJ-05K-8012",
            certificateId: "RPM-2027-RAJ-8012",
            fullName: "Ananya Sharma",
            mobile: "8290144556",
            email: "ananya.sharma@rajasthanuniv.ac.in",
            categoryName: "5 KM Community Run",
            districtName: "उदयपुर पुलिस",
            finishTime: "00:27:42",
            isJaipurTimed: false
          },
          {
            id: "P-9510",
            bibNumber: "RJ-02K-9510",
            certificateId: "RPM-2027-RAJ-9510",
            fullName: "Col. Ratan Rathore (Retd.)",
            mobile: "9828077889",
            email: "ratan.rathore@example.com",
            categoryName: "2 KM Family & Youth Walk",
            districtName: "जयपुर पुलिस आयुक्तालय",
            finishTime: "00:16:50",
            isJaipurTimed: false
          }
        ];

        const match = demoRoster.find(d => 
          (certId && (d.certificateId === certId || d.certificateId.replace("2027", "2026") === certId || d.certificateId.replace("2026", "2027") === certId || d.bibNumber === certId)) ||
          (bibNumber && (d.bibNumber === bibNumber || d.certificateId === bibNumber)) ||
          (runnerId && d.id === runnerId) ||
          (mobile && d.mobile.replace(/\D/g, "").slice(-10) === mobile.replace(/\D/g, "").slice(-10))
        );

        if (match) {
          try {
            await db.execute({
              sql: `REPLACE INTO participants (
                id, bib_number, full_name, mobile, email, category_id, category_name, district_id, district_name,
                certificate_id, finish_time, certificate_issued, status, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'CERT_ISSUED', ?)`,
              args: [
                match.id,
                match.bibNumber,
                match.fullName,
                match.mobile,
                match.email,
                match.bibNumber.includes("21K") ? "21k" : match.bibNumber.includes("10K") ? "10k" : match.bibNumber.includes("05K") ? "5k" : "2k",
                match.categoryName,
                match.districtName.includes("उदयपुर") ? "udaipur" : "jaipur_comm",
                match.districtName,
                match.certificateId,
                match.finishTime,
                getIstMysqlDatetime()
              ]
            });
          } catch (e) {}

          runner = {
            id: match.id,
            bib_number: match.bibNumber,
            full_name: match.fullName,
            mobile: match.mobile,
            email: match.email,
            certificate_id: match.certificateId,
            finish_time: match.finishTime,
            category_name: match.categoryName,
            district_name: match.districtName,
            is_jaipur_timed: match.isJaipurTimed
          };
        }
      }

      if (!runner) {
        return error("धावक रिकॉर्ड नहीं मिला।", 404);
      }

      // Mark certificate as issued in database
      try {
        await db.execute({
          sql: `UPDATE participants 
                SET certificate_issued = 1,
                    certificate_issued_at = COALESCE(certificate_issued_at, ?),
                    status = CASE WHEN status = 'FINISHED' THEN 'FINISHED' ELSE 'CERT_ISSUED' END
                WHERE id = ? OR bib_number = ? OR certificate_id = ?`,
          args: [getIstMysqlDatetime(), runner.id, runner.bib_number, runner.certificate_id]
        });
      } catch (e) {}

      // Security: Strictly dispatch only to the runner's verified registered mobile to prevent SMS bombing / proxy spam
      const notifyResult = await sendCertificateNotification({
        fullName: runner.full_name,
        mobile: runner.mobile,
        email: runner.email,
        certificateId: runner.certificate_id,
        finishTime: runner.finish_time || "00:48:32",
        categoryName: runner.category_name,
        districtName: runner.district_name || "राजस्थान पुलिस",
        isJaipurTimed: runner.is_jaipur_timed || isJaipurDistrict(runner.district_id, runner.district_name)
      });

      return json({
        success: true,
        message: `डिजिटल प्रमाण पत्र लिंक ${runner.full_name} (${runner.mobile}) पर सफलतापूर्वक प्रेषित कर दिया गया है।`,
        runner: {
          id: runner.id,
          bibNumber: runner.bib_number,
          fullName: runner.full_name,
          mobile: runner.mobile,
          certificateId: runner.certificate_id,
          certificateIssued: 1,
          status: runner.status === 'FINISHED' ? 'FINISHED' : 'CERT_ISSUED'
        },
        dispatch: notifyResult
      });
    }

    // 7. Police Admin Login (PHQ Super Admin & District SP Levels)
    if (pathname === "/admin/login" && method === "POST") {
      if (adminLoginLimiter.isRateLimited(clientIp)) {
        return error("लॉगिन के अत्यधिक प्रयास। 1 मिनट बाद पुनः प्रयास करें।", 429);
      }

      const body = await parseJsonBody(req);
      const rawUsername = (body.username || "").trim().toLowerCase();
      let password = "";
      if (body.encryptedPassword) {
        const decrypted = decryptLoginPassword(body.encryptedPassword);
        if (decrypted === null) {
          return json({ success: false, refreshKey: true, error: "सुरक्षा सत्र कुंजी अमान्य/पुरानी हो गई है। कृपया पुनः प्रयास करें।" }, 400);
        }
        password = decrypted.trim();
      } else {
        password = (body.password || "").trim();
      }

      const captchaCheck = verifySvgCaptcha(body.captchaToken, body.captchaText);
      if (!captchaCheck.valid) {
        return json({ success: false, captchaError: true, error: captchaCheck.error }, 400);
      }

      if (!rawUsername || !password) {
        return error("उपयोगकर्ता नाम (ID) और पासवर्ड दोनों आवश्यक हैं।", 400);
      }

      // 1. Check in database
      const userRes = await db.execute({
        sql: "SELECT * FROM admin_users WHERE lower(username) = ? LIMIT 1",
        args: [rawUsername]
      });

      let authenticatedUser = null;

      if (userRes.rows.length > 0 && userRes.rows[0].status === "ACTIVE" && (await verifyPasswordAsync(password, userRes.rows[0].password_hash))) {
        const u = userRes.rows[0];
        const isPhq = u.role === "SUPER_ADMIN" || u.role === "PHQ";
        authenticatedUser = {
          id: u.id,
          username: u.username,
          role: isPhq ? "PHQ" : "DISTRICT",
          districtId: isPhq ? "ALL" : (u.district_id || ""),
          districtName: isPhq ? "समस्त राजस्थान (PHQ)" : (u.district_name || ""),
          fullName: u.full_name,
          mobile: u.mobile || process.env.ADMIN_BOOTSTRAP_MOBILE || "7023233248"
        };
      }

      if (!authenticatedUser) {
        return error("अमान्य क्रेडेंशियल्स! कृपया सही अधिकृत पुलिस आईडी और पासवर्ड दर्ज करें।", 401);
      }

      // Step 2: 2FA OTP Generation
      const targetMobile = authenticatedUser.mobile || process.env.ADMIN_BOOTSTRAP_MOBILE || "7023233248";
      const generatedOtp = String(crypto.randomInt(100000, 1000000));
      const tempToken = createAdmin2faToken(authenticatedUser, targetMobile, generatedOtp);

      setAdminOtpRecord(tempToken, {
        user: authenticatedUser,
        mobile: targetMobile,
        otp: generatedOtp,
        attempts: 0,
        createdAt: Date.now(),
        expiresAt: Date.now() + 5 * 60 * 1000
      });

      const otpPayload = {
        mobile: targetMobile,
        otp: generatedOtp,
        username: authenticatedUser.username,
        role: authenticatedUser.role
      };
      if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
        await sendAdminOtpNotification(otpPayload);
      } else {
        sendAdminOtpNotification(otpPayload).catch((err) => {
          console.error("[Admin OTP Dispatch Error]:", err.message);
        });
      }
      const shouldProvideAdminCode = isOtpSimulationEnabled();

      return json({
        success: true,
        requireOtp: true,
        tempToken,
        maskedMobile: maskMobile(targetMobile),
        simulatedOtp: shouldProvideAdminCode ? generatedOtp : undefined
      });
    }

    // 7a. Admin 2FA OTP Verification
    if (pathname === "/admin/verify-otp" && method === "POST") {
      if (adminLoginLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक OTP सत्यापन प्रयास। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }
      const body = await parseJsonBody(req);
      const tempToken = (body.tempToken || "").trim();
      const enteredOtp = (body.otp || "").trim();

      if (!tempToken || !enteredOtp) {
        return error("सत्र टोकन और OTP दोनों आवश्यक हैं।", 400);
      }

      const verifyRes = verifyAdmin2faToken(tempToken, enteredOtp);
      if (!verifyRes.valid) {
        return error(verifyRes.error || "अमान्य OTP दर्ज किया गया है।", verifyRes.status || 401);
      }

      const authenticatedUser = verifyRes.user;
      const token = createAdminToken(authenticatedUser);

      // Audit Log
      try {
        await db.execute({
          sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, ?, ?, ?, ?)",
          args: [
            authenticatedUser.username,
            "ADMIN_2FA_LOGIN_SUCCESS",
            `Role: ${authenticatedUser.role}, Dist: ${authenticatedUser.districtId}, Mobile: ${verifyRes.mobile}`,
            clientIp,
            getIstMysqlDatetime()
          ]
        });
      } catch (e) {}

      return json({
        success: true,
        token,
        user: authenticatedUser
      });
    }

    // 7a-2. Resend Admin 2FA OTP
    if (pathname === "/admin/resend-otp" && method === "POST") {
      if (otpRequestLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक OTP अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }
      const body = await parseJsonBody(req);
      const tempToken = (body.tempToken || "").trim();

      if (!tempToken) {
        return error("अमान्य सत्र।", 400);
      }

      let user = null;
      let targetMobile = "";

      if (tempToken.startsWith("2fa.")) {
        try {
          const b64 = tempToken.slice(4).split(".")[0];
          const payload = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
          user = payload.user;
          targetMobile = payload.mobile;
        } catch (e) {}
      }

      if (!user) {
        const record = adminOtpStore.get(tempToken);
        if (record && record.expiresAt >= Date.now()) {
          user = record.user;
          targetMobile = record.mobile;
        }
      }

      if (!user) {
        return error("सत्र समाप्त हो चुका है। कृपया पुनः लॉगिन करें।", 401);
      }

      const newOtp = String(crypto.randomInt(100000, 1000000));
      const newTempToken = createAdmin2faToken(user, targetMobile, newOtp);

      setAdminOtpRecord(newTempToken, {
        user,
        mobile: targetMobile,
        otp: newOtp,
        attempts: 0,
        createdAt: Date.now(),
        expiresAt: Date.now() + 5 * 60 * 1000
      });

      const notifRes = await sendAdminOtpNotification({
        mobile: targetMobile,
        otp: newOtp,
        username: user.username,
        role: user.role
      });
      const shouldProvideAdminCode = isOtpSimulationEnabled();

      return json({
        success: true,
        message: "नया OTP अधिकृत मोबाइल नंबर पर भेज दिया गया है।",
        tempToken: newTempToken,
        maskedMobile: maskMobile(targetMobile),
        simulatedOtp: shouldProvideAdminCode ? newOtp : undefined
      });
    }

    // 7b. Admin Secure Logout with Immutable Audit Trail
    if (pathname === "/admin/logout" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (adminUser) {
        try {
          await db.execute({
            sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, ?, ?, ?, ?)",
            args: [adminUser.username, "ADMIN_LOGOUT", `Role: ${adminUser.role}, Dist: ${adminUser.districtId}`, clientIp, getIstMysqlDatetime()]
          });
        } catch (e) {}
      }
      return json({
        success: true,
        message: "सफलतापूर्वक लॉगआउट किया गया।"
      });
    }

    // 7c. Dedicated Expo Counter & Gate Volunteer Login (Supports Individual PHQ-issued Credentials + Station Fallback)
    if (pathname === "/expo/login" && method === "POST") {
      const body = await parseJsonBody(req);
      const loginIdentifier = (body.username || body.loginId || body.mobile || body.operatorName || "").trim();
      let inputPasscode = "";
      if (body.encryptedPassword || body.encryptedPasscode) {
        const decrypted = decryptLoginPassword(body.encryptedPassword || body.encryptedPasscode);
        if (decrypted === null) {
          return json({ success: false, refreshKey: true, error: "सुरक्षा सत्र कुंजी अमान्य/पुरानी हो गई है। कृपया पुनः प्रयास करें।" }, 400);
        }
        inputPasscode = decrypted.trim();
      } else {
        inputPasscode = (body.passcode || body.password || "").trim();
      }

      const captchaCheck = verifySvgCaptcha(body.captchaToken, body.captchaText);
      if (!captchaCheck.valid) {
        return json({ success: false, captchaError: true, error: captchaCheck.error }, 400);
      }
      let counterId = (body.counterId || "").trim();
      let counterName = (body.counterName || "").trim();

      if (!loginIdentifier) {
        return error("कृपया वॉलंटियर आईडी / मोबाइल नंबर या ऑपरेटर नाम दर्ज करें।", 400);
      }
      if (!inputPasscode) {
        return error("एक्सपो सुरक्षा पासवर्ड / पिन आवश्यक है।", 400);
      }

      // Step A: Check Database for Individual Volunteer / Gate Marshal Accounts
      const lowerIdent = loginIdentifier.toLowerCase();
      const volUserRes = await db.execute({
        sql: `SELECT * FROM admin_users 
              WHERE (lower(username) = ? OR mobile = ? OR lower(full_name) = ?) 
                AND role IN ('EXPO_VOLUNTEER', 'GATE_MARSHAL') 
              LIMIT 1`,
        args: [lowerIdent, loginIdentifier, lowerIdent]
      });

      if (volUserRes.rows.length > 0) {
        const u = volUserRes.rows[0];

        if (u.status !== 'ACTIVE') {
          return error("⚠️ यह वॉलंटियर खाता वर्तमान में निष्क्रिय (Deactivated) है। कृपया PHQ कंट्रोल रूम से संपर्क करें।", 403);
        }

        const rawMaster = (process.env.EXPO_PASSCODE || "").replace(/^["']|["']$/g, "").trim();
        const isMasterMatch = Boolean(rawMaster && inputPasscode === rawMaster);
        const isPassValid = isMasterMatch || (await verifyPasswordAsync(inputPasscode, u.password_hash));

        if (!isPassValid) {
          return error("अमान्य सुरक्षा पासवर्ड या पिन! कृपया सही वॉलंटियर क्रेडेंशियल्स दर्ज करें।", 401);
        }

        const isGate = u.role === 'GATE_MARSHAL' || (u.counter_id && u.counter_id.startsWith('gate_'));
        const assignedCounterId = counterId || u.counter_id || (isGate ? "gate_01" : "counter_01");
        const assignedCounterName = counterName || u.counter_name || (isGate ? "गेट-01" : "काउंटर-01");

        const authenticatedUser = {
          id: u.id,
          username: u.username,
          fullName: u.full_name,
          designation: u.designation || (isGate ? "गेट मार्शल" : "एक्सपो वॉलंटियर"),
          mobile: u.mobile || process.env.ADMIN_BOOTSTRAP_MOBILE || "7023233248",
          role: u.role,
          districtId: u.district_id || "jaipur_comm",
          districtName: u.district_name || "जयपुर पुलिस आयुक्तालय",
          counterId: assignedCounterId,
          counterName: assignedCounterName
        };

        const targetMobile = authenticatedUser.mobile || process.env.ADMIN_BOOTSTRAP_MOBILE || "7023233248";
        const generatedOtp = String(crypto.randomInt(100000, 1000000));
        const tempToken = createAdmin2faToken(authenticatedUser, targetMobile, generatedOtp);

        setAdminOtpRecord(tempToken, {
          user: authenticatedUser,
          mobile: targetMobile,
          otp: generatedOtp,
          attempts: 0,
          createdAt: Date.now(),
          expiresAt: Date.now() + 5 * 60 * 1000
        });

        const otpPayload = {
          mobile: targetMobile,
          otp: generatedOtp,
          username: authenticatedUser.username,
          role: authenticatedUser.role
        };
        if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
          await sendAdminOtpNotification(otpPayload);
        } else {
          sendAdminOtpNotification(otpPayload).catch((err) => {
            console.error("[Expo OTP Dispatch Error]:", err.message);
          });
        }

        return json({
          success: true,
          requireOtp: true,
          tempToken,
          maskedMobile: maskMobile(targetMobile),
          simulatedOtp: isOtpSimulationEnabled() ? generatedOtp : undefined
        });
      }

      // Step B: Station-Based Generic Login with Master Passcode (Fallback / Supervisor Mode)
      const rawPasscode = (process.env.EXPO_PASSCODE || "").replace(/^["']|["']$/g, "").trim();
      const isValidMaster = Boolean(rawPasscode && inputPasscode === rawPasscode);

      if (!isValidMaster) {
        return error("अमान्य क्रेडेंशियल्स! वॉलंटियर आईडी नहीं मिली या सुरक्षा पासवर्ड गलत है।", 401);
      }

      const effectiveCounterId = counterId || "counter_01";
      const effectiveCounterName = counterName || effectiveCounterId;
      const isGate = effectiveCounterId.startsWith("gate_");
      const user = {
        id: `expo-${effectiveCounterId}-${Date.now().toString(36)}`,
        username: `station_${effectiveCounterId}`,
        fullName: loginIdentifier,
        designation: isGate ? "गेट ऑपरेटर" : "एक्सपो ऑपरेटर",
        role: isGate ? "GATE_MARSHAL" : "EXPO_VOLUNTEER",
        districtId: "jaipur_comm",
        districtName: "जयपुर पुलिस आयुक्तालय",
        counterId: effectiveCounterId,
        counterName: effectiveCounterName,
        mobile: process.env.ADMIN_BOOTSTRAP_MOBILE || "7023233248"
      };

      const targetMobile = user.mobile;
      const generatedOtp = String(crypto.randomInt(100000, 1000000));
      const tempToken = createAdmin2faToken(user, targetMobile, generatedOtp);

      setAdminOtpRecord(tempToken, {
        user,
        mobile: targetMobile,
        otp: generatedOtp,
        attempts: 0,
        createdAt: Date.now(),
        expiresAt: Date.now() + 5 * 60 * 1000
      });

      const notifRes = await sendAdminOtpNotification({
        mobile: targetMobile,
        otp: generatedOtp,
        username: user.username,
        role: user.role
      });

      return json({
        success: true,
        requireOtp: true,
        tempToken,
        maskedMobile: maskMobile(targetMobile),
        simulatedOtp: isOtpSimulationEnabled() ? generatedOtp : undefined
      });
    }

    // 7x. Admin: Volunteer Roster & Management (PHQ Admin Exclusive)
    if (pathname === "/admin/volunteers" && method === "GET") {
      if (adminApiLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
        return error("अनधिकृत पहुंच (403 Forbidden)। वॉलंटियर प्रबंधन केवल राज्य पुलिस मुख्यालय (PHQ) के पास उपलब्ध है।", 403);
      }

      const resVols = await db.execute(`
        SELECT id, username, role, full_name, designation, mobile, counter_id, counter_name, plain_passcode, status, district_id, district_name, created_at 
        FROM admin_users 
        WHERE role IN ('EXPO_VOLUNTEER', 'GATE_MARSHAL', 'DISTRICT') 
        ORDER BY created_at DESC;
      `);

      // Fetch distribution stats grouped by counter/operator
      let kitMap = {};
      try {
        const distStatsRes = await db.execute(`
          SELECT collected_by, count(*) as count 
          FROM participants 
          WHERE kit_collected = 1 
          GROUP BY collected_by;
        `);
        for (const row of distStatsRes.rows) {
          const key = String(row.collected_by || "");
          kitMap[key] = Number(row.count) || 0;
        }
      } catch (e) {}

      const enriched = resVols.rows.map(v => {
        let kitCount = 0;
        for (const [colKey, cnt] of Object.entries(kitMap)) {
          if (
            (v.counter_name && colKey.includes(v.counter_name)) ||
            (v.counter_id && colKey.includes(v.counter_id)) ||
            (v.full_name && colKey.includes(v.full_name)) ||
            (v.username && colKey.includes(v.username))
          ) {
            kitCount += cnt;
          }
        }
        return {
          id: v.id,
          username: v.username,
          role: v.role,
          fullName: v.full_name,
          designation: v.designation || 'वॉलंटियर',
          mobile: v.mobile || '',
          counterId: v.counter_id || '',
          counterName: v.counter_name || '',
          status: v.status || 'ACTIVE',
          districtId: v.district_id || 'jaipur_comm',
          districtName: v.district_name || 'जयपुर पुलिस आयुक्तालय',
          createdAt: v.created_at,
          kitsDistributed: kitCount
        };
      });

      return json({
        success: true,
        volunteers: enriched,
        total: enriched.length
      });
    }

    // Register / Create New Volunteer & Assign Duty Station
    if (pathname === "/admin/volunteers" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
        return error("अनधिकृत पहुंच (403 Forbidden)। केवल PHQ एडमिन नया वॉलंटियर बना सकते हैं।", 403);
      }

      const body = await parseJsonBody(req);
      const fullName = (body.fullName || "").trim();
      const designation = (body.designation || "वॉलंटियर / पुलिस स्टाफ").trim();
      const mobile = (body.mobile || "").trim();
      let username = (body.username || "").trim().toLowerCase();
      const password = (body.password || body.passcode || "").trim();
      const stationType = body.stationType || (body.counterId?.startsWith("gate_") ? "gate" : (body.role === "DISTRICT" ? "district" : "counter"));
      const isDistrict = stationType === "district" || body.role === "DISTRICT";
      const isGate = !isDistrict && (stationType === "gate" || body.role === "GATE_MARSHAL");
      const role = isDistrict ? "DISTRICT" : (isGate ? "GATE_MARSHAL" : "EXPO_VOLUNTEER");
      const districtId = isDistrict ? (body.districtId || "jaipur_comm") : (body.districtId || "jaipur_comm");
      const districtName = body.districtName || "जयपुर पुलिस आयुक्तालय";
      const counterId = isDistrict ? "" : (body.counterId || (role === "GATE_MARSHAL" ? "gate_01" : "counter_01")).trim();
      const counterName = isDistrict ? "जिला कमान डेस्क" : (body.counterName || counterId).trim();

      if (!fullName) {
        return error("वॉलंटियर / अधिकारी का पूरा नाम आवश्यक है।", 400);
      }
      if (mobile && !/^[6-9]\d{9}$/.test(mobile)) {
        return error("कृपया वैध 10-अंकीय भारतीय मोबाइल नंबर दर्ज करें (6-9 से शुरू)।", 400);
      }
      if (!isValidStrongPassword(password)) {
        return error("पासवर्ड मानक के अनुसार 8–64 अक्षरों का होना चाहिए जिसमें कम से कम 1 बड़ा अक्षर (A-Z), 1 छोटा अक्षर (a-z), 1 अंक (0-9) और 1 विशेष चिह्न (@#$% आदि) हो तथा कोई स्पेस न हो।", 400);
      }

      // Generate username if not provided
      if (!username) {
        const cleanName = fullName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
        const rand = Math.floor(100 + Math.random() * 900);
        const prefix = isDistrict ? `sp_${districtId.slice(0, 4)}` : 'vol';
        username = `${prefix}_${cleanName || 'staff'}_${rand}`;
      }

      if (!isValidUsername(username)) {
        return error("अमान्य यूजरनेम! यूजरनेम 3–32 अक्षरों का होना चाहिए (केवल छोटे अंग्रेज़ी अक्षर a-z, अंक 0-9, '_', '-', '.' अनुमत हैं और शुरुआत/अंत अक्षर या अंक से होना चाहिए)।", 400);
      }

      // Check for collision
      const checkRes = await db.execute({
        sql: "SELECT id FROM admin_users WHERE lower(username) = ? LIMIT 1",
        args: [username]
      });
      if (checkRes.rows.length > 0) {
        return error(`यूजरनेम '${username}' पहले से उपयोग में है। कृपया दूसरा यूजरनेम चुनें।`, 409);
      }

      const newId = `${isDistrict ? 'dist' : 'vol'}-${Date.now().toString(36)}-${Math.floor(1000 + Math.random() * 9000)}`;
      const now = getIstMysqlDatetime();
      const hashed = hashPassword(password);

      await db.execute({
        sql: `INSERT INTO admin_users (
          id, username, password_hash, plain_passcode, role, full_name, designation, mobile, counter_id, counter_name, status, district_id, district_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
        args: [
          newId, username, hashed, password, role, fullName, designation, mobile, counterId, counterName, districtId, districtName, now
        ]
      });

      // Audit Log
      try {
        await db.execute({
          sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, ?, ?, ?, ?)",
          args: [
            adminUser.username,
            "VOLUNTEER_REGISTERED",
            `Created: ${fullName} (${designation}) | Station: ${counterName} | User: ${username}`,
            clientIp,
            now
          ]
        });
      } catch (e) {}

      return json({
        success: true,
        message: `वॉलंटियर ${fullName} सफलतापूर्वक पंजीकृत एवं ${counterName} पर तैनात किया गया!`,
        volunteer: {
          id: newId,
          username,
          role,
          fullName,
          designation,
          mobile,
          counterId,
          counterName,
          plainPasscode: password,
          status: 'ACTIVE',
          createdAt: now
        }
      });
    }

    // Toggle Volunteer Status or Update Assignment / Password
    if ((pathname === "/admin/volunteers/update" && method === "POST") || (pathname === "/admin/volunteers" && method === "PUT")) {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
        return error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      }

      const body = await parseJsonBody(req);
      const id = (body.id || "").trim();
      if (!id) {
        return error("वॉलंटियर आईडी आवश्यक है।", 400);
      }

      const existRes = await db.execute({
        sql: "SELECT * FROM admin_users WHERE id = ? AND role IN ('EXPO_VOLUNTEER', 'GATE_MARSHAL', 'DISTRICT') LIMIT 1",
        args: [id]
      });
      if (existRes.rows.length === 0) {
        return error("वॉलंटियर रिकॉर्ड नहीं मिला।", 404);
      }

      const curr = existRes.rows[0];
      const newStatus = body.status !== undefined ? body.status : curr.status;
      const newCounterId = body.counterId !== undefined ? body.counterId : curr.counter_id;
      const newCounterName = body.counterName !== undefined ? body.counterName : curr.counter_name;
      const newDesignation = body.designation !== undefined ? body.designation : curr.designation;
      const hasSuppliedMobile = body.mobile !== undefined;
      const newMobile = hasSuppliedMobile ? String(body.mobile || "").trim() : curr.mobile;
      if (hasSuppliedMobile && newMobile && !/^[6-9]\d{9}$/.test(newMobile)) {
        return error("कृपया वैध 10-अंकीय भारतीय मोबाइल नंबर दर्ज करें (6-9 से शुरू)।", 400);
      }
      const newRole = newCounterId?.startsWith('gate_') ? 'GATE_MARSHAL' : (body.role || curr.role);

      let newPassHash = curr.password_hash;
      if (body.password && body.password.trim()) {
        const password = body.password.trim();
        if (!isValidStrongPassword(password)) {
          return error("पासवर्ड मानक के अनुसार 8–64 अक्षरों का होना चाहिए जिसमें कम से कम 1 बड़ा अक्षर (A-Z), 1 छोटा अक्षर (a-z), 1 अंक (0-9) और 1 विशेष चिह्न (@#$% आदि) हो तथा कोई स्पेस न हो।", 400);
        }
        newPassHash = hashPassword(password);
      }

      await db.execute({
        sql: `UPDATE admin_users SET 
                status = ?, 
                counter_id = ?, 
                counter_name = ?, 
                designation = ?, 
                mobile = ?, 
                role = ?,
                password_hash = ?,
                plain_passcode = ''
              WHERE id = ?`,
        args: [newStatus, newCounterId, newCounterName, newDesignation, newMobile, newRole, newPassHash, id]
      });

      return json({
        success: true,
        message: "वॉलंटियर विवरण सफलतापूर्वक अपडेट किया गया।"
      });
    }

    // Delete Volunteer
    if ((pathname === "/admin/volunteers/delete" && method === "POST") || (pathname === "/admin/volunteers" && method === "DELETE")) {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
        return error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      }

      const body = method === "POST" ? await parseJsonBody(req) : {};
      const id = (body.id || parsedUrl.searchParams.get("id") || "").trim();

      if (!id) {
        return error("हटाने हेतु वॉलंटियर आईडी आवश्यक है।", 400);
      }

      await db.execute({
        sql: "DELETE FROM admin_users WHERE id = ? AND role IN ('EXPO_VOLUNTEER', 'GATE_MARSHAL', 'DISTRICT')",
        args: [id]
      });

      return json({
        success: true,
        message: "वॉलंटियर को ड्यूटी रोस्टर से सफलतापूर्वक हटा दिया गया।"
      });
    }

    // 7d. Expo Runner Lookup & Verification (Intelligent QR/Barcode parsing)
    if (pathname === "/expo/runner" && (method === "GET" || method === "POST")) {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)। कृपया एक्सपो डेस्क लॉगिन करें।", 401);
      }

      let rawQuery = parsedUrl.searchParams.get("q") || "";
      if (method === "POST") {
        const body = await parseJsonBody(req);
        rawQuery = body.q || body.query || rawQuery;
      }

      const cleanQ = extractRunnerQuery(rawQuery);
      if (!cleanQ) {
        return error("कृपया वैध बिब नंबर, मोबाइल नंबर या QR डेटा प्रदान करें।", 400);
      }

      const upperQ = cleanQ.toUpperCase();
      const findRes = await db.execute({
        sql: `SELECT id, bib_number, physical_bib_number, full_name, gender, dob, mobile, masked_mobile, emergency_contact, emergency_relation,
                     blood_group, medical_condition, medical_notes, category_id, category_name, district_id,
                     district_name, venue_type, tshirt_size, kit_collected, kit_collected_at, collected_by, rfid_tag_id,
                     certificate_id, qr_token, status
              FROM participants 
              WHERE bib_number = ? OR bib_number = ? OR physical_bib_number = ? OR physical_bib_number = ? OR mobile = ? OR certificate_id = ? OR certificate_id = ? OR qr_token = ? OR id = ? 
              LIMIT 1`,
        args: [cleanQ, upperQ, cleanQ, upperQ, cleanQ, cleanQ, upperQ, cleanQ, cleanQ]
      });

      if (findRes.rows.length === 0) {
        return error(`धावक रिकॉर्ड नहीं मिला ("${cleanQ}")। कृपया सही ई-पास या पंजीकरण आईडी स्कैन करें।`, 404);
      }

      const r = findRes.rows[0];
      return json({
        success: true,
        runner: {
          id: r.id,
          bibNumber: String(r.bib_number || "").replace(/^RJ-[A-Z]{3,4}-/i, "RJ-"),
          physicalBibNumber: r.physical_bib_number || null,
          fullName: r.full_name,
          gender: r.gender,
          dob: r.dob,
          mobile: maskMobile(r.mobile),
          rawMobile: r.mobile,
          emergencyContact: r.emergency_contact,
          emergencyRelation: r.emergency_relation,
          bloodGroup: r.blood_group || "N/A",
          medicalCondition: r.medical_condition || "None",
          medicalNotes: r.medical_notes || "",
          categoryName: r.category_name,
          categoryId: r.category_id,
          districtId: r.district_id,
          districtName: r.district_name,
          venueType: r.venue_type || ((r.district_id && (r.district_id.includes('jaipur') || r.district_id.includes('jpr'))) ? 'jaipur' : 'district'),
          tshirtSize: r.tshirt_size || "M",
          kitCollected: Boolean(r.kit_collected),
          kit_collected: Boolean(r.kit_collected),
          kitCollectedAt: r.kit_collected_at || null,
          kit_collected_at: r.kit_collected_at || null,
          collectedBy: r.collected_by || null,
          collected_by: r.collected_by || null,
          rfidTagId: r.rfid_tag_id || null,
          certificateId: r.certificate_id
        }
      });
    }

    // 7c. Expo Kit Handover - Send OTP to Runner's Registered Mobile
    if (pathname === "/expo/handover-otp/send" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }

      const body = await parseJsonBody(req);
      const captchaCheck = verifySvgCaptcha(body.captchaToken, body.captchaText);
      if (!captchaCheck.valid) {
        return json({ success: false, captchaError: true, error: captchaCheck.error }, 400);
      }
      const bibNumber = (body.bibNumber || body.id || "").trim().toUpperCase();

      if (!bibNumber) {
        return error("बिब नंबर अथवा धावक ID आवश्यक है।", 400);
      }

      const findRes = await db.execute({
        sql: "SELECT id, bib_number, full_name, mobile, masked_mobile, kit_collected, category_name, district_id, district_name, venue_type FROM participants WHERE UPPER(bib_number) = ? OR UPPER(id) = ? LIMIT 1",
        args: [bibNumber, bibNumber]
      });

      if (findRes.rows.length === 0) {
        return error(`धावक बिब ("${bibNumber}") डेटाबेस में नहीं मिला।`, 404);
      }

      const runner = findRes.rows[0];

      // Anti-Fraud: District Jurisdiction Protection
      const isCounterJaipur = !adminUser.districtId || adminUser.districtId.includes('jaipur') || adminUser.districtId.includes('jpr');
      let isRunnerJaipur = false;
      if (runner.district_id || runner.venue_type) {
        const distId = (runner.district_id || "").toLowerCase();
        const vType = (runner.venue_type || "").toLowerCase();
        const distName = (runner.district_name || "").toLowerCase();
        isRunnerJaipur = vType === "jaipur" || distId.includes("jaipur") || distId.includes("jpr") || distName.includes("jaipur") || distName.includes("जयपुर");
      } else {
        isRunnerJaipur = /^RP-/i.test(runner.bib_number) || (/^RJ-(02K|05K|10K|21K)-/i.test(runner.bib_number) && !/^RJ-[A-Z]{3,4}-(02K|05K|10K|21K)-/i.test(runner.bib_number));
      }
      if (isCounterJaipur && !isRunnerJaipur) {
        return error(`किट वितरण अस्वीकृत: यह धावक "${runner.district_name || 'अन्य जिला'}" के लिए पंजीकृत है। यह एक्सपो काउंटर केवल जयपुर फ्लैगशिप मैराथन हेतु अधिकृत है।`, 403);
      }

      if (runner.kit_collected) {
        return error("यह किट पूर्व में ही वितरित की जा चुकी है! पुनः वितरण हेतु OTP प्रेषण वर्जित है।", 409);
      }

      // Generate 6-digit random code (5-minute lifetime matches registered DLT OTP template wording)
      const code = String(crypto.randomInt(100000, 999999));
      const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes in epoch ms
      const sentAt = Date.now();
      const primaryOtpKey = `HANDOVER:${runner.bib_number.toUpperCase()}`;
      const compactOtpKey = `H:${crypto.createHash("sha256").update(runner.bib_number.toUpperCase()).digest("hex").slice(0, 12)}`;

      try {
        await db.execute({
          sql: `INSERT INTO otp_codes (mobile, code, expires_at, attempts, sent_at)
                VALUES (?, ?, ?, 0, ?)
                ON DUPLICATE KEY UPDATE code = VALUES(code), expires_at = VALUES(expires_at), attempts = 0, sent_at = VALUES(sent_at);`,
          args: [primaryOtpKey, hashOtpCode(primaryOtpKey, code), expiresAt, sentAt]
        });
      } catch (otpDbErr) {
        if (otpDbErr.errno === 1406 || otpDbErr.code === "ER_DATA_TOO_LONG") {
          await db.execute({
            sql: `INSERT INTO otp_codes (mobile, code, expires_at, attempts, sent_at)
                  VALUES (?, ?, ?, 0, ?)
                  ON DUPLICATE KEY UPDATE code = VALUES(code), expires_at = VALUES(expires_at), attempts = 0, sent_at = VALUES(sent_at);`,
            args: [compactOtpKey, hashOtpCode(compactOtpKey, code), expiresAt, sentAt]
          });
        } else {
          throw otpDbErr;
        }
      }

      const shouldSimulateOtp = isOtpSimulationEnabled();
      const handoverNotifPayload = {
        mobile: runner.mobile,
        otp: code,
        fullName: runner.full_name,
        bibNumber: runner.bib_number
      };
      if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
        await sendHandoverOtpNotification(handoverNotifPayload);
      } else {
        sendHandoverOtpNotification(handoverNotifPayload).catch((err) => {
          console.error("[Handover OTP Dispatch Error]:", err.message);
        });
      }

      const safeMaskedMobile = runner.masked_mobile || ("XXXXXX" + (runner.mobile || "0000").slice(-4));
      return json({
        success: true,
        message: `OTP भेजा गया (+91 ${safeMaskedMobile})`,
        maskedMobile: safeMaskedMobile,
        simulatedOtp: shouldSimulateOtp ? code : undefined,
        expiresInSeconds: 300
      });
    }

    // 7d. Expo Kit Handover - Verify Runner's OTP
    if (pathname === "/expo/handover-otp/verify" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }

      const body = await parseJsonBody(req);
      const bibNumber = (body.bibNumber || body.id || "").trim().toUpperCase();
      const code = String(body.otp || body.code || "").trim();

      if (!bibNumber || !code) {
        return error("बिब नंबर और OTP आवश्यक हैं।", 400);
      }

      const primaryOtpKey = `HANDOVER:${bibNumber}`;
      const compactOtpKey = `H:${crypto.createHash("sha256").update(bibNumber).digest("hex").slice(0, 12)}`;
      const otpRow = await db.execute({
        sql: "SELECT mobile, code, expires_at, attempts FROM otp_codes WHERE mobile IN (?, ?) LIMIT 1",
        args: [primaryOtpKey, compactOtpKey]
      });

      if (otpRow.rows.length === 0) {
        return error("OTP नहीं मिला अथवा समाप्त हो चुका है। कृपया 'पुनः OTP भेजें' पर क्लिक करें।", 400);
      }

      const { mobile: matchedOtpKey, code: savedCode, expires_at: expiresAt, attempts } = otpRow.rows[0];
      const activeOtpKey = matchedOtpKey || primaryOtpKey;

      const expNum = Number(expiresAt);
      const expiryTime = Number.isFinite(expNum) ? expNum : Date.parse(expiresAt);
      if (!Number.isFinite(expiryTime) || Date.now() > expiryTime) {
        await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [activeOtpKey] });
        return error("OTP की समय सीमा समाप्त (Expired) हो चुकी है। कृपया नया OTP प्राप्त करें।", 400);
      }

      if (attempts >= 5) {
        await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [activeOtpKey] });
        return error("अत्यधिक विफल प्रयास (5+)। सुरक्षा कारणों से यह OTP रद्द कर दिया गया है। कृपया नया OTP भेजें अथवा मूल पहचान पत्र का उपयोग करें।", 429);
      }

      if (!verifyOtpCodeHash(activeOtpKey, code, savedCode)) {
        await db.execute({ sql: "UPDATE otp_codes SET attempts = attempts + 1 WHERE mobile = ?", args: [activeOtpKey] });
        return error("गलत OTP। कृपया सही OTP दर्ज करें।", 400);
      }

      // Valid OTP: delete OTP and create cryptographic handover verification token
      await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [activeOtpKey] });
      const verificationToken = createHandoverVerificationToken(bibNumber);

      return json({
        success: true,
        message: "✅ धावक का मोबाइल OTP सफलतापूर्वक सत्यापित!",
        verificationToken
      });
    }

    // 7e. Expo Kit Handover (with Smart Hybrid OTP / Govt ID verification & anti-duplicate check)
    if (pathname === "/expo/handover" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }

      const body = await parseJsonBody(req);
      const runnerId = (body.runnerId || body.id || "").trim();
      const bibNumber = (body.bibNumber || "").trim().toUpperCase();
      const physicalBibNumber = (body.physicalBibNumber || body.assignedBibNumber || "").trim().toUpperCase();
      const rfidTag = (body.rfidTagId || "").trim();
      const pickupBy = String(body.pickupBy || "").trim().slice(0, 100);
      const operatorName = (body.operatorName || adminUser.fullName || "वॉलंटियर").trim();
      const counterName = (body.counterName || adminUser.counterName || "एक्सपो काउंटर").trim();

      if (!runnerId && !bibNumber) {
        return error("धावक ID अथवा बिब नंबर आवश्यक है।", 400);
      }

      const findRes = await db.execute({
        sql: "SELECT * FROM participants WHERE UPPER(id) = ? OR UPPER(bib_number) = ? LIMIT 1",
        args: [(runnerId || bibNumber).toUpperCase(), (bibNumber || runnerId).toUpperCase()]
      });

      if (findRes.rows.length === 0) {
        return error("धावक रिकॉर्ड नहीं मिला।", 404);
      }

      const runner = findRes.rows[0];

      // Anti-Fraud: District Jurisdiction Protection
      const isCounterJaipur = !adminUser.districtId || adminUser.districtId.includes('jaipur') || adminUser.districtId.includes('jpr');
      let isRunnerJaipur = false;
      if (runner.district_id || runner.venue_type) {
        const distId = (runner.district_id || "").toLowerCase();
        const vType = (runner.venue_type || "").toLowerCase();
        const distName = (runner.district_name || "").toLowerCase();
        isRunnerJaipur = vType === "jaipur" || distId.includes("jaipur") || distId.includes("jpr") || distName.includes("jaipur") || distName.includes("जयपुर");
      } else {
        isRunnerJaipur = /^RP-/i.test(runner.bib_number) || (/^RJ-(02K|05K|10K|21K)-/i.test(runner.bib_number) && !/^RJ-[A-Z]{3,4}-(02K|05K|10K|21K)-/i.test(runner.bib_number));
      }
      if (isCounterJaipur && !isRunnerJaipur) {
        return error(`किट वितरण अस्वीकृत: यह धावक "${runner.district_name || 'अन्य जिला'}" के लिए पंजीकृत है। यह एक्सपो काउंटर केवल जयपुर फ्लैगशिप मैराथन हेतु अधिकृत है।`, 403);
      }

      // Anti-Fraud: Duplicate Kit Claim Prevention
      if (runner.kit_collected) {
        return json({
          success: false,
          alreadyCollected: true,
          error: `⚠️ डुप्लीकेट क्लेम! यह किट पूर्व में ${runner.kit_collected_at ? new Date(runner.kit_collected_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ""} पर ${runner.collected_by || 'काउंटर'} द्वारा सुपुर्द की जा चुकी है!`,
          runner: {
            fullName: runner.full_name,
            bibNumber: runner.bib_number,
            tshirtSize: runner.tshirt_size,
            kitCollected: true,
            kit_collected: true,
            kitCollectedAt: runner.kit_collected_at,
            kit_collected_at: runner.kit_collected_at,
            collectedBy: runner.collected_by,
            collected_by: runner.collected_by
          }
        }, 409);
      }

      // Smart Hybrid Verification: Must be verified via Runner OTP Token OR Physical Govt ID Override
      const verificationToken = (body.verificationToken || "").trim();
      const idOverride = Boolean(body.idOverride);
      const idLast4 = (body.idLast4 || "").trim();
      const overrideReason = (body.overrideReason || "").trim();

      let verificationMode = "UNVERIFIED";
      let verificationDetail = "";

      if (verificationToken) {
        const isTokenValid = verifyHandoverVerificationToken(verificationToken, runner.bib_number);
        if (!isTokenValid) {
          return error("अमान्य अथवा समाप्त (Expired) हैंडओवर टोकन। कृपया पुनः धावक का OTP सत्यापित करें।", 403);
        }
        verificationMode = "RUNNER_OTP_VERIFIED";
        verificationDetail = "प्रमाणित 6-अंकीय मोबाइल OTP द्वारा";
      } else if (idOverride) {
        if (!idLast4 || idLast4.length < 4) {
          return error("पहचान पत्र ओवरराइड हेतु मूल ID के अंतिम 4 अंक दर्ज करना अनिवार्य है।", 400);
        }
        if (!overrideReason) {
          return error("पहचान पत्र ओवरराइड का कारण (Reason) दर्ज करना अनिवार्य है।", 400);
        }
        verificationMode = "PHYSICAL_GOVT_ID_OVERRIDE";
        verificationDetail = `मूल पहचान पत्र अंतिम-4: ${idLast4}, कारण: ${overrideReason}`;
      } else {
        return error("किट सुपुर्दगी से पूर्व धावक का मोबाइल OTP सत्यापन अनिवार्य है।", 403);
      }

      // Guard: Ensure event company's physical Bib Number isn't already assigned to another runner
      if (physicalBibNumber) {
        const dupBibRes = await db.execute({
          sql: "SELECT id, full_name, bib_number FROM participants WHERE UPPER(physical_bib_number) = ? AND id != ? LIMIT 1",
          args: [physicalBibNumber, runner.id]
        });
        if (dupBibRes.rows.length > 0) {
          const other = dupBibRes.rows[0];
          return error(`⚠️ फिजिकल बिब नंबर "${physicalBibNumber}" पहले से धावक ${other.full_name} (${other.bib_number}) को आवंटित है! कृपया दूसरा बिब उठाएं।`, 409);
        }
      }

      const now = getIstMysqlDatetime();
      const tag = rfidTag || (physicalBibNumber ? `RFID-${physicalBibNumber}` : `RFID-${runner.bib_number}`);
      const collectorRecord = `${counterName} [${operatorName}]`;

      await db.execute({
        sql: `UPDATE participants SET 
                kit_collected = 1, 
                kit_collected_at = ?, 
                rfid_tag_id = ?, 
                physical_bib_number = ?,
                collected_by = ? 
              WHERE id = ?`,
        args: [now, tag, physicalBibNumber, collectorRecord, runner.id]
      });
      registerRfidMapping(tag, runner.bib_number);

      // Immutable Audit Log with Verification Mode & Details
      const sizeNote = (runner.tshirt_size && runner.tshirt_size !== 'N/A') ? `, Size: ${runner.tshirt_size}` : '';
      const physBibNote = physicalBibNumber ? `, PhysicalBib: ${physicalBibNumber}` : '';
      const pickupNote = pickupBy ? `, PickupBy: ${pickupBy}` : '';
      await db.execute({
        sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, ?, ?, ?, ?)",
        args: [operatorName, "KIT_HANDOVER_SUCCESS", `RegID: ${runner.bib_number}${physBibNote}${sizeNote}${pickupNote}, Mode: ${verificationMode} (${verificationDetail}), Counter: ${counterName}, RFID: ${tag}`, clientIp, now]
      });

      const runnerSizeMsg = (runner.tshirt_size && runner.tshirt_size !== 'N/A') ? ` • साइज ${runner.tshirt_size}` : '';
      const runnerBibMsg = physicalBibNumber ? ` • फिजिकल बिब #${physicalBibNumber}` : '';
      return json({
        success: true,
        message: `✅ किट व RFID बिब सफलतापूर्वक हैंडओवर! (${runner.full_name}${runnerBibMsg}${runnerSizeMsg})`,
        runner: {
          ...runner,
          kitCollected: true,
          kit_collected: 1,
          kitCollectedAt: now,
          kit_collected_at: now,
          rfid_tag_id: tag,
          rfidTagId: tag,
          physical_bib_number: physicalBibNumber || null,
          physicalBibNumber: physicalBibNumber || null,
          collectedBy: collectorRecord,
          collected_by: collectorRecord
        }
      });
    }

    // 7f. Race Day Gate Entry Sentry Verification
    if ((pathname === "/gate/verify-entry" || pathname === "/expo/gate-entry") && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }

      const body = await parseJsonBody(req);
      const rawInput = body.q || body.bibNumber || body.runnerId || "";
      const gateName = body.gateName || adminUser.counterName || "गेट-01 (मुख्य प्रवेश)";
      const operatorName = body.operatorName || adminUser.fullName || "गेट मार्शल";

      const cleanQ = extractRunnerQuery(rawInput);
      if (!cleanQ) {
        return error("कृपया वैध पास QR या बिब प्रदान करें।", 400);
      }

      const upperQ = cleanQ.toUpperCase();
      const findRes = await db.execute({
        sql: "SELECT * FROM participants WHERE bib_number = ? OR bib_number = ? OR physical_bib_number = ? OR physical_bib_number = ? OR mobile = ? OR certificate_id = ? OR certificate_id = ? OR qr_token = ? OR id = ? LIMIT 1",
        args: [cleanQ, upperQ, cleanQ, upperQ, cleanQ, cleanQ, upperQ, cleanQ, cleanQ]
      });

      if (findRes.rows.length === 0) {
        return json({
          success: false,
          status: "INVALID_PASS",
          message: "❌ अमान्य अथवा अपंजीकृत ई-पास! इस पास का कोई रिकॉर्ड नहीं मिला।"
        }, 404);
      }

      const runner = findRes.rows[0];

      // Check if runner already entered through any gate
      const entryCheck = await db.execute({
        sql: "SELECT * FROM audit_logs WHERE action = 'GATE_ENTRY_APPROVED' AND details LIKE ? ORDER BY id ASC LIMIT 1",
        args: [`%Bib: ${runner.bib_number}%`]
      });

      if (entryCheck.rows.length > 0 || Number(runner.gate_entered) === 1) {
        const priorEntry = entryCheck.rows[0];
        return json({
          success: true,
          status: "ALREADY_ENTERED",
          message: `⚠️ पूर्व में प्रविष्ट! यह धावक ${priorEntry?.actor || 'गेट'} से पहले ही प्रवेश कर चुका है।`,
          firstEntryAt: priorEntry?.created_at || runner.gate_entry_time,
          firstEntryGate: priorEntry?.actor || "मुख्य प्रवेश गेट",
          runner: {
            fullName: runner.full_name,
            bibNumber: runner.bib_number,
            categoryName: runner.category_name
          }
        });
      }

      // Valid First-Time Gate Entry
      const now = getIstMysqlDatetime();
      await db.execute({
        sql: "UPDATE participants SET gate_entered = 1, gate_entry_time = ? WHERE id = ? OR bib_number = ?",
        args: [now, runner.id, runner.bib_number]
      });

      await db.execute({
        sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, ?, ?, ?, ?)",
        args: [gateName, "GATE_ENTRY_APPROVED", `Bib: ${runner.bib_number} | Runner: ${runner.full_name} | Marshal: ${operatorName}`, clientIp, now]
      });

      return json({
        success: true,
        status: "ENTRY_APPROVED",
        message: `✅ प्रवेश अधिकृत! ${runner.full_name} (${runner.category_name})`,
        entryTime: now,
        runner: {
          id: runner.id,
          fullName: runner.full_name,
          bibNumber: runner.bib_number,
          gender: runner.gender,
          categoryName: runner.category_name,
          categoryId: runner.category_id,
          districtName: runner.district_name,
          bloodGroup: runner.blood_group,
          medicalCondition: runner.medical_condition
        }
      });
    }

    // 7g. Expo Live Counter Statistics
    if (pathname === "/expo/stats" && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }

      const counterFilter = parsedUrl.searchParams.get("counterId") || adminUser.counterId || "";
      const counterName = adminUser.counterName || counterFilter;
      const operatorName = adminUser.fullName || adminUser.username || "";

      const totalRes = await db.execute("SELECT count(*) as count FROM participants;");
      const kitRes = await db.execute("SELECT count(*) as count FROM participants WHERE kit_collected = 1;");
      
      let myCounterCount = 0;
      if (counterFilter || counterName || operatorName) {
        const numMatch = (counterFilter + " " + counterName).match(/\d+/);
        const counterNum = numMatch ? numMatch[0] : "";

        const myRes = await db.execute({
          sql: `SELECT count(*) as count FROM participants 
                WHERE kit_collected = 1 
                  AND (
                    collected_by LIKE ? 
                    OR collected_by LIKE ? 
                    OR collected_by LIKE ?
                    ${counterNum ? "OR collected_by LIKE ? OR collected_by LIKE ?" : ""}
                  );`,
          args: [
            `%${counterFilter}%`,
            `%${counterName}%`,
            `%${operatorName}%`,
            ...(counterNum ? [`%counter_${counterNum}%`, `%काउंटर-${counterNum}%`] : [])
          ]
        });
        myCounterCount = Number(myRes.rows[0].count) || 0;
      }

      const gateEntriesRes = await db.execute("SELECT count(*) as count FROM audit_logs WHERE action = 'GATE_ENTRY_APPROVED';");

      return json({
        success: true,
        stats: {
          totalParticipants: Number(totalRes.rows[0].count) || 0,
          totalKitsDistributed: Number(kitRes.rows[0].count) || 0,
          pendingKits: Math.max(0, (Number(totalRes.rows[0].count) || 0) - (Number(kitRes.rows[0].count) || 0)),
          myCounterKits: myCounterCount,
          totalGateEntries: Number(gateEntriesRes.rows[0].count) || 0
        }
      });
    }

    // 7h. Dedicated Volunteer Activity & Scans History (Kit Handover & Gate Entries by Logged-in Operator)
    if (pathname === "/expo/my-scans" && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)। कृपया एक्सपो डेस्क लॉगिन करें।", 401);
      }

      const isVolunteerRole = adminUser.role === "EXPO_VOLUNTEER" || adminUser.role === "GATE_MARSHAL";
      const counterFilter = parsedUrl.searchParams.get("counterId") || adminUser.counterId || "";
      const counterName = adminUser.counterName || counterFilter;
      const operatorName = adminUser.fullName || adminUser.username || "";

      // 1. Fetch kits handed over by this counter/operator
      let kitScans = [];
      try {
        const numMatch = (counterFilter + " " + counterName).match(/\d+/);
        const counterNum = numMatch ? numMatch[0] : "";
        const allowUnfilteredAdmin = !isVolunteerRole && !counterFilter;

        const queryRes = await db.execute({
          sql: `SELECT id, bib_number, physical_bib_number, full_name, gender, category_name, district_name, tshirt_size, 
                       kit_collected, kit_collected_at, collected_by, rfid_tag_id
                FROM participants 
                WHERE kit_collected = 1 
                  AND (
                    (? != '' AND collected_by LIKE ?)
                    OR (? != '' AND collected_by LIKE ?)
                    OR (? != '' AND collected_by LIKE ?)
                    OR (? != '' AND collected_by LIKE ?)
                    OR (? != '' AND collected_by LIKE ?)
                    OR ? = 1
                  )
                ORDER BY kit_collected_at DESC 
                LIMIT 300;`,
          args: [
            counterName, `%${counterName}%`,
            counterFilter, `%${counterFilter}%`,
            operatorName, `%${operatorName}%`,
            counterNum, `%counter_${counterNum}%`,
            counterNum, `%काउंटर-${counterNum}%`,
            allowUnfilteredAdmin ? 1 : 0
          ]
        });

        kitScans = queryRes.rows.map(r => ({
          id: r.id,
          type: "KIT_HANDOVER",
          bibNumber: String(r.bib_number || "").replace(/^RJ-[A-Z]{3,4}-/i, "RJ-"),
          physicalBibNumber: r.physical_bib_number || null,
          fullName: r.full_name,
          gender: r.gender,
          categoryName: r.category_name,
          districtName: r.district_name,
          tshirtSize: r.tshirt_size || "N/A",
          rfidTagId: r.rfid_tag_id || `RFID-${r.bib_number}`,
          timestamp: r.kit_collected_at,
          operatorInfo: r.collected_by,
          statusLabel: "किट हैंडओवर पूर्ण"
        }));
      } catch (err) {
        console.warn("[my-scans error]:", err);
      }

      // 2. Fetch gate entries approved by this gate/operator
      let gateScans = [];
      try {
        const gateLogsRes = await db.execute({
          sql: `SELECT id, actor, action, details, created_at 
                FROM audit_logs 
                WHERE action = 'GATE_ENTRY_APPROVED' 
                  AND (
                    actor LIKE ? 
                    OR details LIKE ? 
                    OR details LIKE ?
                    OR ? = ''
                  )
                ORDER BY created_at DESC 
                LIMIT 200;`,
          args: [`%${counterName}%`, `%${counterName}%`, `%${operatorName}%`, counterFilter]
        });

        gateScans = gateLogsRes.rows.map(g => {
          const bibMatch = (g.details || "").match(/Bib:\s*([A-Za-z0-9_-]+)/i);
          const nameMatch = (g.details || "").match(/Runner:\s*([^|]+)/i);
          return {
            id: `gate_${g.id}`,
            type: "GATE_ENTRY",
            bibNumber: bibMatch ? bibMatch[1] : "-",
            fullName: nameMatch ? nameMatch[1].trim() : (g.actor || "धावक"),
            gender: "-",
            categoryName: "प्रवेश द्वार सत्यापन",
            districtName: "जयपुर",
            tshirtSize: "N/A",
            rfidTagId: "-",
            timestamp: g.created_at,
            operatorInfo: `${g.actor}`,
            statusLabel: "गेट प्रवेश अधिकृत"
          };
        });
      } catch (err) {
        console.warn("[my-scans gate error]:", err);
      }

      // 3. Counter Runner Checklist Roster & T-Shirt Stock (Admin only — volunteers scan any runner & view only their own delivered kits)
      let roster = [];
      let tshirtStock = [];
      if (!isVolunteerRole) {
        try {
          const stockRes = await db.execute({
            sql: `SELECT COALESCE(NULLIF(TRIM(tshirt_size), ''), 'M') AS size,
                         COUNT(*) AS total,
                         SUM(CASE WHEN kit_collected = 1 THEN 1 ELSE 0 END) AS collected
                  FROM participants
                  GROUP BY COALESCE(NULLIF(TRIM(tshirt_size), ''), 'M')
                  ORDER BY total DESC`
          });
          tshirtStock = (stockRes.rows || []).map(r => ({
            size: String(r.size || 'M').toUpperCase(),
            total: Number(r.total || 0),
            collected: Number(r.collected || 0),
            remaining: Math.max(0, Number(r.total || 0) - Number(r.collected || 0))
          }));
        } catch (stockErr) {
          console.warn("[my-scans stock error]:", stockErr);
        }
        try {
          const rosterRes = await db.execute({
            sql: `SELECT id, bib_number, physical_bib_number, full_name, gender, category_id, category_name, district_name, tshirt_size, 
                         kit_collected, kit_collected_at, collected_by, rfid_tag_id, masked_mobile
                  FROM participants 
                  ORDER BY kit_collected DESC, kit_collected_at DESC, created_at DESC 
                  LIMIT 500;`
          });
          roster = rosterRes.rows.map(r => ({
            id: r.id,
            bibNumber: String(r.bib_number || "").replace(/^RJ-[A-Z]{3,4}-/i, "RJ-"),
            physicalBibNumber: r.physical_bib_number || null,
            fullName: r.full_name,
            gender: r.gender,
            categoryId: r.category_id,
            categoryName: r.category_name,
            districtName: r.district_name,
            tshirtSize: r.tshirt_size || "N/A",
            rfidTagId: r.rfid_tag_id || `RFID-${r.bib_number}`,
            kitCollected: Boolean(r.kit_collected),
            kitCollectedAt: r.kit_collected_at,
            collectedBy: r.collected_by,
            maskedMobile: r.masked_mobile || ""
          }));
        } catch (err) {
          console.warn("[my-scans roster error]:", err);
        }
      }

      // Combine and sort chronologically descending
      const combined = [...kitScans, ...gateScans].sort((a, b) => {
        const timeA = new Date(a.timestamp || 0).getTime();
        const timeB = new Date(b.timestamp || 0).getTime();
        return timeB - timeA;
      });

      return json({
        success: true,
        stats: {
          myKitsDistributed: kitScans.length,
          myGateEntries: gateScans.length,
          myTotalScans: combined.length,
          totalRoster: roster.length,
          totalCollected: roster.filter(r => r.kitCollected).length,
          totalPending: roster.filter(r => !r.kitCollected).length,
          stationName: counterName,
          operatorName: operatorName
        },
        scans: combined,
        roster,
        tshirtStock
      });
    }

    // 7g. Gate Marshal Preloaded Verification Cache (Keyset-paginated non-PII list for offline race-morning verification)
    if (pathname === "/expo/gate-cache" && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      const afterId = String(parsedUrl.searchParams.get("afterId") || "").trim();
      const pageLimit = Math.min(10000, Math.max(100, Number(parsedUrl.searchParams.get("limit") || 10000) || 10000));
      const cacheRes = await db.execute({
        sql: afterId
          ? `SELECT id, bib_number, qr_token, category_id, gate_entered
              FROM participants
              WHERE id > ?
              ORDER BY id ASC
              LIMIT ?;`
          : `SELECT id, bib_number, qr_token, category_id, gate_entered
              FROM participants
              ORDER BY id ASC
              LIMIT ?;`,
        args: afterId ? [afterId, pageLimit + 1] : [pageLimit + 1]
      });
      const rawRows = cacheRes.rows || [];
      const hasMore = rawRows.length > pageLimit;
      const pageRows = hasMore ? rawRows.slice(0, pageLimit) : rawRows;
      const nextAfterId = pageRows.length > 0 ? String(pageRows[pageRows.length - 1].id || "") : afterId;
      const entries = pageRows.map(r => ({
        bib: String(r.bib_number || "").toUpperCase(),
        qr: String(r.qr_token || ""),
        cat: String(r.category_id || ""),
        gate: Boolean(r.gate_entered)
      }));
      return json({
        success: true,
        count: entries.length,
        hasMore,
        nextAfterId,
        generatedAt: new Date().toISOString(),
        entries
      });
    }

    // 7h. Official Race Flag-Off Clock (Admin Only)
    if (pathname === "/admin/race-clock" && (method === "GET" || method === "POST")) {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      await ensureFlagOffLoaded(true);
      if (method === "GET") {
        return json({ success: true, clocks: getRaceFlagOffState() });
      }
      if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
        return error("केवल PHQ एडमिन ही आधिकारिक रेस क्लॉक प्रारंभ कर सकते हैं।", 403);
      }
      const body = await parseJsonBody(req);
      const categoryId = String(body?.categoryId || "all").toLowerCase();
      const actor = adminUser.fullName || adminUser.username || "phq_admin";
      if (body?.action === "clear") {
        return await withRaceClockMutationLock(async () => {
          try {
            await db.execute({
              sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, 'RACE_FLAG_OFF', ?, ?, ?)",
              args: [actor, JSON.stringify({ categoryId, cleared: true, clearedBy: actor }), clientIp, getIstMysqlDatetime()]
            });
          } catch (err) {
            console.error("[RaceClock] Clear audit insert failed:", err?.message || err);
            return error("रेस टाइम हटाने में त्रुटि हुई। कृपया पुनः प्रयास करें।", 500);
          }
          clearRaceFlagOff(categoryId);
          return json({ success: true, categoryId, cleared: true, clocks: getRaceFlagOffState() });
        });
      }
      const gunStartAtMs = Number(body?.gunStartAtMs) || Date.now();
      const pendingEntry = {
        gunStartAtMs,
        gunStartIso: new Date(gunStartAtMs).toISOString(),
        startedBy: actor
      };
      return await withRaceClockMutationLock(async () => {
        try {
          await db.execute({
            sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, 'RACE_FLAG_OFF', ?, ?, ?)",
            args: [actor, JSON.stringify({ categoryId, ...pendingEntry }), clientIp, getIstMysqlDatetime()]
          });
        } catch (err) {
          console.error("[RaceClock] Start audit insert failed:", err?.message || err);
          return error("आधिकारिक रेस क्लॉक सहेजने में त्रुटि हुई। कृपया पुनः प्रयास करें।", 500);
        }
        const entry = setRaceFlagOff(categoryId, gunStartAtMs, actor);
        return json({ success: true, categoryId, clock: entry, clocks: getRaceFlagOffState() });
      });
    }

    // 8. Admin Participants Query (Paginated & Filterable by Role / District)
    if (pathname === "/admin/participants" && method === "GET") {
      if (adminApiLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)। कृपया अधिकृत पुलिस एडमिन आईडी से लॉगिन करें।", 401);
      }

      // RBAC Gate: Expo Volunteers & Gate Marshals are strictly forbidden from viewing Command Registry
      const isCommandUser = adminUser.role === "PHQ" || adminUser.role === "SUPER_ADMIN" || adminUser.role === "DISTRICT";
      if (!isCommandUser) {
        return error("अनधिकृत पहुंच (403 Forbidden)। एक्सपो काउंटर ऑपरेटर को प्रशासनिक कमान डेटा देखने की अनुमति नहीं है।", 403);
      }

      const q = (parsedUrl.searchParams.get("q") || "").trim();
      if (q.length > 100) {
        return error("खोज क्वेरी (q) अधिकतम 100 अक्षरों की हो सकती है।", 400);
      }
      const category = parsedUrl.searchParams.get("category") || "";
      const kitParam = (parsedUrl.searchParams.get("kit") || "").toLowerCase();
      const tshirtParam = (parsedUrl.searchParams.get("tshirt") || "").trim().toUpperCase();
      const institutionParam = (parsedUrl.searchParams.get("institution") || "").trim();
      const prevMarathonParam = (parsedUrl.searchParams.get("prevMarathon") || "").trim().toLowerCase();
      const prevMarathonDetailParam = (parsedUrl.searchParams.get("prevMarathonDetail") || "").trim();
      const ageGroupParam = (parsedUrl.searchParams.get("ageGroup") || "").trim();
      let district = sanitizeDistrictParam(parsedUrl.searchParams.get("district"));

      // RBAC Enforcement: District SP can strictly ONLY query their assigned district
      if (adminUser.role === "DISTRICT") {
        district = sanitizeDistrictParam(adminUser.districtId || adminUser.districtName);
        if (!district || district === "all") {
          return error("अनधिकृत पहुंच (403 Forbidden)। जिला असाइनमेंट अनुपस्थित है।", 403);
        }
      }
      const limitCheck = parseBoundedIntParam(parsedUrl.searchParams.get("limit"), { defaultValue: 50, min: 1, max: 500, name: "limit" });
      if (!limitCheck.valid) return error(limitCheck.error, 400);
      const offsetCheck = parseBoundedIntParam(parsedUrl.searchParams.get("offset"), { defaultValue: 0, min: 0, max: 1000000, name: "offset" });
      if (!offsetCheck.valid) return error(offsetCheck.error, 400);
      const limit = limitCheck.value;
      const offset = offsetCheck.value;

      const { whereClause, args } = buildParticipantFilterWhere({
        q,
        category,
        kit: kitParam,
        tshirt: tshirtParam,
        institution: institutionParam,
        prevMarathon: prevMarathonParam,
        prevMarathonDetail: prevMarathonDetailParam,
        ageGroup: ageGroupParam,
        district
      });

      const countSql = `SELECT count(*) as total FROM participants ${whereClause};`;
      const countRes = await db.execute({ sql: countSql, args });

      const dataSql = `SELECT * FROM participants ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?;`;
      const dataRes = await db.execute({ sql: dataSql, args: [...args, limit, offset] });

      const requesterRole = adminUser.role;
      // Sensitive PII protection: raw unmasked ID is ONLY disclosed to PHQ State Command
      const safeParticipants = dataRes.rows.map(row => {
        if (requesterRole !== "PHQ") {
          const { id_raw: _id_raw, ...safeRow } = row;
          return safeRow;
        }
        return row;
      });

      return json({
        success: true,
        total: countRes.rows[0].total,
        limit,
        offset,
        participants: safeParticipants
      });
    }

    // 9. Admin CSV Export (Safe from Excel Formula Injection, Supports District Scope)
    if (pathname === "/admin/export" && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)। डेटा डाउनलोड करने हेतु अधिकृत एडमिन लॉगिन आवश्यक है।", 401);
      }

      // RBAC Gate: Only PHQ and District SP can export database lists
      const isCommandUser = adminUser.role === "PHQ" || adminUser.role === "SUPER_ADMIN" || adminUser.role === "DISTRICT";
      if (!isCommandUser) {
        return error("अनधिकृत पहुंच (403 Forbidden)। डेटा डाउनलोड करने की अनुमति केवल पुलिस कमान अधिकारियों को है।", 403);
      }

      let district = sanitizeDistrictParam(parsedUrl.searchParams.get("district"));
      // RBAC Enforcement: District SP can strictly ONLY export their assigned district
      if (adminUser.role === "DISTRICT") {
        district = sanitizeDistrictParam(adminUser.districtId || adminUser.districtName);
        if (!district || district === "all") {
          return error("अनधिकृत पहुंच (403 Forbidden)। जिला असाइनमेंट अनुपस्थित है।", 403);
        }
      }
      const { whereClause, args } = buildParticipantFilterWhere({
        q: (parsedUrl.searchParams.get("q") || "").trim().slice(0, 100),
        category: parsedUrl.searchParams.get("category") || "",
        kit: (parsedUrl.searchParams.get("kit") || "").toLowerCase(),
        tshirt: (parsedUrl.searchParams.get("tshirt") || "").trim().toUpperCase(),
        institution: (parsedUrl.searchParams.get("institution") || "").trim(),
        prevMarathon: (parsedUrl.searchParams.get("prevMarathon") || "").trim().toLowerCase(),
        prevMarathonDetail: (parsedUrl.searchParams.get("prevMarathonDetail") || "").trim(),
        ageGroup: (parsedUrl.searchParams.get("ageGroup") || "").trim(),
        district
      });

      const BATCH_SIZE = 2000;
      const exportStartBoundary = getIstMysqlDatetime();
      const baseWhere = whereClause ? `${whereClause} AND created_at <= ?` : "WHERE created_at <= ?";
      const firstBatchSql = `SELECT * FROM participants ${baseWhere} ORDER BY created_at DESC, id DESC LIMIT ?;`;
      const nextBatchSql = `SELECT * FROM participants ${baseWhere} AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?;`;

      let batchRes = await db.execute({ sql: firstBatchSql, args: [...args, exportStartBoundary, BATCH_SIZE] });

      const headers = [
        "Registration No.", "Full Name", "Gender", "DOB", "Mobile", "Blood Group",
        "Category", "District", "Runner Type", "Previous Marathon", "T-Shirt", "Certificate ID", "Status", "Finish Time", "Created At"
      ];

      const filename = district && district !== "all" 
        ? `Rajasthan_Police_Marathon_${district}_Participants.csv`
        : `Rajasthan_Police_Marathon_Master_Statewide.csv`;

      let responseClosed = false;
      const onExportClose = () => {
        responseClosed = true;
      };
      res.on("close", onExportClose);

      const writeCsvChunk = async (chunk) => {
        if (responseClosed || res.writableEnded || res.destroyed) return false;
        const ok = res.write(chunk);
        if (!ok) {
          await new Promise((resolve) => {
            const cleanup = () => {
              res.off("drain", onDrain);
              res.off("close", onDrainClose);
              resolve();
            };
            const onDrain = () => cleanup();
            const onDrainClose = () => {
              responseClosed = true;
              cleanup();
            };
            res.once("drain", onDrain);
            res.once("close", onDrainClose);
          });
        }
        return !responseClosed && !res.writableEnded && !res.destroyed;
      };

      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`
      });

      try {
        const headerWritten = await writeCsvChunk(headers.join(",") + "\r\n");
        if (!headerWritten) return;

        while (batchRes.rows && batchRes.rows.length > 0) {
          if (responseClosed || res.writableEnded || res.destroyed) break;
          const csvLines = [];
          for (const r of batchRes.rows) {
            const prevMatch = /\[पूर्व मैराथन अनुभव:\s*([^\]]+)\]/i.exec(String(r.medical_notes || ""));
            csvLines.push([
              sanitizeCsvCell(r.bib_number),
              sanitizeCsvCell(r.full_name),
              sanitizeCsvCell(r.gender),
              sanitizeCsvCell(r.dob),
              sanitizeCsvCell(r.mobile),
              sanitizeCsvCell(r.blood_group),
              sanitizeCsvCell(r.category_name),
              sanitizeCsvCell(r.district_name),
              sanitizeCsvCell(r.institution || "General Citizen"),
              sanitizeCsvCell(prevMatch ? prevMatch[1] : ""),
              sanitizeCsvCell(r.tshirt_size),
              sanitizeCsvCell(r.certificate_id),
              sanitizeCsvCell(r.status),
              sanitizeCsvCell(r.finish_time || "N/A"),
              sanitizeCsvCell(r.created_at)
            ].join(","));
          }
          const chunkOk = await writeCsvChunk(csvLines.join("\r\n") + "\r\n");
          if (!chunkOk || batchRes.rows.length < BATCH_SIZE) break;

          const lastRow = batchRes.rows[batchRes.rows.length - 1];
          batchRes = await db.execute({
            sql: nextBatchSql,
            args: [...args, exportStartBoundary, lastRow.created_at, lastRow.created_at, lastRow.id, BATCH_SIZE]
          });
        }
        if (!responseClosed && !res.writableEnded && !res.destroyed) {
          res.end();
        }
      } catch (streamErr) {
        console.error("[Admin Export Stream Error]:", streamErr);
        if (!res.writableEnded && !res.destroyed) {
          res.destroy(streamErr);
        }
      } finally {
        res.off("close", onExportClose);
      }
      return;
    }

    // 9b. Daily Bulk SMS Unique Mobile CSV Export (Single Date or Date Range, Only Unique 10-digit Mobiles)
    if (pathname === "/admin/daily-sms-csv" && method === "GET") {
      if (adminApiLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)। डेटा डाउनलोड करने हेतु अधिकृत एडमिन लॉगिन आवश्यक है।", 401);
      }

      const isCommandUser = adminUser.role === "PHQ" || adminUser.role === "SUPER_ADMIN" || adminUser.role === "DISTRICT";
      if (!isCommandUser) {
        return error("अनधिकृत पहुंच (403 Forbidden)। डेटा डाउनलोड करने की अनुमति केवल पुलिस कमान अधिकारियों को है।", 403);
      }

      const todayIst = getIstMysqlDatetime().slice(0, 10);
      const rawFrom = String(parsedUrl.searchParams.get("fromDate") || parsedUrl.searchParams.get("date") || todayIst).trim();
      const rawTo = String(parsedUrl.searchParams.get("toDate") || rawFrom).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(rawTo)) {
        return error("वैध दिनांक प्रारूप (YYYY-MM-DD) आवश्यक है।", 400);
      }
      const fromDate = rawFrom <= rawTo ? rawFrom : rawTo;
      const toDate = rawFrom <= rawTo ? rawTo : rawFrom;

      let district = sanitizeDistrictParam(parsedUrl.searchParams.get("district"));
      if (adminUser.role === "DISTRICT") {
        district = sanitizeDistrictParam(adminUser.districtId || adminUser.districtName);
        if (!district || district === "all") {
          return error("अनधिकृत पहुंच (403 Forbidden)। जिला असाइनमेंट अनुपस्थित है।", 403);
        }
      }
      const category = String(parsedUrl.searchParams.get("category") || "").trim();
      const { whereClause, args } = buildParticipantFilterWhere({ category, district });
      const dateCond = "created_at >= ? AND created_at <= ?";
      const finalWhere = whereClause ? `${whereClause} AND ${dateCond}` : `WHERE ${dateCond}`;
      const finalArgs = [...args, `${fromDate} 00:00:00`, `${toDate} 23:59:59`];

      const rowsRes = await db.execute({
        sql: `SELECT mobile FROM participants ${finalWhere} ORDER BY created_at DESC, id DESC`,
        args: finalArgs
      });

      const uniqueMobiles = new Set();
      let totalRegistrations = 0;
      for (const r of rowsRes.rows || []) {
        totalRegistrations += 1;
        const digits = String(r.mobile || "").replace(/\D/g, "");
        const tenDigit = digits.length >= 10 ? digits.slice(-10) : digits;
        if (/^[6-9]\d{9}$/.test(tenDigit)) {
          uniqueMobiles.add(tenDigit);
        }
      }

      if (parsedUrl.searchParams.get("preview") === "1") {
        let recentExports = [];
        try {
          const histRes = await db.execute({
            sql: "SELECT actor, details, created_at FROM audit_logs WHERE action = 'DAILY_SMS_CSV_EXPORT' ORDER BY id DESC LIMIT 10",
            args: []
          });
          recentExports = (histRes.rows || []).map(row => {
            try {
              const d = JSON.parse(row.details || "{}");
              return {
                actor: row.actor || "admin",
                createdAt: row.created_at,
                fromDate: d.fromDate || "",
                toDate: d.toDate || "",
                category: d.category || "all",
                uniqueMobiles: Number(d.uniqueMobiles || 0)
              };
            } catch {
              return null;
            }
          }).filter(Boolean);
        } catch {}

        return json({
          success: true,
          fromDate,
          toDate,
          uniqueMobiles: uniqueMobiles.size,
          totalRegistrations,
          recentExports
        });
      }

      const actor = adminUser.fullName || adminUser.username || "phq_admin";
      try {
        await db.execute({
          sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, 'DAILY_SMS_CSV_EXPORT', ?, ?, ?)",
          args: [
            actor,
            JSON.stringify({ fromDate, toDate, category: category || "all", uniqueMobiles: uniqueMobiles.size, totalRegistrations }),
            clientIp,
            getIstMysqlDatetime()
          ]
        });
      } catch {}

      const filename = fromDate === toDate
        ? `Rajasthan_Police_Marathon_SMS_Mobiles_${fromDate}.csv`
        : `Rajasthan_Police_Marathon_SMS_Mobiles_${fromDate}_to_${toDate}.csv`;

      const lines = ["mobile", ...Array.from(uniqueMobiles).map(m => sanitizeCsvCell(m))];
      const csvBody = lines.join("\r\n") + "\r\n";

      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`
      });
      res.end(csvBody);
      return;
    }

    // 10. Admin Live Statistics (Total, Kits Handed Out, Medical Alerts - Supports District Filter)
    if (pathname === "/admin/stats" && method === "GET") {
      if (adminApiLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }

      // RBAC Gate
      const isCommandUser = adminUser.role === "PHQ" || adminUser.role === "SUPER_ADMIN" || adminUser.role === "DISTRICT";
      if (!isCommandUser) {
        return error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      }

      let district = sanitizeDistrictParam(parsedUrl.searchParams.get("district"));
      // RBAC Enforcement
      if (adminUser.role === "DISTRICT") {
        district = sanitizeDistrictParam(adminUser.districtId || adminUser.districtName);
        if (!district || district === "all") {
          return error("अनधिकृत पहुंच (403 Forbidden)। जिला असाइनमेंट अनुपस्थित है।", 403);
        }
      }
      const statsCacheKey = district || "all";
      const cachedStatsEntry = adminStatsCache.get(statsCacheKey);
      if (cachedStatsEntry && Date.now() < cachedStatsEntry.expiresAt) {
        return json({
          ...cachedStatsEntry.payload,
          stats: {
            ...cachedStatsEntry.payload.stats,
            systemHealth: {
              uptimeSeconds: Math.round(process.uptime()),
              memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
              dbEngine: "MySQL / MariaDB"
            }
          }
        });
      }
      const statsGen = adminStatsCacheGeneration;
      const hasDistrictFilter = Boolean(district);
      const whereClause = hasDistrictFilter
        ? "WHERE (LOWER(TRIM(COALESCE(district_id, ''))) = LOWER(?) OR LOWER(TRIM(COALESCE(district_name, ''))) = LOWER(?))"
        : "";
      const args = hasDistrictFilter ? [district, district] : [];
      const pDistrictWhere = hasDistrictFilter
        ? "WHERE (LOWER(TRIM(COALESCE(p.district_id, ''))) = LOWER(?) OR LOWER(TRIM(COALESCE(p.district_name, ''))) = LOWER(?))"
        : "";

      const totalRes = await db.execute({ sql: `SELECT count(*) as count FROM participants ${whereClause};`, args });
      const kitRes = await db.execute({ sql: `SELECT count(*) as count FROM participants ${whereClause ? whereClause + " AND" : "WHERE"} kit_collected = 1;`, args });
      const medicalRes = await db.execute({ sql: `SELECT count(*) as count FROM participants ${whereClause ? whereClause + " AND" : "WHERE"} medical_condition != '' AND medical_condition NOT LIKE '%None%';`, args });
      const catRes = await db.execute({ sql: `SELECT category_id, category_name, count(*) as count FROM participants ${whereClause} GROUP BY category_id, category_name;`, args });
      const genderRes = await db.execute({ sql: `SELECT gender, count(*) as count FROM participants ${whereClause} GROUP BY gender;`, args });
      const distRes = await db.execute({ sql: `SELECT district_name, count(*) as count FROM participants ${whereClause} GROUP BY district_name;`, args });
      const tshirtRes = await db.execute({
        sql: `SELECT UPPER(TRIM(tshirt_size)) as size, count(*) as count FROM participants ${whereClause} GROUP BY UPPER(TRIM(tshirt_size));`,
        args
      });
      const jaipurTshirtRes = await db.execute({
        sql: `SELECT UPPER(TRIM(tshirt_size)) as size, count(*) as count FROM participants WHERE (district_id = 'jaipur_comm' OR LOWER(district_name) LIKE '%jaipur%' OR district_name LIKE '%जयपुर%') GROUP BY UPPER(TRIM(tshirt_size));`,
        args: []
      });
      const ageRes = await db.execute({
        sql: `SELECT
                CASE
                  WHEN dob IS NULL THEN 'N/A'
                  WHEN TIMESTAMPDIFF(YEAR, dob, '2027-01-24') < 18 THEN 'Under 18'
                  WHEN TIMESTAMPDIFF(YEAR, dob, '2027-01-24') BETWEEN 18 AND 25 THEN '18-25'
                  WHEN TIMESTAMPDIFF(YEAR, dob, '2027-01-24') BETWEEN 26 AND 30 THEN '26-30'
                  WHEN TIMESTAMPDIFF(YEAR, dob, '2027-01-24') BETWEEN 31 AND 40 THEN '31-40'
                  WHEN TIMESTAMPDIFF(YEAR, dob, '2027-01-24') BETWEEN 41 AND 50 THEN '41-50'
                  ELSE '51+'
                END AS age_group,
                count(*) AS count
              FROM participants
              ${whereClause}
              GROUP BY age_group;`,
        args
      });
      const bloodRes = await db.execute({
        sql: `SELECT COALESCE(NULLIF(UPPER(TRIM(blood_group)), ''), 'N/A') AS blood_grp, count(*) AS count FROM participants ${whereClause} GROUP BY blood_grp ORDER BY count DESC;`,
        args
      });
      const instRes = await db.execute({
        sql: `SELECT COALESCE(NULLIF(TRIM(institution), ''), 'General Citizen') AS inst_name, count(*) AS count FROM participants ${whereClause} GROUP BY inst_name ORDER BY count DESC LIMIT 10;`,
        args
      });
      const deepRes = await db.execute({
        sql: `SELECT
                SUM(CASE WHEN LOWER(TRIM(COALESCE(institution, ''))) = 'rajasthan police' THEN 1 ELSE 0 END) AS serving_police,
                SUM(CASE WHEN LOWER(TRIM(COALESCE(institution, ''))) LIKE '%retired%' THEN 1 ELSE 0 END) AS retired_police,
                SUM(CASE WHEN LOWER(TRIM(COALESCE(institution, ''))) != 'rajasthan police' AND LOWER(TRIM(COALESCE(institution, ''))) NOT LIKE '%retired%' THEN 1 ELSE 0 END) AS non_police,
                SUM(CASE WHEN medical_notes LIKE '%पूर्व मैराथन अनुभव%' THEN 1 ELSE 0 END) AS previous_marathon
              FROM participants
              ${whereClause};`,
        args
      });
      const prevMarathonRes = await db.execute({
        sql: `SELECT medical_notes
              FROM participants
              ${whereClause ? whereClause + " AND" : "WHERE"} medical_notes LIKE '%पूर्व मैराथन अनुभव%';`,
        args
      });
      const expoCountersRes = await db.execute({
        sql: `SELECT
                COALESCE(NULLIF(TRIM(SUBSTRING_INDEX(COALESCE(collected_by, ''), ' [', 1)), ''), 'Counter-01') AS counter_name,
                NULLIF(TRIM(CASE WHEN LOCATE(' [', COALESCE(collected_by, '')) > 0 THEN TRIM(TRAILING ']' FROM SUBSTRING_INDEX(collected_by, ' [', -1)) ELSE '' END), '') AS operator_name,
                COUNT(*) AS count,
                MAX(kit_collected_at) AS last_scan
              FROM participants
              ${whereClause ? whereClause + " AND" : "WHERE"} kit_collected = 1
              GROUP BY counter_name, operator_name;`,
        args
      });
      const catGenderRes = await db.execute({
        sql: `SELECT category_name, LOWER(COALESCE(gender, 'other')) AS gender, COUNT(*) AS count
              FROM participants
              ${whereClause}
              GROUP BY category_name, LOWER(COALESCE(gender, 'other'));`,
        args
      });
      const familyRes = await db.execute({
        sql: `SELECT COUNT(*) AS multi_mobiles, COALESCE(SUM(cnt), 0) AS multi_runners
              FROM (
                SELECT mobile, COUNT(*) AS cnt
                FROM participants
                ${whereClause}
                GROUP BY mobile
                HAVING COUNT(*) >= 2
              ) fam;`,
        args
      });

      // Build last 14 event-local (IST / Asia/Kolkata) calendar dates, preserving zero-registration days
      const istTodayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      const [ty, tm, td] = istTodayStr.split("-").map(Number);
      const last14Dates = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date(Date.UTC(ty, tm - 1, td - i));
        last14Dates.push(d.toISOString().slice(0, 10));
      }
      const startDateStr = `${last14Dates[0]} 00:00:00`;
      const trendWhere = whereClause ? `${whereClause} AND created_at >= ?` : `WHERE created_at >= ?`;
      const trendRes = await db.execute({
        sql: `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') as reg_date, count(*) as count FROM participants ${trendWhere} GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d');`,
        args: [...args, startDateStr]
      });
      const trendCountMap = new Map((trendRes.rows || []).map((r) => [String(r.reg_date), Number(r.count) || 0]));
      const dailyTrend = last14Dates.map((date) => ({ date, count: trendCountMap.get(date) || 0 }));

      const mapTshirtRows = (rows) => {
        const counts = { XS: 0, S: 0, M: 0, L: 0, XL: 0, XXL: 0 };
        for (const row of rows || []) {
          const sz = String(row.size || "").toUpperCase();
          if (Object.prototype.hasOwnProperty.call(counts, sz)) {
            counts[sz] = Number(row.count) || 0;
          }
        }
        return counts;
      };
      const tshirtCounts = mapTshirtRows(tshirtRes.rows);
      const jaipurTshirtCounts = mapTshirtRows(jaipurTshirtRes.rows);

      const ageGroupOrder = ["Under 18", "18-25", "26-30", "31-40", "41-50", "51+", "N/A"];
      const ageCountMap = new Map((ageRes.rows || []).map((r) => [String(r.age_group), Number(r.count) || 0]));
      const byAgeGroup = ageGroupOrder
        .filter((g) => g !== "N/A" || ageCountMap.has("N/A"))
        .map((g) => ({ ageGroup: g, count: ageCountMap.get(g) || 0 }));

      const total = Number(totalRes.rows[0]?.count) || 0;
      const kitsDistributed = Number(kitRes.rows[0]?.count) || 0;
      const servingPolice = Number(deepRes.rows[0]?.serving_police) || 0;
      const retiredPolice = Number(deepRes.rows[0]?.retired_police) || 0;
      const previousMarathon = Number(deepRes.rows[0]?.previous_marathon) || 0;
      const nonPolice = Number(deepRes.rows[0]?.non_police) || 0;

      const prevEventMap = new Map();
      for (const row of prevMarathonRes.rows || []) {
        const match = /\[पूर्व मैराथन अनुभव:\s*([^\]]*)\]/i.exec(String(row.medical_notes || ""));
        const rawDetail = match ? String(match[1] || "").trim().replace(/\s+/g, " ") : "";
        const key = rawDetail ? rawDetail.toLowerCase() : "__UNSPECIFIED__";
        if (!prevEventMap.has(key)) {
          prevEventMap.set(key, {
            eventName: rawDetail || "Details Not Specified",
            rawKey: rawDetail || "__UNSPECIFIED__",
            count: 0
          });
        }
        prevEventMap.get(key).count += 1;
      }
      const byPreviousMarathon = Array.from(prevEventMap.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 12);

      const catGenderMap = new Map();
      for (const row of catGenderRes.rows || []) {
        const cat = String(row.category_name || "Other");
        if (!catGenderMap.has(cat)) {
          catGenderMap.set(cat, { categoryName: cat, male: 0, female: 0, other: 0, total: 0 });
        }
        const entry = catGenderMap.get(cat);
        const cnt = Number(row.count) || 0;
        const g = String(row.gender || "").toLowerCase();
        if (g === "male") entry.male += cnt;
        else if (g === "female") entry.female += cnt;
        else entry.other += cnt;
        entry.total += cnt;
      }

      const statsPayload = {
        success: true,
        stats: {
          total,
          kitsDistributed,
          kitsPending: Math.max(0, total - kitsDistributed),
          medicalAlerts: Number(medicalRes.rows[0]?.count) || 0,
          byCategory: catRes.rows,
          byGender: genderRes.rows,
          byDistrict: distRes.rows,
          tshirtCounts,
          jaipurTshirtCounts,
          byAgeGroup,
          byBloodGroup: (bloodRes.rows || []).map((r) => ({ bloodGroup: r.blood_grp, count: Number(r.count) || 0 })),
          byInstitution: (instRes.rows || []).map((r) => ({ institution: r.inst_name, count: Number(r.count) || 0 })),
          deepSummary: { servingPolice, retiredPolice, nonPolice, previousMarathon },
          byPreviousMarathon,
          expoCounters: (() => {
            const counterMap = new Map();
            for (const r of expoCountersRes.rows || []) {
              const counterName = String(r.counter_name || "Counter-01");
              if (!counterMap.has(counterName)) {
                counterMap.set(counterName, { counterName, operators: new Set(), count: 0, lastScan: null });
              }
              const entry = counterMap.get(counterName);
              if (r.operator_name) {
                entry.operators.add(String(r.operator_name));
              }
              entry.count += Number(r.count) || 0;
              if (r.last_scan && (!entry.lastScan || String(r.last_scan) > String(entry.lastScan))) {
                entry.lastScan = r.last_scan;
              }
            }
            return Array.from(counterMap.values())
              .sort((a, b) => b.count - a.count)
              .slice(0, 12)
              .map((c) => ({
                counterName: c.counterName,
                operators: Array.from(c.operators).sort(),
                count: c.count,
                lastScan: c.lastScan
              }));
          })(),
          catGenderMatrix: Array.from(catGenderMap.values()).sort((a, b) => b.total - a.total),
          familyInsights: {
            multiRunnerMobiles: Number(familyRes.rows[0]?.multi_mobiles) || 0,
            multiRunnerTotal: Number(familyRes.rows[0]?.multi_runners) || 0
          },
          systemHealth: {
            uptimeSeconds: Math.round(process.uptime()),
            memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
            dbEngine: "MySQL / MariaDB"
          },
          dailyTrend
        }
      };

      // Senior-Dev Analytics: Event Funnel, Race-Day Checkpoint Flow, and SMS Outbox Health
      try {
        const funnelRes = await db.execute({
          sql: `SELECT
                  category_id,
                  category_name,
                  COUNT(*) AS registered,
                  SUM(CASE WHEN kit_collected = 1 THEN 1 ELSE 0 END) AS kit_collected,
                  SUM(CASE WHEN gate_entered = 1 THEN 1 ELSE 0 END) AS gate_entered,
                  SUM(CASE WHEN UPPER(TRIM(COALESCE(status, ''))) IN ('FINISHED', 'COMPLETED') OR COALESCE(finish_time, '') != '' THEN 1 ELSE 0 END) AS finished
                FROM participants
                ${whereClause}
                GROUP BY category_id, category_name;`,
          args
        });
        const startedByCat = new Map();
        let startedQueryOk = false;
        try {
          const startedRes = await db.execute({
            sql: `SELECT p.category_id, COUNT(DISTINCT s.bib_number) AS started_cnt
                  FROM t_timing_scans s
                  INNER JOIN participants p ON p.bib_number = s.bib_number
                  ${pDistrictWhere}
                  GROUP BY p.category_id;`,
            args
          });
          startedQueryOk = true;
          for (const row of (startedRes.rows || [])) {
            const key = String(row.category_id || "").trim().toLowerCase();
            if (key) startedByCat.set(key, (startedByCat.get(key) || 0) + (Number(row.started_cnt) || 0));
          }
        } catch {
          // t_timing_scans may not exist yet in restricted environments
        }
        const funnelRowsMap = new Map();
        for (const row of (funnelRes.rows || [])) {
          const catId = String(row.category_id || "").trim().toLowerCase() || "other";
          const existing = funnelRowsMap.get(catId) || {
            categoryId: catId,
            categoryName: row.category_name || catId.toUpperCase(),
            registered: 0,
            kitCollected: 0,
            gateEntered: 0,
            started: startedQueryOk ? (startedByCat.get(catId) || 0) : null,
            finished: 0
          };
          existing.registered += Number(row.registered) || 0;
          existing.kitCollected += Number(row.kit_collected) || 0;
          existing.gateEntered += Number(row.gate_entered) || 0;
          existing.finished += Number(row.finished) || 0;
          funnelRowsMap.set(catId, existing);
        }
        const categories = Array.from(funnelRowsMap.values()).sort((a, b) => b.registered - a.registered);
        const totals = categories.reduce((acc, item) => ({
          registered: acc.registered + item.registered,
          kitCollected: acc.kitCollected + item.kitCollected,
          gateEntered: acc.gateEntered + item.gateEntered,
          started: startedQueryOk ? (acc.started + (item.started || 0)) : null,
          finished: acc.finished + item.finished
        }), { registered: 0, kitCollected: 0, gateEntered: 0, started: startedQueryOk ? 0 : null, finished: 0 });
        statsPayload.stats.eventFunnel = { categories, totals };
      } catch {
        statsPayload.stats.eventFunnel = {
          categories: [],
          totals: { registered: total, kitCollected: kitsDistributed, gateEntered: null, started: null, finished: null }
        };
      }

      try {
        const cpRes = await db.execute({
          sql: `SELECT
                  COALESCE(SUM(has_start), 0) AS start_cnt,
                  COALESCE(SUM(has_cp5k), 0) AS cp5k_cnt,
                  COALESCE(SUM(has_cp10k), 0) AS cp10k_cnt,
                  COALESCE(SUM(has_finish), 0) AS finish_cnt,
                  COALESCE(SUM(CASE WHEN has_start = 1 AND has_finish = 0 AND is_finished_participant = 0 THEN 1 ELSE 0 END), 0) AS on_track_cnt
                FROM (
                  SELECT
                    s.bib_number,
                    MAX(CASE WHEN LOWER(TRIM(s.checkpoint_id)) IN ('start', 'start_line', '0k', '0km') THEN 1 ELSE 0 END) AS has_start,
                    MAX(CASE WHEN LOWER(TRIM(s.checkpoint_id)) IN ('cp_5k', '5k', '5km', 'cp5k') THEN 1 ELSE 0 END) AS has_cp5k,
                    MAX(CASE WHEN LOWER(TRIM(s.checkpoint_id)) IN ('cp_10k', '10k', '10km', 'cp10k') THEN 1 ELSE 0 END) AS has_cp10k,
                    MAX(CASE WHEN LOWER(TRIM(s.checkpoint_id)) IN ('finish', 'finish_line', 'end') THEN 1 ELSE 0 END) AS has_finish,
                    MAX(CASE WHEN UPPER(TRIM(COALESCE(p.status, ''))) IN ('FINISHED', 'COMPLETED') OR COALESCE(p.finish_time, '') != '' THEN 1 ELSE 0 END) AS is_finished_participant
                  FROM t_timing_scans s
                  ${hasDistrictFilter ? "INNER" : "LEFT"} JOIN participants p ON p.bib_number = s.bib_number
                  ${pDistrictWhere}
                  GROUP BY s.bib_number
                ) per_bib;`,
          args
        });
        const cpRow = cpRes.rows?.[0] || {};
        statsPayload.stats.checkpointFlow = {
          start: Number(cpRow.start_cnt) || 0,
          cp5k: Number(cpRow.cp5k_cnt) || 0,
          cp10k: Number(cpRow.cp10k_cnt) || 0,
          finish: Number(cpRow.finish_cnt) || 0,
          onTrack: Number(cpRow.on_track_cnt) || 0
        };
      } catch {
        statsPayload.stats.checkpointFlow = { start: null, cp5k: null, cp10k: null, finish: null, onTrack: null };
      }

      try {
        const todayIst = getIstMysqlDatetime().slice(0, 10);
        const outboxRes = await db.execute({
          sql: `SELECT
                  SUM(CASE WHEN status IN ('PENDING', 'PROCESSING') THEN 1 ELSE 0 END) AS pending,
                  SUM(CASE WHEN status = 'EXHAUSTED' THEN 1 ELSE 0 END) AS exhausted,
                  SUM(CASE WHEN status = 'SENT' AND DATE(updated_at) = ? THEN 1 ELSE 0 END) AS sent_today
                FROM t_sms_outbox;`,
          args: [todayIst]
        });
        const row = outboxRes.rows?.[0] || {};
        statsPayload.stats.smsOutboxHealth = {
          pending: Number(row.pending) || 0,
          exhausted: Number(row.exhausted) || 0,
          sentToday: Number(row.sent_today) || 0,
          memoryQueued: getSmsOutboxMemoryCount()
        };
      } catch {
        statsPayload.stats.smsOutboxHealth = {
          pending: null,
          exhausted: null,
          sentToday: null,
          memoryQueued: getSmsOutboxMemoryCount()
        };
      }
      if (statsGen === adminStatsCacheGeneration) {
        if (!adminStatsCache.has(statsCacheKey) && adminStatsCache.size >= ADMIN_STATS_CACHE_MAX) {
          const oldestKey = adminStatsCache.keys().next().value;
          if (oldestKey !== undefined) adminStatsCache.delete(oldestKey);
        }
        adminStatsCache.set(statsCacheKey, { expiresAt: Date.now() + ADMIN_STATS_TTL_MS, payload: statsPayload });
      }

      return json(statsPayload);
    }

    // 11. Expo Desk: RFID Kit & Bib Allotment Counter
    if (pathname === "/admin/kit-distribution" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)। किट वितरण हेतु अधिकृत लॉगिन आवश्यक है।", 401);
      }

      const body = await parseJsonBody(req);
      const runnerIdentifier = (body.bibNumber || body.query || "").trim();
      const physicalBibNumber = (body.physicalBibNumber || body.assignedBibNumber || "").trim().toUpperCase();
      const rfidTag = (body.rfidTagId || "").trim();
      const counterName = (body.counterId || body.collectedBy || "Police Line Expo Counter").trim();

      if (!runnerIdentifier) {
        return error("कृपया पंजीकरण संख्या, बिब नंबर, मोबाइल नंबर अथवा ई-पास आईडी प्रदान करें।", 400);
      }

      const q = runnerIdentifier;
      const findRes = await db.execute({
        sql: "SELECT * FROM participants WHERE bib_number = ? OR physical_bib_number = ? OR mobile = ? OR certificate_id = ? OR qr_token = ? LIMIT 1",
        args: [q, q.toUpperCase(), q, q, q]
      });

      if (findRes.rows.length === 0) {
        return error("धावक रिकॉर्ड नहीं मिला। कृपया पंजीकरण संख्या अथवा मोबाइल नंबर पुनः जांचें।", 404);
      }

      const runner = findRes.rows[0];
      if (physicalBibNumber) {
        const dupBibRes = await db.execute({
          sql: "SELECT id, full_name, bib_number FROM participants WHERE UPPER(physical_bib_number) = ? AND id != ? LIMIT 1",
          args: [physicalBibNumber, runner.id]
        });
        if (dupBibRes.rows.length > 0) {
          const other = dupBibRes.rows[0];
          return error(`⚠️ फिजिकल बिब नंबर "${physicalBibNumber}" पहले से धावक ${other.full_name} (${other.bib_number}) को आवंटित है!`, 409);
        }
      }

      const now = getIstMysqlDatetime();
      const tag = rfidTag || (physicalBibNumber ? `RFID-${physicalBibNumber}` : `RFID-${runner.bib_number}`);
      const counter = counterName;

      await db.execute({
        sql: `UPDATE participants SET 
                kit_collected = 1, 
                kit_collected_at = ?, 
                rfid_tag_id = ?, 
                physical_bib_number = ?,
                collected_by = ? 
              WHERE id = ?`,
        args: [now, tag, physicalBibNumber, counter, runner.id]
      });
      registerRfidMapping(tag, runner.bib_number);

      // Audit Log
      await db.execute({
        sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, ?, ?, ?, ?)",
        args: [counter, "KIT_ALLOTTED", `RegID: ${runner.bib_number}${physicalBibNumber ? `, PhysicalBib: ${physicalBibNumber}` : ''}, RFID: ${tag}, Runner: ${runner.full_name}`, clientIp, now]
      });

      return json({
        success: true,
        message: `✅ किट एवं RFID बिब सफलतापूर्वक आवंटित! (${runner.full_name}${physicalBibNumber ? ` • Bib #${physicalBibNumber}` : ''})`,
        participant: {
          ...runner,
          kit_collected: 1,
          kit_collected_at: now,
          rfid_tag_id: tag,
          physical_bib_number: physicalBibNumber || null,
          collected_by: counter
        }
      });
    }

    // 12. Race Day Official Leaderboard & Standings
    if (pathname === "/leaderboard" && method === "GET") {
      if (adminApiLimiter.isRateLimited(clientIp)) {
        return error("अत्यधिक अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      }
      const category = parsedUrl.searchParams.get("category") || "all";
      const gender = parsedUrl.searchParams.get("gender") || "all";
      const limitCheck = parseBoundedIntParam(parsedUrl.searchParams.get("limit"), { defaultValue: 50, min: 1, max: 100, name: "limit" });
      if (!limitCheck.valid) return error(limitCheck.error, 400);
      const limit = limitCheck.value;

      let whereClause = "WHERE (status = 'FINISHED' OR finish_time IS NOT NULL OR EXISTS (SELECT 1 FROM t_timing_scans s WHERE s.bib_number = participants.bib_number))";
      const args = [];

      if (category && category !== "all") {
        whereClause += " AND category_id = ?";
        args.push(category);
      }
      if (gender && gender !== "all") {
        whereClause += " AND gender = ?";
        args.push(gender.toLowerCase());
      }

      const querySql = `
        SELECT 
          id, bib_number, full_name, gender, category_id, category_name, 
          district_name, status, finish_time, overall_rank, gender_rank, certificate_id
        FROM participants 
        ${whereClause}
        ORDER BY 
          CASE WHEN status = 'FINISHED' THEN 0 ELSE 1 END,
          overall_rank ASC,
          finish_time ASC
        LIMIT ?;
      `;

      const leadRes = await db.execute({ sql: querySql, args: [...args, limit] });
      const rows = leadRes.rows || [];

      const scansByBib = new Map();
      if (rows.length > 0) {
        const bibs = rows.map(r => r.bib_number).filter(Boolean);
        if (bibs.length > 0) {
          const ph = bibs.map(() => "?").join(", ");
          const scansRes = await db.execute({
            sql: `SELECT bib_number, checkpoint_id, checkpoint_name, km, scan_time, elapsed_seconds
                  FROM t_timing_scans
                  WHERE bib_number IN (${ph})
                  ORDER BY km ASC, elapsed_seconds ASC`,
            args: bibs
          });
          for (const s of scansRes.rows || []) {
            const list = scansByBib.get(s.bib_number) || [];
            list.push(s);
            scansByBib.set(s.bib_number, list);
          }
        }
      }

      const formatHms = (sec) => {
        const s = Math.max(0, Math.trunc(Number(sec) || 0));
        const h = String(Math.floor(s / 3600)).padStart(2, "0");
        const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
        const r = String(s % 60).padStart(2, "0");
        return `${h}:${m}:${r}`;
      };

      const parseScanTimeMs = (scanTimeStr, referenceDayIso = "2027-01-24") => {
        const raw = String(scanTimeStr || "").trim();
        if (!raw) return null;
        if (/^\d{13}$/.test(raw)) return Number(raw);
        if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/.test(raw)) {
          const normalized = raw.replace(" ", "T");
          const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
          const parsed = Date.parse(hasTz ? normalized : `${normalized}+05:30`);
          if (Number.isFinite(parsed)) return parsed;
        }
        const timeMatch = raw.match(/^(\d{1,2}):(\d{2}):(\d{2})(?:\s*(AM|PM))?$/i);
        if (timeMatch) {
          let hh = Number(timeMatch[1]);
          const mm = Number(timeMatch[2]);
          const ss = Number(timeMatch[3]);
          const ampm = timeMatch[4] ? timeMatch[4].toUpperCase() : "";
          const validHour = ampm ? (hh >= 1 && hh <= 12) : (hh >= 0 && hh <= 23);
          if (ampm === "PM" && hh < 12) hh += 12;
          if (ampm === "AM" && hh === 12) hh = 0;
          if (validHour && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59) {
            const parsed = Date.parse(`${referenceDayIso}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}+05:30`);
            if (Number.isFinite(parsed)) return parsed;
          }
        }
        return null;
      };

      const minFinishByCat = { "21k": 3300, "10k": 1440, "5k": 720, "2k": 240 };

      const enrichedLeaderboard = rows.map(row => {
        const bibScans = scansByBib.get(row.bib_number) || [];
        const startScan = bibScans.find(s => /^start$/i.test(String(s.checkpoint_id || "").trim()));
        const finishScan = bibScans.find(s => /^finish$/i.test(String(s.checkpoint_id || "").trim()));
        let chipTime = null;
        let finishElapsed = 0;
        const hasKnownFinishElapsed = Boolean(finishScan && Number.isFinite(Number(finishScan.elapsed_seconds)) && Number(finishScan.elapsed_seconds) > 0);
        const hasKnownStartElapsed = Boolean(startScan && Number.isFinite(Number(startScan.elapsed_seconds)) && Number(startScan.elapsed_seconds) > 0);

        if (startScan && finishScan) {
          const startMs = parseScanTimeMs(startScan.scan_time);
          const finishMs = parseScanTimeMs(finishScan.scan_time);
          if (startMs !== null && finishMs !== null && finishMs > startMs) {
            finishElapsed = Math.floor((finishMs - startMs) / 1000);
            chipTime = formatHms(finishElapsed);
          } else if (hasKnownStartElapsed && hasKnownFinishElapsed && Number(finishScan.elapsed_seconds) > Number(startScan.elapsed_seconds)) {
            finishElapsed = Number(finishScan.elapsed_seconds) - Number(startScan.elapsed_seconds);
            chipTime = formatHms(finishElapsed);
          }
        }
        if (!chipTime && hasKnownFinishElapsed) {
          finishElapsed = Number(finishScan.elapsed_seconds);
          chipTime = formatHms(finishElapsed);
        }
        if (!chipTime) {
          chipTime = row.finish_time || null;
        }

        const catKey = String(row.category_id || "").toLowerCase();
        const minSec = minFinishByCat[catKey] || 0;
        const hasIntermediateCheckpoint = bibScans.some(s => {
          const cp = String(s.checkpoint_id || "").trim().toLowerCase();
          return cp !== "" && cp !== "start" && cp !== "finish";
        });
        let anomalyFlag = false;
        let anomalyReason = "";
        if (finishElapsed > 0 && minSec > 0 && finishElapsed < minSec) {
          anomalyFlag = true;
          anomalyReason = "Impossible finish pace";
        } else if ((catKey === "21k" || catKey === "10k") && finishScan && !hasIntermediateCheckpoint) {
          anomalyFlag = true;
          anomalyReason = "Missing intermediate checkpoint split";
        }

        return {
          ...row,
          chip_time: chipTime,
          anomaly_flag: anomalyFlag,
          anomaly_reason: anomalyReason,
          scans: bibScans.map(s => ({
            km: s.km,
            checkpoint_id: s.checkpoint_id,
            scan_time: s.scan_time,
            elapsed_seconds: s.elapsed_seconds
          }))
        };
      });

      return json({
        success: true,
        count: enrichedLeaderboard.length,
        leaderboard: enrichedLeaderboard
      });
    }

    // 13. Admin Certificate Management: Statistics & Live Ledger
    if (pathname === "/admin/certificates/stats" && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }

      let district = sanitizeDistrictParam(parsedUrl.searchParams.get("district"));
      if (adminUser.role === "DISTRICT") {
        district = sanitizeDistrictParam(adminUser.districtId || adminUser.districtName);
        if (!district || district === "all") {
          return error("अनधिकृत पहुंच (403 Forbidden)। जिला असाइनमेंट अनुपस्थित है।", 403);
        }
      }

      const whereClause = "";
      const args = [];

      const totalRes = await db.execute({ sql: `SELECT count(*) as count FROM participants ${whereClause};`, args });
      const gateRes = await db.execute({ 
        sql: `SELECT count(*) as count FROM participants ${whereClause ? whereClause + " AND" : "WHERE"} (gate_entered = 1 OR status = 'FINISHED' OR status = 'ON_TRACK');`, 
        args 
      });
      const issuedRes = await db.execute({ 
        sql: `SELECT count(*) as count FROM participants ${whereClause ? whereClause + " AND" : "WHERE"} (certificate_issued = 1 OR status = 'CERT_ISSUED' OR status = 'FINISHED');`, 
        args 
      });

      const total = Number(totalRes.rows[0]?.count) || 0;
      const gateScanned = Number(gateRes.rows[0]?.count) || 0;
      const issued = Number(issuedRes.rows[0]?.count) || 0;

      let recentLogs = [];
      try {
        const logsRes = await db.execute({
          sql: "SELECT actor, action, details, created_at FROM audit_logs WHERE action IN ('CERTIFICATES_BATCH_GENERATED', 'CERTIFICATE_SENT', 'CERTIFICATE_NOTIFY_SENT') ORDER BY id DESC LIMIT 6"
        });
        recentLogs = logsRes.rows;
      } catch (e) {}

      return json({
        success: true,
        district: district || "ALL",
        stats: {
          totalRegistered: total,
          gateScanned: gateScanned,
          certificatesIssued: issued,
          pendingIssuance: Math.max(0, total - issued),
          recentLogs
        }
      });
    }

    // 14. Admin Certificate Management: 1-Click Mass Certificate Generation & SMS/Email Dispatch
    if (pathname === "/admin/certificates/batch-generate" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }

      const body = await parseJsonBody(req);
      let districtId = sanitizeDistrictParam(body.districtId);
      const eligibilityMode = body.eligibilityMode === "GATE_SCANNED_ONLY" ? "GATE_SCANNED_ONLY" : "ALL_REGISTERED";

      // RBAC Enforcement: District SP is locked to their district
      if (adminUser.role === "DISTRICT") {
        districtId = sanitizeDistrictParam(adminUser.districtId || adminUser.districtName);
        if (!districtId || districtId === "all") {
          return error("अनधिकृत पहुंच (403 Forbidden)। जिला असाइनमेंट अनुपस्थित है।", 403);
        }
      }

      let whereClause = "WHERE 1=1";
      const args = [];

      if (districtId) {
        whereClause += " AND (LOWER(TRIM(district_id)) = LOWER(?) OR LOWER(TRIM(district_name)) = LOWER(?))";
        args.push(districtId, districtId);
      }

      if (eligibilityMode === "GATE_SCANNED_ONLY") {
        whereClause += " AND (gate_entered = 1 OR status = 'FINISHED' OR status = 'ON_TRACK')";
      }

      // 1. Fetch eligible runners to notify
      const fetchSql = `
        SELECT id, bib_number, full_name, mobile, email, category_id, category_name, district_id, district_name, certificate_id, finish_time 
        FROM participants 
        ${whereClause};
      `;
      const runnersRes = await db.execute({ sql: fetchSql, args });
      const targetRunners = runnersRes.rows;

      if (targetRunners.length === 0) {
        return json({
          success: false,
          count: 0,
          code: "ZERO_GATE_SCANNED",
          message: eligibilityMode === "GATE_SCANNED_ONLY"
            ? "चयनित जिले में कोई गेट-स्कैन उपस्थित धावक नहीं मिला। (यदि चेकपॉइंट पर स्कैनर अनुपलब्ध रहा हो तो 'समस्त पंजीकृत धावक' विकल्प चुनें)।"
            : "चयनित फ़िल्टर में कोई धावक रिकॉर्ड नहीं मिला।"
        });
      }

      // 2. Perform mass DB update in one transaction
      const now = getIstMysqlDatetime();
      const updateSql = `
        UPDATE participants 
        SET certificate_issued = 1, 
            certificate_issued_at = ?, 
            status = CASE WHEN status = 'FINISHED' THEN 'FINISHED' ELSE 'CERT_ISSUED' END 
        ${whereClause};
      `;
      await db.execute({ sql: updateSql, args: [now, ...args] });

      // 3. Immutable Police Audit Log
      await db.execute({
        sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, ?, ?, ?, ?)",
        args: [
          adminUser.fullName || adminUser.username || "COMMAND_ADMIN",
          "CERTIFICATES_BATCH_GENERATED",
          `District: ${districtId || 'ALL'}, Mode: ${eligibilityMode}, Count: ${targetRunners.length}`,
          clientIp,
          now
        ]
      });

      // 4. Async background SMS & Email notification queue
      const formattedRunners = targetRunners.map(r => {
        const isJaipur = (r.district_id?.toLowerCase().includes("jaipur") || r.district_name?.toLowerCase().includes("जयपुर")) && (r.category_id === "21k" || r.category_id === "10k");
        return {
          fullName: r.full_name,
          mobile: r.mobile,
          email: r.email,
          certificateId: r.certificate_id,
          finishTime: r.finish_time,
          categoryName: r.category_name,
          districtName: r.district_name,
          isJaipurTimed: isJaipur
        };
      });

      batchDispatchCertificateNotifications(formattedRunners).catch(e => {
        console.error("[Batch Dispatch Error]:", e);
      });

      return json({
        success: true,
        count: targetRunners.length,
        eligibilityMode,
        districtId: districtId || "ALL",
        message: `✅ कुल ${targetRunners.length} प्रमाण पत्र सफलतापूर्वक जारी किए गए! अधिकृत SMS एवं ईमेल बैकग्राउंड कतार में प्रेषित कर दिए गए हैं।`
      });
    }

    // 15. Admin System Audit Trail (RBAC: Command Staff)
    if (pathname === "/admin/audit-logs" && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      const isCommandUser = adminUser.role === "PHQ" || adminUser.role === "SUPER_ADMIN" || adminUser.role === "DISTRICT";
      if (!isCommandUser) {
        return error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      }

      const limitCheck = parseBoundedIntParam(parsedUrl.searchParams.get("limit"), { defaultValue: 100, min: 1, max: 500, name: "limit" });
      if (!limitCheck.valid) return error(limitCheck.error, 400);
      const limit = limitCheck.value;

      // Strictly query ADMIN ACCESS & COMMAND SECURITY events only
      let sql = `
        SELECT id, actor, action, details, ip, created_at 
        FROM audit_logs 
        WHERE action IN (
          'ADMIN_LOGIN', 
          'ADMIN_LOGOUT', 
          'EXPO_VOLUNTEER_LOGIN', 
          'GATE_MARSHAL_LOGIN', 
          'CERTIFICATES_BATCH_GENERATED', 
          'MASS_BROADCAST_SENT', 
          'VOLUNTEER_REGISTERED'
        )
      `;
      let args = [];
      if (adminUser.role === "DISTRICT") {
        const distName = adminUser.districtName || adminUser.districtId;
        sql += " AND (details LIKE ? OR actor LIKE ?)";
        args.push(`%${distName}%`, `%${adminUser.username}%`);
      }
      sql += " ORDER BY id DESC LIMIT ?;";
      args.push(limit);

      const rowsRes = await db.execute({ sql, args });
      return json({
        success: true,
        count: rowsRes.rows.length,
        logs: rowsRes.rows
      });
    }

    // 16. Admin Mass Communication / WhatsApp & SMS Broadcast Command Center
    if (pathname === "/admin/broadcast" && method === "POST") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      const isCommandUser = adminUser.role === "PHQ" || adminUser.role === "SUPER_ADMIN" || adminUser.role === "DISTRICT";
      if (!isCommandUser) {
        return error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      }
      const body = await parseJsonBody(req);
      const templateType = (body.templateType || body.campaignType || "CUSTOM").toUpperCase();
      const rawChannel = (body.channel || "SMS").trim();
      const targetChannel = rawChannel.toUpperCase(); // "SMS", "WHATSAPP", "BOTH"
      const targetAudience = (body.targetAudience || body.audience || "all").toLowerCase(); // "all", "kit_pending", "kit_collected", "single"
      const targetCategory = (body.targetCategory || body.category || "all").toLowerCase();
      const targetDistrict = (body.targetDistrict || body.district || "all").trim();
      const searchQuery = (body.searchQuery || body.q || "").trim();

      const baseTemplate = BROADCAST_TEMPLATES[templateType] || BROADCAST_TEMPLATES.CUSTOM;
      const title = (body.title || baseTemplate.title || "प्रसारण संदेश").trim();
      const message = (body.message || baseTemplate.text || "").trim();

      if (!title || !message) {
        return error("शीर्षक एवं संदेश दोनों दर्ज करना आवश्यक है।", 400);
      }

      let whereClause = "WHERE 1=1";
      const args = [];

      if (targetCategory && targetCategory !== "all") {
        whereClause += " AND category_id = ?";
        args.push(targetCategory);
      }

      if (targetAudience === "kit_pending") {
        whereClause += " AND (kit_collected = 0 OR kit_collected IS NULL)";
      } else if (targetAudience === "kit_collected") {
        whereClause += " AND kit_collected = 1";
      } else if (targetAudience === "single" && searchQuery) {
        whereClause += " AND (bib_number = ? OR physical_bib_number = ? OR mobile = ? OR masked_mobile = ?)";
        args.push(searchQuery, searchQuery.toUpperCase(), searchQuery, searchQuery);
      }

      const BATCH_SIZE = 2000;
      const runners = [];
      let lastId = null;
      while (true) {
        const batchWhere = lastId !== null
          ? `${whereClause ? whereClause + " AND" : "WHERE"} id > ?`
          : whereClause;
        const batchArgs = lastId !== null ? [...args, lastId, BATCH_SIZE] : [...args, BATCH_SIZE];
        const batchRes = await db.execute({
          sql: `SELECT id, bib_number, full_name, mobile, category_name, district_name, tshirt_size, certificate_id, kit_collected FROM participants ${batchWhere} ORDER BY id ASC LIMIT ?;`,
          args: batchArgs
        });
        const rows = batchRes.rows || [];
        if (rows.length === 0) break;
        runners.push(...rows);
        if (rows.length < BATCH_SIZE) break;
        lastId = rows[rows.length - 1].id;
      }
      const recipientsCount = runners.length;

      const isDistrict = adminUser.role === "DISTRICT";
      const sampleRunner = runners[0] || (isDistrict ? {
        fullName: "Kavita Meena",
        bibNumber: `RJ-${getDistrictCode(adminUser.districtId || adminUser.districtName || 'alwar')}-05K-3042`,
        categoryName: "5 KM Community Run",
        districtName: adminUser.districtName || "Alwar",
        tshirtSize: "N/A",
        certificateId: `RJ-POL-2027-${adminUser.districtId || '3042'}`
      } : {
        fullName: "Sunita Choudhary",
        bibNumber: "RJ-21K-1009",
        categoryName: "21 KM Half Marathon",
        districtName: "Jaipur",
        tshirtSize: "L (Large)",
        certificateId: "RPM-2027-CONF-8821"
      });
      const samplePreview = resolveMessagePlaceholders(message, sampleRunner);
      const now = getIstMysqlDatetime();

      try {
        await db.execute({
          sql: "INSERT INTO audit_logs (actor, action, details, ip, created_at) VALUES (?, ?, ?, ?, ?)",
          args: [
            adminUser.username || "COMMAND_ADMIN",
            "MASS_BROADCAST_SENT",
            `Campaign: ${templateType} | Channel: ${rawChannel} | Target: ${targetAudience}/${targetCategory} | Count: ${recipientsCount} | Title: ${title}`,
            clientIp,
            now
          ]
        });
      } catch (e) {}

      const broadcastDltId = (process.env.SMS_DLT_TEMPLATE_ID || "").trim();

      const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
      const dispatchAllRunners = async () => {
        const CHUNK_SIZE = isServerless ? 10 : 4;
        const CHUNK_DELAY_MS = isServerless ? 0 : 250;
        let sentCount = 0;
        let partialCount = 0;
        let failedCount = 0;
        let smsSent = 0;
        let smsFailed = 0;
        let waSent = 0;
        let waFailed = 0;
        for (let i = 0; i < runners.length; i += CHUNK_SIZE) {
          if (i > 0 && CHUNK_DELAY_MS > 0) {
            await new Promise((r) => setTimeout(r, CHUNK_DELAY_MS));
          }
          const chunk = runners.slice(i, i + CHUNK_SIZE);
          const outcomes = await Promise.allSettled(
            chunk.map(async (r) => {
              const personalMsg = resolveMessagePlaceholders(message, r);
              let waOk = null;
              let smsOk = null;
              if (targetChannel === "WHATSAPP" || targetChannel === "BOTH") {
                const waRes = await dispatchGatewayWhatsApp({ mobile: r.mobile, message: personalMsg });
                waOk = Boolean(waRes && waRes.success !== false);
              }
              if (targetChannel === "SMS" || targetChannel === "BOTH") {
                let smsPayloadMsg = personalMsg;
                if (broadcastDltId) {
                  smsPayloadMsg = buildDltBroadcastSms(r.full_name || r.fullName, personalMsg);
                }
                const smsRes = await dispatchGatewaySms({ mobile: r.mobile, message: smsPayloadMsg, templateId: broadcastDltId, kind: "broadcast" });
                smsOk = Boolean(smsRes && smsRes.success !== false);
              }
              return { waOk, smsOk };
            })
          );
          for (const outcome of outcomes) {
            if (outcome.status === "fulfilled" && outcome.value) {
              const { waOk, smsOk } = outcome.value;
              if (waOk === true) waSent += 1;
              else if (waOk === false) waFailed += 1;
              if (smsOk === true) smsSent += 1;
              else if (smsOk === false) smsFailed += 1;

              const anyOk = waOk === true || smsOk === true;
              const anyFailed = waOk === false || smsOk === false;
              if (anyOk) {
                sentCount += 1;
                if (anyFailed) partialCount += 1;
              } else {
                failedCount += 1;
              }
            } else {
              if (targetChannel === "WHATSAPP" || targetChannel === "BOTH") waFailed += 1;
              if (targetChannel === "SMS" || targetChannel === "BOTH") smsFailed += 1;
              failedCount += 1;
            }
          }
        }
        console.log(`[Mass Broadcast Complete]: total=${runners.length}, sent=${sentCount}, partial=${partialCount}, failed=${failedCount}, smsSent=${smsSent}, smsFailed=${smsFailed}`);
        return { sentCount, partialCount, failedCount, smsSent, smsFailed, waSent, waFailed };
      };

      if (isServerless || runners.length <= 250) {
        const { sentCount, partialCount, failedCount, smsSent, smsFailed, waSent, waFailed } = await dispatchAllRunners();
        const allFailed = recipientsCount > 0 && sentCount === 0 && smsSent === 0 && waSent === 0;
        return json({
          success: !allFailed,
          partialDelivery: partialCount > 0 || (sentCount > 0 && failedCount > 0),
          message: allFailed
            ? "संदेश प्रेषण विफल रहा। कृपया SMS/WhatsApp गेटवे सेटिंग्स जांचें।"
            : (failedCount > 0 || partialCount > 0)
              ? `संदेश ${sentCount}/${recipientsCount} धावकों को प्रेषित हुआ (${partialCount} आंशिक, ${failedCount} विफल)।`
              : `संदेश सफलतापूर्वक ${sentCount} पंजीकृत धावकों को प्रेषित किया गया।`,
          recipientsCount,
          sentCount,
          partialCount,
          failedCount,
          channelBreakdown: {
            sms: { sent: smsSent, failed: smsFailed },
            whatsapp: { sent: waSent, failed: waFailed }
          },
          channel: rawChannel,
          templateType,
          samplePreview,
          dispatchedAt: now
        }, allFailed ? 502 : 200);
      }

      dispatchAllRunners().catch((err) => {
        console.error("[Mass Broadcast Dispatch Error]:", err?.message || err);
      });

      return json({
        success: true,
        message: `संदेश ${recipientsCount} पंजीकृत धावकों के लिए कतारबद्ध कर दिया गया है।`,
        recipientsCount,
        queuedInBackground: true,
        channel: rawChannel,
        templateType,
        samplePreview,
        dispatchedAt: now
      });
    }

    // 16b. Admin Broadcast History Logs
    if (pathname === "/admin/broadcast-history" && method === "GET") {
      const adminUser = extractAdminUser(req, parsedUrl);
      if (!adminUser) {
        return error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      }
      const logsRes = await db.execute({
        sql: `SELECT id, actor, action, details, ip, created_at FROM audit_logs WHERE action = 'MASS_BROADCAST_SENT' ORDER BY id DESC LIMIT 50;`
      });

      return json({
        success: true,
        logs: logsRes.rows || []
      });
    }

    // Fallback 404
    return error(`Endpoint not found: ${pathname}`, 404);
  } catch (err) {
    console.error("[API Router Error]:", err);
    return error("आंतरिक सर्वर त्रुटि (Internal Server Error)। कृपया कुछ समय बाद पुनः प्रयास करें।", 500);
  }
}

/**
 * Helper to parse JSON body from incoming request stream
 */
function parseJsonBody(req) {
  // If request body was already parsed by Vercel serverless function
  if (req.body) {
    if (typeof req.body === 'object') return Promise.resolve(req.body);
    if (typeof req.body === 'string') {
      try { return Promise.resolve(JSON.parse(req.body)); }
      catch (e) { return Promise.reject(new Error('Invalid JSON body')); }
    }
  }
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      // Protect from body overflow attacks (Max 5MB)
      if (body.length > 5 * 1024 * 1024) {
        req.destroy();
        reject(new Error("Request body too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}
