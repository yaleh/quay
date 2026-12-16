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
import crypto from 'node:crypto';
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

// The ONE runtime-closure derivation + the ONE publish rewrite (task gap-portable-skill-runtime-
// closure): the fixture must be shaped exactly as a publish artifact shapes it, and the required
// set must be the product's derivation — never a list in this file (硬规则 5b).
const { deriveSkillRuntimeClosure, loadClosurePatterns } = await import(path.join(pluginDir, 'scripts', 'codex-plugin-package.ts'));
const { rewriteMarkdown } = await import(path.join(repoRoot, 'packages', 'quay', 'scripts', 'build-plugin-dist.mjs'));
const CLOSURE_HOSTS = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hosts.json'), 'utf8'));
const CLOSURE_PATTERNS = loadClosurePatterns(CLOSURE_HOSTS, path.join(pluginDir, 'hosts.json'));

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

/** A fake `agy` whose behaviour each test scripts. It records every invocation for assertions.
 *  `installSkills` makes `plugin install` materialise the staged package into `$HOME` (the shape a
 *  real agy install has), and makes `plugin list --json` report the plugin — the two readings the
 *  self-check takes AFTER an install. `installedPluginSkills` scripts how many skill dirs the
 *  manifest-materialising install writes (default: whatever the staged package carries).
 *  `mcpRegistry` makes the `mcp` verbs operate on `$HOME/.gemini/config/mcp_config.json` (add =
 *  upsert, remove = delete, enable/disable = the `disabled` flag) and `mcp list` derive from that
 *  file — the shape agy-mcp-sync.sh both drives and reads back. */
