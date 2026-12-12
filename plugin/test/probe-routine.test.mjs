// @test-group engine
// probe-routine.test.mjs — the probe track bridge (SPEC-capability-planes-and-mechanism-lifecycle
// §5.2): `.quay/config.yml` `loop.routines:` declaration → live Layer-1b RoutineSpec → fresh-context
// probe spawn → STRUCTURED findings carrier.
//
// Task: gap-productize-deep-semantic-dedup-scan-routine.
//
// What is pinned here:
//   (a) the config reader's contract + a NO-DRIFT assertion against the canonical product reader
//       (`packages/quay/src/loop-params.ts` readLoopParams) — two readers, one acceptance;
//   (b) the declaration → routine selection (interval:<N>m only; legacy every(N)/on(<event>) are
//       skipped WITH a visible reason, never silently);
//   (c) the structured-output parser (files + symbols + rationale required; malformed counted, not
//       dropped) and its negative controls (garbage ⇒ null; a boolean ⇒ nothing usable);
//   (d) the routine's run(): carrier records + durable last-run, and the negative controls that make
//       those readings takeable-false — FILE-ONLY violation ⇒ nothing recorded, unparseable output
//       ⇒ nothing recorded, halted ⇒ no spawn, within-window ⇒ no second run, missing probe spec ⇒
//       not-evaluated (⛔ never "found nothing");
//   (e) the driver wiring end-to-end: `quality-gate-driver --once` on a temp workspace with a
//       declared probe routine runs it and appends to the carrier (fake probe runner — ⛔ no LLM).
//
// Run:
//   scripts/test.sh plugin/test/probe-routine.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  ROUTINE_FINDINGS_REL,
  ROUTINE_LAST_RUN_REL,
  llmProbeRoutine,
  parseProbeFindings,
  probeRoutinesFromConfig,
  readRoutinesConfig,
  commitRoutineWrite,
  readLastRunMap,
  selectFilings,
  selectProbeRoutines,
} from "../scripts/probe-routine.ts";
import { findingKey, recurrenceByKey, renderRoutineTaskBody, routineFindingCandidateText, routineTaskId, countRecentFilings, FILING_WINDOW_MS } from "../scripts/routine-file-gate.ts";
import { routineK, routineGlobalCeiling, routineWindowMs } from "../scripts/driver-config.ts";
import { FACT_OUTCOMES, isFactOutcome } from "../scripts/driver-runtime.ts";
import { classifyRoundFact, notEvaluated } from "../scripts/discovery-closed-loop-report.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const DRIVER = path.join(REPO_ROOT, "plugin", "scripts", "quality-gate-driver.ts");

/** 本文件建过的所有临时目录（tmp-leak-pairing 的 carrier-array 形态：数组在 after() 清理区里被
 *  引用 ⇒ 每条 push 进它的 mkdtemp 都算「有配对清理」，⛔ 不是每个用例各写一遍 rmSync）。 */
const CREATED_DIRS = [];
after(() => {
  for (const d of CREATED_DIRS) fs.rmSync(d, { recursive: true, force: true });
});

/** mkdtemp + 登记到 CREATED_DIRS（统一由文件级 after() 清理）——⛔ 调用点不再直接 mkdtempSync。 */
function makeTmpDir(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_DIRS.push(d);
  return d;
}

/** 一个最小工作区：`.quay/config.yml`（可选）+ `plugin/probes/<name>.md` + git repo（FILE-ONLY 快照
 *  要求 git；⛔ 非 git 目录 ⇒ 守卫读不出 ⇒ 例程正确地拒记，见 readLastRunMap 的兄弟用例）。 */
function makeWorkspace({ config, probeName = "semantic-dedup-scan", probeBody = "INVENTORY the repo.\n" } = {}) {
  const root = makeTmpDir("probe-routine-");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "probes"), { recursive: true });
  if (config !== undefined) fs.writeFileSync(path.join(root, ".quay", "config.yml"), config, "utf8");
  if (probeName) {
    fs.writeFileSync(path.join(root, "plugin", "probes", `${probeName}.md`),
      `---\ninstrument: archguard\nfallback: git-lens\noutput_routing:\n  duplication: milestone-candidate\n---\n${probeBody}`, "utf8");
  }
  spawnSync("git", ["-C", root, "init", "-q"], { encoding: "utf8" });
  return root;
}

const CONFIG_WITH_ROUTINE = [
  "loop:",
  "  routines:",
  "    - name: semantic-dedup-scan",
  "      trigger: interval:1440m",
  "      probe: semantic-dedup-scan",
  "",
].join("\n");

/** 假探针 = 打印契约要求的那一个 JSON 对象的 argv（⛔ 不 spawn 真 LLM）。 */
function fakeProbeArgv(payload) {
  const script = path.join(os.tmpdir(), `fake-probe-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`);
  fs.writeFileSync(script, `process.stdout.write(${JSON.stringify(JSON.stringify(payload))});`, "utf8");
  return [process.execPath, script];
}

const FINDING = {
  id: "findRepoRoot",
  kind: "byte-identical-body",
  symbols: ["findRepoRoot"],
  files: ["plugin/scripts/a.ts:10", "packages/quay/src/b.ts:22"],
  verdict: "real-duplication",
  rationale: "identical normalized bodies",
  suggestedAction: "extract",
};

function readCarrier(root, stateDir) {
  const p = path.join(stateDir ?? path.join(root, ".quay"), path.basename(ROUTINE_FINDINGS_REL));
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
}

// ── (a) config reader + no-drift against the canonical reader ───────────────────────────────────

test("readRoutinesConfig — absent file/section ⇒ [] (optional section, same contract as suite-params)", () => {
  const bare = makeTmpDir("probe-cfg-bare-");
  assert.deepEqual(readRoutinesConfig(bare), []);
  const noSection = makeTmpDir("probe-cfg-nosection-");
  fs.mkdirSync(path.join(noSection, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(noSection, ".quay", "config.yml"), "providers: {}\n", "utf8");
  assert.deepEqual(readRoutinesConfig(noSection), []);
});

test("readRoutinesConfig — fail-closed on malformed YAML / wrong shape / bad trigger / no probe|dispatch", () => {
  const cases = [
    ["loop:\n  routines: [\n", /malformed YAML/],
    ["loop:\n  routines: not-an-array\n", /must be an array/],
    ["loop:\n  routines:\n    - trigger: interval:10m\n      probe: x\n", /needs a non-empty string 'name'/],
    ["loop:\n  routines:\n    - name: x\n      probe: y\n", /needs a string 'trigger'/],
    ["loop:\n  routines:\n    - name: x\n      trigger: sometimes\n      probe: y\n", /invalid trigger/],
    ["loop:\n  routines:\n    - name: x\n      trigger: interval:10m\n", /needs 'probe'/],
  ];
  for (const [cfg, re] of cases) {
    const root = makeTmpDir("probe-cfg-bad-");
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(root, ".quay", "config.yml"), cfg, "utf8");
    assert.throws(() => readRoutinesConfig(root), re, `must reject: ${JSON.stringify(cfg)}`);
  }
});

test("NO-DRIFT — readRoutinesConfig agrees with the canonical reader readLoopParams on the same fixtures", async () => {
  // 第二个读者（kernel 侧，第三方工作区拿不到 packages/quay/src）必须与正本接受/拒绝同一批输入，
  // 否则两条 parser 会各自漂移（硬规则 5b）。正本经 pathToFileURL 动态 import（跨包，测试可读）。
  const { readLoopParams } = await import(pathToFileURL(path.join(REPO_ROOT, "packages", "quay", "src", "loop-params.ts")).href);
  const fixtures = [
    ["loop:\n  board: native\n  gates: [acceptance]\n  routines:\n    - name: semantic-dedup-scan\n      trigger: interval:1440m\n      probe: semantic-dedup-scan\n", true],
    ["loop:\n  board: native\n  gates: [acceptance]\n  routines: []\n", true],
    ["loop:\n  routines:\n    - name: x\n      trigger: sometimes\n      probe: y\n", false],
    ["loop:\n  routines:\n    - trigger: interval:10m\n      probe: y\n", false],
    ["loop:\n  routines:\n    - name: x\n      trigger: interval:10m\n", false],
    ["loop:\n  routines: nope\n", false],
  ];
  for (const [cfg, ok] of fixtures) {
    const root = makeTmpDir("probe-nodrift-");
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.writeFileSync(path.join(root, ".quay", "config.yml"), cfg, "utf8");
    let mine = null;
    try { mine = readRoutinesConfig(root); } catch { mine = null; }
    let canon = null;
    try { canon = readLoopParams(root).routines; } catch { canon = null; }
    assert.equal(mine !== null, ok, `readRoutinesConfig acceptance mismatch for ${JSON.stringify(cfg)}`);
    assert.equal(canon !== null, ok, `readLoopParams acceptance mismatch for ${JSON.stringify(cfg)}`);
    if (ok && Array.isArray(canon) && canon.length) {
      assert.deepEqual(mine.map((r) => [r.name, r.trigger]), canon.map((r) => [r.name, r.trigger]),
        "both readers must yield the same (name, trigger) pairs");
    }
  }
});

// ── (b) selection: only two-layer interval declarations are drivable here ───────────────────────

test("selectProbeRoutines — interval+probe drives; legacy every(N)/on(event)/dispatch-only are SKIPPED with a reason", () => {
  const { probes, skipped } = selectProbeRoutines([
    { name: "semantic-dedup-scan", trigger: "interval:1440m", probe: "semantic-dedup-scan", dispatch: null },
    { name: "self-validation", trigger: "every(5)", probe: "self-validation", dispatch: null },
    { name: "history-mining", trigger: "every(10)", probe: "history-mining", dispatch: null },
    { name: "event-y", trigger: "on(checkpoint)", probe: "event-y", dispatch: null },
    { name: "legacy", trigger: "interval:60m", probe: null, dispatch: "do-something" },
  ]);
  assert.deepEqual(probes.map((p) => p.name), ["semantic-dedup-scan"]);
  assert.deepEqual(skipped.map((s) => s.name), ["self-validation", "history-mining", "event-y", "legacy"]);
  for (const s of skipped) assert.ok(s.reason.length > 10, `skip reason for ${s.name} must be visible: ${s.reason}`);
  assert.match(skipped.find((s) => s.name === "self-validation").reason, /'every'|iteration/);
});

// ── (c) the structured-output parser ────────────────────────────────────────────────────────────

test("parseProbeFindings — one JSON object in, structured findings out (fenced / prose-wrapped ok)", () => {
  const payload = { findings: [FINDING], shards: 4, inventory: { plugin_scripts: 2100, package_src: 370, candidate_clusters: 15 }, notes: "bounded" };
  for (const stdout of [
    JSON.stringify(payload),
    "```json\n" + JSON.stringify(payload) + "\n```",
    "Here is the result:\n" + JSON.stringify(payload) + "\nDone.",
  ]) {
    const parsed = parseProbeFindings(stdout);
    assert.ok(parsed, `must parse: ${stdout.slice(0, 40)}`);
    assert.equal(parsed.findings.length, 1);
    assert.deepEqual(parsed.findings[0].files, FINDING.files);
    assert.deepEqual(parsed.findings[0].symbols, FINDING.symbols);
    assert.equal(parsed.shards, 4);
    assert.deepEqual(parsed.inventory, { plugin_scripts: 2100, package_src: 370, candidate_clusters: 15 });
    assert.equal(parsed.malformed, 0);
  }
});

test("parseProbeFindings — a boolean / prose / garbage is NOT usable; malformed findings are COUNTED, not dropped", () => {
  assert.equal(parseProbeFindings("yes, there is duplication"), null);
  assert.equal(parseProbeFindings(""), null);
  assert.equal(parseProbeFindings("duplication: true"), null);
  // 散文夹带多个对象/文本里有裸花括号 ⇒ 仍要取出契约那一个（真实探针的常见形态，2026-09-13 实测:
  // 第一次真跑就是「exit 0 但读不出」而当时没有诊断落盘）
  const wrapped = parseProbeFindings(`Scan complete.\n` + JSON.stringify({ findings: [FINDING], shards: 2 }) + `\n(see {the} report)`);
  assert.ok(wrapped, "prose + a trailing brace must still yield the contract object");
  assert.equal(wrapped.findings.length, 1);
  assert.equal(wrapped.shards, 2);
  const parsed = parseProbeFindings(JSON.stringify({
    findings: [
      FINDING,
      { symbols: ["x"], files: ["a.ts:1"] },                       // missing rationale
      { files: ["a.ts:1"], rationale: "r" },                        // missing symbols
      { symbols: ["x"], rationale: "r" },                           // missing files
      "not an object",
    ],
  }));
  assert.equal(parsed.findings.length, 1, "only the well-formed finding survives");
  assert.equal(parsed.malformed, 4, "⛔ malformed must be counted, never silently dropped");
});

// ── (d) the routine's run() ─────────────────────────────────────────────────────────────────────

