/**
 * Rajasthan Police Marathon 2027 - Centralized Frontend API Service
 * Handles registration, live tracking, certificate verification, OTP, and admin portal.
 */

const API_BASE = "/api";

function getAdminAuthHeaders() {
  const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Safe fetch wrapper with automatic exponential backoff retry for transient mobile network hiccups.
 * Retries up to 2 times on network errors before bubbling up.
 */
async function fetchWithRetry(url, options = {}, maxRetries = 2, delayMs = 600) {
  const reqMethod = options?.method || (typeof Request !== "undefined" && url instanceof Request ? url.method : "GET");
  const method = String(reqMethod || "GET").toUpperCase();
  const effectiveMaxRetries = (method === "GET" || method === "HEAD") ? maxRetries : 0;
  let lastError;
  for (let attempt = 0; attempt <= effectiveMaxRetries; attempt++) {
    try {
      return await fetch(url, options);
    } catch (networkErr) {
      lastError = networkErr;
      if (attempt < effectiveMaxRetries) {
        await new Promise(res => setTimeout(res, delayMs * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export async function apiGetCaptcha() {
  try {
    const res = await fetchWithRetry(`${API_BASE}/captcha`, {
      method: "GET",
      cache: "no-store"
    });
    return await res.json();
  } catch (err) {
    console.error("apiGetCaptcha error:", err);
    return { success: false, error: "कैप्चा लोड करने में त्रुटि हुई।" };
  }
}

export async function apiSendOtp(mobile, captchaToken = "", captchaText = "") {
  try {
    const res = await fetchWithRetry(`${API_BASE}/otp/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobile, captchaToken, captchaText })
    });
    return await res.json();
  } catch (err) {
    console.error("apiSendOtp error:", err);
    return { success: false, error: "OTP सर्वर से कनेक्ट नहीं हो सका।" };
  }
}

export async function apiVerifyOtp(mobile, otp) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/otp/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobile, otp })
    });
    return await res.json();
  } catch (err) {
    console.error("apiVerifyOtp error:", err);
    return { success: false, error: "OTP सत्यापन में त्रुटि हुई।" };
  }
}

export async function apiRegister(payload) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    return data;
  } catch (err) {
    console.error("apiRegister error:", err);
    return { success: false, error: "सर्वर से कनेक्ट करने में असमर्थ। कृपया पुनः प्रयास करें।" };
  }
}

export async function apiTrackRunner(query) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/tracker?q=${encodeURIComponent(query)}`);
    return await res.json();
  } catch (err) {
    console.error("apiTrackRunner error:", err);
    return { success: false, error: "ट्रैकिंग डेटा लोड करने में असमर्थ।" };
  }
}

export async function apiSearchPass(query) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/pass/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query })
    });
    return await res.json();
  } catch (err) {
    console.error("apiSearchPass error:", err);
    return { success: false, error: "ई-पास सर्वर से कनेक्ट नहीं हो सका।" };
  }
}

export async function apiSendPassOtp(passId, query, captchaToken = "", captchaText = "") {
  try {
    const res = await fetchWithRetry(`${API_BASE}/pass/send-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passId, query, captchaToken, captchaText })
    });
    return await res.json();
  } catch (err) {
    console.error("apiSendPassOtp error:", err);
    return { success: false, error: "OTP प्रेषित करने में त्रुटि हुई।" };
  }
}

export async function apiVerifyPassOtp(passId, query, otp) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/pass/verify-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passId, query, otp })
    });
    return await res.json();
  } catch (err) {
    console.error("apiVerifyPassOtp error:", err);
    return { success: false, error: "OTP सत्यापन में त्रुटि हुई।" };
  }
}

export async function apiSimulateScan(scanData) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/tracking/scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(scanData)
    });
    return await res.json();
  } catch (err) {
    console.error("apiSimulateScan error:", err);
    return { success: false, error: "स्कैन रिकॉर्ड करने में त्रुटि।" };
  }
}

export async function apiVerifyCertificate(certId) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/certificates/verify?id=${encodeURIComponent(certId)}`);
    const data = await res.json().catch(() => ({}));
    return { ...data, status: res.status };
  } catch (err) {
    console.error("apiVerifyCertificate error:", err);
    return { success: false, status: 0, error: "प्रमाण पत्र सत्यापन विफल।" };
  }
}

export async function apiDispatchCertificate(payload) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/certificates/dispatch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch (err) {
    console.error("apiDispatchCertificate error:", err);
    return { success: false, error: "प्रमाण पत्र प्रेषण में त्रुटि।" };
  }
}