function fakeAgy(dir, { expand = true, authenticate = true, validatorExit = 0, mcpList = '', onSession = null, installSkills = false, emitBodyLimit = true, bodyLimit = 24000, mcpRegistry = false } = {}) {
  const bin = path.join(dir, 'agy');
  const invocationLog = path.join(dir, 'invocations.log');
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(invocationLog)}, JSON.stringify(args) + "\\n");
const has = (f) => args.includes(f);
const value = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
if (has('--version')) { process.stdout.write('9.9.9\\n'); process.exit(0); }
if (args[0] === 'plugin' && args[1] === 'validate') {
  // Count the skill DIRECTORY entries of the validated target — a validator that always says the
  // same number could not tell a complete package from a half-installed one.
  const target = args.find((a) => a !== 'plugin' && a !== 'validate' && !a.startsWith('--'));
  let skills = 1;
  try { skills = fs.readdirSync(path.join(target, 'skills')).length; } catch { skills = 1; }
  // ── the loader's body-size rule (agy 1.5.27 measured: a body of N is accepted, N+1 warns with
  // "only the first N are loaded"). Emulated here so the probe's LIMIT MEASUREMENT has a client to
  // read — a fake that always claimed a limit could not tell a re-measured boundary from a constant.
  // emitBodyLimit=false models an upgrade that stopped emitting the warning: the probe must then
  // report not-evaluated, never reuse plugin/hosts.json.
  const findings = [];
  if (${emitBodyLimit}) {
    let names = [];
    try { names = fs.readdirSync(path.join(target, 'skills')); } catch { names = []; }
    for (const n of names) {
      let raw;
      try { raw = fs.readFileSync(path.join(target, 'skills', n, 'SKILL.md'), 'utf8'); } catch { continue; }
      const fm = raw.match(/^---\\n[\\s\\S]*?\\n---\\n?/);
      const bodyBytes = Buffer.byteLength(fm ? raw.slice(fm[0].length) : raw, 'utf8');
      if (bodyBytes > ${bodyLimit}) {
        findings.push({ severity: 'warning', file: 'skills/' + n + '/SKILL.md', message: 'the body is ' + bodyBytes + ' bytes; only the first ${bodyLimit} are loaded' });
      }
    }
  }
  if (${validatorExit} !== 0) findings.push({ severity: 'error', file: 'plugin.json', message: 'scripted failure' });
  process.stdout.write(JSON.stringify({ dir: '.', components: { skills, mcpServers: 1, agents: 0, hooks: 0, rules: 0, sidecars: 0 }, findings }) + '\\n');
  process.exit(${validatorExit});
}
if (args[0] === 'plugin' && args[1] === 'install') {
  if (${installSkills}) {
    const dest = path.join(process.env.HOME, '.gemini', 'config', 'plugins', 'quay');
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    fs.cpSync(args[2], dest, { recursive: true });
    process.stdout.write('  [ok]    quay\\n          ✔ skills      : installed\\n          ✔ mcpServers  : 1 installed (quay)\\n');
  }
  process.exit(0);
}
if (args[0] === 'plugin' && args[1] === 'list') {
  process.stdout.write(${installSkills} ? 'Installed plugins:\\n- quay (enabled, 0.0.0)\\n' : 'No plugins installed.\\n');
  if (has('--json')) process.stdout.write(JSON.stringify(${installSkills} ? [{ name: 'quay', enabled: true, skills: [], mcpServers: ['quay'] }] : []) + '\\n');
  process.exit(0);
}
if (args[0] === 'plugin') process.exit(0);
// ── the USER-level MCP registry, when the caller asks for it (mcpRegistry: true) ──────────────
// agy-mcp-sync.sh drives the host through these verbs and then READS the result back via the
// 'mcp list' row table; a fake that only printed a canned string could not tell a switch from a
// no-op (hard rule 4). This arm rewrites $HOME/.gemini/config/mcp_config.json exactly as agy does —
// an upsert on add, a delete on remove, a 'disabled' flag on enable/disable — and derives the
// list from the file, so the script's readings are readings of an object it changed.
if (${mcpRegistry} && args[0] === 'mcp') {
  const cfgPath = path.join(process.env.HOME, '.gemini', 'config', 'mcp_config.json');
  const readCfg = () => { try { return JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch { return { mcpServers: {} }; } };
  const writeCfg = (o) => { fs.mkdirSync(path.dirname(cfgPath), { recursive: true }); fs.writeFileSync(cfgPath, JSON.stringify(o, null, 2) + '\\n'); };
  if (args[1] === 'list') {
    const servers = readCfg().mcpServers || {};
    const rows = ['NAME             TYPE   STATUS    COMMAND/URL'];
    for (const [n, s] of Object.entries(servers)) {
      rows.push(n.padEnd(16) + ' stdio  ' + (s.disabled === true ? 'disabled' : 'enabled').padEnd(10) + (s.command || '') + ' ' + ((s.args || []).join(' ')));
    }
    process.stdout.write(rows.join('\\n') + '\\n');
    process.exit(0);
  }
  if (args[1] === 'add') {
    const o = readCfg(); o.mcpServers = o.mcpServers || {};
    o.mcpServers[args[2]] = { command: args[3], args: args.slice(4), disabled: false };
    writeCfg(o); process.stdout.write('Added MCP server "' + args[2] + '" (stdio)\\n'); process.exit(0);
  }
  if (args[1] === 'remove') {
    const o = readCfg(); if (o.mcpServers) delete o.mcpServers[args[2]];
    writeCfg(o); process.stdout.write('Removed MCP server "' + args[2] + '"\\n'); process.exit(0);
  }
  if (args[1] === 'enable' || args[1] === 'disable') {
    const o = readCfg();
    if (o.mcpServers && o.mcpServers[args[2]]) { o.mcpServers[args[2]].disabled = args[1] === 'disable'; writeCfg(o); }
    process.exit(0);
  }
  process.exit(0);
}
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
// B7/B8. gap-host-verification-parity AC2 — the report carries ONE verdict PER DECLARED SKILL.
// Before this the probe judged one hard-coded skill name and the rest of the declared set was a
// presence flag: "the package is green" was readable, "which skill is not" was not.
// ─────────────────────────────────────────────────────────────────────────────────────────────

const VERDICTS = new Set(['compatible', 'incompatible', 'not-evaluated']);

test('B7 --json reports a verdict for EVERY declared portable skill, each with its reasons', () => {
  const dir = tmp('agy-fake-');
  const { bin } = fakeAgy(dir);
  const r = runNode(compatProbe, ['--json', '--no-live', '--agy', bin], { timeoutMs: 60_000 });
  const report = JSON.parse(r.stdout);

  assert.ok(Array.isArray(report.declaredSkills) && report.declaredSkills.length >= 12,
    `the declared portable set must come from plugin/hosts.json, got ${JSON.stringify(report.declaredSkills)}`);
  assert.equal(report.skillPortfolio.length, report.declaredSkills.length,
    'the portfolio must carry exactly one entry per declared skill — not a single hard-coded one');
  assert.deepEqual(report.skillPortfolio.map((s) => s.name), report.declaredSkills, 'the portfolio must follow the declaration order and names');

  for (const s of report.skillPortfolio) {
    assert.ok(VERDICTS.has(s.verdict), `${s.name}: verdict ${JSON.stringify(s.verdict)} is outside the three-valued vocabulary`);
    assert.ok(Array.isArray(s.reasons), `${s.name}: reasons must be an array`);
    if (s.verdict !== 'compatible') {
      assert.ok(s.reasons.length > 0, `${s.name}: a ${s.verdict} verdict must carry its reason — an unexplained non-pass is not a reading`);
    }
  }

  // The aggregate's evidence maps name -> verdict for the SAME set, so a consumer need not re-derive it.
  const perSkill = report.checks.packageSkills.evidence.perSkill;
  assert.deepEqual(Object.keys(perSkill).sort(), [...report.declaredSkills].sort(),
    'checks.packageSkills.evidence.perSkill must cover every declared skill');
});

test('B8 a package missing ONE declared skill marks THAT skill incompatible (per-skill, not just the aggregate)', () => {
  const ws = tmp('agy-probe-ws-');
  // The declaration is copied verbatim — the single source is never re-authored in a test.
  fs.mkdirSync(path.join(ws, 'plugin', 'agy', 'skills'), { recursive: true });
  fs.copyFileSync(path.join(pluginDir, 'hosts.json'), path.join(ws, 'plugin', 'hosts.json'));
  fs.writeFileSync(path.join(ws, 'plugin', 'agy', 'plugin.json'), JSON.stringify({ name: 'quay' }));
  const declared = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hosts.json'), 'utf8')).portableSkills.map((s) => s.name);
  const omitted = declared[2];
  for (const name of declared) {
    if (name === omitted) continue;
    const skillDir = path.join(ws, 'plugin', 'agy', 'skills', name);
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), `---\nname: ${name}\ndescription: fixture\n---\n\n# ${name}\n`);
  }

  const dir = tmp('agy-fake-');
  const { bin } = fakeAgy(dir);
  const r = runNode(compatProbe, ['--json', '--no-live', '--workspace', ws, '--agy', bin], { timeoutMs: 60_000 });
  const report = JSON.parse(r.stdout);

  const verdicts = Object.fromEntries(report.skillPortfolio.map((s) => [s.name, s.verdict]));
  assert.equal(verdicts[omitted], 'incompatible', `${omitted} is absent from the package and must be judged incompatible, got ${JSON.stringify(verdicts[omitted])}`);
  for (const name of declared.filter((n) => n !== omitted)) {
    assert.equal(verdicts[name], 'compatible', `${name} is present and under the body limit, so it must be compatible`);
  }
  assert.equal(report.checks.packageSkills.state, 'failed', 'the aggregate must also fail (with the missing name in its detail)');
  assert.match(report.checks.packageSkills.detail, new RegExp(omitted));
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// B9–B11. gap-agy-skill-body-limit-remeasure-and-headroom — the loader body limit is MEASURED on
// the installed version (never read from plugin/hosts.json), and every declared skill carries its
// body bytes + headroom. Three arms: a real reading, the 24001-byte negative arm, and an upgrade
// that stopped emitting the warning (⇒ not-evaluated, never the old constant reported as a pass).
// ─────────────────────────────────────────────────────────────────────────────────────────────

test('B9 --json reports limitBytes / measuredOn / per-skill bytes+headroomBytes from the CLI, not the declaration', () => {
  const dir = tmp('agy-fake-');
  const { bin } = fakeAgy(dir, { bodyLimit: 24000 });
  const r = runNode(compatProbe, ['--json', '--no-live', '--agy', bin], { timeoutMs: 60_000 });
  const report = JSON.parse(r.stdout);
  const check = report.checks.skillBodyLimit;
  assert.equal(check.state, 'passed', check.detail);

  // The NUMBER came from the fake CLI's own warning for a 200000-byte fixture, and the boundary
  // arms (24000 accepted / 24001 warned) are recorded — a test that read hosts.json could not.
  assert.equal(check.evidence.limitBytes, 24000);
  assert.equal(check.evidence.measuredOn.agyVersion, '9.9.9');
  assert.match(check.evidence.measuredOn.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(check.evidence.boundary, {
    atLimit: { bodyBytes: 24000, warned: false },
    overLimit: { bodyBytes: 24001, warned: true },
  });

  assert.equal(check.evidence.perSkill.length, report.declaredSkills.length, 'one row per declared skill');
  for (const row of check.evidence.perSkill) {
    assert.ok(Number.isInteger(row.bytes) && row.bytes > 0, `${row.name}: bytes must be a measured integer, got ${row.bytes}`);
    assert.equal(row.headroomBytes, 24000 - row.bytes, `${row.name}: headroom must be limit - bytes`);
  }
  const init = check.evidence.perSkill.find((s) => s.name === 'init');
  assert.ok(init, 'init must be in the per-skill readings');
  assert.ok(init.headroomBytes > 0, `init must keep a positive headroom, got ${init.headroomBytes} B`);
});

test('B10 a 24001-byte body is RED on both the limit check and the package check (the negative arm)', () => {
  const ws = tmp('agy-probe-oversize-');
  fs.mkdirSync(path.join(ws, 'plugin', 'agy', 'skills'), { recursive: true });
  fs.copyFileSync(path.join(pluginDir, 'hosts.json'), path.join(ws, 'plugin', 'hosts.json'));
  fs.writeFileSync(path.join(ws, 'plugin', 'agy', 'plugin.json'), JSON.stringify({ name: 'quay', version: '0.0.0' }));
  const declared = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hosts.json'), 'utf8')).portableSkills.map((s) => s.name);
  const head = '---\nname: NAME\ndescription: fixture\n---\n';
  for (const name of declared) {
    const skillDir = path.join(ws, 'plugin', 'agy', 'skills', name);
    fs.mkdirSync(skillDir, { recursive: true });
    const body = name === declared[0] ? 'x'.repeat(24001) : '\nbody\n';
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), head.replace('NAME', name) + body);
  }

  const dir = tmp('agy-fake-');
  const { bin } = fakeAgy(dir);
  const r = runNode(compatProbe, ['--json', '--no-live', '--workspace', ws, '--agy', bin], { timeoutMs: 60_000 });
  const report = JSON.parse(r.stdout);
  assert.equal(report.checks.skillBodyLimit.state, 'failed', 'one byte over the measured limit must be red');
  assert.match(report.checks.skillBodyLimit.detail, new RegExp(declared[0]));
  assert.equal(report.checks.packageSkills.state, 'failed');
  const verdicts = Object.fromEntries(report.skillPortfolio.map((s) => [s.name, s.verdict]));
  assert.equal(verdicts[declared[0]], 'incompatible');
  const row = report.checks.skillBodyLimit.evidence.perSkill.find((s) => s.name === declared[0]);
  assert.equal(row.headroomBytes, -1, 'the over-limit body must report a negative headroom');
});

