# CLAUDE.md

Agent Gateway Inspector LAB (Tier: Tester, catalog D54, port 5850). An inspector for a simulated AI/agent gateway (PingOne Privilege) that allows, denies or holds agent tool calls for a human, keeps a decision buffer and a hash-chained audit trail, and is driven by an in-process stub gateway and three stub tool servers on loopback. In Mock everything is simulated; Real adds one check of the configured gateway (AGI_GW_*, read from the settings file and overlaid key by key by AGI_GW_* environment variables, which win), a tool list and, only when that list succeeds, a probe call. Details: [README.md](README.md), [docs/architecture.md](docs/architecture.md), [docs/safety.md](docs/safety.md). Presenter script: [docs/talk-track.md](docs/talk-track.md).

## Commands (from package.json)

```bash
npm ci
npm test            # server (node --test test/*.test.js) + web (vitest) + scripts/*.test.mjs
npm run build       # builds web/dist, served by the server itself
npm run doctor      # node 26, mode, bind, port range, policy tables, free ports (PORT=5865 npm run doctor to use another)
npm run reset       # POST /api/reset on the running app
npm run smoke       # minimum end-to-end check against the running app
npm run e2e         # headless Chromium on 5870; needs npm run build first (E2E_CHROMIUM=<binary> if the Playwright build is missing)
npm run content-pack  # generates and validates content-pack.json
node scripts/mutants.mjs   # source-level mutants of the release-claim code (slow; not in npm test)
npm start           # http://127.0.0.1:5850/ (PORT to change)
```

Port 5850; allowed range 5850-5899 (stubs 5851-5853, dev UI 5860, e2e 5870, tests 5861-5867 and 5880-5899). Docker: `HOST_PORT=5850 docker compose up --build -d` on OrbStack, never Docker Desktop. Node 26 only.

## Rules that bite here

