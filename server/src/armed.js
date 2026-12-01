// Who has armed Real (the gateway check). Arming is per client: POST /api/mode {source:'real'} mints a random token and the page sends it back
// in the x-arm-token header. The server keeps only a hash of each token, in memory, with the door that arming built. A request without a
// currently armed token is simply not armed, so one visitor arming Real never arms it for another.
// Arming persists while it is used: each request that carries a valid token pushes its expiry out (idle ttl), and choosing Mock removes it.
import crypto from 'node:crypto';

export const ARM_HEADER = 'x-arm-token';
export const ARM_TTL_MS = 10 * 60 * 1000; // idle time after which an armed client falls back to Mock
export const ARM_MAX = 50; // armed clients kept; arming past the cap drops the longest-idle one (it falls back to Mock). Any loopback client that can arm (a configured gateway is needed) can use this to push another tab out: the effect is a fall back to Mock only (README, "The 50-token cap")
const TOKEN_RE = /^[0-9a-f]{64}$/;
const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');

export function createArmed({ ttlMs = ARM_TTL_MS, max = ARM_MAX, now = Date.now } = {}) {
  const armed = new Map(); // hash -> { door, expires }; Map order is least- to most-recently used
  const key = (token) => (typeof token === 'string' && TOKEN_RE.test(token) ? hash(token) : null);
  const sweep = () => { for (const [k, v] of armed) if (v.expires <= now()) armed.delete(k); };
  return {
    // Arm a client with `door`; returns the token the page must send. `old` (the client's previous token, if any) is dropped.
    arm(door, old) {
      this.disarm(old);
      sweep();
      while (armed.size >= max) armed.delete(armed.keys().next().value);
      const token = crypto.randomBytes(32).toString('hex');
      armed.set(hash(token), { door, expires: now() + ttlMs });
      return token;
    },
    // The door this token is armed with, or null. A hit renews the idle expiry.
    door(token) {
      const k = key(token);
      const e = k && armed.get(k);
      if (!e) return null;
      if (e.expires <= now()) { armed.delete(k); return null; }
      armed.delete(k);
      e.expires = now() + ttlMs;
      armed.set(k, e);
      return e.door;
    },
    disarm(token) { const k = key(token); if (k) armed.delete(k); },
    get size() { sweep(); return armed.size; },
  };
}
