import crypto from "crypto";
import { promisify } from "util";
import { z } from "zod";

const pbkdf2Async = promisify(crypto.pbkdf2);

export function getAppSecret() {
  const secret = (process.env.APP_SECRET || "").trim();
  if (secret.length >= 32) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("[SECURITY FATAL] APP_SECRET environment variable must be set (>= 32 chars) in production.");
  }
  return secret || "rajpol_marathon_2026_dev_only_secret_jaipur";
}

const APP_SECRET = getAppSecret();

/**
 * 1. Zod Validation Schemas
 */
export const USERNAME_REGEX = /^[a-z0-9][a-z0-9_.-]{1,30}[a-z0-9]$/;
export const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S{8,64}$/;
export const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9._%+'-]{0,62}[a-zA-Z0-9])?@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,24}$/;

export function isValidUsername(username) {
  if (typeof username !== "string") return false;
  const normalized = username.trim().toLowerCase();
  return !normalized.includes("..") && USERNAME_REGEX.test(normalized);
}

export function isValidStrongPassword(password) {
  if (typeof password !== "string") return false;
  return STRONG_PASSWORD_REGEX.test(password);
}

export function isValidEmail(email) {
  if (typeof email !== "string") return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254 || trimmed.includes("..")) return false;
  return STRICT_EMAIL_REGEX.test(trimmed);
}

