// @test-group engine
// routine-driver-consistency.test.mjs — focused tests for the READ-ONLY cross-workspace
// routine↔driver consistency checker (tasks/gap-routine-driver-consistency).
//
// Run: node --test plugin/test/routine-driver-consistency.test.mjs
//
// What each test pins (see the task's ## AC):
//   AC1  fixture negative control — a configured routine whose owner driver kind is NOT enabled is
//        reported as a disabled/absent EXECUTION SURFACE and flagged (never "available"), with an
//        owner that names no registered kind reported as `absent` (a different value).
//   AC2  an accepted interval trigger is supported-and-due when due and supported-but-not-due when
//        not due — on a workspace whose execution surface is DISABLED, proving the trigger axis is
//        never folded into the surface axis.
//   AC3  `every(N)` is unsupported/never-triggerable in two-layer mode, while the SAME routine's
//        execution surface (available here) is evaluated independently; in loop-driver mode the
//        same trigger is supported (due not-evaluable) — the classification really depends on mode.
//   AC4  malformed/missing reconciliation/state inputs are classified not-evaluated and never pass
//        (exit 3; no value is coerced to supported/due/available).
//   AC5  multi-workspace discovery FROM phase-1 records, and repeated runs produce byte-identical
//        JSON.
//   AC6  no carrier writes / no process control (injected forbidden-action preload + before/after
//        byte snapshot), the CLI exits 0 with deterministic JSON on a healthy fixture, --help
//        documents the surface, and the source carries no write/process-control API at all.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  buildConsistencyReport,
  buildConsistencyReportFromFile,
  exitCodeFor,
  isWithin,
  resolveOwnerKind,
} from '../scripts/routine-driver-consistency.ts';
import { buildReconciliationReport } from '../scripts/workspace-driver-reconciliation.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const pluginRoot = path.join(repoRoot, 'plugin');
const SCRIPT_REL = path.join('plugin', 'scripts', 'routine-driver-consistency.ts');
const RECONCILIATION_SCRIPT_REL = path.join('plugin', 'scripts', 'workspace-driver-reconciliation.ts');
const RECONCILIATION_SCHEMA = 'quay-workspace-driver-reconciliation/v1';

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
  writeFile(
    path.join(dir, '.quay', 'config.yml'),
    'providers:\n  native:\n    enabled: true\nloop:\n  board: native\n  gates: [acceptance]\n' + yamlRoutines(opts.routines ?? []),
  );
  if (opts.desiredKinds) {
    writeFile(
      path.join(dir, '.quay', 'anchor-desired.json'),
      JSON.stringify({ kinds: opts.desiredKinds, opts: {}, updatedBy: 'test', updatedAt: '2026-01-01T00:00:00.000Z' }) + '\n',
    );
  }
  return dir;
}

/** The anchor's structured readback (`.quay/anchor.json`) + its pid file. The pid defaults to THIS
 *  test process so `pidAlive` sees a live host without spawning anything. */
function writeAnchor(ws, { pid = process.pid, kinds = [] } = {}) {
  writeFile(path.join(ws, '.quay', 'anchor.pid'), `${pid}\n`);
  writeFile(
    path.join(ws, '.quay', 'anchor.json'),
    JSON.stringify({ pid, startedAt: '2026-12-10T00:00:00.000Z', kinds, host: 'anchor', bundle: { state: 'fresh', kernel: null, builtAt: null, sourceDir: null, sourceMtime: null, kinds: [], rebuild: null, at: null } }) + '\n',
  );
}

function writeLastRun(ws, map) {
  writeFile(path.join(ws, '.quay', 'routine-last-run.json'), JSON.stringify(map) + '\n');
}

/** A phase-1 RECONCILIATION document for ONE workspace, produced by the phase-1 API (never
 *  hand-rolled) — the exact shape `--reconciliation-report` consumes. */
function phase1Record(ws) {
  return buildReconciliationReport([ws], { pluginRoot, mode: 'selected', rootArg: ws });
}

function runCli(args, extraEnv = {}) {
  return spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', SCRIPT_REL, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
}

function runReconciliationCli(args) {
  return spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', RECONCILIATION_SCRIPT_REL, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function writeRecord(file, doc) {
  writeFile(file, `${JSON.stringify(doc, null, 2)}\n`);
  return file;
}