test('B11 an agy that emits no body-limit warning ⇒ not-evaluated with a reason, NEVER the declared 24000 as a pass', () => {
  const dir = tmp('agy-fake-');
  // Models a version bump that changed/removed the warning: the declaration still says 24000, and a
  // probe that trusted it would report "passed" without having measured anything.
  const { bin } = fakeAgy(dir, { emitBodyLimit: false });
  const r = runNode(compatProbe, ['--json', '--no-live', '--agy', bin], { timeoutMs: 60_000 });
  const report = JSON.parse(r.stdout);
  const check = report.checks.skillBodyLimit;
  assert.equal(check.state, 'not-evaluated', `expected not-evaluated, got ${check.state}: ${check.detail}`);
  assert.equal(check.evidence.limitBytes, null, 'a missing reading must not be filled from hosts.json');
  assert.ok(typeof check.detail === 'string' && check.detail.trim().length > 0, 'a not-evaluated check must carry its reason');
  assert.ok(report.notEvaluatedReasons.some((x) => /body-limit warning|could not be measured/i.test(x)), report.notEvaluatedReasons.join(' | '));
  assert.equal(report.checks.packageSkills.state, 'not-evaluated', 'unknown truncation must not be judged compatible');
  assert.notEqual(report.verdict, 'compatible');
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

/** The DECLARED portable set, read from the real plugin/hosts.json — the same declaration the
 *  self-check and the installer read. A fixture that hard-coded a different list would test a
 *  shape the product does not ship. */
const DECLARED_PORTABLE = JSON.parse(fs.readFileSync(path.join(pluginDir, 'hosts.json'), 'utf8'))
  .portableSkills.map((s) => s.name);

/** A minimal repo-shaped fixture carrying the self-check + its sourced helper (+ the anchor lib).
 *  It ships the FULL declared portable set: the self-check's static arm judges every declared
 *  skill, so a one-skill fixture would fail for the wrong reason. */
function selfcheckFixture({ withMcpConfig = true, skillAsSymlink = true, declared = DECLARED_PORTABLE } = {}) {
  const root = tmp('agy-selfcheck-');
  const scripts = path.join(root, 'plugin', 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  // The self-check reads the declared skill set through gate-script-lib.sh's
  // hosts_declared_portable_skills (ONE reader shared with codex-stage1-selfcheck.sh), so the
  // fixture must carry that library — it is shell-only and has no module imports of its own.
  for (const f of ['agy-stage1-selfcheck.sh', 'gate-script-lib.sh', 'source-text-lib.ts']) {
    const src = path.join(pluginDir, 'scripts', f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(scripts, f));
  }
  fs.chmodSync(path.join(scripts, 'agy-stage1-selfcheck.sh'), 0o755);
  // The declaration — copied shape-identically (the checker reads it, not this fixture's intent).
  fs.writeFileSync(
    path.join(root, 'plugin', 'hosts.json'),
    JSON.stringify({ portableSkills: declared.map((name) => ({ name })), hostOnlySkills: {} }, null, 2),
  );
  fs.mkdirSync(path.join(root, 'plugin', 'agy', 'skills'), { recursive: true });
  fs.writeFileSync(path.join(root, 'plugin', 'agy', 'plugin.json'), JSON.stringify({ name: 'quay', version: '0.0.0' }));
  if (withMcpConfig) {
    fs.writeFileSync(
      path.join(root, 'plugin', 'agy', 'mcp_config.json'),
      JSON.stringify({ mcpServers: { quay: { command: 'node', args: ['~/.local/share/quay/quay.js', 'mcp'] } } }),
    );
  }
  for (const name of declared) {
    fs.mkdirSync(path.join(root, 'plugin', 'skills', name), { recursive: true });
    fs.writeFileSync(path.join(root, 'plugin', 'skills', name, 'SKILL.md'), `---\nname: ${name}\n---\n\nbody\n`);
    const packaged = path.join(root, 'plugin', 'agy', 'skills', name);
    if (skillAsSymlink) fs.symlinkSync(`../../skills/${name}`, packaged);
    else {
      fs.mkdirSync(packaged, { recursive: true });
      fs.writeFileSync(path.join(packaged, 'SKILL.md'), `---\nname: ${name}\n---\n\nbody\n`);
    }
  }
  fs.mkdirSync(path.join(root, 'packages', 'quay', 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'packages', 'quay-native', 'src'), { recursive: true });
  return root;
}

/** A private HOME carrying ONLY a placeholder stable dist (`~/.local/share/quay/quay.js`).
 *
 *  Why every self-check test that reads a verdict needs one: the script withholds its final verdict
 *  — `RESULT: NOT-EVALUATED` + exit 3, printed INSTEAD of the accumulated FAIL — whenever the stable
 *  dist is absent (it is the runtime stage 6 would use). So a test that judges an EARLIER arm must
 *  supply a dist it never exercises, or its result depends on whether the OPERATOR's home happens
 *  to carry an installed build: on a dev machine `~/.local/share/quay/quay.js` is real, while the
 *  full-suite runner deliberately points HOME at an ISOLATED provider home that seeds no dist.
 *  Measured 2026-12-13: D1 red under the runner, green under a standalone `scripts/test.sh` — the
 *  same tree, two answers. This helper makes the reading environment-independent (硬规则 4b: a test
 *  must not be a proxy for the operator's install). */
function homeWithStableDist() {
  const home = tmp('agy-home-dist-');
  fs.mkdirSync(path.join(home, '.local', 'share', 'quay'), { recursive: true });
  fs.writeFileSync(path.join(home, '.local', 'share', 'quay', 'quay.js'), '// placeholder\n');
  return home;
}

test('D1 a missing MCP config fails the self-check (nonzero) even when the client exists', () => {
  const root = selfcheckFixture({ withMcpConfig: false });
  const fake = fakeAgy(tmp('agy-fake-'));
  // The self-check checks for the STABLE dist BEFORE it prints its final RESULT summary — an absent
  // dist short-circuits to NOT-EVALUATED, so this assertion only holds when `$HOME/.local/share/quay/
  // quay.js` exists. The suite runs every child under an ISOLATED home (full-suite-runner seeds only
  // an auth/config allowlist, never an operator build artifact), so reading the AMBIENT home made this
  // test pass or fail on scheduling: whichever sibling test happened to install the dist first decided
  // it. Give the spawned self-check its OWN home carrying the placeholder (the D4 fixture), so the
  // reading is hermetic — it asserts the packaging verdict, not whether the operator has quay installed.
  const r = spawnSync('bash', [path.join(root, 'plugin', 'scripts', 'agy-stage1-selfcheck.sh'), '--agy', fake.bin, '--no-install', '--no-register'], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, HOME: homeWithStableDist() },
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
  const home = homeWithStableDist();
  const r = spawnSync('bash', [path.join(root, 'plugin', 'scripts', 'agy-stage1-selfcheck.sh'), '--agy', fake.bin, '--no-install'], {
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /left no tool schemas/);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// E. gap-agy-package-portable-skills-and-install — the package carries the DECLARED set, the
//    installer is repeatable and three-valued, and the artifact really ships both surfaces.
//    (AC1/AC2/AC3/AC4/AC5.)
// ─────────────────────────────────────────────────────────────────────────────────────────────

const installerScript = path.join(pluginDir, 'scripts', 'agy-plugin-install.sh');
const parityScript = path.join(pluginDir, 'scripts', 'host-parity-check.ts');

test('E1 the agy package carries EXACTLY the declared portable set, each a symlink into plugin/skills', () => {
  const delivered = fs.readdirSync(path.join(agyPackage, 'skills')).sort();
  assert.deepEqual(delivered, [...DECLARED_PORTABLE].sort(), 'the package must carry every declared skill and nothing else');
  for (const name of DECLARED_PORTABLE) {
    const link = path.join(agyPackage, 'skills', name);
    assert.ok(fs.lstatSync(link).isSymbolicLink(), `${name} must be a symlink (one policy, no copy)`);
    assert.equal(fs.realpathSync(link), fs.realpathSync(path.join(pluginDir, 'skills', name)), `${name} must resolve to the canonical skill`);
  }
});

test('E2 host-parity-check reports agy.skillsDelivered green with the declared count', () => {
  const r = runNode(parityScript, ['--json'], { timeoutMs: 120_000 });
  const report = JSON.parse(r.stdout);
  const check = report.checks.find((c) => c.name === 'agy.skillsDelivered');
  assert.ok(check, 'agy.skillsDelivered must be part of the enumeration');
  assert.equal(check.state, 'passed', check.detail);
  assert.ok(check.detail.includes(`${DECLARED_PORTABLE.length}/${DECLARED_PORTABLE.length}`), check.detail);
});

test('E3 agy plugin validate --strict passes with skills=12 and mcpServers=1 (live CLI; skipped when agy is absent)', (t) => {
  const version = spawnSync('agy', ['--version'], { encoding: 'utf8', timeout: 30_000 });
  if (version.status !== 0 || !String(version.stdout || '').trim()) {
    t.skip('agy is not installed on this machine — the validator reading cannot be taken here');
    return;
  }
  const r = spawnSync('agy', ['plugin', 'validate', '--strict', '--json', agyPackage], { encoding: 'utf8', timeout: 180_000 });
  assert.equal(r.status, 0, `strict validation must exit 0:\n${r.stdout}\n${r.stderr}`);
  const report = JSON.parse(r.stdout);
  assert.equal(report.components.skills, DECLARED_PORTABLE.length, 'the validator must see every declared skill');
  assert.equal(report.components.mcpServers, 1);
});

test('E4 the installer --dry-run lists the whole declared set + the MCP step, and writes nothing', () => {
  const home = tmp('agy-install-dry-');
  const fake = fakeAgy(tmp('agy-fake-'));
  const r = spawnSync('bash', [installerScript, '--dry-run', '--agy', fake.bin], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
  });
  assert.equal(r.status, 0, `dry-run must exit 0 on a complete package:\n${r.stdout}\n${r.stderr}`);
  for (const name of DECLARED_PORTABLE) {
    assert.ok(r.stdout.includes(name), `the dry-run plan must list ${name}:\n${r.stdout}`);
  }
  assert.match(r.stdout, /agy plugin install/, 'the plan must name the install step');
  assert.match(r.stdout, /agy mcp add/, 'the plan must name the MCP registration step');
  // NOTHING written: the plugin dir and the user-level MCP config are both absent in the temp HOME.
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'config', 'plugins', 'quay')), false, 'dry-run must not install');
  assert.equal(fs.existsSync(path.join(home, '.gemini', 'config', 'mcp_config.json')), false, 'dry-run must not register MCP');
  // And the client was never asked to install (positional: the recorded argv, not the prose).
  const invocations = fs.readFileSync(fake.invocationLog, 'utf8');
  assert.ok(!/"install"/.test(invocations), `dry-run must not call agy plugin install:\n${invocations}`);
});

test('E5 the installer --verify is non-zero when the package is not installed', () => {
  const home = tmp('agy-install-verify-');
  const fake = fakeAgy(tmp('agy-fake-'));
  const r = spawnSync('bash', [installerScript, '--verify', '--agy', fake.bin], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
  });
  assert.equal(r.status, 1, `a missing installed package must fail (exit 1), got ${r.status}:\n${r.stdout}`);
  assert.match(r.stdout, /installed package absent/);
});

test('E6 the installer --verify names a declared skill that the installed package is missing', () => {
  const home = tmp('agy-install-partial-');
  const installed = path.join(home, '.gemini', 'config', 'plugins', 'quay');
  fs.mkdirSync(path.join(installed, 'skills'), { recursive: true });
  fs.writeFileSync(path.join(installed, 'plugin.json'), JSON.stringify({ name: 'quay', version: '0.0.0' }));
  fs.writeFileSync(path.join(installed, 'mcp_config.json'), JSON.stringify({ mcpServers: { quay: { command: 'node', args: [path.join(home, '.local', 'share', 'quay', 'quay.js'), 'mcp'] } } }));
  const missing = DECLARED_PORTABLE[DECLARED_PORTABLE.length - 1];
  for (const name of DECLARED_PORTABLE.filter((n) => n !== missing)) {
    fs.mkdirSync(path.join(installed, 'skills', name), { recursive: true });
    fs.writeFileSync(path.join(installed, 'skills', name, 'SKILL.md'), `---\nname: ${name}\n---\n\nbody\n`);
  }
  const fake = fakeAgy(tmp('agy-fake-'), { mcpList: 'NAME  TYPE   STATUS   COMMAND/URL\nquay  stdio  enabled  node x mcp' });
  const r = spawnSync('bash', [installerScript, '--verify', '--agy', fake.bin], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
  });
  assert.equal(r.status, 1, `a missing declared skill must fail (exit 1), got ${r.status}:\n${r.stdout}`);
  assert.ok(r.stdout.includes(missing), `the failure must name ${missing}:\n${r.stdout}`);
});