export const registrationSchema = z.object({
  fullName: z.string().trim().min(2, "नाम कम से कम 2 अक्षर का होना चाहिए").max(100).regex(/^[A-Za-z][A-Za-z .'-]*$/, "कृपया पूरा नाम केवल अंग्रेज़ी (English) अक्षरों में दर्ज करें।"),
  gender: z.string().transform(v => v.toLowerCase()).pipe(z.enum(["female", "male", "other"])),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "अमान्य जन्म तिथि प्रारूप (YYYY-MM-DD)"),
  mobile: z.string().regex(/^[6-9]\d{9}$/, "वैध 10-अंकीय भारतीय मोबाइल नंबर दर्ज करें (6, 7, 8 या 9 से शुरू होना आवश्यक है)"),
  email: z.string().trim().optional().default("").refine(
    v => !v || isValidEmail(v),
    { message: "वैध ईमेल पता दर्ज करें (उदा. runner@example.com)" }
  ),
  emergencyContact: z.string().regex(/^[6-9]\d{9}$/, "वैध 10-अंकीय आपातकालीन मोबाइल नंबर दर्ज करें"),
  emergencyRelation: z.string().min(2).max(50).trim(),
  bloodGroup: z.string().min(1).max(5),
  hasMedicalIssue: z.boolean().optional().default(false),
  medicalCondition: z.string().max(200).optional().default(""),
  medicalNotes: z.string().max(300).optional().default(""),
  hasPreviousParticipation: z.boolean().optional().default(false),
  previousParticipationDetails: z.string().max(500).optional().default(""),
  categoryId: z.enum(["21k", "10k", "5k", "3k", "2k", "inclusive", "adapted"]),
  districtId: z.string().min(2).max(50),
  tshirtSize: z.enum(["XS", "S", "M", "L", "XL", "XXL", "N/A"]).default("N/A"),
  institution: z.string().max(150).optional().default(""),
  runnerType: z.string().max(150).optional().default(""),
  idType: z.string().optional().default("Aadhaar"),
  idNumber: z.string().optional().default("NOT_REQUIRED"),
  idLast4: z.string().optional(),
  orderId: z.string().optional().default(""),
  transactionId: z.string().optional().default(""),
  paymentMethod: z.string().optional().default("FREE_ENTRY"),
  feeAmount: z.number().optional().default(0),
  otpVerificationToken: z.string().optional(),
  botTrap: z.string().optional()
});

export const bulkRegistrationSchema = z.object({
  institution: z.string().min(3).max(150),
  districtId: z.string().min(2),
  contactPerson: z.string().min(2),
  contactMobile: z.string().regex(/^[6-9]\d{9}$/),
  runners: z.array(registrationSchema).min(1).max(5000)
});

/**
 * 2. Sensitive PII Masking: Mobile & Govt Photo IDs
 * Keeps privacy by default: only last 4 chars visible
 */
export function maskMobile(mobile) {
  if (!mobile || typeof mobile !== "string") return "XXXXXXXXXX";
  const clean = mobile.replace(/\D/g, "");
  if (clean.length < 4) return "XXXXXXXXXX";
  return "XXXXXX" + clean.slice(-4);
}

export function maskIdNumber(idType, idNumber) {
  if (!idNumber || typeof idNumber !== "string" || idNumber === "NOT_REQUIRED") return "N/A";
  const clean = idNumber.replace(/\s+/g, "").toUpperCase();
  if (idType === "Aadhaar") {
    const digits = clean.replace(/\D/g, "");
    if (digits.length >= 4) {
      return `XXXX-XXXX-${digits.slice(-4)}`;
    }
    return "XXXX-XXXX-XXXX";
  } else if (idType === "PAN") {
    if (clean.length >= 4) {
      return `XXXXXX${clean.slice(-4)}`;
    }
    return "XXXXXXXXXX";
  } else {
    // Voter ID / EPIC
    if (clean.length >= 4) {
      return `XXXXXX${clean.slice(-4)}`;
    }
    return "XXXXXXXXXX";
  }
}

/**
 * 2c. Name Masking for Public E-Pass Lookup Privacy
 * e.g. "Madan Palsaniya" -> "M***N P******YA"
 */
export function maskName(fullName) {
  if (!fullName || typeof fullName !== "string") return "D*****K";
  return fullName
    .trim()
    .split(/\s+/)
    .map(word => {
      if (word.length <= 2) return word[0].toUpperCase() + "*";
      if (word.length === 3) return word[0].toUpperCase() + "*" + word[2].toUpperCase();
      const keepEnd = word.length > 5 ? 2 : 1;
      const start = word.slice(0, 1).toUpperCase();
      const end = word.slice(-keepEnd).toUpperCase();
      const stars = "*".repeat(Math.max(3, word.length - 1 - keepEnd));
      return `${start}${stars}${end}`;
    })
    .join(" ");
}

/**
 * 2b. Cryptographic One-Way Salted Hash for Govt Photo IDs (DPDP Act Compliance)
 * Ensures duplicate check without storing raw Aadhaar in plaintext.
 */
export function hashIdNumber(idType, idNumber) {
  if (
    !idNumber ||
    typeof idNumber !== "string" ||
    !idNumber.trim() ||
    idNumber.toUpperCase() === "NOT_REQUIRED" ||
    idNumber.toUpperCase() === "N/A" ||
    idNumber.toUpperCase() === "NA" ||
    idNumber.toUpperCase() === "NONE" ||
    idNumber.replace(/[^A-Za-z0-9]/g, "").length < 4
  ) {
    return "";
  }
  const clean = idNumber.replace(/\s+/g, "").toUpperCase();
  return crypto.createHmac("sha256", APP_SECRET).update(`${idType || "ID"}:${clean}`).digest("hex");
}

/**
 * Hash an OTP code with PBKDF2-SHA512 (100,000 rounds, 64-char hex) before persisting in t_otp_codes
 */
export function hashOtpCode(key, otp) {
  const cleanKey = String(key || "").trim();
  const cleanOtp = String(otp || "").trim();
  return crypto
    .pbkdf2Sync(cleanOtp, `${getAppSecret()}:${cleanKey}`, 100000, 32, "sha512")
    .toString("hex");
}

/**
 * Constant-time verification supporting both 64-char HMAC-SHA256 hashes and legacy plaintext codes
 */
export function verifyOtpCodeHash(key, enteredOtp, storedCode) {
  const cleanEntered = String(enteredOtp || "").trim();
  const cleanStored = String(storedCode || "").trim();
  if (!cleanEntered || !cleanStored) return false;

  const candidate = cleanStored.length === 64 ? hashOtpCode(key, cleanEntered) : cleanEntered;
  const candidateBuf = Buffer.from(candidate, "utf8");
  const storedBuf = Buffer.from(cleanStored, "utf8");
  return candidateBuf.length === storedBuf.length && crypto.timingSafeEqual(candidateBuf, storedBuf);
}

/**
 * 3. Secure Bib Generation
 * Generates official high-authority Bib numbers based on category
 */
export const DISTRICT_CODE_MAP = {
  // Flagship (State Capital)
  jaipur: "JP",
  jaipur_comm: "JP",
  "jpr-comm": "JP",
  jpr: "JP",

  // Districts
  alwar: "ALW",
  alw: "ALW",
  ajmer: "AJM",
  ajm: "AJM",
  banswara: "BSW",
  bsw: "BSW",
  baran: "BRN",
  brn: "BRN",
  barmer: "BMR",
  bmr: "BMR",
  balotra: "BLT",
  blt: "BLT",
  beawar: "BWR",
  bwr: "BWR",
  bharatpur: "BTP",
  btp: "BTP",
  bhilwara: "BHL",
  bhl: "BHL",
  bikaner: "BKN",
  bkn: "BKN",
  bundi: "BND",
  bnd: "BND",
  chittorgarh: "CHT",
  cht: "CHT",
  churu: "CHU",
  chu: "CHU",
  dausa: "DSA",
  dsa: "DSA",
  deeg: "DEG",
  deg: "DEG",
  dholpur: "DHP",
  dhp: "DHP",
  didwana: "DID",
  "didwana-kuchaman": "DID",
  did: "DID",
  dungarpur: "DNG",
  dng: "DNG",
  hanumangarh: "HNM",
  hnm: "HNM",
  jaisalmer: "JSM",
  jsm: "JSM",
  jalore: "JLR",
  jlr: "JLR",
  jhalawar: "JHL",
  jhl: "JHL",
  jhunjhunu: "JJN",
  jjn: "JJN",
  jodhpur: "JDH",
  jodhpur_comm: "JDH",
  "jdh-comm": "JDH",
  jdh: "JDH",
  karauli: "KRL",
  krl: "KRL",
  khairthal: "KHT",
  "khairthal-tijara": "KHT",
  kht: "KHT",
  kota: "KTA",
  kota_city: "KTA",
  kota_rural: "KTA",
  "kta-city": "KTA",
  kta: "KTA",
  kotputli: "KTP",
  "kotputli-behror": "KTP",
  ktp: "KTP",
  nagaur: "NGR",
  ngr: "NGR",
  pali: "PLI",
  pli: "PLI",
  phalodi: "PHL",
  phl: "PHL",
  pratapgarh: "PRT",
  prt: "PRT",
  rajsamand: "RSM",
  rsm: "RSM",
  salumbar: "SLM",
  salumber: "SLM",
  slm: "SLM",
  sawai_madhopur: "SWM",
  swm: "SWM",
  sikar: "SKR",
  skr: "SKR",
  sirohi: "SRH",
  srh: "SRH",
  sri_ganganagar: "SGN",
  sgn: "SGN",
  tonk: "TNK",
  tnk: "TNK",
  udaipur: "UDR",
  udr: "UDR"
};

export function getDistrictCode(districtId = "") {
  if (!districtId) return "DIS";
  const clean = String(districtId).toLowerCase().trim().replace(/[-_ ]+/g, "_");
  if (DISTRICT_CODE_MAP[clean]) return DISTRICT_CODE_MAP[clean];
  for (const [key, code] of Object.entries(DISTRICT_CODE_MAP)) {
    if (clean.includes(key) || key.includes(clean)) return code;
  }
  return clean.slice(0, 3).toUpperCase();
}

/**
 * 3. Secure Registration / Bib ID Generation
 * - Format: RP-RFH-XXXXXX (Rajasthan Police - Run For Her + 6 random 32-char unambiguous code)
 * - 32^6 = 1,073,741,824 combinations, backend-only generation, protected by DB UNIQUE constraint
 */
const BIB_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32 unambiguous chars (excludes 0, O, 1, I)

export function generateBibNumber() {
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += BIB_ALPHABET[crypto.randomInt(0, BIB_ALPHABET.length)];
  }
  return `RP-RFH-${suffix}`;
}

