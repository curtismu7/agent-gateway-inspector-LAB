import React, { useEffect, useRef, useState } from "react";
import ReleaseNotes from "./ReleaseNotes.jsx";

/**
 * TopMenu: the standardized right side of the shell bar for every -LAB app.
 * Final-UI header (W4/W5, spec 2026-11-29-final-ui-standard §5, owner-approved mock):
 * ONE row from 900px up; Mode is a neutral segmented control (Mock | Real); Present is
 * one name everywhere; theme and text size live in one View menu; below 600px the bar
 * shows brand + a Menu button that opens a sheet with the nav (children slot) and tools.
 * Sizing follows the bar's own width (container query on .shell-bar), so a preview frame
 * and the live bar agree. Labels of Present and Shelf become visually hidden from 1200px
 * down to 600px (icon-width buttons keep the bar on one row).
 *
 * Owner-approved order, each control prop-gated — a lab that does not need one simply
 * omits the prop and it renders nothing; the order of the rest never changes:
 *
 *   1. mode      Mock | Real segmented control (neutral; Real shows a lock and "owner only" when not configured)
 *   2. vertical  industry selector (where the lab has verticals)
 *   3. present   presenter toggle (name "Present", shortcut P)
 *   4. talkTrack talk-track/script toggle
 *   5. shelfUrl  Shelf link with the external icon
 *   6. help      the lab's documentation
 *   7. version   About/version button
 *   8. onReset   Reset button
 *   View menu: theme (System/Light/Dark) and text size (S/M/L + A-/A+) in one popover
 *   Sign in: stands alone in a centered slot on the top line (top-menu__signin-slot)
 *   +  extra / children: lab-specific controls ride at the end with the same chrome
 *
 * State (theme, fontSize) lives in the app; TopMenu is controlled, so tests keep
 * driving the same state. Styles come from the vendored top-menu.css + the shared sheet's
 * shell-bar block (.seg, .tbtn, .pop, .sheet, container queries).
 *
 * Props:
 *   mode             { value: 'mock'|'real', onChange(v), realAvailable, realHint, realHintAlways? } — omit for mock-only labs.
 *                    realHint is the Real side's tooltip while Real is unavailable
 *   vertical         { value, onChange, options: [ids] } — omit when the lab has no verticals
 *   theme            { value: 'auto'|'light'|'dark', onChange }
 *   fontSize         { value: 'S'|'M'|'L', onChange } — S/M/L map to 14/16/18px root
 *   present          { active, onToggle, label='Present (P)' } — omit when the lab has no presenter mode
 *   talkTrack       { active, onToggle } — omit when the lab has no presenter script
 *   shelfUrl        optional; when given renders the Shelf link, otherwise pass your own <ShelfLink/> via children
 *   help            { href?, onClick?, label?, title? } — the lab's documentation; omit when there are no docs.
 *                    With href: a link that opens in a new tab. Without href: a button that calls onClick
 *                    (default: go to #readme). label defaults to "Help", title to "Open this lab's documentation"
 *   version         string — About/version button label (e.g. "v1.4.2", from the lab's VERSION file); omit when unknown
 *   onVersion       fn — what the version button does when clicked. Omit it and the button opens the shared
 *                     release-notes dialog (ReleaseNotes.jsx) by itself; a lab-specific action replaces that
 *   onReset          fn; when given renders the Reset button
 *   postman          { repo, slug } — renders the "Postman" button that downloads the lab's API
 *                      collection AND its environment (variables) file from the lab repo's postman/
 *                      folder on GitHub (raw.githubusercontent.com, main branch). Omit for
 *                      labs without a collection.
 *   showSignIn       bool — true only when Real mode is active and the lab needs auth
 *   signedIn         { subject, onSignIn, onSignOut } — when signed in shows "Signed in as <subject>" + Sign out
 *   extra            optional node (lab-specific buttons, workspace switch, …)
 *   children         optional node rendered as the bar's nav (tabs) and repeated in the menu sheet
 */