test("llmProbeRoutine — real run appends a round record + one record per finding, and remembers last-run", async () => {
  const root = makeWorkspace({ config: CONFIG_WITH_ROUTINE });
  const sel = probeRoutinesFromConfig(root, { pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000 });
  assert.equal(sel.error, null);
  assert.equal(sel.routines.length, 1);
  const routine = sel.routines[0];
  assert.equal(routine.name, "semantic-dedup-scan");
  assert.deepEqual(routine.schedule, { kind: "interval", minutes: 1440 }, "触发形态 = 两层模式时间量");

  const r2 = llmProbeRoutine({ name: "semantic-dedup-scan", trigger: "interval:1440m", probe: "semantic-dedup-scan", dispatch: null }, {
    root, pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000,
    probeArgv: () => fakeProbeArgv({ findings: [FINDING, { ...FINDING, id: "second" }], shards: 3, inventory: { plugin_scripts: 2, package_src: 1, candidate_clusters: 1 } }),
    // 立案缝：本用例测的是载体/last-run，⛔ 不让一份不存在的任务库把读数拖成 filing-failed
    // （立案失败的独立取值由专门的回归用例覆盖）。
    fileTaskFn: async (taskId) => ({ ok: true, reason: `filed as ${taskId}` }),
  });
  const facts = await r2.run({ halted: false });
  assert.equal(facts.length, 1);
  assert.equal(facts[0].name, "semantic-dedup-scan");
  assert.equal(facts[0].state, "verified", `expected verified, got ${facts[0].state}: ${facts[0].reason}`);
  assert.equal(facts[0].value.findings, 2);
  assert.equal(facts[0].value.shards, 3);

  const records = readCarrier(root);
  // 3 条扫描记录（1 scan-round + 2 finding）**外加** 1 条立案轮记录（gap-ac214-fifth-crossing-…：
  // append 之后的机械立案步）。按 kind 断言，⛔ 不数总数——总数会随立案步的落痕条数漂移。
  assert.equal(records.filter((r) => r.kind !== "filing-round").length, 3, "one scan-round record + one record per finding");
  assert.equal(records.filter((r) => r.kind === "filing-round").length, 1, "append 之后必须留下一条立案轮记录");
  assert.equal(records[0].kind, "scan-round");
  assert.equal(records[0].findings, 2);
  assert.deepEqual(records[0].inventory, { plugin_scripts: 2, package_src: 1, candidate_clusters: 1 });
  const findingRecords = records.filter((r) => r.kind === "finding");
  assert.equal(findingRecords.length, 2);
  assert.deepEqual(findingRecords[0].files, FINDING.files, "AC2 ③: 具体文件路径");
  assert.deepEqual(findingRecords[0].symbols, FINDING.symbols, "AC2 ③: 函数名");
  assert.ok(findingRecords[0].rationale.length > 0, "AC2 ③: 判定理由");

  const lastRun = readLastRunMap(path.join(root, ".quay", path.basename(ROUTINE_LAST_RUN_REL)));
  assert.ok(lastRun["semantic-dedup-scan"] > 0, "durable last-run written (driver restart must not re-fire)");
});

test("llmProbeRoutine NEGATIVE CONTROL — within the durable window it does NOT spawn and does NOT append", async () => {
  const root = makeWorkspace({ config: CONFIG_WITH_ROUTINE });
  let spawns = 0;
  const mk = () => llmProbeRoutine({ name: "semantic-dedup-scan", trigger: "interval:1440m", probe: "semantic-dedup-scan", dispatch: null }, {
    root, pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000,
    probeArgv: () => fakeProbeArgv({ findings: [FINDING], shards: 2 }),
    spawnFn: async (argv, opts) => { spawns += 1; const { runAsync } = await import("../scripts/driver-runtime.ts"); return runAsync(argv, opts); },
    // 同上一用例：立案缝只为让「正常一轮」真的 verified，被测的仍是 durable last-run 窗口。
    fileTaskFn: async (taskId) => ({ ok: true, reason: `filed as ${taskId}` }),
  });
  const first = await mk().run({ halted: false });
  assert.equal(first[0].state, "verified");
  const after1 = readCarrier(root).length;
  const second = await mk().run({ halted: false });
  assert.equal(second[0].state, "not-evaluated");
  assert.match(second[0].reason, /within durable last-run window/);
  assert.equal(spawns, 1, "⛔ the second run must not spawn");
  assert.equal(readCarrier(root).length, after1, "⛔ the second run must not append");
});

