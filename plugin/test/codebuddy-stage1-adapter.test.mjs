// @test-group engine
// plugin/test/codebuddy-stage1-adapter.test.mjs — gap-codebuddy-mcp-phase0-probe (goal AC-954).
//
// What this file judges, and what it leaves to the real probes:
//   • THE VERDICT MACHINERY (with a scripted fake `codebuddy`): a healthy client, a client that
//     reports ✓ for everything, a client that never connects, a missing client, a corrupted
//     config, a server that cannot spawn, a server that refuses initialize, and a server whose
//     tools/list fails — each must land in its own cell of {passed, failed, not-evaluated} with a
//     non-empty reason, and a ✓ produced without a real handshake must never pass.
//   • THE ISOLATION + MODEL-SERVICE PROOFS: the user's `~/.codebuddy` config files are compared
//     byte-for-byte before/after, every spawned CLI is recorded with HOME/CODEBUDDY_CONFIG_DIR
//     redirected, and zero model-capable argv may appear.
//   • THE COMPOSED EVIDENCE FILE: `docs/evidence/codebuddy-phase0-measurement.json` is read back
//     from its committed path and must carry the commands, isolated scope, version, per-check
//     states, raw readings, and a reason for EVERY not-evaluated dimension.
//
// ⛔ NOT here: the real CodeBuddy client. That reading lives in the committed evidence file, which
//    was produced by running both probes against the installed CLI 2.190.0 (a fixture that
//    fabricates a client's handshake would prove our parser, not the client — 硬规则 4 推论三).
//    The tests here run a REAL Quay MCP server (`packages/quay-native`) through the probe, so the
//    declaration resolution, proxy instrumentation and tool count are exercised end to end.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(pluginDir, '..');
const compatProbe = path.join(pluginDir, 'scripts', 'codebuddy-compat-probe.ts');
const pathProbe = path.join(pluginDir, 'scripts', 'codebuddy-mcp-path-probe.ts');
const evidenceFile = path.join(repoRoot, 'docs', 'evidence', 'codebuddy-phase0-measurement.json');
const nativeProvider = path.join(repoRoot, 'packages', 'quay-native', 'bin', 'quay-native.ts');
const NODE = process.execPath;

// Every temp root this file creates is recorded here and removed once, after the last test —
// the carrier-array + after() pairing the tmp-leak check requires.
const CREATED_TEMP_DIRS = [];
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

function runNode(script, args, opts = {}) {
  return spawnSync(NODE, ['--no-warnings', '--experimental-strip-types', script, ...args], {
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 180_000,
    cwd: opts.cwd ?? repoRoot,
    env: { ...process.env, ...(opts.env ?? {}) },
  });
}

