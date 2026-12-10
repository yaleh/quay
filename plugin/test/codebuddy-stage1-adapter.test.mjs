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
    if (MODE === 'always-connected') { process.stdout.write(line + ' - ✓ Connected\\n'); continue; }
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
  assert.equal(report.configurationScopes.user.observedStatus, 'connected');
  assert.equal(report.configurationScopes.local.observedStatus, 'connected');
  assert.equal(report.configurationScopes.project.observedStatus, 'needs-approval');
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
