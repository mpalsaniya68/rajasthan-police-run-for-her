import { db, getIstMysqlDatetime } from "../db.js";
import { verifyOtpWithDbFallback } from "../lib/otpVerification.js";
import {
  maskMobile,
  maskName,
  hashOtpCode,
  otpManager,
  otpRequestLimiter,
  passSearchLimiter,
  verifySvgCaptcha
} from "../security.js";
import {
  sendRegistrationOtpNotification,
  sendPassOtpNotification
} from "../notifications.js";

const inFlightOtpDispatches = new Map();

async function dispatchAndConfirmOtp({ mobile, genId, dispatchFn }) {
  const key = `${mobile}:${genId}`;
  const existingFlight = inFlightOtpDispatches.get(key);
  if (existingFlight) {
    return existingFlight;
  }

  const flightPromise = (async () => {
    const localRec = otpManager.store.get(mobile);
    if (localRec && String(localRec.generationId) === String(genId)) {
      localRec.delivered = false;
    }
    const dispatchRes = await dispatchFn();
    if (!dispatchRes?.success || dispatchRes?.simulated) {
      if (otpManager.store.get(mobile)?.generationId === genId) {
        otpManager.store.delete(mobile);
      }
      await db.execute({
        sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND record_status = 'P'",
        args: [mobile, genId]
      }).catch(() => {});
      return { ok: false };
    }
    try {
      const confirmRes = await db.execute({
        sql: "UPDATE otp_codes SET record_status = 'C' WHERE mobile = ? AND sent_at = ?",
        args: [mobile, genId]
      });
      if ((confirmRes.affectedRows ?? 0) === 0) {
        if (otpManager.store.get(mobile)?.generationId === genId) {
          otpManager.store.delete(mobile);
        }
        await db.execute({
          sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND record_status = 'P'",
          args: [mobile, genId]
        }).catch(() => {});
        return { ok: false };
      }
    } catch {
      if (otpManager.store.get(mobile)?.generationId === genId) {
        otpManager.store.delete(mobile);
      }
      await db.execute({
        sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND record_status = 'P'",
        args: [mobile, genId]
      }).catch(() => {});
      return { ok: false };
    }
    const afterRec = otpManager.store.get(mobile);
    if (afterRec && String(afterRec.generationId) === String(genId)) {
      afterRec.delivered = true;
    }
    return { ok: true };
  })().finally(() => {
    if (inFlightOtpDispatches.get(key) === flightPromise) {
      inFlightOtpDispatches.delete(key);
    }
  });

  inFlightOtpDispatches.set(key, flightPromise);
  return flightPromise;
}

const PENDING_CLAIM_LEASE_MS = 30000;
const CONFIRMED_COOLDOWN_MS = 45000;

async function claimPendingOtpRow({ mobile, hashedOtp, expiresOtpMs, dbGenId, nowMs }) {
  const minActivePendingStart = nowMs - PENDING_CLAIM_LEASE_MS;
  const minConfirmedCooldownStart = nowMs - CONFIRMED_COOLDOWN_MS;
  await db.execute({
    sql: `INSERT INTO otp_codes (mobile, code, expires_at, attempts, sent_at, record_status)
          VALUES (?, ?, ?, 0, ?, 'P')
          ON DUPLICATE KEY UPDATE
            attempts = IF(@keep_existing := (CAST(expires_at AS UNSIGNED) > ? AND ((record_status = 'P' AND CAST(LEFT(sent_at, 13) AS UNSIGNED) > ?) OR (record_status = 'C' AND CAST(LEFT(sent_at, 13) AS UNSIGNED) > ?))), attempts, IF(sent_at = VALUES(sent_at), attempts, 0)),
            code = IF(@keep_existing, code, VALUES(code)),
            expires_at = IF(@keep_existing, expires_at, VALUES(expires_at)),
            record_status = IF(@keep_existing, record_status, IF(sent_at = VALUES(sent_at), record_status, 'P')),
            sent_at = IF(@keep_existing, sent_at, VALUES(sent_at));`,
    args: [
      mobile, hashedOtp, expiresOtpMs, dbGenId,
      nowMs, minActivePendingStart, minConfirmedCooldownStart
    ]
  });
  const checkRes = await db.execute({
    sql: "SELECT sent_at, record_status, expires_at FROM otp_codes WHERE mobile = ? LIMIT 1",
    args: [mobile]
  });
  const row = checkRes.rows?.[0];
  if (!row || String(row.sent_at) !== String(dbGenId)) {
    const isConfirmed = row && String(row.record_status || "C").toUpperCase() === "C";
    return {
      claimed: false,
      alreadyActive: Boolean(isConfirmed),
      expiresAt: Number(row?.expires_at || 0)
    };
  }
  return { claimed: true };
}