function parseJsonOut(result, label) {
  try {
    return JSON.parse(result.stdout);
  } catch {
    assert.fail(`${label}: stdout is not JSON (exit ${result.status}): ${(result.stdout || result.stderr).slice(0, 600)}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// The scripted CLI. It reproduces the MEASURED shapes of CodeBuddy 2.190.0 (2026-12-10):
//   · `mcp add-json -s user NAME JSON` writes `<CODEBUDDY_CONFIG_DIR>/.mcp.json`
//   · `mcp add NAME -- CMD ARGS` writes local scope into `<CODEBUDDY_CONFIG_DIR>/.codebuddy.json`
//   · `mcp list` prints a health-check header + one line per server on STDOUT; project-scoped
//     servers are printed as `Needs approval` on STDERR; a corrupt user config makes it print
//     "No MCP servers configured." (measured: the corruption is NOT named).
// Modes: healthy · never-connect · always-connected · corrupt-still-lists.
// ─────────────────────────────────────────────────────────────────────────────────────────────
function fakeCodebuddy(dir, { mode = 'healthy', version = '9.9.9' } = {}) {
  const bin = path.join(dir, 'codebuddy');
  const invocationLog = path.join(dir, 'invocations.log');
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(invocationLog)}, JSON.stringify(argv) + '\\n');
const MODE = ${JSON.stringify(mode)};
const configDir = process.env.CODEBUDDY_CONFIG_DIR;
if (argv.includes('--version')) { process.stdout.write(${JSON.stringify(version)} + '\\n'); process.exit(0); }
if (argv[0] !== 'mcp') { process.stderr.write('fake: unsupported argv ' + argv.join(' ') + '\\n'); process.exit(2); }

const readJson = (file) => {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return { present: false, ok: true, servers: {} }; }
  try { return { present: true, ok: true, servers: JSON.parse(raw).mcpServers || {} }; }
  catch { return { present: true, ok: false, servers: {} }; }
};
const userFile = path.join(configDir, '.mcp.json');
const localFile = path.join(configDir, '.codebuddy.json');
const projectFile = path.join(process.cwd(), '.mcp.json');
const writeServers = (file, servers) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ mcpServers: servers }, null, 2) + '\\n');
};
// Local scope is PER-PROJECT: { projects: { "<cwd>": { mcpServers } } } (measured shape).
const readLocalFor = (cwd) => {
  let raw; try { raw = fs.readFileSync(localFile, 'utf8'); } catch { return {}; }
  let parsed; try { parsed = JSON.parse(raw); } catch { return {}; }
  return (parsed.projects && parsed.projects[cwd] && parsed.projects[cwd].mcpServers) || {};
};
const writeLocalFor = (cwd, servers) => {
  let parsed = { projects: {} };
  try { parsed = JSON.parse(fs.readFileSync(localFile, 'utf8')); } catch {}
  parsed.projects = parsed.projects || {};
  parsed.projects[cwd] = { mcpServers: servers, disabledMcpServers: [] };
  fs.mkdirSync(path.dirname(localFile), { recursive: true });
  fs.writeFileSync(localFile, JSON.stringify(parsed, null, 2) + '\\n');
};

if (argv[1] === 'add-json') {
  const scopeIdx = argv.indexOf('-s');
  const scope = scopeIdx >= 0 ? argv[scopeIdx + 1] : 'local';
  const positional = scopeIdx >= 0 ? argv.slice(2).filter((_, i) => i !== scopeIdx - 2 && i !== scopeIdx - 1) : argv.slice(2);
  const name = positional[0];
  const entry = JSON.parse(positional[1]);
  // ── premise-ABSENT arm (B3b): the client ACCEPTS the add and then never lists the two negative-arm
  // servers. That is the state the CI host was in on 2026-12-16 (the probe's spawnFailure arm came
  // back 'not-evaluated' while the test demanded 'failed'); constructing it here makes the third
  // value reachable on EVERY host instead of depending on which host the suite happens to run on.
  if (MODE === 'drop-negative-arms' && (name === 'phase0-nospawn' || name === 'phase0-fail-init')) {
    process.stdout.write('Added stdio MCP server ' + name + ' to ' + scope + ' config\\n');
    process.exit(0);
  }
  if (scope === 'local') {
    const servers = readLocalFor(process.cwd());
    servers[name] = entry;
    writeLocalFor(process.cwd(), servers);
  } else {
    const file = scope === 'user' ? userFile : projectFile;
    const current = readJson(file);
    const servers = current.ok ? current.servers : {};
    servers[name] = entry;
    writeServers(file, servers);
  }
  process.stdout.write('Added stdio MCP server ' + name + ' to ' + scope + ' config\\n');
  process.exit(0);
}
if (argv[1] === 'add') {
  const sep = argv.indexOf('--');
  const name = argv[2];
  const command = argv[sep + 1];
  const args = argv.slice(sep + 2);
  const servers = readLocalFor(process.cwd());
  servers[name] = { type: 'stdio', command, args };
  writeLocalFor(process.cwd(), servers);
  process.stdout.write('Added stdio MCP server ' + name + ' to local config\\n');
  process.exit(0);
}
if (argv[1] === 'list') {
  process.stdout.write('Checking MCP server health...\\n');
  const user = readJson(userFile);
  const local = { ok: true, servers: readLocalFor(process.cwd()) };
  if (user.present && !user.ok && MODE !== 'corrupt-still-lists') {
    process.stdout.write('No MCP servers configured. Use \\\`codebuddy mcp add\\\` to add a server.\\n');
    process.exit(0);
  }
  const merged = { ...(user.ok ? user.servers : {}), ...(local.ok ? local.servers : {}) };
  if (user.present && !user.ok && MODE === 'corrupt-still-lists') merged['phase0-shim'] = { command: process.execPath, args: [] };
  for (const [name, entry] of Object.entries(merged)) {
    const line = name + ': ' + [entry.command, ...(entry.args || [])].join(' ');
    if (MODE === 'always-connected' || MODE === 'drop-negative-arms') { process.stdout.write(line + ' - ✓ Connected\\n'); continue; }
    if (MODE === 'never-connect') { process.stdout.write(line + ' - ✗ Failed to connect\\n'); continue; }
    const proc = spawnSync(entry.command, entry.args || [], {
      input: [
        JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name, version: '1.0.0' } } }),
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      ].join('\\n') + '\\n',
      encoding: 'utf8',
      timeout: 30000,
      cwd: process.cwd(),
      env: { ...process.env, ...(entry.env || {}) },
    });
    let initialized = false;
    let tools = false;
    for (const raw of String(proc.stdout || '').split('\\n')) {
      if (!raw.trim()) continue;
      let msg; try { msg = JSON.parse(raw); } catch { continue; }
      if (msg.id === 0 && msg.result && msg.result.serverInfo) initialized = true;
      if (msg.id === 1 && msg.result && Array.isArray(msg.result.tools)) tools = true;
    }
    process.stdout.write(line + ' - ' + (initialized && tools ? '✓ Connected' : '✗ Failed to connect') + '\\n');
  }
  const project = readJson(projectFile);
  if (project.ok) {
    for (const name of Object.keys(project.servers)) process.stderr.write(name + ': Needs approval\\n');
  }
  process.exit(0);
}
process.stderr.write('fake: unsupported mcp subcommand\\n');
process.exit(2);
`,
  );
  fs.chmodSync(bin, 0o755);
  return { bin, invocationLog };
}

/** A temp HOME whose `.codebuddy/settings.json` is the "user config" the isolation check reads. */
function fakeHome() {
  const home = tmp('codebuddy-home-');
  fs.mkdirSync(path.join(home, '.codebuddy'), { recursive: true });
  fs.writeFileSync(path.join(home, '.codebuddy', 'settings.json'), JSON.stringify({ trustedDirectories: [home] }, null, 2));
  return home;
}

/** A temp Quay workspace whose `.quay/config.yml` declares the REAL native provider by absolute
 *  path, plus a tasks dir (a task store the server can list). */
function fakeWorkspace() {
  const ws = tmp('codebuddy-ws-');
  fs.mkdirSync(path.join(ws, '.quay'), { recursive: true });
  fs.mkdirSync(path.join(ws, 'tasks'), { recursive: true });
  fs.writeFileSync(
    path.join(ws, '.quay', 'config.yml'),
    [
      'providers:',
      '  native:',
      '    enabled: true',
      `    path: "${path.join(repoRoot, 'packages', 'quay-native')}"`,
      `    mcp_entry: ["node", "./bin/quay-native.ts", "mcp"]`,
      '    env:',
      `      QUAY_NATIVE_TASKS_DIR: "${path.join(ws, 'tasks')}"`,
      '',
    ].join('\n'),
  );
  return ws;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// A. the committed evidence file (read back from its own path)
// ─────────────────────────────────────────────────────────────────────────────────────────────

test('A1 docs/evidence/codebuddy-phase0-measurement.json is present, parseable, and reports both verdicts', () => {
  assert.ok(fs.existsSync(evidenceFile), `missing ${evidenceFile}`);
  const evidence = JSON.parse(fs.readFileSync(evidenceFile, 'utf8'));
  assert.equal(evidence.probe, 'codebuddy-phase0-measurement');
  assert.ok(Array.isArray(evidence.commands) && evidence.commands.length >= 2, 'the report must name the commands that produced it');
  assert.ok(evidence.commands.some((c) => c.includes('codebuddy-compat-probe.ts')), 'commands must name the compatibility probe');
  assert.ok(evidence.commands.some((c) => c.includes('codebuddy-mcp-path-probe.ts')), 'commands must name the mcp-path probe');
  assert.equal(evidence.verdicts.compatibility, 'passed', 'the committed evidence records a passing compatibility measurement');
  assert.equal(evidence.verdicts.mcpPath, 'passed', 'the committed evidence records a passing mcp-path measurement');
  assert.equal(evidence.assertMeasured.ok, true, 'the evidence asserts a complete measurement');
  assert.equal(typeof evidence.codebuddy.version, 'string', 'the installed client version is recorded');
  assert.ok(evidence.currentUserConfig && typeof evidence.currentUserConfig.state === 'string', 'the CURRENT user config state is its own cell');
  assert.ok(evidence.isolatedScope && evidence.isolatedScope.configDir, 'the isolated scope is recorded');
});

test('A2 every not-evaluated dimension in the evidence carries a non-empty reason', () => {
  const evidence = JSON.parse(fs.readFileSync(evidenceFile, 'utf8'));
  assert.ok(Array.isArray(evidence.notEvaluated), 'notEvaluated must be an array');
  for (const entry of evidence.notEvaluated) {
    assert.equal(typeof entry.dimension, 'string');
    assert.ok(entry.dimension.length > 0);
    assert.equal(typeof entry.reason, 'string');
    assert.ok(entry.reason.trim().length > 0, `${entry.dimension}: a not-evaluated dimension without a reason is an absence dressed as a reading`);
  }
  // The two dimensions Phase 0 deliberately does not attempt must be declared, not omitted.
  const names = evidence.notEvaluated.map((e) => e.dimension);
  assert.ok(names.some((n) => n.includes('projectScopeInSession')), 'project-scope-in-session must be recorded as not-evaluated');
  assert.ok(names.some((n) => n.includes('modelRoundTripToolDiscovery')), 'model-session tool discovery must be recorded as not-evaluated');
});

test('A3 the evidence carries the real positive-control readings and both proofs', () => {
  const evidence = JSON.parse(fs.readFileSync(evidenceFile, 'utf8'));
  const control = evidence.quayPositiveControl;
  assert.equal(control.initializeRequest.seen, true, 'the CLIENT sent initialize (read from the proxy log)');
  assert.equal(control.initializeResponse.ok, true, 'the Quay server answered initialize');
  assert.ok(control.toolsResponse.count > 0, `tool count must be a positive reading, got ${control.toolsResponse.count}`);
  assert.ok(control.toolsResponse.names.includes('task_list'), 'the Quay task-management tools must be among the discovered tools');
  assert.ok(control.proxySpawn.cwd, 'the spawn cwd is a measured value');
  assert.equal(evidence.negativeControls.failInit.state, 'passed', 'the initialize-refusal control must be distinguished');
  assert.equal(evidence.negativeControls.toolsError.state, 'passed', 'the tools-error control must be distinguished by the proxy judge');
  const model = evidence.modelServiceProof;
  assert.equal(model.compatibility.modelCapableInvocations, 0, 'no model-capable invocation may be made');
  assert.equal(model.mcpPath.modelCapableInvocations, 0, 'no model-capable invocation may be made');
  assert.equal(model.mcpPath.allInvocationsRedirected, true, 'every spawned CLI must run under the isolated env');
  assert.deepEqual(evidence.isolationProof.compatibility.differences, [], 'the user config must be byte-identical');
  assert.deepEqual(evidence.isolationProof.mcpPath.differences, [], 'the user config must be byte-identical');
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// B. codebuddy-compat-probe — the verdict cells
// ─────────────────────────────────────────────────────────────────────────────────────────────

test('B1 --help exits 0 and names the client flag; an unknown flag exits 2', () => {
  const help = runNode(compatProbe, ['--help'], { timeoutMs: 60_000 });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--codebuddy/);
  assert.match(help.stdout, /--assert-measured/);
  const bad = runNode(compatProbe, ['--unknown-flag'], { timeoutMs: 60_000 });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown argument/i);
});

test('B2 a healthy client ⇒ passed; every check and every negative arm takes a reading', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin, invocationLog } = fakeCodebuddy(dir, { mode: 'healthy' });
  const home = fakeHome();
  const r = runNode(compatProbe, ['--json', '--codebuddy', bin, '--timeout', '30'], { env: { HOME: home }, timeoutMs: 180_000 });
  const report = parseJsonOut(r, 'B2');
  assert.equal(r.status, 0, `expected exit 0, got ${r.status}: ${r.stderr.slice(0, 400)}`);
  assert.equal(report.verdict, 'passed');
  assert.equal(report.measured, true);
  for (const [name, check] of Object.entries(report.checks)) assert.equal(check.state, 'passed', `${name}: ${check.detail}`);
  for (const [name, arm] of Object.entries(report.arms)) assert.equal(arm.state, 'passed', `arm ${name}: ${arm.detail}`);
  assert.equal(report.arms.badConfig.diagnosticNamed, false, 'the fake mimics the measured "silently treats a corrupt config as empty" behaviour');
  assert.equal(report.arms.spawnFailure.failureDetected, true);
  assert.equal(report.arms.initializeFailure.failureDetected, true);
  // ⛔ The three status assertions below carry the probe's OWN list reading in their failure
  // message. Measured 2026-12-29 (run 52463258189): this arm went red once in eight runs with
  // `actual: null, expected: 'connected'`, and the bare `assert.equal` threw away the only thing
  // that could classify it — `codebuddy mcp list`'s own exit code and output. `null` here means
  // "the shim row was not in the list", which is EITHER a 30 s timeout under load (a window) OR the
  // fake/host really not listing it (a defect). Without the reading the two are indistinguishable,
  // and the next occurrence would be equally unclassifiable (硬规则 3b).
  const nestedList = (report.listRuns ?? []).find((r) => r.label === 'nested-cwd-after-user-scope');
  const listEvidence = `list run: exit=${nestedList?.exit} stdout=${JSON.stringify((nestedList?.stdout ?? '').slice(0, 300))} stderr=${JSON.stringify((nestedList?.stderr ?? '').slice(0, 200))}`;
  assert.equal(report.configurationScopes.user.observedStatus, 'connected', `user scope — ${listEvidence}`);
  assert.equal(report.configurationScopes.local.observedStatus, 'connected', `local scope — ${listEvidence}`);
  assert.equal(report.configurationScopes.project.observedStatus, 'needs-approval', `project scope — ${listEvidence}`);
  assert.equal(report.configurationScopes.project.visibleFromNested, false, 'project scope is listed from the project dir only');
  assert.equal(report.currentUserConfig.state, 'present-unconfigured', 'the isolated HOME has no MCP servers');
  assert.ok(fs.existsSync(invocationLog) && fs.readFileSync(invocationLog, 'utf8').trim().split('\n').length > 0, 'the fake recorded invocations');

  const assertMeasured = runNode(compatProbe, ['--json', '--assert-measured', '--codebuddy', bin, '--timeout', '30'], { env: { HOME: home }, timeoutMs: 180_000 });
  assert.equal(assertMeasured.status, 0, '--assert-measured must exit 0 on a complete passing measurement');
});

