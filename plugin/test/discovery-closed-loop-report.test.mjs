// @test-group engine
// discovery-closed-loop-report.test.mjs — 架构发现闭环读侧总账的判定
// (tasks/gap-discovery-closed-loop-acceptance-report-finding-to-merge-to-effect-on-real-hosts)
// plugin/scripts/discovery-closed-loop-report.ts.
//
// ── 本文件要能取假的三件事 ────────────────────────────────────────────────────────────────────────
// ① **AC5 负控制：修了但概念复发 ⇒ `recurred-after-fix`，不是 closed。** 这是本报告最容易退化成
//    「恒真」的地方 —— 一个只读 `recurred` 字段的实现会在任何 off-the-shelf 载体上打出 `false`，
//    而它证明不了「修完之后真的没人再看见这个概念」。所以 fixture 走**真 git**：一条真 done 提交
//    在 develop 上，一条 ts 位于**该提交之后**的同 concept_key 簇记录 ⇒ 读数必须是
//    `recurred-after-fix` 且 `closed:false`；把那条后续记录的 ts 挪到提交**之前** ⇒ 同一个 fixture
//    读成 `no-recurrence-after-fix`。**两次运行只差一个时间戳**，所以它测的是判据而不是回声。
// ② **九类轮结局逐类可区分。** 每个类的 Fact 按生产里真实出现过的两种拼法各喂一次（新散文形
//    `budget-usd-24h: …` 与旧 `not-evaluated:budget-usd-24h`），并断言**一个类别的计数变化不会
//    静默落进另一个类别**（`budget-blocked(calls)` 与 `(usd)` 是两个键，不是一个布尔）。
// ③ **不认识 ≠ 归入某一类。** 一个形状未知的 Fact 必须落在 `unclassified(…)` 里并**带着自己的
//    reason 原文**，⛔ 不是被塞进最近的桶 —— 那正是「把读不懂伪装成读过了」（硬规则 3b）。
//
// ── 复用的是真机件，不是它的副本 ──────────────────────────────────────────────────────────────────
// 端到端那几条走 CLI（`node --experimental-strip-types <script> --host=… --json`），所以被测的是
// 用户会跑的那条路径；纯度那几条直接 import 导出的判定函数。两边都读 fixture 的**真载体**。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  ROUND_CLASSES,
  UNCLASSIFIED_PREFIX,
  LINK_ORDER,
  ROUTINE_LINK_ORDER,
  ROUTINE_SOURCE_PATH,
  EFFECT_KINDS,
  EFFECT_PREDICTION_METRICS,
  FACT_OUTCOME_CLASS,
  classifyRoundFact,
  classifyRounds,
  readCarrier,
  readEffectPrediction,
  originClassOf,
  parseHostSpec,
  sharedCheckoutOf,
  isOnBranch,
  linkValued,
  notEvaluated,
} from "../scripts/discovery-closed-loop-report.ts";
import { FACT_OUTCOMES, isFactOutcome } from "../scripts/driver-runtime.ts";
import { renderRoutineTaskBody } from "../scripts/routine-file-gate.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, "..", "scripts", "discovery-closed-loop-report.ts");

// ── fixture helpers ───────────────────────────────────────────────────────────────────────────────

/** A temp dir under the OS tmp root, cleaned by the caller. */
function tmpdir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `dcr-${tag}-`));
}

/** Run `git -C root <args…>` with a FIXED identity and committer date, so a fixture's commit time is a
 *  value the test chose rather than the wall clock. */
function git(root, args, { date = "2026-10-01T00:00:00Z" } = {}) {
  const r = spawnSync("git", ["-C", root, "-c", "user.email=t@example.com", "-c", "user.name=t", ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
  return r.stdout;
}

/** A git repo whose `develop` branch already carries one `done` commit on `tasks/<taskId>.md`.
 *  Returns `{root, sha}` — a REAL landing the report has to find by reading git, not by being told.
 *
 *  `prediction` is the VERBATIM body of the fix task's `## Effect Prediction` section (or `null` for a
 *  fix that carries none). It lives on the TASK — the artifact that exists before the merge — which is
 *  where `readEffectPrediction` reads it from. */
function repoWithLandedFix(taskId, { date = "2026-10-01T00:00:00Z", prediction = null } = {}) {
  const root = tmpdir("repo");
  git(root, ["init", "-q", "-b", "develop"]);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const predictionSection = prediction === null ? "" : `\n## Effect Prediction\n${prediction}\n`;
  fs.writeFileSync(path.join(root, "tasks", `${taskId}.md`), `---\nid: ${taskId}\nstatus: done\n---\n# ${taskId}\n${predictionSection}`);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", `tasks: 翻 ${taskId} done（driver 机械 fan-in）`], { date });
  const sha = git(root, ["rev-parse", "HEAD"]).trim();
  return { root, sha };
}

/** The prediction a fix task carriers by default in these fixtures: «the concept does not recur». */
const PREDICT_NO_RECURRENCE = "- metric: concept_recurs_after_merge\n- expected: false\n- statement: fixture prediction — the same concept must not recur after the fix\n- recorded_at: 2026-09-30T00:20:00.000Z";

const writeJsonl = (root, rel, records) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), records.map((r) => `${JSON.stringify(r)}\n`).join(""));
};

/** The report, driven through its CLI exactly as an operator would run it. */
function runReport(root, extraArgs = []) {
  const r = spawnSync(
    process.execPath,
    ["--experimental-strip-types", SCRIPT, `--host=fixture=${root}`, "--json", ...extraArgs],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 0, `report exited ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

const findingBy = (host, id) => host.findings.find((f) => f.finding_id === id);

// ── ① AC5: THE NEGATIVE CONTROL — a fix landed, the concept came back ─────────────────────────────

const CONCEPT = { concept_kind: "duplication", components: ["a.ts", "b.ts"] };
const CONCEPT_KEY = "duplication|a.ts,b.ts";

/** One fixture finding whose fix is a real `done` commit on develop, plus an OSD carrier. The ONLY
 *  difference between the recurred and not-recurred cases is `laterTs`.
 *
 *  The evidence store is PRESENT BUT EMPTY on purpose: it is the second effect reading, and an absent
 *  store would make that reading `not-evaluated` — which would leave `recurred-after-fix` reachable but
 *  `no-recurrence-after-fix` NOT, i.e. the control's negative arm could not be taken. An empty store
 *  makes "was looked at, nothing found" a real reading, which is exactly the value under test. */
function fixtureFinding({ laterTs, prediction = PREDICT_NO_RECURRENCE }) {
  const taskId = "gap-fixture-fix-landed";
  const { root, sha } = repoWithLandedFix(taskId, { prediction });
  writeJsonl(root, ".quay/architecture-evidence-store.jsonl", []);
  writeJsonl(root, ".quay/discovery-portfolio.jsonl", [
    {
      kind: "portfolio_finding",
      id: "portfolio_finding-fixture0001",
      finding_id: "open-semantic-discovery@2026-09-30T00:00:00.000Z#1",
      origin: "autonomous-routine",
      origin_ref: "open-semantic-discovery@2026-09-30T00:00:00.000Z#1",
      origin_carrier: ".quay/open-semantic-discovery-findings.jsonl",
      evidence_level: "production-open",
      concept_key: CONCEPT_KEY,
      claim: "fixture: two components define the same judgment twice",
      components: CONCEPT.components,
      outcome: "supported",
      fix_task: taskId,
      fix_landed_commit: sha,
      fix_landed_reason: `DONE_SUBJECT_ON_develop:tasks/${taskId}.md`,
      recurred: false,
      recurred_reason: "NO_LATER_OUTCOME_ON_SAME_COMPONENTS",
      duplicate_of: null,
      ts: "2026-09-30T00:10:00.000Z",
    },
  ]);
  writeJsonl(root, ".quay/open-semantic-discovery-findings.jsonl", [
    {
      kind: "cluster",
      routine: "open-semantic-discovery",
      ts: "2026-09-30T00:05:00.000Z",
      record_id: "open-semantic-discovery@2026-09-30T00:00:00.000Z#1",
      cluster: 1,
      concept_kind: CONCEPT.concept_kind,
      components: CONCEPT.components,
      members: ["r1:H1"],
      claim: "fixture cluster",
      verifier_verdict: "supported",
      refutation_verdict: "supported",
      confirmed: true,
    },
    // the LATER occurrence — the effect reading's whole object of study.
    {
      kind: "cluster",
      routine: "open-semantic-discovery",
      ts: laterTs,
      record_id: `open-semantic-discovery@${laterTs}#1`,
      cluster: 1,
      concept_kind: CONCEPT.concept_kind,
      components: CONCEPT.components,
      members: ["r1:H1"],
      claim: "fixture cluster, rediscovered",
      verifier_verdict: "supported",
      refutation_verdict: "supported",
      confirmed: true,
    },
  ]);
  return { root, sha };
}

