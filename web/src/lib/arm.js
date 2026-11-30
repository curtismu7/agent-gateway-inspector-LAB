// The arming token for Real. POST /api/mode {source:"real"} answers with armToken; this tab keeps it in sessionStorage (one tab, one
// arming: a second tab or visitor has no token and stays in Mock) and sends it in x-arm-token on every same-origin /api/ request.
// The token is a random value the server hands out; it is not a credential for the gateway and is never shown or logged.
const KEY = "agi-arm-token";
export const ARM_HEADER = "x-arm-token";
let memory = null; // used when sessionStorage is blocked

export function getArmToken() {
  try { const v = sessionStorage.getItem(KEY); if (v) return v; } catch { /* storage blocked */ }
  return memory;
}
export function setArmToken(token) {
  memory = token || null;
  try { if (token) sessionStorage.setItem(KEY, token); else sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
}

// The vendored gateway card (privilege-check) calls fetch itself and cannot be edited here, so every same-origin /api/ request carries the
// header from one place. Returns a function that puts the previous fetch back.
export function installArmFetch() {
  const base = globalThis.fetch;
  const armed = (input, init) => {
    const token = getArmToken();
    const url = typeof input === "string" ? input : input?.url || "";
    if (!token || !url.startsWith("/api/")) return base(input, init);
    const headers = new Headers(init?.headers || (typeof input === "object" ? input.headers : undefined));
    if (!headers.has(ARM_HEADER)) headers.set(ARM_HEADER, token);
    return base(input, { ...init, headers });
  };
  globalThis.fetch = armed;
  return () => { if (globalThis.fetch === armed) globalThis.fetch = base; };
}
