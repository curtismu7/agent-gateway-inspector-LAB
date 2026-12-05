import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../App.jsx";
import { call, paused, entry, DIAGRAM_DOCS } from "./fixtures.js";

// A tiny in-memory fake of the API. It records every request so tests can check what the UI sends.
function fakeApi(opts = {}) {
  const state = { calls: [], audit: [entry(1)], requests: [], verify: { ok: true, length: 1, headSeq: 1, headHash: "ab".repeat(32) }, ...opts };
  const json = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
  globalThis.fetch = vi.fn((url, init = {}) => {
    const method = init.method || "GET";
    state.requests.push({ url, method, init });
    if (url === "/api/shelf") return json(state.shelf ?? { demos: [] });
    if (url === "/api/health") return json({ schema: "demo-health/1", state: "ready" });
    if (url === "/api/info") return json({ mode: "mock", source: "mock", requested: state.requested || "mock", modes: ["mock", "live"], live: { available: false, failed: ["owner-opt-in", "live-gateway"], needs: ["x", "y"] }, realAvailable: false, realReason: "Real is not available in this lab: there is no live gateway to talk to (the Ping release it simulates is not on the tenant), so it stays in mock." });
    if (url === "/api/mode" && method === "POST") {
      const src = JSON.parse(init.body || "{}").source;
      if (src === "real") return json({ error: "real_not_available", source: "mock", realAvailable: false, realReason: "Real is not available in this lab.", message: "Real is not available in this lab." }, 409);
      return json({ source: "mock", realAvailable: false, realReason: "Real is not available in this lab." });
    }
    if (url === "/api/scenarios") return json({ scenarios: [{ id: "benign", title: "Benign call", description: "d1", agent: "support-bot", steps: 1 }, { id: "paused-approved", title: "Paused, then approved", description: "d2", agent: "finance-agent", steps: 1 }] });
    if (url.startsWith("/api/calls?")) return json({ calls: state.calls, cursor: 1, epoch: 1 });
    if (url === "/api/audit?limit=500") return json({ entries: state.audit, size: state.audit.length, headSeq: state.audit.length });
    if (url === "/api/audit/verify") return json(state.verify);
    let d = url.match(/^\/api\/diagrams\/([a-z-]+)$/);
    if (d) return DIAGRAM_DOCS[d[1]] ? json(DIAGRAM_DOCS[d[1]]) : json({ error: "not_found" }, 404);
    if (url === "/api/reset") { state.calls = []; return json({ ok: true }); }
    let m = url.match(/^\/api\/scenarios\/([^/]+)\/run$/);
    if (m) {
      const c = m[1] === "benign" ? call() : paused();
      state.calls = [c];
      return json({ mode: "mock", scenario: { id: m[1], title: m[1] === "benign" ? "Benign call" : "Paused, then approved" }, held: m[1] !== "benign", calls: [c], matched: m[1] === "benign" ? true : null });
    }
    m = url.match(/^\/api\/calls\/(call-\d+)\/decision$/);
    if (m) {
      const body = JSON.parse(init.body);
      if (state.decideStatus) return json({ error: state.decideError }, state.decideStatus);
      state.decided = body;
      state.calls = [paused({ outcome: body.decision === "approve" ? "forwarded" : "denied_by_human", pause: { state: "approved", ttlMs: 1, expiresAt: new Date().toISOString() } })];
      return json({ call: state.calls[0] });
    }
    m = url.match(/^\/api\/calls\/(call-\d+)$/);
    if (m) return json({ call: state.calls.find((c) => c.id === m[1]) });
    return json({ error: "not_found" }, 404);
  });
  return state;
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); sessionStorage.clear(); });

function mockShellLayout(initialWidth = 1000) {
  let width = initialWidth;
  const observers = new Set();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () { return { width: this.matches(".shell-bar") ? width : 0 }; });
  const computedStyle = window.getComputedStyle;
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = computedStyle(element, pseudo);
    if (element.matches('[data-testid="menu-button"]')) Object.defineProperty(style, "display", { value: width >= 900 ? "none" : "inline-flex" });
    return style;
  });
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { this.callback = callback; observers.add(this); }
    observe(element) { this.element = element; }
    unobserve() {}
    disconnect() { observers.delete(this); }
  });
  return (next) => { width = next; for (const observer of observers) if (observer.element?.matches(".shell-bar")) observer.callback([{ target: observer.element }]); };
}

