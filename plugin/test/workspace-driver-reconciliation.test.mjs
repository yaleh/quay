// @test-group engine
// workspace-driver-reconciliation.test.mjs — focused tests for the READ-ONLY workspace driver
// deployment/activity reconciliation CLI (tasks/gap-workspace-driver-deployment-reconciliation).
//
// Run: node --test plugin/test/workspace-driver-reconciliation.test.mjs
//
// What each test pins (see the task's ## AC):
//   AC1  loaded-version PROVENANCE (direct /proc/<pid>/cmdline vs the anchor readback fallback) and
//        per-kind enabled/active/alive + effective routine schedule/owner, all through the existing
//        readers (no re-derived runtime state).
//   AC2  two-layer `not-due` vs `never-trigger` stay distinct; a later FAILED attempt does not replace
//        the most recent SUCCESSFUL round's timestamp/status/carrier path.
//   AC3  every distinct report state (no anchor / unreadable / malformed anchor / driver not enabled /
//        routine not installed / not effective / failed run / missing carrier / unreadable carrier /
//        not evaluated) — and no absent/unreadable input coerced to success or inactive.
//   AC4  nested discovery + selection, byte-identical repeated JSON output, --help documents the surface.
//   AC5  read-only negative control: injected process-control/write actions FAIL the run, and the
//        workspace bytes are identical before/after both CLI invocations.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  buildWorkspaceReport,
  discoverWorkspaceRoots,
  workspaceLayout,
} from '../scripts/workspace-driver-reconciliation.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const pluginRoot = path.join(repoRoot, 'plugin');
const SCRIPT_REL = path.join('plugin', 'scripts', 'workspace-driver-reconciliation.ts');

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────
function mkTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function yamlRoutines(routines) {
  if (routines.length === 0) return '  routines: []\n';
  const lines = ['  routines:'];
  for (const r of routines) {
    lines.push(`    - name: ${r.name}`);
    lines.push(`      trigger: "${r.trigger}"`);
    if (r.probe) lines.push(`      probe: ${r.probe}`);
    if (r.dispatch) lines.push(`      dispatch: "${r.dispatch}"`);
  }
  return lines.join('\n') + '\n';
}

/** A valid Quay workspace: `.quay/config.yml` with a providers + loop section. */
function makeWorkspace(dir, opts = {}) {
  fs.mkdirSync(path.join(dir, '.quay'), { recursive: true });
  const routines = yamlRoutines(opts.routines ?? []);
  writeFile(
    path.join(dir, '.quay', 'config.yml'),
    'providers:\n  native:\n    enabled: true\nloop:\n  board: native\n  gates: [acceptance]\n' + routines,
  );
  if (opts.desiredKinds) {
    writeFile(
      path.join(dir, '.quay', 'anchor-desired.json'),
      JSON.stringify({ kinds: opts.desiredKinds, opts: {}, updatedBy: 'test', updatedAt: '2026-01-01T00:00:00.000Z' }) + '\n',
    );
  }
  return dir;
}

function writeCarrier(ws, name, records) {
  writeFile(path.join(ws, '.quay', name), records.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

function writeAnchor(ws, { pid, kinds = [], bundleKernel = null, startedAt = '2026-12-09T00:00:00.000Z' }) {
  writeFile(path.join(ws, '.quay', 'anchor.pid'), `${pid}\n`);
  const bundle = {
    state: 'fresh',
    kernel: bundleKernel,
    builtAt: null,
    sourceDir: null,
    sourceMtime: null,
    kinds: [],
    rebuild: null,
    at: null,
  };
  writeFile(path.join(ws, '.quay', 'anchor.json'), JSON.stringify({ pid, startedAt, kinds, host: 'anchor', bundle }) + '\n');
}

/** A kernel script path shaped like the ones pickKernelScript() recognises (`/driver-anchor.ts`),
 *  whose plugin root carries a VERSION file — so the loader can derive a loaded version from it. */
function makeKernelScript(tmpDir, version = '9.9.9') {
  const kernelRoot = path.join(tmpDir, 'kernel');
  writeFile(path.join(kernelRoot, 'plugin', 'VERSION'), `${version}\n`);
  const script = path.join(kernelRoot, 'plugin', 'scripts', 'driver-anchor.ts');
  writeFile(script, '// fake kernel script for the provenance fixture\n');
  return script;
}

/** Spawn a live child whose /proc/<pid>/cmdline carries `args` (or none). The reconciliation reads it
 *  as the anchor host process. */
function spawnHost(extraArgs = []) {
  return spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);', ...extraArgs], { stdio: 'ignore' });
}

function waitForPid(child) {
  if (child.pid) return Promise.resolve(child.pid);
  return new Promise((resolve, reject) => {
    child.once('spawn', () => resolve(child.pid));
    child.once('error', reject);
  });
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once('exit', () => resolve());
    try { child.kill('SIGKILL'); } catch { resolve(); }
  });
}