test("AC5 negative control: a merged fix whose concept recurs AFTERWARDS is `recurred-after-fix`, not closed", () => {
  // The landing commit is dated 2026-10-01T00:00:00Z; this occurrence is strictly later.
  const { root, sha } = fixtureFinding({ laterTs: "2026-10-02T00:00:00.000Z" });
  const report = runReport(root);
  const host = report.hosts[0];
  const f = findingBy(host, "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  assert.ok(f, "the fixture finding must be in the chain report");

  // The merge link is a REAL reading: it names the commit the fixture actually made, and checks it
  // against develop with git rather than trusting the row's own field.
  assert.equal(f.merge_commit.sha, sha, "the landing sha is read from the row AND re-checked on develop");
  assert.equal(f.merge_commit.on_branch, true, "the fixture commit was made ON develop");
  assert.match(String(f.merge_commit.committed_at), /^2026-10-01T00:00:00/, "cutoff comes from the commit, not the clock");

  // THE ASSERTION THIS TEST EXISTS FOR. The fix task predicted «the concept does not recur»; the
  // measurement found a later occurrence ⇒ the PREDICTION is refuted — a different value from
  // «the measurement was not taken».
  assert.equal(f.effect.kind, "prediction-refuted", "a prediction the measurement contradicts must read as refuted");
  assert.equal(f.effect.prediction.expected, false, "the prediction's own expected value is carried, not inferred");
  assert.equal(f.effect.measured.value, true, "the measurement says the concept DID recur");
  assert.equal(f.effect.recurrence.kind, "recurred-after-fix", "the mechanical sub-reading keeps its own word");
  assert.equal(f.effect.recurrence.readings[0].recurred, true);
  assert.equal(f.effect.recurrence.readings[0].concept_key, CONCEPT_KEY, "the recurrence is judged by the finding's OWN resolved key");
  assert.equal(f.effect.recurrence.readings[0].later_occurrences.length, 1, "the later cluster is cited by record_id");
  assert.match(String(f.effect.recurrence.readings[0].later_occurrences[0].record_id), /^open-semantic-discovery@2026-10-02/);

  // …and it is NOT reported as closed. A chain whose links are all present but whose effect came back
  // positive is a DIFFERENT state from a closed loop, and the two must not share a word.
  assert.equal(f.chain.complete, true, "every link resolved to a value — the chain itself ran to the end");
  assert.equal(f.chain.closed, false, "prediction-refuted must NOT be reported as closed");

  fs.rmSync(root, { recursive: true, force: true });
});

test("AC5 control's other arm: the SAME fixture with the later occurrence before the merge reads `no-recurrence-after-fix`", () => {
  // One value changed — the later occurrence's ts is now BEFORE the 2026-10-01 landing. If the reading
  // were an echo (e.g. hardcoded, or taken from the record's own `recurred: false` field) this arm and
  // the previous one could not differ.
  const { root } = fixtureFinding({ laterTs: "2026-09-30T12:00:00.000Z" });
  const report = runReport(root);
  const f = findingBy(report.hosts[0], "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  assert.equal(f.effect.recurrence.kind, "no-recurrence-after-fix", "an occurrence BEFORE the landing is not a recurrence");
  assert.equal(f.effect.recurrence.readings[0].evaluated, true, "the reading WAS taken — it just came back negative");
  assert.equal(f.effect.recurrence.readings[0].later_occurrences.length, 0);
  assert.equal(f.effect.recurrence.readings[1].evaluated, true, "the evidence-store reading was taken too");
  assert.equal(f.effect.kind, "prediction-confirmed", "the prediction («no recurrence») matched the measurement");
  assert.equal(f.chain.closed, true, "all links present + the prediction matched ⇒ closed");
  fs.rmSync(root, { recursive: true, force: true });
});

// ── ①b AC3/AC5: THE THREE INDEPENDENT EFFECT VALUES, and the deliberate-error control ─────────────

test("AC3: prediction-confirmed / prediction-refuted / no-prediction are three DIFFERENT kinds", () => {
  // Three fixtures that differ ONLY in the fix task's `## Effect Prediction` section (and, for the
  // refuted arm, in whether the concept recurred). If the effect were still the old mechanical reading,
  // all three would report the same word.
  const seen = [];

  const confirmed = fixtureFinding({ laterTs: "2026-09-30T12:00:00.000Z" }); // no recurrence + predicted false
  const cf = findingBy(runReport(confirmed.root).hosts[0], "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  seen.push(cf.effect.kind);
  assert.equal(cf.effect.kind, "prediction-confirmed");
  assert.equal(cf.effect.recurrence.kind, "no-recurrence-after-fix");
  assert.equal(cf.effect.prediction.recorded_after_merge, false, "recorded_at 2026-09-30T00:20Z precedes the 2026-10-01 landing");
  fs.rmSync(confirmed.root, { recursive: true, force: true });

  // THE DELIBERATELY WRONG PREDICTION (AC5's control, its own arm): the same non-recurring measurement,
  // but the task predicted a RECURRENCE. If the report echoed the prediction instead of measuring, this
  // arm could not differ from the one above.
  const refuted = fixtureFinding({
    laterTs: "2026-09-30T12:00:00.000Z",
    prediction: "- metric: concept_recurs_after_merge\n- expected: true\n- statement: deliberate false prediction",
  });
  const rf = findingBy(runReport(refuted.root).hosts[0], "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  seen.push(rf.effect.kind);
  assert.equal(rf.effect.kind, "prediction-refuted", "a deliberately wrong prediction must be REFUTED by the measurement");
  assert.equal(rf.effect.prediction.expected, true);
  assert.equal(rf.effect.measured.value, false);
  assert.equal(rf.chain.closed, false, "a refuted prediction is not a closed loop");
  fs.rmSync(refuted.root, { recursive: true, force: true });

  // …and a fix task with NO prediction section. The measurement still ran and still came back negative,
  // which is EXACTLY why the two must be different words: `no-prediction` sits above, the old
  // `no-recurrence-after-fix` sits in `effect.recurrence`, and neither is the other.
  const absent = fixtureFinding({ laterTs: "2026-09-30T12:00:00.000Z", prediction: null });
  const af = findingBy(runReport(absent.root).hosts[0], "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  seen.push(af.effect.kind);
  assert.equal(af.effect.kind, "no-prediction");
  assert.equal(af.effect.recurrence.kind, "no-recurrence-after-fix", "the mechanical reading is still there — as a sub-reading");
  assert.notEqual(af.effect.kind, af.effect.recurrence.kind, "`no-prediction` must not be isomorphic to `no-recurrence-after-fix`");
  assert.equal(af.chain.closed, false, "no prediction ⇒ nothing to confirm ⇒ not closed");
  fs.rmSync(absent.root, { recursive: true, force: true });

  assert.deepEqual([...new Set(seen)].sort(), [...EFFECT_KINDS].sort(), "all three declared kinds are producible, each by its own fixture");
  assert.equal(new Set(seen).size, 3, "three distinct fixtures must yield three distinct kinds");
  assert.deepEqual([...EFFECT_PREDICTION_METRICS], ["concept_recurs_after_merge", "architecture_metric_after_merge"], "the metric vocabulary is closed and enumerable — TWO metrics, two independent questions");
});

test("an unmeasurable or unreadable prediction is `not-evaluated`, never one of the three kinds", () => {
  // (a) a metric outside the closed vocabulary ⇒ the report does not invent a verdict.
  const unknown = fixtureFinding({
    laterTs: "2026-09-30T12:00:00.000Z",
    prediction: "- metric: vibes_are_good\n- expected: true",
  });
  const uf = findingBy(runReport(unknown.root).hosts[0], "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  assert.equal(uf.effect, notEvaluated("unknown-effect-prediction-metric:vibes_are_good"));
  assert.equal(uf.chain.closed, false);
  fs.rmSync(unknown.root, { recursive: true, force: true });

  // (b) a section that exists but cannot be parsed ⇒ its OWN value, not `no-prediction`.
  const unparseable = fixtureFinding({
    laterTs: "2026-09-30T12:00:00.000Z",
    prediction: "- metric: concept_recurs_after_merge\n- statement: no expected line at all",
  });
  const pf = findingBy(runReport(unparseable.root).hosts[0], "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  assert.match(String(pf.effect), /^not-evaluated:effect-prediction-unparseable:/);
  assert.notEqual(pf.effect, "no-prediction", "«I could not read it» must not be filed under «nobody wrote one»");
  fs.rmSync(unparseable.root, { recursive: true, force: true });
});

// ── ①c AC1/AC2: the refuter link is read for ALL THREE origins through ONE reader ─────────────────

test("AC1: arch-discovery and routine-scan records that CARRY a refutation_verdict are consumed", () => {
  const root = tmpdir("refuters");
  git(root, ["init", "-q", "-b", "develop"]);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  // arch-discovery: the same finding_fp twice — one with a refuter answer, one without.
  writeJsonl(root, ".quay/arch-discovery-findings.jsonl", [
    { kind: "finding", routine: "arch-discovery", ts: "2026-09-29T00:00:00.000Z", finding_fp: "fp-with-refuter", subject_key: "cycle:a|b", verdict: "drift-hypothesis", refutation_verdict: "refuted", refutation_undetermined_cause: null, instrument: "space" },
    { kind: "finding", routine: "arch-discovery", ts: "2026-09-29T00:00:00.000Z", finding_fp: "fp-without-refuter", subject_key: "cycle:c|d", verdict: "drift-hypothesis", instrument: "space" },
  ]);
  // routine-scan: the `runId#findingId` convention, one with a refuter answer.
  writeJsonl(root, ".quay/routine-findings.jsonl", [
    { kind: "finding", routine: "semantic-dedup-scan", runId: "semantic-dedup-scan-1", findingId: "twin", files: ["a.ts", "b.ts"], verdict: "real-duplication", refutation_verdict: "supported", ts: "2026-09-29T00:00:00.000Z" },
  ]);
  const row = (id, carrier, ref, extra = {}) => ({
    kind: "portfolio_finding",
    id: `portfolio_finding-${id}`,
    finding_id: id,
    origin: "autonomous-routine",
    origin_carrier: carrier,
    origin_ref: ref,
    components: ["a.ts", "b.ts"],
    outcome: "supported",
    fix_task: null,
    fix_landed_commit: null,
    fix_landed_reason: "NO_FIX_TASK",
    recurred: null,
    recurred_reason: "NO_LATER_OUTCOME_ON_SAME_COMPONENTS",
    duplicate_of: null,
    ts: "2026-09-30T00:00:00.000Z",
    ...extra,
  });
  writeJsonl(root, ".quay/discovery-portfolio.jsonl", [
    row("A-with", ".quay/arch-discovery-findings.jsonl", "fp-with-refuter"),
    row("A-without", ".quay/arch-discovery-findings.jsonl", "fp-without-refuter"),
    row("R-with", ".quay/routine-findings.jsonl", "semantic-dedup-scan-1#twin"),
  ]);

  const host = runReport(root).hosts[0];
  // arch-discovery: the field IS consumed on the normal path…
  const withRef = findingBy(host, "A-with");
  assert.equal(withRef.refuter, "refuted", "arch-discovery's refuter reading must come from the record, not a hard-coded absence");
  assert.equal(withRef.refuter_cause, null);
  assert.ok(!withRef.chain.missing.includes("refuter"), "a record with a refuter answer must not be missing the refuter link");
  // …and the hard-coded token survives ONLY for a record that carries no field.
  const without = findingBy(host, "A-without");
  assert.equal(without.refuter, notEvaluated("arch-discovery-has-no-refuter-stage"));
  assert.ok(without.chain.missing.includes("refuter"));

  // routine-scan: same reader, same vocabulary.
  const routine = findingBy(host, "R-with");
  assert.equal(routine.refuter, "supported", "routine-scan's refuter reading must come from the record too");
  assert.ok(!routine.chain.missing.includes("refuter"));
  fs.rmSync(root, { recursive: true, force: true });
});

test("`readEffectPrediction` distinguishes absent / unreadable / unparseable / unknown-metric", () => {
  const root = tmpdir("prediction");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  assert.deepEqual(readEffectPrediction(root, "no-such-task"), { state: "unreadable", reason: "no-task-file:tasks/no-such-task.md" });
  assert.deepEqual(readEffectPrediction(root, null), { state: "unreadable", reason: "the-finding-carries-no-fix-task-to-predict-from" });
  assert.deepEqual(readEffectPrediction(null, "x"), { state: "unreadable", reason: "no-shared-checkout-could-be-named" });

  const write = (id, body) => fs.writeFileSync(path.join(root, "tasks", `${id}.md`), body);
  write("t-bare", "---\nid: t-bare\n---\n## Plan\nnothing predicted\n");
  assert.deepEqual(readEffectPrediction(root, "t-bare"), { state: "absent" });

  write("t-ok", "## Effect Prediction\n\n- metric: concept_recurs_after_merge\n- expected: `false`\n- statement: backticked values are still values\n- recorded_at: 2026-09-30T00:00:00Z\n\n## AC\n- [ ] x\n");
  assert.deepEqual(readEffectPrediction(root, "t-ok"), {
    state: "present",
    prediction: {
      metric: "concept_recurs_after_merge", expected: false, statement: "backticked values are still values", recorded_at: "2026-09-30T00:00:00Z",
      // The numeric-metric fields exist on EVERY prediction and are EXPLICITLY null for the boolean
      // metric — ⛔ not absent keys: «this metric has no numeric reading» must be readable, and a reader
      // that cannot tell a missing field from a null one would treat both as 0.
      reading_kind: null, scope: null, reading_key: null, value: null, comparator: null, target: null,
      instrument: null, instrument_version: null, provenance: null,
    },
  });

  write("t-unknown", "## Effect Prediction\n- metric: made_up\n- expected: true\n");
  assert.deepEqual(readEffectPrediction(root, "t-unknown"), { state: "unknown-metric", metric: "made_up" });

  write("t-bad-expected", "## Effect Prediction\n- metric: concept_recurs_after_merge\n- expected: maybe\n");
  assert.equal(readEffectPrediction(root, "t-bad-expected").state, "unparseable");
  fs.rmSync(root, { recursive: true, force: true });
});

test("AC4: the ROUTINE FILING TEMPLATE writes the prediction, and the report's own reader parses it", () => {
  // ⛔ The write site and the read site are pinned TOGETHER here: `renderRoutineTaskBody` is the template
  // every routine-filed fix task is built from, and `readEffectPrediction` is the only reader. A change
  // to one that the other does not follow shows up as this test going red rather than as a silently
  // unread prediction in production (硬规则 5b: one definition, two consumers).
  const body = renderRoutineTaskBody(
    {
      id: "twin-symbols", kind: "same-symbol-multi-file", symbols: ["walk"], files: ["plugin/scripts/a.ts"],
      verdict: "real-duplication", rationale: "两个文件各自定义了同一个 walk", suggestedAction: "抽出 fs-walk", subject: "walk-family",
    },
    { routine: "semantic-dedup-scan", probe: "semantic-dedup-scan", runId: "semantic-dedup-scan-1", carrier: ".quay/routine-findings.jsonl", ts: "2026-10-22T00:00:00.000Z", taskId: "gap-routine-semantic-dedup-scan-twin-symbols" },
  );
  assert.match(body, /^## Effect Prediction$/m, "the filing template must emit the section the report reads");
  const root = tmpdir("template");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(root, "tasks", "gap-routine-semantic-dedup-scan-twin-symbols.md"), body);
  const read = readEffectPrediction(root, "gap-routine-semantic-dedup-scan-twin-symbols");
  assert.equal(read.state, "present", "the template's own output must be readable by the report's reader");
  assert.equal(read.prediction.metric, "concept_recurs_after_merge");
  assert.equal(read.prediction.expected, false);
  assert.equal(read.prediction.recorded_at, "2026-10-22T00:00:00.000Z", "recorded_at is the FILING round's ts — before any merge");
  // ⛔ The STATEMENT names the concept's STABLE key (`<routine>|<findingId>`), not the free-text
  // `subject` and never the literal `<none>`: the key is the value the report's post-merge recurrence
  // reading counts on, so the prediction and the measurement name the same thing (task
  // gap-routine-finding-task-effect-lineage, AC2).
  assert.match(String(read.prediction.statement), /semantic-dedup-scan\|twin-symbols/);
  assert.doesNotMatch(String(read.prediction.statement), /<none>/, "no identity field may name `<none>`");
  assert.match(body, /^- concept_key：`semantic-dedup-scan\|twin-symbols`$/m, "the body carries the key the report reads");
  fs.rmSync(root, { recursive: true, force: true });
});

test("the effect link is `not-evaluated` when there is no merge commit to read it after", () => {
  const taskId = "gap-fixture-fix-landed";
  const { root } = repoWithLandedFix(taskId);
  writeJsonl(root, ".quay/discovery-portfolio.jsonl", [
    {
      kind: "portfolio_finding",
      id: "portfolio_finding-fixture0002",
      finding_id: "F-none",
      origin: "operator",
      components: ["a.ts"],
      outcome: "supported",
      fix_task: null,
      fix_landed_commit: null,
      fix_landed_reason: "NO_FIX_TASK",
      recurred: null,
      recurred_reason: "NO_COMPONENT_SET",
      duplicate_of: null,
      ts: "2026-09-30T00:00:00.000Z",
    },
  ]);
  const report = runReport(root);
  const f = findingBy(report.hosts[0], "F-none");
  assert.equal(f.effect, notEvaluated("no-merge-commit-to-read-the-effect-after"));
  assert.equal(f.chain.complete, false);
  assert.equal(f.chain.closed, false, "an unread effect must never read as closed (硬规则 3b)");
  assert.ok(f.chain.missing.includes("merge") && f.chain.missing.includes("effect"));
  fs.rmSync(root, { recursive: true, force: true });
});

// ── ② THE NINE ROUND CLASSES, each distinguishable, both spellings ────────────────────────────────

const fact = (over) => ({ name: "open-semantic-discovery", state: "not-evaluated", value: {}, reason: "", ...over });
const rec = (over = {}) => ({ ts: "2026-10-13T00:00:00Z", round: 1, run_id: "g", facts: [], ...over });

test("every class in the declared vocabulary is producible, and each is its OWN key", () => {
  const seen = {};
  const classify = (f, r = rec()) => {
    const c = classifyRoundFact(f, r, "open-semantic-discovery");
    seen[c.cls] = (seen[c.cls] ?? 0) + 1;
    return c.cls;
  };

  assert.equal(classify(fact({ state: "verified", value: { kind: "scan-round", clusters: { total: 3 } } })), "ran-with-clusters");
  assert.equal(classify(fact({ state: "verified", value: { kind: "scan-round", clusters: { total: 0 } } })), "ran-empty");
  assert.equal(classify(fact({ reason: "not due: ran 30m ago within the 60m interval — nothing spawned" })), "not-due");
  assert.equal(classify(fact({ reason: "not-evaluated:not-due" })), "not-due", "the OLD spelling must classify identically");
  assert.equal(classify(fact({ reason: "budget-24h: 120 model call(s) in the trailing 24h >= max_model_calls_per_24h 120" })), "budget-blocked(calls)");
  assert.equal(classify(fact({ reason: "not-evaluated:budget-24h" })), "budget-blocked(calls)", "old spelling");
  assert.equal(classify(fact({ reason: "budget-usd-24h: $35.72 in the trailing 24h >= max_usd_per_24h $30" })), "budget-blocked(usd)");
  assert.equal(classify(fact({ reason: "not-evaluated:budget-usd-24h" })), "budget-blocked(usd)", "old spelling");
  assert.equal(classify(fact({ reason: "not-evaluated:uninstrumented-exit-1: the investigator produced NO parsed hypothesis cluster" })), "call-failure(uninstrumented-exit-1)");
  assert.equal(classify(fact({ reason: "not-evaluated:some-new-class: whatever" })), "call-failure(some-new-class)", "a NEW failure class names ITSELF, not a generic bucket");
  assert.equal(classify(fact({ reason: "disabled: loop.open_semantic_discovery section absent or enabled:false — nothing spawned" })), "disabled");
  assert.equal(classify(fact({ reason: "not-evaluated:disabled — enabled:false (kill switch, zero spawns)" })), "disabled");
  assert.equal(classify(fact({ state: "not-evaluated", value: {}, reason: "whatever" }), rec(), seen), "unclassified(whatever)");
  assert.equal(classify(fact({ reason: "engine modules unresolved — OPEN_DISCOVERY_MODULES_UNRESOLVED: x" })), "engine-failure");
  assert.equal(classify(fact({ reason: "stopped-mid-round: the resident loop's stop signal arrived during the verifier step" })), "stopped-mid-round");
  assert.equal(classify(fact({}), rec({ stopped_mid_round: true })), "stopped-mid-round", "the record-level flag is its own signal");
  assert.equal(classify(fact({}), rec({ skipped_routines: ["open-semantic-discovery"] })), "stopped-mid-round", "a routine skipped by the stop is not `not-due`");

  // Every DECLARED class name is producible (the class vocabulary is not aspirational)…
  for (const c of ROUND_CLASSES) {
    if (c === "call-failure(<class>)") {
      assert.ok(seen["call-failure(uninstrumented-exit-1)"] > 0, "the parametrised class must be produced under its parameter");
      continue;
    }
    assert.ok(seen[c] > 0, `declared class never produced by any shape: ${c}`);
  }
  // …and the two budget classes are TWO keys: a calls refusal never lands in the usd bucket.
  assert.equal(seen["budget-blocked(calls)"], 2);
  assert.equal(seen["budget-blocked(usd)"], 2);
});

// ── ②b THE TYPED OUTCOME CONTRACT (gap-discovery-report-typed-outcome-classification) ──────────────
//
// The producer stamps the outcome as a STRUCTURED field (`fact.value.outcome`, vocabulary declared once
// in `driver-runtime.ts` FACT_OUTCOMES); the report READS that word. These fixtures pin the READ half.
// The WRITE half is pinned against the REAL producer in `probe-routine.test.mjs`, and the AC3
// before/after captures pin both halves against the REAL carrier.
//
// What must be takeable-false: the typed word must DECIDE (⛔ prose), a token outside the vocabulary must
// not borrow a class name, and «empty success» must never be readable as «did not run» (or the reverse).

const typed = (outcome, over = {}) => fact({ value: { outcome }, ...over });

test("AC1: the five required outcomes are five DIFFERENT classes read off the typed field", () => {
  // The contract itself: exactly the five the task names, plus `unknown` (the explicit unreadable state).
  assert.deepEqual([...FACT_OUTCOMES].sort(), ["disabled", "failed", "not-due", "ran-empty", "ran-with-clusters", "unknown"].sort());
  for (const o of FACT_OUTCOMES) assert.ok(isFactOutcome(o), `${o} must be a member of the shared vocabulary`);

  // Each token maps to its OWN class…
  const classes = FACT_OUTCOMES.map((o) => classifyRoundFact(typed(o), rec(), "r"));
  assert.equal(new Set(classes.map((c) => c.cls)).size, FACT_OUTCOMES.length, "no two outcomes may share a class");
  // …and the class is read from the FIELD, so every one of them is labelled `typed-outcome`.
  assert.deepEqual(classes.map((c) => c.source), FACT_OUTCOMES.map(() => "typed-outcome"));

  assert.equal(classifyRoundFact(typed("ran-with-clusters"), rec(), "r").cls, "ran-with-clusters");
  assert.equal(classifyRoundFact(typed("ran-empty"), rec(), "r").cls, "ran-empty");
  assert.equal(classifyRoundFact(typed("not-due"), rec(), "r").cls, "not-due");
  assert.equal(classifyRoundFact(typed("disabled"), rec(), "r").cls, "disabled");
  assert.equal(classifyRoundFact(typed("failed"), rec(), "r").cls, "failed");
  // `unknown` is its OWN class — ⛔ never one of the success/failure buckets (硬规则 3b).
  assert.equal(classifyRoundFact(typed("unknown"), rec(), "r").cls, notEvaluated("fact-outcome-unknown"));
  assert.ok(!ROUND_CLASSES.includes(notEvaluated("fact-outcome-unknown")));
  // …and none of them wears the escape-hatch name.
  for (const c of classes) assert.ok(!c.cls.startsWith(UNCLASSIFIED_PREFIX), `${c.cls} must be a named class`);
});

test("AC1 collapse control: the typed word DECIDES — prose in either direction is not consulted", () => {
  // (a) an EMPTY SUCCESS whose reason reads like every refusal we know ⇒ still ran-empty.
  const emptyWithRefusalProse = [
    "disabled: loop.routines section absent or enabled:false — nothing spawned",
    "not due: ran 30m ago within the 60m interval — nothing spawned",
    "not-evaluated:budget-24h: 120 model call(s) in the trailing 24h",
    "engine modules unresolved — OPEN_DISCOVERY_MODULES_UNRESOLVED: x",
  ];
  for (const reason of emptyWithRefusalProse) {
    const c = classifyRoundFact(fact({ value: { outcome: "ran-empty" }, state: "verified", reason }), rec(), "r");
    assert.equal(c.cls, "ran-empty", `an empty SUCCESS must not be re-read as a refusal from its prose: ${reason}`);
    assert.equal(c.source, "typed-outcome");
  }

  // (b) the REVERSE: a refusal/failure whose reason reads like a successful scan ⇒ its own word.
  const successProse = "deep scan ran: 3 structured finding(s), 0 malformed, 2 shard(s), 4 record(s) appended";
  assert.equal(classifyRoundFact(fact({ value: { outcome: "disabled" }, state: "not-evaluated", reason: successProse }), rec(), "r").cls, "disabled");
  assert.equal(classifyRoundFact(fact({ value: { outcome: "not-due" }, state: "not-evaluated", reason: successProse }), rec(), "r").cls, "not-due");
  const failedWithSuccessProse = classifyRoundFact(fact({ value: { outcome: "failed" }, state: "failed", reason: "deep scan ran: 0 structured finding(s)" }), rec(), "r");
  assert.equal(failedWithSuccessProse.cls, "failed", "a FAILED round must never be readable as an empty success");
  assert.equal(failedWithSuccessProse.source, "typed-outcome");

  // (c) a SUCCESS whose reason merely QUOTES a refusal phrase is still a success (硬规则 2 按位置判定).
  assert.equal(
    classifyRoundFact(fact({ value: { outcome: "ran-with-clusters" }, state: "verified", reason: "engine modules unresolved in the scanned file — 1 finding" }), rec(), "r").cls,
    "ran-with-clusters",
  );
});

test("AC1: a token OUTSIDE the vocabulary is unclassified — ⛔ a success bucket, ⛔ a prose fallback", () => {
  // `ran-emptied` would match the prose shape of a success; the invalid token must NOT reach that path.
  const typo = classifyRoundFact(fact({ value: { outcome: "ran-emptied" }, state: "verified", reason: "deep scan ran: 0 structured finding(s), 0 malformed" }), rec(), "r");
  assert.equal(typo.cls, `${UNCLASSIFIED_PREFIX}outcome:"ran-emptied")`);
  assert.equal(typo.source, "invalid-outcome");
  assert.ok(!ROUND_CLASSES.includes(typo.cls), "a shape the contract cannot read must not wear a declared class");

  // A non-string token is the same "present but unreadable" shape.
  const nonString = classifyRoundFact(fact({ value: { outcome: 0 }, state: "verified", reason: "ran" }), rec(), "r");
  assert.equal(nonString.source, "invalid-outcome");
  assert.ok(!["ran-with-clusters", "ran-empty"].includes(nonString.cls));
});

test("a record that PREDATES the contract is labelled legacy prose, never silently promoted", () => {
  const legacy = classifyRoundFact(fact({ state: "not-evaluated", reason: "not due: ran 30m ago within the 60m interval" }), rec(), "r");
  assert.equal(legacy.cls, "not-due");
  assert.equal(legacy.source, "legacy-prose", "the lane that decided is a field, not a footnote");
  // The pre-contract producer's own typed shape (`kind:"scan-round"` + cluster count) is still typed.
  const preContractTyped = classifyRoundFact(fact({ value: { kind: "scan-round", clusters: { total: 0 } }, state: "verified", reason: "ran" }), rec(), "r");
  assert.equal(preContractTyped.cls, "ran-empty");
  assert.equal(preContractTyped.source, "typed-kind");
});

test("a PRE-CONTRACT probe Fact is classified from its structured `triggerState`, not from its prose", () => {
  // The probe track carried these fields long before `value.outcome` existed — MEASURED on the real
  // carrier, its not-due rows read «within durable last-run window … — not re-fired», which NO prose
  // rule matches. The structured read is what makes the historical carrier classifiable at all.
  const notDue = classifyRoundFact(
    fact({ value: { fired: false, triggerState: "not-due" }, state: "not-evaluated", reason: "within durable last-run window (ran 114m ago, interval 1440m) — not re-fired" }),
    rec(), "r",
  );
  assert.equal(notDue.cls, "not-due");
  assert.equal(notDue.source, "typed-kind");

  const ran = classifyRoundFact(
    fact({ value: { fired: true, triggerState: "fired", findings: 16, exit: 0 }, state: "verified", reason: "deep scan ran: 16 structured finding(s)" }),
    rec(), "r",
  );
  assert.equal(ran.cls, "ran-with-clusters");
  assert.equal(ran.detail.findings, 16);
  assert.equal(ran.source, "typed-kind");

  const empty = classifyRoundFact(
    fact({ value: { fired: true, triggerState: "fired", findings: 0, exit: 0 }, state: "verified", reason: "deep scan ran: 0 structured finding(s)" }),
    rec(), "r",
  );
  assert.equal(empty.cls, "ran-empty", "an empty success is `ran-empty`, ⛔ not a blocked/not-due state");

  const failedRun = classifyRoundFact(
    fact({ value: { fired: true, triggerState: "fired", exit: 0 }, state: "failed", reason: "unparseable probe output (exit 0)" }),
    rec(), "r",
  );
  assert.equal(failedRun.cls, "failed");

  // fired:false + blocked (halted / instrument absent / spec unreadable) is NOT a zero-finding success.
  const blocked = classifyRoundFact(
    fact({ value: { fired: false, triggerState: "blocked" }, state: "not-evaluated", reason: "halted: probe spawn suppressed" }),
    rec(), "r",
  );
  assert.equal(blocked.cls, notEvaluated("fact-outcome-unknown"));
  assert.equal(blocked.source, "typed-kind");

  // Records older than `triggerState` carry only `fired`. A fired run is still classifiable…
  const legacyFired = classifyRoundFact(
    fact({ value: { fired: true, findings: 16 }, state: "verified", reason: "deep scan ran: 16 structured finding(s)" }),
    rec(), "r",
  );
  assert.equal(legacyFired.cls, "ran-with-clusters");
  assert.equal(legacyFired.source, "typed-kind");
  // …but `fired:false` alone does NOT say WHY it did not fire (window vs halt vs absent instrument) ⇒
  // `unknown`, ⛔ never `not-due` (硬规则 3b: an unreadable cause is not a passing-looking value).
  const legacyNotFired = classifyRoundFact(
    fact({ value: { fired: false }, state: "not-evaluated", reason: "within durable last-run window (ran 114m ago) — not re-fired" }),
    rec(), "r",
  );
  assert.equal(legacyNotFired.cls, notEvaluated("fact-outcome-unknown"));
});

test("classifyRounds counts WHICH reading produced the classes (typed and prose are not one number)", () => {
  const carrier = {
    rel: "r", file: "r", present: true, lines: 2, malformed_lines: 0, reason: null,
    records: [
      { rec: { ts: "2026-10-12T00:00:00Z", facts: [{ name: "x", state: "verified", value: { outcome: "ran-empty" }, reason: "ran" }] }, line: 1 },
      { rec: { ts: "2026-10-13T00:00:00Z", facts: [{ name: "x", state: "not-evaluated", value: {}, reason: "not due: x" }] }, line: 2 },
    ],
  };
  const out = classifyRounds(carrier, "x", null);
  assert.deepEqual(out.classes, { "ran-empty": 1, "not-due": 1 });
  assert.deepEqual(out.sources, { "typed-outcome": 1, "legacy-prose": 1 });
  assert.deepEqual(out.rows.map((r) => r.source), ["typed-outcome", "legacy-prose"]);
});

test("the report's --json exposes the class sources for the routine it classified", () => {
  const root = tmpdir("typed-rounds");
  git(root, ["init", "-q", "-b", "develop"]);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  writeJsonl(root, ".quay/quality-round.jsonl", [
    { ts: "2026-10-12T00:00:00Z", round: 1, facts: [{ name: "open-semantic-discovery", state: "verified", value: { outcome: "ran-with-clusters" }, reason: "ran: 2 findings" }] },
    { ts: "2026-10-13T00:00:00Z", round: 2, facts: [{ name: "open-semantic-discovery", state: "not-evaluated", value: {}, reason: "not due: within window" }] },
  ]);
  const report = runReport(root);
  const rounds = report.hosts[0].rounds;
  assert.deepEqual(rounds.classes, { "ran-with-clusters": 1, "not-due": 1 });
  assert.deepEqual(rounds.sources, { "typed-outcome": 1, "legacy-prose": 1 });
  assert.equal(rounds.rows[0].source, "typed-outcome");
  fs.rmSync(root, { recursive: true, force: true });
});

test("an unrecognised Fact keeps its own reason in the class name rather than joining a named bucket", () => {
  const c = classifyRoundFact(fact({ state: "failed", reason: "some brand-new refusal nobody has seen" }), rec(), "r");
  assert.ok(c.cls.startsWith(UNCLASSIFIED_PREFIX), `expected an unclassified(…) class, got ${c.cls}`);
  assert.match(c.cls, /some brand-new refusal/);
  assert.equal(c.reason, "some brand-new refusal nobody has seen", "the verbatim reason is the citation");
  assert.ok(!(ROUND_CLASSES).includes(c.cls), "an unclassified shape must not wear a declared class name");
});

test("classifyRounds counts every Fact separately and windows on the round carrier's own ts", () => {
  const records = [
    { rec: { ts: "2026-10-12T00:00:00Z", facts: [{ name: "x", state: "verified", value: { kind: "scan-round", clusters: { total: 2 } }, reason: "ran" }] }, line: 1 },
    { rec: { ts: "2026-10-14T00:00:00Z", facts: [{ name: "x", state: "not-evaluated", value: {}, reason: "not due: ran 1m ago" }] }, line: 2 },
    { rec: { ts: "2026-10-15T00:00:00Z", facts: [{ name: "other", state: "verified", value: {}, reason: "not mine" }] }, line: 3 },
  ];
  const carrier = { rel: "r", file: "r", present: true, lines: 3, records, malformed_lines: 0, reason: null };
  const all = classifyRounds(carrier, "x", null);
  assert.deepEqual(all.classes, { "ran-with-clusters": 1, "not-due": 1 });
  assert.equal(all.records_examined, 2, "only rounds carrying a Fact for THIS routine are examined");
  const windowed = classifyRounds(carrier, "x", "2026-10-13T00:00:00Z");
  assert.deepEqual(windowed.classes, { "not-due": 1 }, "--since is exclusive of earlier rounds");
});

test("a partially-unreadable round carrier reports NOT-EVALUATED instead of counts over a truncated population", () => {
  const carrier = { rel: "r", file: "r", present: true, lines: 2, records: [], malformed_lines: 1, reason: null };
  const out = classifyRounds(carrier, "x", null);
  assert.match(String(out.not_evaluated), /^not-evaluated:round-carrier-partial:/);
  assert.deepEqual(out.classes, {}, "no counts are printed from a truncated read");
});

// ── ③ READERS: absence is its own value ───────────────────────────────────────────────────────────

test("readCarrier distinguishes 'absent' from 'unreadable' from 'present but empty'", () => {
  const root = tmpdir("carriers");
  const absent = readCarrier(root, ".quay/nope.jsonl");
  assert.equal(absent.present, false);
  assert.equal(absent.reason, null, "an ABSENT carrier is a reportable fact, not a read error");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay/empty.jsonl"), "");
  const empty = readCarrier(root, ".quay/empty.jsonl");
  assert.equal(empty.present, true);
  assert.equal(empty.records.length, 0);
  fs.writeFileSync(path.join(root, ".quay/bad.jsonl"), '{"a":1}\nnot json\n{"b":2}\n');
  const partial = readCarrier(root, ".quay/bad.jsonl");
  assert.equal(partial.records.length, 2);
  assert.equal(partial.malformed_lines, 1, "the unparseable line is COUNTED, never silently dropped");
  assert.equal(partial.records[1].line, 3, "line numbers are the 1-based citation the chain carries");
  fs.rmSync(root, { recursive: true, force: true });
});

test("sharedCheckoutOf refuses (rather than guessing) a root that is not a git repo", () => {
  const root = tmpdir("nogit");
  const r = sharedCheckoutOf(root);
  assert.equal(r.ok, false);
  assert.match(String(r.reason), /git-rev-parse-exited/);
  assert.equal(r.root, null, "an unresolvable shared checkout is null, never the caller's cwd");
  fs.rmSync(root, { recursive: true, force: true });
});

test("isOnBranch answers `null` when the question could not be ASKED, and only 1 means `no`", () => {
  const taskId = "gap-fixture-fix-landed";
  const { root, sha } = repoWithLandedFix(taskId);
  assert.equal(isOnBranch(root, sha, "develop"), true);
  assert.equal(isOnBranch(root, sha, "no-such-branch"), null, "git exit 128 is `could not ask`, NOT `not an ancestor`");
  assert.equal(isOnBranch(root, "0".repeat(40), "develop"), null, "an unknown sha could not be asked about");
  fs.rmSync(root, { recursive: true, force: true });
});

test("originClassOf makes `unknown` its own value and never folds it into the autonomous count", () => {
  const origins = ["autonomous-routine", "autonomous-experiment", "operator", "user", "mechanical-instrument"];
  const autonomous = ["autonomous-routine", "autonomous-experiment"];
  assert.equal(originClassOf("autonomous-routine", origins, autonomous), "autonomous");
  assert.equal(originClassOf("operator", origins, autonomous), "known-non-autonomous");
  assert.equal(originClassOf(null, origins, autonomous), "unknown");
  assert.equal(originClassOf(undefined, origins, autonomous), "unknown");
  assert.equal(originClassOf("", origins, autonomous), "unknown");
  assert.equal(originClassOf("something-else-entirely", origins, autonomous), "unknown", "out-of-vocabulary is NOT silently a known origin");
});

test("parseHostSpec fails closed on a malformed --host instead of inventing a name or a root", () => {
  assert.deepEqual(parseHostSpec("quay=/x"), { name: "quay", root: "/x" });
  assert.deepEqual(parseHostSpec("a=b=c"), { name: "a", root: "b=c" }, "only the FIRST `=` splits — a path may contain `=`");
  assert.ok("error" in parseHostSpec("no-equals"));
  assert.ok("error" in parseHostSpec("=root"));
  assert.ok("error" in parseHostSpec("name="));
});

// ── ④ AC4: the origin enumeration, end to end through the CLI ─────────────────────────────────────

test("AC4: unknown origin is its own count and the autonomous share excludes it from the denominator", () => {
  const root = tmpdir("origins");
  git(root, ["init", "-q", "-b", "develop"]);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const mk = (id, origin) => ({
    kind: "portfolio_finding",
    id: `portfolio_finding-${id}`,
    finding_id: id,
    origin,
    components: [`${id}.ts`],
    outcome: "supported",
    fix_task: null,
    fix_landed_commit: null,
    fix_landed_reason: "NO_FIX_TASK",
    recurred: false,
    recurred_reason: "NO_LATER_OUTCOME_ON_SAME_COMPONENTS",
    duplicate_of: null,
    ts: "2026-09-30T00:00:00.000Z",
  });
  writeJsonl(root, ".quay/discovery-portfolio.jsonl", [
    mk("A", "autonomous-routine"),
    mk("B", "autonomous-experiment"),
    mk("C", "operator"),
    mk("D", null), // no recorded origin
    mk("E", "not-in-the-vocabulary"), // a value the vocabulary does not contain
  ]);
  const host = runReport(root).hosts[0];
  const o = host.origins;
  assert.equal(o.counts["autonomous-routine"], 1);
  assert.equal(o.counts["autonomous-experiment"], 1);
  assert.equal(o.counts.operator, 1);
  assert.equal(o.unknown, 2, "both the absent origin AND the out-of-vocabulary value are `unknown`");
  assert.equal(o.known_total, 3, "the denominator is findings with a KNOWN origin");
  assert.equal(o.autonomous, 2);
  assert.equal(o.autonomous_share, Number((2 / 3).toFixed(6)), "autonomous / known — not autonomous / all");
  assert.notEqual(o.autonomous_share, Number((2 / 5).toFixed(6)), "unknown must not be in the denominator");
  // …and the same enumeration over the RAW line population is reported beside it, not instead of it.
  assert.equal(o.over_carrier_lines.unknown, 2);
  assert.equal(o.over_carrier_lines.known_total, 3);
  fs.rmSync(root, { recursive: true, force: true });
});

// ── ⑤ AC1/AC2 shape: an absent Portfolio is `0 findings` with a reason, never an error or success ──

test("AC2 shape: a host with no Portfolio reads 0 findings with an explicit reason — not an error, not success", () => {
  const root = tmpdir("noportfolio");
  git(root, ["init", "-q", "-b", "develop"]);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  writeJsonl(root, ".quay/quality-round.jsonl", [
    {
      ts: "2026-10-13T01:00:00Z",
      round: 1,
      run_id: "g",
      facts: [{ name: "open-semantic-discovery", state: "not-evaluated", value: { enabled: true }, reason: "budget-usd-24h: $31 in the trailing 24h >= max_usd_per_24h $30 — nothing spawned" }],
    },
  ]);
  const host = runReport(root).hosts[0];
  assert.equal(host.portfolio.findings_only.count, 0);
  assert.equal(host.findings.length, 0, "an absent carrier yields an EMPTY chain list");
  assert.equal(host.portfolio.read_reason, notEvaluated(".quay/discovery-portfolio.jsonl").replace("not-evaluated:.quay", "not-evaluated:portfolio-carrier-absent:.quay"));
  assert.equal(host.origins.autonomous_share, null, "a share over 0 known origins is NOT-EVALUATED, never 0 or 1");
  // The round table is what explains WHY there are no findings here.
  assert.equal(host.rounds.classes["budget-blocked(usd)"], 1);
  assert.ok(host.rounds.records_examined > 0);
  fs.rmSync(root, { recursive: true, force: true });
});

test("the chain reports the furthest link REACHED, so an unfinished chain is not a blank", () => {
  const taskId = "gap-fixture-fix-landed";
  const { root } = repoWithLandedFix(taskId);
  writeJsonl(root, ".quay/discovery-portfolio.jsonl", [
    {
      kind: "portfolio_finding",
      id: "portfolio_finding-fixture0003",
      finding_id: "F-partial",
      origin: "operator",
      origin_carrier: ".quay/open-semantic-discovery-findings.jsonl",
      origin_ref: "open-semantic-discovery@2026-09-30T00:00:00.000Z#1",
      components: ["a.ts"],
      outcome: "supported",
      fix_task: taskId,
      fix_landed_commit: null,
      fix_landed_reason: null,
      recurred: false,
      recurred_reason: "NO_LATER_OUTCOME_ON_SAME_COMPONENTS",
      duplicate_of: null,
      ts: "2026-09-30T00:00:00.000Z",
    },
    {
      kind: "portfolio_finding",
      id: "portfolio_finding-fixture0004",
      finding_id: "F-noverdict",
      origin: "operator",
      origin_carrier: ".quay/open-semantic-discovery-findings.jsonl",
      origin_ref: "open-semantic-discovery@2026-09-30T00:00:00.000Z#1",
      components: ["a.ts"],
      outcome: "supported",
      fix_task: null,
      fix_landed_commit: null,
      fix_landed_reason: "NO_FIX_TASK",
      recurred: false,
      recurred_reason: "NO_LATER_OUTCOME_ON_SAME_COMPONENTS",
      duplicate_of: null,
      ts: "2026-09-30T00:00:00.000Z",
    },
  ]);
  writeJsonl(root, ".quay/open-semantic-discovery-findings.jsonl", [
    {
      kind: "cluster",
      ts: "2026-09-30T00:00:00.000Z",
      record_id: "open-semantic-discovery@2026-09-30T00:00:00.000Z#1",
      concept_kind: "duplication",
      components: ["a.ts"],
      verifier_verdict: "supported",
      refutation_verdict: "supported",
      confirmed: true,
    },
  ]);
  const host = runReport(root).hosts[0];
  const partial = findingBy(host, "F-partial");
  // verifier/refuter resolved from the OSD carrier BY ID, and the merge re-derived from git because the
  // row carried a task but no commit — so this chain reaches `merge`.
  assert.equal(partial.verifier, "supported");
  assert.equal(partial.refuter, "supported");
  assert.equal(partial.verifier_source.line, 1, "the verdict cites the carrier line it was read from");
  assert.equal(partial.merge_commit.on_branch, true);
  assert.equal(partial.chain.furthest_link, "effect", "merge resolved from git ⇒ the chain goes on to the effect");
  const noTask = findingBy(host, "F-noverdict");
  assert.equal(noTask.chain.furthest_link, "refuter", "with no task the chain stops after the refuter");
  assert.deepEqual(noTask.chain.missing, ["task", "merge", "effect"]);
  assert.equal(noTask.task_id, notEvaluated("no-fix-task-on-the-row"));
  fs.rmSync(root, { recursive: true, force: true });
});

test("a record with NO subject is never keyed: an empty component list must not produce a matchable key", () => {
  // MEASURED defect this pins: the routine-findings carrier keys its findings by `files`, not
  // `components`. Deriving the concept key from such an origin record yields `<default-kind>|` — a
  // NON-NULL key over an EMPTY subject, which would then match every other subject-less finding as "the
  // same concept". A finding that cannot be keyed must say so, not carry a key that matches everything.
  const root = tmpdir("nosubject");
  git(root, ["init", "-q", "-b", "develop"]);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  writeJsonl(root, ".quay/routine-findings.jsonl", [
    {
      kind: "finding",
      routine: "semantic-dedup-scan",
      runId: "semantic-dedup-scan-1",
      findingId: "some-twin",
      // ⛔ `files`, NOT `components` — exactly the real shape.
      files: ["plugin/scripts/a.ts", "plugin/scripts/b.ts"],
      verdict: "real-duplication",
      ts: "2026-09-30T00:00:00.000Z",
    },
  ]);
  writeJsonl(root, ".quay/discovery-portfolio.jsonl", [
    {
      kind: "portfolio_finding",
      id: "portfolio_finding-nosubject",
      finding_id: "F-nosubject",
      origin: "autonomous-routine",
      origin_ref: "semantic-dedup-scan-1#some-twin",
      origin_carrier: ".quay/routine-findings.jsonl",
      // ⛔ no `components` on the row either, and no `concept_key`.
      outcome: "supported",
      fix_task: null,
      fix_landed_commit: null,
      fix_landed_reason: "NO_FIX_TASK",
      recurred: false,
      recurred_reason: "NO_LATER_OUTCOME_ON_SAME_COMPONENTS",
      duplicate_of: null,
      ts: "2026-09-30T00:00:00.000Z",
    },
  ]);
  const f = findingBy(runReport(root).hosts[0], "F-nosubject");
  // ⛔ `not-evaluated:<reason>`, never `null` and never `<none>`: an identity that could not be derived
  // is a NAMED absence, so a consumer cannot read it as "a real key that happens to be empty" (AC2).
  assert.match(String(f.concept_key), /^not-evaluated:/, "an empty subject must yield an explicit not-evaluated key, never a key that matches everything");
  assert.match(String(f.concept_key), /non-empty-subject/);
  assert.equal(f.concept_key_from, null);
  // The verdict link still resolves — the record WAS found; it is only the SUBJECT that is absent.
  assert.equal(f.verifier, "real-duplication");
  assert.equal(f.verifier_source.line, 1);
  fs.rmSync(root, { recursive: true, force: true });
});

// ── ⑥ read-only / deterministic contract ──────────────────────────────────────────────────────────

test("the report writes NOTHING: carrier bytes are identical before and after", () => {
  const { root } = fixtureFinding({ laterTs: "2026-10-02T00:00:00.000Z" });
  const snap = () => {
    const out = {};
    for (const rel of [".quay/discovery-portfolio.jsonl", ".quay/open-semantic-discovery-findings.jsonl"]) {
      out[rel] = fs.readFileSync(path.join(root, rel), "utf8");
    }
    return out;
  };
  const before = snap();
  const one = runReport(root);
  const after = snap();
  assert.deepEqual(after, before, "no carrier may be written by the report");
  // Determinism: same carriers ⇒ byte-identical output (no wall-clock `now` enters it).
  const two = runReport(root);
  assert.equal(JSON.stringify(one), JSON.stringify(two), "two runs over unchanged carriers must agree byte for byte");
  fs.rmSync(root, { recursive: true, force: true });
});

test("`--json` survives a PIPE larger than the OS pipe buffer, instead of truncating", () => {
  // MEASURED defect this pins: with `process.exit(main())` the JSON was TRUNCATED through a pipe
  // (91,646 bytes to a file vs 73,392 through the pipe) and the consumer's parse failed — while the
  // file-redirected run looked perfect. A report whose machine output silently truncates is worse than
  // no machine output at all.
  //
  // The fixture is made LARGER THAN THE 64 KiB PIPE BUFFER on purpose: below that size the whole
  // document can sit in the kernel buffer and the run looks fine even with the bug, so a small fixture
  // would be a test that cannot fail.
  const root = tmpdir("bigpipe");
  git(root, ["init", "-q", "-b", "develop"]);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const rows = [];
  for (let i = 0; i < 400; i++) {
    rows.push({
      kind: "portfolio_finding",
      id: `portfolio_finding-pipe${i}`,
      finding_id: `F-pipe-${i}`,
      origin: "operator",
      components: [`plugin/scripts/component-with-a-longish-name-${i}.ts`, `plugin/scripts/second-${i}.ts`],
      outcome: "supported",
      fix_task: null,
      fix_landed_commit: null,
      fix_landed_reason: "NO_FIX_TASK",
      recurred: false,
      recurred_reason: "NO_LATER_OUTCOME_ON_SAME_COMPONENTS",
      duplicate_of: null,
      ts: "2026-09-30T00:00:00.000Z",
    });
  }
  writeJsonl(root, ".quay/discovery-portfolio.jsonl", rows);

  const viaPipe = spawnSync("bash", ["-c", `${process.execPath} --experimental-strip-types '${SCRIPT}' '--host=fixture=${root}' --json 2>/dev/null | cat`], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  assert.equal(viaPipe.status, 0, viaPipe.stderr);
  assert.ok(viaPipe.stdout.length > 64 * 1024, `payload must exceed the pipe buffer (got ${viaPipe.stdout.length} bytes)`);
  const parsed = JSON.parse(viaPipe.stdout); // ← throws if the pipe truncated the document
  assert.equal(parsed.hosts.length, 1);
  assert.equal(parsed.hosts[0].findings.length, 400, "every chain row survived the pipe");
  fs.rmSync(root, { recursive: true, force: true });
});

test("a usage error exits 2 rather than printing an empty report", () => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", SCRIPT, "--host=broken"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--host expects <name>=<root>/);
  assert.equal(r.stdout, "", "no report is printed when the inputs were rejected");
});

test("LINK_ORDER is the AC3 chain, in the order the task states it", () => {
  assert.deepEqual([...LINK_ORDER], ["carrier", "verifier", "refuter", "task", "merge", "effect"]);
});

// ── ② THE TWO REPORT NEGATIVE CONTROLS (Plan: a mutated report input must never read as closed/pass) ──
//
// These were the Plan's SHARED-fixture requirement: (a) deleting `kind` from a report input, and
// (b) breaking the finding→task join. Each must surface an explicit `not-evaluated` (or a failure) —
// ⛔ neither may leave the report looking clean. Both controls run the REAL CLI over a REAL git repo
// (the same fixture the AC5 cases use), and each carries its own positive control so the property is
// takeable-false: the unmutated fixture MUST close, otherwise "the mutation did not close" proves
// nothing (硬规则 2's zero-count half).

test("report negative control (a): deleting `kind` from a portfolio line is `not-evaluated`, never a silent drop", () => {
  const { root } = fixtureFinding({ laterTs: "2026-09-30T12:00:00.000Z" });

  // POSITIVE CONTROL — the unmutated fixture: the chain closes and the carrier has no label-less line.
  const clean = runReport(root);
  const cleanHost = clean.hosts[0];
  assert.equal(cleanHost.portfolio.kindless_lines, 0);
  assert.equal(cleanHost.portfolio.not_evaluated, null, "an unmutated portfolio must carry no not-evaluated reading");
  const cleanFinding = findingBy(cleanHost, "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  assert.ok(cleanFinding, "premise: the fixture finding is in the chain");
  assert.equal(cleanFinding.chain.closed, true, "premise: the unmutated fixture DOES close — otherwise the mutation proves nothing");

  // MUTATION — delete `kind` from the (single) portfolio finding line.
  const rel = path.join(root, ".quay", "discovery-portfolio.jsonl");
  const rows = fs.readFileSync(rel, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  const mutated = rows.map((r) => { const { kind, ...rest } = r; return rest; });
  fs.writeFileSync(rel, mutated.map((r) => `${JSON.stringify(r)}\n`).join(""));

  const report = runReport(root);
  const host = report.hosts[0];
  const carrier = host.carriers.find((c) => c.rel === ".quay/discovery-portfolio.jsonl");
  assert.equal(carrier.kindless_lines, 1, "the label-less line must be COUNTED on the carrier");
  assert.equal(host.portfolio.kindless_lines, 1);
  // ⛔ the label-less line is NOT an overlay line (the old `records − findings` arithmetic laundered it
  // into the same bucket as a domain assignment)…
  assert.equal(host.portfolio.overlay_lines, 0, "a label-less finding must not be counted as an overlay");
  // …and the report says, in words, that it could not be read whole.
  assert.match(String(host.portfolio.not_evaluated), /^not-evaluated:portfolio-lines-without-kind:1$/);
  // ⛔ NOTHING may read as closed out of a population it could not classify.
  assert.equal(host.portfolio.chain_population, 0, "a role-less line is not a finding the chain can judge");
  assert.equal(host.findings.filter((f) => f.chain.closed).length, 0);
});

test("report negative control (b): a fix_task that does not resolve BREAKS the chain (no closed:true on a broken join)", () => {
  const { root } = fixtureFinding({ laterTs: "2026-09-30T12:00:00.000Z" });

  // POSITIVE CONTROL — the task file exists ⇒ the join is valued and the chain closes.
  const clean = runReport(root);
  const cleanFinding = findingBy(clean.hosts[0], "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  assert.equal(cleanFinding.task_status, "done");
  assert.equal(cleanFinding.chain.closed, true);

  // MUTATION — the named fix task no longer resolves (renamed / never landed). Removing the working-tree
  // file is enough: the report reads the store, not the commit.
  fs.rmSync(path.join(root, "tasks", "gap-fixture-fix-landed.md"));

  const report = runReport(root);
  const f = findingBy(report.hosts[0], "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  assert.ok(f, "the finding itself is still in the chain");
  // The JOIN is a reading, not the row's id string: an id that resolves to nothing is not-evaluated…
  assert.match(String(f.task_status), /^not-evaluated:no-task-file:/);
  assert.match(String(f.task_id), /^not-evaluated:/, "the task LINK must carry the broken-join reason, not the bare id");
  assert.equal(f.chain.complete, false);
  assert.ok(f.chain.missing.includes("task"), `the broken join must be named in missing[] (got ${JSON.stringify(f.chain.missing)})`);
  // ⛔ and the finding therefore cannot be closed/passed.
  assert.equal(f.chain.closed, false);
  assert.match(String(f.chain.closed_reason), /LINKS_NOT_VALUED/);
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// THE ROUTINE-FINDING LINEAGE
// (task gap-routine-finding-task-effect-lineage)
//
// Six links, each its own state: finding → filing/task → task lifecycle → worker/fan-in/gate → merge →
// post-merge effect. The positive case below proves the chain CAN close (so «the mutation did not
// close» means something — 硬规则 2's zero-count half); each case after it removes EXACTLY ONE link and
// asserts that link is `not-evaluated` while the others keep their values and the chain never closes.
// ══════════════════════════════════════════════════════════════════════════════════════════════════

const ROUTINE = "semantic-dedup-scan";
const R_TASK = "gap-routine-semantic-dedup-scan-fixture-twin";
const R_FINDING = "fixture-twin";
const R_KEY = `${ROUTINE}|${R_FINDING}`;

/** A REAL git repo + REAL carriers for one routine concept with EVERY link present. The only knobs are
 *  the later scan (the observation window the effect reading depends on) and whether that scan carries
 *  the same concept again. Every other link is built from the carrier shapes the producers actually
 *  write (measured on this host 2026-12-10) — ⛔ not from a shape convenient for the reader.
 *
 *  For the NUMERIC metric-effect tests (task gap-routine-effect-metric-postmerge) three more knobs are
 *  available, all defaulting to today's exact behaviour so every pre-existing test is unchanged:
 *    · `prediction`     — the fix task's verbatim `## Effect Prediction` body (defaults to the
 *                         recurrence prediction);
 *    · `laterInventory` — the `inventory` map the later `scan-round` writes. Real rounds carry one
 *                         (`{"files:plugin/scripts": 347, …}`); a round WITHOUT one is also a real state
 *                         (the older probes wrote none) and is the «scan ran but measured nothing» arm.
 *    · `laterProbe`     — the later round's `probe`, the instrument identity the reading is checked against. */
function routineFixture({
  laterScanTs = "2026-10-05T00:00:00.000Z",
  laterCarriesConcept = false,
  prediction = PREDICT_NO_RECURRENCE,
  laterInventory = null,
  laterProbe = ROUTINE,
} = {}) {
  const taskId = R_TASK;
  const { root, sha } = repoWithLandedFix(taskId, { date: "2026-10-01T00:00:00Z", prediction });
  const findingRecord = (extra = {}) => ({
    ts: "2026-09-30T00:00:00.000Z",
    kind: "finding",
    routine: ROUTINE,
    probe: ROUTINE,
    runId: "semantic-dedup-scan-1",
    findingId: R_FINDING,
    concept_key: R_KEY,
    dupKind: "same-symbol-multi-file",
    symbols: ["walk"],
    files: ["plugin/scripts/a.ts:1"],
    verdict: "real-duplication",
    rationale: "fixture: two files define the same walk",
    suggestedAction: "extract",
    ...extra,
  });
  const records = [
    { ts: "2026-09-30T00:00:00.000Z", kind: "scan-round", routine: ROUTINE, probe: ROUTINE, runId: "semantic-dedup-scan-1", findings: 1 },
    findingRecord(),
    {
      ts: "2026-09-30T00:00:00.000Z", kind: "filing-round", routine: ROUTINE, probe: ROUTINE, runId: "semantic-dedup-scan-1",
      evaluated: true, candidates: 1, filed: [taskId], rejected: [],
      dedup_state: [{ findingId: R_FINDING, taskId, accepted: true, state: "novel", matchedKey: "symbols:walk", reason: "accepted: actionable, novel, within rate" }],
    },
  ];
  if (laterScanTs !== null) {
    records.push({
      ts: laterScanTs, kind: "scan-round", routine: ROUTINE, probe: laterProbe, runId: "semantic-dedup-scan-2",
      findings: laterCarriesConcept ? 1 : 0,
      ...(laterInventory === null ? {} : { inventory: laterInventory }),
    });
    if (laterCarriesConcept) records.push(findingRecord({ ts: laterScanTs, runId: "semantic-dedup-scan-2" }));
  }
  writeJsonl(root, ".quay/routine-findings.jsonl", records);
  writeJsonl(root, ".quay/task-status-events.jsonl", [
    { schema: "task-status-event/v1", seq: 1, taskId, from: null, to: "todo", kind: "create", at: "2026-09-30T00:10:00.000Z", actor: { kind: "cli" } },
    { schema: "task-status-event/v1", seq: 2, taskId, from: "todo", to: "ready", kind: "promote", at: "2026-09-30T00:20:00.000Z", actor: { kind: "promotion-driver" } },
    { schema: "task-status-event/v1", seq: 3, taskId, from: "ready", to: "done", kind: "complete", at: "2026-10-01T00:00:00.000Z", actor: { kind: "quay-driver" } },
  ]);
  writeJsonl(root, ".quay/worker-outcome.jsonl", [
    { ts: "2026-09-30T23:00:00.000Z", task: taskId, final_state: "completed", exit_code: 0, timed_out: false, started_at: "2026-09-30T22:00:00.000Z", ended_at: "2026-09-30T23:00:00.000Z", run_id: "wk-fixture" },
  ]);
  writeJsonl(root, ".quay/fan-in-step-trace.jsonl", [
    { event: "step-end", step: "merge-develop", task: taskId, runId: "wk-fixture", ts: "2026-09-30T23:05:00.000Z", ok: true, mergeTarget: "develop" },
    { event: "step-end", step: "ff", task: taskId, runId: "wk-fixture", ts: "2026-09-30T23:10:00.000Z", ok: true, mergeTarget: "develop" },
  ]);
  writeJsonl(root, ".quay/gate-events.jsonl", [
    { id: "g1", item_id: taskId, pipeline_id: taskId, gate: "ac-gate", actor: "quay-driver", verdict: "pass", timestamp: "2026-09-30T23:09:00.000Z", payload: {} },
    { id: "g2", item_id: taskId, pipeline_id: taskId, gate: "complete", actor: "quay-driver", verdict: "pass", timestamp: "2026-09-30T23:10:00.000Z", payload: { from: "ready", to: "done" } },
  ]);
  return { root, sha, taskId };
}

/** Drop the record(s) of one kind from a JSONL carrier in a fixture. */
function dropRecords(root, rel, predicate) {
  const file = path.join(root, rel);
  const rows = fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  fs.writeFileSync(file, rows.filter((r) => !predicate(r)).map((r) => `${JSON.stringify(r)}\n`).join(""));
}

const conceptByKey = (host, key) => host.routine_lineage.concepts.find((c) => c.concept_key === key);

test("ROUTINE_LINK_ORDER is the six-link chain the task states, in order", () => {
  assert.deepEqual([...ROUTINE_LINK_ORDER], ["finding", "filing", "task_lifecycle", "worker_fan_in_gate", "merge", "post_merge_effect"]);
  assert.equal(ROUTINE_SOURCE_PATH, "routine-carriers-direct");
});

test("routine lineage positive control: all six links are values ⇒ the chain is complete, and closed ONLY because the prediction matched", () => {
  const { root } = routineFixture();
  const host = runReport(root).hosts[0];
  const rl = host.routine_lineage;
  // THE DECLARED SOURCE PATH (AC1) is printed at the read boundary, with the Portfolio explicitly NOT used.
  assert.equal(rl.source_path, "routine-carriers-direct");
  assert.equal(rl.source_declaration.choice, "routine-carriers-direct");
  assert.equal(rl.source_declaration.portfolio_projection_used, false);
  assert.match(String(rl.source_declaration.not_a_duplicate_source), /never reads the Portfolio/);
  assert.equal(rl.not_evaluated, null);

  const c = conceptByKey(host, R_KEY);
  assert.ok(c, `the fixture concept must be in the lineage (got ${rl.concepts.map((x) => x.concept_key).join(", ")})`);
  assert.deepEqual(c.chain.missing, []);
  assert.equal(c.finding.evaluated, true);
  assert.equal(c.filing.join, "dedup_state");
  assert.equal(c.filing.task_id, R_TASK);
  // the four sub-readings of the execution link are SEPARATE fields, not one boolean (AC1).
  assert.equal(c.worker_fan_in_gate.worker.final_state, "completed");
  assert.deepEqual(c.worker_fan_in_gate.fan_in.steps_completed, ["merge-develop", "ff"]);
  assert.equal(c.worker_fan_in_gate.gate.failed.length, 0);
  assert.equal(c.task_lifecycle.status, "done");
  assert.deepEqual(c.task_lifecycle.transitions.map((t) => t.to), ["todo", "ready", "done"]);
  assert.equal(c.merge.on_branch, true);
  assert.equal(c.post_merge_effect.recurrence.kind, "no-recurrence-after-fix");
  assert.equal(c.post_merge_effect.recurrence.scans_after_merge, 1);
  assert.equal(c.post_merge_effect.kind, "prediction-confirmed");
  assert.equal(c.chain.complete, true);
  assert.equal(c.chain.closed, true);
  fs.rmSync(root, { recursive: true, force: true });
});

test("routine lineage: the effect is measured against the scans AFTER the merge — the same concept recurring makes it `prediction-refuted`, not closed", () => {
  // The POSITIVE fixture's second arm: everything is identical except that the later scan CARRIES the
  // concept again. A reader that ignored recurrence would close both fixtures identically.
  const { root } = routineFixture({ laterCarriesConcept: true });
  const c = conceptByKey(runReport(root).hosts[0], R_KEY);
  assert.equal(c.post_merge_effect.recurrence.kind, "recurred-after-fix");
  assert.equal(c.post_merge_effect.kind, "prediction-refuted");
  assert.equal(c.chain.complete, true);
  assert.equal(c.chain.closed, false, "a concept that came back after the fix is NOT a closed loop");
  fs.rmSync(root, { recursive: true, force: true });
});

test("routine lineage: the same concept across TWO scans carries the SAME non-empty concept_key, run after run", () => {
  const { root } = routineFixture({ laterCarriesConcept: true });
  const first = conceptByKey(runReport(root).hosts[0], R_KEY);
  const second = conceptByKey(runReport(root).hosts[0], R_KEY);
  assert.equal(first.concept_key, R_KEY);
  assert.notEqual(first.concept_key, "");
  assert.equal(first.finding.scan_count, 2, "the concept was scanned twice and grouped as ONE concept");
  assert.equal(first.finding.scans.length, 2);
  // determinism: a second run of the SAME carriers gives the SAME identity (no wall clock, no ordering).
  assert.equal(second.concept_key, first.concept_key);
  fs.rmSync(root, { recursive: true, force: true });
});

test("routine lineage: an underivable identity is an explicit not-evaluated, never `<none>`", () => {
  const { root } = routineFixture();
  // Strip BOTH halves of the identity from the finding record: no findingId, no written concept_key.
  const file = path.join(root, ".quay/routine-findings.jsonl");
  const rows = fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  fs.writeFileSync(file, rows.map((r) => (r.kind === "finding" ? { ...r, findingId: null, concept_key: null } : r)).map((r) => `${JSON.stringify(r)}\n`).join(""));
  const host = runReport(root).hosts[0];
  const c = host.routine_lineage.concepts.find((x) => x.finding_id === null);
  assert.ok(c, "the record must still be reported (dropping it would be the silent loss this link exists to catch)");
  assert.match(String(c.concept_key), /^not-evaluated:/, "an underivable identity is named, not empty");
  assert.equal(c.chain.closed, false);
  // ⛔ NO identity field anywhere may carry the literal `<none>` (the old renderer's placeholder).
  const identityBlob = JSON.stringify(host.routine_lineage.concepts.map((x) => [x.concept_key, x.finding.finding_id, x.task_id, x.finding.finding_id]));
  assert.doesNotMatch(identityBlob, /<none>/);
  fs.rmSync(root, { recursive: true, force: true });
});

// ── EACH LINK MISSING → THAT LINK IS not-evaluated, THE OTHERS KEEP THEIR VALUES, NEVER CLOSED (AC1) ──
//
// One fixture per link. Each mutation removes exactly one piece of evidence, and the assertion is
// two-sided: the named link must be `not-evaluated` (so «missing» is a named state) AND the chain must
// not close (so missing evidence cannot read as a pass). The links BEFORE the mutation must stay valued,
// which is what makes «exposes each link state separately» takeable-false.

const MISSING_LINK_CASES = [
  {
    link: "finding",
    why: "the carrier holds the filing round but its `finding` record is gone",
    mutate: ({ root }) => dropRecords(root, ".quay/routine-findings.jsonl", (r) => r.kind === "finding"),
    stillValued: ["filing"],
  },
  {
    link: "filing",
    why: "the scan emitted a finding but no filing round ever recorded a disposition for it",
    mutate: ({ root }) => dropRecords(root, ".quay/routine-findings.jsonl", (r) => r.kind === "filing-round"),
    stillValued: ["finding"],
  },
  {
    link: "task_lifecycle",
    why: "the filing names a task whose file does not resolve (broken finding→task join)",
    mutate: ({ root }) => fs.rmSync(path.join(root, "tasks", `${R_TASK}.md`)),
    stillValued: ["finding", "filing"],
  },
  {
    link: "worker_fan_in_gate",
    why: "no worker-outcome record exists for the task",
    mutate: ({ root }) => writeJsonl(root, ".quay/worker-outcome.jsonl", []),
    stillValued: ["finding", "filing", "task_lifecycle"],
  },
  {
    link: "merge",
    why: "the task file has no `done` landing commit on develop",
    mutate: ({ root }) => git(root, ["commit", "-q", "--amend", "-m", "chore: fixture task, never landed"]),
    stillValued: ["finding", "filing", "task_lifecycle", "worker_fan_in_gate"],
  },
  {
    link: "post_merge_effect",
    why: "no scan of the routine ran after the merge (an EMPTY observation window, ⛔ not 'no recurrence')",
    mutate: ({ root }) => {
      dropRecords(root, ".quay/routine-findings.jsonl", (r) => r.runId === "semantic-dedup-scan-2");
    },
    stillValued: ["finding", "filing", "task_lifecycle", "worker_fan_in_gate", "merge"],
  },
];

for (const { link, why, mutate, stillValued } of MISSING_LINK_CASES) {
  test(`routine lineage: the \`${link}\` link missing (${why}) ⇒ not-evaluated, and the chain does NOT close`, () => {
    const fx = routineFixture();
    mutate(fx);
    const host = runReport(fx.root).hosts[0];
    const c = conceptByKey(host, R_KEY);
    assert.ok(c, "the concept must still be reported when one of its links is missing");
    assert.equal(linkValued(c[link]), false, `the ${link} link must be an explicit not-evaluated`);
    assert.ok(c.chain.missing.includes(link), `missing[] must name ${link} (got ${JSON.stringify(c.chain.missing)})`);
    for (const other of stillValued) {
      assert.equal(linkValued(c[other]), true, `the links BEFORE the missing one keep their values — ${other} must stay valued`);
    }
    assert.equal(c.chain.complete, false);
    assert.equal(c.chain.closed, false, "missing evidence must never read as closed/pass");
    fs.rmSync(fx.root, { recursive: true, force: true });
  });
}

test("routine lineage negative control (a): deleting `kind` from the routine carrier is not-evaluated, and NOTHING closes", () => {
  const fx = routineFixture();
  const healthy = conceptByKey(runReport(fx.root).hosts[0], R_KEY);
  assert.equal(healthy.chain.closed, true, "premise: the unmutated fixture DOES close — otherwise the mutation proves nothing");

  dropRecords(fx.root, ".quay/routine-findings.jsonl", (r) => r.kind === "finding" || r.kind === "filing-round");
  // Put the records back WITHOUT their `kind` label: they parse, so only the role is lost.
  const file = path.join(fx.root, ".quay/routine-findings.jsonl");
  const rows = fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  fs.writeFileSync(file, [
    ...rows,
    { ts: "2026-09-30T00:00:00.000Z", routine: ROUTINE, runId: "semantic-dedup-scan-1", findingId: R_FINDING, verdict: "real-duplication" },
    { ts: "2026-09-30T00:00:00.000Z", routine: ROUTINE, runId: "semantic-dedup-scan-1", filed: [R_TASK] },
  ].map((r) => `${JSON.stringify(r)}\n`).join(""));

  const host = runReport(fx.root).hosts[0];
  assert.match(String(host.routine_lineage.not_evaluated), /^not-evaluated:routine-carrier-lines-without-kind:2$/);
  assert.equal(host.routine_lineage.concepts.filter((c) => c.chain.closed).length, 0, "no chain may close over a population it could not classify");
  assert.equal(host.routine_lineage.counts.closed, 0);
  fs.rmSync(fx.root, { recursive: true, force: true });
});

test("routine lineage negative control (b): a broken finding→task join is an explicit not-evaluated, never a closed chain", () => {
  const fx = routineFixture();
  // The filing round names a task that does not exist. Nothing else changes.
  const file = path.join(fx.root, ".quay/routine-findings.jsonl");
  const rows = fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  fs.writeFileSync(file, rows.map((r) => {
    if (r.kind !== "filing-round") return r;
    return { ...r, filed: ["gap-routine-semantic-dedup-scan-never-filed"], dedup_state: [{ findingId: R_FINDING, taskId: "gap-routine-semantic-dedup-scan-never-filed", accepted: true, state: "novel", matchedKey: "symbols:walk" }] };
  }).map((r) => `${JSON.stringify(r)}\n`).join(""));

  const c = conceptByKey(runReport(fx.root).hosts[0], R_KEY);
  assert.equal(c.filing.task_id, "gap-routine-semantic-dedup-scan-never-filed", "the JOIN is readable — it is the task it names that is gone");
  assert.match(String(c.task_lifecycle), /^not-evaluated:no-task-file:/);
  assert.equal(c.chain.closed, false);
  assert.ok(c.chain.missing.includes("task_lifecycle"));
  fs.rmSync(fx.root, { recursive: true, force: true });
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// ⑥ THE NUMERIC ARCHITECTURE-METRIC EFFECT (task gap-routine-effect-metric-postmerge)
//
// «The concept did not recur» is NOT «the number the finding was filed about reached its target». A fix
// can be complete, non-recurring, and the metric can still sit outside the bound — so the two readings
// are judged independently and printed beside each other. These fixtures make each of the four ACs
// able to take a false value:
//   · AC2 — one POST-MERGE `scan-round` inventory number, compared against the prediction's
//     comparator/target, in three DISTINCT states (confirmed / refuted / not-evaluated);
//   · AC3 — (a) the concept absent but the metric outside its target is NOT «confirmed»; (b) the
//     generated scope key CHANGES between the prediction and the post-merge round while the LOGICAL
//     scope is the same, and the reading is still taken;
//   · AC4 — a missing scan, an incompatible scope, an incompatible instrument generation and an
//     unknown metric each say exactly which one they are, and none reads as confirmed/closed;
//   · AC1 — `recurrence` (the `concept_recurs_after_merge` sub-reading) is unchanged and asserted
//     INDEPENDENTLY of `metric_effect` in the same row (a row where the concept recurred and the
//     metric still reached its target, and its reverse control).
// ══════════════════════════════════════════════════════════════════════════════════════════════════

/** The numeric prediction's `## Effect Prediction` body — the same field set the task's own filing
 *  template writes (`renderRoutineTaskBody({…}, {metric})`). `null` omits a line (an omitted
 *  `instrument_version` means «do not pin a generation»). */
function archMetricPrediction(over = {}) {
  const p = {
    metric: "architecture_metric_after_merge",
    reading_kind: "entities",
    scope: "packages/quay/src",
    reading_key: "entities:packages/quay/src",
    value: 1204,
    comparator: "<=",
    target: 1200,
    instrument: ROUTINE,
    instrument_version: "typed-inventory",
    provenance: ".quay/routine-findings.jsonl#scan-round:semantic-dedup-scan-1",
    statement: "fixture: the entity count must be at or below 1200 after the fix",
    recorded_at: "2026-09-30T00:20:00.000Z",
    ...over,
  };
  return Object.entries(p).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `- ${k}: ${v}`).join("\n");
}

const effectOf = (root) => conceptByKey(runReport(root).hosts[0], R_KEY).post_merge_effect;

test("numeric metric AC2: confirmed / refuted / not-evaluated are three DIFFERENT states, each read from a post-merge scan-round inventory", () => {
  // (a) CONFIRMED — the latest post-merge round carries an entity count INSIDE the target.
  const ok = routineFixture({ prediction: archMetricPrediction(), laterInventory: { "entities:packages/quay/src": 1180 } });
  const cOk = conceptByKey(runReport(ok.root).hosts[0], R_KEY);
  const mOk = cOk.post_merge_effect.metric_effect;
  assert.equal(mOk.state, "confirmed");
  assert.equal(cOk.post_merge_effect.kind, "prediction-confirmed");
  assert.equal(mOk.post_merge_value, 1180, "the number is the round's own inventory reading");
  assert.equal(mOk.original_value, 1204, "the prediction's original reading is carried, not re-derived");
  assert.equal(mOk.delta_from_prediction_value, -24);
  assert.equal(mOk.satisfies_target, true);
  assert.equal(mOk.observed_reading_key, "entities:packages/quay/src");
  assert.equal(mOk.key_resolution, "exact-generated-key");
  assert.equal(mOk.reading_run_id, "semantic-dedup-scan-2", "the reading names WHICH round it came from");
  assert.equal(mOk.reading_ts, "2026-10-05T00:00:00.000Z");
  assert.equal(mOk.provenance, ".quay/routine-findings.jsonl#scan-round:semantic-dedup-scan-1");
  assert.equal(cOk.chain.complete, true);
  assert.equal(cOk.chain.closed, true, "a matched numeric prediction closes the chain");
  fs.rmSync(ok.root, { recursive: true, force: true });

  // (b) REFUTED — the same fixture with the number 60 above the target. ONE value moves.
  const bad = routineFixture({ prediction: archMetricPrediction(), laterInventory: { "entities:packages/quay/src": 1260 } });
  const cBad = conceptByKey(runReport(bad.root).hosts[0], R_KEY);
  assert.equal(cBad.post_merge_effect.metric_effect.state, "refuted");
  assert.equal(cBad.post_merge_effect.kind, "prediction-refuted");
  assert.equal(cBad.post_merge_effect.metric_effect.satisfies_target, false);
  assert.equal(cBad.post_merge_effect.metric_effect.post_merge_value, 1260);
  assert.equal(cBad.chain.complete, true);
  assert.equal(cBad.chain.closed, false, "an unmet numeric target is NOT a closed loop");
  fs.rmSync(bad.root, { recursive: true, force: true });

  // (c) NOT-EVALUATED — no scan OF THE ROUTINE ran after the merge ⇒ an empty observation window, which
  //     must never be answered with either verdict (硬规则 3b).
  const none = routineFixture({ prediction: archMetricPrediction(), laterScanTs: null });
  const cNone = conceptByKey(runReport(none.root).hosts[0], R_KEY);
  const mNone = cNone.post_merge_effect.metric_effect;
  assert.equal(mNone.state, "not-evaluated");
  assert.equal(mNone.evaluated, false);
  assert.equal(mNone.reason, notEvaluated("no-scan-of-semantic-dedup-scan-ran-after-the-merge"));
  assert.equal(cNone.post_merge_effect.kind, null, "no verdict is invented from an empty window");
  assert.equal(linkValued(cNone.post_merge_effect), false, "an unmeasured metric leaves the chain OPEN");
  assert.ok(cNone.chain.missing.includes("post_merge_effect"));
  assert.equal(cNone.chain.closed, false);
  fs.rmSync(none.root, { recursive: true, force: true });

  assert.deepEqual(
    [...new Set([mOk.state, cBad.post_merge_effect.metric_effect.state, mNone.state])].sort(),
    ["confirmed", "not-evaluated", "refuted"],
    "all three declared states are producible, each by its own fixture",
  );
});

test("AC1 independence: the concept RECURRENCE reading is unchanged and printed BESIDE the numeric verdict — neither decides the other", () => {
  // (a) the concept came back AFTER the merge, and the metric STILL reached its target.
  const both = routineFixture({
    prediction: archMetricPrediction(),
    laterCarriesConcept: true,
    laterInventory: { "entities:packages/quay/src": 1100 },
  });
  const cBoth = conceptByKey(runReport(both.root).hosts[0], R_KEY);
  assert.equal(cBoth.post_merge_effect.recurrence.kind, "recurred-after-fix", "the concept did come back");
  assert.equal(cBoth.post_merge_effect.metric_effect.state, "confirmed", "…and the metric reached its target: a DIFFERENT quantity");
  assert.equal(cBoth.post_merge_effect.kind, "prediction-confirmed", "`kind` answers the metric the task PREDICTED");
  assert.notEqual(cBoth.post_merge_effect.kind, cBoth.post_merge_effect.recurrence.kind,
    "the metric verdict must not be a re-spelling of the recurrence sub-reading");
  fs.rmSync(both.root, { recursive: true, force: true });

  // (b) the reverse control: the concept did NOT come back, and the metric is still outside its target.
  const neither = routineFixture({
    prediction: archMetricPrediction(),
    laterCarriesConcept: false,
    laterInventory: { "entities:packages/quay/src": 1260 },
  });
  const cNeither = conceptByKey(runReport(neither.root).hosts[0], R_KEY);
  assert.equal(cNeither.post_merge_effect.recurrence.kind, "no-recurrence-after-fix");
  assert.equal(cNeither.post_merge_effect.metric_effect.state, "refuted");
  assert.equal(cNeither.post_merge_effect.kind, "prediction-refuted");
  fs.rmSync(neither.root, { recursive: true, force: true });
});

test("AC3 negative control: the same concept key is ABSENT after the merge while the original metric is still outside its target ⇒ NOT confirmed", () => {
  const fx = routineFixture({
    prediction: archMetricPrediction({ comparator: "<=", target: 1200 }),
    laterCarriesConcept: false, // ← the recurrence reading is the «good» one
    laterInventory: { "entities:packages/quay/src": 1260 }, // ← the metric is NOT
  });
  const c = conceptByKey(runReport(fx.root).hosts[0], R_KEY);
  assert.equal(c.post_merge_effect.recurrence.kind, "no-recurrence-after-fix", "premise: the concept is absent after the merge");
  assert.notEqual(c.post_merge_effect.kind, "prediction-confirmed", "«did not recur» must NOT launder an unmet target into a confirmation");
  assert.equal(c.post_merge_effect.metric_effect.state, "refuted");
  assert.equal(c.post_merge_effect.kind, "prediction-refuted");
  assert.equal(c.chain.closed, false);
  fs.rmSync(fx.root, { recursive: true, force: true });
});

test("AC3 key drift: a REGENERATED scope key is not a missing reading — the same LOGICAL scope still resolves", () => {
  // The real carrier re-spells the same scope's key between instrument generations (measured:
  // `plugin/scripts` = 298 files → `files:plugin/scripts` = 336/347). The prediction was written against
  // the typed key; the post-merge round writes the legacy BARE key. Same kind, same logical scope.
  const fx = routineFixture({
    prediction: archMetricPrediction({
      reading_kind: "files",
      scope: "plugin/scripts",
      reading_key: "files:plugin/scripts",
      value: 336,
      comparator: ">=",
      target: 340,
      // ⛔ not pinned: the generations differ and the task did not claim which one the reading would be in
      instrument_version: null,
    }),
    laterInventory: { "plugin/scripts": 347 },
  });
  const c = conceptByKey(runReport(fx.root).hosts[0], R_KEY);
  const m = c.post_merge_effect.metric_effect;
  assert.notEqual(m.state, "not-evaluated", `the same logical scope must still be readable (got ${String(m.reason)})`);
  assert.equal(m.predicted_reading_key, "files:plugin/scripts");
  assert.equal(m.observed_reading_key, "plugin/scripts", "the round's own key is reported, not the predicted one");
  assert.equal(m.key_resolution, "regenerated-key-same-logical-scope");
  assert.equal(m.post_merge_value, 347);
  assert.equal(m.state, "confirmed", "347 >= 340");
  assert.equal(m.observed_instrument_version, "legacy-bare", "the generation actually read is reported as a value");
  assert.equal(m.predicted_instrument_version, null);
  assert.equal(c.post_merge_effect.kind, "prediction-confirmed");
  fs.rmSync(fx.root, { recursive: true, force: true });
});

test("AC4: missing scan / incompatible scope / incompatible instrument version / unknown metric each say WHICH they are — none is confirmed or clean", () => {
  const reasons = [];

  // 1. NO SCAN ran after the merge.
  {
    const fx = routineFixture({ prediction: archMetricPrediction(), laterScanTs: null });
    const c = conceptByKey(runReport(fx.root).hosts[0], R_KEY);
    const m = c.post_merge_effect.metric_effect;
    assert.equal(m.state, "not-evaluated");
    assert.equal(m.reason, notEvaluated("no-scan-of-semantic-dedup-scan-ran-after-the-merge"));
    assert.equal(c.chain.complete, false);
    assert.equal(c.chain.closed, false);
    reasons.push(m.reason);
    fs.rmSync(fx.root, { recursive: true, force: true });
  }

  // 2. A scan ran, but it carries NO reading for that LOGICAL SCOPE (a different claim: the window is
  //    not empty, the observation just does not cover the thing being predicted).
  {
    const fx = routineFixture({ prediction: archMetricPrediction(), laterInventory: { "entities:plugin/scripts": 900 } });
    const c = conceptByKey(runReport(fx.root).hosts[0], R_KEY);
    const m = c.post_merge_effect.metric_effect;
    assert.equal(m.state, "not-evaluated");
    assert.equal(m.reason, notEvaluated("incompatible-source-scope:the-post-merge-scan-carries-no-reading-for-scope-packages/quay/src"));
    assert.equal(m.scans_after_merge, 1, "the window was NOT empty — the reading is what is missing");
    assert.equal(c.chain.closed, false);
    reasons.push(m.reason);
    fs.rmSync(fx.root, { recursive: true, force: true });
  }

  // 3. The number exists but was produced by a DIFFERENT INSTRUMENT GENERATION: the bare scope key is
  //    the FILE count, not the entity count. Comparing them would invent a measurement.
  {
    const fx = routineFixture({ prediction: archMetricPrediction({ instrument_version: "typed-inventory" }), laterInventory: { "packages/quay/src": 142 } });
    const c = conceptByKey(runReport(fx.root).hosts[0], R_KEY);
    const m = c.post_merge_effect.metric_effect;
    assert.equal(m.state, "not-evaluated");
    assert.equal(m.reason, notEvaluated("incompatible-instrument-version:predicted=typed-inventory,observed=legacy-bare"));
    assert.equal(m.observed_instrument_version, "legacy-bare");
    assert.equal(c.chain.closed, false);
    reasons.push(m.reason);
    fs.rmSync(fx.root, { recursive: true, force: true });
  }

  // 4. A metric this report does not know how to measure ⇒ it says so by name, never by guessing.
  {
    const fx = routineFixture({ prediction: "- metric: vibes_are_good\n- expected: true" });
    const c = conceptByKey(runReport(fx.root).hosts[0], R_KEY);
    assert.equal(c.post_merge_effect, notEvaluated("unknown-effect-prediction-metric:vibes_are_good"));
    assert.equal(c.chain.complete, false);
    assert.equal(c.chain.closed, false);
    reasons.push(c.post_merge_effect);
    fs.rmSync(fx.root, { recursive: true, force: true });
  }

  assert.equal(new Set(reasons).size, 4, `each cause must be its OWN reason (got ${JSON.stringify(reasons)})`);
  for (const r of reasons) {
    assert.match(String(r), /^not-evaluated:/, "every one of them is an explicit not-evaluated");
    assert.doesNotMatch(String(r), /confirmed/);
  }
});

test("AC2 write site: the filing template emits the NUMERIC prediction and the report's reader parses every field back", () => {
  // ⛔ The write and read sites are pinned TOGETHER, exactly like the recurrence prediction: a template
  // change the reader does not follow would file tasks whose prediction can only be `unparseable`.
  const metric = {
    reading_kind: "entities",
    scope: "packages/quay/src",
    reading_key: "entities:packages/quay/src",
    value: 1204,
    comparator: "<=",
    target: 1200,
    instrument: "architecture-analysis",
    instrument_version: "typed-inventory",
    provenance: ".quay/routine-findings.jsonl#scan-round:architecture-analysis-1796953097276",
  };
  const ctx = {
    routine: "architecture-analysis", probe: "architecture-analysis", runId: "architecture-analysis-1",
    carrier: ".quay/routine-findings.jsonl", ts: "2026-12-13T00:00:00.000Z",
    taskId: "gap-routine-architecture-analysis-fixture-god-module",
  };
  const finding = {
    id: "god-module-fixture", kind: "god-module", symbols: ["main"], files: ["plugin/scripts/a.ts"],
    verdict: "confirmed", rationale: "fixture: one module is too large", suggestedAction: "split", subject: null,
  };
  const body = renderRoutineTaskBody(finding, ctx, { metric });
  assert.match(body, /^## Effect Prediction$/m);
  assert.match(body, /^- metric: architecture_metric_after_merge$/m);
  assert.match(body, /^- reading_kind: entities$/m);
  assert.match(body, /^- scope: packages\/quay\/src$/m);
  assert.match(body, /^- comparator: <=$/m);
  assert.match(body, /^- target: 1200$/m);
  assert.match(body, /^- provenance: \.quay\/routine-findings\.jsonl#scan-round:architecture-analysis-1796953097276$/m);
  // ⛔ the numeric form does NOT also emit the boolean `expected:` line — one prediction, one claim.
  assert.doesNotMatch(body, /^- expected:/m);
  assert.doesNotMatch(body, /^- metric: concept_recurs_after_merge$/m);

  const root = tmpdir("template-metric");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(root, "tasks", `${ctx.taskId}.md`), body);
  const read = readEffectPrediction(root, ctx.taskId);
  assert.equal(read.state, "present", `the template's own output must be readable (got ${JSON.stringify(read)})`);
  assert.deepEqual(read.prediction, {
    metric: "architecture_metric_after_merge",
    expected: null,
    statement: read.prediction.statement,
    recorded_at: "2026-12-13T00:00:00.000Z",
    reading_kind: "entities", scope: "packages/quay/src", reading_key: "entities:packages/quay/src",
    value: 1204, comparator: "<=", target: 1200,
    instrument: "architecture-analysis", instrument_version: "typed-inventory",
    provenance: ".quay/routine-findings.jsonl#scan-round:architecture-analysis-1796953097276",
  });
  assert.match(String(read.prediction.statement), /packages\/quay\/src/);
  fs.rmSync(root, { recursive: true, force: true });

  // BACKWARD COMPAT: without `opts.metric` the body keeps the recurrence prediction, byte for byte.
  const plain = renderRoutineTaskBody(finding, ctx);
  assert.match(plain, /^- metric: concept_recurs_after_merge$/m);
  assert.match(plain, /^- expected: false$/m);
  assert.doesNotMatch(plain, /architecture_metric_after_merge/);
});

test("the PORTFOLIO chain does not pretend a numeric metric was never scanned — it names the source it does not read", () => {
  // The Portfolio chain reads no `scan-round` inventory at all. ⛔ Saying `no-scan-of-<routine>-ran` there
  // would be a claim about the routine; the true statement is about THIS chain's carriers.
  const fx = fixtureFinding({ laterTs: "2026-10-02T00:00:00.000Z", prediction: archMetricPrediction() });
  const f = findingBy(runReport(fx.root).hosts[0], "open-semantic-discovery@2026-09-30T00:00:00.000Z#1");
  assert.equal(f.effect.metric_effect.state, "not-evaluated");
  assert.equal(f.effect.metric_effect.reason, notEvaluated("incompatible-source-scope:the-portfolio-projection-chain-reads-no-routine-scan-carrier"));
  assert.equal(f.effect.kind, null);
  assert.equal(f.chain.closed, false);
  // …and the recurrence sub-reading is still carried, unchanged, beside it (AC1).
  assert.equal(f.effect.recurrence.kind, "recurred-after-fix");
  fs.rmSync(fx.root, { recursive: true, force: true });
});