test('E6b the installer --verify names a references/ file a skill body points at but the install lacks', () => {
  const home = tmp('agy-install-refs-');
  const installed = path.join(home, '.gemini', 'config', 'plugins', 'quay');
  fs.mkdirSync(path.join(installed, 'skills'), { recursive: true });
  fs.writeFileSync(path.join(installed, 'plugin.json'), JSON.stringify({ name: 'quay', version: '0.0.0' }));
  fs.writeFileSync(
    path.join(installed, 'mcp_config.json'),
    JSON.stringify({ mcpServers: { quay: { command: 'node', args: [path.join(home, '.local', 'share', 'quay', 'quay.js'), 'mcp'] } } }),
  );
  const carrier = DECLARED_PORTABLE[0];
  for (const name of DECLARED_PORTABLE) {
    fs.mkdirSync(path.join(installed, 'skills', name), { recursive: true });
    // The FIRST skill's body points at a reference; the file is deliberately NOT written.
    const body = name === carrier
      ? '\n**Read `references/absent-reference.md` when** you need the moved detail.\n'
      : '\nbody\n';
    fs.writeFileSync(path.join(installed, 'skills', name, 'SKILL.md'), `---\nname: ${name}\n---\n${body}`);
  }
  // A fake that reports the plugin as installed, so the ONLY failure in the negative arm is the
  // dangling reference (otherwise "plugin list is empty" would mask what this test judges).
  const fake = fakeAgy(tmp('agy-fake-'), { installSkills: true });
  const runVerify = () =>
    spawnSync('bash', [installerScript, '--verify', '--no-register', '--agy', fake.bin], {
      encoding: 'utf8',
      timeout: 120_000,
      env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
    });

  const red = runVerify();
  assert.equal(red.status, 1, `a dangling references/ pointer must fail (exit 1), got ${red.status}:\n${red.stdout}`);
  assert.match(red.stdout, /references\/absent-reference\.md/, `the failure must name the missing file:\n${red.stdout}`);
  assert.match(red.stdout, new RegExp(carrier), 'the failure must name the skill whose body points at it');

  // POSITIVE ARM: the same package with the file present passes the reference check, so the red
  // above is the file's absence and not a check that is red for everything.
  fs.mkdirSync(path.join(installed, 'skills', carrier, 'references'), { recursive: true });
  fs.writeFileSync(path.join(installed, 'skills', carrier, 'references', 'absent-reference.md'), '# detail\n');
  const green = runVerify();
  assert.match(green.stdout, /references\/ file\(s\) named by the skill bodies resolve/, `expected a reference PASS:\n${green.stdout}`);
  assert.doesNotMatch(green.stdout, /FAIL: installed: 'references\/absent-reference\.md'/, green.stdout);
});

