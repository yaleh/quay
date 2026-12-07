// @test-group engine
// plugin/test/agy-stage1-adapter.test.mjs — gap-agy-cli-quay-mcp-stage1 (AC1/AC2/AC3/AC4/AC5).
//
// What this file judges, and what it deliberately leaves to the self-check:
//   • PACKAGING (static, always runs): the agy plugin surface shares the canonical operator skill
//     by SYMLINK (a second policy copy fails), declares the same MCP server as plugin/.mcp.json,
//     and Quay Core carries no agy/host branch.
//   • THE PROBES' VERDICT MACHINERY (with fake `agy` binaries and real MCP servers): a genuine
//     supported-skill positive control, an unrecognised skill, a missing client, an auth failure, a
//     missing configuration, an ignored project-scoped config, and a server that never answers
//     initialize — each must land in its own cell of {compatible, incompatible, not-evaluated} and
//     must NEVER report "compatible" from a reading it did not take.
//   • THE SELF-CHECK'S FAIL-CLOSED EDGES: missing config, a copied (non-symlink) policy, and a
//     session in which agy never connects all exit non-zero; a missing client is NOT-EVALUATED (3),
//     not a pass.
//
// ⛔ NOT here: the live end-to-end (real agy spawning the real server from a nested cwd). That is
//    `bash plugin/scripts/agy-stage1-selfcheck.sh`, which asserts agy's OWN tool-schema record; a
//    fixture that fabricates that record would prove our parser, not agy (hard rule 4 推论三).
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
const compatProbe = path.join(pluginDir, 'scripts', 'agy-compat-probe.ts');
const mcpProbe = path.join(pluginDir, 'scripts', 'agy-mcp-path-probe.ts');
const selfcheck = path.join(pluginDir, 'scripts', 'agy-stage1-selfcheck.sh');
const agyPackage = path.join(pluginDir, 'agy');
const canonicalSkill = path.join(pluginDir, 'skills', 'quay-task-operator');

const NODE = process.execPath;

// Every temp root this file creates is recorded here and removed once, after the last test —
// the carrier-array + after() pairing that plugin/scripts/tmp-leak-pairing-check.ts requires
// (an unpaired mkdtemp is a real /tmp leak: 3389 stale dirs were measured in the 2026-08-12 audit).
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
  return spawnSync(NODE, ['--experimental-strip-types', script, ...args], {
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 120_000,
    env: { ...process.env, ...(opts.env ?? {}) },
    cwd: opts.cwd ?? repoRoot,
  });
}

/** A fake `agy` whose behaviour each test scripts. It records every invocation for assertions. */
function fakeAgy(dir, { expand = true, authenticate = true, validatorExit = 0, mcpList = '', onSession = null } = {}) {
  const bin = path.join(dir, 'agy');
  const invocationLog = path.join(dir, 'invocations.log');
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(invocationLog)}, JSON.stringify(args) + "\\n");
const has = (f) => args.includes(f);
const value = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
if (has('--version')) { process.stdout.write('9.9.9\\n'); process.exit(0); }
if (args[0] === 'plugin' && args[1] === 'validate') {
  process.stdout.write(JSON.stringify({ dir: '.', components: { skills: 1, mcpServers: 1, agents: 0, hooks: 0, rules: 0, sidecars: 0 }, findings: ${validatorExit === 0 ? '[]' : '[{"severity":"error","file":"plugin.json","message":"scripted failure"}]'} }) + '\\n');
  process.exit(${validatorExit});
}
if (args[0] === 'plugin') process.exit(0);
if (args[0] === 'mcp' && args[1] === 'list') { process.stdout.write(${JSON.stringify(mcpList)} + '\\n'); process.exit(0); }
if (args[0] === 'mcp') process.exit(0);
const prompt = (args.find((a) => a.startsWith('-p=')) || '').slice(3);
if (!${authenticate}) { process.stdout.write('{"status":"ERROR","error":"authentication failed or timed out"}'); process.exit(1); }
${onSession ? onSession({ logPathExpr: "value('--log-file')", promptExpr: 'prompt' }) : ''}
if (has('--output-format') && value('--output-format') === 'stream-json') {
  process.stdout.write(JSON.stringify({ event: 'init', init: { cwd: process.cwd() } }) + '\\n');
}
process.stdout.write(JSON.stringify({ status: 'SUCCESS' }) + '\\n');
process.exit(0);
`,
  );
  fs.chmodSync(bin, 0o755);
  return { bin, invocationLog };
}

/** A real stdio MCP server that either completes agy's handshake or never answers it. */
function mcpServer(dir, { answer = true, tools = ['task_list', 'task_get'] } = {}) {
  const file = path.join(dir, 'server.mjs');
  fs.writeFileSync(
    file,
    `import readline from "node:readline";