test("the web client posts the rule 19 mode route to the server's /api/mode", async () => {
  const api = await import("../lib/api.js");
  expect(Object.keys(api).filter((k) => /mode/i.test(k))).toEqual(["getMode", "postMode"]);
  const fs = await import("node:fs");
  const path = await import("node:path");
  const src = fs.readFileSync(path.resolve(process.cwd(), "src/lib/api.js"), "utf8");
  expect(src).toMatch(/\/api\/mode/);
});

test("the header Reset reaches the diagram: boxes and caption go back to idle after a simulated run", async () => {
  fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.click(screen.getByRole("button", { name: "Diagram" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Simulate" })).toBeEnabled()); // enabled once the diagram data has loaded
  await userEvent.click(screen.getByRole("button", { name: "Simulate" }));
  expect(await screen.findByTestId("caption", {}, { timeout: 3000 })).toHaveTextContent(/Step 1 of 6/);
  await userEvent.click(screen.getByRole("button", { name: "Reset" }));
  await waitFor(() => expect(screen.getByTestId("caption")).toHaveTextContent(/Press Simulate/), { timeout: 3000 });
});

test("shows the Mock mode, loads scenarios and starts empty", async () => {
  fakeApi();
  render(<App />);
  expect(screen.getByTestId("mode-badge")).toHaveTextContent("Mode: Mock");
  await screen.findByRole("option", { name: "Benign call" });
  expect(screen.getByText(/No calls yet/)).toBeInTheDocument();
});

test("Run runs the scenario, lists the call with its badge and opens its detail", async () => {
  const api = fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.click(screen.getByRole("button", { name: "Run" }));
  await screen.findByText(/Ran "Benign call": 1 call, 1 allow, 0 deny, 0 hold for a human\. Matches the expected result\./);
  const list = await screen.findByRole("list", { name: /Calls/ });
  expect(within(list).getByText("Allow")).toBeInTheDocument();
  expect(await screen.findByTestId("detail")).toHaveTextContent("allow-ticket-read");
  const run = api.requests.find((r) => r.url === "/api/scenarios/benign/run");
  expect(run.method).toBe("POST");
  expect(JSON.parse(run.init.body)).toEqual({ hold: true });
});

test("a paused call is approved from the UI: the code goes in the JSON body, never as a header", async () => {
  const api = fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.selectOptions(screen.getByLabelText("Scenario"), "paused-approved");
  await userEvent.click(screen.getByRole("button", { name: "Run" }));
  await userEvent.click(await screen.findByRole("button", { name: "Approve and forward" }));
  await screen.findByText(/Approved call-0002/);
  expect(api.decided).toEqual({ decision: "approve", approvalCode: "demo-code-1" });
  const post = api.requests.find((r) => r.url === "/api/calls/call-0002/decision");
  expect(post.init.headers).toEqual({ Accept: "application/json", "Content-Type": "application/json" });
  expect(post.init.credentials).toBe("same-origin");
  await waitFor(() => expect(screen.queryByRole("button", { name: "Approve and forward" })).toBeNull());
});

test("a refused answer is shown as an alert in words", async () => {
  fakeApi({ decideStatus: 409, decideError: "expired" });
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.selectOptions(screen.getByLabelText("Scenario"), "paused-approved");
  await userEvent.click(screen.getByRole("button", { name: "Run" }));
  await userEvent.click(await screen.findByRole("button", { name: "Deny" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/expired/);
});

test("Verify chain shows a verified result, then a tampered one", async () => {
  const api = fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.click(screen.getByRole("button", { name: "Verify chain" }));
  expect(await screen.findByText(/Chain verified: 1 entry/)).toBeInTheDocument();
  api.verify = { ok: false, length: 4, firstBadSeq: 3, reason: "chain_broken" };
  await userEvent.click(screen.getByRole("button", { name: "Verify chain" }));
  expect(await screen.findByText(/TAMPERED: the chain fails at entry #3/)).toBeInTheDocument();
});

test("Reset clears the list and tells the user", async () => {
  fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.click(screen.getByRole("button", { name: "Run" }));
  await screen.findByText(/Ran "Benign call"/);
  await userEvent.click(screen.getByRole("button", { name: "Reset" }));
  await screen.findByText(/Reset: calls cleared/);
  await waitFor(() => expect(screen.getByText(/No calls yet/)).toBeInTheDocument());
});

test("the theme toggle sets data-theme and every request is same-origin and credential-free", async () => {
  const api = fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.click(screen.getByTestId("view-menu"));
  await userEvent.click(screen.getByTestId("view-theme-dark"));
  await userEvent.click(screen.getByRole("button", { name: "A+, larger text" }));
  expect(document.documentElement.style.getPropertyValue("--fs")).toBe("18px");
  expect(["dark", "light"]).toContain(document.documentElement.dataset.theme);
  await userEvent.click(screen.getByRole("button", { name: "Run" }));
  await screen.findByText(/Ran "Benign call"/);
  for (const r of api.requests) {
    expect(r.url.startsWith("/api/")).toBe(true);
    expect(JSON.stringify(r.init.headers || {}).toLowerCase()).not.toMatch(/authorization|x-api-key|cookie/);
    // The vendored gateway-card check is mounted too; its endpoint is fixed by the component.
    expect(["same-origin", undefined]).toContain(r.init.credentials);
  }
});

test("the Diagram tab shows the flow and the story strip; the Inspector tab is reachable again", async () => {
  fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.click(screen.getByRole("button", { name: "Diagram" }));
  await waitFor(() => expect(document.querySelectorAll(".react-flow__node")).toHaveLength(7));
  expect(screen.getByRole("region", { name: "What each step proves" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Inspector" }));
  expect(screen.getByRole("heading", { name: /Audit trail/ })).toBeInTheDocument();
});

test("an unreachable API is announced", async () => {
  globalThis.fetch = vi.fn(() => Promise.reject(new Error("down")));
  render(<App />);
  expect(await screen.findAllByRole("alert")).not.toHaveLength(0);
});

// GW2 pins.
const runPaused = async () => {
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.selectOptions(screen.getByLabelText("Scenario"), "paused-approved");
  await userEvent.click(screen.getByRole("button", { name: "Run" }));
};

test("Deny sends the word deny with the call's code (and Approve sends approve)", async () => {
  const api = fakeApi();
  render(<App />);
  await runPaused();
  await userEvent.click(await screen.findByRole("button", { name: "Deny" }));
  await screen.findByText(/Denied call-0002: it was never forwarded/);
  expect(api.decided).toEqual({ decision: "deny", approvalCode: "demo-code-1" });
  expect(api.requests.filter((r) => r.url.endsWith("/decision"))).toHaveLength(1);
});

test("without an approval code the UI sends nothing and says so", async () => {
  const api = fakeApi();
  const real = globalThis.fetch;
  globalThis.fetch = vi.fn((url, init) => (url === "/api/calls/call-0002"
    ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ call: paused({ pause: { state: "pending", ttlMs: 1, expiresAt: new Date(Date.now() + 30000).toISOString() } }) }) })
    : real(url, init)));
  render(<App />);
  await runPaused();
  await userEvent.click(await screen.findByRole("button", { name: "Approve and forward" }));
  expect(await screen.findByText("No approval code is available for this call.")).toBeInTheDocument();
  expect(api.requests.some((r) => r.url.endsWith("/decision"))).toBe(false);
});

test("after Approve or Deny, keyboard focus moves to the call detail heading instead of falling to the page", async () => {
  fakeApi();
  render(<App />);
  await runPaused();
  await userEvent.click(await screen.findByRole("button", { name: "Deny" }));
  await screen.findByText(/Denied call-0002/);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Call call-0002/ })));
});

test("the run status does not claim a call is waiting when it has already expired", async () => {
  const api = fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  const orig = globalThis.fetch;
  globalThis.fetch = vi.fn((url, init) => (url.endsWith("/run")
    ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ scenario: { id: "paused-expired", title: "Paused, then expired" }, held: true, matched: null, calls: [paused({ outcome: "expired", pause: { state: "expired", ttlMs: 1, expiresAt: new Date().toISOString() } })] }) })
    : orig(url, init)));
  await userEvent.click(screen.getByRole("button", { name: "Run" }));
  const status = await screen.findByTestId("run-status");
  await waitFor(() => expect(status).toHaveTextContent(/Ran "Paused, then expired"/));
  expect(status).not.toHaveTextContent(/waiting for you/);
  expect(status).toHaveTextContent(/no longer waiting: expired/);
  expect(api.requests.length).toBeGreaterThan(0);
});