test('E7 the self-check reports the declared skill count and the MCP connection after a real install', () => {
  // A fake client that MATERIALISES the install (like agy) and writes its own tool-schema record for
  // both the user-level and the plugin-level server. This proves the self-check's READINGS work; the
  // real-client run is `bash plugin/scripts/agy-stage1-selfcheck.sh` (a fixture can never stand in
  // for that reading — hard rule 4 推论三).
  const fake = fakeAgy(tmp('agy-fake-'), {
    installSkills: true,
    onSession: () => `
  const root = path.join(process.env.HOME, '.gemini', 'antigravity-cli', 'mcp');
  for (const d of ['quay', 'quay_quay']) {
    fs.mkdirSync(path.join(root, d), { recursive: true });
    fs.writeFileSync(path.join(root, d, 'task_list.json'), '{}');
  }
`,
  });
  const home = tmp('agy-home-');
  fs.mkdirSync(path.join(home, '.local', 'share', 'quay'), { recursive: true });
  fs.writeFileSync(path.join(home, '.local', 'share', 'quay', 'quay.js'), '// placeholder\n');
  // The per-tool `*.json` records above are a `tools/list` reading — they CANNOT prove the CALL path
  // (the self-check's block 6b requires ≥1 successful `tools/call`). So the fixture HOME registers a
  // real server behind `quay` and answers one call; a `tools/list`-only fixture must now read
  // NOT-EVALUATED, which is exactly the three-valued behaviour block 6b adds.
  const srvDir = tmp('agy-srv-');
  const srv = path.join(srvDir, 'server.mjs');
  fs.writeFileSync(
    srv,
    `import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  if (m.method === "server/discover") out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  else if (m.method === "initialize") out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "fake-quay", version: "0.0.0" } } });
  else if (m.method === "tools/list") out({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "init" }] } });
  else if (m.method === "tools/call") out({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "{\\"dryRun\\": true}" }] } });
});
`,
  );
  fs.mkdirSync(path.join(home, '.gemini', 'config'), { recursive: true });
  fs.writeFileSync(
    path.join(home, '.gemini', 'config', 'mcp_config.json'),
    JSON.stringify({ mcpServers: { quay: { command: process.execPath, args: [srv] } } }),
  );
  const r = spawnSync('bash', [selfcheck], {
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
  });
  assert.equal(r.status, 0, `the self-check must pass on a complete install:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, new RegExp(`carries ${DECLARED_PORTABLE.length}/${DECLARED_PORTABLE.length} declared skills`));
  assert.match(r.stdout, /connected to the user-level 'quay' server/);
  assert.match(r.stdout, /real tools\/call/);
  assert.match(r.stdout, /RESULT: PASS/);
});

test('E8 the published artifact is asserted to carry the agy package and hosts.json (AC4)', async () => {
  // (a) the shipped-set rules — the ONE definition of what the publish step excludes — admit both
  // surfaces (this is the same matcher the assembly, the release gate and shipped-set.test use).
  const { isExcluded, parseRules, RULES_FILE_REL } = await import(path.join(pluginDir, 'scripts', 'shipped-set-rules.ts'));
  const rules = parseRules(fs.readFileSync(path.join(repoRoot, RULES_FILE_REL), 'utf8'));
  assert.ok(rules.length > 0, 'the rule file must yield rules (an empty set would make this vacuous)');
  for (const rel of ['agy/plugin.json', 'agy/mcp_config.json', 'agy/skills/init/SKILL.md', 'hosts.json']) {
    assert.equal(isExcluded(rel, false, rules), false, `${rel} must reach the artifact (the agy package + its declaration ship)`);
  }
  // (b) the assembly step ASSERTS it — a positional (code-position) reading of the publisher, so a
  // comment that merely describes the guard cannot satisfy this test.
  const { codeOnlyText } = await import(path.join(pluginDir, 'scripts', 'source-text-lib.ts'));
  const publishCode = codeOnlyText(fs.readFileSync(path.join(pluginDir, 'scripts', 'publish-dist-branch.sh'), 'utf8'));
  assert.ok(publishCode.includes('agy/plugin.json'), 'the publisher must assert the artifact carries agy/plugin.json');
  assert.ok(publishCode.includes('hosts.json'), 'the publisher must assert the artifact carries hosts.json');
  assert.ok(publishCode.includes('--install-agy'), 'the publisher must expose the artifact-install entry');
});

test('E9 an UNAUTHENTICATED client is reported as NOT-EVALUATED, not as a package failure (exit 3)', () => {
  // AC5's other half: a live reading the client cannot produce is missing evidence, never a verdict
  // about the package. Everything before the session passes here; the session itself is unauth.
  const fake = fakeAgy(tmp('agy-fake-'), { installSkills: true, authenticate: false });
  const home = tmp('agy-home-');
  fs.mkdirSync(path.join(home, '.local', 'share', 'quay'), { recursive: true });
  fs.writeFileSync(path.join(home, '.local', 'share', 'quay', 'quay.js'), '// placeholder\n');
  const r = spawnSync('bash', [selfcheck], {
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
  });
  assert.equal(r.status, 3, `an unauthenticated client must be NOT-EVALUATED (exit 3), got ${r.status}:\n${r.stdout}`);
  assert.match(r.stdout, /not authenticated/);
  assert.match(r.stdout, /RESULT: NOT-EVALUATED/);
  assert.doesNotMatch(r.stdout, /left no tool schemas/, 'an auth failure must not be reported as a broken package');
});

test('E15 a tools/list-only installation is NOT-EVALUATED: the call path needs a real tools/call', () => {
  // The defect this pins: agy's per-tool `*.json` files come from `tools/list`. They prove the server
  // ANSWERED A LIST and say nothing about `tools/call` — the path a real session uses, and the path
  // the stdout pollution was measured on. So a complete-looking install with NO reachable server
  // (nothing for the probe to call) must read NOT-EVALUATED (exit 3), never a PASS.
  const fake = fakeAgy(tmp('agy-fake-'), {
    installSkills: true,
    onSession: () => `
  const root = path.join(process.env.HOME, '.gemini', 'antigravity-cli', 'mcp');
  for (const d of ['quay', 'quay_quay']) {
    fs.mkdirSync(path.join(root, d), { recursive: true });
    fs.writeFileSync(path.join(root, d, 'task_list.json'), '{}');
  }
`,
  });
  const home = tmp('agy-home-nocall-');
  fs.mkdirSync(path.join(home, '.local', 'share', 'quay'), { recursive: true });
  fs.writeFileSync(path.join(home, '.local', 'share', 'quay', 'quay.js'), '// placeholder\n');
  // ⛔ Deliberately NO ~/.gemini/config/mcp_config.json: `agy mcp list` says quay is registered, but
  // there is no server definition for the probe to handshake, so no call can be made.
  const r = spawnSync('bash', [selfcheck], {
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
  });
  assert.equal(r.status, 3, `a list-only install must be NOT-EVALUATED (exit 3), got ${r.status}:\n${r.stdout}`);
  assert.match(r.stdout, /no real tools\/call was made/, 'the reading must say WHAT is missing, not just go red');
  assert.match(r.stdout, /RESULT: NOT-EVALUATED/);
});

test('E10 --uninstall leaves a PRE-EXISTING user-level MCP registration alone; --unregister removes it', () => {
  // Measured on this machine 2026-12-07: an --uninstall that also ran `agy mcp remove` deleted a
  // registration the operator had made BEFORE the plugin install. A teardown must not remove state
  // it never created; the removal is an explicit opt-in.
  const home = tmp('agy-uninstall-home-');
  const fake = fakeAgy(tmp('agy-fake-'));
  const runUninstall = (extra) => {
    fs.writeFileSync(fake.invocationLog, '');
    const r = spawnSync('bash', [installerScript, '--uninstall', '--agy', fake.bin, ...extra], {
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, HOME: home, AGY_BIN: fake.bin },
    });
    assert.equal(r.status, 0, `--uninstall must exit 0:\n${r.stdout}`);
    return fs.readFileSync(fake.invocationLog, 'utf8');
  };
  const plain = runUninstall([]);
  assert.ok(!/"remove"/.test(plain), `--uninstall alone must not call agy mcp remove:\n${plain}`);
  const explicit = runUninstall(['--unregister']);
  assert.match(explicit, /\["mcp","remove","quay"\]/, `--uninstall --unregister must remove the registration:\n${explicit}`);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// F. gap-portable-skill-runtime-closure — the skill RUNTIME CLOSURE at the agy package boundary.
//    The publish rewrite turns `scripts/X.ts` into `scripts/dist/X.js` and deletes the raw .ts, so a
//    package that carries only skill DIRECTORIES points every skill at a file it does not ship.
//    The required set is DERIVED from the package's own (post-publish) bodies — never a bundle list.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** An ASSEMBLED-ARTIFACT-shaped agy package, the shape publish-dist-branch.sh produces: the artifact
 *  root carries `skills/` (POST-PUBLISH bodies) and `scripts/dist/*.js`; `agy/skills/<name>` are the
 *  symlinks the package ships (`cp -RL` dereferences them at install). */
const START_DRIVERS_REL = 'scripts/dist/start-drivers.js';
/** The entrypoint the installer interrogates with `--print-cli --json`: the synthetic bundle must
 *  honor that readout (exit 0 + `state:"resolved"` + an `entry` that exists), never be an inert stub. */
const START_DRIVERS_STUB = [
  '// synthetic bundle — answers the --print-cli --json readout contract',
  'const entry = process.argv[1];',
  'console.log(JSON.stringify({ state: "resolved", entry, argv0: entry, args: [], source: "fixture", entryExists: true }));',
  '',
].join('\n');

function assembledAgyArtifact(tag) {
  const root = tmp(tag);
  fs.mkdirSync(path.join(root, 'skills'), { recursive: true });
  fs.mkdirSync(path.join(root, 'agy', 'skills'), { recursive: true });
  for (const name of DECLARED_PORTABLE) {
    fs.cpSync(path.join(pluginDir, 'skills', name), path.join(root, 'skills', name), { recursive: true });
    fs.symlinkSync(`../../skills/${name}`, path.join(root, 'agy', 'skills', name));
  }
  // the publish REWRITE itself, with the publish's own bundling predicate
  const rewrite = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) rewrite(p);
      else if (p.endsWith('.md')) {
        const text = fs.readFileSync(p, 'utf8');
        const out = rewriteMarkdown(text, (kind, name) => fs.existsSync(path.join(pluginDir, kind, `${name}.ts`)));
        if (out !== text) fs.writeFileSync(p, out, 'utf8');
      }
    }
  };
  rewrite(path.join(root, 'skills'));
  // the bundles the rewritten bodies reference — exactly what build-plugin-dist produces
  const closure = deriveSkillRuntimeClosure(
    DECLARED_PORTABLE.map((n) => path.join(root, 'skills', n)),
    CLOSURE_PATTERNS,
  );
  for (const rel of closure.required) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    // `scripts/dist/start-drivers.js` is not just a file the closure carries: the installer JUDGES
    // its `--print-cli --json` readout (AC4 of gap-start-drivers-installed-layout-cli-unresolvable),
    // so the synthetic entrypoint must ANSWER that contract. An inert comment here would model a
    // bundle that cannot run — which is precisely what the gate now (correctly) fails.
    fs.writeFileSync(path.join(root, rel), rel === START_DRIVERS_REL ? START_DRIVERS_STUB : `// synthetic bundle ${rel}\n`);
  }
  fs.copyFileSync(path.join(pluginDir, 'hosts.json'), path.join(root, 'hosts.json'));
  fs.writeFileSync(path.join(root, 'agy', 'plugin.json'), JSON.stringify({ name: 'quay', version: '0.0.0' }));
  fs.writeFileSync(
    path.join(root, 'agy', 'mcp_config.json'),
    JSON.stringify({ mcpServers: { quay: { command: 'node', args: ['~/.local/share/quay/quay.js', 'mcp'] } } }),
  );
  return { root, pkg: path.join(root, 'agy'), closure };
}

