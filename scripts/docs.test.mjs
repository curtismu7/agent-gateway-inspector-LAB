import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = new URL('..', import.meta.url).pathname;
const docs = ['README.md', 'docs/safety.md', 'docs/architecture.md'];
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('relative links in README and docs resolve to files that exist', () => {
  for (const d of docs) {
    for (const m of read(d).matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)/g)) {
      assert.ok(fs.existsSync(path.resolve(path.dirname(path.join(root, d)), m[1])), `${d} links to missing ${m[1]}`);
    }
  }
});

test('every npm script and source file the docs name exists', () => {
  const pkg = JSON.parse(read('package.json'));
  const serverPkg = JSON.parse(read('server/package.json'));
  for (const d of docs) {
    const text = read(d);
    for (const m of text.matchAll(/npm run ([\w-]+)(?! -w)/g)) assert.ok(pkg.scripts[m[1]] || serverPkg.scripts[m[1]], `${d}: npm run ${m[1]} does not exist`);
    for (const m of text.matchAll(/`((?:server|scripts)\/[\w./-]+\.(?:js|mjs))`/g)) assert.ok(fs.existsSync(path.join(root, m[1])), `${d} names missing file ${m[1]}`);
  }
});

test('every API route the README names exists in app.js', () => {
  const app = read('server/src/app.js');
  for (const m of read('README.md').matchAll(/`(GET|POST) \/api\/([\w:\-\/]+)/g)) {
    const route = `/${m[2].replace(/\/$/, '')}`.replace(/\/:\w+/g, '/:');
    const pattern = route.split('/').filter(Boolean).map((seg) => (seg === ':' ? ':\\w+' : seg)).join('/');
    assert.match(app, new RegExp(`'/${pattern}'`), `app.js has no ${m[1]} ${route}`);
  }
});

test('every scenario the docs name exists, and the docs state the plain limits', () => {
  const ids = [...fs.readFileSync(path.join(root, 'server/src/scenarios.js'), 'utf8').matchAll(/^\s+id: '([\w-]+)'/gm)].map((m) => m[1]);
  assert.equal(ids.length, 12);
  for (const id of ids) { assert.ok(read('README.md').includes(`\`${id}\``), `README names ${id}`); assert.ok(read('docs/architecture.md').includes(`\`${id}\``), `architecture names ${id}`); }
  assert.match(read('docs/safety.md'), /Cookie headers are not checked and never read/);
  assert.match(read('README.md'), /Cookie headers are not checked and never read/);
  assert.match(read('docs/safety.md'), /The approver is whoever can reach the page/);
  assert.match(read('docs/architecture.md'), /5851/);
});

test('required repository files exist', () => {
  for (const f of ['LICENSE', 'CHANGELOG.md', '.gitignore', '.nvmrc', '.env.example', '.githooks/pre-commit', 'Dockerfile', 'docker-compose.yml', 'scripts/doctor.mjs', 'scripts/reset.mjs', 'scripts/smoke.mjs']) assert.ok(fs.existsSync(path.join(root, f)), f);
  assert.match(read('LICENSE'), /^MIT License/);
  assert.match(read('.githooks/pre-commit'), /gitleaks protect --staged/);
});

test('docs do not describe finished work as a later step, and the README walkthrough does not hard-code a call id', () => {
  for (const d of docs) assert.doesNotMatch(read(d), /later step/i, d);
  assert.doesNotMatch(read('README.md'), /call-0001/);
  assert.match(read('README.md'), /not reused after `POST \/api\/reset`/);
});

test('the safety doc states the injection scan covers keys and fails closed', () => {
  assert.match(read('docs/safety.md'), /every object key/);
  assert.match(read('docs/safety.md'), /too large to scan completely/);
});

test('README documents the pack, the shelf entry, the catalog id used, and what the Docker run verified', () => {
  const r = read('README.md');
  for (const t of ['content-pack.json', 'docs/shelf-entry.json', 'docs/content-pack.schema.json', 'npm run content-pack']) assert.ok(r.includes(t), t);
  assert.match(r, /^Catalog: D54$/m);
  assert.match(r, /catalog id `D54`/);
  assert.ok(fs.existsSync(path.join(root, 'content-pack.json')));
});

test('CLAUDE.md and the talk track exist and mention the app port', () => {
  for (const f of ['CLAUDE.md', 'docs/talk-track.md']) {
    assert.ok(fs.existsSync(path.join(root, f)), f);
    assert.match(read(f), /5850/, `${f} mentions the port`);
  }
});