test("llmProbeRoutine NEGATIVE CONTROL — FILE-ONLY violation ⇒ failed and NOTHING recorded (guard takes false)", async () => {
  const root = makeWorkspace({ config: CONFIG_WITH_ROUTINE });
  fs.writeFileSync(path.join(root, "tracked.txt"), "before\n", "utf8");
  spawnSync("git", ["-C", root, "add", "-A"], { encoding: "utf8" });
  spawnSync("git", ["-C", root, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"], { encoding: "utf8" });
  const routine = llmProbeRoutine({ name: "semantic-dedup-scan", trigger: "interval:1440m", probe: "semantic-dedup-scan", dispatch: null }, {
    root, pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000,
    probeArgv: () => fakeProbeArgv({ findings: [FINDING], shards: 2 }),
    // 假探针「违约」：spawn 期间改一个 tracked 文件（真实探针若越权写就是这个形状）。
    spawnFn: async (argv, opts) => {
      fs.writeFileSync(path.join(root, "tracked.txt"), "changed by a rogue probe\n", "utf8");
      const { runAsync } = await import("../scripts/driver-runtime.ts");
      return runAsync(argv, opts);
    },
  });
  const facts = await routine.run({ halted: false });
  assert.equal(facts[0].state, "failed");
  assert.match(facts[0].reason, /violated FILE-ONLY/);
  assert.deepEqual(facts[0].value.writeViolations, ["tracked.txt"]);
  assert.equal(readCarrier(root).length, 0, "⛔ a rogue probe's output must not be recorded");
  assert.deepEqual(readLastRunMap(path.join(root, ".quay", path.basename(ROUTINE_LAST_RUN_REL))), {},
    "⛔ a rejected run must not consume the interval window");
});

test("llmProbeRoutine — halted / missing probe spec / unparseable output each land on their own state", async () => {  const root = makeWorkspace({ config: CONFIG_WITH_ROUTINE });
  const base = { root, pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000 };
  const decl = { name: "semantic-dedup-scan", trigger: "interval:1440m", probe: "semantic-dedup-scan", dispatch: null };

  // halted ⇒ no spawn (halt gates the spawn, not the routine track)
  let spawns = 0;
  const halted = await llmProbeRoutine(decl, { ...base, probeArgv: () => fakeProbeArgv({ findings: [] }), spawnFn: async () => { spawns += 1; return { status: 0, stdout: "", stderr: "", error: null }; } }).run({ halted: true });
  assert.equal(halted[0].state, "not-evaluated");
  assert.match(halted[0].reason, /halted/);
  assert.equal(spawns, 0);
  assert.equal(readCarrier(root).length, 0, "⛔ halted observation must not record a fake result");
  // `triggerState` is the STRUCTURED half: "was due but did not spawn" is `blocked`, ⛔ not `not-due`
  // (the durable window is a different cause) and ⛔ not `fired`. Consumers read this, never the reason.
  assert.equal(halted[0].value.triggerState, "blocked");
  assert.equal(halted[0].value.intervalMinutes, 1440);

  // …and the durable-window arm says `not-due`, its OWN value (last-run pre-seeded ⇒ no spawn).
  const freshLastRun = path.join(root, ".quay", "routine-last-run.json");
  fs.mkdirSync(path.dirname(freshLastRun), { recursive: true });
  fs.writeFileSync(freshLastRun, JSON.stringify({ "semantic-dedup-scan": Date.now() }), "utf8");
  const notDue = await llmProbeRoutine(decl, { ...base, lastRunPath: freshLastRun, probeArgv: () => fakeProbeArgv({ findings: [] }), spawnFn: async () => { spawns += 1; return { status: 0, stdout: "", stderr: "", error: null }; } }).run({ halted: false });
  assert.equal(notDue[0].value.triggerState, "not-due");
  assert.equal(notDue[0].value.fired, false);
  assert.equal(spawns, 0, "a not-due routine must not spawn");
  fs.rmSync(freshLastRun);

  // missing probe spec ⇒ not-evaluated (⛔ never "found nothing")
  const missing = await llmProbeRoutine({ ...decl, probe: "does-not-exist" }, { ...base }).run({ halted: false });
  assert.equal(missing[0].state, "not-evaluated");
  assert.match(missing[0].reason, /probe spec unreadable/);

  // unparseable output ⇒ failed, nothing recorded
  const junk = await llmProbeRoutine(decl, { ...base, probeArgv: () => fakeProbeArgv("nope"), spawnFn: async () => ({ status: 0, stdout: "duplication: true", stderr: "", error: null }) }).run({ halted: false });
  assert.equal(junk[0].state, "failed");
  assert.match(junk[0].reason, /unparseable/);
  assert.equal(readCarrier(root).length, 0, "⛔ a boolean answer is not a finding");

  // non-git workspace ⇒ the FILE-ONLY guard cannot read the tree ⇒ not-evaluated (⛔ not "clean")
  const nogit = makeTmpDir("probe-nogit-");
  fs.mkdirSync(path.join(nogit, "plugin", "probes"), { recursive: true });
  fs.writeFileSync(path.join(nogit, "plugin", "probes", "semantic-dedup-scan.md"), "---\ninstrument: none\n---\nbody\n", "utf8");
  const guarded = await llmProbeRoutine(decl, { ...base, root: nogit, pluginRoot: path.join(nogit, "plugin"), probeArgv: () => fakeProbeArgv({ findings: [FINDING] }) }).run({ halted: false });
  assert.equal(guarded[0].state, "not-evaluated");
  assert.match(guarded[0].reason, /FILE-ONLY guard could not read the tree/);
  assert.equal(readCarrier(nogit).length, 0);
});

// ── (d2) THE TYPED OUTCOME CONTRACT, producer half (gap-discovery-report-typed-outcome-classification) ─
//
// The producers stamp `fact.value.outcome` from ONE declaration (`driver-runtime.ts` FACT_OUTCOMES); the
// report's classifier READS that word. This test drives the REAL producer through the REAL driver seams
// and feeds its Facts to the REAL classifier — so the two halves are checked against each other, ⛔ not
// against a hand-written fixture that could drift from what the producer actually writes.

test("CONTRACT — every produced Fact carries a member of FACT_OUTCOMES, and the report reads the SAME word", async () => {
  const root = makeWorkspace({ config: CONFIG_WITH_ROUTINE });
  const base = { root, pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000, filingEnabled: false };
  const decl = { name: "semantic-dedup-scan", trigger: "interval:1440m", probe: "semantic-dedup-scan", dispatch: null };
  const lastRun = path.join(root, ".quay", path.basename(ROUTINE_LAST_RUN_REL));

  // The report's own reading of one produced Fact — the SAME function its CLI calls.
  const read = (facts) => classifyRoundFact(facts[0], {}, decl.name);

  // (1) RAN WITH FINDINGS vs (2) RAN EMPTY — the producer's state is `verified` in BOTH; only the
  //     outcome word separates them (⛔ an empty success may not collapse into a refusal, or vice versa).
  const withFindings = await llmProbeRoutine(decl, { ...base, probeArgv: () => fakeProbeArgv({ findings: [FINDING], shards: 1 }) }).run({ halted: false });
  assert.ok(isFactOutcome(withFindings[0].value.outcome), `a produced Fact must carry a contract outcome, got ${JSON.stringify(withFindings[0].value.outcome)}`);
  assert.equal(withFindings[0].value.outcome, "ran-with-clusters");
  assert.equal(read(withFindings).cls, "ran-with-clusters");
  assert.equal(read(withFindings).source, "typed-outcome");

  fs.rmSync(lastRun, { force: true }); // the durable window would otherwise make run (2) `not-due`
  const empty = await llmProbeRoutine(decl, { ...base, probeArgv: () => fakeProbeArgv({ findings: [], shards: 1 }) }).run({ halted: false });
  assert.equal(empty[0].state, "verified", "premise: both runs succeeded");
  assert.equal(empty[0].value.outcome, "ran-empty");
  assert.equal(read(empty).cls, "ran-empty");
  assert.notEqual(empty[0].value.outcome, withFindings[0].value.outcome, "a zero-finding success is a DIFFERENT word than a success with findings");

  // (3) NOT DUE — the schedule declined. Pre-seed the durable last-run so the producer's own window fires.
  fs.writeFileSync(lastRun, JSON.stringify({ "semantic-dedup-scan": Date.now() }), "utf8");
  const notDue = await llmProbeRoutine(decl, { ...base, probeArgv: () => fakeProbeArgv({ findings: [] }) }).run({ halted: false });
  assert.equal(notDue[0].value.outcome, "not-due");
  assert.equal(read(notDue).cls, "not-due");
  assert.equal(notDue[0].state, "not-evaluated", "`not-due` is still not-evaluated — the two fields answer different questions");
  fs.rmSync(lastRun, { force: true });

  // (4) FAILED — the probe's output could not be read. `state:"failed"` alone cannot tell this from the
  //     not-evaluated paths above; the outcome word can.
  const failed = await llmProbeRoutine(decl, { ...base, probeArgv: () => fakeProbeArgv("nope"), spawnFn: async () => ({ status: 0, stdout: "duplication: true", stderr: "", error: null }) }).run({ halted: false });
  assert.equal(failed[0].value.outcome, "failed");
  assert.equal(read(failed).cls, "failed");
  assert.notEqual(read(failed).cls, read(empty).cls, "a failed round must NOT read as an empty success");

  // (5) BLOCKED (halt) — the producer cannot say what the scan would have found, so it says `unknown`
  //     rather than borrowing one of the five. ⛔ It is not `failed` (nothing tried and failed) and ⛔ it
  //     is not `ran-empty`.
  const halted = await llmProbeRoutine(decl, { ...base, probeArgv: () => fakeProbeArgv({ findings: [] }), spawnFn: async () => { throw new Error("must not spawn"); } }).run({ halted: true });
  assert.equal(halted[0].value.outcome, "unknown");
  assert.equal(read(halted).cls, notEvaluated("fact-outcome-unknown"));

  // (6) `disabled` is a contract member the probe track itself never produces (a disabled probe
  //     declaration is not assembled at all) — the DRIVER stamps it on its own kill-switch Facts.
  //     ⛔ It must still be in the shared vocabulary, or the reader could not name it.
  assert.ok(isFactOutcome("disabled"));
  for (const f of [...withFindings, ...empty, ...notDue, ...failed, ...halted]) {
    assert.ok(FACT_OUTCOMES.includes(f.value.outcome), `${f.value.outcome} must be in the SHARED vocabulary`);
  }
});


// ── (e) driver wiring end-to-end (fake probe runner — ⛔ no LLM is spawned) ─────────────────────

test("quality-gate-driver --once runs the config-declared probe routine and appends to the carrier", (t) => {
  const root = makeWorkspace({ config: CONFIG_WITH_ROUTINE });
  const stateDir = makeTmpDir("probe-state-");
  const roundLog = path.join(root, ".quay", "quality-round.jsonl");
  const probeScript = path.join(stateDir, "fake-probe.mjs");
  fs.writeFileSync(probeScript, `process.stdout.write(${JSON.stringify(JSON.stringify({ findings: [{ id: "dup1", kind: "same-symbol-multi-file", symbols: ["findRepoRoot"], files: ["plugin/scripts/a.ts:1", "plugin/scripts/b.ts:2"], verdict: "real-duplication", rationale: "same body", suggestedAction: "extract" }], shards: 5, inventory: { plugin_scripts: 3, package_src: 2, candidate_clusters: 1 } }))});`, "utf8");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // 其余四条例程喂假命令（与 quality-gate-driver.test.mjs 同法），使这条用例只测 probe 接线。
  const fake = (name, body) => { const p = path.join(stateDir, name); fs.writeFileSync(p, body, "utf8"); return p; };
  const planCmd = fake("plan.js", `process.stdout.write(JSON.stringify({triggers:{fired:false,reasons:[],poolCount:0,oldestUnreviewedAgeMs:0,roundsSinceLastJudge:0},pool:[],tasks:[],lastJudgeState:{status:"ok"}}));`);
  const judgmentCmd = fake("judgment.js", `process.stdout.write(JSON.stringify({mode:"judgment-consumer-audit",judgments_total:1,wired:1,unfinished:[],drift:false}));`);
  const packagingCmd = fake("packaging.js", `process.stdout.write(JSON.stringify({mode:"packaging-hygiene-audit",configKeys:{keysTotal:0,noConsumerToWire:[],state:"verified"},shippedEntries:{state:"verified",violations:[],reason:null},drift:[]}));`);
  const identityCmd = fake("identity.js", `process.stdout.write(JSON.stringify({mode:"identity-replication",rows:[],literalReplication:[],judgmentRewrites:[]}));`);
  const lineageCmd = fake("lineage.js", `process.stdout.write(JSON.stringify({mode:"guard-lineage",guards:[]}));`);
  const r = spawnSync(process.execPath, [
    "--experimental-strip-types", DRIVER, "--root", root, "--once", "--round-log", roundLog,
    "--probe-state-dir", stateDir,
    "--probe-runner-cmd", `${process.execPath} ${probeScript}`,
    "--plan-cmd", `node ${planCmd}`, "--judgment-cmd", `node ${judgmentCmd}`,
    "--packaging-check-cmd", `node ${packagingCmd}`,
    "--identity-cmd", `node ${identityCmd}`, "--lineage-cmd", `node ${lineageCmd}`,
  ], {
    encoding: "utf8",
    timeout: 120_000,
    // 宿主无关的负控制（gap-arch-cycle-report-never-evaluated-aggregate-and-stale-artifacts）：
    // archguard 的 CLI 解析现在还会查【已安装的 archguard 插件运行时】，所以在装了它的宿主上
    // 默认装配的 architecture-analysis 例程会真的跑起来（并吃同一个 --probe-runner-cmd 假探针 ⇒
    // 第二条 finding）。本用例测的是 probe 轨道的接线，不是宿主装了什么 ⇒ 把 CLI 解析缝钉成
    // 「不存在」，让该例程保持 not-evaluated（与下面「空 fixture root 无 archguard」的注释一致）。
    env: { ...process.env, ARCHGUARD_RUNNER_CLI: path.join(stateDir, "no-such-archguard-cli.js") },
  });
  assert.equal(r.status, 0, `driver --once should exit 0 (stderr: ${r.stderr})`);
  const rec = JSON.parse(fs.readFileSync(roundLog, "utf8").split("\n").filter((l) => l.trim())[0]);
  const probeFacts = rec.facts.filter((f) => f.name === "semantic-dedup-scan");
  assert.equal(probeFacts.length, 1, `the declared probe routine must be in the routine table (facts: ${rec.facts.map((f) => f.name).join(",")})`);
  assert.equal(probeFacts[0].state, "verified", probeFacts[0].reason);
  assert.equal(probeFacts[0].value.shards, 5);
  // THE SCHEDULE IDENTITY IS ON THE FACT (gap-architecture-analysis-effective-schedule-contract): the
  // runtime record must be able to say which declaration was in force, who drove it, and why it ran —
  // without a reader inferring any of it from prose (硬规则 3b). `declarationSource` is what separates
  // "the workspace declared it" from "the driver's default replaced a rejected declaration".
  assert.equal(probeFacts[0].value.owner, "quality-gate-driver", "the Fact names WHO drove the routine");
  assert.equal(probeFacts[0].value.trigger, "interval:1440m", "the Fact carries the declaration's trigger verbatim");
  assert.equal(probeFacts[0].value.intervalMinutes, 1440, "…and its comparable cadence");
  assert.equal(probeFacts[0].value.declarationSource, "loop.routines", "this fixture's declaration came from the config");
  assert.equal(probeFacts[0].value.triggerState, "fired", "a spawned round says so structurally (⛔ not by matching reason text)");

  const records = readCarrier(root, stateDir);
  assert.equal(records.filter((x) => x.kind === "finding").length, 1,
    "the production call path appends structured findings to the carrier (⛔ not a boolean)");
  assert.deepEqual(records.filter((x) => x.kind === "finding")[0].files, ["plugin/scripts/a.ts:1", "plugin/scripts/b.ts:2"]);
  // 老四条照旧（本任务不改它们的形状）。第五条是 gap-architecture-analysis-probe-not-wired-into-
  // driver-routine-or-init 的**默认装配**例程（空 fixture root 无 archguard ⇒ 一条 not-evaluated 读数）。
  // 第六条是 gap-adr007-half1-selfcheck-probes-archived-and-gate-never-invoked 的**默认装配**例程：
  // `gates.adr` 里带 `enforcement:` 的 ADR 有一个常设调用者（此前 adr-007 门 0 条 GateEvent）。
  // 它同样是 DEFAULT-ON，所以空 fixture root（无 gates.adr）也会出现一行 not-evaluated 读数。
  assert.deepEqual(rec.facts.filter((f) => !f.name.startsWith("semantic-dedup")).map((f) => f.name).sort(),
    ["adr-enforcement-report", "architecture-analysis", "architecture-review", "judgment-consumer-check", "packaging-hygiene", "pool-quality-judge"]);

  // ── the FILING REGRESSION (gap-probe-routine-kernel-plugin-root-not-passed-third-party-host-filing-fails)
  // 本工作区 = 第三方宿主的形状：**没有** `packages/quay-native`。修复前 quality-gate-driver 没把
  // kernelPluginRoot 交给 probe 轨道 ⇒ resolveTaskCliEntry 的两个分支都走不到 ⇒ 一条都不立案，
  // 而上面那条 `state === "verified"` 照旧成立（失败藏在 filing-round.errors 里）。
  // 现在：出厂插件根（本 kernel 的安装位置，含 vendored task CLI）是解析锚点 ⇒ 任务文件真的落盘。
  assert.equal(fs.existsSync(path.join(root, "packages", "quay-native")), false,
    "premise: no source-layout task store — otherwise the FIRST branch masks the defect");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "plugin", "vendor", "quay-native", "dist", "quay-native.js")),
    "premise: the installation-shaped plugin root carries the vendored task CLI (built by scripts/test.sh)");
  assert.equal(probeFacts[0].state, "verified", `filing succeeded ⇒ verified, got ${probeFacts[0].state}: ${probeFacts[0].reason}`);
  const filedIds = probeFacts[0].value.filed;
  assert.equal(filedIds.length, 1, `the accepted finding must be filed through the vendored branch (filed=${JSON.stringify(filedIds)})`);
  assert.ok(fs.existsSync(path.join(root, "tasks", `${filedIds[0]}.md`)),
    "the task file must really land in the workspace's tasks/ (⛔ not just a claimed filing)");
  const filingRound = records.filter((r) => r.kind === "filing-round").at(-1);
  assert.deepEqual(filingRound.errors, [], "no filing error may survive into the round record");
});

// ── (f) the mechanical FILING step (tasks/gap-ac214-fifth-crossing-routine-detects-but-nothing-acts) ─
//
// THE DEFECT THIS PINS: the mechanical channel appended findings to `.quay/routine-findings.jsonl`
// and stopped. 61 finding records / 57 distinct findingIds landed there; `grep -rl <id> tasks/`
// matched ZERO of them ⇒ "the routine is running and has findings" was indistinguishable from "the
// gap is being handled" (硬规则 3b / 硬规则 9). These cases make the filing step takeable-false:
//   (i)   a finding naming an UNREGISTERED producer ⇒ the run is `failed` and NAMES IT (AC5 red side);
//   (ii)  register that producer ⇒ `verified` and the task file exists (AC5 green side);
//   (iii) filing switched off ⇒ NO task at all (AC6's "关掉产出面 ⇒ 不产出" reverse control);
//   (iv)  a `leave` verdict is a MEASUREMENT, not work ⇒ never filed (keeps the track non-noisy);
//   (v)   the selector is PURE — run over the repo's real carrier it writes nothing (AC5's
//         "对生产载体跑一次真实读数" is only a reading if it cannot change the thing it reads).

const FRESHNESS_FINDING = {
  id: "freshness-goal-009-ac-207",
  kind: "stale-subject",
  symbols: ["coldstart-face"],
  files: ["plugin/freshness-producers.json:32", ".quay/productization-verification.jsonl:166"],
  verdict: "act-now",
  rationale: "delivery-face evidence for AC-207 is d=192 commits behind the develop tip — the window closes mid-flight",
  suggestedAction: "re-run coldstart-face on hosts B C",
  producer: "coldstart-face",
};

/** 工作区：一条声明了产出者登记面的 probe 例程 + 空的 `tasks/` 板 + git 仓库。 */
function makeFilingWorkspace({ registeredProducers = [], finding = FRESHNESS_FINDING, declareRegistry = true } = {}) {
  const root = makeTmpDir("probe-filing-");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "probes"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), [
    "loop:", "  routines:", "    - name: freshness-refresh", "      trigger: interval:120m",
    "      probe: freshness-refresh", "",
  ].join("\n"), "utf8");
  const routing = declareRegistry ? "output_routing:\n  stale-subject: milestone-candidate\n  producers_file: plugin/freshness-producers.json\n" : "output_routing:\n  stale-subject: milestone-candidate\n";
  fs.writeFileSync(path.join(root, "plugin", "probes", "freshness-refresh.md"),
    `---\ninstrument: none\nfallback: none\n${routing}---\nReport stale subjects.\n`, "utf8");
  fs.writeFileSync(path.join(root, "plugin", "freshness-producers.json"),
    JSON.stringify({ producers: registeredProducers.map((id) => ({ id, subjects: [] })) }), "utf8");
  spawnSync("git", ["-C", root, "init", "-q"], { encoding: "utf8" });
  return root;
}

