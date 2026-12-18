const ALPHANUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function secureRandomToken(length = 8) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ALPHANUM[bytes[i] % ALPHANUM.length];
  }
  return out;
}

export function secureRandomSixDigit() {
  const arr = new Uint32Array(1);
  globalThis.crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

export function sanitizeRegistrationForStorage(record) {
  if (!record || typeof record !== 'object') return record;
  const {
    otpVerificationToken: _otpToken,
    idNumber: _idNumber,
    idRaw: _idRaw,
    password: _password,
    botTrap: _botTrap,
    ...safeRecord
  } = record;
  return safeRecord;
}
