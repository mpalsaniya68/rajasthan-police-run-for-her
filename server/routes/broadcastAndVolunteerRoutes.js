import crypto from "crypto";
import { db, getIstMysqlDatetime } from "../db.js";
import {
  getDistrictCode,
  hashPassword,
  isValidUsername,
  isValidStrongPassword,
  adminApiLimiter
} from "../security.js";
import {
  dispatchGatewaySms,
  dispatchGatewayWhatsApp,
  BROADCAST_TEMPLATES,
  resolveMessagePlaceholders
} from "../notifications.js";
import { buildDltBroadcastSms } from "../lib/dltBroadcast.js";
import { enqueueFailedSms, enqueueFailedSmsBatch } from "../smsOutbox.js";
import { resolveDistrictDisplayName, sanitizeDistrictParam, isJaipurDistrictId } from "../lib/participantFilters.js";

const activeBroadcastCampaigns = new Set();
let isBroadcastShuttingDown = false;

export function signalBroadcastShutdown() {
  isBroadcastShuttingDown = true;
}

export async function drainActiveBroadcasts() {
  if (activeBroadcastCampaigns.size === 0) return;
  await Promise.allSettled(Array.from(activeBroadcastCampaigns));
}

/**
 * Handles PHQ Volunteer Roster CRUD and Mass Broadcast Command Center routes:
 * - GET /admin/volunteers
 * - POST /admin/volunteers
 * - PUT /admin/volunteers, POST /admin/volunteers/update
 * - DELETE /admin/volunteers, POST /admin/volunteers/delete
 * - POST /admin/broadcast
 * - GET /admin/broadcast-history
 */