/** 跑一次例程（假探针 = 直接打印 finding JSON，⛔ 不 spawn LLM），并捕获它请求立的任务。 */
async function runFilingRoutine(root, finding, extra = {}) {
  const written = [];
  const routine = llmProbeRoutine(
    { name: "freshness-refresh", trigger: "interval:120m", probe: "freshness-refresh", dispatch: null },
    {
      root, pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000,
      probeArgv: () => fakeProbeArgv({ findings: [finding], shards: 1 }),
      fileTaskFn: async (taskId, title, body) => { written.push({ taskId, title, body }); return { ok: true, reason: `filed as ${taskId}` }; },
      ...extra,
    },
  );
  const facts = await routine.run({ halted: false });
  return { facts, written };
}

/** 给工作区装一份 `drivers.yml` 的 `routine_quota` 段（K / 全局天花板 / 窗口宽度的**声明式真相源**）。
 *  ⛔ 让 `llmProbeRoutine` 的真实生产路径（routineK / routineGlobalCeiling / routineWindowMs）能读到。
 *  `windowMs` 不给 ⇒ 不写 `window_ms` 行（⇒ 走缺省，用于「缺省 vs 显式」的对照臂）。 */
function seedRoutineQuota(root, { globalCeiling, defaultK = 3, windowMs } = {}) {
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  const lines = ["routine_quota:", `  default_k: ${defaultK}`, `  global_ceiling: ${globalCeiling}`];
  if (windowMs !== undefined) lines.push(`  window_ms: ${windowMs}`);
  lines.push("");
  fs.writeFileSync(path.join(root, "plugin", "scripts", "drivers.yml"), lines.join("\n"), "utf8");
}

/** 预填载体里的 `filing-round` 记录（rate 窗口的唯一读数来源）。每条 = 一个 routine 本轮立案 N 条；
 *  ⛔ 形状必须与生产者（probe-routine.ts 的 filing-round）一致，否则这条夹具只测了它自己。 */
function seedCarrierFilings(root, atIso, spec) {
  const p = path.join(root, ".quay", path.basename(ROUTINE_FINDINGS_REL));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const lines = spec.map((s) => JSON.stringify({
    ts: atIso, kind: "filing-round", routine: s.routine, probe: s.routine, runId: `${s.routine}-seed`,
    evaluated: true, candidates: s.filed,
    filed: Array.from({ length: s.filed }, (_, i) => `${s.routine}-seed-${i}`),
    escalated: [], rejected: [], errors: [],
  }));
  fs.writeFileSync(p, lines.join("\n") + "\n", "utf8");
  return p;
}

/** 本任务（gap-routine-quota-consumer-convergence）的夹具：两个不同 routine 各立案 2 条（合计 4），
 *  **每个 routine 自己的窗口 = 2 < K = 3**（远未满），但合计触及 `global_ceiling`。 */
const QUOTA_NOW = Date.parse("2026-10-09T12:00:00Z");
function makeGlobalCeilingWorkspace(globalCeiling) {
  const root = makeFilingWorkspace({ registeredProducers: [FRESHNESS_FINDING.producer] });
  seedRoutineQuota(root, { globalCeiling });
  seedCarrierFilings(root, new Date(QUOTA_NOW - 3_600_000).toISOString(), [
    { routine: "freshness-refresh", filed: 2 },   // 本 routine：2（< K=3）
    { routine: "semantic-dedup-scan", filed: 2 }, // 另一个 routine：2
  ]);
  return root;
}

test("FILING AC5 (red side) — a finding naming an UNREGISTERED producer fails the run and NAMES it", async () => {
  const root = makeFilingWorkspace({ registeredProducers: ["upgrade-face"] });
  const { facts, written } = await runFilingRoutine(root, FRESHNESS_FINDING);
  assert.equal(facts[0].state, "failed", "an unregistered producer is a probe-integrity failure, not a routine no-op");
  assert.match(facts[0].reason, /UNREGISTERED producer/);
  assert.match(facts[0].reason, /freshness-goal-009-ac-207/, "⛔ 逐条指名：the finding id must appear");
  assert.match(facts[0].reason, /coldstart-face/, "⛔ 逐条指名：the offending producer must appear");
  assert.equal(written.length, 0, "⛔ a phantom producer must never reach the board");
  // and the disposition is recorded on the carrier (⛔ not silently dropped — 硬规则 3)
  const round = readCarrier(root).find((r) => r.kind === "filing-round");
  assert.ok(round, "the filing round must leave a record");
  assert.equal(round.filed.length, 0);
  assert.equal(round.rejected[0].gate, "producer");
  assert.match(round.rejected[0].reason, /not registered/);
});

test("FILING AC5 (green side) — register the producer and the SAME finding files a task, verbatim", async () => {
  const root = makeFilingWorkspace({ registeredProducers: ["coldstart-face", "upgrade-face"] });
  const { facts, written } = await runFilingRoutine(root, FRESHNESS_FINDING);
  assert.equal(facts[0].state, "verified", facts[0].reason);
  assert.equal(written.length, 1, "the registered finding must be filed");
  assert.equal(facts[0].value.filed.length, 1);
  // AC6: the task's `## Finding` corresponds VERBATIM to the routine finding.
  assert.ok(written[0].body.includes(FRESHNESS_FINDING.rationale), "the task body must quote the finding's rationale verbatim");
  assert.ok(written[0].body.includes("coldstart-face"), "the named producer must survive into the task");
  assert.ok(written[0].body.includes("freshness-goal-009-ac-207"), "the finding id must survive into the task");
  assert.match(written[0].taskId, /^gap-routine-freshness-refresh-/);
  const round = readCarrier(root).find((r) => r.kind === "filing-round");
  assert.deepEqual(round.filed, [written[0].taskId]);
});

test("FILING FAILURE — an unresolvable task store is its OWN state, not `verified` (硬规则 3b)", async () => {
  // 缺口现场（plantuml-js，quay 0.22.0）：立案返回 `task store CLI unresolved`，filed=0，而 fact 仍是
  // verified——失败只活在 filing-round.errors 里。本用例即红侧的反面：同一读数必须让 fact 不再是 verified。
  const root = makeFilingWorkspace({ registeredProducers: ["coldstart-face"] });
  const routine = llmProbeRoutine(
    { name: "freshness-refresh", trigger: "interval:120m", probe: "freshness-refresh", dispatch: null },
    {
      root, pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000,
      probeArgv: () => fakeProbeArgv({ findings: [FRESHNESS_FINDING], shards: 1 }),
      // ⛔ 不给 kernelPluginRoot、也不注入 fileTaskFn：临时工作区没有 packages/quay-native ⇒
      //    resolveTaskCliEntry 两支都走不到（这正是第三方宿主缺 kernelPluginRoot 时的形状）。
    },
  );
  const facts = await routine.run({ halted: false });
  assert.equal(facts[0].state, "failed", `filed=0 + errors ⇒ NOT verified, got ${facts[0].state}: ${facts[0].reason}`);
  assert.match(facts[0].reason, /FILING FAILED/);
  assert.match(facts[0].reason, /unresolved/, "the reason must name the actual cause, not just say 'failed'");
  assert.deepEqual(facts[0].value.filed, []);
  assert.ok(facts[0].value.filingErrors.length > 0, "the error list must be visible on the Fact, not only in the carrier");
  const round = readCarrier(root).find((r) => r.kind === "filing-round");
  assert.deepEqual(round.filed, []);
  assert.match(round.errors[0], /unresolved/);
});

test("FILING AC6 reverse control — with filing switched off the SAME finding produces NO task", async () => {
  const on = makeFilingWorkspace({ registeredProducers: ["coldstart-face"] });
  const a = await runFilingRoutine(on, FRESHNESS_FINDING);
  assert.equal(a.written.length, 1, "control baseline: it DOES file when enabled");
  const off = makeFilingWorkspace({ registeredProducers: ["coldstart-face"] });
  const b = await runFilingRoutine(off, FRESHNESS_FINDING, { filingEnabled: false });
  assert.equal(b.written.length, 0, "⛔ 关掉产出面 ⇒ 不产出（区分「立案步在工作」与「恒有输出」）");
  const round = readCarrier(off).find((r) => r.kind === "filing-round");
  assert.equal(round.evaluated, false, "the round must record that it did not evaluate");
  assert.deepEqual(round.filed, []);
  assert.equal(readCarrier(on).filter((r) => r.kind === "finding").length, 1, "the scan itself still ran (only filing was off)");
});

test("FILING — a `leave` verdict is a measurement, not work ⇒ never filed (the track must not become noise)", async () => {
  const root = makeFilingWorkspace({ registeredProducers: ["coldstart-face"] });
  const { facts, written } = await runFilingRoutine(root, { ...FRESHNESS_FINDING, id: "dupe", suggestedAction: "leave", producer: null });
  assert.equal(facts[0].state, "verified", facts[0].reason);
  assert.equal(written.length, 0, "⛔ `leave` findings must not become tasks");
  const round = readCarrier(root).find((r) => r.kind === "filing-round");
  assert.equal(round.rejected[0].gate, "action");
});

test("FILING — a registry DECLARED but unreadable fails closed (⛔ 读不懂 ≠ 没有未登记的)", async () => {
  const root = makeFilingWorkspace({ registeredProducers: ["coldstart-face"] });
  fs.rmSync(path.join(root, "plugin", "freshness-producers.json")); // declared, but gone
  const { facts, written } = await runFilingRoutine(root, FRESHNESS_FINDING);
  assert.equal(facts[0].state, "failed");
  assert.match(facts[0].reason, /registry declared but unreadable/);
  assert.equal(written.length, 0);
  assert.equal(readCarrier(root).filter((r) => r.kind === "filing-round").length, 0,
    "⛔ fail-closed BEFORE the filing round: no half-disposition record");
});

test("FILING — with NO registry declared the producer gate does not apply (generic across routines)", async () => {
  const root = makeFilingWorkspace({ declareRegistry: false });
  const { facts, written } = await runFilingRoutine(root, { ...FRESHNESS_FINDING, producer: "who-knows" });
  assert.equal(facts[0].state, "verified", facts[0].reason);
  assert.equal(written.length, 1, "a routine that declares no producer registry is unaffected by the gate");
});

// ── FILING QUOTA (gap-routine-quota-consumer-convergence) — the REAL global ceiling, on the REAL
//    call chain (llmProbeRoutine → selectFilings → routineQuotaDecision → gateFinding).
//
// THE DEFECT this closes (人裁定③): per-routine K × R routines had NO combined ceiling ⇒ automated
// filing could grow without bound. The previous task landed the config面 + the pure Policy function,
// but pinned `globalCeiling: Infinity` so that step changed nothing; THIS task makes the finite
// ceiling from drivers.yml actually reach the two production call sites.
//
// ⛔ These two arms are a POSITIVE/NEGATIVE CONTROL pair on the SAME input: identical workspace,
// identical carrier, identical finding — only `global_ceiling` moves (4 vs 100). If the reject arm
// stayed red with the ceiling raised, the red would be a gate stuck red, not a gate working.
test("FILING QUOTA AC3 — 合计触及 global_ceiling ⇒ 第三个候选被 `global-rate:` 拒绝（即便本 routine 远未满）", async () => {
  const root = makeGlobalCeilingWorkspace(4);
  const carrier = path.join(root, ".quay", path.basename(ROUTINE_FINDINGS_REL));
  // 夹具自检：配置真的读出来了、两个窗口计数真的各就各位（⛔ 不靠猜测，硬规则 4c：落笔当轮取真实读数）。
  assert.equal(routineGlobalCeiling(root), 4, "drivers.yml 的 global_ceiling:4 必须被读到");
  assert.equal(routineK(root, "freshness-refresh"), 3, "本 routine 的 K = min(default_k=3, ceiling=4) = 3");
  assert.equal(countRecentFilings(carrier, QUOTA_NOW, FILING_WINDOW_MS, "freshness-refresh"), 2, "本 routine 窗口 2 < K");
  assert.equal(countRecentFilings(carrier, QUOTA_NOW, FILING_WINDOW_MS, null), 4, "全局窗口合计 4 ≥ ceiling");

  const { facts, written } = await runFilingRoutine(root, FRESHNESS_FINDING, { now: () => QUOTA_NOW });
  assert.equal(facts[0].state, "verified", facts[0].reason);
  assert.equal(written.length, 0, "第三个候选必须被【全局】天花板拒绝（⛔ 不是 per-routine——本例程只用了 2/3）");
  const round = readCarrier(root).filter((r) => r.kind === "filing-round").at(-1);
  assert.equal(round.filed.length, 0);
  assert.equal(round.rejected[0].gate, "quality-dedup-rate");
  assert.match(round.rejected[0].reason, /global-rate:/,
    "拒绝理由必须读作 global-rate:，⛔ 不得与 per-routine 的 rate: 同形（硬规则 3：两种拒绝不同形）");
});