const answer = ${answer};
const rl = readline.createInterface({ input: process.stdin });
let buf = "";
process.stdin.on("data", (c) => (buf += String(c)));
rl.on("line", (line) => {
  if (!line.trim() || !answer) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  const out = (msg) => process.stdout.write(JSON.stringify(msg) + "\\n");
  if (m.method === "server/discover") out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  else if (m.method === "initialize") out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "fake-quay", version: "0.0.0" } } });
  else if (m.method === "tools/list") out({ jsonrpc: "2.0", id: m.id, result: { tools: ${JSON.stringify(tools.map((t) => ({ name: t })))} } });
});
`,
  );
  return file;
}

function homeWithConfig(servers, extra = {}) {
  const home = tmp('agy-home-');
  const cfgDir = path.join(home, '.gemini', 'config');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'mcp_config.json'), JSON.stringify({ mcpServers: servers }, null, 2));
  for (const [rel, body] of Object.entries(extra)) {
    const p = path.join(home, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  }
  return home;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// A. PACKAGING (static — the surface AC4 judges)
// ─────────────────────────────────────────────────────────────────────────────────────────────

test('A1 the agy plugin manifest carries the fields strict mode requires', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(agyPackage, 'plugin.json'), 'utf8'));
  assert.equal(typeof manifest.name, 'string');
  assert.ok(manifest.name.length > 0, 'name is required by the loader');
  assert.equal(typeof manifest.version, 'string', 'agy strict mode warns (and fails) without a version');
});

test('A2 the packaged skill is a SYMLINK to the canonical policy — never a second copy', () => {
  const link = path.join(agyPackage, 'skills', 'quay-task-operator');
  assert.ok(fs.existsSync(link), 'the packaged skill entry must exist');
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'a regular file here would be a second policy copy');
  assert.equal(fs.realpathSync(link), fs.realpathSync(canonicalSkill), 'the symlink must resolve to plugin/skills/quay-task-operator');
  // No OTHER SKILL.md may exist under the agy package (that would be a copy by another route).
  const found = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'SKILL.md') found.push(p);
    }
  };
  walk(path.join(agyPackage, 'skills'));
  assert.equal(found.length, 0, `no literal SKILL.md may live under plugin/agy/skills (found ${found.join(', ')})`);
});

test('A3 the agy MCP declaration names the SAME server as plugin/.mcp.json (one definition, two host shapes)', () => {
  const raw = fs
    .readFileSync(path.join(agyPackage, 'mcp_config.json'), 'utf8')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const agyCfg = JSON.parse(raw);
  const agyServer = agyCfg.mcpServers.quay;
  assert.ok(agyServer, 'mcp_config.json must declare mcpServers.quay');
  assert.equal(agyServer.command, 'node');
  assert.ok(
    agyServer.args.some((a) => a.includes('.local/share/quay/')),
    'args must point at the stable, version-independent dist location (never a machine-specific checkout)',
  );
  assert.equal(agyServer.args[agyServer.args.length - 1], 'mcp', 'the subcommand must be `mcp`');
  assert.ok(!agyServer.args.some((a) => path.isAbsolute(a) && !a.startsWith('~')), 'no machine-absolute path may be committed');

  const claudeCfg = JSON.parse(fs.readFileSync(path.join(pluginDir, '.mcp.json'), 'utf8'));
  const claudeServer = claudeCfg.quay ?? claudeCfg.mcpServers?.quay;
  assert.ok(claudeServer, 'plugin/.mcp.json must still declare the quay server');
  assert.equal(agyServer.command, claudeServer.command, 'both hosts must spawn the same command');
  assert.equal(
    agyServer.args[agyServer.args.length - 1],
    claudeServer.args[claudeServer.args.length - 1],
    'both hosts must pass the same final argument (the mcp subcommand)',
  );
});

test('A4 Quay Core carries no agy / Antigravity branch (the Provider ABI stays host-agnostic)', async () => {
  // Judge BRANCH positions, not every occurrence of the token: `quay init` legitimately names the
  // host in the user-facing install instructions it prints, and a bare token scan over
  // comments-masked-only text reports those strings as a branch (the wrong position — 硬规则 2/3b).
  // The shared predicate covers code positions PLUS branch shapes on the host literal
  // (`=== "agy"`, `["agy"]`, `from "./agy…"`), which masking strings alone would hide.
  const { hostNameBranchLines } = await import(path.join(pluginDir, 'scripts', 'checker-lib.ts'));
  const hits = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && e.name !== '.git') walk(p);
        continue;
      }
      if (!/\.(ts|tsx|js|mjs|cjs)$/.test(e.name)) continue;
      for (const line of hostNameBranchLines(fs.readFileSync(p, 'utf8'), ['agy', 'antigravity'])) {
        hits.push(`${path.relative(repoRoot, p)}:${line}`);
      }
    }
  };
  walk(path.join(repoRoot, 'packages', 'quay', 'src'));
  walk(path.join(repoRoot, 'packages', 'quay-native', 'src'));
  assert.deepEqual(hits, [], `Core must not branch on the agy host (hits: ${hits.join(', ')})`);
});

test('A5 the tracked MCP declaration is STRICT JSON — the installer silently drops a commented one', () => {
  // Measured on agy 1.5.22/1.5.23: `agy plugin validate` accepts // and /* */ comments in
  // mcp_config.json, but `agy plugin install` reads it as STRICT JSON — a commented file passes
  // --strict validation and then installs the skill WITHOUT the server, exit code 0. Shipping a
  // commented declaration would therefore look validated and be half-installed.
  const raw = fs.readFileSync(path.join(agyPackage, 'mcp_config.json'), 'utf8');
  assert.doesNotThrow(() => JSON.parse(raw), 'mcp_config.json must be strict JSON (no comments, no trailing commas)');
  assert.ok(!/^\s*\/\//m.test(raw), 'no line comments in the tracked declaration');
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// B. agy-compat-probe — the discovery verdicts (AC1)
// ─────────────────────────────────────────────────────────────────────────────────────────────

test('B1 a genuine supported control skill AND the existing operator skill are both expanded ⇒ compatible', () => {
  const dir = tmp('agy-fake-');
  const { bin } = fakeAgy(dir, {
    onSession: ({ logPathExpr, promptExpr }) => `
  const lp = ${logPathExpr};
  const p = ${promptExpr};
  const name = (p.match(/^\\/([A-Za-z0-9_-]+)/) || [])[1];
  if (lp && name) fs.writeFileSync(lp, 'printmode.go:965] Print mode: expanded slash command "' + name + '" (skill)\\n');
