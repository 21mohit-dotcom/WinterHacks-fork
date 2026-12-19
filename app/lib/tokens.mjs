// Private links. A token looks like `<groupId>.<who>.<secret>` where `who` is
// a participant id or the word `admin`. Only a SHA-256 hash of the secret is
// stored, so a database dump does not hand out anyone's link.
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export const newId = (bytes = 6) => randomBytes(bytes).toString('base64url');
export const newSecret = () => randomBytes(24).toString('base64url');
export const hashSecret = (secret) => createHash('sha256').update(secret).digest('hex');

export const makeToken = (groupId, who, secret) => `${groupId}.${who}.${secret}`;

export function parseToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]{1,64}$/.test(p))) return null;
  const [groupId, who, secret] = parts;
  return { groupId, who, secret };
}

export function secretMatches(secret, storedHash) {
  if (!storedHash) return false;
  const a = Buffer.from(hashSecret(secret), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