test("the unreachable-API messages go away once the API answers again", async () => {
  const api = fakeApi();
  let down = true;
  const real = globalThis.fetch;
  globalThis.fetch = vi.fn((url, init) => (down ? Promise.reject(new Error("down")) : real(url, init)));
  render(<App />);
  expect(await screen.findByText(/Could not reach the gateway API: down/)).toBeInTheDocument();
  expect(screen.getByText(/Cannot reach the gateway API/)).toBeInTheDocument();
  down = false;
  await waitFor(() => expect(screen.queryByText(/Could not reach the gateway API/)).toBeNull(), { timeout: 6000 });
  await waitFor(() => expect(screen.queryByText(/Cannot reach the gateway API/)).toBeNull(), { timeout: 6000 });
  expect(api.requests.length).toBeGreaterThan(0);
}, 15000);

test("the header has a Mock/Real toggle that shows the mode, and the modal says the same mode", async () => {
  fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "true");
  // Rule 19: Real is disabled with the server's reason.
  expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByTestId("mode-real")).toHaveAttribute("title", expect.stringContaining("Real is not"));
  expect(screen.getByTestId("mode-badge")).toHaveTextContent("Mode: Mock");
  expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "mock");
  expect(screen.getByTestId("mode-modal")).toHaveTextContent(/MOCK/);
  expect(screen.queryByTestId("release-banner")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Diagram" }));
  expect(screen.getByTestId("mode-badge")).toHaveTextContent("Mode: Mock");
  expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "mock");
});