`,
  });
  const r = runNode(compatProbe, ['--json', '--agy', bin], { timeoutMs: 60_000 });
  assert.equal(r.status, 0, `expected exit 0, got ${r.status}: ${r.stderr.slice(0, 400)}`);
  const report = JSON.parse(r.stdout);
  assert.equal(report.verdict, 'compatible');
  assert.equal(report.checks.discovery.state, 'passed');
  assert.equal(report.checks.positiveControl.state, 'passed', 'the positive control must be a real reading');
  assert.match(report.checks.discovery.evidence.logLine, /expanded slash command "quay-task-operator" \(skill\)/);
});

test('B2 a skill that is NOT expanded ⇒ incompatible (never "compatible by absence of an error")', () => {
  const dir = tmp('agy-fake-');
  const { bin } = fakeAgy(dir, { expand: false });
  const r = runNode(compatProbe, ['--json', '--agy', bin], { timeoutMs: 60_000 });
  assert.equal(r.status, 1, `expected exit 1, got ${r.status}`);
  const report = JSON.parse(r.stdout);
  assert.equal(report.verdict, 'incompatible');
  assert.equal(report.checks.positiveControl.state, 'failed');
  assert.equal(report.checks.discovery.state, 'failed');
});

test('B3 a missing client is not-evaluated (exit 3), never compatible', () => {
  const r = runNode(compatProbe, ['--json', '--agy', path.join(tmp('agy-nope-'), 'agy')], { timeoutMs: 30_000 });
  assert.equal(r.status, 3, `expected exit 3, got ${r.status}`);
  const report = JSON.parse(r.stdout);
  assert.equal(report.verdict, 'not-evaluated');
  assert.equal(report.agy.found, false);
  assert.ok(report.notEvaluatedReasons.join(' ').includes('not found'));
});

test('B4 an unauthenticated client is not-evaluated — an auth failure is not a compatibility verdict', () => {
  const dir = tmp('agy-fake-');
  const { bin } = fakeAgy(dir, { authenticate: false });
  const r = runNode(compatProbe, ['--json', '--agy', bin], { timeoutMs: 60_000 });
  assert.equal(r.status, 3, `expected exit 3, got ${r.status}`);
  const report = JSON.parse(r.stdout);
  assert.equal(report.verdict, 'not-evaluated');
  assert.ok(report.notEvaluatedReasons.some((x) => /authenticated/i.test(x)));
});

test('B5 --no-live reports the packaging reading but refuses a verdict', () => {
  const dir = tmp('agy-fake-');
  const { bin } = fakeAgy(dir);
  const r = runNode(compatProbe, ['--json', '--no-live', '--agy', bin], { timeoutMs: 60_000 });
  assert.equal(r.status, 3);
  const report = JSON.parse(r.stdout);
  assert.equal(report.verdict, 'not-evaluated');
  assert.equal(report.checks.packaging.state, 'passed');
  assert.equal(report.checks.discovery.state, 'not-evaluated');
});

test('B6 a failing validator fails the packaging check', () => {
  const dir = tmp('agy-fake-');
  const { bin } = fakeAgy(dir, { validatorExit: 1 });
  const r = runNode(compatProbe, ['--json', '--agy', bin], { timeoutMs: 60_000 });
  const report = JSON.parse(r.stdout);
  assert.equal(report.checks.packaging.state, 'failed');
  assert.notEqual(report.verdict, 'compatible');
  assert.equal(r.status, 1);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// C. agy-mcp-path-probe — configuration resolution + handshake (AC2)
// ─────────────────────────────────────────────────────────────────────────────────────────────

test('C1 project-scoped MCP config is read by nobody: a candidate server never reaches `agy mcp list`', () => {
  const work = tmp('agy-proj-');
  const project = path.join(work, 'project');
  const cwdNested = path.join(project, 'nested', 'dir');
  fs.mkdirSync(path.join(project, '.agents'), { recursive: true });
  fs.mkdirSync(cwdNested, { recursive: true });
  fs.writeFileSync(path.join(project, '.agents', 'mcp_config.json'), JSON.stringify({ mcpServers: { sneaky: { command: 'node', args: ['-e', '1'] } } }));
  const server = mcpServer(work);
  const home = homeWithConfig({ quay: { command: NODE, args: [server] } });
  const fake = fakeAgy(work, { mcpList: 'NAME  TYPE   STATUS   COMMAND/URL\nquay  stdio  enabled  node server.mjs' });
  const r = runNode(mcpProbe, ['--project', project, '--cwd', cwdNested, '--json', '--no-live', '--agy', fake.bin], {
    timeoutMs: 120_000,
    env: { HOME: home },
  });
  const report = JSON.parse(r.stdout);
  assert.equal(report.configuration.projectScoped.readByAgy, false, 'agy must not honour a project-scoped config');
  assert.equal(report.configuration.projectScoped.candidates.find((c) => c.path.endsWith(path.join('.agents', 'mcp_config.json'))).present, true);
  assert.match(report.configuration.projectScoped.evidence, /does not read project-scoped/i);
});

test('C2 the configured server completes agy\'s handshake (server/discover → initialize fallback → tools/list)', () => {
  const work = tmp('agy-mcpc-');
  const project = path.join(work, 'project');
  const cwdNested = path.join(project, 'nested');
  fs.mkdirSync(cwdNested, { recursive: true });
  fs.mkdirSync(path.join(project, '.quay'), { recursive: true });
  fs.writeFileSync(path.join(project, '.quay', 'config.yml'), 'provider: native\n');
  const server = mcpServer(work, { tools: ['task_list', 'task_get', 'task_write'] });
  const home = homeWithConfig({ quay: { command: NODE, args: [server] } });
  const fake = fakeAgy(work, { mcpList: 'quay  stdio  enabled  x' });
  const r = runNode(mcpProbe, ['--project', project, '--cwd', cwdNested, '--json', '--no-live', '--agy', fake.bin], {
    timeoutMs: 120_000,
    env: { HOME: home },
  });
  const report = JSON.parse(r.stdout);
  assert.equal(report.handshake.discover.ok, false);
  assert.equal(report.handshake.discover.error, 'Method not found', 'the recorded fallback is the one agy performs');
  assert.equal(report.handshake.initialize.ok, true);
  assert.equal(report.handshake.initialize.serverInfo.name, 'fake-quay');
  assert.equal(report.handshake.tools.count, 3);
  assert.equal(report.handshake.workspace.configFound, true);
  // --no-live means the cwd was NOT measured: the verdict must say so rather than assume the session cwd.
  assert.equal(report.verdict, 'not-evaluated');
  assert.ok(report.notEvaluatedReasons.some((x) => /--no-live/.test(x)));
  assert.equal(r.status, 3);
});

test('C3 a server that never answers initialize cannot yield a compatible verdict', () => {
  const work = tmp('agy-mcpd-');
  const project = path.join(work, 'project');
  fs.mkdirSync(project, { recursive: true });
  const server = mcpServer(work, { answer: false });
  const home = homeWithConfig({ quay: { command: NODE, args: [server] } });
  const fake = fakeAgy(work, { mcpList: 'quay  stdio  enabled  x' });
  const r = runNode(mcpProbe, ['--project', project, '--cwd', project, '--json', '--no-live', '--agy', fake.bin, '--timeout', '8'], {
    timeoutMs: 120_000,
    env: { HOME: home },
  });
  assert.notEqual(r.status, 0, 'a silent server must exit non-zero');
  const report = JSON.parse(r.stdout);
  assert.equal(report.handshake.initialize.ok, false);
  assert.notEqual(report.verdict, 'compatible');
});

test('C4 a missing configuration is reported as not-evaluated with the searched path', () => {
  const work = tmp('agy-mcpe-');
  const home = tmp('agy-home-empty-');
  const fake = fakeAgy(work, { mcpList: 'No MCP servers configured.' });
  const r = runNode(mcpProbe, ['--project', work, '--cwd', work, '--json', '--no-live', '--agy', fake.bin], {
    timeoutMs: 60_000,
    env: { HOME: home },
  });
  assert.equal(r.status, 3);
  const report = JSON.parse(r.stdout);
  assert.equal(report.verdict, 'not-evaluated');
  assert.ok(report.notEvaluatedReasons.some((x) => x.includes(path.join('.gemini', 'config', 'mcp_config.json'))));
});

test('C5 a missing client is not-evaluated (exit 3)', () => {
  const work = tmp('agy-mcpf-');
  const r = runNode(mcpProbe, ['--project', work, '--cwd', work, '--json', '--agy', path.join(work, 'nope')], { timeoutMs: 30_000 });
  assert.equal(r.status, 3);
  const report = JSON.parse(r.stdout);
  assert.equal(report.verdict, 'not-evaluated');
  assert.equal(report.agy.found, false);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// D. agy-stage1-selfcheck — fail-closed edges (AC3)
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** A minimal repo-shaped fixture carrying the self-check + its sourced helper (+ the anchor lib). */
function selfcheckFixture({ withMcpConfig = true, skillAsSymlink = true } = {}) {
  const root = tmp('agy-selfcheck-');
  const scripts = path.join(root, 'plugin', 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  for (const f of ['agy-stage1-selfcheck.sh', 'gate-script-lib.sh', 'source-text-lib.ts']) {
    const src = path.join(pluginDir, 'scripts', f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(scripts, f));
  }
  fs.chmodSync(path.join(scripts, 'agy-stage1-selfcheck.sh'), 0o755);
  fs.mkdirSync(path.join(root, 'plugin', 'agy', 'skills'), { recursive: true });
  fs.writeFileSync(path.join(root, 'plugin', 'agy', 'plugin.json'), JSON.stringify({ name: 'quay', version: '0.0.0' }));
  if (withMcpConfig) {
    fs.writeFileSync(
      path.join(root, 'plugin', 'agy', 'mcp_config.json'),
      JSON.stringify({ mcpServers: { quay: { command: 'node', args: ['~/.local/share/quay/quay.js', 'mcp'] } } }),
    );
  }
  fs.mkdirSync(path.join(root, 'plugin', 'skills', 'quay-task-operator'), { recursive: true });
  fs.writeFileSync(path.join(root, 'plugin', 'skills', 'quay-task-operator', 'SKILL.md'), '---\nname: quay-task-operator\n---\n\nbody\n');
  const packaged = path.join(root, 'plugin', 'agy', 'skills', 'quay-task-operator');
  if (skillAsSymlink) fs.symlinkSync('../../skills/quay-task-operator', packaged);
  else {
    fs.mkdirSync(packaged, { recursive: true });
    fs.writeFileSync(path.join(packaged, 'SKILL.md'), '---\nname: quay-task-operator\n---\n\nbody\n');
  }
  fs.mkdirSync(path.join(root, 'packages', 'quay', 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'packages', 'quay-native', 'src'), { recursive: true });
  return root;
}

test('D1 a missing MCP config fails the self-check (nonzero) even when the client exists', () => {
  const root = selfcheckFixture({ withMcpConfig: false });
  const fake = fakeAgy(tmp('agy-fake-'));
  const r = spawnSync('bash', [path.join(root, 'plugin', 'scripts', 'agy-stage1-selfcheck.sh'), '--agy', fake.bin, '--no-install', '--no-register'], {
    encoding: 'utf8',
    timeout: 120_000,
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /FAIL: plugin\/agy\/mcp_config\.json missing or empty/);
  assert.match(r.stdout, /RESULT: FAIL/);
});

test('D2 a copied (non-symlink) policy fails the self-check — "shared, not duplicated" is judged', () => {
  const root = selfcheckFixture({ skillAsSymlink: false });
  const fake = fakeAgy(tmp('agy-fake-'));
  const r = spawnSync('bash', [path.join(root, 'plugin', 'scripts', 'agy-stage1-selfcheck.sh'), '--agy', fake.bin, '--no-install', '--no-register'], {
    encoding: 'utf8',
    timeout: 120_000,
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /not a symlink .*SECOND policy copy/);
});

test('D3 no client at all ⇒ NOT-EVALUATED (exit 3), not a pass and not a config failure', () => {
  const root = selfcheckFixture();
  const r = spawnSync('bash', [path.join(root, 'plugin', 'scripts', 'agy-stage1-selfcheck.sh'), '--agy', path.join(root, 'no-agy'), '--no-install', '--no-register'], {
    encoding: 'utf8',
    timeout: 120_000,
  });
  assert.equal(r.status, 3, `expected exit 3, got ${r.status}: ${r.stdout}`);
  assert.match(r.stdout, /RESULT: NOT-EVALUATED/);
});

test('D4 a session in which agy never connects fails the self-check (no fabricated connect record)', () => {
  const root = selfcheckFixture();
  const fake = fakeAgy(tmp('agy-fake-')); // never writes any tool-schema file
  const home = tmp('agy-home-');
  // The self-check requires the STABLE dist before it will run a session; a placeholder is enough
  // here because the fake client never spawns it (this test judges the fail-closed edge, not the dist).
  fs.mkdirSync(path.join(home, '.local', 'share', 'quay'), { recursive: true });
  fs.writeFileSync(path.join(home, '.local', 'share', 'quay', 'quay.js'), '// placeholder\n');
  const r = spawnSync('bash', [path.join(root, 'plugin', 'scripts', 'agy-stage1-selfcheck.sh'), '--agy', fake.bin, '--no-install'], {
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /left no tool schemas/);
});
