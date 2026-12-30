import { db } from "../db.js";
import { otpManager, verifyOtpCodeHash, createOtpVerificationToken } from "../security.js";

const DB_UNAVAILABLE_MSG = "OTP सत्यापन सेवा अस्थायी रूप से उपलब्ध नहीं है। कृपया पुनः प्रयास करें।";
const EXPIRED_MSG = "OTP की समयावधि (5 मिनट) समाप्त हो चुकी है। कृपया पुनः नया OTP भेजें।";
const EXHAUSTED_MSG = "3 बार गलत प्रयास किए गए। कृपया नया OTP प्राप्त करें।";
const CONSUMED_OR_MISSING_MSG = "OTP की वैधता समाप्त हो चुकी है या पहले ही उपयोग किया जा चुका है। कृपया नया OTP भेजें।";

/**
 * Verifies an OTP against the in-memory OtpManager and reconciles with the
 * distributed `otp_codes` table so multi-instance deployments share one
 * authoritative attempt count and atomic generation consumption.
 *
 * All DB mutations are scoped by both `mobile` and `sent_at` (generationId).
 */
export async function verifyOtpWithDbFallback({ mobile, otp, issueToken = false, logPrefix = "[OTP Verify DB Fallback]" }) {
  let result = otpManager.verifyOtp(mobile, otp);

  if (result.success) {
    const genKey = result.generationId ?? result.sentAt;
    if (genKey === undefined) {
      return result;
    }
    try {
      const delRes = await db.execute({
        sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND attempts < 3",
        args: [mobile, genKey]
      });
      if ((delRes.affectedRows ?? 0) === 0) {
        return { success: false, message: CONSUMED_OR_MISSING_MSG };
      }
      return result;
    } catch (e) {
      console.warn(`${logPrefix} DB consumption failed:`, e?.message);
      return { success: false, message: DB_UNAVAILABLE_MSG };
    }
  }

  try {
    const otpRow = await db.execute({
      sql: "SELECT code, expires_at, attempts, sent_at FROM otp_codes WHERE mobile = ? LIMIT 1",
      args: [mobile]
    });
    if (otpRow.rows.length === 0) {
      return result;
    }

    const row = otpRow.rows[0];
    const dbGenId = row.sent_at;
    const sameGeneration = Boolean(
      result.generationId && dbGenId && String(dbGenId) === String(result.generationId)
    );

    if (Date.now() > Number(row.expires_at)) {
      await db.execute({
        sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ?",
        args: [mobile, dbGenId]
      });
      return { success: false, message: EXPIRED_MSG };
    }

    if (Number(row.attempts) >= 3) {
      await db.execute({
        sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND attempts >= 3",
        args: [mobile, dbGenId]
      });
      return { success: false, message: EXHAUSTED_MSG };
    }

    if (sameGeneration) {
      if (result.expired) {
        await db.execute({
          sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ?",
          args: [mobile, dbGenId]
        });
        return { success: false, message: EXPIRED_MSG };
      }

      if (result.exhausted || result.wrongCode) {
        const updRes = await db.execute({
          sql: "UPDATE otp_codes SET attempts = attempts + 1 WHERE mobile = ? AND sent_at = ? AND attempts < 3",
          args: [mobile, dbGenId]
        });
        if ((updRes.affectedRows ?? 0) === 0) {
          await db.execute({
            sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND attempts >= 3",
            args: [mobile, dbGenId]
          });
          return { success: false, message: EXHAUSTED_MSG };
        }
        const afterRes = await db.execute({
          sql: "SELECT attempts FROM otp_codes WHERE mobile = ? AND sent_at = ? LIMIT 1",
          args: [mobile, dbGenId]
        });
        const nextAttempts = afterRes.rows.length > 0 ? Number(afterRes.rows[0].attempts) : 3;
        if (nextAttempts >= 3) {
          await db.execute({
            sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND attempts >= 3",
            args: [mobile, dbGenId]
          });
          return { success: false, message: EXHAUSTED_MSG };
        }
        return {
          success: false,
          message: `अमान्य OTP कोड! शेष प्रयास: ${3 - nextAttempts}`
        };
      }
      return { success: false, message: result.message };
    }

    // DB has a different generation than local memory; drop stale local record only if still matching result
    if (result.generationId) {
      const cleanMobileKey = String(mobile || "").replace(/\D/g, "");
      const currentLocal = otpManager.store.get(cleanMobileKey);
      if (currentLocal && currentLocal.generationId === result.generationId) {
        otpManager.store.delete(cleanMobileKey);
      }
    }

    if (!verifyOtpCodeHash(mobile, otp, row.code)) {
      const updRes = await db.execute({
        sql: "UPDATE otp_codes SET attempts = attempts + 1 WHERE mobile = ? AND sent_at = ? AND attempts < 3",
        args: [mobile, dbGenId]
      });
      if ((updRes.affectedRows ?? 0) === 0) {
        await db.execute({
          sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND attempts >= 3",
          args: [mobile, dbGenId]
        });
        return { success: false, message: EXHAUSTED_MSG };
      }
      const afterRes = await db.execute({
        sql: "SELECT attempts FROM otp_codes WHERE mobile = ? AND sent_at = ? LIMIT 1",
        args: [mobile, dbGenId]
      });
      const nextAttempts = afterRes.rows.length > 0 ? Number(afterRes.rows[0].attempts) : 3;
      if (nextAttempts >= 3) {
        await db.execute({
          sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND attempts >= 3",
          args: [mobile, dbGenId]
        });
        return { success: false, message: EXHAUSTED_MSG };
      }
      return {
        success: false,
        message: `अमान्य OTP कोड! शेष प्रयास: ${3 - nextAttempts}`
      };
    }

    const delRes = await db.execute({
      sql: "DELETE FROM otp_codes WHERE mobile = ? AND sent_at = ? AND attempts < 3",
      args: [mobile, dbGenId]
    });
    if ((delRes.affectedRows ?? 0) === 0) {
      return { success: false, message: CONSUMED_OR_MISSING_MSG };
    }
    return issueToken
      ? { success: true, verificationToken: createOtpVerificationToken(mobile) }
      : { success: true };
  } catch (e) {
    console.warn(`${logPrefix}:`, e?.message);
    return { success: false, message: DB_UNAVAILABLE_MSG };
  }
}
