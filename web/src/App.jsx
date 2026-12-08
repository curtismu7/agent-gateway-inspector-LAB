import React, { useCallback, useEffect, useRef, useState } from "react";
import ShelfLink from "./components/ShelfLink.jsx";
import VerifyMark from "./components/VerifyMark.jsx";
import TopMenu, { applyFontSize } from "./top-menu/TopMenu.jsx";
import TalkTrackDialog from "./talk-track/TalkTrackDialog.jsx";
import HelpDialog from "./help-dialog/HelpDialog.jsx";
import { HELP_SECTIONS } from "./helpContent";
import talkMd from "../../docs/talk-track.md?raw";
import { decide, getAudit, getCall, getCalls, getHealth, getInfo, getScenarios, postMode, postReset, retryCall, runScenario, verifyAudit } from "./lib/api.js";
import { DECISION, ERROR_TEXT, REASON } from "./lib/status.js";
import CallList from "./components/CallList.jsx";
import CallDetail from "./components/CallDetail.jsx";
import AuditPanel from "./components/AuditPanel.jsx";
import Flow from "./components/Flow.jsx";
import Story from "./components/Story.jsx";
import GatewayTrace from "./gateway-trace/GatewayTrace.jsx";
import PrivilegeCheck from "./privilege-check/PrivilegeCheck.jsx";
import RunObs from "./components/RunObs.jsx";
import ModeModal from "./mode-modal/ModeModal.jsx";

const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const initialTheme = () => {
  const t = safe(() => localStorage.getItem("agi-theme"), null);
  return ["auto", "light", "dark"].includes(t) ? t : "auto";
};
const initialFont = () => { const f = safe(() => localStorage.getItem("agi.font"), null); return ["S", "M", "L"].includes(f) ? f : "M"; };
const POLL_MS = 2000;
const count = (calls, d) => calls.filter((c) => c.decision === d).length;
const compactShell = (header) => header.getBoundingClientRect().width <= 899;
const desktopMenu = (menu) => getComputedStyle(menu).display === "none";
// The "What Privilege did" panel shows the calls of the current Run (and the retries made from them). A call that has no answer yet
// (waiting for a human) has trace null; it appears here as soon as a later reply carries its trace.
const noteTraces = (prev, calls) => {
  const next = new Map(prev);
  for (const c of calls) if (c && c.id && c.trace !== undefined) next.set(c.id, { tool: c.tool, trace: c.trace });
  return next;
};

const NO_REASON = "Real is not available right now and the server gave no reason. Mock keeps working.";
const ENGINE_LIVE_REFUSED = " GATEWAY_INSPECTOR_MODE=live is set and is refused: scenarios always run on the in-process stub. Real (header) adds only the gateway check.";
// The trace panel only ever shows scenario runs, and those go through the stub in Mock and in Real. Only the gateway-check card calls a real gateway.
const TRACE_BASIS = "Simulated: the lab's in-process stub gateway runs the checks in this order, so these decisions are what it computed. Scenario runs always go through the stub, in Mock and in Real; only the Privilege gateway card above calls a real gateway.";

// The Real-or-mock modal replaced the long release-claim banner. It shows nothing until /api/info answers (and nothing if it fails): the mode is not known. Each line is at most two short sentences and keeps what the banner said that a viewer must not miss: everything is simulated,
// the Ping release claim this app simulates is UNVERIFIED on our tenant, and (Real line) Real is only a gateway check. The "Four scope checks" heading still carries the UNVERIFIED tag on every call.
const MODE_LINES = {
  mock: "Everything here is simulated: a stub gateway and stub tool servers on loopback. The Ping release claim (2026-11-02) it simulates is UNVERIFIED on our tenant.",
  real: "Real adds only a gateway check, sent to the gateway set in the settings file or in AGI_GW_* environment variables, which win. Scenario runs and tool servers stay simulated, and the Ping release claim (2026-11-02) it simulates is UNVERIFIED on our tenant.",
};