const FONT_STEPS = { S: "14px", M: "16px", L: "18px" };
export const applyFontSize = (step) => {
  const px = FONT_STEPS[step] || FONT_STEPS.M;
  document.documentElement.style.setProperty("--fs", px);
};

// Icons: inline paths (24x24 grid, stroke 1.75, currentColor) matching the standard's icon set.
const Icon = ({ d, label }) => (
  <svg className="ic" aria-hidden={label ? undefined : true} aria-label={label} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" width="1.25em" height="1.25em">
    {d}
  </svg>
);
const ICONS = {
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.2-2.4 3.7" /><path d="M12 17.2v.01" /></>,
  view: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" /></>,
  out: <><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  talk: <path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />,
  reset: <><path d="M5 12a7 7 0 1 0 2.1-5" /><path d="M4.5 4.5V8H8" /></>,
  download: <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /><path d="M12 14.5v2" /></>,
};

export default function TopMenu({
  mode,
  vertical,
  theme,
  fontSize,
  present,
  talkTrack,
  shelfUrl,
  help,
  version,
  onVersion,
  onReset,
  postman,
  showSignIn = false,
  signedIn,
  extra,
  children,
}) {
  const themeValue = theme?.value ?? "auto";
  const fontValue = fontSize?.value ?? "M";
  // Rule (owner, 2026-11-17): the version button never does nothing. With onVersion the lab decides
  // what the click does; without it the button opens the shared release-notes dialog itself.
  const [notesOpen, setNotesOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const viewPop = useRef(null);
  const viewBtn = useRef(null);
  const onVersionClick = onVersion || (() => setNotesOpen(true));

  // The View popover closes on any click or key outside it; focus returns to its button.
  useEffect(() => {
    if (!viewOpen) return undefined;
    const onOutside = (e) => {
      if (viewPop.current?.contains(e.target) || viewBtn.current?.contains(e.target)) return;
      setViewOpen(false);
    };
    const onKey = (e) => { if (e.key === "Escape") { setViewOpen(false); viewBtn.current?.focus(); } };
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onOutside, true); document.removeEventListener("keydown", onKey); };
  }, [viewOpen]);

  // The View menu body (theme + text size), shared by the popover and the phone sheet.
  const viewBody = (idPrefix) => (
    <>
      <div className="pop__row">
        <span className="section-label" id={`${idPrefix}-theme`}>Theme</span>
        <div className="seg" role="group" aria-labelledby={`${idPrefix}-theme`}>
          {[["auto", "System"], ["light", "Light"], ["dark", "Dark"]].map(([v, label]) => (
            <button key={v} type="button" aria-pressed={themeValue === v} data-testid={`${idPrefix}-theme-${v}`} onClick={() => theme?.onChange(v)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="pop__row">
        <span className="section-label" id={`${idPrefix}-size`}>Text size</span>
        <div className="seg" role="group" aria-labelledby={`${idPrefix}-size`}>
          {["S", "M", "L"].map((v) => (
            <button key={v} type="button" aria-pressed={fontValue === v} data-testid={`${idPrefix}-font-${v}`} onClick={() => fontSize?.onChange(v)}>{v === "S" ? "Small" : v === "M" ? "Medium" : "Large"}</button>
          ))}
        </div>
        <span role="group" aria-label="Font size stepper" data-testid={`${idPrefix}-font-stepper`}>
          <button type="button" aria-label="A−, smaller text" disabled={fontValue === "S"} onClick={() => fontSize?.onChange(fontValue === "L" ? "M" : "S")}>A−</button>
          <button type="button" aria-label="A+, larger text" disabled={fontValue === "L"} onClick={() => fontSize?.onChange(fontValue === "M" ? "L" : "M")}>A+</button>
        </span>
      </div>
    </>
  );

  const helpNode = help && (help.href
    ? (
      <a className="tbtn tbtn--icon hide-sm" href={help.href} onClick={help.onClick} target="_blank" rel="noreferrer" title={help.title || "Open this lab's documentation"} aria-label={help.label || "Help"} data-testid="help-link">
        <Icon d={ICONS.help} />
      </a>
    )
    : (
      <button type="button" className="tbtn tbtn--icon hide-sm" onClick={help.onClick || (() => { window.location.hash = "#readme"; })} title={help.title || "Open this lab's documentation"} aria-label={help.label || "Help"} data-testid="help-link">
        <Icon d={ICONS.help} />
      </button>
    ));
  const shelfNode = shelfUrl && (
    <a className="tbtn tbtn--squeeze hide-sm" href={shelfUrl} target="_blank" rel="noreferrer" title="Open the demo shelf (launcher)" data-testid="shelf-link">
      <Icon d={ICONS.out} /><span className="tbtn__label">Shelf</span>
    </a>
  );
  const presentNode = present && (
    <button type="button" className="tbtn tbtn--squeeze hide-sm" aria-pressed={present.active} aria-keyshortcuts="P" data-testid="presenter" onClick={present.onToggle} title={present.label || "Present (P)"}>
      <Icon d={ICONS.play} /><span className="tbtn__label">{present.active ? "Exit present" : "Present"}</span>
    </button>
  );
  const talkNode = talkTrack && (
    <button type="button" className="tbtn tbtn--squeeze hide-sm" aria-pressed={talkTrack.active} data-testid="talk-track-toggle" title="Show the presenter script alongside the page" onClick={talkTrack.onToggle}>
      <Icon d={ICONS.talk} /><span className="tbtn__label">Talk track</span>
    </button>
  );
  const resetNode = onReset && (
    <button type="button" className="tbtn tbtn--squeeze hide-sm" data-testid="reset" onClick={onReset} title="Reset"><Icon d={ICONS.reset} /><span className="tbtn__label">Reset</span></button>
  );
  const postmanNode = postman?.repo && postman?.slug && (
    <button
      type="button"
      className="tbtn tbtn--squeeze hide-sm"
      data-testid="postman-download"
      title="Download this lab's Postman collection and its variables file"
      onClick={async () => {
        const base = `https://raw.githubusercontent.com/${postman.repo}/main/postman`;
        const files = [`${postman.slug}.postman_collection.json`, `${postman.slug}.live.environment.example.json`];
        for (const f of files) {
          // fetch + blob: a.download is ignored for cross-origin URLs, so download via a blob URL
          const res = await fetch(`${base}/${f}`);
          if (!res.ok) { console.error(`postman download failed: ${f} (${res.status})`); continue; }
          const blob = new Blob([await res.text()], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = f;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(a.href);
        }
      }}
    >
      <Icon d={ICONS.download} /><span className="tbtn__label">Postman</span>
    </button>
  );
  const versionNode = version && (
    <button type="button" className="tbtn hide-sm" data-testid="version" title="About this lab" onClick={onVersionClick}>{version}</button>
  );
  const verticalNode = vertical && vertical.options?.length > 0 && (
    <label className="top-menu__ctl hide-sm">
      Vertical
      <select aria-label="Vertical" data-testid="vertical-select" value={vertical.value} onChange={(e) => vertical.onChange(e.target.value)}>
        {vertical.options.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    </label>
  );

  return (
    <span className="top-menu shell-right" data-testid="top-menu">
      {/* Sign in stands alone: the app shell centers this slot on the bar's top line */}
      {showSignIn && signedIn && (signedIn.subject
        ? (
          <span className="top-menu__signin-slot top-menu__ctl">
            Signed in as <strong data-testid="who">{signedIn.subject}</strong>
            <button type="button" onClick={signedIn.onSignOut} data-testid="sign-out">Sign out</button>
          </span>
        )
        : (
          <span className="top-menu__signin-slot">
            <button type="button" className="top-menu__signin" onClick={signedIn.onSignIn} data-testid="sign-in">Sign in</button>
          </span>
        ))}
      {/* One row of tools, right-aligned */}
      <span className="top-menu__row">
        {mode && (
          <span className="seg" role="group" aria-label="Mode" data-testid="mode-seg">
            <button type="button" aria-pressed={mode.value === "mock"} data-testid="mode-mock" onClick={() => mode.value !== "mock" && mode.onChange("mock")}>Mock</button>
            <button
              type="button"
              aria-pressed={mode.value === "real"}
              aria-disabled={mode.realAvailable === false}
              data-testid="mode-real"
              title={mode.realAvailable === false ? (mode.realHint || "Real is not configured. Mock keeps working.") : (mode.realHintAlways ? (mode.realHint || undefined) : undefined)}
              onClick={() => { if (mode.realAvailable !== false && mode.value !== "real") mode.onChange("real"); }}
            >
              Real{mode.realAvailable === false && <Icon d={ICONS.lock} />}
            </button>
          </span>
        )}
        {verticalNode}
        {presentNode}
        {talkNode}
        {shelfNode}
        {helpNode}
        <button
          type="button"
          className="tbtn tbtn--icon hide-sm"
          ref={viewBtn}
          aria-expanded={viewOpen}
          aria-haspopup="true"
          aria-label="View: theme and text size"
          title="View: theme and text size"
          data-testid="view-menu"
          onClick={() => setViewOpen((o) => !o)}
        >
          <Icon d={ICONS.view} />
        </button>
        {versionNode}
        {postmanNode}
        {resetNode}
        {extra && <span className="top-menu__extra">{extra}</span>}
        <button
          type="button"
          className="tbtn tbtn--icon shell__menu"
          aria-expanded={sheetOpen}
          aria-haspopup="true"
          aria-label="Menu"
          data-testid="menu-button"
          onClick={() => setSheetOpen((o) => !o)}
        >
          <Icon d={ICONS.menu} />
        </button>
        {children}
      </span>
      {/* View popover: theme + text size in one panel (placed against the bar's positioned ancestor) */}
      {viewOpen && (
        <div className="pop" role="group" aria-label="View: theme and text size" ref={viewPop} data-testid="view-pop">
          {viewBody("view")}
        </div>
      )}
      {/* Phone menu sheet: the lab's nav (children) then the tools */}
      {sheetOpen && (
        <nav className="sheet" aria-label="Menu" data-testid="menu-sheet">
          {children}
          <div className="sheet__tools">
            {present && <button type="button" className="tbtn" aria-pressed={present.active} onClick={() => { setSheetOpen(false); present.onToggle(); }}>Present</button>}
            {talkTrack && <button type="button" className="tbtn" aria-pressed={talkTrack.active} onClick={() => { setSheetOpen(false); talkTrack.onToggle(); }}>Talk track</button>}
            {shelfUrl && <a className="tbtn" href={shelfUrl} target="_blank" rel="noreferrer">Shelf</a>}
            {help && (help.href
              ? <a className="tbtn" href={help.href} target="_blank" rel="noreferrer" onClick={help.onClick}>{help.label || "Help"}</a>
              : <button type="button" className="tbtn" onClick={() => { setSheetOpen(false); (help.onClick || (() => { window.location.hash = "#readme"; }))(); }}>{help.label || "Help"}</button>)}
            {version && <button type="button" className="tbtn" onClick={() => { setSheetOpen(false); onVersionClick(); }}>{version}</button>}
            {onReset && <button type="button" className="tbtn" onClick={() => { setSheetOpen(false); onReset(); }}>Reset</button>}
          </div>
          {viewBody("sheet")}
        </nav>
      )}
      {!onVersion && notesOpen && <ReleaseNotes version={version || ""} onClose={() => setNotesOpen(false)} />}
    </span>
  );
}