test("FILING QUOTA AC4 — 正反对照：同一夹具把 global_ceiling 调大到不会被触及 ⇒ 第三个候选被接受", async () => {
  const root = makeGlobalCeilingWorkspace(100); // 唯一变化：天花板 4 → 100
  const carrier = path.join(root, ".quay", path.basename(ROUTINE_FINDINGS_REL));
  assert.equal(routineGlobalCeiling(root), 100);
  assert.equal(countRecentFilings(carrier, QUOTA_NOW, FILING_WINDOW_MS, null), 4, "输入（载体）与 AC3 臂逐字相同");

  const { facts, written } = await runFilingRoutine(root, FRESHNESS_FINDING, { now: () => QUOTA_NOW });
  assert.equal(facts[0].state, "verified", facts[0].reason);
  assert.equal(written.length, 1, "天花板放宽后，同一输入必须被接受——证明 AC3 的红不是闸恒红（硬规则 4 取假）");
  const round = readCarrier(root).filter((r) => r.kind === "filing-round").at(-1);
  assert.equal(round.filed.length, 1);
});

// ── FILING WINDOW (gap-routine-quota-window-ms-parsed-but-inert) — `routine_quota.window_ms` is a
//    DECLARED knob that was parsed and then read by nobody: both filing paths counted the window with
//    the constant `FILING_WINDOW_MS`, so editing `window_ms` silently did nothing (硬规则 3b / 规则 9:
//    a knob that cannot change an outcome is indistinguishable from no knob).
//
// The fixture is the same record under TWO window widths — the ONLY moving part is `window_ms`:
//   narrow (window_ms: 3600000 = 1h)  ⇒ the 2h-old filing-round is OUTSIDE the window ⇒ not counted;
//   default (window_ms absent ⇒ 24h)  ⇒ the SAME record is INSIDE the window ⇒ counted.
// Both arms are asserted on the REAL call chain (llmProbeRoutine → selectFilings → countRecentFilings),
// and the per-routine (`rate:`) and global (`global-rate:`) readings are exercised separately so the
// test pins BOTH call sites the task names (probe-routine.ts's two countRecentFilings reads).
/** 本任务夹具：载体里一条 **2 小时前** 的 `filing-round`（1h 窗外、24h 窗内），配置窗口宽度可切。
 *  ⛔ 唯一变化点是 `window_ms`（及其它配额字段按臂设定），记录逐字相同。 */
function makeWindowWorkspace({ windowMs, defaultK, globalCeiling }) {
  const root = makeFilingWorkspace({ registeredProducers: [FRESHNESS_FINDING.producer] });
  seedRoutineQuota(root, { globalCeiling, defaultK, windowMs });
  seedCarrierFilings(root, new Date(QUOTA_NOW - 7_200_000).toISOString(), [
    { routine: "freshness-refresh", filed: 1 }, // 2h 前 —— 1h 窗外、24h 窗内
  ]);
  return root;
}

test("FILING WINDOW AC1(a) — per-routine 读数：window_ms:3600000 让 2h 前的记录不占 K（缺省 24h 则占）", async () => {
  // 臂①（窄窗 1h）：K=1，2h 前的记录在窗外 ⇒ recentBase=0 < K ⇒ 接受。
  const narrow = makeWindowWorkspace({ windowMs: 3_600_000, defaultK: 1, globalCeiling: 10 });
  const narrowCarrier = path.join(narrow, ".quay", path.basename(ROUTINE_FINDINGS_REL));
  // 夹具自检（硬规则 4c）：配置读出的窗口真是 1h，且同一记录在两种窗宽下计数翻转（⛔ 不靠猜测）。
  assert.equal(routineWindowMs(narrow), 3_600_000, "drivers.yml 的 window_ms:3600000 必须被读到");
  assert.equal(countRecentFilings(narrowCarrier, QUOTA_NOW, routineWindowMs(narrow), "freshness-refresh"), 0,
    "1h 窗：2h 前的记录不计数");
  assert.equal(countRecentFilings(narrowCarrier, QUOTA_NOW, FILING_WINDOW_MS, "freshness-refresh"), 1,
    "缺省 24h 窗：同一条记录被计数（同一输入，唯一变化是窗宽）");
  const rNarrow = await runFilingRoutine(narrow, FRESHNESS_FINDING, { now: () => QUOTA_NOW });
  assert.equal(rNarrow.written.length, 1, "1h 窗下 2h 前的记录不占 K ⇒ 本条必须被接受");

  // 臂②（对照，缺省 24h）：唯一变化是不写 window_ms ⇒ 旧记录占满 K=1 ⇒ `rate:` 拒。
  const wide = makeWindowWorkspace({ defaultK: 1, globalCeiling: 10 });
  const wideCarrier = path.join(wide, ".quay", path.basename(ROUTINE_FINDINGS_REL));
  assert.equal(routineWindowMs(wide), FILING_WINDOW_MS, "缺省 ⇒ 等于旧常量 FILING_WINDOW_MS（迁移兼容）");
  assert.equal(countRecentFilings(wideCarrier, QUOTA_NOW, routineWindowMs(wide), "freshness-refresh"), 1,
    "缺省窗：记录被计数");
  const rWide = await runFilingRoutine(wide, FRESHNESS_FINDING, { now: () => QUOTA_NOW });
  assert.equal(rWide.written.length, 0, "24h 窗下同一记录占满 K=1 ⇒ 本条必须被 rate: 拒绝");
  const wideRound = readCarrier(wide).filter((r) => r.kind === "filing-round").at(-1);
  assert.match(wideRound.rejected[0].reason, /^rate:/,
    "per-routine 拒绝读作 rate:（⛔ 不得与 global-rate: 同形）");
});

test("FILING WINDOW AC1(a) — 全局读数：window_ms:3600000 让 2h 前的记录不占全局天花板（缺省 24h 则占）", async () => {
  // 臂①（窄窗 1h）：K 放宽到 10（让全局先判），globalCeiling=1，2h 前的记录在窗外 ⇒ 全局合计 0 ⇒ 接受。
  const narrow = makeWindowWorkspace({ windowMs: 3_600_000, defaultK: 10, globalCeiling: 1 });
  const narrowCarrier = path.join(narrow, ".quay", path.basename(ROUTINE_FINDINGS_REL));
  assert.equal(routineWindowMs(narrow), 3_600_000);
  assert.equal(countRecentFilings(narrowCarrier, QUOTA_NOW, routineWindowMs(narrow), null), 0,
    "1h 窗：全局合计 0 < ceiling 1");
  const rNarrow = await runFilingRoutine(narrow, FRESHNESS_FINDING, { now: () => QUOTA_NOW });
  assert.equal(rNarrow.written.length, 1, "1h 窗下全局合计 0 < ceiling 1 ⇒ 本条必须被接受");

  // 臂②（对照，缺省 24h）：唯一变化是不写 window_ms ⇒ 全局合计 1 ≥ ceiling 1 ⇒ `global-rate:` 拒。
  const wide = makeWindowWorkspace({ defaultK: 10, globalCeiling: 1 });
  const wideCarrier = path.join(wide, ".quay", path.basename(ROUTINE_FINDINGS_REL));
  assert.equal(countRecentFilings(wideCarrier, QUOTA_NOW, routineWindowMs(wide), null), 1,
    "缺省窗：全局合计 1 ≥ ceiling 1");
  const rWide = await runFilingRoutine(wide, FRESHNESS_FINDING, { now: () => QUOTA_NOW });
  assert.equal(rWide.written.length, 0, "24h 窗下全局合计触及 ceiling ⇒ 本条必须被拒");
  const wideRound = readCarrier(wide).filter((r) => r.kind === "filing-round").at(-1);
  assert.match(wideRound.rejected[0].reason, /^global-rate:/,
    "全局拒绝读作 global-rate:（⛔ 不得与 per-routine 的 rate: 同形）");
});

// ── FILING PRIORITY — the real round, replayed (gap-routine-semantic-dedup-scan-recurring-cluster-
//    starvation; the fix is `recurrenceByKey`/`recurrenceOrder` in routine-file-gate.ts + the order
//    `selectFilings` consumes the rate budget in)
//
// THE DEFECT: the round's rate budget (k=3) was spent in the probe's EMISSION order, which carries no
// value signal. Measured on the carrier's own `filing-round` record below: the three filings went to
// findings the corpus had seen {0, 0, 2} prior rounds, while the rate gate rejected the clusters it had
// been re-reporting for {3, 3, 4} rounds — the throttle bit exactly the work that had proved durable.
//
// This case is a REPLAY of that round, not a fixture narrative: the candidates, the recorded outcome
// and the recurrence reading all come from the repo's TRACKED carrier. It is run TWICE on the SAME
// input — once with the priority withheld (`recurrence: null`) and once with it applied — so the
// difference between the two arms is caused by the priority and nothing else:
//   arm② (withheld)  must reproduce the round's RECORDED outcome, filed set and rejection reasons
//                    alike. That is the self-check on this test: if it ever stops reproducing the
//                    round, the replay is no longer that round and nothing below may be believed.
//   arm① (applied)   must satisfy the invariant arm② violates: no finding rejected by the rate gate
//                    may have been re-reported in MORE rounds than a finding that took one of the
//                    three slots.
test("FILING PRIORITY — replaying the REAL starvation round: withheld ⇒ the recorded outcome, applied ⇒ the recurrence order", () => {
  const carrierPath = path.join(REPO_ROOT, ROUTINE_FINDINGS_REL);
  assert.ok(fs.existsSync(carrierPath), `the repo's own carrier must exist to be read: ${carrierPath}`);
  const RUN = "semantic-dedup-scan-1790118332027"; // the round whose finding filed this task
  const lines = fs.readFileSync(carrierPath, "utf8").split("\n").filter((l) => l.trim());
  const records = lines.map((l) => JSON.parse(l));
  const toFinding = (r) => ({
    id: r.findingId ?? null, kind: r.dupKind ?? null, symbols: r.symbols ?? [], files: r.files ?? [],
    verdict: r.verdict ?? null, rationale: r.rationale ?? "", suggestedAction: r.suggestedAction ?? null,
    producer: r.producer ?? null,
  });

  const recorded = records.find((r) => r.kind === "filing-round" && r.runId === RUN);
  assert.ok(recorded, `the round's own filing-round record must be in the carrier: ${RUN}`);
  const candidates = records.filter((r) => r.kind === "finding" && r.runId === RUN).map(toFinding);
  assert.equal(candidates.length, recorded.candidates, "the round's candidates are exactly its carrier records");

  // ── the replay's inputs, each one DERIVED rather than assumed ──────────────────────────────────
  // (1) The round's records are ONE contiguous block ⇒ "the carrier up to this round" is a real
  //     prefix, and the recurrence reading below is the AS-OF-THAT-ROUND reading (which is what
  //     「re-reported in N rounds」 meant to the decision, and is stable: history is append-only —
  //     rounds that ran LATER are in the carrier too, and using them would re-rank a past decision).
  const own = records.map((r, i) => (r.runId === RUN ? i : -1)).filter((i) => i >= 0);
  assert.ok(own.length > 0, `the round's records must be in the carrier: ${RUN}`);
  assert.equal(own[own.length - 1] - own[0] + 1, own.length,
    "the round's records must form one contiguous block for a prefix reading to mean anything");
  const prefix = path.join(makeTmpDir("sds-replay-prefix-"), "routine-findings.jsonl");
  fs.writeFileSync(prefix, lines.slice(0, own[0]).join("\n") + "\n", "utf8");
  // (2) The board AS OF THAT ROUND: the round logged 0 dedup rejections, so the board contributed
  //     nothing to any of its decisions ⇒ an empty board is the faithful one. Today's board is NOT
  //     (it already holds this round's filings) and would reject candidates that were filed.
  const dedupRejects = (recorded.rejected ?? []).filter((x) => String(x.reason).startsWith("dedup:"));
  assert.equal(dedupRejects.length, 0,
    "this round's decisions saw an empty board — if that ever changes, the replay needs the historical board, not this one");
  // (3) An empty tasks dir: the replay must not collide with the files this round actually filed
  //     (today's tasks/ holds them, which would append the deterministic `-<sha1>` suffix to the ids
  //     and hide whether the FILED SET — the thing under test — really matches the record).
  const tasksDir = makeTmpDir("sds-replay-tasks-");
  const opts = {
    routine: "semantic-dedup-scan", probe: "semantic-dedup-scan", runId: RUN, ts: recorded.ts,
    carrierPath: prefix, carrierRel: ROUTINE_FINDINGS_REL, tasksDir,
    nowMs: Date.parse(recorded.ts), k: 3, registeredProducers: undefined,
  };
  // ⚠️ selectFilings MUTATES the `boardKeys` it is handed (each accepted key is added so a later
  // candidate of the same round dedups against it) — each arm gets its own set, or arm①'s accepts
  // become arm②'s board.
  const withheld = selectFilings(candidates, { ...opts, boardKeys: new Set(), recurrence: null });
  const applied = selectFilings(candidates, { ...opts, boardKeys: new Set() });

  const recurrenceOf = new Map([...recurrenceByKey(prefix)].map(([k, n]) => [k, n]));
  const recurrence = (d) => {
    const f = candidates.find((c) => c.id === d.findingId);
    return recurrenceOf.get(findingKey(routineFindingCandidateText(f))) ?? 0;
  };
  const filed = (ds) => ds.filter((d) => d.accepted);
  const rateRejected = (ds) => ds.filter((d) => !d.accepted && String(d.reason).startsWith("rate:"));

  // ── arm② — WITHHELD: this must BE the round that happened ───────────────────────────────────────
  assert.deepEqual(filed(withheld).map((d) => d.taskId).sort(), [...(recorded.filed ?? [])].sort(),
    "⛔ with the priority withheld the selector must reproduce the round's RECORDED filings — this is the " +
    "self-check that the replay is faithful (candidates, board, rate window, empty tasks dir)");
  const baseReason = (r) => String(r).replace(/ \(subject recurrence: .*\)$/, "");
  assert.deepEqual(
    withheld.filter((d) => !d.accepted).map((d) => `${d.findingId}|${d.gate}|${baseReason(d.reason)}`).sort(),
    (recorded.rejected ?? []).map((x) => `${x.findingId}|${x.gate}|${x.reason}`).sort(),
    "⛔ and reproduce every recorded REJECTION with its reason — a replay that agreed on the filed set but " +
    "not on why the rest were rejected would not be the same decision");

  // the measured starvation, read off the live records rather than hardcoded:
  const minFiledWithheld = Math.min(...filed(withheld).map(recurrence));
  const maxRateRejectedWithheld = Math.max(...rateRejected(withheld).map(recurrence));
  assert.ok(maxRateRejectedWithheld > minFiledWithheld,
    `the round really did starve: it filed down to recurrence ${minFiledWithheld} while rate-rejecting up to ${maxRateRejectedWithheld}`);

  // ── arm① — APPLIED: the same input, the priority the only difference ─────────────────────────────
  const filedApplied = filed(applied).map((d) => d.taskId).sort();
  assert.notDeepEqual(filedApplied, [...(recorded.filed ?? [])].sort(),
    "⛔ WITH the priority the outcome must CHANGE — if it does not, the priority is inert decoration");
  const minFiledApplied = Math.min(...filed(applied).map(recurrence));
  const maxRateRejectedApplied = Math.max(...rateRejected(applied).map(recurrence));
  assert.ok(minFiledApplied >= maxRateRejectedApplied,
    `every rate-rejected candidate must have been re-reported no more often than every filed one ` +
    `(filed down to ${minFiledApplied}, rate-rejected up to ${maxRateRejectedApplied}) — otherwise the ` +
    `budget is still being spent on the wrong candidates`);
  assert.ok(minFiledApplied > minFiledWithheld,
    `the filed floor must rise: withheld ${minFiledWithheld} → applied ${minFiledApplied}`);
  // and the two arms still dispose of EVERY candidate (枚举不布尔 — the priority reorders, ⛔ never drops)
  assert.equal(applied.length, candidates.length);
  assert.equal(withheld.length, candidates.length);
});

