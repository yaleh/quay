// @test-group engine
// plugin/test/codebuddy-skill-delivery-probe.test.mjs — gap-codebuddy-skill-delivery-measurement.
//
// What this file judges, and what it leaves to the real probe:
//   • THE SIX ARMS' VERDICT MACHINERY, driven by a scripted fake `codebuddy`: a healthy client
//     passes all six; a client whose Skill tool description carries no <available_skills> block
//     fails M3; one that silently collapses a same-name conflict to a single entry fails M5; an
//     install that drops a SKILL.md fails M2; one that rejects a buildable manifest fails M1; one
//     whose `mcp list` stops reporting ✓ Connected fails M6.
//   • THE TWO NEGATIVE RUNS: a missing CLI (exit 3, `CAUSE=codebuddy-cli-missing`) and
//     `--no-model-endpoint` (exit 3, `CAUSE=model-endpoint-unavailable` with M3–M5 not-evaluated
//     and M1/M2/M6 still measured) — a not-evaluated arm must never exit 0 under
//     `--assert-measured`.
//   • THE PARSERS: `parseSkillList` (qualified names, per-marketplace conflicts, the `…`
//     truncation marker), `readPortableSkills` (missing/empty declaration is its own state), and
//     `parseManifestValidation`.
//
// ⛔ NOT here: the real CodeBuddy client. That reading lives in the committed evidence file
//    (`docs/evidence/codebuddy-skill-delivery-measurement.json`), produced by running the probe
//    against CodeBuddy 2.191.2 — a fixture that fabricates a client's request would prove our
//    parser, not the client (硬规则 4 推论三). The fixture below reproduces the MEASURED shapes
//    (2.191.2, 2026-12-15) so the arm logic is what is under test.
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
const PROBE_TS = path.join(pluginDir, 'scripts', 'codebuddy-skill-delivery-probe.ts');
const LIB_TS = path.join(pluginDir, 'scripts', 'codebuddy-probe-lib.ts');
const NODE = process.execPath;

const CREATED_TEMP_DIRS = [];
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

function runProbe(args, opts = {}) {
  return spawnSync(NODE, ['--no-warnings', '--experimental-strip-types', PROBE_TS, ...args], {
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 600_000,
    cwd: repoRoot,
    env: { ...process.env, ...(opts.env ?? {}) },
  });
}

