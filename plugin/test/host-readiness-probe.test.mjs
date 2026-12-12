// @test-group engine
// plugin/test/host-readiness-probe.test.mjs — gap-host-doctor-scheduled-machine-readings (AC1/AC2/AC4).
//
// What this file judges: the SCHEDULED machine-side reading is THREE-VALUED and never dresses a
// missing reading as a verdict.
//
//   • healthy      — doctor exit 0 with every host compatible → classification `healthy`;
//   • finding      — doctor exit 1 with an incompatible host  → classification `finding`;
//   • not-evaluated — doctor exit 3 (absent CLI / unreadable record) → classification
//     `not-evaluated` WITH a non-empty reason, and NEVER `finding`. Hard rule 3b: an input that was
//     not read must not come back shaped like one that was.
//
//   • Everything outside those three exits (a usage exit, a crash, unparseable stdout, a report that
//     contradicts its own exit) is `not-evaluated` with its own named reason — an exit 0 whose report
//     says a host is incompatible is a CONTRADICTORY reading, not a healthy one.
//   • The round record lands on `.quay/host-doctor-round.jsonl` as `{ts, exit, hosts[], classification}`
//     (plus `reason`), and the chip is `exit` = the DOCTOR's exit code, never the probe's.
//   • Off by default: an undeclared `loop.host_readiness:` adds NO routine; `enabled: false` records
//     `not-evaluated:disabled` and spawns nothing; a malformed section is `failed` and spawns nothing;
//     a due round runs once and advances the DURABLE window (so the next round is "not due").
//
// ⛔ NOT here, by design: the operator's real machine. Every arm runs against a throwaway HOME +
//    workspace + PATH under os.tmpdir(), or against a synthetic doctor fixture. The one arm that DOES
//    read the real host (the AC2 "restore the real HOME ⇒ exit 0" half) is behind the live-test flag
//    QUAY_TEST_LIVE_HOST=1 — a test that goes red whenever the operator's install drifts would be a
//    non-hermetic suite test, and the very thing this instrument measures.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  CLASSIFICATIONS,
  DEFAULT_INTERVAL_MINUTES,
  INTERVAL_FLOOR_MINUTES,
  PROBE_CARRIER_REL,
  ROUTINE_NAME,
  classifyDoctorOutcome,
  hostReadinessRoutineFromConfig,
  parseHostReadinessSection,
  readHostReadinessConfig,
  resolveDoctorArgv,
  runHostReadiness,
  runHostReadinessProbe,
} from "../scripts/host-readiness-probe.ts";
import { qualityGateRoutines } from "../scripts/quality-gate-driver.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(__dirname, "..");
const probeScript = path.join(pluginDir, "scripts", "host-readiness-probe.ts");
const doctorScript = path.join(pluginDir, "scripts", "host-doctor.ts");
/** The declared host set — `plugin/hosts.json` is the ONE source (no second list in this file). */
const DECLARED_HOSTS = Object.keys(
  JSON.parse(fs.readFileSync(path.join(pluginDir, "hosts.json"), "utf8")).hosts || {},
).sort();

// Every temp root is recorded here and removed once, after the last test — the carrier-array + after()
// pairing that plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

const writeFile = (file, content) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
};
const writeConfig = (root, body) => writeFile(path.join(root, ".quay", "config.yml"), body);

/** A throwaway root: the workspace the routine writes into, plus an EMPTY home and an empty PATH —
 *  the "no host install at all" machine the negative arm needs. */
function emptyMachine(prefix = "host-readiness-") {
  const root = tmp(prefix);
  const home = path.join(root, "home");
  const ws = path.join(root, "workspace");
  const noPath = path.join(root, "bin");
  for (const d of [home, ws, noPath]) fs.mkdirSync(d, { recursive: true });
  return { root, home, ws, noPath };
}

/** A doctor fixture: prints `report` then exits `code`. Used where the arm is about the
 *  CLASSIFICATION, not about host-doctor's own judgments. */