// TopMenu repeats this lab-owned group in the bar and open sheet. Key each instance so
// reconciliation never carries the bar copy's inert state into the interactive sheet.
function ShelfTools() {
  const groupRef = useRef(null);
  useEffect(() => {
    const group = groupRef.current;
    const header = group?.closest(".shell-bar");
    if (!group || !header) return undefined;
    const bar = !group.closest('[data-testid="menu-sheet"]');
    group.classList.toggle("hide-sm", bar); // only the desktop bar's duplicate hides compactly
    const update = () => group.toggleAttribute("inert", bar && compactShell(header));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  return <div className="top-menu__desktop-tools" ref={groupRef} inert=""><ShelfLink /><VerifyMark id="agent-gateway-inspector" /></div>;
}

// "What Privilege did" under the Run result: one exchange per call of the run that has an answer. Calls still waiting for a human are named, not drawn.
function TracePanel({ traces }) {
  const entries = [...traces.entries()];
  const exchanges = entries.filter(([, v]) => v.trace).map(([id, v], i) => ({ step: i + 1, title: `${id}: tools/call ${v.tool}`, status: v.trace.response?.status ?? null, trace: v.trace }));
  const waiting = entries.filter(([, v]) => !v.trace).map(([id]) => id);
  return (
    <div className="trace-panel card" data-testid="trace-panel">
      <GatewayTrace exchanges={exchanges} source="mock" basisNote={TRACE_BASIS} />
      {waiting.length > 0 && <p className="muted small" data-testid="trace-waiting">{waiting.join(", ")} {waiting.length === 1 ? "is" : "are"} waiting for you or still being forwarded: the exchange appears here once there is an answer.</p>}
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState(initialTheme);
  const [talkOpen, setTalkOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const talkSteps = (() => {
    const steps = []; let n = 0;
    for (const line of talkMd.split("\n")) {
      const m = line.match(/^\d+\.\s+(?:"(.+?)"|\*\*(.+?)\.\*\*\s*(.*))$/);
      if (m) { n += 1; steps.push({ id: `s${n}`, title: (m[1] || m[2]).slice(0, 60), say: m[1] || m[3] }); }
    }
    return steps.length ? steps : [{ id: "s1", title: "Talk track", say: talkMd.slice(0, 600) }];
  })();
  const [fontStep, setFontStep] = useState(initialFont);
  const [info, setInfo] = useState(null);
  const [liveNote, setLiveNote] = useState("");
  const [infoNote, setInfoNote] = useState(""); // set while the last read of /api/info failed; the poll keeps trying
  const [presenter, setPresenter] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [view, setView] = useState("inspector");
  const [health, setHealth] = useState(null);
  const [scenarios, setScenarios] = useState([]);
  const [scenarioId, setScenarioId] = useState("");
  const [hold, setHold] = useState(true);
  const [calls, setCalls] = useState([]);
  const [audit, setAudit] = useState({ entries: [], size: 0 });
  const [verify, setVerify] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState("");
  const [lastRun, setLastRun] = useState(null);
  const [traces, setTraces] = useState(() => new Map());
  const [obs, setObs] = useState({ runId: null, attempt: null }); // the run this page started for the run record (rule 27), or why an attempt began none
  const [storyNow, setStoryNow] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const detailHeading = useRef(null);
  const sel = useRef(null);
  const healthRef = useRef(null);
  const infoSeq = useRef(0);
  sel.current = selectedId;
  healthRef.current = health;

  useEffect(() => {
    if (theme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    safe(() => localStorage.setItem("agi-theme", theme));
  }, [theme]);

  useEffect(() => {
    applyFontSize(fontStep);
    safe(() => localStorage.setItem("agi.font", fontStep));
  }, [fontStep]);

  const refresh = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([getCalls(), getAudit()]);
      setPollError("");
      if (healthRef.current?.unreachable) getHealth().then(setHealth, () => {}); // the API is back: drop the stale banner
      setCalls(c.calls);
      setAudit({ entries: a.entries, size: a.size });
      if (sel.current) {
        const found = c.calls.find((x) => x.id === sel.current);
        if (!found) { setSelectedId(null); setDetail(null); } else {
          try { const d = (await getCall(sel.current)).call; setDetail(d); if (d) setTraces((t) => (t.has(d.id) ? noteTraces(t, [d]) : t)); } catch { /* keep the old detail */ }
        }
      }
      return { calls: c.calls, auditSize: a.size };
    } catch (e) { setPollError(`Could not reach the gateway API: ${e.message}`); return null; }
  }, []);

  // The server's armed source belongs to this tab's token and can change under this page (it expires when idle, a restart drops it), so /api/info is read at mount, after
  // the page's own POST and on every poll. Only the newest read counts. A failed read keeps the last answer, says so, and is retried by the poll.
  const loadInfo = useCallback(async () => {
    const mine = ++infoSeq.current;
    try {
      const i = await getInfo();
      if (mine === infoSeq.current) { setInfo(i); setInfoNote(""); }
      return true;
    } catch (e) {
      if (mine === infoSeq.current) setInfoNote(`Could not read the mode from the server (${e.message}). The page shows the last answer it had and tries again every 2 seconds.`);
      return false;
    }
  }, []);

  useEffect(() => {
    getHealth().then(setHealth, () => setHealth({ unreachable: true }));
    loadInfo();
    getScenarios().then((d) => { setScenarios(d.scenarios); setScenarioId(d.scenarios[0]?.id || ""); }, (e) => setError(`Could not load the scenarios: ${e.message}`));
    refresh();
    const t = setInterval(() => { refresh(); loadInfo(); }, POLL_MS);
    return () => clearInterval(t);
  }, [refresh, loadInfo]);

  const select = (id, el) => {
    setSelectedId(id); setDetailError(""); setDetail(null);
    sel.current = id;
    getCall(id).then((d) => { if (sel.current === id) setDetail(d.call); setTraces((t) => (t.has(id) ? noteTraces(t, [d.call]) : t)); }, () => setDetailError("Could not load that call."));
    if (el) setTimeout(() => detailHeading.current?.focus(), 0);
  };

  const summarize = (r) => {
    const cs = r.calls;
    const base = `Ran "${r.scenario.title}": ${cs.length} call${cs.length === 1 ? "" : "s"}, ${count(cs, "allow")} allow, ${count(cs, "deny")} deny, ${count(cs, "pause")} hold for a human.`;
    if (cs.some((c) => c.outcome === "pending" || (c.outcome === "held" && c.hold?.state === "pending"))) return `${base} The held call is waiting for you to approve or deny it.`;
    if (r.held) return `${base} The held call is no longer waiting: ${cs.filter((c) => c.decision === "pause").map((c) => c.outcome).join(", ")}.`;
    return `${base} ${r.matched ? "Matches the expected result." : "Does NOT match the expected result."}`;
  };

  const run = useCallback(async (holdIt) => {
    setBusy(true); setError(""); setMessage("Running");
    try {
      const r = await runScenario(scenarioId, holdIt);
      setLastRun(r); setVerify(null); setTraces(noteTraces(new Map(), r.calls));
      setObs({ runId: r.runId ?? null, attempt: r.runId ? null : "The scenario ran, but its run record could not be started (see the server log)." });
      setMessage(summarize(r));
      const snap = await refresh();
      const first = r.calls.find((c) => c.outcome === "pending" || c.outcome === "held") || r.calls[0];
      if (first) select(first.id);
      return { ...r, auditSize: snap?.auditSize ?? 0 };
    } catch (e) {
      const why = e.status === 429 ? "A scenario is already running. Try again in a moment." : `Run failed: ${e.message}`;
      setMessage(""); setError(why); setObs({ runId: null, attempt: why }); return null;
    } finally { setBusy(false); }
  }, [scenarioId, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = async (decision) => {
    const code = detail?.hold?.approvalCode ?? detail?.pause?.approvalCode;
    if (!code) { setDetailError("No approval code is available for this call."); return; }
    setBusy(true); setDetailError("");
    try {
      const answered = await decide(detail.id, decision, code);
      if (answered?.call) setTraces((t) => (t.has(answered.call.id) ? noteTraces(t, [answered.call]) : t));
      if (detail.hold) setMessage(decision === "approve" ? `Approved ${detail.id}: nothing was forwarded. The agent can now retry the exact call once.` : `Denied ${detail.id}: it was never forwarded.`);
      else setMessage(decision === "approve" ? `Approved ${detail.id}: the gateway forwarded it to the upstream.` : `Denied ${detail.id}: it was never forwarded.`);
    } catch (e) { setDetailError(ERROR_TEXT[e.code] || `Could not answer: ${e.message}`); } finally {
      setBusy(false);
      await refresh();
      setTimeout(() => detailHeading.current?.focus(), 0); // the buttons just went away: keep keyboard focus in the detail
    }
  };

  const agentRetry = async () => {
    if (!detail?.hold) return;
    setBusy(true); setDetailError("");
    try {
      const { call: again } = await retryCall(detail.id);
      setTraces((t) => noteTraces(t, [again]));
      const word = DECISION[again.decision]?.word || again.decision;
      setMessage(`The agent retried ${detail.id} as ${again.id}: ${word}, ${again.reason}. ${REASON[again.reason] || ""}`);
    } catch (e) { setDetailError(ERROR_TEXT[e.code] || `Could not retry: ${e.message}`); } finally {
      setBusy(false);
      await refresh();
    }
  };

  const doVerify = async () => {
    setBusy(true);
    try {
      const v = await verifyAudit();
      setVerify(v);
      setMessage(v.ok ? `Audit chain verified: ${v.length} entries.` : `Audit chain TAMPERED at entry ${v.firstBadSeq}.`);
    } catch (e) { setError(`Verify failed: ${e.message}`); } finally { setBusy(false); }
  };

  const reset = async () => {
    setBusy(true); setError("");
    try {
      await postReset();
      setResetSignal((n) => n + 1); // the diagram boxes go back to where they started
      setLastRun(null); setTraces(new Map()); setObs({ runId: null, attempt: null }); setVerify(null); setSelectedId(null); setDetail(null); setCalls([]);
      await refresh();
      setMessage("Reset: calls cleared and a new audit epoch started. The old trail is discarded and the new one records that.");
    } catch (e) { setError(`Reset failed: ${e.message}`); } finally { setBusy(false); }
  };

  // Rule 19: switching is a server call (POST /api/mode), then the data reloads so every view reflects the mode the
  // server answered with. Real arms only the gateway check, and only when a gateway is configured; otherwise it is disabled with the
  // server's reason and the page stays in Mock. Scenario runs go through the stub in both.
  const [modeBusy, setModeBusy] = useState(false);
  const source = info?.source ?? "mock";
  const realAvailable = info ? info.realAvailable !== false : false;
  const realReason = info?.realReason || NO_REASON;
  const selectMode = async (m) => {
    if (modeBusy) return;
    if (m === "real" && !realAvailable) { setLiveNote(realReason); return; }
    setModeBusy(true);
    try {
      await postMode(m === "real" ? "real" : "mock");
      setLiveNote("");
      await loadInfo(); // a failed read is shown in infoNote, never swallowed; the poll retries it
      await refresh();
    } catch (e) { setLiveNote(e.message || realReason); } finally { setModeBusy(false); }
  };
  // P enters presenter mode and Esc leaves it, unless the key is for a form control. The mode stays.
  useEffect(() => {
    const on = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName || "")) return;
      if (e.key === "p" || e.key === "P") setPresenter((v) => !v);
      else if (e.key === "Escape") setPresenter(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const setThemePersist = (t) => { setTheme(t); safe(() => localStorage.setItem("agi-theme", t)); };
  const headerRef = useRef(null);
  const navRef = useRef("inspector");
  navRef.current = view;
  const dismissMenu = (menu) => {
    if (!menu || menu.getAttribute("aria-expanded") !== "true") return;
    if (desktopMenu(menu)) {
      // HTMLElement.click() is inert on a CSS-hidden control; React's delegated handler
      // must still see the dismissal when a resize hides Menu before the observer runs.
      menu.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    } else menu.click();
  };
  const focusDismissedMenu = (next) => {
    const menu = document.querySelector('[data-testid="menu-button"]');
    dismissMenu(menu);
    if (desktopMenu(menu)) document.querySelector(`.shell-bar__nav button:nth-child(${next === "diagram" ? 2 : 1})`)?.focus();
    else menu?.focus();
  };
  // TopMenu owns the sheet. Reconcile it when its compact Menu becomes a desktop control,
  // and do not leave focus on body if the sheet itself owned it before being removed.
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return undefined;
    const observer = new ResizeObserver(() => {
      const menu = header.querySelector('[data-testid="menu-button"]');
      if (!menu || compactShell(header) || menu.getAttribute("aria-expanded") !== "true") return;
      const focusWasInSheet = document.activeElement?.closest('[data-testid="menu-sheet"]');
      dismissMenu(menu);
      if (focusWasInSheet || document.activeElement === document.body) header.querySelector('.shell-bar__nav [aria-pressed="true"]')?.focus();
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  const closeMenuOnTab = useCallback((event) => {
    const link = event.target.closest('[data-testid="menu-sheet"] a[href]');
    if (!link) return;
    const menu = document.querySelector('[data-testid="menu-button"]');
    if (menu?.getAttribute("aria-expanded") !== "true") return;
    // TopMenu leaves its phone sheet open for a lab-owned anchor. Selecting a destination
    // is a dismissal, not an outside click; return focus to the control that opened it.
    if (link.getAttribute("href") === `#${navRef.current}`) event.preventDefault();
    const next = link.getAttribute("href") === "#diagram" ? "diagram" : "inspector";
    navRef.current = next;
    setView(next);
    focusDismissedMenu(next);
  }, []);
  const closeMenuOnEscape = useCallback((event) => {
    if (event.key !== "Escape") return;
    const menu = document.querySelector('[data-testid="menu-button"]');
    // Only a mounted sheet owns this Escape. Resize reconciliation restores focus at the
    // breakpoint; never intercept a later Escape belonging to View, Help or another control.
    if (menu?.getAttribute("aria-expanded") !== "true") return;
    event.preventDefault(); event.stopPropagation(); focusDismissedMenu(navRef.current);
  }, []);
  const scenario = scenarios.find((s) => s.id === scenarioId);
  return (
    <div className="app" data-presenter={presenter ? "on" : undefined}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
      <header ref={headerRef} className="top shell-bar" onClick={closeMenuOnTab} onKeyDown={closeMenuOnEscape}>
        <div className="shell-brand"><span className="brand-mark" aria-hidden="true">AG</span><span className="shell-brand__text"><h1>Agent Gateway Inspector LAB</h1><span className="shell-brand__tag">Inspect agent tool calls before they run</span></span></div>
        <span className="mode-chip" data-mode={source} data-testid="mode-badge">Mode: {source === "real" ? "Real" : "Mock"}<span className="sr-only">{source === "real" ? ": the gateway check calls a real gateway; scenario runs still go through the stub" : ": a stub gateway and stub tool servers on loopback, nothing real"}</span></span>
        <nav className="shell-bar__nav" aria-label="Views">
          <button type="button" className="tab" aria-pressed={view === "inspector"} onClick={() => setView("inspector")}>Inspector</button>
          <button type="button" className="tab" aria-pressed={view === "diagram"} onClick={() => setView("diagram")}>Diagram</button>
        </nav>
        <div className="top__tools">
          <TopMenu
            mode={presenter ? undefined : { value: source === "real" ? "real" : "mock", onChange: selectMode, realAvailable, realHint: realReason }}
            theme={presenter ? undefined : { value: theme, onChange: setThemePersist }}
            fontSize={{ value: fontStep, onChange: setFontStep }}
            present={{ active: presenter, onToggle: () => setPresenter((v) => !v), label: "Present (P)" }}
            talkTrack={{ active: talkOpen, onToggle: () => setTalkOpen((v) => !v) }}
            help={{ onClick: () => setHelpOpen(true), title: "What this lab is, and what is simulated" }}
            version={info?.version || null}
            onReset={presenter ? undefined : reset}
            compactChildren={<ShelfTools />}
          >
            <ShelfTools key="shelf-tools" />
            <div className="top-menu__nav-slot">
              <nav className="sheet__nav" aria-label="Menu views">
                <a href="#inspector" aria-current={view === "inspector" ? "page" : undefined}>Inspector</a>
                <a href="#diagram" aria-current={view === "diagram" ? "page" : undefined}>Diagram</a>
              </nav>
            </div>
            <p className="sheet__mode" data-testid="sheet-mode">Mode: {source === "real" ? "Real" : "Mock"}</p>
          </TopMenu>
        </div>
      </header>
      {(liveNote || info?.requested === "live") && <p className="alert mode-note" role="status" data-testid="live-note">{liveNote}{info?.requested === "live" ? ENGINE_LIVE_REFUSED : ""}</p>}
      {infoNote && <p className="alert mode-note" role="status" data-testid="info-note">{infoNote}</p>}
      {health?.unreachable && <div className="banner" data-state="bad" role="alert">Cannot reach the gateway API. Is the server running?</div>}
      {health && !health.unreachable && health.state !== "ready" && <div className="banner" data-state="warn" role="alert">Server health is {health.state}. Run <code>npm run doctor</code>.</div>}
      <main id="main" tabIndex={-1} className="page">

        <section aria-labelledby="workspace-title">
          <h2 id="workspace-title" className="sr-only">Gateway inspector workspace</h2>
          <PrivilegeCheck key={source} /> {/* the vendored card checks once on mount: a new key re-runs it when the armed source changes, so it never shows the old mode's answer */}
        <section className="card picker" aria-label="Run a scenario">
          <h2 className="picker__title"><span className="step-num" data-n="1" aria-hidden="true"></span>Run a scenario</h2>
          <label htmlFor="scenario-select">Scenario</label>
          <div className="picker__field">
            <select id="scenario-select" value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} disabled={!scenarios.length}>
              {scenarios.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </div>
          <label className="picker__check">
            <input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} />
            Wait for me to answer a held call
          </label>
          <button type="button" className="primary" onClick={() => run(hold)} disabled={busy || !scenarioId}>Run</button>
          <p className="muted small picker__desc">{scenario ? scenario.description : ""}</p>
        </section>
        <div role="status" aria-live="polite" className="scan-status" data-testid="run-status">{message}</div>
        {error && <p className="alert" role="alert">{error}</p>}
        {pollError && <p className="alert" role="alert">{pollError}</p>}
        <TracePanel traces={traces} />
        <div className="card" data-testid="run-obs"><RunObs runId={obs.runId} attempt={obs.attempt} /></div>

        {view === "inspector" ? (
          <>
            <div className="workspace">
              <section aria-labelledby="calls-title" className="listcol">
                <h2 id="calls-title"><span className="step-num" data-n="3" aria-hidden="true"></span>Calls <span className="muted small">{calls.length} in the buffer</span></h2>
                <CallList calls={calls} selectedId={selectedId} onSelect={select} />
              </section>
              <CallDetail call={detail} headingRef={detailHeading} busy={busy} onDecide={answer} onRetry={agentRetry} error={detailError} />
            </div>
            <AuditPanel entries={audit.entries} size={audit.size} verify={verify} onVerify={doVerify} busy={busy} />
          </>
        ) : (
          <div className="duo">
            <Flow run={lastRun} auditSize={audit.size} callCount={calls.length} scenarioTitle={scenario?.title} theme={theme} busy={busy}
              onSimulate={() => run(false)} onStep={setStoryNow} resetSignal={resetSignal} />
            <Story active={storyNow} />
          </div>
        )}
        {view !== "diagram" && <Story active={-1} />}
        </section>
      </main>
      <ModeModal mode={info ? (source === "real" ? "real" : "mock") : null} lines={MODE_LINES} storageKey="agi-mode" />
      <HelpDialog isOpen={helpOpen} onClose={() => setHelpOpen(false)} sections={HELP_SECTIONS} docsUrl="https://github.com/curtismu7/agent-gateway-inspector-LAB#readme" />
      <TalkTrackDialog isOpen={talkOpen} onClose={() => setTalkOpen(false)} talk={talkSteps} />

    </div>
  );
}
