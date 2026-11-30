// Thin fetch wrapper. Same origin only. No credentials, no cookies, no custom auth headers: the server refuses them.
// (The one extra header, x-arm-token, is the Real arming token from lib/arm.js; installArmFetch adds it to every /api/ request.)
// A POST body is JSON, the only body type the server accepts.

import { setArmToken } from "./arm.js";

async function call(path, method = "GET", body) {
  const init = { method, headers: { Accept: "application/json" }, credentials: "same-origin" };
  if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
  const res = await fetch(path, init);
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const err = new Error(data?.message || data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.error;
    throw err;
  }
  return data;
}

export const getInfo = () => call("/api/info");
export const getMode = () => call("/api/info");
// Real answers with armToken, kept for this tab only; Mock drops it. A refused Real (409) leaves the old token to the server to disarm.
export const postMode = async (source) => {
  const out = await call("/api/mode", "POST", { source });
  setArmToken(source === "real" ? out?.armToken : null);
  return out;
};
export const getHealth = () => call("/api/health");
export const getDiagram = (name) => call(`/api/diagrams/${encodeURIComponent(name)}`);
export const getScenarios = () => call("/api/scenarios");
export const runScenario = (id, hold = false) => call(`/api/scenarios/${encodeURIComponent(id)}/run`, "POST", { hold });
export const getCalls = () => call("/api/calls?limit=200");
export const getCall = (id) => call(`/api/calls/${encodeURIComponent(id)}`);
export const decide = (id, decision, approvalCode) => call(`/api/calls/${encodeURIComponent(id)}/decision`, "POST", { decision, approvalCode });
export const retryCall = (id) => call(`/api/calls/${encodeURIComponent(id)}/retry`, "POST");
export const getAudit = () => call("/api/audit?limit=500");
export const verifyAudit = () => call("/api/audit/verify");
export const postReset = () => call("/api/reset", "POST");
// Rule 27: the record of one run in the server's current mode (the run named by runId, else the newest), and the cheap answer that says when it changes.
const runQuery = (runId) => (runId ? `?runId=${encodeURIComponent(runId)}` : "");
export const getRunObservability = (runId) => call(`/api/run-observability${runQuery(runId)}`);
export const getRunHead = (runId) => call(`/api/run-observability/head${runQuery(runId)}`);