function fakeDoctor(dir, name, report, code) {
  const file = path.join(dir, name);
  writeFile(file, `process.stdout.write(${JSON.stringify(JSON.stringify(report))});\nprocess.exit(${code});\n`);
  return file;
}

const HOSTS_COMPATIBLE = [
  { host: "claude", verdict: "compatible", checks: [{ name: "claude.userScopeInstall", state: "passed", detail: "ok" }] },
  { host: "codex", verdict: "compatible", checks: [{ name: "codex.installedPackage", state: "passed", detail: "ok" }] },
  { host: "agy", verdict: "compatible", checks: [{ name: "agy.pluginInstalled", state: "passed", detail: "ok" }] },
];
const HOSTS_INCOMPATIBLE = [
  { host: "claude", verdict: "compatible", checks: [{ name: "claude.userScopeInstall", state: "passed", detail: "ok" }] },
  { host: "agy", verdict: "incompatible", checks: [{ name: "agy.pluginInstalled", state: "failed", detail: "agy plugin list is empty" }] },
];
const HOSTS_NOT_EVALUATED = [
  { host: "claude", verdict: "not-evaluated", checks: [{ name: "claude.userScopeInstall", state: "not-evaluated", detail: "cannot read" }] },
  { host: "codex", verdict: "not-evaluated", checks: [{ name: "codex.userPluginEnabled", state: "not-evaluated", detail: "cannot read" }] },
  { host: "agy", verdict: "not-evaluated", checks: [{ name: "agy.userMcp", state: "not-evaluated", detail: "cannot read" }] },
];

const report = (hosts, verdict, exit) => ({ workspace: "/ws", home: "/home", verdict, exit, hosts });