/**
 * 4. Generate Certificate ID & Cryptographic QR Verification Token
 */
export function generateCertificateId() {
  const hex = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `RJ-POL-2027-${hex}`;
}

export function generateSecureQrToken(bibNumber, certId) {
  return crypto
    .createHmac("sha256", APP_SECRET)
    .update(`${bibNumber}:${certId}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
}

/**
 * 5. Password Hashing with PBKDF2-SHA512 + Salt (100,000 Rounds)
 * Provides state-grade protection against brute-force & GPU attacks.
 * Includes backwards compatibility verification for legacy hashes.
 */
export function hashPassword(password, secret = getAppSecret()) {
  return crypto.pbkdf2Sync(password, secret, 100000, 32, "sha512").toString("hex");
}

export function getPasswordResetOtpKey(userId) {
  const digest = crypto
    .createHmac("sha256", getAppSecret())
    .update(`password-reset:${String(userId)}`)
    .digest("hex")
    .slice(0, 12);
  return `FP:${digest}`;
}

export function verifyPassword(password, storedHash) {
  if (!password || !storedHash) return false;

  const candidateSecrets = Array.from(new Set([
    getAppSecret(),
    "rajpol_marathon_2026_super_secure_salt_jaipur",
    "rajpol_marathon_2027_super_secure_salt_jaipur"
  ])).filter(Boolean);

  for (const secret of candidateSecrets) {
    // Primary check: PBKDF2-SHA512 (64 hex characters) with 100,000 rounds
    const computedPbkdf2 = hashPassword(password, secret);
    if (computedPbkdf2.length === storedHash.length) {
      try {
        if (crypto.timingSafeEqual(Buffer.from(computedPbkdf2), Buffer.from(storedHash))) {
          return true;
        }
      } catch { }
    }
  }

  return false;
}

let cachedRsaKeyPair = null;

function ensureLoginRsaKeyPair() {
  if (!cachedRsaKeyPair) {
    cachedRsaKeyPair = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" }
    });
  }
  return cachedRsaKeyPair;
}

/**
 * Returns the server's RSA-2048 SPKI Public Key PEM for encrypting login credentials in transit
 */
export function getLoginPublicKeyPem() {
  return ensureLoginRsaKeyPair().publicKey;
}

/**
 * Decrypts a Base64 RSA-OAEP (SHA-256) encrypted password payload from the browser
 */
export function decryptLoginPassword(encryptedBase64) {
  if (typeof encryptedBase64 !== "string" || !encryptedBase64.trim()) {
    return null;
  }
  try {
    const { privateKey } = ensureLoginRsaKeyPair();
    const decrypted = crypto.privateDecrypt(
      {
        key: privateKey,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: "sha256"
      },
      Buffer.from(encryptedBase64.trim(), "base64")
    );
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Non-blocking async PBKDF2-SHA512 password verification (100,000 rounds in libuv worker pool).
 */
export async function verifyPasswordAsync(password, storedHash) {
  if (!password || !storedHash) return false;

  const candidateSecrets = Array.from(new Set([
    getAppSecret(),
    "rajpol_marathon_2026_super_secure_salt_jaipur",
    "rajpol_marathon_2027_super_secure_salt_jaipur"
  ])).filter(Boolean);

  for (const secret of candidateSecrets) {
    const derived = await pbkdf2Async(password, secret, 100000, 32, "sha512");
    const computedPbkdf2 = derived.toString("hex");
    if (computedPbkdf2.length === storedHash.length) {
      try {
        if (crypto.timingSafeEqual(Buffer.from(computedPbkdf2), Buffer.from(storedHash))) {
          return true;
        }
      } catch { }
    }
  }

  return false;
}

/**
 * 6. Cryptographic Admin Session Tokens (HMAC-SHA256 Signed)
 * Valid for 24 hours. Contains user role & district scope to enforce RBAC.
 */
export function createAdminToken(user) {
  const payload = {
    id: user.id,
    username: user.username,
    fullName: user.fullName || user.username,
    role: user.role, // "PHQ" or "DISTRICT" or "EXPO_VOLUNTEER"
    districtId: (user.districtId !== undefined && user.districtId !== null)
      ? user.districtId
      : ((user.role === "PHQ" || user.role === "SUPER_ADMIN") ? "ALL" : ""),
    counterId: user.counterId || "",
    counterName: user.counterName || "",
    exp: Date.now() + 24 * 60 * 60 * 1000 // 24 hours
  };
  const b64Payload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", getAppSecret())
    .update(b64Payload)
    .digest("base64url");
  return `${b64Payload}.${signature}`;
}

export function verifyAdminToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [b64Payload, signature] = parts;

  const expectedSig = crypto
    .createHmac("sha256", getAppSecret())
    .update(b64Payload)
    .digest("base64url");

  let verified = false;
  if (signature.length === expectedSig.length) {
    try {
      verified = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig));
    } catch { }
  }

  if (!verified) return null;

  try {
    const payload = JSON.parse(Buffer.from(b64Payload, "base64url").toString("utf8"));
    if (!payload.exp || Date.now() > payload.exp) {
      return null; // Expired
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * 7. Server-Side Mobile OTP Verification Tokens
 * Issues an HMAC token upon successful OTP verification, valid for 15 minutes.
 */
export function createOtpVerificationToken(mobile) {
  const clean = mobile.replace(/\D/g, "");
  const payload = {
    mobile: clean,
    verifiedAt: Date.now(),
    exp: Date.now() + 15 * 60 * 1000 // 15 mins to complete registration
  };
  const b64Payload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", APP_SECRET)
    .update(`OTP:${clean}:${b64Payload}`)
    .digest("base64url");
  return `${b64Payload}.${signature}`;
}

export function verifyOtpVerificationToken(token, expectedMobile) {
  if (!token || typeof token !== "string" || !token.includes(".")) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [b64Payload, signature] = parts;
  const clean = (expectedMobile || "").replace(/\D/g, "");

  const expectedSig = crypto
    .createHmac("sha256", APP_SECRET)
    .update(`OTP:${clean}:${b64Payload}`)
    .digest("base64url");

  if (signature.length !== expectedSig.length) return false;
  try {
    const isValidSig = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig));
    if (!isValidSig) return false;

    const payload = JSON.parse(Buffer.from(b64Payload, "base64url").toString("utf8"));
    if (payload.mobile !== clean) return false;
    if (!payload.exp || Date.now() > payload.exp) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * 7c. Admin / Volunteer Password Reset Tokens (HMAC-SHA256 Signed, 10 min expiry)
 */
export function createPasswordResetToken(user) {
  const payload = {
    purpose: "password_reset",
    id: user.id,
    username: user.username,
    role: user.role,
    mobile: String(user.mobile || "").replace(/\D/g, "").slice(-10),
    exp: Date.now() + 10 * 60 * 1000
  };
  const b64Payload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", getAppSecret())
    .update(`PWRESET:${b64Payload}`)
    .digest("base64url");
  return `${b64Payload}.${signature}`;
}

export function verifyPasswordResetToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [b64Payload, signature] = parts;

  const expectedSig = crypto
    .createHmac("sha256", getAppSecret())
    .update(`PWRESET:${b64Payload}`)
    .digest("base64url");

  if (signature.length !== expectedSig.length) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(b64Payload, "base64url").toString("utf8"));
    if (payload.purpose !== "password_reset" || !payload.id || !payload.exp || Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * 7b. Server-Side Expo Kit Handover Verification Tokens
 * Cryptographically certifies that a runner's kit handover was authenticated
 * via Runner Mobile OTP. Valid for 20 minutes to finalize kit/RFID issuance.
 */
export function createHandoverVerificationToken(bibNumber) {
  const clean = (bibNumber || "").trim().toUpperCase();
  const payload = {
    bib: clean,
    verifiedAt: Date.now(),
    exp: Date.now() + 20 * 60 * 1000
  };
  const b64Payload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", APP_SECRET)
    .update(`HANDOVER:${clean}:${b64Payload}`)
    .digest("base64url");
  return `${b64Payload}.${signature}`;
}

export function verifyHandoverVerificationToken(token, expectedBib) {
  if (!token || typeof token !== "string" || !token.includes(".")) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [b64Payload, signature] = parts;
  const clean = (expectedBib || "").trim().toUpperCase();

  const expectedSig = crypto
    .createHmac("sha256", APP_SECRET)
    .update(`HANDOVER:${clean}:${b64Payload}`)
    .digest("base64url");

  if (signature.length !== expectedSig.length) return false;
  try {
    const isValidSig = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig));
    if (!isValidSig) return false;

    const payload = JSON.parse(Buffer.from(b64Payload, "base64url").toString("utf8"));
    if (payload.bib !== clean) return false;
    if (!payload.exp || Date.now() > payload.exp) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * 8. In-Memory OTP Store & Lifecycle Manager
 */
class OtpManager {
  constructor(maxEntries = 10000) {
    this.store = new Map(); // mobile -> { code, exp, attempts, sentAt, generationId }
    this.maxEntries = maxEntries;
  }

  _pruneExpired(now = Date.now()) {
    for (const [k, v] of this.store.entries()) {
      if (!v || now > v.exp) {
        this.store.delete(k);
      }
    }
  }

  sendOtp(mobile) {
    const clean = mobile.replace(/\D/g, "");
    const now = Date.now();
    const existing = this.store.get(clean);

    // If an OTP was already generated and is still valid within cooldown, reuse active code
    if (existing && now < existing.exp && (now - existing.sentAt < 45000)) {
      return {
        success: true,
        code: existing.code,
        expiresIn: Math.ceil((existing.exp - now) / 1000),
        sentAt: existing.sentAt,
        exp: existing.exp,
        generationId: existing.generationId,
        alreadyActive: true
      };
    }

    if (!existing && this.store.size >= this.maxEntries) {
      this._pruneExpired(now);
      if (this.store.size >= this.maxEntries) {
        return {
          success: false,
          message: "OTP सेवा अभी व्यस्त है। कृपया थोड़ी देर बाद पुनः प्रयास करें।"
        };
      }
    }

    // Cryptographically secure 6-digit OTP
    const code = crypto.randomInt(100000, 999999).toString();
    const exp = now + 5 * 60 * 1000; // 5 min expiry
    const generationId = `${now}${crypto.randomInt(100, 1000)}`;
    this.store.set(clean, {
      code,
      exp,
      attempts: 0,
      sentAt: now,
      generationId
    });

    return {
      success: true,
      code, // Available for SMS gateway dispatch
      expiresIn: 300,
      sentAt: now,
      exp,
      generationId
    };
  }

  verifyOtp(mobile, enteredCode) {
    const clean = mobile.replace(/\D/g, "");
    const record = this.store.get(clean);
    if (!record) {
      return { success: false, notFound: true, message: "OTP नहीं मिला या समय समाप्त हो चुका है। कृपया नया OTP भेजें।" };
    }

    if (Date.now() > record.exp) {
      this.store.delete(clean);
      return { success: false, expired: true, sentAt: record.sentAt, generationId: record.generationId, message: "OTP की वैधता (5 मिनट) समाप्त हो चुकी है। कृपया पुनः भेजें।" };
    }

    if (record.attempts >= 3) {
      this.store.delete(clean);
      return { success: false, exhausted: true, sentAt: record.sentAt, generationId: record.generationId, message: "3 बार गलत प्रयास किए गए। कृपया नया OTP प्राप्त करें।" };
    }

    const trimmedInput = (enteredCode || "").trim();
    if (record.code !== trimmedInput) {
      record.attempts += 1;
      const exhausted = record.attempts >= 3;
      if (exhausted) {
        this.store.delete(clean);
        return { success: false, exhausted: true, wrongCode: true, sentAt: record.sentAt, generationId: record.generationId, message: "3 बार गलत प्रयास किए गए। कृपया नया OTP प्राप्त करें।" };
      }
      return { success: false, wrongCode: true, sentAt: record.sentAt, generationId: record.generationId, message: `अमान्य OTP कोड! शेष प्रयास: ${3 - record.attempts}` };
    }

    // Successfully verified!
    this.store.delete(clean);
    const token = createOtpVerificationToken(clean);
    return { success: true, sentAt: record.sentAt, generationId: record.generationId, verificationToken: token };
  }
}

export const otpManager = new OtpManager();

/**
 * 9. In-Memory Leaky Bucket Rate Limiters
 */
export class SlidingRateLimiter {
  constructor(limit = 30, windowMs = 60000, maxTrackedIps = 10000) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxTrackedIps = maxTrackedIps;
    this.hits = new Map();
  }

  _pruneStale(now) {
    for (const [key, list] of this.hits.entries()) {
      const fresh = list.filter(ts => now - ts < this.windowMs);
      if (fresh.length === 0) {
        this.hits.delete(key);
      } else if (fresh.length !== list.length) {
        this.hits.set(key, fresh);
      }
    }
  }

  isRateLimited(ip) {
    const now = Date.now();
    const isTracked = this.hits.has(ip);
    if (!isTracked && this.hits.size >= this.maxTrackedIps) {
      this._pruneStale(now);
      if (this.hits.size >= this.maxTrackedIps) {
        return true;
      }
    }

    const timestamps = this.hits.get(ip) || [];
    const validTimestamps = timestamps.filter(ts => now - ts < this.windowMs);

    if (validTimestamps.length >= this.limit) {
      this.hits.set(ip, validTimestamps);
      return true;
    }

    validTimestamps.push(now);
    this.hits.set(ip, validTimestamps);
    return false;
  }
}

export const registrationLimiter = new SlidingRateLimiter(20, 60000); // 20 regs/min per IP
export const bulkRegistrationLimiter = new SlidingRateLimiter(5, 60000); // 5 bulk uploads/min per IP
export const adminLoginLimiter = new SlidingRateLimiter(5, 60000); // 5 login attempts/min per IP
export const otpRequestLimiter = new SlidingRateLimiter(5, 60000); // 5 OTP sends/min per IP
export const passSearchLimiter = new SlidingRateLimiter(40, 60000); // 40 searches/min per IP
export const dispatchLimiter = new SlidingRateLimiter(5, 600000); // 5 SMS certificate dispatches/10min per IP
export const captchaLimiter = new SlidingRateLimiter(30, 60000); // 30 captcha generations/min per IP
export const adminApiLimiter = new SlidingRateLimiter(60, 60000); // 60 admin/leaderboard API calls/min per IP

/**
 * Strict bounded integer query parameter parser (prevents Integer Overflow & DoS via huge limits)
 */
export function parseBoundedIntParam(rawValue, { defaultValue, min = 0, max = 500, name = "parameter" }) {
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === "") {
    return { valid: true, value: defaultValue };
  }
  const str = String(rawValue).trim();
  if (!/^\d{1,10}$/.test(str)) {
    return { valid: false, error: `अमान्य '${name}' मान। कृपया ${min} से ${max} के बीच पूर्णांक दर्ज करें।` };
  }
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    return { valid: false, error: `'${name}' मान ${min} से ${max} के बीच होना आवश्यक है।` };
  }
  return { valid: true, value: num };
}

/**
 * 9b. Offline In-House SVG CAPTCHA (HMAC-SHA256 Signed, One-Time Use, CSP-Safe)
 */
const CAPTCHA_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CAPTCHA_COLORS = ["#0a1c3d", "#1e3a8a", "#991b1b", "#0f172a", "#1d4ed8"];
const usedCaptchaNonces = new Map(); // nonce -> exp

export function createSvgCaptcha() {
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += CAPTCHA_ALPHABET[crypto.randomInt(0, CAPTCHA_ALPHABET.length)];
  }

  // Build distorted SVG (zero external fonts or scripts)
  const lines = [];
  for (let i = 0; i < 4; i++) {
    const x1 = crypto.randomInt(0, 30);
    const y1 = crypto.randomInt(4, 44);
    const x2 = crypto.randomInt(130, 160);
    const y2 = crypto.randomInt(4, 44);
    const stroke = i % 2 === 0 ? "#cbd5e1" : "#94a3b8";
    lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="1.4" stroke-dasharray="3,2" />`);
  }

  const dots = [];
  for (let i = 0; i < 16; i++) {
    const cx = crypto.randomInt(6, 154);
    const cy = crypto.randomInt(6, 42);
    dots.push(`<circle cx="${cx}" cy="${cy}" r="1.1" fill="#94a3b8" opacity="0.65" />`);
  }

  const chars = code.split("").map((ch, idx) => {
    const x = 18 + idx * 28 + crypto.randomInt(-2, 3);
    const y = 32 + crypto.randomInt(-3, 4);
    const rot = crypto.randomInt(-14, 15);
    const color = CAPTCHA_COLORS[crypto.randomInt(0, CAPTCHA_COLORS.length)];
    return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="monospace, sans-serif" font-size="25" font-weight="900" fill="${color}">${ch}</text>`;
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="48" viewBox="0 0 160 48"><rect width="160" height="48" rx="6" fill="#f1f5f9"/>${lines.join("")}${dots.join("")}${chars.join("")}</svg>`;
  const svgDataUri = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;

  const nonce = crypto.randomBytes(8).toString("hex");
  const exp = Date.now() + 5 * 60 * 1000;
  const answerHash = crypto.createHash("sha256").update(`${code}:${nonce}`).digest("hex");
  const payloadB64 = Buffer.from(JSON.stringify({ n: nonce, h: answerHash, exp }), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getAppSecret()).update(payloadB64).digest("base64url");

  return {
    captchaToken: `${payloadB64}.${sig}`,
    svgDataUri,
    expiresIn: 300
  };
}

export function verifySvgCaptcha(captchaToken, userInput) {
  const cleanInput = String(userInput || "").trim().toUpperCase();
  if (!captchaToken || typeof captchaToken !== "string" || !cleanInput) {
    return { valid: false, error: "कृपया सुरक्षा कैप्चा (CAPTCHA) दर्ज करें।" };
  }

  const dotIdx = captchaToken.indexOf(".");
  if (dotIdx <= 0) {
    return { valid: false, error: "अमान्य सुरक्षा कैप्चा टोकन। कृपया नया कैप्चा लोड करें।" };
  }

  const payloadB64 = captchaToken.slice(0, dotIdx);
  const sig = captchaToken.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac("sha256", getAppSecret()).update(payloadB64).digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expSigBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expSigBuf.length || !crypto.timingSafeEqual(sigBuf, expSigBuf)) {
    return { valid: false, error: "अमान्य सुरक्षा कैप्चा टोकन। कृपया नया कैप्चा लोड करें।" };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return { valid: false, error: "अमान्य सुरक्षा कैप्चा टोकन। कृपया नया कैप्चा लोड करें।" };
  }

  const now = Date.now();
  if (!payload?.n || !payload?.h || !payload?.exp || now > Number(payload.exp)) {
    return { valid: false, error: "कैप्चा की समय-सीमा समाप्त हो गई है। कृपया नया कैप्चा लोड करें।" };
  }

  if (usedCaptchaNonces.size > 1000) {
    for (const [k, exp] of usedCaptchaNonces.entries()) {
      if (now > exp) usedCaptchaNonces.delete(k);
    }
  }

  if (usedCaptchaNonces.has(payload.n)) {
    return { valid: false, error: "यह कैप्चा पहले ही उपयोग हो चुका है। कृपया नया कैप्चा लोड करें।" };
  }
  // Consume immediately (one-time use) to prevent brute-force against a single token
  usedCaptchaNonces.set(payload.n, Number(payload.exp));

  const candidateHash = crypto.createHash("sha256").update(`${cleanInput}:${payload.n}`).digest("hex");
  const candBuf = Buffer.from(candidateHash);
  const hashBuf = Buffer.from(String(payload.h));
  if (candBuf.length !== hashBuf.length || !crypto.timingSafeEqual(candBuf, hashBuf)) {
    return { valid: false, error: "अमान्य सुरक्षा कैप्चा! कृपया चित्र में दिख रहे सही अक्षर दर्ज करें।" };
  }

  return { valid: true };
}