/**
 * Handles citizen OTP issuance/verification and E-Pass search/unlock routes:
 * - POST /otp/send
 * - POST /otp/verify
 * - GET|POST /pass/search
 * - POST /pass/send-otp
 * - POST /pass/verify-otp
 */
export async function handleOtpAndPassRoutes(ctx) {
  const {
    req,
    pathname,
    method,
    parsedUrl,
    clientIp,
    json,
    error,
    parseJsonBody,
    runnerCache,
    cacheParticipant,
    isRegistrationClosedNow
  } = ctx;

  // 1b. Mobile Security OTP Dispatch (SMS / Verification)
  if (pathname === "/otp/send" && method === "POST") {
    if (isRegistrationClosedNow()) {
      await error("पंजीकरण समय-सीमा (24 जनवरी 2027, प्रातः 07:00 बजे) समाप्त हो चुकी है। अब नए पंजीकरण बंद हैं।", 403);
      return true;
    }
    if (otpRequestLimiter.isRateLimited(clientIp)) {
      await error("अत्यधिक OTP अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें (Rate limit exceeded)।", 429);
      return true;
    }
    const body = await parseJsonBody(req);
    const captchaCheck = verifySvgCaptcha(body.captchaToken, body.captchaText);
    if (!captchaCheck.valid) {
      await json({ success: false, captchaError: true, error: captchaCheck.error }, 400);
      return true;
    }
    const mobile = (body.mobile || "").replace(/\D/g, "");
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      await error("कृपया वैध 10-अंकीय भारतीय मोबाइल नंबर दर्ज करें (6, 7, 8 या 9 से शुरू)।", 422);
      return true;
    }

    // Distributed check: If an OTP was recently sent and confirmed delivered within cooldown, reuse it
    const now = Date.now();
    try {
      const existingRow = await db.execute({
        sql: "SELECT code, expires_at, sent_at, record_status FROM otp_codes WHERE mobile = ? LIMIT 1",
        args: [mobile]
      });
      if (existingRow.rows.length > 0) {
        const r = existingRow.rows[0];
        const rawSentAt = String(r.sent_at || "0").split(":")[0];
        const dbSentAtMs = rawSentAt.length >= 16 ? Number(rawSentAt.slice(0, 13)) : Number.parseInt(rawSentAt, 10);
        const localRec = otpManager.store.get(mobile);
        const isLocallyUndelivered = Boolean(localRec && String(localRec.generationId) === String(r.sent_at) && localRec.delivered === false);
        const isDistributedPending = String(r.record_status || "C").toUpperCase() === "P";
        if (!isLocallyUndelivered && !isDistributedPending && now < Number(r.expires_at) && (now - dbSentAtMs < 45000)) {
          await json({
            success: true,
            message: "सुरक्षा OTP पहले ही भेजा जा चुका है।",
            expiresIn: Math.ceil((Number(r.expires_at) - now) / 1000),
            alreadyActive: true
          });
          return true;
        }
      }
    } catch (e) {}

    let result = otpManager.sendOtp(mobile);
    if (!result.success) {
      await error(result.message, 429);
      return true;
    }

    if (result.alreadyActive) {
      try {
        const activeRes = await db.execute({
          sql: "SELECT sent_at, expires_at FROM otp_codes WHERE mobile = ? LIMIT 1",
          args: [mobile]
        });
        const row = activeRes.rows?.[0];
        const matchesActive = row && String(row.sent_at) === String(result.generationId) && Date.now() < Number(row.expires_at);
        if (!matchesActive) {
          otpManager.store.delete(mobile);
          result = otpManager.sendOtp(mobile);
          if (!result.success) {
            await error(result.message, 429);
            return true;
          }
        }
      } catch (e) {
        console.error("[OTP] Active generation check failed:", e?.message);
        await error("OTP सेवा अस्थायी रूप से व्यस्त है। कृपया पुनः प्रयास करें।", 503);
        return true;
      }
    }

    // Persist to distributed database table (ensures multi-instance serverless sync)
    const dbGenId = result.generationId || String(result.sentAt || Date.now());
    const expiresOtpMs = result.exp || (Date.now() + 5 * 60 * 1000);
    const hashedOtp = hashOtpCode(mobile, result.code);
    try {
      if (result.alreadyActive) {
        const updRes = await db.execute({
          sql: "UPDATE otp_codes SET code = ?, expires_at = ? WHERE mobile = ? AND sent_at = ?",
          args: [hashedOtp, expiresOtpMs, mobile, dbGenId]
        });
        if ((updRes.affectedRows ?? 0) === 0) {
          otpManager.store.delete(mobile);
          result = otpManager.sendOtp(mobile);
          if (!result.success) {
            await error(result.message, 429);
            return true;
          }
          const claimRes = await claimPendingOtpRow({
            mobile,
            hashedOtp: hashOtpCode(mobile, result.code),
            expiresOtpMs: result.exp || (Date.now() + 5 * 60 * 1000),
            dbGenId: result.generationId || String(result.sentAt || Date.now()),
            nowMs: Date.now()
          });
          if (!claimRes.claimed) {
            otpManager.store.delete(mobile);
            if (claimRes.alreadyActive) {
              await json({
                success: true,
                message: "सुरक्षा OTP पहले ही भेजा जा चुका है।",
                expiresIn: Math.max(1, Math.ceil((claimRes.expiresAt - Date.now()) / 1000)),
                alreadyActive: true
              });
              return true;
            }
            await error("OTP पहले से भेजा जा रहा है। कृपया कुछ सेकंड बाद पुनः प्रयास करें।", 429);
            return true;
          }
        }
      } else {
        const claimRes = await claimPendingOtpRow({
          mobile,
          hashedOtp,
          expiresOtpMs,
          dbGenId,
          nowMs: Date.now()
        });
        if (!claimRes.claimed) {
          if (otpManager.store.get(mobile)?.generationId === result.generationId) {
            otpManager.store.delete(mobile);
          }
          if (claimRes.alreadyActive) {
            await json({
              success: true,
              message: "सुरक्षा OTP पहले ही भेजा जा चुका है।",
              expiresIn: Math.max(1, Math.ceil((claimRes.expiresAt - Date.now()) / 1000)),
              alreadyActive: true
            });
            return true;
          }
          await error("OTP पहले से भेजा जा रहा है। कृपया कुछ सेकंड बाद पुनः प्रयास करें।", 429);
          return true;
        }
      }
    } catch (e) {
      if (otpManager.store.get(mobile)?.generationId === result.generationId) {
        otpManager.store.delete(mobile);
      }
      console.error("[OTP] Distributed save failed:", e?.message);
      await error("OTP सेवा अस्थायी रूप से व्यस्त है। कृपया पुनः प्रयास करें।", 503);
      return true;
    }

    const finalGenId = result.generationId || String(result.sentAt || Date.now());
    const flightOutcome = await dispatchAndConfirmOtp({
      mobile,
      genId: finalGenId,
      dispatchFn: () => sendRegistrationOtpNotification({ mobile, otp: result.code })
    });
    if (!flightOutcome.ok) {
      await error("OTP SMS सेवा वर्तमान में उपलब्ध नहीं है। कृपया थोड़ी देर बाद पुनः प्रयास करें।", 503);
      return true;
    }

    await json({
      success: true,
      message: "सुरक्षा OTP आपके पंजीकृत मोबाइल नंबर पर SMS द्वारा भेजा गया।",
      expiresIn: result.expiresIn
    });
    return true;
  }

  // 1c. Mobile Security OTP Verification
  if (pathname === "/otp/verify" && method === "POST") {
    const body = await parseJsonBody(req);
    const mobile = (body.mobile || "").replace(/\D/g, "");
    const otp = (body.otp || "").trim();

    if (!mobile || !otp) {
      await error("मोबाइल नंबर एवं OTP दोनों दर्ज करना आवश्यक है।", 400);
      return true;
    }

    const result = await verifyOtpWithDbFallback({
      mobile,
      otp,
      issueToken: true,
      logPrefix: "[OTP Verify DB Fallback]"
    });

    if (!result.success) {
      await error(result.message, 400);
      return true;
    }

    await json({
      success: true,
      message: "मोबाइल नंबर सफलतापूर्वक सत्यापित हो गया।",
      verificationToken: result.verificationToken
    });
    return true;
  }

  // 1d. Privacy-Protected E-Pass Search (Sub-millisecond L1 Cache + Indexed DB)
  if (pathname === "/pass/search" && (method === "POST" || method === "GET")) {
    if (passSearchLimiter.isRateLimited(clientIp)) {
      await error("अत्यधिक खोज प्रयास। कृपया 1 मिनट बाद पुनः प्रयास करें (Rate limit exceeded)।", 429);
      return true;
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
      await error("कृपया 10-अंकीय मोबाइल नंबर या बिब संख्या दर्ज करें।", 400);
      return true;
    }

    const digitsOnly = q.replace(/\D/g, "");
    const cleanDigits = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : digitsOnly;
    const qUpper = q.toUpperCase();

    // 1. Instant In-Memory L1 Cache Lookup (< 1ms!)
    let matches = [];
    if (cleanDigits.length === 10 && runnerCache.byMobile.has(cleanDigits)) {
      const cachedList = runnerCache.byMobile.get(cleanDigits) || [];
      const isMobileComplete = runnerCache.completeMobiles?.has(cleanDigits) === true;
      if (isMobileComplete && cachedList.length > 0 && cachedList.every(m => m.__isComplete === true)) {
        matches = cachedList;
      }
    }
    if (matches.length === 0 && runnerCache.byBib.has(qUpper)) {
      const entry = runnerCache.byBib.get(qUpper);
      if (entry && entry.__isComplete === true) {
        matches = [entry];
      }
    }
    if (matches.length === 0 && runnerCache.byCert.has(qUpper)) {
      const entry = runnerCache.byCert.get(qUpper);
      if (entry && entry.__isComplete === true) {
        matches = [entry];
      }
    }
    if (matches.length === 0 && runnerCache.byId.has(q)) {
      const entry = runnerCache.byId.get(q);
      if (entry && entry.__isComplete === true) {
        matches = [entry];
      }
    }

    // If L1 cache hit, return immediately (duration < 1ms)
    if (matches.length > 0) {
      const duration = (performance.now() - startTime).toFixed(2);
      await json({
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
      return true;
    }

    // 2. Fast Indexed SQL Query on Cache Miss (Exact B-Tree match)
    let sql = "";
    let args = [];
    if (cleanDigits.length === 10) {
      sql = "SELECT id, bib_number, full_name, mobile, masked_mobile, category_id, category_name, district_id, district_name, status, certificate_id, kit_collected, email, dob, gender, blood_group, tshirt_size, emergency_contact, emergency_relation, id_type, id_masked, id_last4, created_at, finish_time FROM participants WHERE mobile IN (?, ?, ?, ?) OR bib_number = ? OR certificate_id = ? LIMIT 5";
      args = [cleanDigits, `+91${cleanDigits}`, `91${cleanDigits}`, `0${cleanDigits}`, qUpper, qUpper];
    } else {
      const cleanBibQ = qUpper.replace(/^RJ-[A-Z]{3,4}-/i, "RJ-");
      sql = "SELECT id, bib_number, full_name, mobile, masked_mobile, category_id, category_name, district_id, district_name, status, certificate_id, kit_collected, email, dob, gender, blood_group, tshirt_size, emergency_contact, emergency_relation, id_type, id_masked, id_last4, created_at, finish_time FROM participants WHERE bib_number = ? OR bib_number = ? OR certificate_id = ? OR mobile = ? OR id = ? LIMIT 5";
      args = [qUpper, cleanBibQ, qUpper, q, q];
    }

    let resRunner = { rows: [] };
    let dbQueryFailed = false;
    try {
      resRunner = await db.execute({ sql, args });
    } catch (dbErr) {
      dbQueryFailed = true;
      console.warn("[Pass Search DB Note]:", dbErr.message);
    }

    // If DB returned rows, populate L1 cache and return
    if (resRunner.rows.length > 0) {
      for (const row of resRunner.rows) {
        cacheParticipant(row);
      }
      if (!dbQueryFailed && cleanDigits.length === 10 && resRunner.rows.length < 5) {
        runnerCache.completeMobiles?.add(cleanDigits);
      }
      const duration = (performance.now() - startTime).toFixed(2);
      await json({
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
      return true;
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
      await json({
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
      return true;
    }

    if (dbQueryFailed) {
      await error("ई-पास खोज सेवा अस्थायी रूप से उपलब्ध नहीं है। कृपया पुनः प्रयास करें।", 503);
      return true;
    }

    await error("दर्ज किए गए मोबाइल नंबर या बिब संख्या से कोई अधिकृत ई-पास रिकॉर्ड नहीं मिला।", 404);
    return true;
  }

  // 1e. Send OTP to Registered Mobile for E-Pass Download
  if (pathname === "/pass/send-otp" && method === "POST") {
    if (otpRequestLimiter.isRateLimited(clientIp)) {
      await error("अत्यधिक OTP अनुरोध। कृपया 1 मिनट बाद पुनः प्रयास करें।", 429);
      return true;
    }
    const body = await parseJsonBody(req);
    const captchaCheck = verifySvgCaptcha(body.captchaToken, body.captchaText);
    if (!captchaCheck.valid) {
      await json({ success: false, captchaError: true, error: captchaCheck.error }, 400);
      return true;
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
        cacheParticipant(r, { isComplete: false });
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
        cacheParticipant(r, { isComplete: false });
      }
    }

    // Fallback check (only when ENABLE_DEMO_SEED=true)
    if (process.env.ENABLE_DEMO_SEED === "true" && !r && (passId === "P-2fdfdd3a" || query.includes("7023233248") || query.toUpperCase().includes("RJ-21K-1009"))) {
      r = { id: "P-2fdfdd3a", mobile: "7023233248", masked_mobile: "XXXXXX3248", full_name: "Madan Palsaniya" };
      cacheParticipant(r);
    }

    if (!r || !r.mobile) {
      await error("धावक रिकॉर्ड नहीं मिला।", 404);
      return true;
    }

    const rawPassDigits = String(r.mobile || "").replace(/\D/g, "");
    const otpMobile = rawPassDigits.length >= 10 ? rawPassDigits.slice(-10) : rawPassDigits;

    // Distributed check: If a confirmed OTP was recently sent and is within cooldown, return alreadyActive
    const passNow = Date.now();
    try {
      const existingPassRow = await db.execute({
        sql: "SELECT code, expires_at, sent_at, record_status FROM otp_codes WHERE mobile = ? LIMIT 1",
        args: [otpMobile]
      });
      if (existingPassRow.rows.length > 0) {
        const er = existingPassRow.rows[0];
        const rawSentAt = String(er.sent_at || "0").split(":")[0];
        const dbSentAtMs = rawSentAt.length >= 16 ? Number(rawSentAt.slice(0, 13)) : Number.parseInt(rawSentAt, 10);
        const localRec = otpManager.store.get(otpMobile);
        const isLocallyUndelivered = Boolean(localRec && String(localRec.generationId) === String(er.sent_at) && localRec.delivered === false);
        const isDistributedPending = String(er.record_status || "C").toUpperCase() === "P";
        if (!isLocallyUndelivered && !isDistributedPending && passNow < Number(er.expires_at) && (passNow - dbSentAtMs < 45000)) {
          await json({
            success: true,
            message: `सुरक्षा OTP पंजीकृत मोबाइल ${maskMobile(r.mobile)} पर पहले ही भेजा जा चुका है।`,
            maskedMobile: maskMobile(r.mobile),
            expiresIn: Math.ceil((Number(er.expires_at) - passNow) / 1000),
            alreadyActive: true
          });
          return true;
        }
      }
    } catch (e) {}

    let result = otpManager.sendOtp(otpMobile);
    if (!result.success) {
      await error(result.message, 429);
      return true;
    }

    if (result.alreadyActive) {
      try {
        const activeRes = await db.execute({
          sql: "SELECT sent_at, expires_at FROM otp_codes WHERE mobile = ? LIMIT 1",
          args: [otpMobile]
        });
        const row = activeRes.rows?.[0];
        const matchesActive = row && String(row.sent_at) === String(result.generationId) && Date.now() < Number(row.expires_at);
        if (!matchesActive) {
          otpManager.store.delete(otpMobile);
          result = otpManager.sendOtp(otpMobile);
          if (!result.success) {
            await error(result.message, 429);
            return true;
          }
        }
      } catch (e) {
        console.error("[Pass OTP] Active generation check failed:", e?.message);
        await error("OTP सेवा अस्थायी रूप से व्यस्त है। कृपया पुनः प्रयास करें।", 503);
        return true;
      }
    }

    // Persist to distributed database table (ensures multi-instance serverless sync)
    const dbGenId = result.generationId || String(result.sentAt || Date.now());
    const expiresOtpMs = result.exp || (Date.now() + 5 * 60 * 1000);
    const hashedOtp = hashOtpCode(otpMobile, result.code);
    try {
      if (result.alreadyActive) {
        const updRes = await db.execute({
          sql: "UPDATE otp_codes SET code = ?, expires_at = ? WHERE mobile = ? AND sent_at = ?",
          args: [hashedOtp, expiresOtpMs, otpMobile, dbGenId]
        });
        if ((updRes.affectedRows ?? 0) === 0) {
          otpManager.store.delete(otpMobile);
          result = otpManager.sendOtp(otpMobile);
          if (!result.success) {
            await error(result.message, 429);
            return true;
          }
          const claimRes = await claimPendingOtpRow({
            mobile: otpMobile,
            hashedOtp: hashOtpCode(otpMobile, result.code),
            expiresOtpMs: result.exp || (Date.now() + 5 * 60 * 1000),
            dbGenId: result.generationId || String(result.sentAt || Date.now()),
            nowMs: Date.now()
          });
          if (!claimRes.claimed) {
            otpManager.store.delete(otpMobile);
            if (claimRes.alreadyActive) {
              await json({
                success: true,
                message: `सुरक्षा OTP पंजीकृत मोबाइल ${maskMobile(r.mobile)} पर पहले ही भेजा जा चुका है।`,
                maskedMobile: maskMobile(r.mobile),
                expiresIn: Math.max(1, Math.ceil((claimRes.expiresAt - Date.now()) / 1000)),
                alreadyActive: true
              });
              return true;
            }
            await error("OTP पहले से भेजा जा रहा है। कृपया कुछ सेकंड बाद पुनः प्रयास करें।", 429);
            return true;
          }
        }
      } else {
        const claimRes = await claimPendingOtpRow({
          mobile: otpMobile,
          hashedOtp,
          expiresOtpMs,
          dbGenId,
          nowMs: Date.now()
        });
        if (!claimRes.claimed) {
          if (otpManager.store.get(otpMobile)?.generationId === result.generationId) {
            otpManager.store.delete(otpMobile);
          }
          if (claimRes.alreadyActive) {
            await json({
              success: true,
              message: `सुरक्षा OTP पंजीकृत मोबाइल ${maskMobile(r.mobile)} पर पहले ही भेजा जा चुका है।`,
              maskedMobile: maskMobile(r.mobile),
              expiresIn: Math.max(1, Math.ceil((claimRes.expiresAt - Date.now()) / 1000)),
              alreadyActive: true
            });
            return true;
          }
          await error("OTP पहले से भेजा जा रहा है। कृपया कुछ सेकंड बाद पुनः प्रयास करें।", 429);
          return true;
        }
      }
    } catch (e) {
      if (otpManager.store.get(otpMobile)?.generationId === result.generationId) {
        otpManager.store.delete(otpMobile);
      }
      console.error("[Pass OTP] Distributed save failed:", e?.message);
      await error("OTP सेवा अस्थायी रूप से व्यस्त है। कृपया पुनः प्रयास करें।", 503);
      return true;
    }

    const finalPassGenId = result.generationId || String(result.sentAt || Date.now());
    const passFlightOutcome = await dispatchAndConfirmOtp({
      mobile: otpMobile,
      genId: finalPassGenId,
      dispatchFn: () => sendPassOtpNotification({
        mobile: otpMobile,
        otp: result.code,
        fullName: r.full_name || r.fullName
      })
    });
    if (!passFlightOutcome.ok) {
      await error("OTP SMS सेवा वर्तमान में उपलब्ध नहीं है। कृपया थोड़ी देर बाद पुनः प्रयास करें।", 503);
      return true;
    }

    await json({
      success: true,
      message: `सुरक्षा OTP पंजीकृत मोबाइल ${maskMobile(r.mobile)} पर भेजा गया।`,
      maskedMobile: maskMobile(r.mobile),
      expiresIn: result.expiresIn
    });
    return true;
  }

  // 1f. Verify OTP and Unlock Full E-Pass for Download
  if (pathname === "/pass/verify-otp" && method === "POST") {
    const body = await parseJsonBody(req);
    const passId = (body.passId || "").trim();
    const query = (body.query || "").trim();
    const otp = (body.otp || "").trim();

    if (!otp) {
      await error("कृपया 6 अंकों का OTP दर्ज करें।", 400);
      return true;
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
        r = { ...res.rows[0], __isComplete: true };
        cacheParticipant(r, { isComplete: true });
      }
    } else if (!r && query) {
      const digitsOnly = query.replace(/\D/g, "");
      const clean = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : digitsOnly;
      const res = await db.execute({
        sql: "SELECT * FROM participants WHERE mobile IN (?, ?, ?, ?) OR bib_number = ? OR certificate_id = ? LIMIT 1",
        args: [clean, `+91${clean}`, `91${clean}`, `0${clean}`, query.toUpperCase(), query.toUpperCase()]
      });
      if (res.rows.length > 0) {
        r = { ...res.rows[0], __isComplete: true };
        cacheParticipant(r, { isComplete: true });
      }
    }

    // Fallback check (only when ENABLE_DEMO_SEED=true)
    if (process.env.ENABLE_DEMO_SEED === "true" && !r && (passId === "P-2fdfdd3a" || query.includes("7023233248") || query.toUpperCase().includes("RJ-21K-1009"))) {
      r = {
        id: "P-2fdfdd3a",
        bib_number: "RJ-21K-1009",
        physical_bib_number: null,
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
        status: "CERT_ISSUED",
        __isComplete: true
      };
      cacheParticipant(r, { isComplete: true });
    }

    if (!r || !r.mobile) {
      await error("धावक रिकॉर्ड नहीं मिला।", 404);
      return true;
    }

    // Hydrate complete participant record BEFORE consuming OTP if cache only held a projection
    const hasFullPassFields = Boolean(
      r.__isComplete === true &&
      Object.prototype.hasOwnProperty.call(r, "physical_bib_number") &&
      Object.prototype.hasOwnProperty.call(r, "medical_condition") &&
      Object.prototype.hasOwnProperty.call(r, "medical_notes")
    );
    if (!hasFullPassFields) {
      if (!r.id) {
        await error("धावक रिकॉर्ड पूर्ण नहीं हो सका। कृपया पुनः प्रयास करें।", 503);
        return true;
      }
      const fullRes = await db.execute({
        sql: "SELECT * FROM participants WHERE id = ? LIMIT 1",
        args: [r.id]
      });
      if (!fullRes.rows || fullRes.rows.length === 0) {
        await error("धावक रिकॉर्ड नहीं मिला। कृपया पुनः प्रयास करें।", 404);
        return true;
      }
      r = fullRes.rows[0];
      cacheParticipant(r, { isComplete: true });
    }

    const verifyDigits = String(r.mobile || "").replace(/\D/g, "");
    const normalizedVerifyMobile = verifyDigits.length >= 10 ? verifyDigits.slice(-10) : verifyDigits;
    const result = await verifyOtpWithDbFallback({
      mobile: normalizedVerifyMobile,
      otp,
      issueToken: false,
      logPrefix: "[Pass OTP Verify DB Fallback]"
    });

    if (!result.success) {
      await error(result.message, 400);
      return true;
    }

    await json({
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
        idMasked: r.id_masked || r.idMasked || (r.id_last4 ? `XXXX-XXXX-${r.id_last4}` : "XXXX-XXXX-1048"),
        bloodGroup: r.blood_group || r.bloodGroup || "B+",
        medicalCondition: r.medical_condition || r.medicalCondition || "None / Fully Fit",
        medicalNotes: r.medical_notes || r.medicalNotes || "",
        category: r.category_id || r.category,
        categoryName: r.category_name || r.categoryName,
        districtName: r.district_name || r.districtName,
        tshirtSize: r.tshirt_size || r.tshirtSize || "M",
        emergencyContact: `${r.emergency_contact || r.emergencyContact || "N/A"} (${r.emergency_relation || r.emergencyRelation || "Guardian"})`,
        registeredAt: r.created_at || r.registeredAt,
        status: r.status || "CONFIRMED",
        bibCollected: r.kit_collected === 1 || r.status === "COLLECTED" || r.status === "CERT_ISSUED",
        isCompleted: r.status === "COMPLETED" || r.status === "FINISHED" || r.status === "CERT_ISSUED"
      }
    });
    return true;
  }

  return false;
}