- Mock/Real toggle in the header on every page, mode shown (the chip says `Mode: Mock` or `Mode: Real` from `/api/info` `source`, which the page re-reads on every poll), the page opens on a modal that says the same mode (Mock or Real). **Real is only the Privilege gateway check** (`POST /api/mode`, needs `AGI_GW_*`; `GET /api/info` reports `source` from the server's armed state, and the modal follows it). The engine's Live is refused (`GATEWAY_INSPECTOR_MODE=live`, `server/src/config.js` guards). The armed Real state is per tab (`server/src/armed.js`): `POST /api/mode` real returns `armToken`, the page keeps it in `sessionStorage` and `lib/arm.js` sends it as `x-arm-token` on every `fetch` of a string `/api/...` URL (the vendored gateway card included; a `Request` object or an absolute URL gets none, see the README); `/api/info`, `/api/gateway-check` and `/api/run-observability*` read the armed state for that token once per request, and a request without a currently armed token is Mock. Tokens are kept as hashes, expire after 10 idle minutes, are capped at 50, and are never in `/api/info`. Do not add a path that makes scenarios live without the owner. Settings: the shared file `~/Development/.env` (`STANDALONE_ENV` overrides), read with `util.parseEnv`, only `GATEWAY_INSPECTOR_MODE`; never a bare `MODE`, never `process.env.MODE`.
- Loopback only: bind `127.0.0.1`; keep the Host (421) and Origin/Sec-Fetch-Site (403) guards in front of every route, static files included.
- No real network, tenants or credentials in the repo, tests or fixtures; Real reads its gateway and agent key (AGI_GW_*) at run time from the settings file, with any AGI_GW_* environment variable overriding the same key in the file. The approval code is labelled demo data. No identifiers from other projects: only `.example` / `.invalid` hosts.
- Inert text: every agent or upstream string is redacted and shown as text (hidden characters as `[U+XXXX]`), never as markup.
- CSS: the vendored `web/src/styles/standalone-ui.css` is byte-for-byte from `AI-DEMO-Standalone/shared/`; never edit it here. `web/src/app.css` uses tokens only (no colour literals, no `prefers-color-scheme`, no `!important`, no italics, breakpoints 600/900). Check: `bash ~/Development/AI-DEMO-Standalone/scripts/check-css.sh .`
- Test scripts use globs, never directories (`node --test test/*.test.js`). Never parse `node:test` stdout; use the exit code.
- Never use `crypto.generateKeyPairSync` or async `generateKeyPair` for EC keys (SIGABRT on Node 20 in CI); use `createECDH` + `createPrivateKey`.
- The forbidden-strings history scan must print 0 (`git log -p --all | grep -cF -f ~/.config/demo-kit/forbidden-strings.txt`). Never print or copy that file. gitleaks runs in `.githooks/pre-commit`; do not bypass it.
- Product claims are UNVERIFIED unless sourced. The four scope layers, the hold outcome and single-use approvals are the Ping release claim (2026-11-02), UNVERIFIED on our tenant: the modal line says so on open and the "Four scope checks" heading carries the tag on every call, presenter mode included; the layer and hold names are lab-invented (no swagger field), and the approval field names are tagged as console swagger names, schema only.
- The claim holding the token id is `subject`, not `tokenId`: the redactor hides any field with `token` in its name.
- Policy lookups use `Object.hasOwn` or a `Map`, never an index by a user key. A new policy field needs a probe in `server/test/policymutation.test.js` that sees it change.
- The diagram is diagram-studio/1 data (rule 17): `server/diagrams/gateway-flow.json` and `gateway-flow-narrow.json`, validated at startup by `server/src/diagramData.js` (validator copied from diagram-studio, never edited), served by name at `GET /api/diagrams/:name`, fetched by `Flow.jsx`. No hand-built nodes or edges in the component. Edit both files together (the loader refuses files that disagree); `edge.ports` and `step.nodes` are small extensions the loader checks. It keeps rule 5: movable boxes, Simulate, Reset (also restores positions, from the header Reset too), speed.
- "What Privilege did" (Rule 25): the Run page shows the shared trace panel under the Run result. Its files are vendored byte-for-byte from `AI-DEMO-Standalone/shared/gateway-trace/` and pinned by `web/src/gateway-trace/gateway-trace.sha256` (`scripts/gateway-trace-pin.test.mjs` fails on a drifted copy): `web/src/gateway-trace/{GatewayTrace.jsx,gateway-trace.css,gateway-trace.test.jsx}` and `server/src/gatewayTrace.js`; never edit them here, change the canonical first. The lab's own builder is `server/src/callTrace.js`, called from `gateway.js` `view()`; `trace` rides on the run reply, `GET /api/calls/:id`, the decision and retry replies (never the call list). Honesty rule: this lab has no real gateway and makes no HTTP call, so the request and response are a lab-shaped rendering of the in-process call (host `agent-gateway.invalid`); every decision is `checked` because `policy.js` computed it in that order (a check never reached is `skipped`), the tool server's answer is `observed`, and nothing is ever `inferred` or presented as reported by a real gateway. A call still waiting for a human has no trace (null). The approval code never goes in a trace.
- "What each layer logged for this run" (Rule 27): the Run page shows the shared panel under the trace. Its files are vendored byte-for-byte from `AI-DEMO-Standalone/shared/run-observability/` and pinned by `web/src/run-observability/run-observability.sha256` (`scripts/run-observability.pin.test.mjs` runs `scripts/run-observability-checkPin.mjs`): `web/src/run-observability/*` and the core `server/src/runObservability.js`; never edit them here, change the canonical first. This lab reads no logs, so it vendors the core only (no readers file, no `RUN_OBS_*` setting anywhere, no Docker socket; a test pins that, comments included). The lab's own half is `server/src/runObs.js` (called from `gateway.js` `emit()` for every audit entry, and from `app.js` for a gateway check) and `web/src/components/RunObs.jsx`. Honesty rule: Mock rows are the audit entries the stub really stored (stamped once, row time = stdout time, never rebuilt by re-running a scenario, so an expiry row is stamped when the gateway noticed the lapse and says so); a hold is `info`, never a pass; the gateway row only repeats the policy engine's decision, so it is `info` and one decision is never counted twice (counts are check rows, not calls); Real is only `POST /api/gateway-check`, one `response` row per reply the lab received under Agent gateway (a call that did not complete is no row), a check whose probe got no reply is shown as partial, and nothing is ever `logged` (Reset keeps Real checks). One run per record, tagged by run id (gateway.js `runId`, like `scenarioId`: from runtime.js, never the API); a run is returned only in the mode it was made in. The stdout line uses none of the words the family's matchers read (no scenario name in the run id: `scope-exceeding` and `paused-expired` hold such words).
- No k8s manifests, no SE build, no hosted mode, no per-visitor workspaces (all removed; the SE build is deferred by the owner, 2026-10-31).

## Where the safety claims are pinned

- `server/test/safety.test.js`: zero non-loopback connections, upstream target guard, source scan, ports.
- `server/test/guards.test.js`: Host guard, CSRF, credential refusal.
- `server/test/gateway.test.js`, `policy.test.js`: pause/approve, deny by default, scope, rate limit.
- `server/test/scopelayers.test.js`, `hold.test.js`, `holdapi.test.js`, `policymutation.test.js`: the four scope layers, holds, single-use call-bound approvals, zero outbound, Reset, mutation of every policy field.
- `server/test/runObs.test.js`, `scripts/run-observability.pin.test.mjs`, `web/src/test/runObs.test.jsx`: the run record (one run per record, honest rows, the stdout line through the shared `classify()`, the mode stored on the run, the Real replies, a throwing recorder), the vendored pin, no reader or Docker socket.
- `server/test/audit.test.js`, `api.test.js`: append-only trail, tamper detection. `server/test/mode.test.js`: engine Live is refused, the settings reader takes one key.
- `server/test/static.test.js`, `web/src/test/`: UI CSP, inert text, code never rendered, the Mock/Real toggle, presenter mode.
- `scripts/compose.test.mjs`: loopback-only container publish. `scripts/docs.test.mjs`: docs match the code. `scripts/repo.test.mjs`: README standard, CSS standard, CI, Node 26, no k8s.

## Shelf and content pack

- Edit `content/terms.json` and `content/stories.json`, then `npm run content-pack` (regenerates and validates `content-pack.json`; do not hand-edit it).
- The shelf entry is `docs/shelf-entry.json` (port 5850, relative `composeFile`); `scripts/shelf-entry.test.mjs` checks it against `scripts/lib/shelf-registry-rules.mjs`. Change the port or id only with the shelf owner.
- Run check-drift, check-css and conformance by hand: `bash ~/Development/AI-DEMO-Standalone/scripts/check-drift.sh .`, `node ~/Development/demo-kit-base/scripts/conformance.mjs . --new`.