let cachedLoginPublicKey = null;

async function fetchLoginPublicKey(forceRefresh = false) {
  if (cachedLoginPublicKey && !forceRefresh) return cachedLoginPublicKey;
  if (typeof window === "undefined" || !window.crypto?.subtle) return null;
  const res = await fetchWithRetry(`${API_BASE}/auth/public-key`, { method: "GET" });
  const data = await res.json();
  if (!data?.success || !data?.publicKeyPem) return null;

  const pemBody = data.publicKeyPem
    .replace(/-----BEGIN PUBLIC KEY-----/g, "")
    .replace(/-----END PUBLIC KEY-----/g, "")
    .replace(/\s+/g, "");
  const binaryDer = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  const cryptoKey = await window.crypto.subtle.importKey(
    "spki",
    binaryDer.buffer,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"]
  );
  cachedLoginPublicKey = cryptoKey;
  return cryptoKey;
}

async function encryptPasswordForTransit(plainPassword, forceRefresh = false) {
  if (!plainPassword || typeof window === "undefined" || !window.crypto?.subtle) {
    return null;
  }
  try {
    const publicKey = await fetchLoginPublicKey(forceRefresh);
    if (!publicKey) return null;
    const encoded = new TextEncoder().encode(plainPassword);
    const cipherBuffer = await window.crypto.subtle.encrypt(
      { name: "RSA-OAEP" },
      publicKey,
      encoded
    );
    const bytes = new Uint8Array(cipherBuffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  } catch {
    return null;
  }
}

export async function apiAdminLogin(username, password, captchaToken = "", captchaText = "") {
  try {
    const encryptedPassword = await encryptPasswordForTransit(password);
    const captchaFields = { captchaToken, captchaText };
    const requestPayload = encryptedPassword
      ? { username, encryptedPassword, alg: "RSA-OAEP-256", ...captchaFields }
      : { username, password, ...captchaFields };

    let res = await fetchWithRetry(`${API_BASE}/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestPayload)
    });
    let text = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      console.error("apiAdminLogin response was not JSON:", text);
      return { success: false, error: "सर्वर से कनेक्ट करने में त्रुटि। कृपया पुनः प्रयास करें।" };
    }

    // Auto-retry once if server restarted and rotated RSA keypair
    if (parsed?.refreshKey && encryptedPassword) {
      const freshEncrypted = await encryptPasswordForTransit(password, true);
      if (freshEncrypted) {
        res = await fetchWithRetry(`${API_BASE}/admin/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, encryptedPassword: freshEncrypted, alg: "RSA-OAEP-256", ...captchaFields })
        });
        text = await res.text();
        parsed = JSON.parse(text);
      }
    }
    return parsed;
  } catch (err) {
    console.error("apiAdminLogin network error:", err);
    return { success: false, error: "लॉगिन सर्वर से कनेक्ट नहीं हो सका। कृपया पुनः प्रयास करें।" };
  }
}

export async function apiExpoLogin(operatorNameOrUser, counterIdOrPass, counterName, passcode, captchaToken = "", captchaText = "") {
  let payload = {};
  let rawSecret = "";
  let secretMode = "password";

  if (typeof operatorNameOrUser === "object") {
    payload = { ...operatorNameOrUser };
    rawSecret = payload.passcode || payload.password || "";
    secretMode = payload.passcode ? "passcode" : "password";
  } else if (!counterName && !passcode) {
    // Individual credential login: (username, password)
    rawSecret = counterIdOrPass;
    secretMode = "password";
    payload = { username: operatorNameOrUser, captchaToken, captchaText };
  } else {
    // Counter/Gate selection mode: (operatorName, counterId, counterName, passcode)
    rawSecret = passcode;
    secretMode = "passcode";
    payload = {
      operatorName: operatorNameOrUser,
      counterId: counterIdOrPass,
      counterName: counterName,
      captchaToken,
      captchaText
    };
  }

  try {
    const encryptedSecret = await encryptPasswordForTransit(rawSecret);
    const buildBody = (enc) => {
      if (enc) {
        const clean = { ...payload };
        delete clean.password;
        delete clean.passcode;
        return {
          ...clean,
          [secretMode === "passcode" ? "encryptedPasscode" : "encryptedPassword"]: enc,
          alg: "RSA-OAEP-256"
        };
      }
      return { ...payload, [secretMode]: rawSecret };
    };

    let res = await fetchWithRetry(`${API_BASE}/expo/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildBody(encryptedSecret))
    });
    let text = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      console.error("apiExpoLogin response was not JSON:", text);
      return { success: false, error: "सर्वर से कनेक्ट करने में त्रुटि। कृपया पुनः प्रयास करें।" };
    }

    if (parsed?.refreshKey && encryptedSecret) {
      const freshEncrypted = await encryptPasswordForTransit(rawSecret, true);
      if (freshEncrypted) {
        res = await fetchWithRetry(`${API_BASE}/expo/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildBody(freshEncrypted))
        });
        text = await res.text();
        parsed = JSON.parse(text);
      }
    }
    return parsed;
  } catch (err) {
    console.error("apiExpoLogin network error:", err);
    return { success: false, error: "लॉगिन सर्वर से कनेक्ट नहीं हो सका। कृपया पुनः प्रयास करें।" };
  }
}