function parseJson(result, label) {
  try {
    return JSON.parse(result.stdout);
  } catch {
    assert.fail(`${label}: stdout is not JSON (exit ${result.status}): ${(result.stdout || result.stderr).slice(0, 900)}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// The scripted CLI. It reproduces the MEASURED shapes of CodeBuddy 2.191.2 (2026-12-15):
//   · `plugin validate <pkg>`          prints `Validating plugin manifest: <path>`, `✔ Validation
//                                      passed`, then JSON {"path","valid":true,"type":"plugin"} —
//                                      and it does NOT check that the skills directories exist.
//   · `plugin add -s user --yes <pkg>` copies the package into
//                                      `<CODEBUDDY_CONFIG_DIR>/plugins/cache/local-<hash>/<plugin>/<version>/`.
//   · `mcp add-json -s user NAME JSON` merges the entry into `<CODEBUDDY_CONFIG_DIR>/.mcp.json`.
//   · `mcp list`                       prints `Checking MCP server health...` + `name: argv - ✓ Connected`.
//   · `-p <prompt>`                    POSTs a chat-completions request whose `Skill` tool
//                                      description carries `<available_skills>`, then — when the
//                                      loopback endpoint answers with a Skill tool call — POSTs the
//                                      tool result (the SKILL.md body) and finishes.
// Modes let a test break exactly one arm.
// ─────────────────────────────────────────────────────────────────────────────────────────────
const FAKE_CLI = `#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';

const argv = process.argv.slice(2);
const mode = process.env.FAKE_CODEBUDDY_MODE || 'healthy';
const configDir = process.env.CODEBUDDY_CONFIG_DIR;
const baseUrl = process.env.CODEBUDDY_BASE_URL;
const DESC_CAP = 200;

const out = (s) => process.stdout.write(s + '\\n');
const err = (s) => process.stderr.write(s + '\\n');
const pluginRoot = () => path.join(configDir, 'plugins');
const cacheDir = () => path.join(pluginRoot(), 'cache');

function marketplaceId(packageDir) {
  return 'local-' + crypto.createHash('sha256').update(path.resolve(packageDir)).digest('hex').slice(0, 24);
}

function installPlugin(packageDir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, '.codebuddy-plugin', 'plugin.json'), 'utf8'));
  const mkt = marketplaceId(packageDir);
  const version = manifest.version + '-probe';
  const target = path.join(cacheDir(), mkt, manifest.name, version);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(packageDir, target, { recursive: true });
  const installedFile = path.join(pluginRoot(), 'installed_plugins.json');
  let doc = { version: 2, plugins: {} };
  try { doc = JSON.parse(fs.readFileSync(installedFile, 'utf8')); } catch {}
  const id = manifest.name + '@' + mkt;
  doc.plugins[id] = [{ scope: 'user', installPath: target, version, resolvedVersion: manifest.version, enabled: true }];
  fs.mkdirSync(path.dirname(installedFile), { recursive: true });
  fs.writeFileSync(installedFile, JSON.stringify(doc, null, 2) + '\\n');
  return { id, target, manifest };
}

function installedPlugins() {
  const file = path.join(pluginRoot(), 'installed_plugins.json');
  let doc = { plugins: {} };
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  return Object.entries(doc.plugins).map(([id, entries]) => ({ id, marketplace: id.split('@')[1], installPath: entries[0].installPath }));
}

function frontmatterDescription(skillMd) {
  const m = skillMd.match(/^---\\r?\\n([\\s\\S]*?)\\r?\\n---/);
  if (!m) return '';
  const line = m[1].split(/\\r?\\n/).find((l) => /^description\\s*:/.test(l));
  if (!line) return '';
  return line.replace(/^description\\s*:\\s*/, '').trim().replace(/^"(.*)"$/s, '$1');
}

function capDescription(description) {
  if (description.length <= DESC_CAP) return description;
  return description.slice(0, DESC_CAP - 1) + '\\u2026';
}

function skillsInstalled() {
  const groups = [];
  for (const plugin of installedPlugins()) {
    const skillsDir = path.join(plugin.installPath, 'skills');
    let names = [];
    try { names = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { names = []; }
    const entries = names.sort().map((name) => {
      const md = fs.readFileSync(path.join(skillsDir, name, 'SKILL.md'), 'utf8');
      return { name, description: capDescription(frontmatterDescription(md)), body: md };
    });
    groups.push({ marketplace: plugin.marketplace, plugin: plugin.id.split('@')[0], entries });
  }
  return groups;
}

function skillToolDescription() {
  const groups = skillsInstalled();
  // 'collapse': keep only the FIRST marketplace for each name — the silent-conflict defect.
  const seen = new Set();
  const lines = ['<available_skills>', 'skills under folder: (built-in)', '- loop: run something repeatedly'];
  for (const group of groups) {
    const kept = [];
    for (const entry of group.entries) {
      if (mode === 'collapse') {
        if (seen.has(entry.name)) continue;
        seen.add(entry.name);
      }
      kept.push(entry);
    }
    if (kept.length === 0) continue;
    lines.push('skills from plugin: ' + group.marketplace + ' / ' + group.plugin);
    const qualified = groups.length > 1;
    for (const entry of kept) lines.push('- ' + (qualified ? group.plugin + ':' : '') + entry.name + ': ' + entry.description);
  }
  lines.push('</available_skills>');
  if (mode === 'no-skills-block') return 'Execute a skill within the main conversation (no list rendered)';
  return 'Execute a skill within the main conversation\\n\\n' + lines.join('\\n');
}

function toolsPayload() {
  return [
    { type: 'function', function: { name: 'Read', description: 'read a file', parameters: { type: 'object' } } },
    { type: 'function', function: { name: 'Skill', description: skillToolDescription(), parameters: { type: 'object' } } },
  ];
}

function post(body) {
  return new Promise((resolve, reject) => {
    const url = new URL('/chat/completions', baseUrl);
    const payload = JSON.stringify(body);
    const req = http.request({ hostname: url.hostname, port: url.port, path: url.pathname, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), 'x-api-key': process.env.CODEBUDDY_API_KEY || '' } }, (res) => {
      let raw = '';
      res.on('data', (d) => { raw += d.toString(); });
      res.on('end', () => {
        const events = raw.split('\\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).filter((l) => l !== '[DONE]');
        const toolCalls = [];
        let text = '';
        for (const ev of events) {
          let chunk; try { chunk = JSON.parse(ev); } catch { continue; }
          const choice = (chunk.choices || [])[0] || {};
          const delta = choice.delta || {};
          if (delta.content) text += delta.content;
          for (const tc of delta.tool_calls || []) toolCalls.push(tc);
        }
        resolve({ text, toolCalls });
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function session() {
  const messages = [{ role: 'user', content: argv[argv.indexOf('-p') + 1] || 'probe' }];
  const first = await post({ model: 'default-model', messages, tools: toolsPayload(), stream: true });
  if (first.toolCalls.length === 0) { out(first.text || 'ok'); return; }
  const call = first.toolCalls[0];
  const args = JSON.parse(call.function.arguments || '{}');
  const groups = skillsInstalled();
  let body = 'skill not found';
  for (const group of groups) {
    const hit = group.entries.find((e) => e.name === args.skill);
    if (hit) { body = hit.body; break; }
  }
  messages.push({ role: 'assistant', content: null, tool_calls: [{ id: call.id || 'call_1', type: 'function', function: { name: call.function.name, arguments: call.function.arguments } }] });
  messages.push({ role: 'tool', tool_call_id: call.id || 'call_1', content: body });
  const second = await post({ model: 'default-model', messages, tools: toolsPayload(), stream: true });
  out(second.text || 'ok');
}

function mcpFile() { return path.join(configDir, '.mcp.json'); }
function readMcp() {
  try { return JSON.parse(fs.readFileSync(mcpFile(), 'utf8')); } catch { return { mcpServers: {} }; }
}

function main() {
  if (argv.includes('--version')) { out('9.9.9 (fake codebuddy)'); return 0; }
  const [cmd, sub] = argv;
  if (cmd === 'plugin' && sub === 'validate') {
    if (mode === 'validate-rejects') {
      out('Validating plugin manifest: ' + argv[2]);
      out(JSON.stringify({ path: argv[2], valid: false, type: 'plugin' }));
      return 1;
    }
    out('Validating plugin manifest: ' + path.join(argv[2], '.codebuddy-plugin', 'plugin.json'));
    out('');
    out('\\u2714 Validation passed');
    out(JSON.stringify({ path: path.join(argv[2], '.codebuddy-plugin', 'plugin.json'), valid: true, type: 'plugin' }));
    return 0;
  }
  if (cmd === 'plugin' && (sub === 'add' || sub === 'install' || sub === 'i')) {
    const packageDir = argv[argv.length - 1];
    if (mode === 'drop-skill') {
      // A package missing one SKILL.md: copy it, then delete one skill directory from the INSTALL
      // TREE (the real defect class M2 exists to catch).
      const r = installPlugin(packageDir);
      const names = fs.readdirSync(path.join(r.target, 'skills')).sort();
      if (names.length > 1) fs.rmSync(path.join(r.target, 'skills', names[names.length - 1]), { recursive: true, force: true });
      out('Installed ' + r.id + ' (enabled).');
      return 0;
    }
    const r = installPlugin(packageDir);
    out('Installed ' + r.id + ' (enabled).');
    return 0;
  }
  if (cmd === 'mcp' && sub === 'add-json') {
    const name = argv[argv.indexOf('-s') + 2];
    const json = JSON.parse(argv[argv.length - 1]);
    const doc = readMcp();
    doc.mcpServers = doc.mcpServers || {};
    doc.mcpServers[name] = json;
    fs.writeFileSync(mcpFile(), JSON.stringify(doc, null, 2) + '\\n');
    out('Added stdio MCP server ' + name + ' to user config');
    return 0;
  }
  if (cmd === 'mcp' && sub === 'list') {
    out('Checking MCP server health...');
    const doc = readMcp();
    for (const [name, entry] of Object.entries(doc.mcpServers || {})) {
      const connected = mode === 'no-connect' ? false : name === 'quay';
      out(name + ': ' + [entry.command, ...(entry.args || [])].join(' ') + ' - ' + (connected ? '\\u2713 Connected' : '\\u2717 Failed to connect'));
    }
    return 0;
  }
  if (argv.includes('-p')) { session().then(() => process.exit(0)).catch((e) => { err(String(e && e.message ? e.message : e)); process.exit(1); }); return null; }
  err('fake codebuddy: unsupported argv ' + argv.join(' '));
  return 2;
}

const code = main();
if (code !== null) process.exit(code);
`;

function fakeCli(dir, mode = 'healthy') {
  const bin = path.join(dir, 'codebuddy');
  fs.writeFileSync(bin, FAKE_CLI, { mode: 0o755 });
  return { bin, env: { FAKE_CODEBUDDY_MODE: mode } };
}

// ── the healthy run: all six arms ─────────────────────────────────────────────────────────────

test('healthy fake CLI: all six arms pass, --assert-measured exits 0, and the evidence file is written', () => {
  const dir = tmp('cbskill-healthy-');
  const { bin, env } = fakeCli(dir);
  const evidence = path.join(dir, 'evidence.json');
  const result = runProbe(['--json', '--assert-measured', '--codebuddy', bin, '--evidence', evidence], { env });
  assert.equal(result.status, 0, `probe exited ${result.status}; stderr: ${result.stderr.slice(0, 900)}`);
  const report = parseJson(result, 'healthy');
  for (const id of ['M1', 'M2', 'M3', 'M4', 'M5', 'M6']) {
    assert.equal(report.arms[id].state, 'passed', `${id} should pass: ${report.arms[id].detail}`);
  }
  assert.equal(report.verdict, 'passed');
  assert.equal(report.measured, true);
  assert.equal(report.dimensions.descriptionCap.state, 'passed', report.dimensions.descriptionCap.reason);
  assert.equal(report.dimensions.bodyHardCap.state, 'passed', report.dimensions.bodyHardCap.reason);
  assert.equal(report.zeroSideEffects.state, 'passed', report.zeroSideEffects.detail);
  // The loopback endpoint is the ONLY model base URL any invocation saw.
  assert.ok(report.modelBoundary.modelCapableInvocations >= 1);
  assert.deepEqual(report.modelBoundary.externalEndpointInvocations, []);
  assert.ok(report.modelBoundary.loopbackEndpoints.every((u) => u.includes('127.0.0.1')));

  const written = JSON.parse(fs.readFileSync(evidence, 'utf8'));
  assert.equal(written.probe, 'codebuddy-skill-delivery-probe');
  assert.equal(written.assertMeasured.ok, true);
  assert.equal(written.codebuddy.version, '9.9.9');
  assert.deepEqual(written.notEvaluated, []);
  for (const id of ['M1', 'M2', 'M3', 'M4', 'M5', 'M6']) {
    assert.equal(written.arms[id].state, 'passed');
    assert.ok(written.arms[id].evidence && Object.keys(written.arms[id].evidence).length > 0, `${id} must carry raw evidence`);
  }
  // The M1 control is a READING, not a claim: the fake (like the real CLI) accepts a manifest
  // whose skills entry names a directory that does not exist.
  assert.equal(written.arms.M1.evidence.directoryExistenceChecked, false);
});

test('healthy run: M3 is judged from the captured Skill tool description, and M4 records per-skill chars', () => {
  const dir = tmp('cbskill-m3-');
  const { bin, env } = fakeCli(dir);
  const result = runProbe(['--json', '--codebuddy', bin], { env });
  assert.equal(result.status, 0, result.stderr.slice(0, 600));
  const report = parseJson(result, 'm3');
  assert.ok(report.arms.M3.evidence.pluginEntries.length === 12, `expected 12 plugin entries, got ${report.arms.M3.evidence.pluginEntries.length}`);
  assert.ok(report.arms.M3.evidence.builtinEntries.includes('loop'), 'built-in skills are recorded separately, never counted as delivered');
  const perSkill = report.arms.M4.evidence.perSkill;
  assert.equal(perSkill.length, 12);
  assert.ok(perSkill.every((s) => typeof s.listedChars === 'number' && s.delivered === true));
  assert.ok(report.arms.M4.evidence.truncatedCount >= 1, 'the real descriptions exceed the 200-char list cap, so truncation must be recorded');
});

// ── one arm red at a time ────────────────────────────────────────────────────────────────────

test('a Skill description with no <available_skills> block fails M3 (and does not exit 0 under --assert-measured)', () => {
  const dir = tmp('cbskill-noblock-');
  const { bin, env } = fakeCli(dir, 'no-skills-block');
  const result = runProbe(['--json', '--assert-measured', '--codebuddy', bin], { env });
  const report = parseJson(result, 'no-skills-block');
  assert.equal(report.arms.M3.state, 'failed', report.arms.M3.detail);
  assert.notEqual(result.status, 0);
});

test('a silently collapsed same-name conflict fails M5', () => {
  const dir = tmp('cbskill-collapse-');
  const { bin, env } = fakeCli(dir, 'collapse');
  const result = runProbe(['--json', '--codebuddy', bin], { env });
  const report = parseJson(result, 'collapse');
  assert.equal(report.arms.M5.state, 'failed', report.arms.M5.detail);
  assert.ok(report.arms.M5.evidence.collapsed.length > 0);
});

test('an install tree missing a SKILL.md fails M2 with the missing names named', () => {
  const dir = tmp('cbskill-drop-');
  const { bin, env } = fakeCli(dir, 'drop-skill');
  const result = runProbe(['--json', '--codebuddy', bin], { env });
  const report = parseJson(result, 'drop-skill');
  assert.equal(report.arms.M2.state, 'failed', report.arms.M2.detail);
  assert.equal(report.arms.M2.evidence.missing.length, 1);
});

test('a rejected manifest fails M1', () => {
  const dir = tmp('cbskill-reject-');
  const { bin, env } = fakeCli(dir, 'validate-rejects');
  const result = runProbe(['--json', '--codebuddy', bin], { env });
  const report = parseJson(result, 'validate-rejects');
  assert.equal(report.arms.M1.state, 'failed', report.arms.M1.detail);
  assert.equal(report.arms.M1.evidence.healthyValid, false);
});

test('an MCP server that stops reporting ✓ Connected fails M6', () => {
  const dir = tmp('cbskill-noconnect-');
  const { bin, env } = fakeCli(dir, 'no-connect');
  const result = runProbe(['--json', '--codebuddy', bin], { env });
  const report = parseJson(result, 'no-connect');
  assert.equal(report.arms.M6.state, 'failed', report.arms.M6.detail);
});

// ── the two negative runs (DoD) ─────────────────────────────────────────────────────────────

test('negative run: a missing CLI exits 3 with CAUSE=codebuddy-cli-missing', () => {
  const dir = tmp('cbskill-nocli-');
  const result = runProbe(['--json', '--assert-measured', '--codebuddy', path.join(dir, 'absent-codebuddy')]);
  assert.equal(result.status, 3, `expected exit 3, got ${result.status}: ${result.stderr.slice(0, 400)}`);
  const report = parseJson(result, 'no-cli');
  assert.equal(report.verdict, 'not-evaluated');
  assert.equal(report.measured, false);
  assert.ok(report.causes.some((c) => c.cause === 'codebuddy-cli-missing'), JSON.stringify(report.causes));
  assert.match(result.stderr, /CAUSE=codebuddy-cli-missing/);
  assert.equal(report.codebuddy.found, false);
});

test('negative run: --no-model-endpoint exits 3 with CAUSE=model-endpoint-unavailable, M1/M2/M6 still measured', () => {
  const dir = tmp('cbskill-noendpoint-');
  const { bin, env } = fakeCli(dir);
  const result = runProbe(['--json', '--assert-measured', '--no-model-endpoint', '--codebuddy', bin], { env });
  assert.equal(result.status, 3, `expected exit 3, got ${result.status}: ${result.stderr.slice(0, 400)}`);
  const report = parseJson(result, 'no-endpoint');
  assert.equal(report.verdicts.M3, 'not-evaluated');
  assert.equal(report.verdicts.M4, 'not-evaluated');
  assert.equal(report.verdicts.M5, 'not-evaluated');
  assert.equal(report.verdicts.M1, 'passed');
  assert.equal(report.verdicts.M2, 'passed');
  assert.equal(report.verdicts.M6, 'passed');
  assert.ok(report.causes.some((c) => c.cause === 'model-endpoint-unavailable'));
  assert.match(result.stderr, /CAUSE=model-endpoint-unavailable/);
  assert.ok(report.notEvaluatedReasons.length >= 3);
});

// ── parser unit tests ───────────────────────────────────────────────────────────────────────

const lib = await import(LIB_TS);

test('parseSkillList: unqualified vs qualified names, groups, and the … truncation marker', () => {
  const single = lib.parseSkillList(
    'preamble\n<available_skills>\nskills under folder: (built-in)\n- loop: repeat\nskills from plugin: local-abc / quay\n- execute: a short description\n- drivers: ' + 'x'.repeat(199) + '…\n</available_skills>\nepilogue',
  );
  assert.equal(single.blockPresent, true);
  assert.deepEqual(single.names, ['loop', 'execute', 'drivers']);
  assert.deepEqual(single.skillNames, ['drivers', 'execute', 'loop']);
  assert.equal(single.groups.length, 2);
  assert.equal(single.groups[1].kind, 'plugin');
  assert.equal(single.groups[1].marketplace, 'local-abc');
  assert.equal(single.entries[1].truncated, false);
  assert.equal(single.entries[2].truncated, true);
  assert.equal(single.entries[2].descriptionChars, 200);
  assert.deepEqual(single.conflicts, []);

  const dual = lib.parseSkillList(
    '<available_skills>\nskills from plugin: mkt-a / quay\n- quay:execute: alpha\nskills from plugin: mkt-b / quay\n- quay:execute: beta\n</available_skills>',
  );
  assert.deepEqual(dual.skillNames, ['execute']);
  assert.equal(dual.conflicts.length, 1);
  assert.deepEqual(dual.conflicts[0].listed, ['quay:execute', 'quay:execute']);
  assert.equal(dual.conflicts[0].marketplaces.length, 2);
  assert.equal(dual.entries[0].pluginName, 'quay');
  assert.equal(dual.entries[0].skillName, 'execute');
});

test('parseSkillList: a missing block is its own reading, never an empty pass', () => {
  const reading = lib.parseSkillList('no block here');
  assert.equal(reading.blockPresent, false);
  assert.equal(reading.entries.length, 0);
  assert.ok((reading.reason ?? '').length > 0);
});

test('readPortableSkills: a missing declaration is not-evaluated with a reason, not an empty set', () => {
  const dir = tmp('cbskill-hostsmissing-');
  const reading = lib.readPortableSkills(path.join(dir, 'hosts.json'));
  assert.equal(reading.state, 'not-evaluated');
  assert.equal(reading.present, false);
  assert.ok((reading.reason ?? '').includes('absent'));

  const emptyPath = path.join(dir, 'empty.json');
  fs.writeFileSync(emptyPath, JSON.stringify({ portableSkills: [] }) + '\n');
  const empty = lib.readPortableSkills(emptyPath);
  assert.equal(empty.state, 'not-evaluated');
  assert.ok((empty.reason ?? '').length > 0);

  const real = lib.readPortableSkills(path.join(repoRoot, 'plugin', 'hosts.json'));
  assert.equal(real.state, 'read');
  assert.equal(real.skills.length, 12);
  assert.ok(real.skills.some((s) => s.name === 'execute'));
  assert.ok(real.skills.some((s) => s.name === 'drivers'));
});

test('parseManifestValidation: reads valid/type from the CLI JSON, and null when nothing parsable was printed', () => {
  const ok = lib.parseManifestValidation('Validating plugin manifest: /x\n\n✔ Validation passed\n{"path":"/x","valid":true,"type":"plugin"}\n');
  assert.equal(ok.valid, true);
  assert.equal(ok.type, 'plugin');
  assert.equal(ok.manifestPath, '/x');
  const none = lib.parseManifestValidation('garbage');
  assert.equal(none.valid, null);
});

test('fingerprintTree/diffTrees: a changed file is detected (the zero-side-effect instrument can go red)', () => {
  const dir = tmp('cbskill-tree-');
  fs.mkdirSync(path.join(dir, 'a'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'a', 'f.txt'), 'one\n');
  const before = lib.fingerprintTree(dir);
  fs.writeFileSync(path.join(dir, 'a', 'f.txt'), 'two!\n');
  const after = lib.fingerprintTree(dir);
  const diffs = lib.diffTrees(before, after);
  assert.ok(diffs.some((d) => d.includes('sha256')), diffs.join('; '));
  assert.ok(diffs.some((d) => d.includes('size')));
});