function routineOf(report, name) {
  const found = [];
  for (const ws of report.workspaces) for (const r of ws.routines) if (r.name === name) found.push(r);
  assert.equal(found.length >= 1, true, `routine '${name}' is reported`);
  return found[0];
}

// ── AC1 ──────────────────────────────────────────────────────────────────────────────────────────
test('AC1 — a configured quality routine with no enabled quality driver reports a disabled execution surface and is flagged', () => {
  const tmp = mkTmp('rdc-ac1-');
  try {
    const ws = makeWorkspace(path.join(tmp, 'ws'), {
      // The DESIRED set is readable and deliberately does NOT contain `quality`.
      desiredKinds: ['promotion'],
      routines: [{ name: 'architecture-analysis', trigger: 'interval:1440m', probe: 'architecture-analysis' }],
    });
    const record = phase1Record(ws);
    const wsRecord = record.workspaces[0];
    // Guard the fixture itself: the phase-1 record really says quality is not enabled.
    const quality = wsRecord.drivers.find((d) => d.kind === 'quality');
    assert.equal(quality.enabled, 'not-enabled');

    const report = buildConsistencyReport(record, { workspaceRoot: tmp });
    const r = routineOf(report, 'architecture-analysis');
    assert.equal(r.configured, true);
    assert.equal(r.executionSurface.owner, 'quality-gate-driver');
    assert.equal(r.executionSurface.ownerKind, 'quality');
    assert.equal(r.executionSurface.enabled, 'not-enabled');
    assert.equal(r.executionSurface.state, 'disabled', 'the execution surface is DISABLED (never available/not-evaluated)');
    assert.notEqual(r.executionSurface.state, 'available');
    assert.equal(r.flag, 'owner-driver-disabled');
    assert.ok(/not enabled/.test(r.executionSurface.reason));

    // The flag is an explicit, enumerated list — not a boolean hidden in the counts.
    assert.equal(report.summary.flagged.length, 1);
    assert.equal(report.summary.flagged[0].routine, 'architecture-analysis');
    assert.equal(report.summary.byExecutionSurface.disabled, 1);
    assert.equal(exitCodeFor(report), 1, 'a flagged configured routine is a named finding');

    // `absent` is a DIFFERENT value from `disabled`: it means the OWNER names no registered kind.
    const synthetic = {
      schema: RECONCILIATION_SCHEMA,
      mode: 'selected',
      root: path.join(tmp, 'ws'),
      workspaces: [
        {
          schema: RECONCILIATION_SCHEMA,
          root: path.join(tmp, 'ws'),
          layout: { configPath: path.join(tmp, 'ws', '.quay', 'config.yml'), source: 'unified-config' },
          anchor: { state: 'no-anchor', reason: null, pid: null, pidFile: '', stateFile: '', reportedKinds: null, startedAt: null },
          drivers: wsRecord.drivers,
          routines: {
            state: 'read',
            reason: null,
            configPath: null,
            entries: [
              { name: 'ghost-owner', trigger: 'interval:60m', probe: null, dispatch: 'x', declarationSource: 'loop.routines', owner: 'no-such-driver', installed: 'not-evaluated', installedReason: null, effective: 'not-effective', triggerState: 'not-evaluated', intervalMinutes: 60, lastRun: { ts: null, source: '', state: 'missing' }, reason: null },
            ],
          },
          loadedVersion: wsRecord.loadedVersion,
        },
      ],
    };
    const sReport = buildConsistencyReport(synthetic, { workspaceRoot: tmp });
    const ghost = routineOf(sReport, 'ghost-owner');
    assert.equal(ghost.executionSurface.state, 'absent');
    assert.equal(ghost.flag, 'owner-driver-absent');
    assert.notEqual(ghost.executionSurface.state, 'disabled');
    assert.ok(/no registered driver kind/.test(ghost.executionSurface.reason));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC2 ──────────────────────────────────────────────────────────────────────────────────────────
test('AC2 — interval trigger: supported-and-due vs supported-but-not-due, never conflated with execution-surface status', () => {
  const tmp = mkTmp('rdc-ac2-');
  try {
    const ws = makeWorkspace(path.join(tmp, 'ws'), {
      // Deliberately DISABLED surface for BOTH routines: the trigger axis must still classify.
      desiredKinds: ['promotion'],
      routines: [
        { name: 'due-routine', trigger: 'interval:60m', probe: 'architecture-analysis' },
        { name: 'recent-routine', trigger: 'interval:1440m', probe: 'architecture-analysis' },
      ],
    });
    writeLastRun(ws, { 'recent-routine': Date.now() });

    const report = buildConsistencyReport(phase1Record(ws), { workspaceRoot: tmp });
    const due = routineOf(report, 'due-routine');
    const recent = routineOf(report, 'recent-routine');

    assert.equal(due.triggerKind, 'interval');
    assert.equal(due.triggerSupport, 'supported');
    assert.equal(due.due, 'due');
    assert.equal(due.classification, 'supported-and-due');

    assert.equal(recent.triggerKind, 'interval');
    assert.equal(recent.triggerSupport, 'supported');
    assert.equal(recent.due, 'not-due');
    assert.equal(recent.classification, 'supported-but-not-due');

    // The two axes are separate: both are DISABLED as an execution surface while their trigger
    // classification differs.
    assert.equal(due.executionSurface.state, 'disabled');
    assert.equal(recent.executionSurface.state, 'disabled');
    assert.notEqual(due.classification, recent.classification);

    // A routine whose surface is AVAILABLE can still be not-due — the converse non-conflation.
    const healthy = makeWorkspace(path.join(tmp, 'healthy'), {
      desiredKinds: ['quality'],
      routines: [{ name: 'live-routine', trigger: 'interval:1440m', probe: 'architecture-analysis' }],
    });
    writeAnchor(healthy, { kinds: ['quality'] });
    writeLastRun(healthy, { 'live-routine': Date.now() });
    const hReport = buildConsistencyReport(phase1Record(healthy), { workspaceRoot: tmp });
    const live = routineOf(hReport, 'live-routine');
    assert.equal(live.executionSurface.state, 'available');
    assert.equal(live.classification, 'supported-but-not-due');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC3 ──────────────────────────────────────────────────────────────────────────────────────────
test('AC3 — every(N) is unsupported in two-layer mode while the execution surface is evaluated independently; loop-driver mode supports it', () => {
  const tmp = mkTmp('rdc-ac3-');
  try {
    // TWO-LAYER: desired kinds declare the quality driver and the anchor reports it running.
    const twoLayer = makeWorkspace(path.join(tmp, 'two-layer'), {
      desiredKinds: ['quality'],
      routines: [{ name: 'iter-routine', trigger: 'every(10)', probe: 'architecture-analysis' }],
    });
    writeAnchor(twoLayer, { kinds: ['quality'] });

    const tlRecord = phase1Record(twoLayer);
    // The phase-1 record's own reading is `never-trigger` — the input this classification consumes.
    assert.equal(tlRecord.workspaces[0].routines.entries.find((e) => e.name === 'iter-routine').triggerState, 'never-trigger');

    const tlReport = buildConsistencyReport(tlRecord, { workspaceRoot: tmp });
    const tlWs = tlReport.workspaces.find((w) => w.root === path.resolve(twoLayer));
    assert.equal(tlWs.operatingMode.mode, 'two-layer');
    const iter = routineOf(tlReport, 'iter-routine');
    assert.equal(iter.triggerKind, 'every');
    assert.equal(iter.triggerSupport, 'unsupported');
    assert.equal(iter.classification, 'unsupported-in-mode');
    assert.equal(iter.due, 'not-evaluated');
    // …while the execution surface is evaluated on its own axis: the driver IS available.
    assert.equal(iter.executionSurface.state, 'available');
    assert.equal(iter.executionSurface.ownerKind, 'quality');

    // LOOP-DRIVER: the desired-kind carrier was READ and declares no kinds ⇒ the two-layer runtime
    // is not the executor; every(N) IS expressible there (due-ness is not in the record).
    const loopMode = makeWorkspace(path.join(tmp, 'loop-mode'), {
      desiredKinds: [],
      routines: [{ name: 'iter-routine', trigger: 'every(10)', probe: 'architecture-analysis' }],
    });
    const lmReport = buildConsistencyReport(phase1Record(loopMode), { workspaceRoot: tmp });
    const lmWs = lmReport.workspaces.find((w) => w.root === path.resolve(loopMode));
    assert.equal(lmWs.operatingMode.mode, 'loop-driver');
    const lmIter = routineOf(lmReport, 'iter-routine');
    assert.equal(lmIter.triggerSupport, 'supported');
    assert.equal(lmIter.due, 'not-evaluated', 'the record carries no iteration counter');
    assert.equal(lmIter.classification, 'not-evaluated');
    // The same routine's surface is still evaluated independently (quality not enabled here).
    assert.equal(lmIter.executionSurface.state, 'disabled');
    // …and the mode really is what changed the classification, not the routine itself.
    assert.notEqual(lmIter.classification, iter.classification);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC4 ──────────────────────────────────────────────────────────────────────────────────────────
test('AC4 — malformed or missing reconciliation/state inputs are not-evaluated and never pass', () => {
  const tmp = mkTmp('rdc-ac4-');
  try {
    // (a) a MISSING record file.
    const missing = buildConsistencyReportFromFile(path.join(tmp, 'does-not-exist.json'), { workspaceRoot: tmp });
    assert.equal(missing.source.state, 'not-evaluated');
    assert.ok(/could not be read/.test(missing.source.reason));
    assert.deepEqual(missing.workspaces, []);
    assert.equal(exitCodeFor(missing), 3);

    // (b) a record that is not JSON.
    const badJson = path.join(tmp, 'bad.json');
    writeFile(badJson, '{not json');
    const bad = buildConsistencyReportFromFile(badJson, { workspaceRoot: tmp });
    assert.equal(bad.source.state, 'not-evaluated');
    assert.ok(/not valid JSON/.test(bad.source.reason));
    assert.equal(exitCodeFor(bad), 3);

    // (c) the WRONG schema (e.g. an unrelated document) is refused, not reinterpreted.
    const wrongSchema = path.join(tmp, 'wrong.json');
    writeRecord(wrongSchema, { schema: 'something-else/v1', workspaces: [] });
    const wrong = buildConsistencyReportFromFile(wrongSchema, { workspaceRoot: tmp });
    assert.equal(wrong.source.state, 'not-evaluated');
    assert.ok(/schema/.test(wrong.source.reason));
    assert.equal(exitCodeFor(wrong), 3);

    // (d) a structurally unusable WORKSPACE RECORD is not-evaluated — its own value, not dropped.
    const broken = path.join(tmp, 'broken.json');
    writeRecord(broken, {
      schema: RECONCILIATION_SCHEMA,
      mode: 'selected',
      root: tmp,
      workspaces: [{ root: tmp }],
    });
    const brokenReport = buildConsistencyReportFromFile(broken, {});
    assert.equal(brokenReport.workspaces.length, 1);
    assert.equal(brokenReport.workspaces[0].record, 'not-evaluated');
    assert.ok(/anchor\.state/.test(brokenReport.workspaces[0].recordReason));
    assert.ok(/drivers/.test(brokenReport.workspaces[0].recordReason));
    assert.ok(/routines/.test(brokenReport.workspaces[0].recordReason));
    assert.equal(brokenReport.workspaces[0].operatingMode.mode, 'not-evaluated');
    assert.equal(exitCodeFor(brokenReport), 3);

    // (e) a routine entry missing its `trigger` is not-evaluated, and a workspace whose mode cannot
    //     be settled never yields supported/due on any routine.
    const ws = makeWorkspace(path.join(tmp, 'partial'), {
      routines: [{ name: 'no-trigger', trigger: 'interval:60m', probe: 'architecture-analysis' }],
    });
    const record = phase1Record(ws);
    record.workspaces[0].routines.entries[0].trigger = undefined; // structurally malformed input
    const partial = buildConsistencyReport(record, {});
    const r = routineOf(partial, 'no-trigger');
    assert.equal(r.classification, 'not-evaluated');
    assert.equal(r.triggerSupport, 'not-evaluated');
    assert.equal(r.due, 'not-evaluated');
    assert.equal(r.executionSurface.state, 'not-evaluated');
    assert.ok(/trigger/.test(r.reason));
    assert.equal(exitCodeFor(partial), 3);

    // No workspace mode could be settled (no desired-kind carrier was ever written) ⇒ the mode is
    // not-evaluated and NO routine is claimed supported/due.
    const bare = makeWorkspace(path.join(tmp, 'bare'), {
      routines: [{ name: 'bare-routine', trigger: 'interval:60m', probe: 'architecture-analysis' }],
    });
    const bareReport = buildConsistencyReport(phase1Record(bare), {});
    assert.equal(bareReport.workspaces[0].operatingMode.mode, 'not-evaluated');
    const bareRoutine = routineOf(bareReport, 'bare-routine');
    assert.equal(bareRoutine.classification, 'not-evaluated');
    assert.equal(bareRoutine.triggerSupport, 'not-evaluated');
    assert.equal(exitCodeFor(bareReport), 3);

    // The CLI itself must exit 3 (not 0) for these inputs.
    assert.equal(runCli(['--json', '--reconciliation-report', badJson]).status, 3);
    assert.equal(runCli(['--json', '--reconciliation-report', wrongSchema]).status, 3);
    assert.equal(runCli(['--json']).status, 2, 'no input at all is a usage error');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC5 ──────────────────────────────────────────────────────────────────────────────────────────
test('AC5 — multi-workspace discovery from phase-1 records; repeated runs are byte-identical', () => {
  const tmp = mkTmp('rdc-ac5-');
  try {
    const parent = path.join(tmp, 'parent');
    const a = makeWorkspace(path.join(parent, 'ws-a'), {
      desiredKinds: ['quality'],
      routines: [{ name: 'architecture-analysis', trigger: 'interval:1440m', probe: 'architecture-analysis' }],
    });
    const b = makeWorkspace(path.join(parent, 'nested', 'ws-b'), {
      // No declared routines: the driver's DEFAULT assembly supplies them (configured=false).
      desiredKinds: [],
      routines: [],
    });
    writeFile(path.join(parent, 'plain-dir', 'README.md'), 'not a workspace\n');

    // The multi-workspace record comes from the PHASE-1 CLI's own discovery (not a hand-built set).
    const p1 = runReconciliationCli(['--root', parent, '--discover', '--json']);
    assert.equal(p1.status, 0, p1.stderr);
    const p1Doc = JSON.parse(p1.stdout);
    assert.deepEqual(p1Doc.workspaces.map((w) => w.root), [path.resolve(a), path.resolve(b)].sort());

    const recordFile = path.join(tmp, 'record.json');
    writeFile(recordFile, p1.stdout);

    const first = runCli(['--json', '--reconciliation-report', recordFile, '--workspace-root', parent]);
    const second = runCli(['--json', '--reconciliation-report', recordFile, '--workspace-root', parent]);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(first.stdout, second.stdout, 'UNCHANGED record ⇒ byte-identical JSON');

    const doc = JSON.parse(first.stdout);
    assert.equal(doc.mode, 'discover');
    assert.deepEqual(doc.workspaces.map((w) => w.root), [path.resolve(a), path.resolve(b)].sort());
    assert.equal(doc.summary.workspaces, 2);
    assert.equal(doc.summary.evaluatedWorkspaces, 2);
    // The two workspaces settle DIFFERENT modes from their own records.
    const modeByRoot = Object.fromEntries(doc.workspaces.map((w) => [w.root, w.operatingMode.mode]));
    assert.equal(modeByRoot[path.resolve(a)], 'two-layer');
    assert.equal(modeByRoot[path.resolve(b)], 'loop-driver');
    // A record rooted OUTSIDE --workspace-root is refused (not silently evaluated).
    const outside = buildConsistencyReport(p1Doc, { workspaceRoot: path.join(parent, 'ws-a') });
    const inRoot = outside.workspaces.find((w) => w.root === path.resolve(a));
    const outRoot = outside.workspaces.find((w) => w.root === path.resolve(b));
    assert.equal(inRoot.record, 'evaluated');
    assert.equal(outRoot.record, 'not-evaluated');
    assert.ok(/outside --workspace-root/.test(outRoot.recordReason));
    assert.equal(exitCodeFor(outside), 3);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── AC6 ──────────────────────────────────────────────────────────────────────────────────────────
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

/** A preload that makes every process-control and every filesystem-write call FAIL LOUDLY. */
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

test('AC6 — no carrier writes / no process control; healthy fixture exits 0 with deterministic JSON; --help documents the surface', () => {
  const tmp = mkTmp('rdc-ac6-');
  try {
    const fixtureRoot = path.join(tmp, 'fixtures');
    const ws = makeWorkspace(path.join(fixtureRoot, 'ws'), {
      desiredKinds: ['quality'],
      routines: [{ name: 'architecture-analysis', trigger: 'interval:1440m', probe: 'architecture-analysis' }],
    });
    writeAnchor(ws, { kinds: ['quality'] });
    writeLastRun(ws, { 'architecture-analysis': Date.now() });
    const recordFile = path.join(fixtureRoot, 'record.json');
    writeRecord(recordFile, phase1Record(ws));

    // The preload lives OUTSIDE the snapshotted tree so it cannot pollute the before/after bytes.
    const preload = path.join(tmp, 'forbid.cjs');
    writeFile(preload, PRELOAD);
    const env = { NODE_OPTIONS: `--require ${preload}` };

    const before = snapshotTree(fixtureRoot);

    // POSITIVE CONTROL (hard rule 4): prove the injection is live, not a no-op.
    const controlProc = spawnSync(process.execPath, ['-e', "require('node:child_process').spawnSync('true');"], { encoding: 'utf8', env });
    assert.equal(controlProc.status, 97, `the injection must catch a process-control attempt:\n${controlProc.stderr}`);
    assert.ok(controlProc.stderr.includes('FORBIDDEN process-control'));
    const controlWrite = spawnSync(process.execPath, ['-e', "require('node:fs').writeFileSync('/tmp/rdc-should-not-exist', 'x');"], { encoding: 'utf8', env });
    assert.equal(controlWrite.status, 98, `the injection must catch a write attempt:\n${controlWrite.stderr}`);
    assert.ok(controlWrite.stderr.includes('FORBIDDEN write'));
    assert.equal(fs.existsSync('/tmp/rdc-should-not-exist'), false, 'the positive-control write never landed');

    const args = ['--json', '--reconciliation-report', recordFile, '--workspace-root', fixtureRoot];
    const run1 = runCli(args, env);
    const run2 = runCli(args, env);
    assert.equal(run1.status, 0, `the healthy fixture must exit 0:\n${run1.stderr}`);
    assert.equal(run2.status, 0, run2.stderr);
    assert.ok(!run1.stderr.includes('FORBIDDEN'), `the checker attempted a process-control/write action:\n${run1.stderr}`);
    assert.equal(run1.stdout, run2.stdout, 'deterministic JSON');
    const doc = JSON.parse(run1.stdout);
    assert.equal(doc.summary.routines, 1);
    assert.equal(doc.summary.byExecutionSurface.available, 1);
    assert.equal(doc.summary.byTriggerClassification['supported-but-not-due'], 1);
    assert.deepEqual(doc.summary.flagged, []);

    const after = snapshotTree(fixtureRoot);
    assert.deepEqual(after, before, 'READ-ONLY: every workspace/carrier/record byte (and the file set) is unchanged');

    const help = runCli(['--help']);
    assert.equal(help.status, 0, help.stderr);
    for (const token of ['--reconciliation-report', '--workspace-root', '--json', 'READ-ONLY', 'supported-and-due', 'not-evaluated']) {
      assert.ok(help.stdout.includes(token), `--help documents ${token}`);
    }

    // Positional source check (hard rule 2): the module carries no process-control or write API.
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

// ── helper-level pins (they make the readings above takeable-false) ─────────────────────────────
test('helpers — owner→kind resolution is data-driven; containment is real', () => {
  assert.equal(resolveOwnerKind('quality-gate-driver'), 'quality');
  assert.equal(resolveOwnerKind('quality-gate-driver.ts'), 'quality');
  assert.equal(resolveOwnerKind('no-such-driver'), null);
  assert.equal(resolveOwnerKind(null), null);
  assert.equal(resolveOwnerKind(''), null);

  assert.equal(isWithin('/a/b', '/a/b'), true);
  assert.equal(isWithin('/a/b', '/a/b/c'), true);
  assert.equal(isWithin('/a/b', '/a/bc'), false, 'a sibling prefix is not containment');
  assert.equal(isWithin('/a/b', '/a'), false);
});