export async function apiForgotPasswordSendOtp(identifier, accessType = "phq", captchaToken = "", captchaText = "") {
  try {
    const res = await fetchWithRetry(`${API_BASE}/auth/forgot-password/send-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, accessType, captchaToken, captchaText })
    });
    return await res.json();
  } catch (err) {
    console.error("apiForgotPasswordSendOtp error:", err);
    return { success: false, error: "सर्वर से संपर्क नहीं हो सका। कृपया पुनः प्रयास करें।" };
  }
}

export async function apiForgotPasswordReset(resetToken, otp, newPassword) {
  try {
    const encryptedNewPassword = await encryptPasswordForTransit(newPassword);
    const buildBody = (enc) => (
      enc
        ? { resetToken, otp, encryptedNewPassword: enc, alg: "RSA-OAEP-256" }
        : { resetToken, otp, newPassword }
    );

    let res = await fetchWithRetry(`${API_BASE}/auth/forgot-password/reset`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildBody(encryptedNewPassword))
    });
    let parsed = await res.json();

    if (parsed?.refreshKey && encryptedNewPassword) {
      const freshEnc = await encryptPasswordForTransit(newPassword, true);
      if (freshEnc) {
        res = await fetchWithRetry(`${API_BASE}/auth/forgot-password/reset`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildBody(freshEnc))
        });
        parsed = await res.json();
      }
    }
    return parsed;
  } catch (err) {
    console.error("apiForgotPasswordReset error:", err);
    return { success: false, error: "पासवर्ड रीसेट करने में त्रुटि हुई।" };
  }
}

export async function apiAdminVerifyOtp(tempToken, otp) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/admin/verify-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tempToken, otp })
    });
    return await res.json();
  } catch (err) {
    console.error("apiAdminVerifyOtp network error:", err);
    return { success: false, error: "OTP सत्यापन सर्वर से कनेक्ट नहीं हो सका।" };
  }
}

export async function apiAdminResendOtp(tempToken) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/admin/resend-otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tempToken })
    });
    return await res.json();
  } catch (err) {
    console.error("apiAdminResendOtp network error:", err);
    return { success: false, error: "OTP पुनः प्रेषण सर्वर से कनेक्ट नहीं हो सका।" };
  }
}

export async function apiGetAdminParticipants(filters = {}) {
  try {
    const cleanFilters = {};
    for (const [k, v] of Object.entries(filters || {})) {
      if (v !== undefined && v !== null && v !== "" && v !== "undefined" && v !== "null" && v !== "all" && v !== "ALL") {
        cleanFilters[k] = v;
      }
    }
    const params = new URLSearchParams(cleanFilters);
    const qs = params.toString();
    const url = qs ? `${API_BASE}/admin/participants?${qs}` : `${API_BASE}/admin/participants`;
    const res = await fetchWithRetry(url, {
      headers: getAdminAuthHeaders()
    });
    return await res.json();
  } catch (err) {
    console.error("apiGetAdminParticipants error:", err);
    return { success: false, participants: [], total: 0 };
  }
}

export function apiGetExportUrl(district = "", extraFilters = {}) {
  const params = new URLSearchParams();
  if (district && district !== "all" && district !== "ALL" && district !== "undefined" && district !== "null") {
    params.set("district", district);
  }
  for (const [k, v] of Object.entries(extraFilters || {})) {
    if (v !== undefined && v !== null && v !== "" && v !== "all" && v !== "ALL") {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `${API_BASE}/admin/export?${qs}` : `${API_BASE}/admin/export`;
}

export async function apiGetAdminStats(district = "") {
  try {
    const cleanDist = district && district !== "all" && district !== "ALL" && district !== "undefined" && district !== "null"
      ? encodeURIComponent(district)
      : "";
    const url = cleanDist
      ? `${API_BASE}/admin/stats?district=${cleanDist}`
      : `${API_BASE}/admin/stats`;
    const res = await fetchWithRetry(url, {
      headers: getAdminAuthHeaders()
    });
    return await res.json();
  } catch (err) {
    console.error("apiGetAdminStats error:", err);
    return { success: false, stats: null };
  }
}

export async function apiDistributeKit(payload) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/admin/kit-distribution`, {
      method: "POST",
      headers: getAdminAuthHeaders(),
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch (err) {
    console.error("apiDistributeKit error:", err);
    return { success: false, error: "सर्वर से कनेक्ट नहीं हो सका।" };
  }
}

export async function apiGetLeaderboard(filters = {}) {
  try {
    const params = new URLSearchParams(filters);
    const res = await fetchWithRetry(`${API_BASE}/leaderboard?${params.toString()}`);
    return await res.json();
  } catch (err) {
    console.error("apiGetLeaderboard error:", err);
    return { success: false, leaderboard: [], count: 0 };
  }
}


export async function apiGetVolunteers() {
  try {
    const res = await fetchWithRetry(`${API_BASE}/admin/volunteers`, {
      headers: getAdminAuthHeaders()
    });
    return await res.json();
  } catch (err) {
    console.error("apiGetVolunteers error:", err);
    return { success: false, volunteers: [] };
  }
}

export async function apiCreateVolunteer(data) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/admin/volunteers`, {
      method: "POST",
      headers: getAdminAuthHeaders(),
      body: JSON.stringify(data)
    });
    return await res.json();
  } catch (err) {
    console.error("apiCreateVolunteer error:", err);
    return { success: false, error: "सर्वर से कनेक्ट नहीं हो सका।" };
  }
}

export async function apiUpdateVolunteer(id, data) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/admin/volunteers/update`, {
      method: "POST",
      headers: getAdminAuthHeaders(),
      body: JSON.stringify({ id, ...data })
    });
    return await res.json();
  } catch (err) {
    console.error("apiUpdateVolunteer error:", err);
    return { success: false, error: "सर्वर से कनेक्ट नहीं हो सका।" };
  }
}