test('B3 a client that reports ✓ for EVERYTHING ⇒ failed (a ✓ without a handshake is not a pass)', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin } = fakeCodebuddy(dir, { mode: 'always-connected' });
  const r = runNode(compatProbe, ['--json', '--assert-measured', '--codebuddy', bin, '--timeout', '30'], { env: { HOME: fakeHome() }, timeoutMs: 180_000 });
  assert.equal(r.status, 1, `--assert-measured must fail the run, got ${r.status}`);
  const report = parseJsonOut(r, 'B3');
  assert.equal(report.verdict, 'failed');
  assert.equal(report.arms.spawnFailure.state, 'failed', 'a server that cannot spawn was reported healthy');
  assert.equal(report.arms.initializeFailure.state, 'failed', 'a server that refuses initialize was reported healthy');
  assert.ok(report.notEvaluatedReasons.length === 0 || report.notEvaluatedReasons.every((x) => x.trim().length > 0));
});

// ── B3b: the SAME arm with its premise ABSENT — the third value, constructed, not host-dependent ───
// The 2026-12-16 CI run (49812455801) failed here with
//   `actual: 'not-evaluated' / expected: 'failed'   a server that cannot spawn was reported healthy`
// i.e. the arm never got its two servers listed, and the probe said so in its own cell. That is the
// CORRECT three-valued behaviour (硬规则 3b); the DEFECT was this file demanding `failed` from a run
// whose premise was absent — which made the test a statement about the runner, not about the probe.
// Constructing the absent premise (the client accepts `add-json` and then never lists those two
// servers) makes both values reachable everywhere, and keeps the pair DISTINGUISHED rather than
// widening `failed` into "anything but passed".
test('B3b the same lying client with the negative-arm servers never LISTED ⇒ not-evaluated (named), never failed and never passed', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin } = fakeCodebuddy(dir, { mode: 'drop-negative-arms' });
  const r = runNode(compatProbe, ['--json', '--codebuddy', bin, '--timeout', '30'], { env: { HOME: fakeHome() }, timeoutMs: 180_000 });
  const report = parseJsonOut(r, 'B3b');
  for (const arm of ['spawnFailure', 'initializeFailure']) {
    const state = report.arms[arm].state;
    assert.notEqual(state, 'passed', `${arm}: a ✓ for an unlisted server must never pass`);
    assert.equal(state, 'not-evaluated', `${arm}: an arm whose servers were never listed is NOT-EVALUATED (its own value), got ${state}`);
    const detail = String(report.arms[arm].detail ?? '');
    assert.ok(detail.trim().length > 0, `${arm}: a not-evaluated arm must say WHY`);
    assert.match(detail, /not exercised|add exit|not listed/, `${arm}: the reason must name the absent premise, got ${JSON.stringify(detail)}`);
  }
  // The third value is not a weaker `failed`: the pair above and B3's `failed` must be mutually
  // exclusive states of the SAME field, so a probe that folded "could not exercise" into "failed"
  // (or into "passed") still reds one of the two tests.
  assert.notEqual(report.arms.spawnFailure.state, 'failed', 'the not-evaluated arm must not be dressed as failed');
});

