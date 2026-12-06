# Final UI conversion spec

**Status:** draft · **Tier:** 2 · **Owner:** curtismu7 · **Date:** 2026-12-05

## Goal
Give Agent Gateway Inspector LAB the final shared shell, palette, typography and responsive behavior while preserving its twelve scenario inspector, approval/retry, diagram, audit, gateway-check, trace and run-record features. The existing Inspector remains the default. This is a shell/visual conversion, not an agent-persona rewrite: scripted scenario agents and Present mode do not form a presenter-driven conversational flow, so rule 31 shared chat is not applicable.

## Canonical source decision
Vendor only from immutable AI-DEMO-Standalone snapshot `da1b968c1eb3b4824cc2a685fb261a6a5669a052`, using `git show <snapshot>:shared/...`; never mutable shared main. The only permitted later delta is TopMenu #913's `A− smaller` / `A+ larger` accessible labels, verified file-by-file against `7d7f2b34`. Exclude #865, #868, #874 and #887. Chat is absent from this snapshot and is not hand-built. Keep `@xyflow/react` 12.12.0; no Motion package because the lab has no shared agent-run animation or Motion imports. CI's stylesheet oracle is pinned to the same snapshot.

## Acceptance criteria
1. Every file in each existing shared package matches its selected immutable source; pins are regenerated with each package's command and regression-tested against the vendored files.
2. Shared TopMenu contains Inspector/Diagram navigation, neutral Mock/Real, Present, one View menu and a preserved Shelf/verification affordance. At >=900px controls occupy one <=64px row; at 599/600 and 375px navigation and tools are reachable through the Menu sheet.
3. Existing ModeModal reports the actual `/api/info` mode with its existing honest Mock/Real wording and keyboard dismissal. Presenter, Help, Talk track, version, Reset and failed-info paths remain usable without duplicate theme/text controls.
4. App-owned CSS uses shared tokens, neutral selection, text >=13px and app-only breakpoint fixes. Existing JSON, side-stripe and evidence behavior is preserved or made more accessible without changing simulation claims.
5. Baseline and final Node 26 suites, build, doctor, content-pack, CSS, pins, canonical UI patterns, Shelf, attribution, gitleaks and workflow checks run; production Chromium covers Mock runs, a hold/decision, diagram Simulate/Reset, desktop/compact/phone light/dark, keyboard/focus and available axe checks. Screenshots are inspected from the external scratch directory.
6. A separate reviewer receives the complete committed diff; P0-P3 findings are reproduced before repair and re-reviewed. A draft PR records evidence and any parked items, then required checks pass on its exact head. Never merge, deploy, call a tenant or modify other repositories except this lab's row in the loose status file.

## Unhappy paths
- Empty/failed metadata and API states remain announced and navigation remains usable.
- Real without owner configuration remains unavailable with its server reason; scenarios remain explicitly simulated in either mode. No Real requests are made in verification.
- Long names and 200% text wrap without clipping or horizontal page overflow; 599/600 and 899/900 boundaries keep navigation and focus reachable.
- Keyboard Escape closes mode, View, Help, Talk and phone overlays as appropriate; compact-to-desktop transitions do not strand focus.
- Empty, allowed, denied, pending/expired approval, retry and reset flows keep their existing results and evidence.

## Out of scope
Chat, an Agent-run tab, Flow evidence animation, business verticals/Story overlays/video (none exist), Real behavior changes, new Privilege objects, hosted mode, Docker/submodule/shared-source work and a new architecture/design system.

## Protected / must not break
Scenario decisions, scope/approval claims, raw evidence and redaction, diagram-studio data and movable boxes, Simulate/Speed/Reset, per-tab Real arming and the gateway-check-only Real path, zero unexpected outbound traffic, loopback/Host/origin guards, owned package tests and existing test IDs outside the renamed shared controls.

## Verification plan
Record pre-change failures and screenshot baselines. Prove repairs red-green against the old implementation where feasible and with mutations otherwise. Run heavy jobs through `air-test` when reachable, recording any fallback. Use an isolated HOME, `STANDALONE_ENV=/nonexistent/none`, a confirmed free port and a self-started production Mock server; verify `/api/info` first. Stop only owned processes. Publish an unmerged draft with full diff review and fresh checks; owner decides deployment and merge.