function runCli(args, extraEnv = {}) {
  return spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', SCRIPT_REL, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
}

function findDriver(report, kind) {
  const d = report.drivers.find((x) => x.kind === kind);
  assert.ok(d, `driver ${kind} is reported`);
  return d;
}

// ── AC1 ──────────────────────────────────────────────────────────────────────────────────────────
test('AC1 — loaded-version provenance (proc-cmdline vs anchor-state) + per-kind enabled/active/alive + routine schedule/owner', async () => {
  const tmp = mkTmp('wdr-ac1-');
  let child = null;
  try {
    const kernelScript = makeKernelScript(tmp);
    const wsCmdline = makeWorkspace(path.join(tmp, 'ws-cmdline'), {
      desiredKinds: ['promotion', 'quality'],
      routines: [{ name: 'arch', trigger: 'interval:1440m', probe: 'architecture-analysis' }],
    });
    child = spawnHost([kernelScript]);
    const pid = await waitForPid(child);
    writeAnchor(wsCmdline, { pid, kinds: ['promotion'] });

    const report = buildWorkspaceReport(wsCmdline, { pluginRoot });

    // (a) provenance: the direct /proc/<pid>/cmdline reading wins.
    assert.equal(report.anchor.state, 'alive');
    assert.equal(report.anchor.pid, pid);
    assert.equal(report.loadedVersion.loadedKernelSource, 'proc-cmdline', 'loaded kernel read from /proc/<pid>/cmdline');
    assert.equal(report.loadedVersion.loadedKernel, kernelScript);

    // (b) per-kind enabled / active / alive — three DIFFERENT axes from three different carriers.
    const promotion = findDriver(report, 'promotion');
    assert.equal(promotion.enabled, 'enabled'); // declared in .quay/anchor-desired.json
    assert.equal(promotion.active, 'active'); // reported in .quay/anchor.json kinds
    assert.equal(promotion.alive.state, 'alive'); // anchor hosts it and the pid is alive
    assert.equal(promotion.alive.host, 'anchor');

    const quality = findDriver(report, 'quality');
    assert.equal(quality.enabled, 'enabled');
    assert.equal(quality.active, 'inactive', 'declared but not reported by the anchor readback');
    assert.equal(quality.alive.state, 'not-hosted');

    const goal = findDriver(report, 'goal');
    assert.equal(goal.enabled, 'not-enabled', 'absent from the desired set is an explicit not-enabled, not not-evaluated');
    assert.equal(goal.active, 'inactive');
    assert.equal(goal.alive.state, 'not-hosted');

    // (c) effective routine schedule / owner, assembled through the existing readers.
    const arch = report.routines.entries.find((r) => r.name === 'arch');
    assert.ok(arch);
    assert.equal(arch.declarationSource, 'loop.routines');
    assert.equal(arch.owner, 'quality-gate-driver');
    assert.equal(arch.effective, 'effective');
    assert.equal(arch.intervalMinutes, 1440);
    assert.equal(arch.installed, 'installed');

    // (d) FALLBACK provenance: a live host whose cmdline carries no kernel script, but whose anchor
    //     readback names one ⇒ the second source, named as such.
    const wsFallback = makeWorkspace(path.join(tmp, 'ws-fallback'), { desiredKinds: ['promotion'] });
    const fbChild = spawnHost([]);
    const fbPid = await waitForPid(fbChild);
    try {
      writeAnchor(wsFallback, { pid: fbPid, kinds: ['promotion'], bundleKernel: kernelScript });
      const fbReport = buildWorkspaceReport(wsFallback, { pluginRoot });
      assert.equal(fbReport.anchor.state, 'alive');
      assert.equal(fbReport.loadedVersion.loadedKernelSource, 'anchor-state', 'cmdline had no kernel ⇒ the readback is the provenance');
      assert.equal(fbReport.loadedVersion.loadedKernel, kernelScript);
    } finally {
      await stopChild(fbChild);
    }
  } finally {
    await stopChild(child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC2 ──────────────────────────────────────────────────────────────────────────────────────────
test('AC2 — trigger not-due vs never-trigger distinct; a later failed attempt does not replace the last successful round', () => {
  const tmp = mkTmp('wdr-ac2-');
  try {
    const ws = makeWorkspace(path.join(tmp, 'ws'), {
      routines: [
        { name: 'recent', trigger: 'interval:1440m', probe: 'architecture-analysis' },
        { name: 'legacy', trigger: 'every(10)', probe: 'architecture-analysis' },
      ],
    });
    // A durable last-run inside the 1440m window ⇒ not-due. The legacy every(N) trigger is NOT a
    // two-layer quantity at all ⇒ never-trigger. The two must not collapse into one value.
    writeFile(path.join(ws, '.quay', 'routine-last-run.json'), JSON.stringify({ recent: Date.now() }) + '\n');

    const carrier = path.join(ws, '.quay', 'quality-round.jsonl');
    writeCarrier(ws, 'quality-round.jsonl', [
      { round: 1, run_id: 'qg-test', ts: '2026-12-09T10:00:00.000Z', halted: false, facts: [], stopped_mid_round: false },
      { round: 2, run_id: 'qg-test', ts: '2026-12-09T11:00:00.000Z', halted: false, facts: [], error: 'boom' },
    ]);

    const report = buildWorkspaceReport(ws, { pluginRoot });
    const recent = report.routines.entries.find((r) => r.name === 'recent');
    const legacy = report.routines.entries.find((r) => r.name === 'legacy');
    assert.equal(recent.triggerState, 'not-due', 'inside the durable window');
    assert.equal(recent.effective, 'effective');
    assert.equal(legacy.triggerState, 'never-trigger', 'every(N) cannot fire in two-layer mode');
    assert.equal(legacy.effective, 'never-trigger');
    assert.notEqual(recent.triggerState, legacy.triggerState);

    // The LAST attempt failed; the last SUCCESSFUL round is the earlier one and keeps its own
    // timestamp/status AND the exact carrier it came from.
    const quality = findDriver(report, 'quality');
    assert.equal(quality.activity.state, 'observed');
    assert.equal(quality.activity.lastOutcome, 'failed');
    assert.equal(quality.activity.latestAttempt.ts, '2026-12-09T11:00:00.000Z');
    assert.equal(quality.activity.latestAttempt.outcome, 'failed');
    assert.equal(quality.activity.latestAttempt.status, 'error');
    assert.equal(quality.activity.latestSuccess.ts, '2026-12-09T10:00:00.000Z');
    assert.equal(quality.activity.latestSuccess.outcome, 'success');
    assert.equal(quality.activity.latestSuccess.carrier, 'quality-round.jsonl');
    assert.equal(quality.activity.latestSuccess.path, carrier);
    assert.equal(quality.activity.latestSuccessScan, 'found');
    assert.notEqual(quality.activity.latestAttempt.ts, quality.activity.latestSuccess.ts);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC3 ──────────────────────────────────────────────────────────────────────────────────────────
test('AC3 — every absent/unreadable input keeps a distinct state; nothing is coerced to success or inactive', (t) => {
  const tmp = mkTmp('wdr-ac3-');
  // Mode bits only DENY read to a process without CAP_DAC_OVERRIDE. The CI runner executes as uid 0,
  // so `chmod 0o000` stays readable and the 'unreadable' states are not constructible there — the
  // assertions went red for a host reason. Probe the precondition (kernel, not getuid()) and give the
  // absent-precondition arm a NAMED not-evaluated value (硬规则 3b) instead of the passing shape.
  const canDenyRead = (p) => {
    try {
      fs.accessSync(p, fs.constants.R_OK);
      return false;
    } catch {
      return true;
    }
  };
  try {
    // (a) a fresh workspace: no anchor, no desired set, no carriers.
    const fresh = makeWorkspace(path.join(tmp, 'fresh'));
    const rFresh = buildWorkspaceReport(fresh, { pluginRoot });
    assert.equal(rFresh.anchor.state, 'no-anchor');
    assert.equal(rFresh.anchor.reportedKinds, null, 'no readback ⇒ null, NOT the empty active set');
    const freshGoal = findDriver(rFresh, 'goal');
    assert.equal(freshGoal.enabled, 'not-evaluated', 'no desired file ⇒ not-evaluated, NOT not-enabled');
    assert.equal(freshGoal.active, 'not-evaluated', 'no anchor readback ⇒ not-evaluated, NOT inactive');
    assert.equal(freshGoal.activity.state, 'no-carrier');
    assert.equal(freshGoal.activity.lastOutcome, 'none');
    assert.equal(freshGoal.activity.latestAttempt, null);
    assert.equal(rFresh.loadedVersion.state, 'not-evaluated');
    assert.ok(rFresh.loadedVersion.reason && rFresh.loadedVersion.reason.length > 0, 'a not-evaluated reading names why');

    // (b) malformed anchor readback while the pid is alive.
    const malformed = makeWorkspace(path.join(tmp, 'malformed'), { desiredKinds: ['promotion'] });
    writeFile(path.join(malformed, '.quay', 'anchor.pid'), `${process.pid}\n`);
    writeFile(path.join(malformed, '.quay', 'anchor.json'), '{not json');
    const rMalformed = buildWorkspaceReport(malformed, { pluginRoot });
    assert.equal(rMalformed.anchor.state, 'malformed');
    assert.equal(rMalformed.anchor.reportedKinds, null);
    assert.equal(findDriver(rMalformed, 'goal').enabled, 'not-enabled');

    // (c) unreadable anchor pid file (its own state, not "no anchor").
    const unreadableAnchor = makeWorkspace(path.join(tmp, 'unreadable-anchor'));
    const unreadablePid = path.join(unreadableAnchor, '.quay', 'anchor.pid');
    writeFile(unreadablePid, `${process.pid}\n`);
    fs.chmodSync(unreadablePid, 0o000);
    if (!canDenyRead(unreadablePid)) {
      fs.chmodSync(unreadablePid, 0o644);
      t.diagnostic(
        `NOT-EVALUATED (c): this host cannot deny itself read of a 0o000 file ` +
          `(uid ${typeof process.getuid === 'function' ? process.getuid() : '?'} ⇒ CAP_DAC_OVERRIDE); ` +
          `the unreadable-anchor arm did not run`,
      );
    } else {
      try {
        assert.equal(buildWorkspaceReport(unreadableAnchor, { pluginRoot }).anchor.state, 'unreadable');
      } finally {
        fs.chmodSync(unreadablePid, 0o644);
      }
    }

    // (d) routine declared but its probe spec is missing ⇒ not-installed (a distinct value).
    const missingSpec = makeWorkspace(path.join(tmp, 'missing-spec'), {
      routines: [{ name: 'ghost', trigger: 'interval:60m', probe: 'no-such-probe-spec-xyz' }],
    });
    const ghost = buildWorkspaceReport(missingSpec, { pluginRoot }).routines.entries.find((r) => r.name === 'ghost');
    assert.equal(ghost.installed, 'not-installed');
    assert.ok(ghost.installedReason.includes('not found'));

    // (e) a legacy dispatch-only routine is NOT effective here (not silently dropped).
    const dispatchOnly = makeWorkspace(path.join(tmp, 'dispatch-only'), {
      routines: [{ name: 'legacy-dispatch', trigger: 'interval:60m', dispatch: 'some-action' }],
    });
    const legacy = buildWorkspaceReport(dispatchOnly, { pluginRoot }).routines.entries.find((r) => r.name === 'legacy-dispatch');
    assert.equal(legacy.effective, 'not-effective');
    assert.ok(legacy.reason && legacy.reason.length > 0);

    // (f) a readable carrier whose tail has no round record ⇒ not-evaluated (NOT "no rounds have ever
    //     run" and NOT a success).
    const tsLess = makeWorkspace(path.join(tmp, 'tsless'));
    writeCarrier(tsLess, 'quality-round.jsonl', [{ judgedAt: '2026-12-09T00:00:00.000Z', poolSize: 3 }]);
    const tsLessActivity = findDriver(buildWorkspaceReport(tsLess, { pluginRoot }), 'quality').activity;
    assert.equal(tsLessActivity.state, 'not-evaluated');
    assert.equal(tsLessActivity.lastOutcome, 'not-evaluated');
    assert.equal(tsLessActivity.latestAttempt, null);

    // (g) unreadable carrier ⇒ its own state, never "missing" and never "no rounds".
    const unreadableCarrier = makeWorkspace(path.join(tmp, 'unreadable-carrier'));
    const carrierPath = path.join(unreadableCarrier, '.quay', 'quality-round.jsonl');
    writeCarrier(unreadableCarrier, 'quality-round.jsonl', [{ ts: '2026-12-09T10:00:00.000Z', round: 1 }]);
    fs.chmodSync(carrierPath, 0o000);
    if (!canDenyRead(carrierPath)) {
      fs.chmodSync(carrierPath, 0o644);
      t.diagnostic(
        `NOT-EVALUATED (g): this host cannot deny itself read of a 0o000 carrier ` +
          `(uid ${typeof process.getuid === 'function' ? process.getuid() : '?'} ⇒ CAP_DAC_OVERRIDE); ` +
          `the unreadable-carrier arm did not run`,
      );
    } else {
      try {
        const act = findDriver(buildWorkspaceReport(unreadableCarrier, { pluginRoot }), 'quality').activity;
        assert.equal(act.state, 'unreadable-carrier');
        assert.deepEqual(act.carriers.unreadable, ['quality-round.jsonl']);
        assert.equal(act.lastOutcome, 'not-evaluated');
      } finally {
        fs.chmodSync(carrierPath, 0o644);
      }
    }

    // (h) an unreadable durable last-run table ⇒ the trigger window is not-evaluated, NOT "due".
    const badLastRun = makeWorkspace(path.join(tmp, 'bad-lastrun'), {
      routines: [{ name: 'windowed', trigger: 'interval:60m', probe: 'architecture-analysis' }],
    });
    writeFile(path.join(badLastRun, '.quay', 'routine-last-run.json'), '{not json');
    const windowed = buildWorkspaceReport(badLastRun, { pluginRoot }).routines.entries.find((r) => r.name === 'windowed');
    assert.equal(windowed.triggerState, 'not-evaluated');
    assert.equal(windowed.lastRun.state, 'malformed');

    // (i) a failed run is its own outcome (the AC3 "failed run" state).
    const failedRun = makeWorkspace(path.join(tmp, 'failed-run'));
    writeCarrier(failedRun, 'quality-round.jsonl', [{ ts: '2026-12-09T12:00:00.000Z', round: 1, stopped_mid_round: true }]);
    const failedAct = findDriver(buildWorkspaceReport(failedRun, { pluginRoot }), 'quality').activity;
    assert.equal(failedAct.state, 'observed');
    assert.equal(failedAct.lastOutcome, 'failed');
    assert.equal(failedAct.latestAttempt.status, 'stopped_mid_round');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC4 ──────────────────────────────────────────────────────────────────────────────────────────
test('AC4 — discovery + selection report exactly the valid workspaces, repeated JSON is byte-identical, --help documents the surface', () => {
  const tmp = mkTmp('wdr-ac4-');
  try {
    const parent = path.join(tmp, 'parent');
    const a = makeWorkspace(path.join(parent, 'ws-a'));
    const b = makeWorkspace(path.join(parent, 'nested', 'ws-b'));
    const notWs = path.join(parent, 'plain-dir');
    writeFile(path.join(notWs, 'README.md'), 'not a workspace\n');

    assert.deepEqual(discoverWorkspaceRoots(parent).map((p) => path.resolve(p)), [path.resolve(a), path.resolve(b)].sort());
    assert.equal(workspaceLayout(notWs), null);

    const discoverOnce = runCli(['--root', parent, '--discover', '--json']);
    const discoverTwice = runCli(['--root', parent, '--discover', '--json']);
    assert.equal(discoverOnce.status, 0, discoverOnce.stderr);
    assert.equal(discoverTwice.status, 0, discoverTwice.stderr);
    assert.equal(discoverOnce.stdout, discoverTwice.stdout, 'UNCHANGED fixtures ⇒ byte-identical JSON');

    const discovered = JSON.parse(discoverOnce.stdout);
    assert.equal(discovered.mode, 'discover');
    assert.deepEqual(discovered.workspaces.map((w) => w.root), [path.resolve(a), path.resolve(b)].sort());
    assert.ok(discovered.workspaces.every((w) => w.layout.configPath.endsWith(path.join('.quay', 'config.yml'))));

    const selectedOnce = runCli(['--root', a, '--json']);
    const selectedTwice = runCli(['--root', a, '--json']);
    assert.equal(selectedOnce.status, 0, selectedOnce.stderr);
    assert.equal(selectedOnce.stdout, selectedTwice.stdout, 'UNCHANGED fixtures ⇒ byte-identical JSON');
    const selected = JSON.parse(selectedOnce.stdout);
    assert.equal(selected.mode, 'selected');
    assert.deepEqual(selected.workspaces.map((w) => w.root), [path.resolve(a)]);

    const help = runCli(['--help']);
    assert.equal(help.status, 0, help.stderr);
    for (const token of ['--root', '--discover', '--json', 'READ-ONLY']) {
      assert.ok(help.stdout.includes(token), `--help documents ${token}`);
    }

    // A selected root that is not a workspace is a usage/selection error, not an empty report.
    const selectedBad = runCli(['--root', notWs, '--json']);
    assert.equal(selectedBad.status, 2);
    assert.equal(selectedBad.stdout, '');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC5 ──────────────────────────────────────────────────────────────────────────────────────────
function snapshotTree(root) {
  const out = {};
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const p = path.join(dir, name);
      const st = fs.lstatSync(p);
      if (st.isDirectory()) { walk(p); continue; }
      if (!st.isFile()) { out[path.relative(root, p)] = `nonfile:${st.mode}`; continue; }
      out[path.relative(root, p)] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    }
  };
  walk(root);
  return out;
}

/** A preload that makes every process-control and every filesystem-write call FAIL LOUDLY. The CLI is
 *  run with it via NODE_OPTIONS=--require: if the reconciliation path ever tries to start/stop a
 *  driver, signal a process, or write to a workspace, the run exits non-zero with a FORBIDDEN line. */
const PRELOAD = `
const cp = require('node:child_process');
for (const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']) {
  if (typeof cp[name] === 'function') cp[name] = () => { process.stderr.write('FORBIDDEN process-control: child_process.' + name + '\\n'); process.exit(97); };
}
process.kill = () => { process.stderr.write('FORBIDDEN process-control: process.kill\\n'); process.exit(97); };
const fsp = require('node:fs');
for (const name of ['writeFileSync','appendFileSync','mkdirSync','renameSync','rmSync','unlinkSync','copyFileSync','createWriteStream','writeFile','appendFile','mkdir','rename','rm','unlink']) {
  if (typeof fsp[name] === 'function') fsp[name] = () => { process.stderr.write('FORBIDDEN write: fs.' + name + '\\n'); process.exit(98); };
}
try { require('node:module').syncBuiltinESMExports(); } catch {}
`;

test('AC5 — read-only negative control: injected process-control/write actions fail, and workspace bytes do not change', () => {
  const tmp = mkTmp('wdr-ac5-');
  try {
    const parent = path.join(tmp, 'parent');
    const ws = makeWorkspace(path.join(parent, 'ws'), {
      desiredKinds: ['promotion'],
      routines: [{ name: 'arch', trigger: 'interval:1440m', probe: 'architecture-analysis' }],
    });
    writeCarrier(ws, 'quality-round.jsonl', [{ ts: '2026-12-09T10:00:00.000Z', round: 1, facts: [] }]);
    writeCarrier(ws, 'promotion-round.jsonl', [{ ts: '2026-12-09T10:00:00.000Z', round: 1, error: null }]);
    writeFile(path.join(ws, '.quay', 'routine-last-run.json'), JSON.stringify({ arch: Date.now() }) + '\n');

    // The preload lives OUTSIDE the snapshotted tree so it cannot pollute the before/after bytes.
    const preload = path.join(tmp, 'forbid.cjs');
    writeFile(preload, PRELOAD);
    const env = { NODE_OPTIONS: `--require ${preload}` };

    const before = snapshotTree(parent);

    // POSITIVE CONTROL (hard rule 4): prove the injection is live instead of trusting a preload that
    // might be a no-op. A probe that DOES attempt process control must fail under the same env.
    const controlProc = spawnSync(process.execPath, ['-e', "require('node:child_process').spawnSync('true');"], { encoding: 'utf8', env });
    assert.equal(controlProc.status, 97, `the injection must catch a process-control attempt:\n${controlProc.stderr}`);
    assert.ok(controlProc.stderr.includes('FORBIDDEN process-control'));
    const controlWrite = spawnSync(process.execPath, ['-e', "require('node:fs').writeFileSync('/tmp/wdr-should-not-exist', 'x');"], { encoding: 'utf8', env });
    assert.equal(controlWrite.status, 98, `the injection must catch a write attempt:\n${controlWrite.stderr}`);
    assert.ok(controlWrite.stderr.includes('FORBIDDEN write'));
    assert.equal(fs.existsSync('/tmp/wdr-should-not-exist'), false, 'the positive-control write never landed');

    const selected = runCli(['--root', ws, '--json'], env);
    const discovered = runCli(['--root', parent, '--discover', '--json'], env);
    assert.equal(selected.status, 0, `selected run must succeed under the injection:\n${selected.stderr}`);
    assert.equal(discovered.status, 0, `discover run must succeed under the injection:\n${discovered.stderr}`);
    assert.ok(!selected.stderr.includes('FORBIDDEN'), `selected run attempted a process-control/write action:\n${selected.stderr}`);
    assert.ok(!discovered.stderr.includes('FORBIDDEN'), `discover run attempted a process-control/write action:\n${discovered.stderr}`);

    const after = snapshotTree(parent);
    assert.deepEqual(after, before, 'READ-ONLY: every workspace/carrier byte (and the file set) is unchanged');

    // Positional source check (hard rule 2): the module carries no process-control or write API at
    // all — the preload above would only FAIL if such a call were added later.
    const source = fs.readFileSync(path.join(repoRoot, SCRIPT_REL), 'utf8');
    assert.ok(!/from\s+["']node:child_process["']/.test(source), 'no static child_process import');
    assert.ok(!/\bprocess\.kill\s*\(/.test(source), 'no process.kill call');
    assert.ok(!/\bchild_process\./.test(source), 'no child_process usage');
    for (const api of ['writeFileSync', 'appendFileSync', 'mkdirSync', 'renameSync', 'rmSync', 'unlinkSync', 'copyFileSync', 'createWriteStream']) {
      assert.ok(!new RegExp(`\\bfs\\.${api}\\s*\\(`).test(source), `no fs.${api} call`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