test('B4 a client that keeps listing a server despite a corrupted config ⇒ badConfig arm fails', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin } = fakeCodebuddy(dir, { mode: 'corrupt-still-lists' });
  const r = runNode(compatProbe, ['--json', '--codebuddy', bin, '--timeout', '30'], { env: { HOME: fakeHome() }, timeoutMs: 180_000 });
  const report = parseJsonOut(r, 'B4');
  assert.equal(
    report.arms.badConfig.state,
    'failed',
    `a corrupted config reported as healthy must be a failed arm; detail=${report.arms.badConfig.detail} evidence=${JSON.stringify(report.arms.badConfig.evidence)} runs=${JSON.stringify(report.listRuns.map((x) => [x.label, x.stdout.slice(0, 200), x.stderr.slice(0, 200)]))}`,
  );
  assert.equal(report.arms.badConfig.failureDetected, false);
  assert.equal(r.status, 1);
});

test('B5 a missing client ⇒ not-evaluated (exit 3), reasons non-empty, and --assert-measured exits 1', () => {
  const missing = path.join(tmp('codebuddy-nope-'), 'codebuddy');
  const r = runNode(compatProbe, ['--json', '--codebuddy', missing, '--timeout', '10'], { env: { HOME: fakeHome() }, timeoutMs: 60_000 });
  assert.equal(r.status, 3, `expected exit 3, got ${r.status}`);
  const report = parseJsonOut(r, 'B5');
  assert.equal(report.verdict, 'not-evaluated');
  assert.equal(report.measured, false);
  assert.ok(report.notEvaluatedReasons.length > 0);
  assert.ok(report.notEvaluatedReasons.every((x) => x.trim().length > 0));
  assert.ok(report.notEvaluatedReasons.some((x) => /not found|no client|ENOENT/.test(x)), `reasons must name the missing client: ${report.notEvaluatedReasons.join(' | ')}`);
  const asserted = runNode(compatProbe, ['--json', '--assert-measured', '--codebuddy', missing, '--timeout', '10'], { env: { HOME: fakeHome() }, timeoutMs: 60_000 });
  assert.equal(asserted.status, 1, '--assert-measured turns an unmeasured run into a failed assertion');
});

test('B6 --no-live ⇒ not-evaluated with a reason, never a pass on an unread input', () => {
  const r = runNode(compatProbe, ['--json', '--no-live'], { env: { HOME: fakeHome() }, timeoutMs: 60_000 });
  assert.equal(r.status, 3);
  const report = parseJsonOut(r, 'B6');
  assert.equal(report.verdict, 'not-evaluated');
  assert.ok(report.notEvaluatedReasons.some((x) => /no-live/.test(x)));
});

test('B7 isolation + model-service proof: user config byte-identical, every spawn redirected, zero model-capable argv', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin } = fakeCodebuddy(dir, { mode: 'healthy' });
  const home = fakeHome();
  const settingsPath = path.join(home, '.codebuddy', 'settings.json');
  const before = fs.readFileSync(settingsPath);
  const r = runNode(compatProbe, ['--json', '--codebuddy', bin, '--timeout', '30'], { env: { HOME: home }, timeoutMs: 180_000 });
  const report = parseJsonOut(r, 'B7');
  assert.deepEqual(fs.readFileSync(settingsPath), before, 'the user config file must be untouched');
  assert.deepEqual(report.isolationProof.differences, []);
  assert.equal(report.isolationProof.configPaths.length >= 3, true);
  assert.ok(report.invocations.length > 0);
  for (const invocation of report.invocations) {
    assert.notEqual(invocation.homeDir, home, 'no CLI may run with the real HOME');
    assert.equal(invocation.blockedModelBaseUrl, report.modelServiceProof.blockedBaseUrl, 'every invocation must point at the discard model endpoint');
    assert.equal(invocation.modelCapable, false, `model-capable argv observed: ${invocation.argv.join(' ')}`);
  }
  assert.equal(report.modelServiceProof.modelCapableInvocations, 0);
  assert.equal(report.modelServiceProof.allInvocationsRedirected, true);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// C. codebuddy-mcp-path-probe — the Quay positive control and its judges
// ─────────────────────────────────────────────────────────────────────────────────────────────