/**
 * 10. CSV Injection Prevention
 * Protects Excel from Formula Injection by prefixing '=, +, -, @' with a single quote
 */
export function sanitizeCsvCell(cell) {
  if (cell == null) return "";
  let str = String(cell).replace(/"/g, '""');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return `"${str}"`;
}

/**
 * 11. RFC-compliant Accept-Encoding Negotiator (br / gzip / identity)
 * Parses complete tokens and q-values, honors q=0 exclusions and '*' wildcards,
 * and breaks ties in favor of Brotli ('br').
 */
export function selectResponseEncoding(acceptEncodingHeader, availableEncodings = ["br", "gzip"]) {
  if (!acceptEncodingHeader || typeof acceptEncodingHeader !== "string") {
    return null;
  }

  const qMap = new Map();
  for (const rawItem of acceptEncodingHeader.split(",")) {
    const trimmed = rawItem.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(";");
    const token = parts[0].trim().toLowerCase();
    if (!token) continue;

    let q = 1.0;
    let invalidQ = false;
    for (let i = 1; i < parts.length; i++) {
      const param = parts[i].trim();
      const eqIdx = param.indexOf("=");
      if (eqIdx !== -1 && param.slice(0, eqIdx).trim().toLowerCase() === "q") {
        const rawQ = param.slice(eqIdx + 1).trim();
        if (!/^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(rawQ)) {
          invalidQ = true;
        } else {
          q = Number(rawQ);
        }
        break;
      }
    }
    if (!invalidQ) {
      qMap.set(token, q);
    }
  }

  const hasWildcard = qMap.has("*");
  const wildcardQ = hasWildcard ? qMap.get("*") : 0;
  let bestEnc = null;
  let bestQ = 0;

  for (const enc of availableEncodings) {
    const q = qMap.has(enc) ? qMap.get(enc) : wildcardQ;
    if (q > 0 && q > bestQ) {
      bestQ = q;
      bestEnc = enc;
    }
  }

  const identityQ = qMap.has("identity")
    ? qMap.get("identity")
    : (hasWildcard ? wildcardQ : null);

  if (identityQ !== null && identityQ > bestQ) {
    return null;
  }

  if (!bestEnc && identityQ === 0) {
    return false;
  }

  return bestEnc;
}
