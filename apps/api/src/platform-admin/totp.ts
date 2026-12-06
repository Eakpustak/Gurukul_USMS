import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** Authenticator codes (RFC 6238 TOTP: HMAC-SHA1, 30-second steps, 6 digits). No dependency. */

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('not base32');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new secret: 20 random bytes, base32 (what authenticator apps take). */
export const newTotpSecret = () => base32Encode(randomBytes(20));

/** The 6-digit code for a step (RFC 4226 dynamic truncation). */
export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const off = h[h.length - 1]! & 15;
  const n = (h.readUInt32BE(off) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, '0');
}

export const stepAt = (ms: number) => Math.floor(ms / 1000 / STEP);

/**
 * The step a code matches (now, or one step either side for clock drift), or null. A step at
 * or before `lastStep` is refused so a code can't be used twice.
 */
export function verifyTotp(
  secret: string,
  code: string,
  lastStep: number | null,
  now = Date.now(),
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const at = stepAt(now);
  for (const step of [at, at - 1, at + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    const want = Buffer.from(totpCode(secret, step));
    if (timingSafeEqual(want, Buffer.from(code))) return step;
  }
  return null;
}

/** otpauth:// link that authenticator apps read (also shown as a QR code by apps that scan). */
export const totpUri = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`EakPustak Platform:${email}`)}?secret=${secret}&issuer=${encodeURIComponent('EakPustak Platform')}&algorithm=SHA1&digits=6&period=30`;