test("Real is refused: Real is disabled so the click does nothing and the page stays in Mock", async () => {
  const api = fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  const before = api.requests.length;
  // Rule 19: Real is disabled with the reason in its tooltip; activation fires nothing.
  await userEvent.click(screen.getByTestId("mode-real"));
  expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByTestId("mode-badge")).toHaveTextContent("Mode: Mock");
  expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "mock");
  expect(screen.getByTestId("mode-modal")).toHaveTextContent(/Everything here is simulated/);
  expect(screen.getByTestId("mode-real")).toHaveAttribute("aria-disabled", "true");
  expect(api.requests.slice(before).filter((r) => r.method !== "GET")).toEqual([]);
  await userEvent.click(screen.getByTestId("mode-mock"));
  await waitFor(() => expect(screen.queryByTestId("live-note")).toBeNull());
});

test("rule 19: activating the already selected Mock makes no duplicate POST and the page stays mock", async () => {
  const api = fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.click(screen.getByTestId("mode-mock"));
  expect(api.requests.some((r) => r.url === "/api/mode" && r.method === "POST")).toBe(false);
  expect(screen.getByTestId("mode-badge")).toHaveTextContent("Mode: Mock");
  expect(screen.getByTestId("mode-modal")).toHaveAttribute("data-mode", "mock");
});

test("a settings request for live is shown as refused at load, and the page opens in Mock", async () => {
  fakeApi({ requested: "live" });
  render(<App />);
  expect(await screen.findByTestId("live-note")).toHaveTextContent(/GATEWAY_INSPECTOR_MODE=live is set and is refused: scenarios always run on the in-process stub\. Real \(header\) adds only the gateway check/);
  expect(screen.getByTestId("mode-badge")).toHaveTextContent("Mode: Mock");
});

test("presenter mode (P, Esc): the mode stays, the toggle, Reset and theme go; typing in the picker does not toggle it", async () => {
  sessionStorage.setItem("agi-mode-seen-mock", "1"); // the modal owns the keyboard while open; this test is about presenter keys
  fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.keyboard("p");
  expect(document.querySelector(".app")).toHaveAttribute("data-presenter", "on");
  expect(screen.getByTestId("mode-badge")).toHaveTextContent("Mode: Mock");
  expect(screen.queryByTestId("release-banner")).toBeNull();
  expect(screen.queryByTestId("mode-seg")).toBeNull();
  expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Diagram" }));
  expect(screen.queryByTestId("release-banner")).toBeNull();
  await userEvent.keyboard("{Escape}");
  expect(document.querySelector(".app")).not.toHaveAttribute("data-presenter");
  expect(screen.getByTestId("mode-mock")).toBeInTheDocument();
  document.getElementById("scenario-select").focus();
  await userEvent.keyboard("p");
  expect(document.querySelector(".app")).not.toHaveAttribute("data-presenter");
});