test('C1 a healthy client against the REAL Quay MCP server ⇒ passed, with initialize + a real tool count', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin } = fakeCodebuddy(dir, { mode: 'healthy' });
  const ws = fakeWorkspace();
  const r = runNode(pathProbe, ['--json', '--workspace', ws, '--codebuddy', bin, '--timeout', '40'], { env: { HOME: fakeHome() }, timeoutMs: 240_000 });
  const report = parseJsonOut(r, 'C1');
  assert.equal(
    r.status,
    0,
    `expected exit 0, got ${r.status}: ${r.stderr.slice(0, 400)} checks=${JSON.stringify(Object.fromEntries(Object.entries(report.checks).map(([k, v]) => [k, [v.state, v.detail.slice(0, 200)]])))}`,
  );
  assert.equal(report.verdict, 'passed');
  assert.equal(report.measured, true);
  for (const [name, check] of Object.entries(report.checks)) assert.equal(check.state, 'passed', `${name}: ${check.detail}`);
  assert.deepEqual(report.declaration.argv.slice(-1), ['mcp']);
  assert.ok(report.declaration.argv.includes(nativeProvider), `the declaration must resolve to the provider script, got ${report.declaration.argv.join(' ')}`);
  assert.equal(report.quayPositiveControl.initializeRequest.seen, true);
  assert.equal(report.quayPositiveControl.initializeResponse.ok, true);
  assert.ok(report.quayPositiveControl.toolsResponse.count > 0);
  assert.ok(report.quayPositiveControl.toolsResponse.names.includes('task_list'));
  assert.equal(report.quayPositiveControl.proxySpawn.cwd, report.nestedCwd, 'the spawn cwd must be the nested session cwd');
  assert.equal(report.arms.failInit.state, 'passed');
  assert.equal(report.arms.toolsError.state, 'passed');
  assert.equal(report.dimensions.projectScopeInSession.state, 'not-evaluated');
  assert.ok(report.dimensions.projectScopeInSession.reason.trim().length > 0);
  assert.ok(report.notEvaluatedReasons.some((x) => /projectScopeInSession/.test(x)), 'the un-attempted dimension is listed, with its reason');
  // --assert-measured must agree.
  const asserted = runNode(pathProbe, ['--json', '--assert-measured', '--workspace', ws, '--codebuddy', bin, '--timeout', '40'], { env: { HOME: fakeHome() }, timeoutMs: 240_000 });
  assert.equal(asserted.status, 0);
});

test('C2 a client that never connects ⇒ failed (exit 1), never a pass by absence of an error', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin } = fakeCodebuddy(dir, { mode: 'never-connect' });
  const ws = fakeWorkspace();
  const r = runNode(pathProbe, ['--json', '--workspace', ws, '--codebuddy', bin, '--timeout', '40'], { env: { HOME: fakeHome() }, timeoutMs: 240_000 });
  const report = parseJsonOut(r, 'C2');
  assert.equal(r.status, 1, `expected exit 1, got ${r.status}`);
  assert.equal(report.verdict, 'failed');
  assert.equal(report.checks.codebuddyClient.state, 'failed');
  assert.notEqual(report.checks.tools.state, 'passed', 'no tools may be reported as discovered when the client never connected');
});

test('C3 a client that reports ✓ for everything ⇒ the negative controls fail the run', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin } = fakeCodebuddy(dir, { mode: 'always-connected' });
  const ws = fakeWorkspace();
  const r = runNode(pathProbe, ['--json', '--workspace', ws, '--codebuddy', bin, '--timeout', '40'], { env: { HOME: fakeHome() }, timeoutMs: 240_000 });
  const report = parseJsonOut(r, 'C3');
  assert.equal(r.status, 1, `expected exit 1, got ${r.status}`);
  assert.equal(report.verdict, 'failed');
  assert.equal(report.checks.negativeControls.state, 'failed');
  assert.equal(report.arms.failInit.state, 'failed', 'a failing initialize reported ✓ must be caught');
  assert.equal(report.checks.initialize.state, 'failed', 'no initialize response came through the proxy');
});

test('C4 a workspace with no launchable declaration ⇒ declaration check not-evaluated (exit 3)', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin } = fakeCodebuddy(dir, { mode: 'healthy' });
  const empty = tmp('codebuddy-empty-ws-');
  const r = runNode(pathProbe, ['--json', '--workspace', empty, '--codebuddy', bin, '--timeout', '20'], { env: { HOME: fakeHome() }, timeoutMs: 120_000 });
  assert.equal(r.status, 3, `expected exit 3, got ${r.status}`);
  const report = parseJsonOut(r, 'C4');
  assert.equal(report.verdict, 'not-evaluated');
  assert.equal(report.checks.declaration.state, 'not-evaluated');
  assert.ok(report.checks.declaration.detail.trim().length > 0);
});

test('C5 --no-live and a missing client both stay not-evaluated', () => {
  const ws = fakeWorkspace();
  const noLive = runNode(pathProbe, ['--json', '--no-live', '--workspace', ws], { env: { HOME: fakeHome() }, timeoutMs: 120_000 });
  assert.equal(noLive.status, 3);
  assert.equal(parseJsonOut(noLive, 'C5-no-live').verdict, 'not-evaluated');
  const missing = path.join(tmp('codebuddy-nope-'), 'codebuddy');
  const gone = runNode(pathProbe, ['--json', '--workspace', ws, '--codebuddy', missing, '--timeout', '10'], { env: { HOME: fakeHome() }, timeoutMs: 120_000 });
  assert.equal(gone.status, 3);
  const report = parseJsonOut(gone, 'C5-missing');
  assert.equal(report.verdict, 'not-evaluated');
  assert.ok(report.notEvaluatedReasons.some((x) => /no client|ENOENT/.test(x)));
});