export async function handleBroadcastAndVolunteerRoutes(ctx) {
  const {
    req,
    pathname,
    method,
    parsedUrl,
    clientIp,
    json,
    error,
    parseJsonBody,
    extractAdminUser
  } = ctx;

  // 7x. Admin: Volunteer Roster & Management (PHQ Admin Exclusive)
  if (pathname === "/admin/volunteers" && method === "GET") {
    if (adminApiLimiter.isRateLimited(clientIp)) {
      await error("अत्यधिक अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      return true;
    }
    const adminUser = extractAdminUser(req, parsedUrl);
    if (!adminUser) {
      await error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      return true;
    }
    if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
      await error("अनधिकृत पहुंच (403 Forbidden)। वॉलंटियर प्रबंधन केवल राज्य पुलिस मुख्यालय (PHQ) के पास उपलब्ध है।", 403);
      return true;
    }

    const resVols = await db.execute(`
      SELECT id, username, role, full_name, designation, mobile, counter_id, counter_name, plain_passcode, status, district_id, district_name, created_at
      FROM admin_users
      WHERE role IN ('EXPO_VOLUNTEER', 'GATE_MARSHAL', 'DISTRICT')
      ORDER BY created_at DESC;
    `);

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

    const totalKitsDistributed = Object.values(kitMap).reduce((sum, cnt) => sum + (Number(cnt) || 0), 0);
    const enriched = resVols.rows.map(v => {
      const vCounterName = String(v.counter_name || "").trim().toLowerCase();
      const vCounterId = String(v.counter_id || "").trim().toLowerCase();
      const vFullName = String(v.full_name || "").trim().toLowerCase();
      const vUsername = String(v.username || "").trim().toLowerCase();
      let kitCount = 0;
      for (const [colKey, cnt] of Object.entries(kitMap)) {
        const rawKey = String(colKey || "").trim();
        const bracketMatch = rawKey.match(/^(.+?)\s*\[([^\]]+)\]$/);
        const colCounter = (bracketMatch ? bracketMatch[1] : rawKey).trim().toLowerCase();
        const colOperator = (bracketMatch ? bracketMatch[2] : "").trim().toLowerCase();
        if (
          (vCounterName && colCounter === vCounterName) ||
          (vCounterId && colCounter === vCounterId) ||
          (vFullName && (colOperator === vFullName || colCounter === vFullName)) ||
          (vUsername && (colOperator === vUsername || colCounter === vUsername))
        ) {
          kitCount += cnt;
        }
      }
      return {
        id: v.id,
        username: v.username,
        role: v.role,
        fullName: v.full_name,
        designation: v.designation || "वॉलंटियर",
        mobile: v.mobile || "",
        counterId: v.counter_id || "",
        counterName: v.counter_name || "",
        status: v.status || "ACTIVE",
        districtId: v.district_id || "jaipur_comm",
        districtName: v.district_name || "जयपुर पुलिस आयुक्तालय",
        createdAt: v.created_at,
        kitsDistributed: kitCount
      };
    });

    await json({
      success: true,
      volunteers: enriched,
      total: enriched.length,
      totalKitsDistributed
    });
    return true;
  }

  // Register / Create New Volunteer & Assign Duty Station
  if (pathname === "/admin/volunteers" && method === "POST") {
    const adminUser = extractAdminUser(req, parsedUrl);
    if (!adminUser) {
      await error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      return true;
    }
    if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
      await error("अनधिकृत पहुंच (403 Forbidden)। केवल PHQ एडमिन नया वॉलंटियर बना सकते हैं।", 403);
      return true;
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
    const rawSuppliedDistrictId = body.districtId !== undefined ? String(body.districtId).trim() : "";
    const cleanSuppliedDistrictId = sanitizeDistrictParam(rawSuppliedDistrictId);
    const hasSuppliedDistrictId = Boolean(rawSuppliedDistrictId);
    if (role === "DISTRICT" && !cleanSuppliedDistrictId) {
      await error("जिला एडमिन खाते के लिए वैध districtId आवश्यक है ('all' अनुमत नहीं है)।", 400);
      return true;
    }
    const districtId = hasSuppliedDistrictId ? rawSuppliedDistrictId : "jaipur_comm";
    const districtName = (body.districtName && String(body.districtName).trim())
      ? String(body.districtName).trim()
      : (hasSuppliedDistrictId ? resolveDistrictDisplayName(districtId) : "जयपुर पुलिस आयुक्तालय");
    const counterId = isDistrict ? "" : (body.counterId || (role === "GATE_MARSHAL" ? "gate_01" : "counter_01")).trim();
    const counterName = isDistrict ? "जिला कमान डेस्क" : (body.counterName || counterId).trim();

    if (!fullName) {
      await error("वॉलंटियर / अधिकारी का पूरा नाम आवश्यक है।", 400);
      return true;
    }
    if (mobile && !/^[6-9]\d{9}$/.test(mobile)) {
      await error("कृपया वैध 10-अंकीय भारतीय मोबाइल नंबर दर्ज करें (6-9 से शुरू)।", 400);
      return true;
    }
    if (!isValidStrongPassword(password)) {
      await error("पासवर्ड मानक के अनुसार 8–64 अक्षरों का होना चाहिए जिसमें कम से कम 1 बड़ा अक्षर (A-Z), 1 छोटा अक्षर (a-z), 1 अंक (0-9) और 1 विशेष चिह्न (@#$% आदि) हो तथा कोई स्पेस न हो।", 400);
      return true;
    }

    if (!username) {
      const cleanName = fullName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
      const rand = crypto.randomInt(100, 1000);
      const prefix = isDistrict ? `sp_${districtId.slice(0, 4)}` : "vol";
      username = `${prefix}_${cleanName || "staff"}_${rand}`;
    }

    if (!isValidUsername(username)) {
      await error("अमान्य यूजरनेम! यूजरनेम 3–32 अक्षरों का होना चाहिए (केवल छोटे अंग्रेज़ी अक्षर a-z, अंक 0-9, '_', '-', '.' अनुमत हैं और शुरुआत/अंत अक्षर या अंक से होना चाहिए)।", 400);
      return true;
    }

    const checkRes = await db.execute({
      sql: "SELECT id FROM admin_users WHERE lower(username) = ? LIMIT 1",
      args: [username]
    });
    if (checkRes.rows.length > 0) {
      await error(`यूजरनेम '${username}' पहले से उपयोग में है। कृपया दूसरा यूजरनेम चुनें।`, 409);
      return true;
    }

    const newId = `${isDistrict ? "dist" : "vol"}-${Date.now().toString(36)}-${crypto.randomInt(1000, 10000)}`;
    const now = getIstMysqlDatetime();
    const hashed = hashPassword(password);

    await db.execute({
      sql: `INSERT INTO admin_users (
        id, username, password_hash, plain_passcode, role, full_name, designation, mobile, counter_id, counter_name, status, district_id, district_name, created_at
      ) VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
      args: [
        newId, username, hashed, role, fullName, designation, mobile, counterId, counterName, districtId, districtName, now
      ]
    });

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

    await json({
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
        status: "ACTIVE",
        createdAt: now
      }
    });
    return true;
  }

  // Toggle Volunteer Status or Update Assignment / Password
  if ((pathname === "/admin/volunteers/update" && method === "POST") || (pathname === "/admin/volunteers" && method === "PUT")) {
    const adminUser = extractAdminUser(req, parsedUrl);
    if (!adminUser) {
      await error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      return true;
    }
    if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
      await error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      return true;
    }

    const body = await parseJsonBody(req);
    const id = (body.id || "").trim();
    if (!id) {
      await error("वॉलंटियर आईडी आवश्यक है।", 400);
      return true;
    }

    const existRes = await db.execute({
      sql: "SELECT * FROM admin_users WHERE id = ? AND role IN ('EXPO_VOLUNTEER', 'GATE_MARSHAL', 'DISTRICT') LIMIT 1",
      args: [id]
    });
    if (existRes.rows.length === 0) {
      await error("वॉलंटियर रिकॉर्ड नहीं मिला।", 404);
      return true;
    }

    const curr = existRes.rows[0];
    const ALLOWED_ROSTER_ROLES = new Set(["EXPO_VOLUNTEER", "GATE_MARSHAL", "DISTRICT"]);
    const setClauses = [];
    const updateArgs = [];

    if (body.status !== undefined) {
      setClauses.push("status = ?");
      updateArgs.push(body.status);
    }
    if (body.designation !== undefined) {
      setClauses.push("designation = ?");
      updateArgs.push(body.designation);
    }
    if (body.mobile !== undefined) {
      const newMobile = String(body.mobile || "").trim();
      if (newMobile && !/^[6-9]\d{9}$/.test(newMobile)) {
        await error("कृपया वैध 10-अंकीय भारतीय मोबाइल नंबर दर्ज करें (6-9 से शुरू)।", 400);
        return true;
      }
      setClauses.push("mobile = ?");
      updateArgs.push(newMobile);
    }

    const effectiveCounterId = body.counterId !== undefined ? body.counterId : curr.counter_id;
    const derivedRole = body.role !== undefined
      ? String(body.role).trim().toUpperCase()
      : (body.counterId !== undefined
        ? (effectiveCounterId?.startsWith("gate_")
          ? "GATE_MARSHAL"
          : (effectiveCounterId?.startsWith("counter_") ? "EXPO_VOLUNTEER" : curr.role))
        : curr.role);

    if (!ALLOWED_ROSTER_ROLES.has(derivedRole)) {
      await error("अमान्य रोल! केवल EXPO_VOLUNTEER, GATE_MARSHAL या DISTRICT अनुमत हैं।", 400);
      return true;
    }
    if (body.role !== undefined || body.counterId !== undefined) {
      setClauses.push("role = ?");
      updateArgs.push(derivedRole);
    }

    if (derivedRole === "DISTRICT") {
      setClauses.push("counter_id = ''");
      setClauses.push("counter_name = 'जिला कमान डेस्क'");
    } else {
      if (body.counterId !== undefined) {
        setClauses.push("counter_id = ?");
        updateArgs.push(body.counterId);
      }
      if (body.counterName !== undefined) {
        setClauses.push("counter_name = ?");
        updateArgs.push(body.counterName);
      }
    }

    const suppliedDistrictId = body.districtId !== undefined ? String(body.districtId || "").trim() : undefined;
    const suppliedDistrictName = body.districtName !== undefined ? String(body.districtName || "").trim() : undefined;
    const effectiveDistrictId = suppliedDistrictId !== undefined ? suppliedDistrictId : String(curr.district_id || "").trim();
    if (derivedRole === "DISTRICT" && !sanitizeDistrictParam(effectiveDistrictId)) {
      await error("जिला एडमिन खाते के लिए वैध districtId आवश्यक है ('all' अनुमत नहीं है)।", 400);
      return true;
    }
    if (suppliedDistrictId !== undefined) {
      setClauses.push("district_id = ?");
      updateArgs.push(suppliedDistrictId);
      if (suppliedDistrictName === undefined && suppliedDistrictId) {
        setClauses.push("district_name = ?");
        updateArgs.push(resolveDistrictDisplayName(suppliedDistrictId));
      }
    }
    if (suppliedDistrictName !== undefined) {
      setClauses.push("district_name = ?");
      updateArgs.push(suppliedDistrictName);
    }

    if (body.password && body.password.trim()) {
      const password = body.password.trim();
      if (!isValidStrongPassword(password)) {
        await error("पासवर्ड मानक के अनुसार 8–64 अक्षरों का होना चाहिए जिसमें कम से कम 1 बड़ा अक्षर (A-Z), 1 छोटा अक्षर (a-z), 1 अंक (0-9) और 1 विशेष चिह्न (@#$% आदि) हो तथा कोई स्पेस न हो।", 400);
        return true;
      }
      setClauses.push("password_hash = ?");
      updateArgs.push(hashPassword(password));
      setClauses.push("plain_passcode = ''");
    }

    if (setClauses.length === 0) {
      await error("अपडेट करने के लिए कम से कम एक फ़ील्ड प्रदान करें।", 400);
      return true;
    }

    updateArgs.push(id);
    await db.execute({
      sql: `UPDATE admin_users SET ${setClauses.join(", ")} WHERE id = ?`,
      args: updateArgs
    });

    await json({
      success: true,
      message: "वॉलंटियर विवरण सफलतापूर्वक अपडेट किया गया।"
    });
    return true;
  }

  // Delete Volunteer
  if ((pathname === "/admin/volunteers/delete" && method === "POST") || (pathname === "/admin/volunteers" && method === "DELETE")) {
    const adminUser = extractAdminUser(req, parsedUrl);
    if (!adminUser) {
      await error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      return true;
    }
    if (adminUser.role !== "PHQ" && adminUser.role !== "SUPER_ADMIN") {
      await error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      return true;
    }

    const body = method === "POST" ? await parseJsonBody(req) : {};
    const id = (body.id || parsedUrl.searchParams.get("id") || "").trim();

    if (!id) {
      await error("हटाने हेतु वॉलंटियर आईडी आवश्यक है।", 400);
      return true;
    }

    await db.execute({
      sql: "DELETE FROM admin_users WHERE id = ? AND role IN ('EXPO_VOLUNTEER', 'GATE_MARSHAL', 'DISTRICT')",
      args: [id]
    });

    await json({
      success: true,
      message: "वॉलंटियर को ड्यूटी रोस्टर से सफलतापूर्वक हटा दिया गया।"
    });
    return true;
  }

  // 16. Admin Mass Communication / WhatsApp & SMS Broadcast Command Center
  if (pathname === "/admin/broadcast" && method === "POST") {
    const adminUser = extractAdminUser(req, parsedUrl);
    if (!adminUser) {
      await error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      return true;
    }
    const isCommandUser = adminUser.role === "PHQ" || adminUser.role === "SUPER_ADMIN" || adminUser.role === "DISTRICT";
    if (!isCommandUser) {
      await error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      return true;
    }
    const body = await parseJsonBody(req);
    const templateType = (body.templateType || body.campaignType || "CUSTOM").toUpperCase();
    const rawChannel = (body.channel || "SMS").trim();
    const targetChannel = rawChannel.toUpperCase();
    if (!["SMS", "WHATSAPP", "BOTH"].includes(targetChannel)) {
      await error("अमान्य प्रसारण माध्यम! केवल SMS, WHATSAPP या BOTH अनुमत हैं।", 400);
      return true;
    }
    const rawAudience = body.targetAudience !== undefined ? body.targetAudience : body.audience;
    const targetAudience = (rawAudience === undefined || rawAudience === null || String(rawAudience).trim() === "")
      ? "all"
      : String(rawAudience).trim().toLowerCase();
    if (!["all", "kit_pending", "kit_collected", "single"].includes(targetAudience)) {
      await error("अमान्य लक्ष्य दर्शक (targetAudience)! केवल all, kit_pending, kit_collected या single अनुमत हैं।", 400);
      return true;
    }
    const targetCategory = (body.targetCategory || body.category || "all").toLowerCase();
    const searchQuery = (body.searchQuery || body.q || "").trim();

    const baseTemplate = BROADCAST_TEMPLATES[templateType] || BROADCAST_TEMPLATES.CUSTOM;
    const title = (body.title || baseTemplate.title || "प्रसारण संदेश").trim();
    const message = (body.message || baseTemplate.text || "").trim();

    if (!title || !message) {
      await error("शीर्षक एवं संदेश दोनों दर्ज करना आवश्यक है।", 400);
      return true;
    }

    let whereClause = "WHERE 1=1";
    const args = [];

    if (adminUser.role === "DISTRICT") {
      const scopedDist = sanitizeDistrictParam(adminUser.districtId);
      if (!scopedDist) {
        await error("अमान्य जिला सत्र: कोई जिला निर्धारित नहीं है।", 403);
        return true;
      }
      if (isJaipurDistrictId(scopedDist)) {
        whereClause += " AND (LOWER(TRIM(COALESCE(district_id, ''))) IN ('jaipur_comm', 'jpr-comm', 'jpr_comm', 'jaipur', 'jpr', 'jp') OR LOWER(TRIM(COALESCE(district_name, ''))) IN ('jaipur', 'जयपुर (jaipur)', 'जयपुर पुलिस आयुक्तालय'))";
      } else {
        const canonical = resolveDistrictDisplayName(scopedDist).toLowerCase();
        whereClause += " AND (LOWER(TRIM(COALESCE(district_id, ''))) = LOWER(?) OR LOWER(TRIM(COALESCE(district_name, ''))) = LOWER(?))";
        args.push(canonical, canonical);
      }
    } else {
      const targetDistrict = sanitizeDistrictParam(body.targetDistrict || body.district || "all");
      if (targetDistrict) {
        if (isJaipurDistrictId(targetDistrict)) {
          whereClause += " AND (LOWER(TRIM(COALESCE(district_id, ''))) IN ('jaipur_comm', 'jpr-comm', 'jpr_comm', 'jaipur', 'jpr', 'jp') OR LOWER(TRIM(COALESCE(district_name, ''))) IN ('jaipur', 'जयपुर (jaipur)', 'जयपुर पुलिस आयुक्तालय'))";
        } else {
          const canonical = resolveDistrictDisplayName(targetDistrict).toLowerCase();
          whereClause += " AND (LOWER(TRIM(COALESCE(district_id, ''))) = LOWER(?) OR LOWER(TRIM(COALESCE(district_name, ''))) = LOWER(?))";
          args.push(canonical, canonical);
        }
      }
    }

    if (targetCategory && targetCategory !== "all") {
      whereClause += " AND category_id = ?";
      args.push(targetCategory);
    }

    if (targetAudience === "kit_pending") {
      whereClause += " AND (kit_collected = 0 OR kit_collected IS NULL)";
    } else if (targetAudience === "kit_collected") {
      whereClause += " AND kit_collected = 1";
    } else if (targetAudience === "single") {
      if (!searchQuery) {
        await error("सिंगल रनर प्रसारण के लिए बिब संख्या या मोबाइल नंबर दर्ज करना आवश्यक है।", 400);
        return true;
      }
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
      bibNumber: `RJ-${getDistrictCode(adminUser.districtId || adminUser.districtName || "alwar")}-05K-3042`,
      categoryName: "5 KM Community Run",
      districtName: adminUser.districtName || "Alwar",
      tshirtSize: "N/A",
      certificateId: `RJ-POL-2027-${adminUser.districtId || "3042"}`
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
    const SERVERLESS_BUDGET_MS = 20000;
    const dispatchAllRunners = async () => {
      const dispatchStartMs = Date.now();
      const CHUNK_SIZE = isServerless ? 10 : 4;
      const CHUNK_DELAY_MS = isServerless ? 0 : 250;
      let sentCount = 0;
      let simulatedCount = 0;
      let partialCount = 0;
      let failedCount = 0;
      let deferredCount = 0;
      let smsSent = 0;
      let smsSimulated = 0;
      let smsFailed = 0;
      let waSent = 0;
      let waSimulated = 0;
      let waFailed = 0;
      for (let i = 0; i < runners.length; i += CHUNK_SIZE) {
        if (isBroadcastShuttingDown || (isServerless && i > 0 && (Date.now() - dispatchStartMs >= SERVERLESS_BUDGET_MS))) {
          const deferReason = isBroadcastShuttingDown ? "Deferred due to graceful shutdown" : "Deferred from serverless request budget";
          const remSlice = runners.slice(i);
          const smsItems = (targetChannel === "SMS" || targetChannel === "BOTH")
            ? remSlice.map((rem) => {
              const personalMsg = resolveMessagePlaceholders(message, rem);
              const smsPayloadMsg = broadcastDltId
                ? buildDltBroadcastSms(rem.full_name || rem.fullName, personalMsg)
                : personalMsg;
              return { mobile: rem.mobile, message: smsPayloadMsg, templateId: broadcastDltId, kind: "broadcast", error: deferReason };
            })
            : [];
          const waItems = (targetChannel === "WHATSAPP" || targetChannel === "BOTH")
            ? remSlice.map((rem) => ({
              mobile: rem.mobile,
              message: resolveMessagePlaceholders(message, rem),
              templateId: "",
              kind: "whatsapp_broadcast",
              error: deferReason
            }))
            : [];

          const smsQueuedFlags = smsItems.length > 0 ? await enqueueFailedSmsBatch(smsItems).catch(() => smsItems.map(() => false)) : [];
          const waQueuedFlags = waItems.length > 0 ? await enqueueFailedSmsBatch(waItems).catch(() => waItems.map(() => false)) : [];

          for (let j = 0; j < remSlice.length; j += 1) {
            const smsDeferred = Boolean(smsQueuedFlags[j]);
            const waDeferred = Boolean(waQueuedFlags[j]);
            const smsErr = (targetChannel === "SMS" || targetChannel === "BOTH") && !smsDeferred;
            const waErr = (targetChannel === "WHATSAPP" || targetChannel === "BOTH") && !waDeferred;
            if (smsErr) smsFailed += 1;
            if (waErr) waFailed += 1;
            if (smsDeferred || waDeferred) {
              deferredCount += 1;
            }
            if (smsErr || waErr) {
              if (!smsDeferred && !waDeferred) failedCount += 1;
              else partialCount += 1;
            }
          }
          break;
        }
        if (i > 0 && CHUNK_DELAY_MS > 0) {
          await new Promise((r) => setTimeout(r, CHUNK_DELAY_MS));
        }
        const chunk = runners.slice(i, i + CHUNK_SIZE);
        const outcomes = await Promise.allSettled(
          chunk.map(async (r) => {
            const personalMsg = resolveMessagePlaceholders(message, r);
            let waOk = null;
            let waSim = false;
            let smsOk = null;
            let smsSim = false;
            let smsQueued = false;
            if (targetChannel === "WHATSAPP" || targetChannel === "BOTH") {
              const waRes = await dispatchGatewayWhatsApp({ mobile: r.mobile, message: personalMsg });
              waSim = waRes?.simulated === true;
              waOk = Boolean(waRes && waRes.success !== false && !waSim);
            }
            if (targetChannel === "SMS" || targetChannel === "BOTH") {
              let smsPayloadMsg = personalMsg;
              if (broadcastDltId) {
                smsPayloadMsg = buildDltBroadcastSms(r.full_name || r.fullName, personalMsg);
              }
              const smsRes = await dispatchGatewaySms({ mobile: r.mobile, message: smsPayloadMsg, templateId: broadcastDltId, kind: "broadcast" });
              smsSim = smsRes?.simulated === true;
              smsQueued = smsRes?.outboxQueued === true;
              smsOk = Boolean(smsRes && smsRes.success !== false && !smsSim);
            }
            return { waOk, waSim, smsOk, smsSim, smsQueued };
          })
        );
        for (const outcome of outcomes) {
          if (outcome.status === "fulfilled" && outcome.value) {
            const { waOk, waSim, smsOk, smsSim, smsQueued } = outcome.value;
            if (waSim) waSimulated += 1;
            else if (waOk === true) waSent += 1;
            else if (waOk === false) waFailed += 1;

            if (smsSim) smsSimulated += 1;
            else if (smsQueued) deferredCount += 1;
            else if (smsOk === true) smsSent += 1;
            else if (smsOk === false) smsFailed += 1;

            const anyOk = waOk === true || smsOk === true;
            const anySim = waSim || smsSim;
            const anyFailed = (waOk === false && !waSim) || (smsOk === false && !smsSim && !smsQueued);
            if (anyOk) {
              sentCount += 1;
              if (anyFailed || smsQueued) partialCount += 1;
            } else if (smsQueued && !anyFailed) {
              if (targetChannel === "SMS") {
                // Fully accepted into outbox for retry
              } else {
                partialCount += 1;
              }
            } else if (anySim && !anyFailed) {
              simulatedCount += 1;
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
      console.log(`[Mass Broadcast Complete]: total=${runners.length}, sent=${sentCount}, simulated=${simulatedCount}, partial=${partialCount}, failed=${failedCount}, deferred=${deferredCount}, smsSent=${smsSent}, smsFailed=${smsFailed}`);
      return { sentCount, simulatedCount, partialCount, failedCount, deferredCount, smsSent, smsSimulated, smsFailed, waSent, waSimulated, waFailed };
    };

    if (isServerless || runners.length <= 250) {
      const { sentCount, simulatedCount, partialCount, failedCount, deferredCount, smsSent, smsSimulated, smsFailed, waSent, waSimulated, waFailed } = await dispatchAllRunners();
      const allFailed = recipientsCount > 0 && sentCount === 0 && simulatedCount === 0 && deferredCount === 0 && smsSent === 0 && waSent === 0;
      await json({
        success: !allFailed,
        partialDelivery: partialCount > 0 || (failedCount > 0 && (sentCount > 0 || simulatedCount > 0 || deferredCount > 0)),
        queuedInOutbox: deferredCount > 0,
        message: allFailed
          ? "संदेश प्रेषण विफल रहा। कृपया SMS/WhatsApp गेटवे सेटिंग्स जांचें।"
          : (sentCount === 0 && deferredCount > 0)
            ? `${deferredCount} धावकों के संदेश पुनः प्रयास (Outbox) कतार में सुरक्षित किए गए हैं।`
            : (failedCount > 0 || partialCount > 0)
              ? `संदेश ${sentCount}/${recipientsCount} धावकों को प्रेषित हुआ (${partialCount} आंशिक, ${failedCount} विफल)।`
              : simulatedCount > 0 && sentCount === 0
                ? `संदेश ${simulatedCount} धावकों के लिए सिमुलेशन मोड में प्रीव्यू किया गया (लाइव गेटवे अक्षम)।`
                : `संदेश सफलतापूर्वक ${sentCount} पंजीकृत धावकों को प्रेषित किया गया।`,
        recipientsCount,
        sentCount,
        simulatedCount,
        partialCount,
        failedCount,
        deferredCount,
        channelBreakdown: {
          sms: { sent: smsSent, simulated: smsSimulated, failed: smsFailed },
          whatsapp: { sent: waSent, simulated: waSimulated, failed: waFailed }
        },
        channel: rawChannel,
        templateType,
        samplePreview,
        dispatchedAt: now
      }, allFailed ? 502 : 200);
      return true;
    }

    const bgCampaignPromise = dispatchAllRunners()
      .catch((err) => {
        console.error("[Mass Broadcast Dispatch Error]:", err?.message || err);
      })
      .finally(() => {
        activeBroadcastCampaigns.delete(bgCampaignPromise);
      });
    activeBroadcastCampaigns.add(bgCampaignPromise);

    await json({
      success: true,
      message: `संदेश ${recipientsCount} पंजीकृत धावकों के लिए कतारबद्ध कर दिया गया है।`,
      recipientsCount,
      queuedInBackground: true,
      channel: rawChannel,
      templateType,
      samplePreview,
      dispatchedAt: now
    });
    return true;
  }

  // 16b. Admin Broadcast History Logs
  if (pathname === "/admin/broadcast-history" && method === "GET") {
    const adminUser = extractAdminUser(req, parsedUrl);
    if (!adminUser) {
      await error("अनधिकृत पहुंच (401 Unauthorized)।", 401);
      return true;
    }
    const isCommandUser = adminUser.role === "PHQ" || adminUser.role === "SUPER_ADMIN" || adminUser.role === "DISTRICT";
    if (!isCommandUser) {
      await error("अनधिकृत पहुंच (403 Forbidden)।", 403);
      return true;
    }
    const logsRes = adminUser.role === "DISTRICT"
      ? await db.execute({
        sql: "SELECT id, actor, action, details, ip, created_at FROM audit_logs WHERE action = 'MASS_BROADCAST_SENT' AND actor = ? ORDER BY id DESC LIMIT 50;",
        args: [adminUser.username || ""]
      })
      : await db.execute({
        sql: "SELECT id, actor, action, details, ip, created_at FROM audit_logs WHERE action = 'MASS_BROADCAST_SENT' ORDER BY id DESC LIMIT 50;"
      });

    await json({
      success: true,
      logs: logsRes.rows || []
    });
    return true;
  }

  return false;
}
