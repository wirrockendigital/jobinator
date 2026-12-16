// RFC 6238 (SHA-1, 30 s, 6 digits) and base32, on node:crypto.
import { createHmac, randomBytes } from 'node:crypto';

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(buf) {
  const bits = [...buf].map((b) => b.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g).map((c) => ABC[parseInt(c.padEnd(5, '0'), 2)]).join('');
}

export function unbase32(str) {
  const bits = [...str].map((c) => ABC.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export const newSecret = () => base32(randomBytes(20));
export const stepAt = (ms) => Math.floor(ms / 30000);

export function totp(secret, step, digits = 6) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', unbase32(secret)).update(counter).digest();
  const code = mac.readUInt32BE(mac[19] & 0xf) & 0x7fffffff;
  return String(code % 10 ** digits).padStart(digits, '0');
}

/** Returns the matching time step (±1, only after `lastStep`, so a code works once) or null. */
export function verifyTotp(secret, code, ms, lastStep = 0) {
  const now = stepAt(ms);
  for (const step of [now - 1, now, now + 1]) if (step > lastStep && totp(secret, step) === code) return step;
  return null;
}