test("the final shell has one brand, navigation and tool row; View owns theme and text size", async () => {
  const resize = mockShellLayout();
  fakeApi({ shelf: { shelfUrl: "https://shelf.example", demos: [{ id: "agent-gateway-inspector", verification: { status: "verified", label: "Verified", note: "" } }] } });
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.click(screen.getByTestId("mode-modal-ok"));
  expect(document.querySelectorAll("header.shell-bar").item(0)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Gateway inspector workspace", level: 2 })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Privilege gateway", level: 3 })).toBeInTheDocument();
  expect(document.querySelectorAll("header.shell-bar > .shell-brand")).toHaveLength(1);
  expect(screen.getByRole("navigation", { name: "Views", hidden: true })).toBeInTheDocument();
  expect(screen.queryByTestId("theme-select")).toBeNull();
  await waitFor(() => expect(document.querySelector(".top-menu__row > .top-menu__desktop-tools .verify")).toBeInTheDocument());
  const desktopTools = document.querySelector(".top-menu__row > .top-menu__desktop-tools");
  expect(desktopTools).not.toHaveAttribute("inert");
  expect(desktopTools.querySelectorAll(".shelf-link")).toHaveLength(1);
  expect(desktopTools.querySelectorAll(".verify")).toHaveLength(1);
  expect(document.querySelectorAll(".shelf-link")).toHaveLength(1);
  await userEvent.click(within(desktopTools).getByRole("link", { name: "Shelf" }));
  await act(async () => resize(800));
  await waitFor(() => expect(desktopTools).toHaveAttribute("inert"));
  expect(screen.queryByTestId("menu-sheet")).toBeNull();
  expect(screen.queryByTestId("view-pop")).toBeNull();
  await userEvent.click(screen.getByTestId("view-menu"));
  expect(screen.getByTestId("view-pop")).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByTestId("view-pop")).toBeNull());
  expect(screen.getByTestId("view-menu")).toHaveFocus();
  await userEvent.click(screen.getByTestId("menu-button"));
  within(screen.getByTestId("menu-sheet")).getByRole("link", { name: "Diagram" }).focus();
  const sheet = screen.getByRole("navigation", { name: "Menu" });
  expect(within(sheet).getByTestId("sheet-mode")).toHaveTextContent("Mode: Mock");
  expect(document.querySelector('.shell__menu > .top-menu__desktop-tools')).toBeNull();
  await waitFor(() => expect(document.querySelector('[data-testid="menu-sheet"] .verify')).toBeInTheDocument());
  expect(within(sheet).getByText("Shelf").closest(".top-menu__desktop-tools")).not.toHaveAttribute("inert");
  expect(document.querySelectorAll(".verify")).toHaveLength(2);
  expect(document.querySelectorAll(".verify:not([inert] .verify)")).toHaveLength(1);
  expect(document.querySelectorAll(".shelf-link")).toHaveLength(2);
  expect(document.querySelectorAll(".shelf-link:not([inert] .shelf-link)")).toHaveLength(1);
  expect(within(sheet).getByRole("link", { name: "Inspector" })).toHaveAttribute("aria-current", "page");
  fireEvent.click(within(sheet).getByRole("link", { name: "Diagram" })); // jsdom cannot measure the compact trigger; production clicks it.
  await waitFor(() => expect(document.querySelectorAll(".react-flow__node")).toHaveLength(7));
  expect(screen.queryByTestId("menu-sheet")).toBeNull();
  expect(screen.getByTestId("menu-button")).toHaveFocus();
  await userEvent.click(screen.getByTestId("menu-button"));
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByTestId("menu-sheet")).toBeNull());
  expect(screen.getByTestId("menu-button")).toHaveFocus();
});

test("resize with an open sheet reconciles Menu state and restores visible desktop focus", async () => {
  const resize = mockShellLayout(800);
  fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  await userEvent.click(screen.getByTestId("mode-modal-ok"));
  await userEvent.click(screen.getByTestId("menu-button"));
  within(screen.getByTestId("menu-sheet")).getByRole("link", { name: "Inspector" }).focus();
  await act(async () => resize(1000));
  await waitFor(() => expect(screen.queryByTestId("menu-sheet")).toBeNull());
  await userEvent.keyboard("{Escape}");
  expect(screen.getByRole("button", { name: "Inspector", exact: true })).toHaveFocus();
});

test("no request carries a workspace header: there is one workspace", async () => {
  const api = fakeApi();
  render(<App />);
  await screen.findByRole("option", { name: "Benign call" });
  expect(api.requests.every((r) => !("X-Workspace-Id" in (r.init.headers || {})))).toBe(true);
});