test('C6 --evidence composes a report both probes can be read back from', () => {
  const dir = tmp('codebuddy-fake-');
  const { bin } = fakeCodebuddy(dir, { mode: 'healthy' });
  const ws = fakeWorkspace();
  const out = path.join(tmp('codebuddy-evidence-'), 'phase0.json');
  const r = runNode(pathProbe, ['--json', '--evidence', out, '--workspace', ws, '--codebuddy', bin, '--timeout', '40'], { env: { HOME: fakeHome() }, timeoutMs: 300_000 });
  const dbg = parseJsonOut(r, 'C6-debug');
  assert.equal(
    r.status,
    0,
    `expected exit 0, got ${r.status}: ${r.stderr.slice(0, 400)} checks=${JSON.stringify(Object.fromEntries(Object.entries(dbg.checks).map(([k, v]) => [k, [v.state, v.detail.slice(0, 200)]])))}`,
  );
  assert.ok(fs.existsSync(out), 'the evidence file must exist at the requested path');
  const evidence = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(evidence.probe, 'codebuddy-phase0-measurement');
  assert.equal(evidence.verdicts.compatibility, 'passed');
  assert.equal(evidence.verdicts.mcpPath, 'passed');
  assert.equal(evidence.assertMeasured.ok, true);
  assert.equal(evidence.quayPositiveControl.toolsResponse.ok, true);
  assert.ok(evidence.quayPositiveControl.toolsResponse.count > 0);
  for (const entry of evidence.notEvaluated) assert.ok(entry.reason.trim().length > 0, `${entry.dimension} needs a reason`);
  assert.equal(evidence.modelServiceProof.compatibility.modelCapableInvocations, 0);
  assert.equal(evidence.modelServiceProof.mcpPath.modelCapableInvocations, 0);
  assert.deepEqual(evidence.isolationProof.mcpPath.differences, []);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// D. the INSTALL surface (task gap-codebuddy-mcp-only-host-onboarding, AC3)
//    The installer writes ONE member of `<config dir>/.mcp.json`. Every arm below is a reading of
//    the FILE — sha256, the foreign entry's own bytes, the parse — never the installer's self-report.
// ─────────────────────────────────────────────────────────────────────────────────────────────

const installerTs = path.join(pluginDir, 'scripts', 'codebuddy-mcp-install.ts');
const selfcheckTs = path.join(pluginDir, 'scripts', 'codebuddy-stage1-selfcheck.ts');

function isoInstallDirs(prefix = 'codebuddy-install-') {
  const root = tmp(prefix);
  const home = path.join(root, 'home');
  const configDir = path.join(root, 'config');
  fs.mkdirSync(path.join(home, '.local', 'share', 'quay'), { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  // The stable dist the declaration expands to — an empty readable file is all the argv resolver reads.
  fs.writeFileSync(path.join(home, '.local', 'share', 'quay', 'quay.js'), '// fixture dist\n');
  return { root, home, configDir, configFile: path.join(configDir, '.mcp.json') };
}

const install = (dirs, ...args) =>
  runNode(installerTs, ['--json', '--config-dir', dirs.configDir, '--home', dirs.home, ...args], {
    env: { HOME: dirs.home, CODEBUDDY_CONFIG_DIR: dirs.configDir },
  });

const FOREIGN_TEXT =
  '{\n  "mcpServers": {\n    "foreign-entry": {\n      "command": "node",\n      "args": ["/opt/foreign/not-ours.mjs", "--serve"],\n      "env": {"FOREIGN_MARKER": "someone-else"}\n    }\n  }\n}\n';

test('D1 the installer adds exactly one member, is idempotent (byte reading), and --verify judges the installed state', () => {
  const dirs = isoInstallDirs();
  fs.writeFileSync(dirs.configFile, FOREIGN_TEXT);

  const first = install(dirs);
  assert.equal(first.status, 0, `${first.stdout}\n${first.stderr}`);
  const doc1 = parseJsonOut(first, 'D1-first');
  assert.equal(doc1.verdict, 'installed');
  assert.equal(doc1.readings.mergeMode, 'verbatim');

  const parsed = JSON.parse(fs.readFileSync(dirs.configFile, 'utf8'));
  const quay = parsed.mcpServers.quay;
  assert.equal(quay.command, 'node', 'the declaration command is preserved');
  assert.equal(quay.args[0], path.join(dirs.home, '.local', 'share', 'quay', 'quay.js'), '`~` is expanded to THIS machine\'s HOME');
  assert.deepEqual(quay.args.slice(1), ['mcp']);
  assert.deepEqual(Object.keys(parsed.mcpServers), ['foreign-entry', 'quay'], 'exactly one member was added');

  const sha1 = fs.readFileSync(dirs.configFile);
  const second = install(dirs);
  const doc2 = parseJsonOut(second, 'D1-second');
  assert.equal(second.status, 0);
  assert.equal(doc2.verdict, 'unchanged', 'a second install with the same declaration writes nothing');
  assert.ok(fs.readFileSync(dirs.configFile).equals(sha1), 'the file is byte-identical after the second install');

  const verify = install(dirs, '--verify');
  const doc3 = parseJsonOut(verify, 'D1-verify');
  assert.equal(verify.status, 0, `${verify.stdout}\n${verify.stderr}`);
  assert.equal(doc3.verdict, 'verified');
  assert.equal(doc3.checks.find((c) => c.name === 'server.registered').state, 'passed');
});

test('D2 a pre-existing foreign entry survives VERBATIM through install and verify; --uninstall round-trips byte-identically', () => {
  const dirs = isoInstallDirs();
  fs.writeFileSync(dirs.configFile, FOREIGN_TEXT);
  const foreignBlock = FOREIGN_TEXT.slice(FOREIGN_TEXT.indexOf('"foreign-entry"'), FOREIGN_TEXT.indexOf('}\n  }') + 1);

  install(dirs);
  const afterInstall = fs.readFileSync(dirs.configFile, 'utf8');
  assert.ok(afterInstall.includes(foreignBlock), 'the foreign entry must be byte-identical after install');

  install(dirs, '--verify');
  const afterVerify = fs.readFileSync(dirs.configFile, 'utf8');
  assert.equal(afterVerify, afterInstall, '--verify writes nothing at all');

  const un = install(dirs, '--uninstall');
  assert.equal(un.status, 0);
  assert.equal(parseJsonOut(un, 'D2-uninstall').verdict, 'uninstalled');
  assert.equal(fs.readFileSync(dirs.configFile, 'utf8'), FOREIGN_TEXT, 'install then uninstall returns the ORIGINAL bytes — the foreign entry was never reformatted');
});

test('D3 an unreadable/corrupt config is NOT-EVALUATED (exit 3) and the file is left untouched', () => {
  const dirs = isoInstallDirs();
  const corrupt = '{ "mcpServers": { "foreign-entry": { "command": "node" } '
  fs.writeFileSync(dirs.configFile, corrupt);

  const r = install(dirs);
  const doc = parseJsonOut(r, 'D3');
  assert.equal(r.status, 3, `a config that cannot be read must exit 3, got ${r.status}`);
  assert.equal(doc.verdict, 'not-evaluated');
  assert.ok(doc.checks.some((c) => c.state === 'not-evaluated' && /not JSON|mcpServers/.test(c.detail)), 'the refusal must NAME why');
  assert.equal(fs.readFileSync(dirs.configFile, 'utf8'), corrupt, 'a refused install must not touch the file');

  // Recovery arm: a readable config with the same foreign entry installs fine (the arm is not constant).
  fs.writeFileSync(dirs.configFile, FOREIGN_TEXT);
  assert.equal(install(dirs).status, 0);
});

test('D4 a declaration that is not the stable dist fails the declaration arm; a missing declaration is not-evaluated', () => {
  const dirs = isoInstallDirs();
  const badDecl = path.join(dirs.root, 'bad-mcp_config.json');
  fs.writeFileSync(badDecl, JSON.stringify({ mcpServers: { quay: { type: 'stdio', command: 'node', args: ['/opt/somewhere/quay.js', 'mcp'] } } }));
  const bad = install(dirs, '--declaration', badDecl);
  const doc = parseJsonOut(bad, 'D4-bad');
  assert.equal(bad.status, 1);
  assert.equal(doc.checks.find((c) => c.name === 'declaration.stableDist').state, 'failed');

  const gone = install(dirs, '--declaration', path.join(dirs.root, 'no-such-declaration.json'));
  assert.equal(gone.status, 3, 'an unreadable declaration is not-evaluated, never installed');
  assert.equal(parseJsonOut(gone, 'D4-gone').verdict, 'not-evaluated');
});

test('D5 --live reads the CLI row and a missing CLI is not-evaluated (never a pass)', () => {
  const dirs = isoInstallDirs();
  const fakeDir = tmp('codebuddy-install-fake-');
  const { bin } = fakeCodebuddy(fakeDir, { mode: 'always-connected' });
  const live = install(dirs, '--live', '--codebuddy', bin);
  const doc = parseJsonOut(live, 'D5-live');
  assert.equal(live.status, 0, `${live.stdout}\n${live.stderr}`);
  assert.equal(doc.checks.find((c) => c.name === 'live.mcpRow').state, 'passed');

  const missing = install(dirs, '--live', '--codebuddy', path.join(dirs.root, 'no-such-cli'));
  const d2 = parseJsonOut(missing, 'D5-missing');
  assert.equal(missing.status, 3, 'a missing client must not read as verified');
  assert.equal(d2.checks.find((c) => c.name === 'live.mcpRow').state, 'not-evaluated');
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// E. the SELFCHECK (task gap-codebuddy-mcp-only-host-onboarding, AC4/AC5)
//    The default-suite arm runs the REAL selfcheck with --no-live: it must reach NOT-EVALUATED on
//    its session arms with reasons, never a pass on an unread input. The full live reading (real
//    CodeBuddy from a nested cwd) is OPT-IN — it needs a vendored build and a signed-in CLI, and
//    the guide's §4.4 rule is that an unset opt-in is a NAMED skip, never a pass.
// ─────────────────────────────────────────────────────────────────────────────────────────────

test('E1 --no-live: the session arms are not-evaluated with reasons; the static arms still take real readings', () => {
  const r = runNode(selfcheckTs, ['--json', '--no-live'], { timeoutMs: 300_000 });
  const doc = parseJsonOut(r, 'E1');
  assert.equal(r.status, 3, `--no-live must exit 3, got ${r.status}`);
  assert.equal(doc.verdict, 'not-evaluated');
  for (const name of ['session.directConnect', 'session.tools']) {
    const c = doc.checks.find((x) => x.name === name);
    assert.equal(c.state, 'not-evaluated', `${name} must not pass without a live session`);
    assert.ok(c.detail.trim().length > 0, `${name} needs a non-empty reason`);
  }
  // The declaration + tracked-config arms read the REPO, so they are real readings even with --no-live.
  for (const name of ['declaration.codebuddy', 'declaration.skillsDelivered', 'declaration.executionSkillsFailClosed', 'config.tracked', 'config.stableDist', 'config.noMachinePath']) {
    assert.equal(doc.checks.find((x) => x.name === name).state, 'passed', `${name} must read the repo, not depend on the CLI`);
  }
});

test('E2 (opt-in) the REAL selfcheck: nested-cwd initialize naming the Quay task-management tools', (t) => {
  if (process.env.QUAY_TEST_LIVE_CODEBUDDY !== '1') {
    t.skip('QUAY_TEST_LIVE_CODEBUDDY is unset — the live CodeBuddy session reading is opt-in (a named skip, never a pass)');
    return;
  }
  // --require-phase0 is part of THIS arm: AC-955's runnable criterion is that exact invocation, and
  // the cross-judgment needs the live reading below, so it can only be taken here.
  const r = runNode(selfcheckTs, ['--json', '--require-phase0', 'docs/evidence/codebuddy-phase0-measurement.json'], { timeoutMs: 900_000 });
  const doc = parseJsonOut(r, 'E2');
  assert.equal(r.status, 0, `the live selfcheck must pass: ${JSON.stringify(doc.checks.map((c) => [c.name, c.state, c.detail.slice(0, 200)]))}`);
  assert.equal(doc.checks.find((c) => c.name === 'session.tools').state, 'passed');
  assert.match(doc.checks.find((c) => c.name === 'session.tools').detail, /task_list\/task_get\/task_write\/task_check/);
  assert.equal(doc.checks.find((c) => c.name === 'install.foreignEntryVerbatim').state, 'passed');
  assert.equal(doc.checks.find((c) => c.name === 'install.idempotent').state, 'passed');
  assert.equal(doc.checks.find((c) => c.name === 'isolation.userConfigUntouched').state, 'passed');
  assert.equal(doc.checks.find((c) => c.name === 'isolation.zeroModelCalls').state, 'passed');
  // The Phase 0 report is CONSUMED and cross-judged against the live reading taken above.
  for (const name of ['phase0.consumed', 'phase0.taskManagementTools', 'phase0.initialize', 'phase0.nestedCwd', 'phase0.dimensionsNotAttempted']) {
    const c = doc.checks.find((x) => x.name === name);
    assert.ok(c, `${name} must be present when --require-phase0 is given`);
    assert.equal(c.state, 'passed', `${name}: ${c.detail}`);
  }
  assert.match(doc.checks.find((c) => c.name === 'phase0.taskManagementTools').detail, /absent from live = \[\]/);
});

test('E3 an UNAUTHENTICATED client is not-evaluated (named reason), never failed and never passed', () => {
  const dir = tmp('codebuddy-unauth-');
  const bin = path.join(dir, 'codebuddy');
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
const argv = process.argv.slice(2);
if (argv.includes('--version')) { process.stdout.write('2.190.0\\n'); process.exit(0); }
if (argv[0] === 'mcp' && argv[1] === 'list') { process.stderr.write('Error: Not authenticated. Run \\\`codebuddy login\\\` to sign in.\\n'); process.exit(2); }
if (argv[0] === 'mcp' && argv[1] === 'add-json') { process.stdout.write('ok\\n'); process.exit(0); }
process.exit(2);
`,
  );
  fs.chmodSync(bin, 0o755);

  const r = runNode(selfcheckTs, ['--json', '--codebuddy', bin], { timeoutMs: 600_000 });
  const doc = parseJsonOut(r, 'E3');
  assert.equal(r.status, 3, `an unauthenticated client must reach exit 3, got ${r.status}`);
  assert.equal(doc.verdict, 'not-evaluated');
  for (const name of ['session.directConnect', 'session.tools']) {
    const c = doc.checks.find((x) => x.name === name);
    assert.equal(c.state, 'not-evaluated', `${name} must be not-evaluated when the client cannot authenticate`);
    assert.match(c.detail, /AUTHENTICATION|not authenticated/, `${name} must NAME the authentication cause, got: ${c.detail}`);
  }
  // The static + install readings still pass: an auth failure says nothing about the declaration.
  assert.equal(doc.checks.find((c) => c.name === 'config.tracked').state, 'passed');
  assert.equal(doc.checks.find((c) => c.name === 'install.foreignEntryVerbatim').state, 'passed');
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// F. --require-phase0 CONSUMPTION (task gap-codebuddy-stage1-phase0-consumption / goal AC-955)
//    ⛔ The flag existing and exiting 0 would be an ECHO: these arms judge the CONSUMPTION CONTRACT
//    itself — an absent / unparsable / unmeasured report is not-evaluated WITH THE CAUSE NAMED, and a
//    USABLE report is never a pass while the live cross-reading is absent (--no-live). The passing
//    cross-judgment, and the four mutation arms that must make it take FALSE, need a REAL CodeBuddy
//    session and therefore live in the opt-in E2 arm and the AC-955 criterion run.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** A mutated COPY of the committed Phase 0 report, written to a throwaway dir (never docs/evidence).
 *  The mutator MAY RETURN a raw string (e.g. '{' for the unparsable arm); returning nothing keeps
 *  the mutated object. */
function phase0Mutation(name, mutate = (d) => d) {
  const doc = JSON.parse(fs.readFileSync(evidenceFile, 'utf8'));
  const out = mutate(doc);
  const file = path.join(tmp('codebuddy-phase0-'), `${name}.json`);
  fs.writeFileSync(file, typeof out === 'string' ? out : JSON.stringify(out ?? doc));
  return file;
}

const phase0Checks = (doc) => doc.checks.filter((c) => c.name.startsWith('phase0.'));

test('F1 --require-phase0 with a MISSING report ⇒ not-evaluated (exit 3), the path named', () => {
  const missing = path.join(tmp('codebuddy-phase0-missing-'), 'no-such-phase0.json');
  const r = runNode(selfcheckTs, ['--json', '--no-live', '--require-phase0', missing], { timeoutMs: 300_000 });
  assert.equal(r.status, 3, `a missing required report must exit 3, got ${r.status}`);
  const doc = parseJsonOut(r, 'F1');
  assert.equal(doc.verdict, 'not-evaluated');
  const c = doc.checks.find((x) => x.name === 'phase0.consumed');
  assert.equal(c.state, 'not-evaluated');
  assert.ok(c.detail.includes(missing), `the detail must name the missing path ${missing}, got: ${c.detail}`);
  assert.notEqual(c.state, 'passed', 'an absent carrier may never read as consumed');
});

test('F2 --require-phase0 with an UNPARSABLE report ⇒ exit 3 naming the parse error', () => {
  const broken = phase0Mutation('broken', () => '{');
  const r = runNode(selfcheckTs, ['--json', '--no-live', '--require-phase0', broken], { timeoutMs: 300_000 });
  assert.equal(r.status, 3, `an unparsable report must exit 3, got ${r.status}`);
  const doc = parseJsonOut(r, 'F2');
  const c = doc.checks.find((x) => x.name === 'phase0.consumed');
  assert.equal(c.state, 'not-evaluated');
  assert.match(c.detail, /NOT parseable JSON/, `the detail must name the parse failure, got: ${c.detail}`);
});

test('F3 --require-phase0 with assertMeasured.ok=false ⇒ exit 3 naming assertMeasured (never a partial pass)', () => {
  const unmeasured = phase0Mutation('unmeasured', (d) => { d.assertMeasured.ok = false; });
  const r = runNode(selfcheckTs, ['--json', '--no-live', '--require-phase0', unmeasured], { timeoutMs: 300_000 });
  assert.equal(r.status, 3, `an unmeasured report must exit 3, got ${r.status}`);
  const doc = parseJsonOut(r, 'F3');
  const c = doc.checks.find((x) => x.name === 'phase0.consumed');
  assert.equal(c.state, 'not-evaluated');
  assert.match(c.detail, /assertMeasured/, `the detail must name assertMeasured, got: ${c.detail}`);
});

test('F4 a USABLE report without the live reading ⇒ consumed passes but the LIVE cross arms stay not-evaluated (exit 3)', () => {
  const r = runNode(selfcheckTs, ['--json', '--no-live', '--require-phase0', 'docs/evidence/codebuddy-phase0-measurement.json'], { timeoutMs: 300_000 });
  const doc = parseJsonOut(r, 'F4');
  assert.equal(doc.checks.find((x) => x.name === 'phase0.consumed').state, 'passed', 'a usable report IS consumed even with --no-live');
  // Report-internal arm: it needs no live reading, so --no-live does not demote it.
  assert.equal(doc.checks.find((x) => x.name === 'phase0.dimensionsNotAttempted').state, 'passed');
  for (const name of ['phase0.taskManagementTools', 'phase0.initialize', 'phase0.nestedCwd']) {
    const c = doc.checks.find((x) => x.name === name);
    assert.equal(c.state, 'not-evaluated', `${name} has no live reading to judge against`);
    assert.match(c.detail, /--no-live|live/, `${name} must name why it could not be taken`);
  }
  assert.equal(r.status, 3, 'a consumed report with no live cross-reading is not a pass');
});

test('F5 without --require-phase0 no phase0.* check exists (the default run is byte-for-byte unchanged)', () => {
  const r = runNode(selfcheckTs, ['--json', '--no-live'], { timeoutMs: 300_000 });
  const doc = parseJsonOut(r, 'F5');
  assert.equal(r.status, 3);
  assert.equal(phase0Checks(doc).length, 0, `no phase0 check may appear without the flag, got ${JSON.stringify(phase0Checks(doc).map((c) => c.name))}`);
  // The EXACT pre-existing --no-live check set (a live run adds session.initialize for 17).
  assert.deepEqual(doc.checks.map((c) => c.name), [
    'declaration.codebuddy', 'declaration.skillsDelivered', 'declaration.executionSkillsFailClosed',
    'config.tracked', 'config.stableDist', 'config.noMachinePath', 'dist.installed', 'workspace.prepared',
    'install.foreignEntryVerbatim', 'install.ran', 'install.idempotent', 'install.verify',
    'session.directConnect', 'session.tools', 'isolation.userConfigUntouched', 'isolation.zeroModelCalls',
  ]);
});