function runProbeCli(env, args) {
  const r = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", probeScript, ...args], {
    encoding: "utf8",
    env,
    timeout: 120_000,
  });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    json = null;
  }
  return { status: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

const recordLines = (root) => {
  const p = path.join(root, PROBE_CARRIER_REL);
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
};

// ── the classification (the three arms, unit level) ────────────────────────────────────────────────

test("classify — exit 0 + every host compatible ⇒ healthy (reason null)", () => {
  const c = classifyDoctorOutcome({ status: 0, stdout: JSON.stringify(report(HOSTS_COMPATIBLE, "compatible", 0)) });
  assert.equal(c.classification, "healthy");
  assert.equal(c.reason, null);
  assert.equal(c.exit, 0);
  assert.deepEqual(c.hosts.map((h) => h.host), ["claude", "codex", "agy"]);
  assert.deepEqual(c.hosts.map((h) => h.verdict), ["compatible", "compatible", "compatible"]);
});

test("classify — exit 1 + an incompatible host ⇒ finding, naming the failed checks", () => {
  const c = classifyDoctorOutcome({ status: 1, stdout: JSON.stringify(report(HOSTS_INCOMPATIBLE, "incompatible", 1)) });
  assert.equal(c.classification, "finding");
  assert.equal(c.reason, null, "a real inconsistency needs no excuse — the hosts carry the evidence");
  assert.equal(c.exit, 1);
  const agy = c.hosts.find((h) => h.host === "agy");
  assert.deepEqual(agy.failedChecks, ["agy.pluginInstalled"]);
});

test("classify — exit 3 ⇒ not-evaluated with a NON-EMPTY reason that names the missing hosts (never finding)", () => {
  const c = classifyDoctorOutcome({ status: 3, stdout: JSON.stringify(report(HOSTS_NOT_EVALUATED, "not-evaluated", 3)) });
  assert.equal(c.classification, "not-evaluated");
  assert.notEqual(c.classification, "finding", "a missing reading is not a finding");
  assert.notEqual(c.classification, "healthy", "a missing reading is not health");
  assert.equal(c.exit, 3);
  assert.equal(typeof c.reason, "string");
  assert.ok(c.reason.length > 0, "not-evaluated MUST say why");
  for (const host of ["claude", "codex", "agy"]) assert.match(c.reason, new RegExp(host), `the reason must name ${host}`);
  assert.deepEqual(c.hosts.map((h) => h.notEvaluatedChecks.length), [1, 1, 1]);
});

test("classify — a reading that CONTRADICTS its own exit code is not-evaluated, not healthy", () => {
  // exit 0 but a host says incompatible: believing the exit here would be a false clean.
  const contradictory = classifyDoctorOutcome({ status: 0, stdout: JSON.stringify(report(HOSTS_INCOMPATIBLE, "compatible", 0)) });
  assert.equal(contradictory.classification, "not-evaluated");
  assert.match(contradictory.reason, /exit 0 but 1 host\(s\) incompatible/);

  // exit 1 but no host is incompatible: the exit code points at nothing.
  const pointless = classifyDoctorOutcome({ status: 1, stdout: JSON.stringify(report(HOSTS_COMPATIBLE, "incompatible", 1)) });
  assert.equal(pointless.classification, "not-evaluated");

  // exit 3 but no host is not-evaluated: same shape, refused.
  const missingPoint = classifyDoctorOutcome({ status: 3, stdout: JSON.stringify(report(HOSTS_COMPATIBLE, "not-evaluated", 3)) });
  assert.equal(missingPoint.classification, "not-evaluated");
  assert.ok(missingPoint.reason.length > 0);

  // report.exit disagreeing with the process exit is a broken instrument.
  const disagreement = classifyDoctorOutcome({ status: 0, stdout: JSON.stringify(report(HOSTS_COMPATIBLE, "compatible", 3)) });
  assert.equal(disagreement.classification, "not-evaluated");
  assert.match(disagreement.reason, /disagrees with the process exit/);
});

test("classify — unreadable/absent reading (bad exit, unparseable stdout, no hosts, spawn error) ⇒ not-evaluated", () => {
  const arms = [
    { name: "usage exit 2", inp: { status: 2, stdout: "" }, match: /outside \{0 healthy/ },
    { name: "signal death", inp: { status: null, stdout: "" }, match: /no exit status/ },
    { name: "spawn error", inp: { status: null, error: new Error("ENOENT") }, match: /could not be executed/ },
    { name: "unparseable stdout at exit 0", inp: { status: 0, stdout: "{ half a report" }, match: /not parseable JSON/ },
    { name: "no hosts[]", inp: { status: 0, stdout: JSON.stringify({ verdict: "compatible", exit: 0, hosts: [] }) }, match: /no hosts\[\]/ },
    { name: "unknown host verdict", inp: { status: 0, stdout: JSON.stringify(report([{ host: "claude", verdict: "fine", checks: [] }], "compatible", 0)) }, match: /outside \{compatible/ },
  ];
  for (const arm of arms) {
    const c = classifyDoctorOutcome(arm.inp);
    assert.equal(c.classification, "not-evaluated", `${arm.name} must not be a verdict`);
    assert.match(c.reason, arm.match, `${arm.name}: the reason must name its cause`);
  }
});

test("classify — the vocabulary is enumerated in THREE values (not a boolean)", () => {
  assert.deepEqual([...CLASSIFICATIONS], ["healthy", "finding", "not-evaluated"]);
  assert.equal(CLASSIFICATIONS.length, 3);
});

// ── the round record (end to end, through the CLI) ─────────────────────────────────────────────────

test("round — a synthetic compatible doctor ⇒ healthy record on the carrier, probe exit 0", () => {
  const m = emptyMachine();
  const doctor = fakeDoctor(m.root, "doctor-healthy.mjs", report(HOSTS_COMPATIBLE, "compatible", 0), 0);
  const r = runProbeCli({ ...process.env }, ["--root", m.root, "--workspace", m.ws, "--home", m.home, "--doctor", doctor, "--json"]);
  assert.equal(r.status, 0, `probe should exit 0 once the round is recorded (stderr: ${r.stderr})`);

  const lines = recordLines(m.root);
  assert.equal(lines.length, 1, "one round ⇒ exactly one record line");
  const rec = lines[0];
  assert.equal(rec.classification, "healthy");
  assert.equal(rec.exit, 0);
  assert.ok(typeof rec.ts === "string" && !Number.isNaN(Date.parse(rec.ts)), "ts is an ISO timestamp");
  assert.equal(rec.reason, null);
  assert.ok(Array.isArray(rec.hosts) && rec.hosts.length === 3, "hosts[] carries every host's verdict");
  assert.deepEqual(rec.hosts.map((h) => h.verdict), ["compatible", "compatible", "compatible"]);
  assert.deepEqual(r.json, rec, "--json prints the record that was written (one shape, not two)");
});

test("round — a synthetic incompatible doctor ⇒ finding record (still recorded, probe exit 0)", () => {
  const m = emptyMachine();
  const doctor = fakeDoctor(m.root, "doctor-finding.mjs", report(HOSTS_INCOMPATIBLE, "incompatible", 1), 1);
  const r = runProbeCli({ ...process.env }, ["--root", m.root, "--workspace", m.ws, "--home", m.home, "--doctor", doctor, "--json"]);
  assert.equal(r.status, 0);
  const [rec] = recordLines(m.root);
  assert.equal(rec.classification, "finding");
  assert.equal(rec.exit, 1);
  assert.deepEqual(rec.hosts.filter((h) => h.verdict === "incompatible").map((h) => h.host), ["agy"]);
});

test("round — a doctor that contradicts itself ⇒ not-evaluated record (never healthy)", () => {
  const m = emptyMachine();
  const doctor = fakeDoctor(m.root, "doctor-liar.mjs", report(HOSTS_INCOMPATIBLE, "compatible", 0), 0);
  runProbeCli({ ...process.env }, ["--root", m.root, "--workspace", m.ws, "--home", m.home, "--doctor", doctor, "--json"]);
  const [rec] = recordLines(m.root);
  assert.equal(rec.classification, "not-evaluated");
  assert.ok(rec.reason && rec.reason.length > 0);
});

// ── AC2: the negative arm — HOME empty / host CLI absent ───────────────────────────────────────────

test("AC2 negative arm — empty HOME + no host CLI + no workspace config ⇒ every DECLARED host is not-evaluated, exit 3, NO finding", () => {
  const m = emptyMachine("host-readiness-neg-");
  // The REAL doctor, over a machine with no installs and no CLIs on PATH. PATH carries NOTHING (the
  // probe re-execs node by absolute path), which is the "缺宿主 CLI" stimulus; HOME is empty, which is
  // the "HOME=<empty>" stimulus.
  const r = runProbeCli({ PATH: m.noPath, HOME: m.home }, ["--root", m.root, "--workspace", m.ws, "--home", m.home, "--json"]);
  assert.equal(r.status, 0, `recording a not-evaluated round still exits 0 (stderr: ${r.stderr})`);

  const [rec] = recordLines(m.root);
  assert.ok(rec, "the not-evaluated round MUST be recorded — a missing reading is still a reading");
  assert.equal(rec.exit, 3, `the record carries the DOCTOR's exit (3), got ${rec.exit}`);
  assert.equal(rec.classification, "not-evaluated");
  assert.notEqual(rec.classification, "finding", "a missing reading must NOT be filed as a finding");
  assert.notEqual(rec.classification, "healthy", "a missing reading must NOT be filed as healthy");
  assert.ok(rec.reason && rec.reason.length > 0, "the not-evaluated record must carry a non-empty reason");
  // The expected host set is READ from the single declaration (`plugin/hosts.json`), never a literal:
  // a hand-written triple here is the second source that drifts the moment a host is added
  // (gap-codebuddy-mcp-only-host-onboarding added CodeBuddy and this arm caught the hardcoded list —
  // the fix is to consume the declaration, not to grow the literal).
  assert.deepEqual(rec.hosts.map((h) => h.host).sort(), DECLARED_HOSTS);
  assert.deepEqual(rec.hosts.map((h) => h.verdict), DECLARED_HOSTS.map(() => "not-evaluated"), "each declared host is individually not-evaluated");
});

test("AC2 restore arm — the same root returns to a certain reading once a doctor can be read (live host behind QUAY_TEST_LIVE_HOST)", () => {
  // ① A synthetic healthy doctor on the SAME carrier: the not-evaluated arm above cannot pass by
  //    being constant (the same probe, same root, different reading).
  const m = emptyMachine("host-readiness-restore-");
  const doctor = fakeDoctor(m.root, "doctor-healthy.mjs", report(HOSTS_COMPATIBLE, "compatible", 0), 0);
  runProbeCli({ ...process.env }, ["--root", m.root, "--workspace", m.ws, "--home", m.home, "--doctor", doctor, "--json"]);
  const lines = recordLines(m.root);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].classification, "healthy");

  // ② The REAL host reading is a live test: it is green only while this machine is actually
  //    compatible, so it stays out of the default suite (a drifting operator install must not red
  //    the suite — that reading is what the routine reports, not what the suite asserts).
  if (process.env.QUAY_TEST_LIVE_HOST !== "1") return;
  const live = runProbeCli({ ...process.env }, ["--root", m.root, "--no-record"]);
  assert.equal(live.json.classification, "healthy", `the real machine is not healthy: ${live.stdout}${live.stderr}`);
  assert.equal(live.json.exit, 0);
});

// ── config: off by default, kill switch observable, bad declaration fail-closed ────────────────────

test("config — an undeclared loop.host_readiness adds NO routine (the driver's table is unchanged)", () => {
  const root = tmp("host-readiness-cfg-");
  const read = readHostReadinessConfig(root);
  assert.deepEqual(read, { present: false, config: null, error: null });
  const built = hostReadinessRoutineFromConfig(root);
  assert.equal(built.present, false);
  assert.equal(built.routine, null, "off by default means no routine at all, not a silently disabled one");
  assert.equal(built.error, null);
});

test("config — enabled:false assembles the routine, records not-evaluated:disabled, spawns nothing", async () => {
  const root = tmp("host-readiness-disabled-");
  writeConfig(root, "loop:\n  host_readiness:\n    enabled: false\n");
  let spawned = 0;
  const built = hostReadinessRoutineFromConfig(root, { probe: async () => { spawned += 1; throw new Error("must not spawn"); } });
  assert.equal(built.present, true);
  assert.equal(built.enabled, false);
  assert.ok(built.routine, "a declared kill switch must be OBSERVABLE, so the routine is assembled");
  assert.equal(built.routine.schedule.kind, "interval");
  assert.equal(built.routine.schedule.minutes, DEFAULT_INTERVAL_MINUTES);

  const [fact] = await built.routine.run({ halted: false });
  assert.equal(fact.state, "not-evaluated");
  assert.match(fact.reason, /disabled/);
  assert.equal(spawned, 0);
  assert.equal(recordLines(root).length, 0, "a disabled round writes nothing");
});

test("config — a malformed declaration is failed and spawns nothing; an interval below the floor is refused", async () => {
  const missingEnabled = tmp("host-readiness-bad1-");
  writeConfig(missingEnabled, "loop:\n  host_readiness:\n    interval: interval:1440m\n");
  const read1 = readHostReadinessConfig(missingEnabled);
  assert.equal(read1.present, true);
  assert.ok(read1.error, "a section that cannot say whether it is on is a bad declaration");
  assert.match(read1.error, /boolean 'enabled'/);

  const underFloor = tmp("host-readiness-bad2-");
  const sec = parseHostReadinessSection({ enabled: true, interval: `interval:${INTERVAL_FLOOR_MINUTES - 1}m` });
  assert.equal(sec.config, null);
  assert.match(sec.error, new RegExp(`below the ${INTERVAL_FLOOR_MINUTES}m floor`));

  let spawned = 0;
  const run = await runHostReadiness({ root: underFloor, read: read1, probe: async () => { spawned += 1; throw new Error("must not spawn"); } });
  assert.equal(run.state, "failed");
  assert.match(run.reason, /config invalid/);
  assert.equal(spawned, 0);
});

test("config — interval is optional (default daily) and a declared weekly cadence is honoured", () => {
  assert.deepEqual(parseHostReadinessSection({ enabled: true }).config, { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES });
  assert.deepEqual(parseHostReadinessSection({ enabled: true, interval: "interval:10080m" }).config, { enabled: true, intervalMinutes: 10080 });
  assert.equal(parseHostReadinessSection("nope").config, null);
});

// ── the routine: due once, then not due (the DURABLE window) ──────────────────────────────────────

const healthyRecord = () => ({
  ts: new Date().toISOString(),
  exit: 0,
  classification: "healthy",
  reason: null,
  hosts: [{ host: "claude", verdict: "compatible", failedChecks: [], notEvaluatedChecks: [] }],
  durationMs: 1,
  home: "/home",
  workspace: "/ws",
  doctor: "/d.ts",
});

test("routine — the first due round runs once and advances the durable window; the next is not due", async () => {
  const root = tmp("host-readiness-due-");
  writeConfig(root, "loop:\n  host_readiness:\n    enabled: true\n    interval: interval:1440m\n");
  let calls = 0;
  const built = hostReadinessRoutineFromConfig(root, {
    probe: async () => { calls += 1; return { record: healthyRecord(), carrierPath: path.join(root, PROBE_CARRIER_REL), written: true, writeError: null }; },
  });
  assert.ok(built.routine);
  assert.equal(built.routine.schedule.minutes, 1440);

  const [first] = await built.routine.run({ halted: false });
  assert.equal(first.state, "verified");
  assert.equal(first.value.outcome, "ran-empty");
  assert.match(first.reason, /healthy/);
  assert.equal(calls, 1);

  const lastRunPath = path.join(root, ".quay", "routine-last-run.json");
  assert.equal(JSON.parse(fs.readFileSync(lastRunPath, "utf8"))[ROUTINE_NAME] > 0, true, "the window is DURABLE (a driver restart must not re-fire it)");

  const [second] = await built.routine.run({ halted: false });
  assert.equal(second.state, "not-evaluated");
  assert.match(second.reason, /not due/);
  assert.equal(calls, 1, "a not-due round must not spawn");
});

test("routine — halted suppresses the spawn, and a finding round is failed + ran-with-clusters", async () => {
  const root = tmp("host-readiness-halt-");
  writeConfig(root, "loop:\n  host_readiness:\n    enabled: true\n");
  const read = readHostReadinessConfig(root);

  let spawned = 0;
  const halted = await runHostReadiness({ root, read, halted: true, probe: async () => { spawned += 1; throw new Error("must not spawn"); } });
  assert.equal(halted.state, "not-evaluated");
  assert.match(halted.reason, /halted/);
  assert.equal(spawned, 0);

  const finding = await runHostReadiness({
    root,
    read,
    probe: async () => ({
      record: { ...healthyRecord(), exit: 1, classification: "finding", hosts: [{ host: "agy", verdict: "incompatible", failedChecks: ["agy.pluginInstalled"], notEvaluatedChecks: [] }] },
      carrierPath: path.join(root, PROBE_CARRIER_REL),
      written: true,
      writeError: null,
    }),
  });
  assert.equal(finding.state, "failed");
  assert.equal(finding.value.outcome, "ran-with-clusters");
  assert.match(finding.reason, /finding: host-doctor exit 1 — agy\(agy\.pluginInstalled\)/);
});

test("routine — a not-evaluated probe round stays not-evaluated with the record's own reason", async () => {
  const root = tmp("host-readiness-ne-");
  writeConfig(root, "loop:\n  host_readiness:\n    enabled: true\n");
  const read = readHostReadinessConfig(root);
  const reason = "not evaluated — claude(claude.userScopeInstall); exit 3 means a reading was not taken";
  const fact = await runHostReadiness({
    root,
    read,
    probe: async () => ({
      record: { ...healthyRecord(), exit: 3, classification: "not-evaluated", reason },
      carrierPath: path.join(root, PROBE_CARRIER_REL),
      written: true,
      writeError: null,
    }),
  });
  assert.equal(fact.state, "not-evaluated");
  assert.equal(fact.value.outcome, "unknown");
  assert.match(fact.reason, /not evaluated — claude\(claude\.userScopeInstall\)/);
  assert.match(fact.reason, /not a finding, not healthy/);
});

test("routine — an unwritten record is a FAILED round and does not advance the window", async () => {
  const root = tmp("host-readiness-unwritten-");
  writeConfig(root, "loop:\n  host_readiness:\n    enabled: true\n");
  const read = readHostReadinessConfig(root);
  const fact = await runHostReadiness({
    root,
    read,
    probe: async () => ({ record: healthyRecord(), carrierPath: path.join(root, PROBE_CARRIER_REL), written: false, writeError: "EACCES" }),
  });
  assert.equal(fact.state, "failed");
  assert.match(fact.reason, /EACCES/);
  assert.equal(fs.existsSync(path.join(root, ".quay", "routine-last-run.json")), false, "a failed round must not consume the interval");
});

// ── doctor resolution ──────────────────────────────────────────────────────────────────────────────

test("resolveDoctorArgv — the kernel sibling is resolved and node is re-exec'd by absolute path (PATH-independent)", () => {
  const argv = resolveDoctorArgv({});
  assert.ok(argv, "the shipped doctor sibling must resolve from this checkout");
  assert.equal(argv[0], process.execPath, "node is re-exec'd as an absolute path so an empty PATH cannot break the round");
  assert.match(argv[argv.length - 1], /host-doctor\.(ts|js)$/);

  const pinned = resolveDoctorArgv({ doctorPath: doctorScript });
  assert.equal(pinned[0], process.execPath);
  assert.equal(pinned[pinned.length - 1], doctorScript);
});

test("wiring — the routine joins the driver's table ONLY when it is assembled (undeclared ⇒ table unchanged)", () => {
  const root = tmp("host-readiness-wire-");
  const base = {
    planCmd: null, judgeArgv: null, judgmentCmd: null, resourceGateArgv: null,
    identityCmd: null, lineageCmd: null, deletionCmd: null, archJudgeArgv: null,
    poolJudgeIntervalMinutes: 10, judgmentIntervalMinutes: 30, archReviewIntervalMinutes: 60,
    packagingCheckCmd: null, packagingGapWorkerCmd: null, packagingGapWorkerTimeoutMs: 900_000,
    packagingHygieneIntervalMinutes: 60,
    archGapWorkerCmd: null, archGapWorkerTimeoutMs: 900_000,
  };
  const without = qualityGateRoutines(root, { ...base });
  assert.equal(without.some((r) => r.name === ROUTINE_NAME), false, "an undeclared workspace keeps EXACTLY its previous routine set");

  writeConfig(root, "loop:\n  host_readiness:\n    enabled: true\n");
  const built = hostReadinessRoutineFromConfig(root);
  const withIt = qualityGateRoutines(root, { ...base, hostReadinessRoutine: built.routine });
  const added = withIt.filter((r) => r.name === ROUTINE_NAME);
  assert.equal(added.length, 1, "a declared section adds exactly ONE routine");
  assert.equal(withIt.length, without.length + 1);
  assert.equal(added[0].schedule.kind, "interval");
});

test("runHostReadinessProbe — an unresolvable doctor is a named not-evaluated record, never a silent pass", async () => {
  const root = tmp("host-readiness-nodoctor-");
  // doctorPath "" is falsy ⇒ the sibling is used; force the miss by pinning a sibling dir with no doctor.
  const previous = process.env.QUAY_PLUGIN_ROOT;
  process.env.QUAY_PLUGIN_ROOT = tmp("host-readiness-noplugin-");
  try {
    const result = await runHostReadinessProbe({ root });
    assert.equal(result.written, true);
    assert.equal(result.record.classification, "not-evaluated");
    assert.match(result.record.reason, /not resolvable/);
    assert.equal(result.record.exit, null);
  } finally {
    if (previous === undefined) delete process.env.QUAY_PLUGIN_ROOT;
    else process.env.QUAY_PLUGIN_ROOT = previous;
  }
});