export async function apiDeleteVolunteer(id) {
  try {
    const res = await fetchWithRetry(`${API_BASE}/admin/volunteers/delete`, {
      method: "POST",
      headers: getAdminAuthHeaders(),
      body: JSON.stringify({ id })
    });
    return await res.json();
  } catch (err) {
    console.error("apiDeleteVolunteer error:", err);
    return { success: false, error: "सर्वर से कनेक्ट नहीं हो सका।" };
  }
}


export async function apiGetVolunteerScans(counterId = "") {
  try {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
    const url = counterId ? `${API_BASE}/expo/my-scans?counterId=${encodeURIComponent(counterId)}` : `${API_BASE}/expo/my-scans`;
    const res = await fetchWithRetry(url, {
      headers: token ? { "Authorization": `Bearer ${token}` } : {}
    });
    return await res.json();
  } catch (err) {
    console.error("apiGetVolunteerScans error:", err);
    return { success: false, scans: [], stats: null };
  }
}

export async function apiGetCertificateStats(district = "") {
  try {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
    const cleanDist = district && district !== "all" && district !== "ALL" && district !== "undefined" && district !== "null"
      ? encodeURIComponent(district)
      : "";
    const url = cleanDist ? `${API_BASE}/admin/certificates/stats?district=${cleanDist}` : `${API_BASE}/admin/certificates/stats`;
    const res = await fetchWithRetry(url, {
      headers: token ? { "Authorization": `Bearer ${token}` } : {}
    });
    return await res.json();
  } catch (err) {
    console.error("apiGetCertificateStats error:", err);
    return { success: false, error: "प्रमाण पत्र सांख्यिकी प्राप्त करने में त्रुटि।" };
  }
}