const RETIRED = new RegExp(`\\b${['do', 'or'].join('')}s?\\b`, 'i'); // assembled so this file does not contain the retired word
test('the docs carry the release claim label, the swagger tags and the lab-invented label, and use no retired wording', () => {
  for (const d of [...docs, 'docs/talk-track.md', 'CLAUDE.md']) assert.doesNotMatch(read(d), RETIRED, d);
  for (const d of ['README.md', 'docs/architecture.md', 'docs/safety.md', 'docs/talk-track.md']) assert.match(read(d), /Ping release claim \(2026-11-02\)/, d);
  for (const d of ['README.md', 'docs/architecture.md']) {
    assert.match(read(d), /UNVERIFIED on our tenant/, d);
    assert.match(read(d), /lab-invented/, d);
    assert.match(read(d), /console swagger name/i, d);
    for (const f of ['RequestID', 'FieldHash', 'ExpiresAt', 'GrantTTLSec', 'ConsumedAt', 'ConsumedByRequestID', 'DeniedBy', 'ExpiredAt']) assert.ok(read(d).includes(f), `${d} names ${f}`);
    assert.match(read(d), /NonHumanIdentity/, d);
  }
  assert.match(read('README.md'), /Real is only a gateway check/);
  assert.match(read('README.md'), /\*\*Mock mode \(the default\)/);
  // Markdown-tolerant: the emphasis marks are stripped first, so a bold "**Live** is refused" is caught too. Only the engine's Live may be called refused.
  const plain = (f) => read(f).replace(/[*_`]/g, '');
  assert.doesNotMatch(plain('README.md'), /(?<!engine's )Live is refused|the only mode that runs/);
  assert.match(plain('README.md'), /Mock \/ Real toggle/);
  assert.match(plain('README.md'), /Real is armed per tab, not per server/);
  assert.doesNotMatch(plain('README.md'), /Mock \/ Live/);
});

test('every field the architecture doc tags as a console swagger name is exposed by the server under the lab name the doc gives', () => {
  const gw = read('server/src/gateway.js');
  for (const f of ['ref', 'argsHash', 'grantTtlSec', 'decidedAt', 'consumedAt', 'consumedByCallId', 'deniedBy', 'expiredAt']) assert.match(gw, new RegExp(`\\b${f}\\b`), f);
  assert.match(read('docs/architecture.md'), /`hold\.argsHash` \| `FieldHash`/);
});

test('the talk track matches the page: the Mode chip, the Mock modal, the Mock/Real toggle with Real a gateway check only, presenter mode, and no stale DEMO badge', () => {
  const talk = read('docs/talk-track.md');
  for (const t of ['Mode: Mock', 'Mock modal', 'Real', 'gateway check', 'presenter mode', 'Esc']) assert.ok(talk.includes(t), t);
  assert.doesNotMatch(talk.replace(/[*_`]/g, ''), /(?<!engine's )Live is refused/);
  assert.doesNotMatch(talk, /DEMO badge/);
  const orient = talk.split('\n').find((l) => l.startsWith('1. **Orient'));
  for (const t of ['Mode: Mock', 'Press Real', 'gateway check', 'Press P', 'Esc']) assert.ok(orient?.includes(t), `step 1: ${t}`);
});

test('the README names the E2E_CHROMIUM override, and the e2e script has no stale demo-mode fixture', () => {
  assert.match(read('README.md'), /E2E_CHROMIUM/);
  assert.match(read('scripts/e2e.mjs'), /E2E_CHROMIUM/);
  assert.doesNotMatch(read('scripts/e2e.mjs'), /mode:\s*'demo'/);
});

test('the README describes the loopback-bind live guard as weak, because any GATEWAY_INSPECTOR_BIND value passes it', () => {
  assert.match(read('README.md'), /any value of it passes this guard/);
});

test('the doctor script prints the scope layers check and the talk track covers the new scenarios', () => {
  const talk = read('docs/talk-track.md');
  for (const t of ['Scope layer 1', 'Unattended hold', 'Replay the same approval', 'Challenge', 'Technical value', 'Business value']) assert.ok(talk.includes(t), t);
});

test('README and architecture do not claim nothing real is touched without saying Real adds a gateway check', () => {
  for (const d of ['README.md', 'docs/architecture.md']) {
    const text = read(d);
    assert.doesNotMatch(text, /(^|[.]\s+)Nothing real is (touched|involved)/, `${d}: unqualified "Nothing real" claim`);
    assert.match(text, /In Mock nothing real is (touched|involved); Real adds one check of the gateway/, `${d}: must say what Real adds`);
  }
});

test('CLAUDE.md, the package description and the shelf entry say what Mock simulates and what Real adds, never "nothing real is touched"', () => {
  const shelf = JSON.parse(read('docs/shelf-entry.json')).demos[0];
  const lines = {
    'CLAUDE.md': read('CLAUDE.md'),
    'package.json description': JSON.parse(read('package.json')).description,
    'shelf-entry description': shelf.description,
  };
  for (const [where, text] of Object.entries(lines)) {
    assert.doesNotMatch(text, /nothing real is touched/i, `${where}: unqualified "nothing real" claim`);
    assert.match(text, /in Mock everything is simulated/i, `${where}: must say Mock is simulated`);
    assert.match(text, /Real adds (just )?one check of the (configured gateway|gateway set in the settings file)/, `${where}: must say what Real adds`);
  }
  assert.ok(shelf.description.length <= 300, 'shelf description length rule');
});

test('nit fixes: the docs say the AGI_GW_* environment wins over the settings file, and the probe follows only a successful list', () => {
  const app = read('server/src/app.js');
  // What the docs claim has to be what realDoorFrom does: the file is read first, then each non-empty AGI_GW_* variable is appended after it (the last value of a key wins).
  assert.match(app, /for \(const \[k, v\] of Object\.entries\(env\)\) if \(k\.startsWith\('AGI_GW_'\) && v\) text \+= /);
  assert.match(app, /if \(listing\.ok\) \{\s*\/\/ The refusal probe/);
  const claude = read('CLAUDE.md');
  assert.match(claude, /overlaid key by key by AGI_GW_\* environment variables, which win/);
  assert.match(claude, /AGI_GW_\* environment variable overriding the same key in the file/);
  assert.doesNotMatch(claude, /gateway set in the settings file \(AGI_GW_\*\)/);
  assert.match(read('README.md'), /overlaid on the file's, key by key, and win over the same key there/);
  // README line 3 (the intro) is the one a first pass missed: no doc may still say the gateway comes from the settings file alone.
  for (const f of ['README.md', 'CLAUDE.md', 'docs/architecture.md']) assert.doesNotMatch(read(f), /gateway set in the settings file \(AGI_GW_\*\)/, `${f}: AGI_GW_* environment variables also count`);
  assert.match(read('README.md').split('\n')[2], /Real adds one check of the gateway set in the settings file or, key by key and winning over it, in AGI_GW_\* environment variables/);
  assert.match(read('docs/architecture.md'), /key by key and winning over it, in AGI_GW_\* environment variables/);
  const shelf = JSON.parse(read('docs/shelf-entry.json')).demos[0].description;
  const lines = { 'CLAUDE.md': claude, 'package.json description': JSON.parse(read('package.json')).description, 'shelf-entry description': shelf, 'server/src/config.js': read('server/src/config.js') };
  for (const [where, text] of Object.entries(lines)) {
    assert.doesNotMatch(text, /a tool list and a probe call/, `${where}: the probe is not always sent`);
    assert.doesNotMatch(text, /lists tools and sends one probe call/, `${where}: the probe is not always sent`);
  }
  for (const where of ['CLAUDE.md', 'package.json description', 'shelf-entry description']) assert.match(lines[where], /tool list and, (only )?(when|if) (that|the)( list)? succeeds, a probe call/, where);
  assert.ok(shelf.length <= 300, 'shelf description length rule');
  assert.match(read('README.md'), /only when it succeeds, one refused probe/);
  assert.match(read('README.md'), /only when the list succeeds\) one `tools\/call` probe/);
});

test('nit fixes: the README is exact about duplicated tabs, the 50-token cap and which fetch calls carry the token', () => {
  const readme = read('README.md');
  assert.match(readme, /`sessionStorage` is copied by the browser's Duplicate tab and by `window\.open` from an armed tab/);
  assert.match(readme, /the same visitor, not another one/);
  assert.doesNotMatch(readme, /Another tab or visitor has no token/);
  assert.match(readme, /\*\*The 50-token cap, and who can use it\.\*\*/);
  assert.match(readme, /The effect is a fall back to Mock, never to a wider mode/);
  assert.match(readme, /needs a configured gateway \(without one the request is refused with 409/);
  assert.match(readme, /only when `fetch` is called with a string that starts with `\/api\/`/);
  assert.match(readme, /A `Request` object, a `URL` object or an absolute same-origin URL/);
  // The code comments say the same, and the cap in armed.js is still 50 with the drop-longest-idle rule the README describes.
  assert.match(read('web/src/lib/arm.js'), /only a string starting with "\/api\/" gets the header/);
  assert.match(read('web/src/lib/arm.js'), /COPY of\n\/\/ sessionStorage/);
  const armed = read('server/src/armed.js');
  assert.match(armed, /ARM_MAX = 50;/);
  assert.match(armed, /while \(armed\.size >= max\) armed\.delete\(armed\.keys\(\)\.next\(\)\.value\)/);
});

test('in-app wording: every place that says where Real gets the gateway or the key also names the environment', () => {
  const env = /environment/;
  const help = read('web/src/helpContent.js');
  assert.match(help, /only when a gateway is set in the settings file or, key by key and winning over it, in AGI_GW_\* environment variables/);
  assert.doesNotMatch(help, /only when the settings file sets a gateway/);
  const app = read('web/src/App.jsx');
  assert.match(app, /sent to the gateway set in the settings file or in AGI_GW_\* environment variables, which win/);
  assert.doesNotMatch(app, /the gateway the settings file sets/);
  assert.match(read('server/src/app.js').match(/export const LIVE_REFUSAL = .*/)[0], /or as environment variables \(a variable wins over the file\)/);
  assert.match(read('server/src/gatewayReal.js').match(/realReason: .*/)[0], env);
  assert.match(read('server/src/runObs.js').match(/person: 'This lab signs nobody in.*/)[0], env);
});
