import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';

/**
 * Phone codes: the six digits an authenticator app shows (TOTP, RFC 6238: SHA-1, 30 seconds), and recovery codes.
 * The secret is stored encrypted (AES-256-GCM, tied to the user), recovery codes only as hashes.
 * The key comes from JWT_SECRET, so a database copy alone cannot make codes. After JWT_SECRET is changed, codes from the
 * phone stop working: people use a recovery code or have the phone code switched off, then set it up again.
 */
const STEP = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const key = Buffer.from(hkdfSync('sha256', env.JWT_SECRET, '', 'wfp phone code', 32));

export function base32(bytes: Buffer) {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(value >>> bits) & 31]; }
    value &= (1 << bits) - 1;
  }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}

export const newSecret = () => randomBytes(20);

export function encrypt(secret: Buffer, userId: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(userId));
  const body = Buffer.concat([c.update(secret), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

/** null when it cannot be read (another JWT_SECRET, or another user's). */
export function decrypt(stored: string, userId: string): Buffer | null {
  try {
    const b = Buffer.from(stored, 'base64');
    const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(userId)).setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]);
  } catch { return null; }
}

export function codeAt(secret: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', secret).update(counter).digest();
  const n = h.readUInt32BE(h[19]! & 15) & 0x7fffffff;
  return String(n % 1_000_000).padStart(6, '0');
}

export const stepOf = (ms: number) => Math.floor(ms / 1000 / STEP);

/** The time step a code belongs to: now, or one either side for a clock that is a little off. Codes up to `after` were used already. */
export function matchCode(secret: Buffer, code: string, after = 0, now = Date.now()): number | null {
  for (const step of [stepOf(now), stepOf(now) - 1, stepOf(now) + 1]) {
    if (step > after && timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code))) return step;
  }
  return null;
}

/** What the QR code says to the authenticator app. */
export const setupLink = (secret: Buffer, issuer: string, account: string) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?${new URLSearchParams({ secret: base32(secret), issuer }).toString().replace(/\+/g, '%20')}`;

// ---- Recovery codes: 8, used once each, like ABCD-EFGH-JKMN (no 0/O, 1/I/L) ----
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const cleanCode = (typed: string) => typed.replace(/[\s-]/g, '').toUpperCase();
export const hashRecovery = (code: string) => createHash('sha256').update(cleanCode(code)).digest('hex');
export function newRecoveryCodes() {
  const codes = Array.from({ length: 8 }, () => Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join('').replace(/(.{4})(?=.)/g, '$1-'));
  return { codes, hashes: codes.map(hashRecovery) };
}