function runInstaller(args, env = {}) {
  return spawnSync('bash', [installerScript, ...args], {
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, ...env },
  });
}

test('E11 (AC2): the assembled agy package passes the DERIVED closure; removing one referenced bundle names its relative path', () => {
  const a = assembledAgyArtifact('agy-closure-');
  const fake = fakeAgy(tmp('agy-fake-'));
  const home = tmp('agy-closure-home-');
  // Value-false precondition: an empty derivation would make the pass below vacuous.
  assert.ok(a.closure.required.length > 1, `the fixture must derive real bundles (got ${JSON.stringify(a.closure.required)})`);
  assert.deepEqual(a.closure.prePublish, [], 'the fixture bodies must be POST-publish');

  const green = runInstaller(['--dry-run', '--package', a.pkg, '--agy', fake.bin], { HOME: home, AGY_BIN: fake.bin });
  assert.equal(green.status, 0, `a complete assembled package must pass:\n${green.stdout}\n${green.stderr}`);
  assert.match(
    green.stdout,
    new RegExp(`source: ${a.closure.required.length} skill runtime reference\\(s\\) resolve`),
    `the pass must carry the derived count:\n${green.stdout}`,
  );

  // Negative: remove ONE derived bundle from the artifact → the package-boundary judge fails and
  // NAMES its plugin-root-relative path.
  const rel = a.closure.required[0];
  fs.rmSync(path.join(a.root, rel));
  const red = runInstaller(['--dry-run', '--package', a.pkg, '--agy', fake.bin], { HOME: home, AGY_BIN: fake.bin });
  assert.equal(red.status, 1, `a package missing a derived bundle must fail:\n${red.stdout}`);
  assert.ok(red.stdout.includes(`'${rel}'`), `the failure must name the relative path ${rel}:\n${red.stdout}`);

  // Recovery arm: restore it and the same reading flips green.
  fs.mkdirSync(path.dirname(path.join(a.root, rel)), { recursive: true });
  fs.writeFileSync(path.join(a.root, rel), '// restored\n');
  const restored = runInstaller(['--dry-run', '--package', a.pkg, '--agy', fake.bin], { HOME: home, AGY_BIN: fake.bin });
  assert.equal(restored.status, 0, `restoring the bundle must return the package to pass:\n${restored.stdout}`);
});

test('E12 (AC2): a NON-CODE runtime file referenced by a portable skill is in the SAME derived closure', () => {
  // The derivation is not code-only: a referenced tool may read a data file, and a package that
  // carries the bundle but drops its data ships a tool that cannot run.
  const a = assembledAgyArtifact('agy-closure-data-');
  const dataRel = 'scripts/skill-runtime-data-probe.json';
  fs.appendFileSync(
    path.join(a.root, 'skills', 'quay-file-task', 'SKILL.md'),
    '\nThe schema lives at `${CLAUDE_PLUGIN_ROOT}/' + dataRel + '`.\n',
  );
  fs.writeFileSync(path.join(a.root, dataRel), '{"probe":true}\n');
  const fake = fakeAgy(tmp('agy-fake-'));
  const home = tmp('agy-closure-data-home-');

  const derived = deriveSkillRuntimeClosure(
    DECLARED_PORTABLE.map((n) => path.join(a.root, 'skills', n)),
    CLOSURE_PATTERNS,
  );
  assert.ok(derived.required.includes(dataRel), `the data file must be part of the derived closure (got ${JSON.stringify(derived.required)})`);

  const green = runInstaller(['--dry-run', '--package', a.pkg, '--agy', fake.bin], { HOME: home, AGY_BIN: fake.bin });
  assert.equal(green.status, 0, `the package carrying the data file must pass:\n${green.stdout}`);
  fs.rmSync(path.join(a.root, dataRel));
  const red = runInstaller(['--dry-run', '--package', a.pkg, '--agy', fake.bin], { HOME: home, AGY_BIN: fake.bin });
  assert.equal(red.status, 1, `a package dropping the referenced data file must fail:\n${red.stdout}`);
  assert.ok(red.stdout.includes(`'${dataRel}'`), `the failure must name the data path:\n${red.stdout}`);
});

