// Real arming is per tab: the token POST /api/mode hands back lives in this tab's sessionStorage and goes on every /api/ request, the
// vendored gateway card's own fetches included. A tab that never pressed Real has no token and stays in Mock. The server side is tested in server/test.
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App.jsx";
import { ARM_HEADER, getArmToken, installArmFetch, setArmToken } from "../lib/arm.js";
import { postMode } from "../lib/api.js";
import { DIAGRAM_DOCS } from "./fixtures.js";

const json = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const TOKEN = "ab".repeat(32);
let restore = () => {};
afterEach(() => { restore(); vi.restoreAllMocks(); sessionStorage.clear(); setArmToken(null); });

// A server that, like the real one, arms only the token it handed out.
function fakeServer() {
  const seen = [];
  const state = { armedToken: null, seen };
  globalThis.fetch = vi.fn((url, init = {}) => {
    const token = new Headers(init.headers).get(ARM_HEADER);
    const method = init.method || "GET";
    seen.push({ url, method, token });
    const armed = Boolean(token) && token === state.armedToken;
    if (url === "/api/health") return json({ schema: "demo-health/1", state: "ready" });
    if (url === "/api/info") return json({ mode: "mock", source: armed ? "real" : "mock", requested: "mock", modes: ["mock", "live"], live: { available: false, failed: ["live-gateway"], needs: ["x"] }, realAvailable: true, realReason: null });
    if (url === "/api/mode" && method === "POST") {
      if (JSON.parse(init.body).source === "real") { state.armedToken = TOKEN; return json({ source: "real", realAvailable: true, armToken: TOKEN }); }
      if (armed) state.armedToken = null;
      return json({ source: "mock", realAvailable: true });
    }
    if (url === "/api/gateway-check" && method === "POST") return armed ? json({ app: "demo-door", caller: "x", gateway: "http://127.0.0.1:1", listing: { ok: true, tools: [], ms: 1 } }) : json({ error: "real_not_available", realReason: "A gateway is configured; choose Real in the header to arm the check." }, 409);
    if (url === "/api/scenarios") return json({ scenarios: [{ id: "benign", title: "Benign", description: "d", agent: "a", steps: 1 }] });
    if (url.startsWith("/api/calls?")) return json({ calls: [], cursor: 1, epoch: 1 });
    if (url === "/api/audit?limit=500") return json({ entries: [], size: 0, headSeq: 0 });
    const d = url.match(/^\/api\/diagrams\/([a-z-]+)$/);
    if (d) return DIAGRAM_DOCS[d[1]] ? json(DIAGRAM_DOCS[d[1]]) : json({ error: "not_found" }, 404);
    return json({ error: "not_found" }, 404);
  });
  restore = installArmFetch();
  return state;
}

test("the token is kept per tab, sent only on same-origin /api/ requests, and never added when there is none", async () => {
  const base = vi.fn(() => json({}));
  globalThis.fetch = base;
  restore = installArmFetch();
  await fetch("/api/info");
  expect(new Headers(base.mock.calls[0][1]?.headers).has(ARM_HEADER)).toBe(false);
  setArmToken(TOKEN);
  expect(sessionStorage.getItem("agi-arm-token")).toBe(TOKEN);
  await fetch("/api/gateway-check", { method: "POST", headers: { "content-type": "application/json" } });
  const sent = new Headers(base.mock.calls[1][1].headers);
  expect(sent.get(ARM_HEADER)).toBe(TOKEN);
  expect(sent.get("content-type")).toBe("application/json");
  await fetch("https://elsewhere.example/api/info");
  await fetch("/health");
  expect(new Headers(base.mock.calls[2][1]?.headers).has(ARM_HEADER)).toBe(false);
  expect(new Headers(base.mock.calls[3][1]?.headers).has(ARM_HEADER)).toBe(false);
  setArmToken(null);
  expect(getArmToken()).toBeNull();
});

test("postMode keeps the token Real hands back and drops it on Mock; blocked storage still works for the page's lifetime", async () => {
  fakeServer();
  await postMode("real");
  expect(getArmToken()).toBe(TOKEN);
  await postMode("mock");
  expect(getArmToken()).toBeNull();
  const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  await postMode("real");
  expect(getArmToken()).toBe(TOKEN);
  blocked.mockRestore();
});

test("the page flow: this tab arms Real and its check works; a second tab (no token) shows Mock and its check is refused", async () => {
  const server = fakeServer();
  const tab1 = render(<App />);
  await screen.findByRole("option", { name: /Benign/ });
  await userEvent.click(screen.getByTestId("mode-modal-ok"));
  await userEvent.selectOptions(screen.getByTestId("mode-select"), "real");
  await waitFor(() => expect(screen.getByTestId("mode-badge")).toHaveTextContent("Mode: Real"));
  expect(sessionStorage.getItem("agi-arm-token")).toBe(TOKEN);
  // the vendored card re-runs on arming and its fetch carries the token
  await waitFor(() => expect(server.seen.some((r) => r.url === "/api/gateway-check" && r.token === TOKEN)).toBe(true));
  await waitFor(() => expect(screen.getByTestId("privilege-check")).toHaveTextContent(/tool/i));
  tab1.unmount();

  sessionStorage.clear(); setArmToken(null); // a second tab: its own sessionStorage is empty
  server.seen.length = 0;
  render(<App />);
  await screen.findByRole("option", { name: /Benign/ });
  await waitFor(() => expect(screen.getByTestId("mode-badge")).toHaveTextContent("Mode: Mock"));
  await waitFor(() => expect(server.seen.some((r) => r.url === "/api/gateway-check")).toBe(true));
  expect(server.seen.filter((r) => r.url === "/api/gateway-check").every((r) => r.token === null)).toBe(true);
  await waitFor(() => expect(screen.getByTestId("privilege-check")).toHaveTextContent(/choose Real in the header to arm the check/));
}, 20000);