test("FILING — the selector is PURE: run over the repo's REAL carrier it writes nothing", async () => {
  // AC5's "对生产载体跑一次真实读数": it is only a READING if running it cannot change what it reads.
  const carrierPath = path.join(REPO_ROOT, ROUTINE_FINDINGS_REL);
  assert.ok(fs.existsSync(carrierPath), `the repo's own carrier must exist to be read: ${carrierPath}`);
  const before = fs.readFileSync(carrierPath);
  const findings = fs.readFileSync(carrierPath, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
    .filter((r) => r.kind === "finding").map((r) => ({
    id: r.findingId ?? null, kind: r.dupKind ?? null, symbols: r.symbols ?? [], files: r.files ?? [],
    verdict: r.verdict ?? null, rationale: r.rationale ?? "", suggestedAction: r.suggestedAction ?? null,
    producer: r.producer ?? null,
  }));
  assert.ok(findings.length > 0, "the production carrier must actually carry findings");
  const dispositions = selectFilings(findings, {
    routine: "PRODUCTION-READING", probe: "PRODUCTION-READING", runId: "production-reading", ts: "1970-01-01T00:00:00Z",
    carrierPath, carrierRel: ROUTINE_FINDINGS_REL, tasksDir: path.join(REPO_ROOT, "tasks"),
    nowMs: Date.now(), k: 3, registeredProducers: undefined, // 本读数统一按「未声明登记面」跑：它测的是枚举完备性与纯度，不是产出者判定
  });
  assert.equal(dispositions.length, findings.length, "⛔ every finding gets a disposition (枚举不布尔)");
  for (const d of dispositions) assert.ok(d.reason.length > 10, `disposition must carry a reason: ${JSON.stringify(d)}`);
  assert.equal(fs.readFileSync(carrierPath).equals(before), true, "⛔ the selector must not touch the carrier it reads");
});

// ── (g) the carrier's landing: append and commit are ONE action (AC7) ────────────────────────────
//
// THE DEFECT: the carrier is git-TRACKED, but `appendRoutineFindings` never committed ⇒ the
// working-tree copy sat dirty until somebody happened to commit it, and any tree-hygiene
// `git checkout` on the shared checkout took the appends back. Measured 2026-09-15: 25 records
// appended 02:17Z–14:36Z were gone by 16:35Z, leaving only HEAD's 54 lines + the last two rounds' 10.
// The case below takes that reading BOTH ways: the old shape really does lose the append, and the
// new shape does not.
test("CARRIER AC7 — an uncommitted append IS lost by a checkout; a committed one is not", async () => {
  const root = makeTmpDir("probe-carrier-");
  const carrierRel = ROUTINE_FINDINGS_REL;
  const carrierAbs = path.join(root, carrierRel);
  const git = (args) => spawnSync("git", ["-C", root, "-c", "user.email=t@t", "-c", "user.name=t", ...args], { encoding: "utf8" });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "probes"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), [
    "loop:", "  routines:", "    - name: freshness-refresh", "      trigger: interval:120m",
    "      probe: freshness-refresh", "",
  ].join("\n"), "utf8");
  fs.writeFileSync(path.join(root, "plugin", "probes", "freshness-refresh.md"),
    "---\ninstrument: none\noutput_routing:\n  producers_file: plugin/freshness-producers.json\n---\nbody\n", "utf8");
  fs.writeFileSync(path.join(root, "plugin", "freshness-producers.json"),
    JSON.stringify({ producers: [{ id: "coldstart-face" }] }), "utf8");
  // The carrier is TRACKED (that is its declared landing — ⛔ NOT gitignored).
  fs.writeFileSync(carrierAbs, "");
  git(["init", "-q"]);
  git(["add", "-A"]);
  git(["commit", "-qm", "baseline"]);
  assert.equal(git(["ls-files", "--error-unmatch", "--", carrierRel]).status, 0, "precondition: the carrier is tracked");

  // (1) NEGATIVE CONTROL — the OLD shape: an append nobody committed is silently lost.
  fs.appendFileSync(carrierAbs, JSON.stringify({ ts: "2026-09-15T02:17:52Z", kind: "finding", findingId: "LOST-1" }) + "\n", "utf8");
  assert.equal(git(["status", "--porcelain", "--", carrierRel]).stdout.trim().startsWith("M"), true, "an uncommitted append really does dirty the shared checkout");
  git(["checkout", "--", carrierRel]);
  assert.equal(fs.readFileSync(carrierAbs, "utf8").trim(), "", "⛔ and a plain checkout takes the append back — this is the measured 2026-09-15 loss");

  // (2) THE FIX — run the routine; the append and its commit are one action.
  const routine = llmProbeRoutine(
    { name: "freshness-refresh", trigger: "interval:120m", probe: "freshness-refresh", dispatch: null },
    {
      root, pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000,
      probeArgv: () => fakeProbeArgv({ findings: [FRESHNESS_FINDING], shards: 1 }),
      fileTaskFn: async (id) => ({ ok: true, reason: `filed as ${id}` }),
    },
  );
  const facts = await routine.run({ halted: false });
  assert.equal(facts[0].value.carrierCommit, "committed", `the round must commit its own append: ${facts[0].value.carrierCommit}`);
  assert.equal(git(["status", "--porcelain", "--", carrierRel]).stdout.trim(), "",
    "⛔ HEAD and the work tree must AGREE after the round — nothing left for a checkout to take back");
  const head = git(["show", `HEAD:${carrierRel}`]).stdout;
  assert.match(head, /freshness-goal-009-ac-207/, "the finding record must be in HEAD, not only on disk");
  assert.match(head, /"kind":"filing-round"/, "the filing round's record must be in HEAD too");
  // and the whole point: the same checkout that destroyed (1) is now a no-op
  git(["checkout", "--", carrierRel]);
  assert.ok(fs.readFileSync(carrierAbs, "utf8").includes("freshness-goal-009-ac-207"),
    "⛔ after the fix the same checkout can no longer destroy the records");
});

test("CARRIER AC7 (5b sibling) — the filed TASK file is committed by the same action, not left dirty", () => {
  // 5b sweep for the AC7 principle: the carrier is not the only thing the routine writes. A filed
  // `tasks/<id>.md` had exactly the same shape — tracked, written by the routine, never committed —
  // so it could be taken back by the same checkout. Fixing only the carrier would leave the sibling.
  const root = makeTmpDir("probe-taskcommit-");
  const git = (args) => spawnSync("git", ["-C", root, "-c", "user.email=t@t", "-c", "user.name=t", ...args], { encoding: "utf8" });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(root, "tasks", "SEED.md"), "---\nid: SEED\nstatus: todo\n---\nbody\n", "utf8");
  git(["init", "-q"]);
  git(["add", "-A"]);
  git(["commit", "-qm", "baseline"]);

  // An UNTRACKED candidate is refused rather than silently half-committed (硬规则 3b).
  fs.writeFileSync(path.join(root, "tasks", "NEW.md"), "body\n", "utf8");
  const refused = commitRoutineWrite(root, path.join("tasks", "NEW.md"), "routine(x): file NEW");
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /untracked/);
  assert.equal(git(["status", "--porcelain", "--", "tasks/NEW.md"]).stdout.trim(), "?? tasks/NEW.md",
    "⛔ a refusal must leave the file exactly as it was (no half-commit)");

  // A written-and-tracked task file IS committed, and HEAD then agrees with the work tree.
  fs.writeFileSync(path.join(root, "tasks", "FRESH-1.md"), "---\nid: FRESH-1\nstatus: todo\n---\n## Finding\nx\n", "utf8");
  git(["add", "--", "tasks/FRESH-1.md"]);
  const ok = commitRoutineWrite(root, path.join("tasks", "FRESH-1.md"), "routine(x): file FRESH-1");
  assert.equal(ok.ok, true, ok.reason);
  assert.match(git(["show", "HEAD:tasks/FRESH-1.md"]).stdout, /FRESH-1/, "the filed task must be in HEAD");
  assert.equal(git(["status", "--porcelain", "--", "tasks/FRESH-1.md"]).stdout.trim(), "",
    "⛔ HEAD and the work tree must agree — nothing left for a checkout to take back");

  // 「已提交」必须与「提交失败」分开（硬规则 3b）。实测 `quay-native task create` 自己就会提交它写的
  // 文件 ⇒ 第二次调用必然走到「nothing to stage」这条路，而那是**成功**，不是失败。
  const again = commitRoutineWrite(root, path.join("tasks", "FRESH-1.md"), "routine(x): file FRESH-1");
  assert.equal(again.ok, true, `already-committed must report ok, got: ${again.reason}`);
  assert.match(again.reason, /already committed/);
});