test('E13 (AC2/DoD): a real (staged + installed) agy install CARRIES its own runtime bundles', () => {
  const a = assembledAgyArtifact('agy-closure-install-');
  const home = tmp('agy-closure-install-home-');
  const fake = fakeAgy(tmp('agy-fake-'), { installSkills: true, mcpList: 'NAME  TYPE   STATUS   COMMAND/URL\nquay  stdio  enabled  node x mcp' });
  const r = runInstaller(['--package', a.pkg, '--agy', fake.bin], { HOME: home, AGY_BIN: fake.bin });
  assert.equal(r.status, 0, `a complete assembled package must install cleanly:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /carried \d+ derived skill runtime file\(s\)/, `the install must report the carried closure:\n${r.stdout}`);
  const installed = path.join(home, '.gemini', 'config', 'plugins', 'quay');
  for (const rel of a.closure.required) {
    assert.ok(fs.existsSync(path.join(installed, rel)), `the INSTALLED package must carry its own ${rel}`);
  }
  assert.match(r.stdout, /installed: \d+ skill runtime reference\(s\) resolve under/, `the installed judge must report its own resolution:\n${r.stdout}`);
});

test('E14 (AC3): the INSTALLED package must resolve its OWN scripts — stable CLI/MCP dist is never its plugin root', () => {
  const home = tmp('agy-closure-installed-');
  const installed = path.join(home, '.gemini', 'config', 'plugins', 'quay');
  fs.mkdirSync(path.join(installed, 'skills'), { recursive: true });
  fs.writeFileSync(path.join(installed, 'plugin.json'), JSON.stringify({ name: 'quay', version: '0.0.0' }));
  fs.writeFileSync(
    path.join(installed, 'mcp_config.json'),
    JSON.stringify({ mcpServers: { quay: { command: 'node', args: [path.join(home, '.local', 'share', 'quay', 'quay.js'), 'mcp'] } } }),
  );
  const rel = 'scripts/dist/installed-closure-probe.js';
  for (const name of DECLARED_PORTABLE) {
    const dir = path.join(installed, 'skills', name);
    fs.mkdirSync(dir, { recursive: true });
    const extra = name === DECLARED_PORTABLE[0] ? `\nRun \`node \${CLAUDE_PLUGIN_ROOT}/${rel}\` once.\n` : '';
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\n---\n\nbody\n${extra}`);
  }
  // `installSkills: true` makes the fake's `plugin list --json` report the installed plugin (the
  // loader reading the judge takes); --verify never calls `plugin install`, so nothing is staged.
  const fake = fakeAgy(tmp('agy-fake-'), { installSkills: true, mcpList: 'NAME  TYPE   STATUS   COMMAND/URL\nquay  stdio  enabled  node x mcp' });

  // Arm 1: nothing carries it → the installed judge fails NAMING the relative path.
  const missing = runInstaller(['--verify', '--agy', fake.bin], { HOME: home, AGY_BIN: fake.bin });
  assert.equal(missing.status, 1, `an installed package missing its own bundle must fail:\n${missing.stdout}`);
  assert.ok(missing.stdout.includes(`'${rel}'`), `the failure must name ${rel}:\n${missing.stdout}`);

  // Arm 2: the STABLE CLI/MCP dist carries it, the installed package does not → STILL fails. This is
  // the arm that proves stable dist is not selected as an agy plugin root (DoD).
  fs.mkdirSync(path.dirname(path.join(home, '.local', 'share', 'quay', rel)), { recursive: true });
  fs.writeFileSync(path.join(home, '.local', 'share', 'quay', rel), '// stable dist copy\n');
  const stableOnly = runInstaller(['--verify', '--agy', fake.bin], { HOME: home, AGY_BIN: fake.bin });
  assert.equal(stableOnly.status, 1, `a bundle present ONLY in the stable dist must not satisfy the package:\n${stableOnly.stdout}`);
  assert.ok(stableOnly.stdout.includes(`'${rel}'`), `the failure must still name ${rel}:\n${stableOnly.stdout}`);

  // Arm 3: the installed package carries its own copy → the SAME reading flips green.
  fs.mkdirSync(path.dirname(path.join(installed, rel)), { recursive: true });
  fs.writeFileSync(path.join(installed, rel), '// installed copy\n');
  fs.rmSync(path.join(home, '.local', 'share', 'quay', rel));
  const green = runInstaller(['--verify', '--agy', fake.bin], { HOME: home, AGY_BIN: fake.bin });
  assert.equal(green.status, 0, `the installed package must pass once it resolves its own scripts:\n${green.stdout}\n${green.stderr}`);
  assert.match(green.stdout, /installed: \d+ skill runtime reference\(s\) resolve under/, `the pass must name the installed root:\n${green.stdout}`);
});

// ── agy-mcp-sync.sh: the SINGLE-SWITCH dev dogfood channel (gap-agy-dev-dogfood-mcp-channel) ───
//
// The measurement (AGENTS.md) fixed the shape: two user-level SERVERS coexist safely, but two
// ENABLED plugins carrying the same skill names surface duplicate same-name slash commands. So the
// dev channel is a switch over ONE registration, and the properties that matter are mechanical:
//   · --dev leaves exactly one ENABLED quay server, and it is `quay-dev` at the dev build;
//   · the release registration's command/args are never rewritten (it is DISABLED, not removed);
//   · --release restores the pre-dev registry BYTE-FOR-BYTE (sha256), not "an equivalent file";
//   · a second --dev does not overwrite the restore point with the dev state it produced;
//   · anything it could not read, and anything an operator changed underneath it, is NOT-EVALUATED
//     or a refusal — never a silent clobber.

const syncScript = path.join(pluginDir, 'scripts', 'agy-mcp-sync.sh');

/** sha256 of bytes — the ONLY evidence that a restore is byte-exact rather than merely valid. */
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** A machine with one release registration (+ an unrelated server) and a dev build on disk. */
function syncFixture() {
  const root = tmp('agy-sync-')
  const home = path.join(root, 'home')
  const bin = path.join(root, 'bin')
  fs.mkdirSync(path.join(home, '.gemini', 'config'), { recursive: true })
  fs.mkdirSync(path.join(home, '.local', 'share', 'quay'), { recursive: true })
  fs.mkdirSync(bin, { recursive: true })
  const stable = path.join(home, '.local', 'share', 'quay', 'quay.js')
  fs.writeFileSync(stable, '// stable dist\n')
  const devDist = path.join(root, 'plugin', 'vendor', 'quay', 'dist', 'quay.js')
  fs.mkdirSync(path.dirname(devDist), { recursive: true })
  fs.writeFileSync(devDist, '// vendored dev build\n')
  const registry = path.join(home, '.gemini', 'config', 'mcp_config.json')
  const servers = {
    playwright: { command: 'npx', args: ['-y', '@playwright/mcp@latest'], disabled: false },
    quay: { command: 'node', args: [stable, 'mcp'], disabled: false },
  }
  fs.writeFileSync(registry, `${JSON.stringify({ mcpServers: servers }, null, 2)}\n`)
  const fake = fakeAgy(bin, { mcpRegistry: true })
  return { root, home, bin, registry, stable, devDist, fake }
}

function runSync(f, args, env = {}) {
  return spawnSync('bash', [syncScript, ...args, '--dist', f.devDist], {
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, HOME: f.home, PATH: `${f.bin}${path.delimiter}${process.env.PATH}`, ...env },
  })
}

const readRegistry = (f) => JSON.parse(fs.readFileSync(f.registry, 'utf8'))

test('S1 (AC4/AC5): --dev leaves EXACTLY ONE enabled quay server (quay-dev at the dev build) and --release restores the bytes', () => {
  const f = syncFixture()
  const before = fs.readFileSync(f.registry)
  const beforeSha = sha256(before)

  const status = runSync(f, ['--status'])
  assert.equal(status.status, 0, `a release-only machine is one channel:\n${status.stdout}`)
  assert.match(status.stdout, /release channel active: quay ->/, status.stdout)

  const dev = runSync(f, ['--dev'])
  assert.equal(dev.status, 0, `--dev must switch cleanly:\n${dev.stdout}\n${dev.stderr}`)
  const switched = readRegistry(f)
  // MEASURED 2026-12-10: a `disabled: true` row still spawns and still enumerates its tools, so
  // "one registration" requires the row to be GONE — and the snapshot is what keeps that lossless.
  assert.equal(switched.mcpServers.quay, undefined, 'the release row is REMOVED (a disabled row still spawns)')
  assert.deepEqual(JSON.parse(fs.readFileSync(`${f.registry}.quay-release.bak`, 'utf8')).mcpServers.quay.args, [f.stable, 'mcp'], 'the snapshot carries the release row intact')
  assert.equal(switched.mcpServers['quay-dev'].disabled, false)
  assert.deepEqual(switched.mcpServers['quay-dev'].args, [f.devDist, 'mcp'])
  assert.deepEqual(switched.mcpServers.playwright, readRegistry(f).mcpServers.playwright, 'unrelated servers survive')
  assert.match(dev.stdout, /channel=dev/, dev.stdout)

  const snapshot = `${f.registry}.quay-release.bak`
  assert.ok(fs.existsSync(snapshot), 'the pre-dev snapshot must exist (the restore point)')

  // Idempotent: a second --dev keeps the ORIGINAL snapshot (never the dev state it produced).
  const devAgain = runSync(f, ['--dev'])
  assert.equal(devAgain.status, 0, `a second --dev must stay green:\n${devAgain.stdout}`)
  assert.equal(
    sha256(fs.readFileSync(snapshot)),
    beforeSha,
    'the restore point must still be the PRE-DEV bytes',
  )

  const release = runSync(f, ['--release'])
  assert.equal(release.status, 0, `--release must restore cleanly:\n${release.stdout}\n${release.stderr}`)
  assert.match(release.stdout, /restored bytes match the snapshot/, release.stdout)
  assert.equal(
    sha256(fs.readFileSync(f.registry)),
    beforeSha,
    'the registry must be byte-identical to its pre-dev state',
  )
  assert.ok(!fs.existsSync(snapshot), 'the snapshot is consumed once the release state is live again')
  assert.equal(readRegistry(f).mcpServers['quay-dev'], undefined, 'no dev row survives --release')
})

test('S2 (AC4): the hazard state — BOTH enabled — is a FAIL, and --dev repairs it', () => {
  const f = syncFixture()
  const cfg = readRegistry(f)
  cfg.mcpServers['quay-dev'] = { command: 'node', args: [f.devDist, 'mcp'], disabled: false }
  fs.writeFileSync(f.registry, `${JSON.stringify(cfg, null, 2)}\n`)

  const both = runSync(f, ['--status'])
  assert.equal(both.status, 1, `two enabled channels must exit 1:\n${both.stdout}`)
  assert.match(both.stdout, /BOTH 'quay' and 'quay-dev' are ENABLED/, both.stdout)

  const repaired = runSync(f, ['--dev'])
  assert.equal(repaired.status, 0, `--dev must repair the ambiguous state:\n${repaired.stdout}`)
  const after = readRegistry(f)
  assert.equal(after.mcpServers.quay, undefined, 'the repair removes the release row, not just disables it')
  assert.equal(after.mcpServers['quay-dev'].disabled, false)
  assert.equal(runSync(f, ['--status']).status, 0, 'exactly one channel is active again')
})

test('S3 (AC3 硬规则 3b): an unreadable input is NOT-EVALUATED — never a pass, and nothing is written', () => {
  const f = syncFixture()
  const before = fs.readFileSync(f.registry)
  const missingDist = spawnSync('bash', [syncScript, '--dev', '--dist', path.join(f.root, 'gone', 'quay.js')], {
    encoding: 'utf8',
    env: { ...process.env, HOME: f.home, PATH: `${f.bin}${path.delimiter}${process.env.PATH}` },
  })
  assert.equal(missingDist.status, 3, `an absent dev build must exit 3:\n${missingDist.stdout}`)
  assert.match(missingDist.stdout, /NOT-EVALUATED/, missingDist.stdout)
  assert.deepEqual(fs.readFileSync(f.registry), before, 'a not-evaluated run writes nothing')

  // An agy CLI that is not there: `command -v` fails, so the registry cannot be read. (PATH is NOT
  // emptied — a PATH without /bin would fail to spawn bash itself, and that failure would be read
  // as this script's verdict, hard rule 4.)
  const noAgy = runSync(f, ['--status', '--agy', path.join(f.root, 'gone', 'agy')])
  assert.equal(noAgy.status, 3, `a missing agy CLI must exit 3:\n${noAgy.stdout}`)
  assert.match(noAgy.stdout, /agy CLI missing/, noAgy.stdout)

  const noRows = syncFixture()
  fs.writeFileSync(noRows.registry, `${JSON.stringify({ mcpServers: {} }, null, 2)}\n`)
  const none = runSync(noRows, ['--status'])
  assert.equal(none.status, 3, `no quay registration is not "one channel":\n${none.stdout}`)
})

test('S4 (AC2 边角): --release REFUSES to clobber an operator edit, and --dev refuses a foreign quay-dev', () => {
  // Arm 1: the operator removed our dev row under a live snapshot → restore is refused, file untouched.
  const f = syncFixture()
  assert.equal(runSync(f, ['--dev']).status, 0)
  const edited = readRegistry(f)
  delete edited.mcpServers['quay-dev']
  fs.writeFileSync(f.registry, `${JSON.stringify(edited, null, 2)}\n`)
  const editedBytes = fs.readFileSync(f.registry)
  const refused = runSync(f, ['--release'])
  assert.equal(refused.status, 1, `an operator edit must be refused, not overwritten:\n${refused.stdout}`)
  assert.match(refused.stdout, /refusing to restore/, refused.stdout)
  assert.deepEqual(fs.readFileSync(f.registry), editedBytes, 'the refusal must not write')

  // Arm 2: a pre-existing quay-dev at a FOREIGN path is state this tool did not create.
  const g = syncFixture()
  const cfg = readRegistry(g)
  cfg.mcpServers['quay-dev'] = { command: 'node', args: ['/opt/other/quay.js', 'mcp'], disabled: false }
  fs.writeFileSync(g.registry, `${JSON.stringify(cfg, null, 2)}\n`)
  const foreignBytes = fs.readFileSync(g.registry)
  const foreign = runSync(g, ['--dev'])
  assert.equal(foreign.status, 1, `a foreign quay-dev must be refused:\n${foreign.stdout}`)
  assert.match(foreign.stdout, /would overwrite a registration this script did not create/, foreign.stdout)
  assert.deepEqual(fs.readFileSync(g.registry), foreignBytes, 'the refusal must not write')
})

test('S5 (AC2): --release without a snapshot undoes the switch through agy verbs (dev rows, disabled release)', () => {
  const f = syncFixture()
  const cfg = readRegistry(f)
  delete cfg.mcpServers.quay // the shape --dev itself leaves behind
  cfg.mcpServers['quay-dev'] = { command: 'node', args: [f.devDist, 'mcp'], disabled: false }
  fs.writeFileSync(f.registry, `${JSON.stringify(cfg, null, 2)}\n`)

  const release = runSync(f, ['--release'])
  assert.equal(release.status, 0, `the verb path must restore the release channel:\n${release.stdout}\n${release.stderr}`)
  const after = readRegistry(f)
  assert.equal(after.mcpServers['quay-dev'], undefined, 'the dev row is removed')
  assert.deepEqual(after.mcpServers.quay.args, [f.stable, 'mcp'], 'the release row is re-added at the stable dist')
  assert.equal(runSync(f, ['--status']).status, 0)
})

// ── E9: the CALL-PATH token is THREE-VALUED, and every value is constructible ──────────────────────
// `agy-stage1-selfcheck.sh` block 6b consumes exactly ONE token from `agy-mcp-path-probe.ts
// --call-status` (硬规则 5b: one implementation). Its three values map onto the self-check's three
// outcomes: `ok:<tool>` ⇒ pass, `impure:<n>` ⇒ failed (a strict client drops the server),
// `no-call` / `call-failed:<why>` ⇒ named NOT-EVALUATED. Until this test the vocabulary was only
// asserted in prose, and the 2026-12-16 CI host read `no-call` for a server that DID list `init` —
// because the probe's client lookup (a PATH `agy`) failed and it never reached the handshake. Each
// value below is now produced by a fixture on purpose, on any host.
test('E16 the call-path token takes all three values: ok:<tool> / impure:<n> / no-call, from fixtures', () => {
  const callStatus = (home) =>
    runNode(mcpProbe, ['--project', home.project, '--cwd', home.project, '--server', 'quay', '--agy', home.agy, '--no-live', '--call-status', '--timeout', '10'], {
      env: { HOME: home.home },
      timeoutMs: 60_000,
    });

  // (1) ok — the server lists a callable tool and answers the call.
  {
    const work = tmp('agy-tok-ok-');
    const project = path.join(work, 'project');
    fs.mkdirSync(project, { recursive: true });
    // A server that LISTS a read-only tool and ANSWERS `tools/call` (the shared `mcpServer` helper
    // models a server that lists only — which is exactly arm (3)'s premise shape, so it cannot be
    // reused here).
    const server = path.join(work, 'answering.mjs');
    fs.writeFileSync(
      server,
      `import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  if (m.method === "server/discover") out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  else if (m.method === "initialize") out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "answering", version: "0" } } });
  else if (m.method === "tools/list") out({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "task_list" }, { name: "task_get" }] } });
  else if (m.method === "tools/call") out({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "[]" }] } });
});
`,
    );
    const home = homeWithConfig({ quay: { command: NODE, args: [server] } });
    const r = callStatus({ project, home, agy: fakeAgy(work).bin });
    assert.equal(r.stdout.trim(), 'ok:task_list', `a listed, answering tool ⇒ ok:<tool> (got ${JSON.stringify(r.stdout.trim())}; stderr ${r.stderr})`);
  }

  // (2) failed — the server writes a NON-JSON line to stdout: a strict client drops it.
  {
    const work = tmp('agy-tok-impure-');
    const project = path.join(work, 'project');
    fs.mkdirSync(project, { recursive: true });
    const srv = path.join(work, 'impure.mjs');
    fs.writeFileSync(
      srv,
      `import readline from "node:readline";
process.stdout.write("progress: warming up\\n");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  if (m.method === "server/discover") out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  else if (m.method === "initialize") out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "impure", version: "0" } } });
  else if (m.method === "tools/list") out({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "task_list" }] } });
  else if (m.method === "tools/call") out({ jsonrpc: "2.0", id: m.id, result: { content: [] } });
});
`,
    );
    const home = homeWithConfig({ quay: { command: NODE, args: [srv] } });
    const r = callStatus({ project, home, agy: fakeAgy(work).bin });
    assert.match(r.stdout.trim(), /^impure:[1-9]/, `a non-JSON stdout line ⇒ impure:<n> (got ${JSON.stringify(r.stdout.trim())})`);
  }

  // (3) not-evaluated — the server lists only tools this probe refuses to call, so it makes NO call.
  {
    const work = tmp('agy-tok-nocall-');
    const project = path.join(work, 'project');
    fs.mkdirSync(project, { recursive: true });
    const server = mcpServer(work, { tools: ['mystery_tool'] });
    const home = homeWithConfig({ quay: { command: NODE, args: [server] } });
    const r = callStatus({ project, home, agy: fakeAgy(work).bin });
    assert.equal(r.stdout.trim(), 'no-call', `no callable tool listed ⇒ no-call (a named not-evaluated), got ${JSON.stringify(r.stdout.trim())}`);
    // …and the report says WHY (the same run in --json carries the reason).
    const j = runNode(mcpProbe, ['--project', project, '--cwd', project, '--server', 'quay', '--agy', fakeAgy(work).bin, '--no-live', '--json', '--timeout', '10'], {
      env: { HOME: home },
      timeoutMs: 60_000,
    });
    assert.match(j.stdout, /listed no callable tool/, 'the not-evaluated reason must name the empty callable set');
  }
});