export async function apiBatchGenerateCertificates(payload = {}) {
  try {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
    const cleanPayload = { ...payload };
    if (!cleanPayload.districtId || cleanPayload.districtId === "undefined" || cleanPayload.districtId === "null") {
      cleanPayload.districtId = "all";
    }
    const res = await fetchWithRetry(`${API_BASE}/admin/certificates/batch-generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { "Authorization": `Bearer ${token}` } : {})
      },
      body: JSON.stringify(cleanPayload)
    });
    return await res.json();
  } catch (err) {
    console.error("apiBatchGenerateCertificates error:", err);
    return { success: false, error: "प्रमाण पत्र जारी करने में त्रुटि।" };
  }
}

export async function apiGetAuditLogs(limit = 100) {
  try {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
    const res = await fetchWithRetry(`${API_BASE}/admin/audit-logs?limit=${limit}`, {
      headers: {
        ...(token ? { "Authorization": `Bearer ${token}` } : {})
      }
    });
    return await res.json();
  } catch (err) {
    console.error("apiGetAuditLogs error:", err);
    return { success: false, logs: [] };
  }
}

export async function apiSendBroadcast(payload) {
  try {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
    const res = await fetchWithRetry(`${API_BASE}/admin/broadcast`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { "Authorization": `Bearer ${token}` } : {})
      },
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch (err) {
    console.error("apiSendBroadcast error:", err);
    return { success: false, error: "सामूहिक प्रसारण भेजने में त्रुटि हुई।" };
  }
}

export async function apiGetBroadcastHistory() {
  try {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
    const res = await fetchWithRetry(`${API_BASE}/admin/broadcast-history`, {
      headers: {
        ...(token ? { "Authorization": `Bearer ${token}` } : {})
      }
    });
    return await res.json();
  } catch (err) {
    console.error("apiGetBroadcastHistory error:", err);
    return { success: false, logs: [] };
  }
}

export async function apiPreviewDailySmsCsv({ fromDate, toDate, category = "all" } = {}) {
  try {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
    const params = new URLSearchParams({
      preview: "1",
      ...(fromDate ? { fromDate } : {}),
      ...(toDate ? { toDate } : {}),
      ...(category && category !== "all" ? { category } : {})
    });
    const res = await fetchWithRetry(`${API_BASE}/admin/daily-sms-csv?${params.toString()}`, {
      headers: {
        ...(token ? { "Authorization": `Bearer ${token}` } : {})
      }
    });
    return await res.json();
  } catch (err) {
    console.error("apiPreviewDailySmsCsv error:", err);
    return { success: false, uniqueMobiles: 0, totalRegistrations: 0 };
  }
}

export async function apiDownloadDailySmsCsv({ fromDate, toDate, category = "all" } = {}) {
  const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
  const params = new URLSearchParams({
    ...(fromDate ? { fromDate } : {}),
    ...(toDate ? { toDate } : {}),
    ...(category && category !== "all" ? { category } : {})
  });
  const res = await fetch(`${API_BASE}/admin/daily-sms-csv?${params.toString()}`, {
    headers: {
      ...(token ? { "Authorization": `Bearer ${token}` } : {})
    }
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    return { success: false, error: errData.error || `Export failed (HTTP ${res.status})` };
  }
  const blob = await res.blob();
  const disp = res.headers.get("Content-Disposition") || "";
  const match = /filename="([^"]+)"/i.exec(disp);
  const filename = match ? match[1] : `Rajasthan_Police_Marathon_SMS_Mobiles_${fromDate || "daily"}.csv`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { success: true, filename };
}

export async function apiGetPublicAnnouncement() {
  try {
    const res = await fetch(`${API_BASE}/public/announcement`);
    return await res.json();
  } catch (err) {
    console.error("apiGetPublicAnnouncement error:", err);
    return { success: false, announcement: null };
  }
}

export async function apiGetAdminAnnouncement() {
  try {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
    const res = await fetchWithRetry(`${API_BASE}/admin/announcement`, {
      headers: {
        ...(token ? { "Authorization": `Bearer ${token}` } : {})
      }
    });
    return await res.json();
  } catch (err) {
    console.error("apiGetAdminAnnouncement error:", err);
    return { success: false, announcement: null };
  }
}

export async function apiSaveAdminAnnouncement(payload) {
  try {
    const token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("rajpol_admin_token") : null;
    const res = await fetchWithRetry(`${API_BASE}/admin/announcement`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { "Authorization": `Bearer ${token}` } : {})
      },
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch (err) {
    console.error("apiSaveAdminAnnouncement error:", err);
    return { success: false, error: "होम पेज सूचना सेव करने में त्रुटि हुई।" };
  }
}