// ── 例程的提交不依赖宿主是否配过 git 身份（gap-commit-routine-write-no-git-identity-fallback）──────
//
// 实测缺陷（CI run 35065126553，job `test`）：`commitRoutineWrite` 裸跑 `git` ⇒ 在**没有**全局身份的宿主
// 上 `git commit` 报 `Author identity unknown`，append 永远提交不了。本机复现不出来，因为本机恰好配好了
// 身份 —— **「本机全绿」正是这个缺陷最好的伪装**（也正是它只被 CI 抓到的原因）。
//
// 所以这三条用例**自己造宿主环境**（⛔ 不改本进程、⛔ 不动真 config）：子进程 env 里清掉四个 `GIT_*` 身份
// 变量、`GIT_CONFIG_GLOBAL` 指向一个临时配置文件、`GIT_CONFIG_SYSTEM=/dev/null`。
//   · 无身份宿主 = 全局配置只有 `user.useConfigOnly = true`（**关掉自动探测**）
//   · 有身份宿主 = 全局配置带 `user.name`/`user.email`（负控制：⛔ 不许悄悄冒用宿主身份）
//
// ⚠️ 诚实说明：这是**复现失败形态**，不是逐位复刻 runner —— 本机 git 能从 gecos/hostname 自动探测出身份，
//    runner 上探测不出来。`useConfigOnly` 是把「探测不出来」这个**效果**表达出来的配置层开关，它产出的
//    文本与 CI 日志逐字一致（`Author identity unknown` + `*** Please tell me who you are.`）。
// ⚠️ 另一个已知形态（runner 就带这两个变量）：宿主导出**空的** `GIT_AUTHOR_NAME`/`GIT_COMMITTER_NAME` 时报的是
//    `fatal: empty ident name`，**不是**上面那段 —— 单列一条，⛔ 不把两种形态混成一条对照。
/** 子进程脚本：真建一个仓库，先跑**不带身份**的裸 `git commit`（环境对照），再跑 `commitRoutineWrite`。 */
const IDENTITY_CHILD = `
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const [root, modUrl, relR, relN] = process.argv.slice(2);
const SEED = { GIT_AUTHOR_NAME: "seed", GIT_AUTHOR_EMAIL: "seed@example.invalid",
               GIT_COMMITTER_NAME: "seed", GIT_COMMITTER_EMAIL: "seed@example.invalid" };
// 建库自己用 seed 身份（放 env —— 空的 GIT_* 变量会击穿 -c config，见 sha 5b 的教训）；
// 只有对照组那次调用用 process.env 原样，**那正是被测的宿主形态**。
const git = (args, seeded) => spawnSync("git", ["-C", root, ...args],
  { encoding: "utf8", env: seeded ? { ...process.env, ...SEED } : process.env });

fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
// 两个文件都先进库：commitRoutineWrite 的契约要求目标是**已跟踪**的（见 5b sibling 用例）。
fs.writeFileSync(path.join(root, relN), "# N baseline\\n", "utf8");
fs.writeFileSync(path.join(root, relR), "# R baseline\\n", "utf8");
git(["init", "-q"], true);
git(["add", "-A"], true);
const baseline = git(["commit", "-qm", "baseline"], true);

// (1) 环境对照：同一次暂存、同一个文件，**不带身份**的裸 commit —— 修前 commitRoutineWrite 走的正是这一步。
fs.writeFileSync(path.join(root, relN), "# N changed\\n", "utf8");
git(["add", "--", relN], true);
const naive = git(["commit", "--no-verify", "-m", "naive", "--", relN], false);
git(["reset", "--", relN], true);

// (2) 待测：函数自己的提交（一个相对 HEAD 有改动的新文件）。
fs.writeFileSync(path.join(root, relR), "## Finding\\nx\\n", "utf8");
const { commitRoutineWrite } = await import(modUrl);
const commit = commitRoutineWrite(root, relR, "routine(x): file FRESH");
const ident = git(["log", "-1", "--format=%an|%ae|%cn|%ce"], true).stdout.trim();
const show = git(["show", "HEAD:" + relR], true);
const dirty = git(["status", "--porcelain", "--", relR], true).stdout.trim();

console.log(JSON.stringify({
  baselineStatus: baseline.status,
  naiveStatus: naive.status, naiveStderr: String(naive.stderr ?? ""),
  commit, ident, dirty, inHead: show.status === 0 && show.stdout.includes("## Finding"),
}));
`;
const ROUTINE_IDENT = "quay-routine|routine@quay.local|quay-routine|routine@quay.local";

test("CARRIER AC7 (identity) — on a host with NO git identity (CI-shaped) the routine still commits its own write", () => {
  const work = makeTmpDir("probe-gitident-");
  const noIdentity = path.join(work, "global-no-identity.gitconfig");
  const hostIdentity = path.join(work, "global-host-identity.gitconfig");
  // 「探测不出身份」= 全局配置只声明 useConfigOnly（⛔ 没有 user.name/user.email，与 AC 的措辞一致）。
  fs.writeFileSync(noIdentity, "[user]\n\tuseConfigOnly = true\n", "utf8");
  fs.writeFileSync(hostIdentity, "[user]\n\tname = Host User\n\temail = host@example.invalid\n", "utf8");
  const script = path.join(work, "identity-child.mjs");
  fs.writeFileSync(script, IDENTITY_CHILD, "utf8");
  const modUrl = pathToFileURL(path.join(REPO_ROOT, "plugin", "scripts", "probe-routine.ts")).href;

  /** 每个用例一个全新仓库 + 一个全新的、受控的子进程 env（清掉四个 GIT_* 身份变量 = AC 说的「显式清空」）。 */
  const runChild = (extraEnv) => {
    const repo = makeTmpDir("probe-gitident-repo-");
    const env = { ...process.env, GIT_CONFIG_SYSTEM: "/dev/null", ...extraEnv };
    for (const k of ["GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL"]) {
      if (!(k in extraEnv)) delete env[k];
    }
    const r = spawnSync(process.execPath, ["--experimental-strip-types", script, repo, modUrl, "tasks/FRESH.md", "tasks/NAIVE.md"],
      { encoding: "utf8", env });
    assert.equal(r.status, 0, `child must run: ${r.stderr}`);
    return JSON.parse(r.stdout.trim().split("\n").pop());
  };

  // (A) 无身份宿主 —— 复现 CI。对照那一步必须**真的**以 CI 那段文本失败，否则这条用例是空转的。
  const a = runChild({ GIT_CONFIG_GLOBAL: noIdentity });
  assert.equal(a.baselineStatus, 0, "precondition: the child's own baseline commit works (seed identity)");
  assert.notEqual(a.naiveStatus, 0, "precondition: on this host an identity-less commit really does fail");
  assert.match(a.naiveStderr, /Author identity unknown/,
    "⛔ the emulated host must fail with the CI's own text — otherwise this case proves nothing");
  assert.deepEqual(a.commit, { ok: true, reason: "committed" },
    "⛔ the routine must carry its own identity instead of depending on the host");
  assert.equal(a.inHead, true, "the write must really be in HEAD");
  assert.equal(a.dirty, "", "⛔ HEAD and the work tree must agree — nothing left for a checkout to take back");
  assert.equal(a.ident, ROUTINE_IDENT, "the commit must be by the routine identity, not by auto-detection");

  // (B) 宿主导出**空的** GIT_* 身份变量（GH runner 的真实形态）—— 报错文本与 (A) 不同，单列。
  const b = runChild({
    GIT_CONFIG_GLOBAL: noIdentity,
    GIT_AUTHOR_NAME: "", GIT_AUTHOR_EMAIL: "", GIT_COMMITTER_NAME: "", GIT_COMMITTER_EMAIL: "",
  });
  assert.notEqual(b.naiveStatus, 0, "precondition: empty-but-present identity vars also break a naive commit");
  assert.match(b.naiveStderr, /empty ident name/,
    "（这个形态的报错与 CI 那段不同 —— 单列，⛔ 不混为一谈）");
  assert.equal(b.commit.ok, true, `empty-but-present GIT_* vars must not defeat the routine identity: ${b.commit.reason}`);
  assert.equal(b.ident, ROUTINE_IDENT, "the env layer is why this case passes — ⛔ do not 'simplify' it away");

  // (C) 负控制：宿主**自己**配好了身份 ⇒ 裸 commit 本来就会成功，而例程的提交仍必须是例程身份。
  const c = runChild({ GIT_CONFIG_GLOBAL: hostIdentity });
  assert.equal(c.naiveStatus, 0, "precondition: on a host WITH identity a naive commit succeeds (so the next assert is not vacuous)");
  assert.equal(c.commit.ok, true, c.commit.reason);
  assert.equal(c.ident, ROUTINE_IDENT,
    "⛔ the fix must not have introduced a side effect where the routine silently borrows the HOST's identity");
  assert.equal(c.dirty, "", "and the tree is still clean of this file");
});

test("FILING — the filed task must be SHAPE-USABLE: plain `## AC`/`## DoD` and no runtime path in Touches", () => {
  // Both of these were measured defects in the first version, and both make the mechanism's product
  // NOISE rather than work — the exact failure this task exists to end:
  //   (1) `## AC（draft）`: SHAPE_SECTIONS accepts it, but the CHECKBOX gate does not ⇒
  //       `quay task check` reported "AC section has no checkboxes" for all 6 filed tasks, i.e. they
  //       were structurally unable to pass the ready/done gate.
  //   (2) a finding's `files` are OBSERVATION SITES, not write surfaces: `.quay/…` runtime carriers
  //       were being declared in Touches, which is a false declaration (and the repo has measured
  //       that declaring `.quay` runtime artifacts in Touches blocks promotion).
  const body = renderRoutineTaskBody(FRESHNESS_FINDING, {
    routine: "freshness-refresh", probe: "freshness-refresh", runId: "r1",
    carrier: ROUTINE_FINDINGS_REL, ts: "2026-09-15T16:35:29Z", taskId: "gap-routine-x",
  });
  assert.match(body, /^## AC$/m, "⛔ the checkbox gate only sees a PLAIN `## AC` heading");
  assert.match(body, /^## DoD$/m, "⛔ the checkbox gate only sees a PLAIN `## DoD` heading");
  assert.doesNotMatch(body, /## AC（/, "⛔ no `（draft）` suffix on the AC heading");
  assert.doesNotMatch(body, /## DoD（/, "⛔ no `（draft）` suffix on the DoD heading");
  assert.match(body, /^- \[ \] /m, "the AC must carry real checkboxes");
  const touches = body.split(/^## Touches$/m)[1] ?? "";
  assert.doesNotMatch(touches, /\.quay\//, "⛔ runtime-state paths must not be declared as write surfaces");
  assert.match(touches, /`plugin\/freshness-producers\.json`/, "but a real source path the finding points at IS a Touches entry");
  assert.match(body.split(/^## Requested action$/m)[0], /`\.quay\/productization-verification\.jsonl:\d+`/, "and it is still quoted verbatim as evidence in the Finding");
});

// ── (g) THE ELEVENTH CROSSING (gap-ac214-eleventh-crossing-repeat-remedy-rejected-by-…) ─────────
//
// Measured on the routine's own carrier: the upgrade face's finding for AC-238/239 was re-produced
// every round and refused every round — once `collision:` (2026-10-12T21:38:59Z), then SIX
// consecutive `rate:` rounds on 2026-10-13 — and nothing consumed the refusals. Two independent
// causes produce the same silence:
//   (a) the FILE-NAME space ran out (base slug AND its deterministic sha1 suffix both on disk), so
//       `reject("collision")` sealed the subject permanently — 「以前立过案」 read as 「以后不必再立」;
//   (b) the throttle refused the same subject for six rounds while its remedy was `executable`.
// These two cases make each fix TAKEABLE-FALSE, and each has its own reverse control.
//
// ⛔ NOT under test: the throttle POLICY. K / the window width / who owns the budget are a human
// question; what is pinned here is only that a policy refusal is no longer SILENT.

const CROSSING_AT = Date.parse("2026-10-13T16:03:42.469Z");
const CROSSING_FINDING = { ...FRESHNESS_FINDING, id: "stale-goal-009-ac-207", subject: "GOAL-009-AC-207" };
const CROSSING_PRODUCER_CMD = "bash plugin/scripts/develop-deliver-tgz.sh --verify-upgrade --hosts B";

/** Seed the carrier with (i) a rate window that is ALREADY SPENT and (ii) N consecutive prior rounds
 *  in which the same SUBJECT was refused on the throttle gate — the two readings the escalation
 *  consumes, in the production record shape (a `finding` record links runId+findingId → subject). */
function seedCrossingCarrier(root, { spentFilings, priorRateRejections, subject = "GOAL-009-AC-207" }) {
  const p = path.join(root, ".quay", path.basename(ROUTINE_FINDINGS_REL));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const recs = [];
  const rateReason = "rate: 3 routine-filed tasks this window ≥ cap 3 (subject recurrence: 31 round(s))";
  if (spentFilings > 0) {
    recs.push({
      ts: new Date(CROSSING_AT - 3_600_000).toISOString(), kind: "filing-round", routine: "freshness-refresh",
      probe: "freshness-refresh", runId: "crossing-spend", evaluated: true, candidates: spentFilings,
      filed: Array.from({ length: spentFilings }, (_, i) => `gap-routine-freshness-refresh-spent-${i}`),
      escalated: [], remedy_availability: "executable", rejected: [], dedup_state: [], errors: [],
    });
  }
  for (let i = 0; i < priorRateRejections; i += 1) {
    const runId = `crossing-refused-${i}`;
    const ts = new Date(CROSSING_AT - (priorRateRejections - i) * 600_000).toISOString();
    recs.push({
      ts, kind: "finding", routine: "freshness-refresh", probe: "freshness-refresh", runId,
      findingId: "stale-goal-009-ac-207", dupKind: "stale-subject", subject, symbols: [subject, "coldstart-face"],
      files: ["plugin/freshness-producers.json"], verdict: "act-now", rationale: `${subject} is out of window`,
      suggestedAction: "re-run coldstart-face", margin: -1,
    });
    recs.push({
      ts, kind: "filing-round", routine: "freshness-refresh", probe: "freshness-refresh", runId,
      evaluated: true, candidates: 1, filed: [], escalated: [], remedy_availability: "executable",
      rejected: [{ findingId: "stale-goal-009-ac-207", gate: "quality-dedup-rate", reason: rateReason }],
      dedup_state: [{ findingId: "stale-goal-009-ac-207", taskId: null, accepted: false, state: "novel", matchedKey: null }],
      errors: [],
    });
  }
  fs.writeFileSync(p, recs.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  return p;
}

/** A workspace whose declared execution probe reads `executable` (rc=0 ⇒ the producers it gates ARE
 *  runnable from this host), so the `blocked` channel demonstrably does NOT apply to these findings. */
function makeCrossingWorkspace() {
  const root = makeFilingWorkspace({ registeredProducers: ["coldstart-face"] });
  fs.writeFileSync(path.join(root, "plugin", "freshness-producers.json"), JSON.stringify({
    producers: [{ id: "coldstart-face", command: CROSSING_PRODUCER_CMD, subjects: ["GOAL-009-AC-207"] }],
    execution_probe: {
      id: "host-b-ssh",
      command: ["ssh", "-o", "BatchMode=yes", "yale@orangevps.wan.hwang.men", "true"],
      timeout_ms: 20_000,
      blocked_pattern: "Permission denied",
      producers: ["coldstart-face"],
      remedy: { host: "yale@orangevps.wan.hwang.men", action: "把本机公钥追加到目标侧 authorized_keys（需人授权）", alternative: "或在已被 B 授权的主机上跑" },
    },
  }), "utf8");
  return root;
}

/** Run the routine once over a crossing workspace; capture the task writes INCLUDING their status. */
async function runCrossingRoutine(root, finding, { at = CROSSING_AT, ...extra } = {}) {
  const written = [];
  const routine = llmProbeRoutine(
    { name: "freshness-refresh", trigger: "interval:120m", probe: "freshness-refresh", dispatch: null },
    {
      // ⚠️ the clock is a PARAMETER: the routine has a durable last-run window, so a second round at
      //    the SAME instant would be (correctly) skipped and every assertion below would read an empty
      //    carrier — a green-looking fixture that never ran the thing under test.
      root, pluginRoot: path.join(root, "plugin"), probeTimeoutMs: 30_000, now: () => at,
      probeArgv: () => fakeProbeArgv({ findings: [finding], shards: 1 }),
      // the execution probe reads `executable` WITHOUT spawning anything (⛔ no ssh from a unit test)
      runExecutionProbe: () => ({ status: 0, stdout: "PROBE-OK", stderr: "" }),
      fileTaskFn: async (taskId, title, body, status) => {
        written.push({ taskId, title, body, status });
        fs.writeFileSync(path.join(root, "tasks", `${taskId}.md`),
          `---\nid: ${taskId}\ntitle: ${JSON.stringify(title)}\nstatus: ${status ?? "todo"}\n---\n${body}\n`, "utf8");
        return { ok: true, reason: `filed as ${taskId}` };
      },
      ...extra,
    },
  );
  const facts = await routine.run({ halted: false });
  return { facts, written };
}

test("FILING ⑪a — the FILE-NAME SPACE is not a seal: base + hash suffix both taken ⇒ a THIRD, free id (⛔ never an overwrite)", async () => {
  // Reproduce the live collision EXACTLY: the two names the 2026-10-12 record named are reconstructed
  // from the same two pure functions the producer uses, and BOTH are put on the board as `done`.
  const root = makeCrossingWorkspace();
  const candidate = routineFindingCandidateText(CROSSING_FINDING);
  const base = routineTaskId("freshness-refresh", CROSSING_FINDING.id);
  const hashed = `${base}-${createHash("sha1").update(findingKey(candidate)).digest("hex").slice(0, 8)}`;
  const priorBody = "---\nid: earlier-round\nstatus: done\n---\n## Finding\n(a task filed in an earlier round)\n";
  fs.writeFileSync(path.join(root, "tasks", `${base}.md`), priorBody, "utf8");
  fs.writeFileSync(path.join(root, "tasks", `${hashed}.md`), priorBody, "utf8");
  seedCrossingCarrier(root, { spentFilings: 0, priorRateRejections: 0 });

  const { facts, written } = await runCrossingRoutine(root, CROSSING_FINDING);
  assert.equal(facts[0].state, "verified", facts[0].reason);
  assert.equal(written.length, 1, "⛔ the finding MUST be filed — sealing the subject here IS the defect");
  const newId = written[0].taskId;
  assert.notEqual(newId, base);
  assert.notEqual(newId, hashed);
  assert.equal(newId, `${hashed}-r20261013T160342Z`, "the escape appends the ROUND's stamp — the one component that is not a function of the finding");

  // ⛔ 绝不覆盖既有任务体: both pre-existing bodies are byte-identical after the run.
  assert.equal(fs.readFileSync(path.join(root, "tasks", `${base}.md`), "utf8"), priorBody);
  assert.equal(fs.readFileSync(path.join(root, "tasks", `${hashed}.md`), "utf8"), priorBody);

  // and the derivation is on the carrier as an AUDITABLE trace (the new id + its rule), not as a
  // silent rename a reader has to reverse-engineer.
  const round = readCarrier(root).find((r) => r.kind === "filing-round");
  assert.equal(round.filed.length, 1);
  assert.equal(round.id_derivation.length, 1, "a non-trivial derivation must leave a trace");
  assert.equal(round.id_derivation[0].taskId, newId);
  assert.equal(round.id_derivation[0].rule, "collision-escape");
  assert.equal(round.id_derivation[0].escapedFrom, hashed);
  assert.match(round.id_derivation[0].note, /never overwritten/);
});

test("FILING ⑪a reverse control — with only the BASE name taken the derivation stays the OLD hash suffix (⛔ the escape did not replace the existing rule)", async () => {
  const root = makeCrossingWorkspace();
  const candidate = routineFindingCandidateText(CROSSING_FINDING);
  const base = routineTaskId("freshness-refresh", CROSSING_FINDING.id);
  const hashed = `${base}-${createHash("sha1").update(findingKey(candidate)).digest("hex").slice(0, 8)}`;
  fs.writeFileSync(path.join(root, "tasks", `${base}.md`), "---\nid: earlier\nstatus: done\n---\n## Finding\nolder\n", "utf8");
  seedCrossingCarrier(root, { spentFilings: 0, priorRateRejections: 0 });
  const { written } = await runCrossingRoutine(root, CROSSING_FINDING);
  assert.equal(written[0].taskId, hashed, "the second level is unchanged — the escape is a THIRD level, not a replacement");
  const round = readCarrier(root).find((r) => r.kind === "filing-round");
  assert.equal(round.id_derivation[0].rule, "hash-suffix");
});

test("FILING ⑪b — a REPEATING throttle refusal reaches the human-visible channel (and a first refusal, or a healthy margin, does NOT)", async () => {
  const arm = async ({ priorRateRejections, margin }) => {
    const root = makeCrossingWorkspace();
    seedCrossingCarrier(root, { spentFilings: 3, priorRateRejections });
    const finding = { ...CROSSING_FINDING, margin };
    const { facts, written } = await runCrossingRoutine(root, finding);
    // the LAST filing-round is THIS run's (the seeded rounds come first in the carrier)
    const round = readCarrier(root).filter((r) => r.kind === "filing-round").at(-1);
    const reject = round.rejected.find((x) => x.findingId === finding.id) ?? null;
    return { facts, written, round, reject, root };
  };

  // ① THE FIX: margin is negative, the remedy is executable HERE, and the throttle has already
  //    refused this subject once ⇒ this is refusal #2 in a row ⇒ human channel, NOT a third silent
  //    `rejected` entry.
  const a = await arm({ priorRateRejections: 1, margin: -1 });
  assert.equal(a.facts[0].state, "verified", a.facts[0].reason);
  assert.equal(a.written.length, 1, "the escalation must actually be filed as a task");
  assert.equal(a.written[0].status, "needs-human", "⛔ 人可见通道 = 本项目现成的 needs-human 通道（⛔ 不新造成因枚举）");
  assert.match(a.written[0].title, /\[repeat-rejected\] /, "the board must show WHICH escalation form this is");
  assert.match(a.written[0].body, /^- repeat-rejection：`2` consecutive filing-round\(s\) rejected this subject/m, "the marker is the FIRST line of ## Finding");
  assert.equal(a.written[0].body.split("\n")[1].startsWith("- repeat-rejection："), true, "⛔ 位置是判据的一部分：marker 在第一行 ⇒ 升级体的 prose key 结构上不可能等于可派发体");
  assert.match(a.written[0].body, /不裁定限流策略/, "⛔ the escalation does not decide the throttle policy");
  assert.doesNotMatch(a.written[0].body, /观测符号/, "⛔ an escalation body must not carry the DISPATCH dedup key");
  assert.deepEqual(a.round.escalated, [a.written[0].taskId]);
  assert.equal(a.round.escalated_repeat_rejection.length, 1, "the repeat form is its OWN carrier class (⛔ not merged with the blocked form)");
  assert.equal(a.round.rejected.length, 0, "⛔ the refusal is NOT ALSO recorded as one more silent `rejected` entry");
  assert.equal(a.reject, null);
  assert.equal(a.written[0].body.includes(CROSSING_PRODUCER_CMD), false, "the repeat form has no remedy command to quote — the remedy is performable here");

  // ② REVERSE CONTROL — the FIRST refusal is a normal throttle event, not a stuck state. Same
  //    workspace, same margin, only the history differs.
  const b = await arm({ priorRateRejections: 0, margin: -1 });
  assert.equal(b.written.length, 0, "one refusal must stay a refusal");
  assert.equal(b.round.rejected.length, 1);
  assert.match(b.reject.reason, /^rate:/);
  assert.equal(b.reject.gate, "quality-dedup-rate");

  // ③ REVERSE CONTROL — a HEALTHY margin means the policy is working as designed, however many times
  //    it has refused. This is the arm that keeps the escalation from becoming a general-purpose
  //    throttle-bypass.
  const c = await arm({ priorRateRejections: 1, margin: 7 });
  assert.equal(c.written.length, 0, "a non-negative margin must NOT escalate");
  assert.equal(c.round.rejected.length, 1);
  assert.match(c.reject.reason, /^rate:/);
  // …and the streak is still VISIBLE on the carrier: 「第 N 次连续拒绝」 and 「偶发一次」 must not be the
  // same shape (硬规则 3) — the consumer the six silent rounds never had.
  assert.match(c.reject.reason, /throttle-rejection #2 in a row \(subject margin 7\)/);
  assert.doesNotMatch(b.reject.reason, /throttle-rejection #/, "⛔ the FIRST refusal stays byte-identical to the pre-fix reason (no blanket churn)");
});

test("FILING ⑪b — the escalation channel keeps its own throttle: once the escalation is OPEN, the rebuilt run does not file a second one", async () => {
  const root = makeCrossingWorkspace();
  seedCrossingCarrier(root, { spentFilings: 3, priorRateRejections: 1 });

  // round 1 — refusal #2 in a row ⇒ the escalation is filed, and that FILING ends the refusal run
  const first = await runCrossingRoutine(root, { ...CROSSING_FINDING, margin: -1 }, { at: CROSSING_AT });
  assert.equal(first.written.length, 1, "the escalation must actually be filed as a task");
  assert.equal(first.written[0].status, "needs-human");
  const escalatedFile = `${first.written[0].taskId}.md`;

  // round 2 — the throttle still refuses; the escalation being OPEN is the only difference. The run
  // has restarted (a filing ends a consecutive run), so this is refusal #1 again ⇒ a plain refusal.
  const second = await runCrossingRoutine(root, { ...CROSSING_FINDING, margin: -1 }, { at: CROSSING_AT + 4 * 3_600_000 });
  assert.equal(second.written.length, 0, "a fresh run of refusals does not re-escalate at #1");
  assert.equal(readCarrier(root).at(-1).rejected[0].gate, "quality-dedup-rate");

  // round 3 — refusal #2 of the rebuilt run ⇒ the predicate holds again, and NOW the channel's own
  // throttle fires: the subject is already on the human-visible channel, so no second escalation.
  const third = await runCrossingRoutine(root, { ...CROSSING_FINDING, margin: -1 }, { at: CROSSING_AT + 8 * 3_600_000 });
  assert.equal(third.written.length, 0, "⛔ one open escalation per subject — the channel has its own bound");
  const last = readCarrier(root).at(-1);
  assert.equal(last.rejected.length, 1);
  assert.equal(last.rejected[0].gate, "blocked-repeat", "「已升级过、不再重复立案」 与 rate 限流不同形");
  assert.match(last.rejected[0].reason, new RegExp(escalatedFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    "the reason must NAME the escalation that already carries this subject (re-readable from the board, ⛔ not a counter)");
  assert.deepEqual(last.escalated, [], "⛔ and no second escalation is recorded");
});
