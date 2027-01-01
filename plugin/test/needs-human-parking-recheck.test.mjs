// @test-group engine
// needs-human-parking-recheck.test.mjs — tasks/gap-meta-needs-human-parking-recheck
//
// THE DEFECT THIS PINS: a task flipped to `status: needs-human` by a mechanical park decision records
// the criterion in its `## Needs-Human` block, and NOTHING re-runs that criterion afterwards. When the
// criterion was repaired (judgeUnsatisfiableUnannotatedAc's phrase families split, 2026-10-22) the task
// stayed parked and its goal AC kept failing every round — AC-919 read fail for 42 consecutive rounds
// while its only blocking criterion was already clean.
//
// Coverage map:
//   AC1 (a) re-runs the RECORDED judge against the CURRENT body and reports a task whose criterion is
//           clean today — the falsifiable pair is one fixture judged TWICE with the recorded reason
//           left byte-identical: while the AC still declares executor-unsatisfiability the task is
//           `still-blocked` (not reported); after the AC is annotated `（待外部）` the SAME task is
//           `parking-reason-stale` (reported). A check that merely echoed the recorded text could not
//           flip states, and a check that ignored the body could not be clean at all.
//   AC1 (b) a criterion that still fires is NOT reported (still-blocked).
//   AC1 (c) a non-mechanical parking reason is NOT reported (no-registered-judge).
//   AC1 (d) unreadable input is `not-evaluated`, NEVER `clean` (hard rule 3b) — both the raw shape
//           (no `## Needs-Human` record) and the judge-side shape (record present, but the judge
//           returns evaluated:false because the body has no AC/DoD section).
//   AC1 (e) the detector has a LIVE per-round consumer: promotion-driver.ts emits the reading in its
//           round event, persists `.quay/needs-human-parking-recheck.json`, and warns on stderr.
//   AC1 (f) nothing writes `status` — the task files are byte-identical after both the CLI and a full
//           driver round (needs-human has no mechanical re-enqueue path, 人 2026-09-20).
//   AC1 (g) a root without `tasks/` reads `evaluated:false` — an empty stale list must not read as
//           「没有任何失效停放」.
//   AC1 (h) EVERY producer of a parking record is read (tasks/gap-meta-readparkingrecord): the worker's
//           `## Blocker` / `未落地原因` record (built by the producer itself), a hand-written dated
//           `人工暂停` park, the LATEST record winning across producers, a fenced `## Blocker` being a
//           citation rather than a record, and the producer's 「原因读不出」sentinel staying unreadable.
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/needs-human-parking-recheck.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
// The `## Blocker` producer ITSELF (tasks/gap-meta-readparkingrecord): the fixture is built by the real
// writer and the record is located by the real reader, so a drift between the two fails HERE — a
// hand-copied paragraph in this file would keep passing while production silently stopped matching.
import { buildBlockerSection, blockerRecordInBody, UNREADABLE_BLOCKER_REASON } from "../scripts/worker-driver.ts";
// The REGISTRY itself + the flip gate's verdict function: JUDGE2 asserts against the real objects, so a
// token/judge that is renamed or dropped from the registry fails HERE rather than silently re-bucketing
// the whole population into `no-registered-judge` (the defect this file's JUDGE2 block exists to pin).
import { PARKING_JUDGES, checkParkedOne, readParkingRecord, recheckOne, stripParkedMarkerLines } from "../scripts/needs-human-parking-recheck.ts";
import { flipAcGateVerdict } from "../scripts/fan-in-ac-completion-gate.ts";
// The PRODUCER of the human-call park ITSELF (tasks/gap-meta-renderhumancallbody-2): the AC1(j) fixture
// is rendered by the real writer and read by the real judge, so a drift between the two fails HERE.
import { renderHumanCallBody } from "../scripts/meta-driver.ts";

/** The registered judge whose token the recorded reason carries — the SAME lookup `recheckOne` does
 *  (`reason.includes(judge.token)`), so an arm built on it exercises the production selection rule. */
function registeredJudgeFor(reason) {
  const judge = PARKING_JUDGES.find((j) => reason.includes(j.token));
  assert.ok(judge, `no registered judge token matches the recorded reason: ${reason}`);
  return judge;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const CHECKER = path.join(REPO_ROOT, "plugin/scripts/needs-human-parking-recheck.ts");
const DRIVER = path.join(REPO_ROOT, "plugin/scripts/promotion-driver.ts");
const READING_REL = path.join(".quay", "needs-human-parking-recheck.json");

function makeRoot(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `nhp-recheck-${tag}-`));
}

/** The recorded parking reason promotion-driver writes for the structural block
 *  (`structuralNeedsHuman` → markNeedsHuman): the judge token + the offending item text + the
 *  driver's own tail sentence. Kept verbatim-shaped so the token match exercises the real string. */
const RECORDED_UNSAT_REASON =
  "unsatisfiableUnannotatedAc=[AC1 人评审门：这条 AC 只能由人裁定]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）";

/** Write a task file. `acItems` are the raw `- [ ]` lines; `needsHumanReason` adds the
 *  `## Needs-Human` record exactly as driver-filters.markNeedsHuman writes it (null = no record);
 *  `blockerSection` adds a `## Blocker` record (raw text — callers pass buildBlockerSection's output so
 *  the fixture is the PRODUCER's real shape); `dodItems` adds a `## DoD` section (null = none, the shape
 *  the flip gate refuses to evaluate; see JUDGE2); `tail` appends arbitrary body text after everything
 *  (the hand-written `人工暂停` park line goes here); `needsHumanRaw` replaces the `## Needs-Human`
 *  block's content with hand-written lines (the human-authored label forms, tasks/…-recheck-4). */
function writeTask(
  root,
  id,
  {
    status = "needs-human",
    acItems = [],
    needsHumanReason = null,
    needsHumanRaw = null,
    withAcSection = true,
    blockerSection = null,
    dodItems = null,
    tail = "",
  } = {},
) {
  const ac = withAcSection ? `\n## Acceptance Criteria\n\n${acItems.join("\n")}\n` : "";
  const dod = dodItems === null ? "" : `\n## DoD\n\n${dodItems.join("\n")}\n`;
  const record =
    needsHumanRaw !== null
      ? `\n## Needs-Human\n\n${needsHumanRaw}\n`
      : needsHumanReason === null
        ? ""
        : `\n## Needs-Human\n\n**执行 2026-10-22T10:21:50.889Z — 连续修满重试上限仍不合格（标 needs-human）**\n\n- 阻碍原因：${needsHumanReason}\n- 失败步/判词：step=suite: 1 failing\n`;
  const blocker = blockerSection === null ? "" : `\n${blockerSection}\n`;
  const body =
    `---\nid: ${id}\ntitle: "fixture ${id}"\nstatus: ${status}\nlabels:\n  - gap\nparent: null\nchildren: []\nextra: {}\n---\n` +
    `## Proposal\n\nFixture task for needs-human-parking-recheck (well over forty non-whitespace characters).\n` +
    ac +
    dod +
    record +
    blocker +
    tail;
  const file = path.join(root, "tasks", `${id}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return file;
}

function runCli(root, ...args) {
  return spawnSync(
    "node",
    ["--no-warnings", "--experimental-strip-types", CHECKER, "--root", root, "--json", ...args],
    { encoding: "utf8" },
  );
}

function readReading(root) {
  const res = runCli(root);
  assert.equal(res.status, 0, `detector must exit 0, got ${res.status}:\n${res.stdout}${res.stderr}`);
  return JSON.parse(res.stdout);
}

function snapshot(dir) {
  const out = new Map();
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".md")) continue;
    out.set(file, fs.readFileSync(path.join(dir, file), "utf8"));
  }
  return out;
}

test("AC1(a/b) — the RECORDED judge is RE-RUN on the CURRENT body: same record, state flips still-blocked → stale", () => {
  const root = makeRoot("flip");
  try {
    const id = "gap-fixture-parked";
    // Run 1: the AC still declares executor-unsatisfiability (unchecked, unannotated) ⇒ the judge
    // still fires ⇒ the parking is still justified ⇒ NOT reported.
    writeTask(root, id, {
      acItems: ["- [ ] AC1 人评审门：这条 AC 不得由执行者代写，等人工评审结论"],
      needsHumanReason: RECORDED_UNSAT_REASON,
    });
    const first = readReading(root);
    const firstTask = first.tasks.find((t) => t.id === id);
    assert.ok(firstTask, `task must be scanned: ${JSON.stringify(first)}`);
    assert.equal(firstTask.judge, "unsatisfiableUnannotatedAc", "the recorded judge is identified by its reason token");
    assert.equal(firstTask.state, "still-blocked", `a still-firing criterion must NOT be reported: ${JSON.stringify(firstTask)}`);
    assert.deepEqual(first.stale, [], "no stale entries while the criterion still fires");
    assert.ok(firstTask.currentHits.length > 0, "the current offending item is carried verbatim");
    assert.ok(firstTask.currentHits[0].includes("不得由执行者代写"), `currentHits names the item: ${JSON.stringify(firstTask.currentHits)}`);

    // Run 2: the SAME task, the SAME recorded reason — only the BODY changed (the AC is now annotated
    // `（待外部）`, the real repair shape: the author, not the executor, satisfies it) ⇒ clean today ⇒
    // the parking reason has expired ⇒ REPORTED. A detector that trusted the recorded text could never
    // produce this flip, which is what makes "it re-runs the judge" falsifiable.
    writeTask(root, id, {
      acItems: ["- [ ] AC1 人评审门：这条 AC 不得由执行者代写，等人工评审结论（待外部）"],
      needsHumanReason: RECORDED_UNSAT_REASON,
    });
    const second = readReading(root);
    const secondTask = second.tasks.find((t) => t.id === id);
    assert.equal(secondTask.state, "parking-reason-stale", `a clean-today criterion MUST be reported: ${JSON.stringify(secondTask)}`);
    assert.equal(second.reported_stale, 1);
    assert.deepEqual(second.stale.map((t) => t.id), [id], "the stale list names the task");
    assert.equal(second.counts["parking-reason-stale"], 1);
    assert.equal(second.counts["still-blocked"], 0);
    assert.equal(secondTask.recordedReason, RECORDED_UNSAT_REASON, "the recorded reason is reported verbatim");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(c) — a NON-mechanical parking reason is not reported (no-registered-judge)", () => {
  const root = makeRoot("nonmech");
  try {
    writeTask(root, "gap-fixture-human", {
      acItems: ["- [ ] AC1 贴出实现证据"],
      needsHumanReason: "人工裁定：release note 措辞须由人 yale 逐字给出（非机械判据）",
    });
    const out = readReading(root);
    const t = out.tasks.find((x) => x.id === "gap-fixture-human");
    assert.equal(t.state, "no-registered-judge", `non-mechanical park must not be judged: ${JSON.stringify(t)}`);
    assert.equal(t.judge, null);
    assert.deepEqual(out.stale, [], "a non-mechanical park is never reported as a stale criterion");
    assert.equal(out.counts["no-registered-judge"], 1);
    // The reason is still carried verbatim, so a human can see WHY it was not judged.
    assert.ok(t.recordedReason.includes("人工裁定"), "recorded reason surfaced for the unjudged class");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(d) — unreadable input is not-evaluated, NEVER clean (hard rule 3b)", () => {
  const root = makeRoot("noteval");
  try {
    // (1) no `## Needs-Human` record at all (parked by an older/unknown path).
    writeTask(root, "gap-fixture-norecord", { acItems: ["- [ ] AC1 贴出证据"], needsHumanReason: null });
    // (2) the record names the judge, but the CURRENT body has no AC/DoD section at all ⇒ the judge
    //     returns evaluated:false (its own third state) ⇒ the detector must inherit it, not read it as clean.
    writeTask(root, "gap-fixture-noac", { withAcSection: false, needsHumanReason: RECORDED_UNSAT_REASON });

    const out = readReading(root);
    const norecord = out.tasks.find((t) => t.id === "gap-fixture-norecord");
    const noac = out.tasks.find((t) => t.id === "gap-fixture-noac");
    assert.equal(norecord.state, "not-evaluated", `missing record ⇒ not-evaluated: ${JSON.stringify(norecord)}`);
    assert.equal(noac.state, "not-evaluated", `judge evaluated:false ⇒ not-evaluated: ${JSON.stringify(noac)}`);
    assert.equal(noac.judge, "unsatisfiableUnannotatedAc", "the judge was identified and attempted");
    assert.ok(noac.note.includes("no-ac-or-dod-section"), `the judge's own reason is carried: ${noac.note}`);
    assert.deepEqual(out.stale, [], "未评估 must never be reported as stale/clean — they are different values");
    assert.equal(out.counts["not-evaluated"], 2);
    assert.equal(out.counts["parking-reason-stale"], 0);
    // The four states are mutually exclusive and cover the store.
    assert.equal(
      Object.values(out.counts).reduce((a, b) => a + b, 0),
      out.needs_human_total,
      `counts must partition the needs-human store: ${JSON.stringify(out.counts)} vs ${out.needs_human_total}`,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// AC1(h) — EVERY PRODUCER OF A PARKING RECORD IS READ (tasks/gap-meta-readparkingrecord)
// ═══════════════════════════════════════════════════════════════════════════════════════════════
// THE DEFECT THIS PINS: `readParkingRecord` knew only `## Needs-Human` + `阻碍原因`, while the worker
// path parks a task via `## Blocker` + `未落地原因` (worker-driver.projectBlockerToTaskRecord) and a human
// park is a hand-written dated `人工暂停` line. Measured 2026-11-06: 4 of 4 needs-human tasks read
// `not-evaluated` while every one of them carried a readable parking reason — the reason was then never
// re-judged, so a stale park could never be reported for those populations.
//
//   (a) the `## Blocker` record the WORKER writes is read — built by the producer itself, not by hand
//   (b) the hand-written `人工暂停` record is read — a human park is a READING, not a failure to read
//   (c) the LATEST record wins when one task was parked twice by DIFFERENT producers
//   (d) a `## Blocker` quoted inside a fenced block is a CITATION, not a record (位置判定)
//   (e) the producer's 「原因读不出」sentinel is NOT a reason ⇒ still `not-evaluated` (硬规则 3b)

const RECORDED_WORKER_BLOCKER =
  "step=suite: incomplete suite (897/994 files) oomKill=1 — recovery baseline-equivalence not evaluable at concurrency 16";
const MANUAL_PARK_LINE =
  "2026-11-06 人工暂停（宿主降载期间）：本机被套件并发打满，恢复条件：宿主 loadavg 稳定低于核数后改回 ready。";

test("AC1(h)(a) — the `## Blocker` record the WORKER writes is read (not not-evaluated)", () => {
  const root = makeRoot("blocker");
  try {
    writeTask(root, "gap-fixture-worker-parked", {
      acItems: ["- [ ] AC1 贴出证据"],
      blockerSection: buildBlockerSection(RECORDED_WORKER_BLOCKER, { ts: "2026-11-06T17:28:52.000Z", runId: "r-1" }),
    });
    const out = readReading(root);
    const t = out.tasks.find((x) => x.id === "gap-fixture-worker-parked");
    assert.notEqual(t.state, "not-evaluated", `the worker's own record must be READABLE: ${JSON.stringify(t)}`);
    assert.equal(t.recordedReason, RECORDED_WORKER_BLOCKER, "the recorded 未落地原因 is carried verbatim");
    // A suite-block reason names no registered mechanical judge — that is a READING, not a failure to read.
    assert.equal(t.state, "no-registered-judge", `a readable non-mechanical reason: ${JSON.stringify(t)}`);
    assert.equal(out.counts["not-evaluated"], 0, `the whole population must leave not-evaluated: ${JSON.stringify(out.counts)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(h)(b) — a hand-written `人工暂停` park is read (a human park is a reading, not unreadable)", () => {
  const root = makeRoot("manual");
  try {
    writeTask(root, "gap-fixture-human-paused", { acItems: ["- [ ] AC1 贴出证据"], tail: `\n${MANUAL_PARK_LINE}\n` });
    const t = readReading(root).tasks.find((x) => x.id === "gap-fixture-human-paused");
    assert.notEqual(t.state, "not-evaluated", `a dated 人工暂停 line IS the record: ${JSON.stringify(t)}`);
    assert.equal(t.state, "no-registered-judge", `a human decision has no mechanical judge: ${JSON.stringify(t)}`);
    assert.ok(t.recordedReason.includes("人工暂停"), `the pause line is carried verbatim: ${JSON.stringify(t)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(h)(c) — the LATEST record wins when a task is parked twice by DIFFERENT producers", () => {
  const root = makeRoot("latest");
  try {
    const id = "gap-fixture-reparked";
    // (1) mechanical judge token first, (2) a LATER human pause ⇒ the live reason is the HUMAN one.
    writeTask(root, id, {
      acItems: ["- [ ] AC1 人评审门：只能由人裁定（待外部）"],
      needsHumanReason: RECORDED_UNSAT_REASON,
      tail: `\n${MANUAL_PARK_LINE}\n`,
    });
    const t = readReading(root).tasks.find((x) => x.id === id);
    assert.equal(t.state, "no-registered-judge", `the LATER record (human pause) is the live one: ${JSON.stringify(t)}`);
    assert.ok(t.recordedReason.includes("人工暂停"), `recorded reason is the pause line: ${JSON.stringify(t)}`);
    // Negative control: the SAME mechanical record WITHOUT the later pause IS judged (else the arm
    // above could pass because the Needs-Human record was never read at all).
    writeTask(root, id, {
      acItems: ["- [ ] AC1 人评审门：只能由人裁定（待外部）"],
      needsHumanReason: RECORDED_UNSAT_REASON,
    });
    const t2 = readReading(root).tasks.find((x) => x.id === id);
    assert.equal(t2.state, "parking-reason-stale", `without the later pause the mechanical judge is re-run: ${JSON.stringify(t2)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(h)(d) — a `## Blocker` quoted inside a fenced block is a CITATION, not a record", () => {
  const root = makeRoot("fenced");
  try {
    const quoted = ["```markdown", "## Blocker", "", `- 未落地原因：${RECORDED_WORKER_BLOCKER}`, "```"].join("\n");
    writeTask(root, "gap-fixture-fenced", { acItems: ["- [ ] AC1 贴出证据"], tail: `\n${quoted}\n` });
    const t = readReading(root).tasks.find((x) => x.id === "gap-fixture-fenced");
    assert.equal(t.state, "not-evaluated", `a quoted record is not this task's parking record: ${JSON.stringify(t)}`);
    assert.equal(t.recordedReason, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(h)(e) — the producer's 「原因读不出」sentinel is not a reason: still not-evaluated", () => {
  const root = makeRoot("sentinel");
  try {
    // Written by the REAL producer with reason=null — exactly what an exited-not-landed round with an
    // unreadable failure produces. Reading the sentinel as a reason would be 「读不懂伪装成读懂了」.
    const section = buildBlockerSection(null, { ts: "2026-11-06T17:28:52.000Z" });
    assert.ok(section.includes(UNREADABLE_BLOCKER_REASON), "precondition: the producer wrote its sentinel");
    assert.equal(blockerRecordInBody(`## Proposal\n\n${section}\n`).reason, null, "the producer's own reader refuses the sentinel");
    writeTask(root, "gap-fixture-sentinel", { acItems: ["- [ ] AC1 贴出证据"], blockerSection: section });
    const t = readReading(root).tasks.find((x) => x.id === "gap-fixture-sentinel");
    assert.equal(t.state, "not-evaluated", `an unreadable reason stays unreadable: ${JSON.stringify(t)}`);
    assert.equal(t.recordedReason, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// AC1(i) — the HAND-WRITTEN `## Needs-Human` reason forms are read (tasks/gap-meta-needs-human-parking-recheck-4)
// ═══════════════════════════════════════════════════════════════════════════════════════════════
// THE DEFECT THIS PINS: the `## Needs-Human` block was read ONLY as the driver's exact line
// (`- 阻碍原因：…`), while humans write the same content two other ways inside that section — a
// BULLET-LESS `阻碍原因：…` and a bold `**为什么是 needs-human**：…`. Measured 2026-12-16T19:20:55Z
// (parking.needsHuman.counts): `not-evaluated: 2` of 2 needs-human tasks, i.e. the WHOLE live population
// was unreadable and 「停放原因是否已过期」 had been measured for nobody.
//
//   (a) the bullet-less `阻碍原因：…` form is READ (and is not-evaluated before the fix — the negative arm)
//   (b) the bold `**为什么是 needs-human**：…` form is READ
//   (c) 位置判定: the label mid-line (not a line start) is NOT a record
//   (d) a label QUOTED inside a fenced block is a CITATION, not a record
//   (e) the LATEST record wins when the driver's line and a later human label both exist

const HAND_LABEL_REASON = "GOAL-920 充分性 insufficient：在域 AC 集合为空";
const HAND_WHY_REASON = "四条护栏的分子已没有可修的来源，剩下的红是窗口里的历史事件稀释——须人裁定验收语义";

test("AC1(i)(a) — a BULLET-LESS `阻碍原因：` inside `## Needs-Human` is READ (the driver's bullet is decoration)", () => {
  const root = makeRoot("nobullet");
  try {
    writeTask(root, "gap-fixture-nobullet", { acItems: ["- [ ] AC1 贴出证据"], needsHumanRaw: `阻碍原因：${HAND_LABEL_REASON}` });
    const t = readReading(root).tasks.find((x) => x.id === "gap-fixture-nobullet");
    assert.notEqual(t.state, "not-evaluated", `a bullet-less reason line IS the record: ${JSON.stringify(t)}`);
    assert.equal(t.recordedReason, HAND_LABEL_REASON, "the hand-written reason is carried verbatim");
    // A human reason that names no registered mechanical judge is a READING, not a failure to read.
    assert.equal(t.state, "no-registered-judge", `readable non-mechanical reason: ${JSON.stringify(t)}`);
    // Negative arm: the SAME text with a prefix character is NOT a line-start label ⇒ unreadable input.
    writeTask(root, "gap-fixture-midline", { acItems: ["- [ ] AC1 贴出证据"], needsHumanRaw: `请见阻碍原因：${HAND_LABEL_REASON}` });
    const mid = readReading(root).tasks.find((x) => x.id === "gap-fixture-midline");
    assert.equal(mid.state, "not-evaluated", `only a LINE START is a label (位置判定): ${JSON.stringify(mid)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(i)(b) — the bold `**为什么是 needs-human**：` form is READ (a human park is a reading)", () => {
  const root = makeRoot("why-label");
  try {
    writeTask(root, "gap-fixture-why", { acItems: ["- [ ] AC1 贴出证据"], needsHumanRaw: `**为什么是 needs-human**：${HAND_WHY_REASON}` });
    const t = readReading(root).tasks.find((x) => x.id === "gap-fixture-why");
    assert.notEqual(t.state, "not-evaluated", `the bold human label IS the record: ${JSON.stringify(t)}`);
    assert.equal(t.recordedReason, HAND_WHY_REASON, "the human's reason is carried verbatim (label stripped)");
    assert.equal(t.state, "no-registered-judge", `a human decision has no mechanical judge: ${JSON.stringify(t)}`);
    assert.equal(readReading(root).counts["not-evaluated"], 0, "the population leaves not-evaluated");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(i)(c/d) — a fenced or mid-line human label is a CITATION, not a record (位置判定)", () => {
  const root = makeRoot("why-fenced");
  try {
    const fenced = ["```markdown", `**为什么是 needs-human**：${HAND_WHY_REASON}`, "```"].join("\n");
    writeTask(root, "gap-fixture-why-fenced", { acItems: ["- [ ] AC1 贴出证据"], needsHumanRaw: fenced });
    const t = readReading(root).tasks.find((x) => x.id === "gap-fixture-why-fenced");
    assert.equal(t.state, "not-evaluated", `a quoted label is not this task's parking record: ${JSON.stringify(t)}`);
    assert.equal(t.recordedReason, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(i)(e) — the LATEST of the driver's line and a later human label wins", () => {
  const root = makeRoot("why-latest");
  try {
    const id = "gap-fixture-why-latest";
    // The driver's mechanical reason comes FIRST; the human's later explanation is the live reason.
    writeTask(root, id, {
      acItems: ["- [ ] AC1 人评审门：只能由人裁定（待外部）"],
      needsHumanRaw: `- 阻碍原因：${RECORDED_UNSAT_REASON}\n\n**为什么是 needs-human**：${HAND_WHY_REASON}`,
    });
    const t = readReading(root).tasks.find((x) => x.id === id);
    assert.equal(t.recordedReason, HAND_WHY_REASON, `the LATER human record is the live one: ${JSON.stringify(t)}`);
    assert.equal(t.state, "no-registered-judge", `so no judge is re-run on the stale mechanical reason: ${JSON.stringify(t)}`);
    // Negative control: WITHOUT the human label the SAME mechanical record IS judged (else the arm above
    // could pass because the mechanical line was simply never read).
    writeTask(root, id, { acItems: ["- [ ] AC1 人评审门：只能由人裁定（待外部）"], needsHumanReason: RECORDED_UNSAT_REASON });
    const t2 = readReading(root).tasks.find((x) => x.id === id);
    assert.equal(t2.state, "parking-reason-stale", `without the later label the mechanical judge is re-run: ${JSON.stringify(t2)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// AC1(j) — the MECHANICALLY-FILED HUMAN-CALL park is read (tasks/gap-meta-renderhumancallbody-2)
// ═══════════════════════════════════════════════════════════════════════════════════════════════
// THE DEFECT THIS PINS: the meta-driver files this layer's own human escalations (`gap-meta-call-*`)
// as `status: needs-human` and stamped a line-start `**PARKED**` marker — a MARKER, never a RECORD. The
// registry knew no such shape, so EVERY escalation this layer produced read `not-evaluated` (measured
// 2027-01-01T08:20:54Z, `parking.needsHuman.counts`: `not-evaluated: 8`, of which 4 were
// `gap-meta-call-*`) and 「这次人工裁定是否已过期」 was unmeasured for exactly this layer's output.
//
//   (a) the REAL renderer's body is READ by the REAL judge, as `no-registered-judge` — the honest
//       reading for a human decision (⛔ never `parking-reason-stale`, which would report a false alarm
//       on every single human call)
//   (b) a LEGACY body (filed before the writer emitted a record) is read through its marker — the
//       population that can never be re-rendered must not stay permanently unreadable
//   (c) 位置判定 / 硬规则 3b negative controls: a marker that does NOT announce a human call, a marker
//       quoted inside a fence, and a marker with its announcement stripped all stay `not-evaluated` —
//       「有标记但没写理由」 must never read like 「写了理由」

/** The meta-driver's marker as it was stamped BEFORE the writer emitted a record (the live legacy shape,
 *  copied from tasks/gap-meta-call-goal-933-r5b-ac-1118.md — the population this entry exists for). */
const LEGACY_META_CALL_MARKER =
  "**PARKED**（2027-01-01，meta-driver 机械立案；等人工裁定，见 ## Finding）：行首标记是机械停放信号——ready-pool-check.isParked 据此把本任务排除出派待池。⛔ 本标记不表示任何人已作出裁定。";
/** goal-driver's dead-end carrier — the SAME announcement from a different producer (等人工处置). */
const LEGACY_DEADEND_MARKER =
  "**PARKED**（2026-12-30，goal-driver 机械立案；等人工处置，见 ## Finding）：行首标记是机械停放信号。⛔ 本标记不表示任何人已作出处置。";

/** A structurally complete human-call decision (carrierGate's needs-human branch requires ≥2 verbatim
 *  conflict sources, an irreversibility note and a touches surface — this test drives the WRITER, not
 *  the gate, so the fields are filled to the shape `renderHumanCallBody` consumes). */
function humanCallDecision() {
  return {
    title: "meta-driver 自己立的人工裁定，其停放是否可被判过期",
    question: "meta-driver 机械立案的人工裁定任务，其停放理由该由哪条机械判据复跑？",
    options: "(a) 让 renderHumanCallBody 写一条注册的阻碍原因记录；(b) 让读取器认标记，代价=标记与记录同形",
    evidenceKey: "parking.needsHuman.counts",
    origin: "正确答案取决于该层是否承认「人工裁定没有可复跑的机械判据」这一读数，机器无法自证偏好",
    carrier: "needs-human-task",
    scope: "",
  };
}

test("AC1(j)(a) — the REAL human-call renderer's body is READ (no-registered-judge, never a stale alarm)", () => {
  // Composed from the two REAL halves (the producer and the reader) — ⛔ not a hand-copied paragraph, so
  // a drift between what the renderer writes and what the judge reads fails HERE.
  const body = renderHumanCallBody(
    {
      ...humanCallDecision(),
      irreversible: "改写后另一条路径的历史依据被抹掉",
      touches: "plugin/scripts/meta-driver.ts",
    },
    { "parking.needsHuman.counts": { "not-evaluated": 8 } },
    "2027-01-01T00:00:00.000Z",
    "gap-meta-call-probe",
  );
  const record = readParkingRecord(body);
  assert.equal(record.found, true, `the rendered body must carry a parking RECORD, not only a marker: ${record}`);
  assert.ok(
    String(record.reason).length > 0,
    `the record must carry a readable reason (null = 读不懂, 硬规则 3b): ${JSON.stringify(record)}`,
  );
  const r = recheckOne("gap-meta-call-probe", body);
  assert.equal(r.state, "no-registered-judge", `a human decision has no re-runnable judge: ${JSON.stringify(r)}`);
  assert.notEqual(r.state, "parking-reason-stale", "⛔ a false alarm on every human call is the failure mode this pins");
  // The record is a RECORD, not a second dispatch marker: it must not name a registered judge's token.
  for (const judge of PARKING_JUDGES) {
    assert.ok(!String(record.reason).includes(judge.token), `the reason must not name judge ${judge.name}: ${record.reason}`);
  }
});

test("AC1(j)(b) — a LEGACY marker-only human-call park is READ (both producers of the announcement)", () => {
  const root = makeRoot("meta-call-legacy");
  try {
    const ids = { "gap-meta-call-legacy": LEGACY_META_CALL_MARKER, "gap-meta-call-deadend": LEGACY_DEADEND_MARKER };
    for (const [id, marker] of Object.entries(ids)) {
      writeTask(root, id, { acItems: ["- [ ] AC1 人裁定"], tail: `\n${marker}\n` });
    }
    const out = readReading(root);
    for (const id of Object.keys(ids)) {
      const t = out.tasks.find((x) => x.id === id);
      assert.notEqual(t.state, "not-evaluated", `a marker that announces a human call IS the record: ${JSON.stringify(t)}`);
      assert.equal(t.state, "no-registered-judge", `never a stale alarm: ${JSON.stringify(t)}`);
      assert.ok(String(t.recordedReason).includes("机械立案"), `the marker's own words are carried: ${JSON.stringify(t)}`);
    }
    assert.equal(out.counts["not-evaluated"], 0, `the legacy population must leave not-evaluated: ${JSON.stringify(out.counts)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(j)(c) — a marker that does NOT announce a human call stays not-evaluated (硬规则 3b)", () => {
  const root = makeRoot("meta-call-negative");
  try {
    const cases = {
      // (1) the body-PARKED fixtures' own marker: a park with NO reason at all — the honest reading is
      //     「读不出理由」, ⛔ never a definite 「no registered judge」 (that would launder a missing
      //     reason into a verdict).
      "gap-fixture-generic-marker": "**PARKED**（fixture, 2026-11-06 — execution suspended pending the check below）",
      // (2) a marker QUOTED inside a fence is a citation, not this task's park (位置判定).
      "gap-fixture-quoted-marker": ["```markdown", LEGACY_META_CALL_MARKER, "```"].join("\n"),
      // (3) the announcement is what makes it a record — strip 「等人工裁定」 and it reads unreadable.
      "gap-fixture-announcement-stripped": "**PARKED**（2027-01-01，meta-driver 机械立案；⛔ 本标记不表示任何人已作出裁定。",
    };
    for (const [id, tail] of Object.entries(cases)) writeTask(root, id, { acItems: ["- [ ] AC1 人裁定"], tail: `\n${tail}\n` });
    const out = readReading(root);
    for (const id of Object.keys(cases)) {
      const t = out.tasks.find((x) => x.id === id);
      assert.equal(t.state, "not-evaluated", `${id} must stay unreadable, ⛔ not mint a verdict: ${JSON.stringify(t)}`);
      assert.equal(t.recordedReason, null);
    }
    assert.equal(out.counts["not-evaluated"], 3, `no fixture may be laundered into a friendly bucket: ${JSON.stringify(out.counts)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(f) — the detector writes NO status (the parked task stays parked, byte-identical)", () => {
  const root = makeRoot("readonly");
  try {
    writeTask(root, "gap-fixture-parked", {
      acItems: ["- [ ] AC1 人评审门：只能由人裁定（待外部）"],
      needsHumanReason: RECORDED_UNSAT_REASON,
    });
    const before = snapshot(path.join(root, "tasks"));
    const out = readReading(root);
    assert.equal(out.reported_stale, 1, "precondition: this fixture IS a stale park (else the test proves nothing)");
    const after = snapshot(path.join(root, "tasks"));
    assert.deepEqual([...after.entries()], [...before.entries()], "a stale report must NOT rewrite the task file");
    assert.ok(/^status:\s*needs-human\b/m.test(after.get("gap-fixture-parked.md")), "status is still needs-human");
    assert.ok(!fs.existsSync(path.join(root, READING_REL)), "the detector alone persists nothing — only the driver writes the reading");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(g) — a root without tasks/ is evaluated:false, not an empty all-clear", () => {
  const root = makeRoot("notasks");
  try {
    const out = readReading(root);
    assert.equal(out.evaluated, false, "no tasks dir ⇒ the store was not read");
    assert.equal(out.reason, "no-tasks-dir");
    assert.deepEqual(out.stale, []);
    assert.equal(out.needs_human_total, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1(e) — promotion-driver is the LIVE consumer: every round carries the reading and persists it", () => {
  const root = makeRoot("driver");
  try {
    writeTask(root, "gap-fixture-parked", {
      acItems: ["- [ ] AC1 人评审门：只能由人裁定（待外部）"],
      needsHumanReason: RECORDED_UNSAT_REASON,
    });
    // A minimal but REAL ready-pool-check output (the driver spawns this as a subprocess): nothing to
    // promote, nothing to classify — the round's only interesting product is the parking reading.
    const fake = path.join(root, "fake-ready.mjs");
    fs.writeFileSync(
      fake,
      'console.log(JSON.stringify({ pool: 0, should_apply: false, promotions: [], applied_promotions: [], candidates: [] }));\n',
    );
    const res = spawnSync(
      process.execPath,
      [
        "--no-warnings", "--experimental-strip-types", DRIVER,
        "--root", root, "--max-rounds", "2", "--interval", "0", "--json",
        "--ready-pool-cmd", `${process.execPath} ${fake}`,
        "--resource-gate-cmd", "node -e process.exit(0)",
      ],
      { encoding: "utf8", timeout: 120_000 },
    );
    assert.equal(res.status, 0, `driver --max-rounds 2 must exit 0:\nstdout=${res.stdout}\nstderr=${res.stderr}`);

    // EVERY round carries it — not just the first (this is the 「每轮真跑」 half of the AC). Two rounds
    // are driven and each round event must carry its own reading.
    const rounds = res.stdout.trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.event === "round");
    assert.equal(rounds.length, 2, `two rounds must be driven:\n${res.stdout}`);
    for (const r of rounds) {
      assert.ok(r.needs_human_parking, `round ${r.round} carries needs_human_parking: ${JSON.stringify(r).slice(0, 400)}`);
      assert.deepEqual(r.needs_human_parking.stale.map((t) => t.id), ["gap-fixture-parked"], `round ${r.round} reports the stale park`);
      assert.equal(r.needs_human_parking.tasks[0].judge, "unsatisfiableUnannotatedAc");
    }

    // Durable carrier: the reading is on disk after the round (an external reader needs no stdout).
    const file = path.join(root, READING_REL);
    assert.ok(fs.existsSync(file), `the driver persists ${READING_REL}`);
    const persisted = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(persisted.reported_stale, 1);
    assert.deepEqual(persisted.stale.map((t) => t.id), ["gap-fixture-parked"]);

    // And the human-visible channel: the driver log says WHICH task and WHICH judge.
    assert.ok(
      res.stderr.includes("gap-fixture-parked") && res.stderr.includes("unsatisfiableUnannotatedAc"),
      `stderr names the stale park and its judge:\n${res.stderr}`,
    );
    // Still read-only end-to-end.
    assert.ok(/^status:\s*needs-human\b/m.test(fs.readFileSync(path.join(root, "tasks", "gap-fixture-parked.md"), "utf8")), "status unchanged");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC1 — the REAL store: the reading partitions every needs-human task (no board-count pinning)", (t) => {
  const res = runCli(REPO_ROOT);
  assert.equal(res.status, 0, `real-repo detector must exit 0:\n${res.stdout}${res.stderr}`);
  const out = JSON.parse(res.stdout);
  assert.equal(out.evaluated, true, "the real repo has a tasks/ dir");
  // ⛔ The real board's needs-human count is DATA, not a product invariant: the loop flips needs-human
  // tasks to done as their criteria are repaired, and it periodically reaches 0. When it does, the
  // partitioning arm below has nothing to partition — so this test must NOT read that state as a
  // product defect (it is not one) NOR as a pass (the arm would be vacuous). Skip, honestly named.
  if (out.needs_human_total === 0) {
    t.skip("the real board currently carries no needs-human tasks — the partitioning reading is not evaluable");
    return;
  }
  assert.equal(
    Object.values(out.counts).reduce((a, b) => a + b, 0),
    out.needs_human_total,
    `the four states partition the store: ${JSON.stringify(out.counts)}`,
  );
  assert.equal(out.stale.length, out.counts["parking-reason-stale"]);
  for (const t of out.stale) {
    assert.ok(t.judge, `a reported stale park must name its judge: ${JSON.stringify(t)}`);
    assert.equal(t.currentHits.length, 0, "clean today ⇒ no current hits");
  }
  // The archived needs-human-recheck.ts is NOT the mechanism here: it never re-ran a criterion.
  const archived = path.join(REPO_ROOT, "archive/2026-09-07-zero-call-scripts/plugin/scripts/needs-human-recheck.ts");
  assert.ok(fs.existsSync(archived), "the archived time/survival-axis detector stays archived (not resurrected)");
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// JUDGE 2 — 「AC 未全勾」 is a REGISTERED parking criterion (tasks/gap-meta-recheckneedshumanparking)
//
// THE DEFECT THIS PINS: PARKING_JUDGES registered only `unsatisfiableUnannotatedAc`, while the WORKER
// path parks on the AC-completion criterion — worker-driver.acShortCircuitVerdict writes
// `- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并勾选 AC`. Measured 2026-12-11,
// parking.needsHuman.counts = {"parking-reason-stale":1,"still-blocked":0,"no-registered-judge":5,
// "not-evaluated":3}: the whole worker population fell in `no-registered-judge` and was never
// re-judged, so AC-965's carrier `gap-fleet-concurrency-resource-scan` sat on that reason with its AC
// block ALREADY 5/5 ticked and the flip gate returning `pass` — and nothing reported it.
//
// Coverage map:
//   JUDGE2(a) the REAL recorded sentence selects a registered judge, and the state follows the BODY
//             alone (recorded reason byte-identical both times): unticked ⇒ still-blocked, ticked ⇒
//             parking-reason-stale (reported).
//   JUDGE2(b) the criterion can go RED (⛔ DoD: 判据本身能取假): the fully-ticked body must not read
//             `hit`, the unticked body must not read `clean`, and NEITHER may read `not-evaluated`.
//   JUDGE2(c) parity with the flip gate over the REAL task store: wherever `flipAcGateVerdict` can
//             evaluate a body, this judge's clean/hit IS that gate's verdict (⛔ not a parallel judge).
//   JUDGE2(d) a body declaring NEITHER an AC nor a DoD section is `not-evaluated`, never `clean`.
//   JUDGE2(e) `（待外部）` / 外层验证 leftovers read CLEAN — the classifier the flip predicate itself uses.
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/** The recorded reason the WORKER path writes, verbatim from production
 *  (tasks/gap-fleet-concurrency-resource-scan `## Blocker`). */
const RECORDED_AC_NOT_CHECKED_REASON = "AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并勾选 AC";

test("JUDGE2(a) — the WORKER 'AC 未全勾' park is now a REGISTERED judge, and its state follows the BODY", () => {
  const root = makeRoot("ac-judge");
  try {
    const id = "gap-fixture-ac-parked";
    const blocker = buildBlockerSection(RECORDED_AC_NOT_CHECKED_REASON, { ts: "2026-12-11T20:13:31.000Z", runId: "r-ac" });
    // Run 1 — the round the parking reason describes: the AC is still unticked ⇒ the criterion still
    // fires ⇒ the park is still justified ⇒ NOT reported.
    writeTask(root, id, { acItems: ["- [ ] AC1 贴出证据"], blockerSection: blocker });
    const first = readReading(root).tasks.find((t) => t.id === id);
    assert.equal(first.judge, "acNotAllChecked", `the recorded sentence must select the registered judge: ${JSON.stringify(first)}`);
    assert.equal(first.state, "still-blocked", `an unticked AC block must NOT be reported: ${JSON.stringify(first)}`);
    assert.deepEqual(first.currentHits, ["AC1 贴出证据"], "the still-unchecked item is carried verbatim");

    // Run 2 — the SAME recorded reason (the record does not change until the worker rewrites it), only
    // the BODY changed: the AC block is now ALL TICKED (the state AC-965's carrier reached) ⇒ the
    // recorded criterion is clean today ⇒ the parking reason has expired ⇒ REPORTED. A detector that
    // trusted the recorded text (or had no judge for it) could never produce this flip.
    writeTask(root, id, { acItems: ["- [x] AC1 贴出证据"], blockerSection: blocker });
    const second = readReading(root);
    const secondTask = second.tasks.find((t) => t.id === id);
    assert.equal(secondTask.state, "parking-reason-stale", `a NOW-fully-ticked AC block MUST be reported: ${JSON.stringify(secondTask)}`);
    assert.equal(secondTask.judge, "acNotAllChecked");
    assert.equal(secondTask.recordedReason, RECORDED_AC_NOT_CHECKED_REASON, "the recorded reason is carried verbatim");
    assert.deepEqual(second.stale.map((t) => t.id), [id], "the stale list names the task");
    assert.equal(second.counts["no-registered-judge"], 0, `this reason must NOT fall in no-registered-judge: ${JSON.stringify(second.counts)}`);

    // Runs 3/4 — the SAME flip on the body shape the FLIP GATE ITSELF can read (both an AC and a DoD
    // section present ⇒ judgeAcNotAllChecked takes its ① branch and the gate's verdict IS the answer).
    // ⛔ Without this arm the two runs above pin only the section-pair branch, and a ① branch that
    // returned a CONSTANT would still pass them (measured: a "① always clean" / "① always hit" mutation
    // left them green — only JUDGE2(c) caught it).
    writeTask(root, id, { acItems: ["- [ ] AC1 贴出证据"], dodItems: ["- [x] DoD1 实现落地"], blockerSection: blocker });
    const third = readReading(root).tasks.find((t) => t.id === id);
    assert.equal(third.state, "still-blocked", `gate-readable body, AC unticked ⇒ still blocking: ${JSON.stringify(third)}`);
    assert.deepEqual(third.currentHits, ["AC1 贴出证据"], "①'s hit list carries the pending item texts");
    writeTask(root, id, { acItems: ["- [x] AC1 贴出证据"], dodItems: ["- [x] DoD1 实现落地"], blockerSection: blocker });
    const fourth = readReading(root).tasks.find((t) => t.id === id);
    assert.equal(fourth.state, "parking-reason-stale", `gate-readable body, AC all ticked ⇒ the reason expired: ${JSON.stringify(fourth)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("JUDGE2(b) — the criterion can take FALSE: fully-ticked ≠ hit, unticked ≠ clean, neither not-evaluated", () => {
  const L = String.fromCharCode(10);
  // The two bodies differ ONLY in the checkboxes — the same shape the AC's own command builds.
  const full = ["## AC", "- [x] a", "- [x] b"].join(L);
  const part = ["## AC", "- [x] a", "- [ ] b"].join(L);
  const reason = `- 未落地原因：${RECORDED_AC_NOT_CHECKED_REASON}——续做只需验证并勾选 AC`;
  const judge = registeredJudgeFor(reason);
  assert.ok(judge, "the worker reason line must be matched by a registered judge token");

  const f = judge.judge(full);
  const p = judge.judge(part);
  // Both directions are asserted: an implementation that returns a constant (always-hit or always-clean)
  // fails exactly one of these, and an implementation that cannot read the section fails both.
  assert.equal(f.evaluated, true, `a fully-ticked AC block must be READ, not 未评估: ${JSON.stringify(f)}`);
  assert.notEqual(f.status, "hit", `fully-ticked must not read as blocking: ${JSON.stringify(f)}`);
  assert.deepEqual(f.hits, [], "no offending items once every box is ticked");
  assert.equal(p.evaluated, true, `an unticked AC block must be READ, not 未评估: ${JSON.stringify(p)}`);
  assert.equal(p.status, "hit", `an unticked box must read as blocking: ${JSON.stringify(p)}`);
  assert.deepEqual(p.hits, ["b"], "the offending item text is carried verbatim");
});

test("JUDGE2(c) — PARITY with the flip gate on the REAL task store (⛔ not a parallel criterion)", () => {
  const tasksDir = path.join(REPO_ROOT, "tasks");
  const files = fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md"));
  assert.ok(files.length > 0, "the real task store must carry bodies to compare over");
  const judge = registeredJudgeFor(`- 未落地原因：${RECORDED_AC_NOT_CHECKED_REASON}`);
  let compared = 0;
  const disagreements = [];
  for (const file of files) {
    const body = fs.readFileSync(path.join(tasksDir, file), "utf8");
    const gate = flipAcGateVerdict(body);
    if (gate.status === "not-evaluated") continue; // the gate cannot read it ⇒ nothing to compare
    compared += 1;
    const v = judge.judge(body);
    const mine = v.evaluated === true && v.status !== "hit" ? "pass" : "refused";
    const theirs = gate.ok ? "pass" : "refused";
    if (mine !== theirs) disagreements.push(`${file}: judge=${mine} gate=${theirs} (${JSON.stringify(v)})`);
  }
  // A zero-comparison run would make this arm vacuous — fail loudly instead (硬规则 3b on the test itself).
  assert.ok(compared > 50, `the parity arm must actually compare real bodies (compared=${compared})`);
  assert.deepEqual(disagreements, [], `every gate-readable body must judge identically: ${JSON.stringify(disagreements.slice(0, 3))}`);
});

test("JUDGE2(d) — a body declaring NEITHER section is not-evaluated, NEVER clean (hard rule 3b)", () => {
  const judge = registeredJudgeFor(`- 未落地原因：${RECORDED_AC_NOT_CHECKED_REASON}`);
  const v = judge.judge("## Proposal" + String.fromCharCode(10) + String.fromCharCode(10) + "no boxes here at all");
  assert.equal(v.evaluated, false, `an unreadable body must not read as clean: ${JSON.stringify(v)}`);
  assert.deepEqual(v.hits, [], "未评估 carries no hits");
});

test("JUDGE2(e) — `（待外部）` / 外层验证 leftovers read CLEAN (the flip predicate's own classifier)", () => {
  const L = String.fromCharCode(10);
  const judge = registeredJudgeFor(`- 未落地原因：${RECORDED_AC_NOT_CHECKED_REASON}`);
  const external = ["## AC", "- [x] a", "- [ ] b（待外部）", "- [ ] c ——外层 verification-round 验证"].join(L);
  const v = judge.judge(external);
  assert.equal(v.evaluated, true, `the body is readable: ${JSON.stringify(v)}`);
  assert.equal(v.status, "clean", `every remaining item is externally satisfied ⇒ not blocking: ${JSON.stringify(v)}`);
  assert.deepEqual(v.hits, []);
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// ARM 2 — body-PARKED tasks (tasks/gap-meta-needs-human-parking-recheck-2)
//
// THE DEFECT THIS PINS: `ready-pool-check.isParked` is only the EXCLUSION half. A task stamping a
// line-start `**PARKED` drops out of the dispatch pool, and the un-park instruction printed in its own
// body is re-run by NOTHING. Measured 2026-11-06: gap-goal-driver-filing-ledger's declared check had
// been printing `landed` for hours while the five remaining GOAL-914 tasks sat behind its depends_on
// edge, every round reading stalled/world-gated with nobody told the block had cleared.
//
// Coverage map:
//   AC2(a) the DECLARED command is really RE-RUN — the falsifiable pair is two tasks carrying the
//          byte-identical marker, one declaring `true` (reported) and one declaring `false` (not).
//          A detector that echoed the declaration could not separate them.
//   AC2(b) the declared EXPECTED TOKEN is part of the pass predicate: `echo offline` under
//          `输出 online` is NOT a pass, though it exits 0. Without this arm, `gh api …` printing
//          `offline` would report a stale park — a false un-park signal.
//   AC2(c) prose-only / absent declarations are `no-unpark-check` (a condition only a human can
//          judge), which is a DIFFERENT value from `not-evaluated`.
//   AC2(d) an un-readable declaration is `not-evaluated`, never `no-unpark-check` and never a pass.
//   AC2(e) the deadline is real: a hanging command is killed and reads `not-evaluated (timeout)`.
//   AC2(f) the capability judge runs BEFORE execution: a declared write-capable command is refused
//          and its side effect does not happen.
//   AC2(g) a root without tasks/ is `parked.evaluated:false`, not an empty all-clear.
//   AC2(h) promotion-driver is the LIVE per-round consumer of this arm too.
//   AC2(i) nothing writes `status` and nothing deletes the marker.
//   AC2(j) the REAL store partitions the parked population and reports only re-run-green checks.
//   AC2(k) a code span the declaration DISOWNS as deprecated is a CITATION, not the live check
//          (tasks/gap-meta-checkparkedone) — while a deprecation in a NEIGHBOURING sentence must not
//          disown an unrelated live check.
//   AC2(l) a bare shell ASSIGNMENT is structurally exit 0 (硬规则 4) ⇒ `not-evaluated`, never
//          `unpark-passed`; and a genuine check still reads `unpark-still-blocked` in the SAME run,
//          so the repair cannot be faked by never reporting a pass.
//   AC2(m) a marker on a TERMINAL task (done/superseded) is RESIDUE: counted in `parked_total`, named
//          in `terminal_markers`, never evaluated, never an actionable entry — while a live task with
//          the SAME passing check is still reported (tasks/gap-meta-parkedunparkstate).
//   AC2(n) a pass must SURVIVE the PARKED marker being removed (tasks/gap-meta-isbareassignmentcommand):
//          a declaration whose success condition IS 「still parked」 reads `not-evaluated` and never
//          enters `entries`, while the producer's ruling-reading shape flips still-blocked → passed in
//          the SAME run — and the falsifiability half is ⛔ NOT seam-injectable: `run` pinned to
//          「exit 0 + still-parked」 may not mint a pass.
//   AC2(o) a `## Unpark` HEADING declaration is READ (tasks/gap-ac1060-unpark-check-subject-and-polarity):
//          the heading form carries its command in the SECTION, which the bullet-only reader reported as
//          `no-unpark-check` — a real subject read exactly like no subject. The command must be the
//          ANNOUNCED span inside that section, ⛔ never the first prose path/variable cited there.
//   AC2(p) the LAST *REAL* declaration wins: a later 「解除停放 = 人工裁定」 PROSE bullet may not shadow a
//          live check sitting above it (the measured 2026-12-27 shape of `gap-prompt-compact-pilot`),
//          and the shadowing label line is named on the entry instead of being dropped silently.
//   AC2(q) POLARITY is measured, not assumed: `inverted` only from a definite non-pass of the
//          marker-removed copy, `normal` only from a pass that survived it, `unestablished` for a check
//          that is merely red today — three distinct values in ONE run (硬规则 3b).
// ═══════════════════════════════════════════════════════════════════════════════════════════════

/** Write a fixture task carrying a LINE-START `**PARKED` marker plus an optional declaration block. */
function writeParkedTask(root, id, { status = "ready", declaration = null } = {}) {
  const decl = declaration === null ? "" : `\n## Unpark\n\n${declaration}\n`;
  const body =
    `---\nid: ${id}\ntitle: "fixture ${id}"\nstatus: ${status}\nlabels:\n  - gap\nparent: null\nchildren: []\nextra: {}\n---\n` +
    `**PARKED**（fixture, 2026-11-06 — execution suspended pending the check below）\n\n` +
    `## Proposal\n\nFixture task for the body-PARKED arm of needs-human-parking-recheck (well over forty non-whitespace characters).\n` +
    decl;
  const file = path.join(root, "tasks", `${id}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return file;
}

/** Run the detector and return the whole reading (both arms). `extraArgs` = CLI flags (e.g. a timeout). */
function readBoard(root, ...extraArgs) {
  const res = spawnSync(
    "node",
    ["--no-warnings", "--experimental-strip-types", CHECKER, "--root", root, "--json", ...extraArgs],
    { encoding: "utf8" },
  );
  assert.equal(res.status, 0, `detector must exit 0, got ${res.status}:\n${res.stdout}${res.stderr}`);
  return JSON.parse(res.stdout);
}

test("AC2(a) — the DECLARED unpark command is really RE-RUN (identical marker, opposite commands)", () => {
  const root = makeRoot("unpark-run");
  try {
    writeParkedTask(root, "gap-fixture-unpark-ok", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`true`",
    });
    writeParkedTask(root, "gap-fixture-unpark-no", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`false`",
    });
    const out = readBoard(root).parked;

    const ok = out.tasks.find((t) => t.id === "gap-fixture-unpark-ok");
    const no = out.tasks.find((t) => t.id === "gap-fixture-unpark-no");
    assert.equal(ok.command, "true", "the declared command is extracted verbatim from the inline code span");
    assert.equal(ok.state, "unpark-passed", `a check that passes today MUST be reported: ${JSON.stringify(ok)}`);
    assert.equal(ok.exitCode, 0, "the REAL exit code is carried");
    assert.equal(no.command, "false");
    assert.equal(no.state, "unpark-still-blocked", `a check that still fails must NOT be reported: ${JSON.stringify(no)}`);
    assert.notEqual(no.exitCode, 0);
    assert.deepEqual(out.entries.map((t) => t.id), ["gap-fixture-unpark-ok"], "only the passing one is reported");
    assert.equal(out.reported_passed, 1);
    assert.equal(out.counts["unpark-still-blocked"], 1);
    assert.equal(out.parked_total, 2);
    // The four states partition the parked population.
    assert.equal(
      Object.values(out.counts).reduce((a, b) => a + b, 0),
      out.parked_total,
      `counts must partition the PARKED store: ${JSON.stringify(out.counts)} vs ${out.parked_total}`,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(b) — the declared EXPECTED TOKEN is part of the pass predicate (exit 0 alone is not enough)", () => {
  const root = makeRoot("unpark-token");
  try {
    // Both declarations are shaped exactly like gap-ci-self-hosted-runner-shares-fleet-host's live one:
    // the command exits 0 in BOTH cases; only the printed token differs.
    writeParkedTask(root, "gap-fixture-token-hit", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`echo online` —— 输出 `online` 即解除 park。",
    });
    writeParkedTask(root, "gap-fixture-token-miss", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`echo offline` —— 输出 `online` 即解除 park。",
    });
    const out = readBoard(root).parked;
    const hit = out.tasks.find((t) => t.id === "gap-fixture-token-hit");
    const miss = out.tasks.find((t) => t.id === "gap-fixture-token-miss");
    assert.equal(hit.expectedOutput, "online", "the declared expected token is parsed out of the prose");
    assert.equal(hit.state, "unpark-passed", `output carries the token ⇒ reported: ${JSON.stringify(hit)}`);
    assert.equal(miss.expectedOutput, "online");
    assert.equal(miss.exitCode, 0, "precondition: the command DID exit 0 — the miss must come from the token");
    assert.equal(
      miss.state,
      "unpark-still-blocked",
      `exit 0 WITHOUT the declared token must NOT be reported as unparked: ${JSON.stringify(miss)}`,
    );
    assert.deepEqual(out.entries.map((t) => t.id), ["gap-fixture-token-hit"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(c) — no declaration / a prose-only declaration are no-unpark-check (distinct from not-evaluated)", () => {
  const root = makeRoot("unpark-prose");
  try {
    writeParkedTask(root, "gap-fixture-no-decl");
    // The live shape of gap-official-dist-delivery-…: a runnable-looking LABEL, but a condition only a
    // human can judge ("a recorded authorization naming (i)…(ii)…(iii)…").
    writeParkedTask(root, "gap-fixture-prose-decl", {
      declaration: "Unpark condition: a recorded authorization naming (i) which host, and (ii) which artifact.",
    });
    const out = readBoard(root).parked;
    for (const id of ["gap-fixture-no-decl", "gap-fixture-prose-decl"]) {
      const t = out.tasks.find((x) => x.id === id);
      assert.equal(t.state, "no-unpark-check", `${id} declares no runnable command: ${JSON.stringify(t)}`);
      assert.equal(t.command, null);
    }
    assert.deepEqual(out.entries, [], "a prose condition is never reported as a satisfied check");
    assert.equal(out.counts["no-unpark-check"], 2);
    assert.equal(out.counts["not-evaluated"], 0, "「no runnable command」 must not be counted as 「could not read」");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(d) — an unreadable declaration is not-evaluated, never a pass (hard rule 3b)", () => {
  const root = makeRoot("unpark-unreadable");
  try {
    // A declaration label that carries a code span which is plainly NOT a command (a CJK prose
    // quotation). Reading it as `no-unpark-check` would silently drop the task; reading it as a pass
    // would be the 3b inversion. It must be its own value.
    writeParkedTask(root, "gap-fixture-bad-span", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`须由人工评审结论` —— 输出 `通过`。",
    });
    const out = readBoard(root).parked;
    const t = out.tasks.find((x) => x.id === "gap-fixture-bad-span");
    assert.equal(t.state, "not-evaluated", `unreadable declaration ⇒ not-evaluated: ${JSON.stringify(t)}`);
    assert.ok(t.note.includes("not command-shaped"), `the note says WHY it could not be read: ${t.note}`);
    assert.deepEqual(out.entries, [], "未评估 must never be reported as a satisfied check");
    assert.equal(out.counts["not-evaluated"], 1);
    assert.equal(out.counts["no-unpark-check"], 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(e) — the deadline is real: a hanging unpark command is killed and reads not-evaluated", () => {
  const root = makeRoot("unpark-timeout");
  try {
    writeParkedTask(root, "gap-fixture-hangs", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`sleep 3`",
    });
    const started = Date.now();
    const out = readBoard(root, "--unpark-timeout-ms", "400").parked;
    const elapsed = Date.now() - started;
    const t = out.tasks.find((x) => x.id === "gap-fixture-hangs");
    assert.equal(t.state, "not-evaluated", `a killed command has NO verdict — ⛔ not 「still blocked」: ${JSON.stringify(t)}`);
    assert.ok(t.note.includes("400ms deadline"), `the note names the deadline that fired: ${t.note}`);
    assert.ok(elapsed < 3000, `the command must be killed at the deadline, not left to finish (took ${elapsed}ms)`);
    assert.deepEqual(out.entries, [], "a timeout is never reported as a satisfied check");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(f) — the capability judge runs BEFORE execution: a write-capable command is refused, not run", () => {
  const root = makeRoot("unpark-capability");
  try {
    // The workspace declares `touch ` write-capable (the SAME declaration file the goal paths read).
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    fs.writeFileSync(
      path.join(root, ".quay", "criterion-capabilities.json"),
      JSON.stringify({ writeCapableCommands: [{ id: "fixture-touch", pattern: "^touch\\s" }] }),
    );
    const canary = path.join(root, "created-by-unpark");
    writeParkedTask(root, "gap-fixture-writes", {
      declaration: `- **unpark 检查（只读、可直接跑）**：\`touch ${canary}\``,
    });
    const out = readBoard(root).parked;
    const t = out.tasks.find((x) => x.id === "gap-fixture-writes");
    assert.equal(t.state, "not-evaluated", `a refused command has no verdict: ${JSON.stringify(t)}`);
    assert.ok(t.note.includes("criterion-side-effect"), `the capability judge's stable code is carried: ${t.note}`);
    assert.equal(fs.existsSync(canary), false, "⛔ the refused command must NOT have run — its side effect is absent");
    assert.deepEqual(out.entries, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(g) — a root without tasks/ is parked.evaluated:false, not an empty all-clear", () => {
  const root = makeRoot("unpark-notasks");
  try {
    const out = readBoard(root).parked;
    assert.equal(out.evaluated, false, "no tasks dir ⇒ the PARKED population was not read");
    assert.equal(out.reason, "no-tasks-dir");
    assert.deepEqual(out.entries, []);
    assert.equal(out.parked_total, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(i) — nothing writes status and the PARKED marker survives the scan", () => {
  const root = makeRoot("unpark-readonly");
  try {
    const file = writeParkedTask(root, "gap-fixture-unpark-ok", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`true`",
    });
    const before = fs.readFileSync(file, "utf8");
    const out = readBoard(root).parked;
    assert.equal(out.reported_passed, 1, "precondition: this fixture IS a satisfied park (else the test proves nothing)");
    assert.equal(fs.readFileSync(file, "utf8"), before, "a report must NOT rewrite the task file");
    assert.ok(/^\*\*PARKED\b/m.test(before), "the marker is still there — deleting it stays the human/manager's act");
    assert.ok(/^status:\s*ready\b/m.test(before), "status unchanged");
    // ⛔ The detector alone persists nothing; only the driver writes the reading file.
    assert.equal(fs.existsSync(path.join(root, READING_REL)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(h) — promotion-driver is the LIVE consumer of the PARKED arm: every round carries it and persists it", () => {
  const root = makeRoot("unpark-driver");
  try {
    writeParkedTask(root, "gap-fixture-unpark-ok", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`true`",
    });
    writeParkedTask(root, "gap-fixture-unpark-no", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`false`",
    });
    const fake = path.join(root, "fake-ready.mjs");
    fs.writeFileSync(
      fake,
      'console.log(JSON.stringify({ pool: 0, should_apply: false, promotions: [], applied_promotions: [], candidates: [] }));\n',
    );
    const res = spawnSync(
      process.execPath,
      [
        "--no-warnings", "--experimental-strip-types", DRIVER,
        "--root", root, "--max-rounds", "2", "--interval", "0", "--json",
        "--ready-pool-cmd", `${process.execPath} ${fake}`,
        "--resource-gate-cmd", "node -e process.exit(0)",
      ],
      { encoding: "utf8", timeout: 120_000 },
    );
    assert.equal(res.status, 0, `driver --max-rounds 2 must exit 0:\nstdout=${res.stdout}\nstderr=${res.stderr}`);

    const rounds = res.stdout.trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.event === "round");
    assert.equal(rounds.length, 2, `two rounds must be driven:\n${res.stdout}`);
    for (const r of rounds) {
      assert.ok(r.parked_unpark, `round ${r.round} carries parked_unpark: ${JSON.stringify(r).slice(0, 400)}`);
      assert.deepEqual(r.parked_unpark.entries.map((t) => t.id), ["gap-fixture-unpark-ok"], `round ${r.round} reports the satisfied park`);
      assert.equal(r.parked_unpark.counts["unpark-still-blocked"], 1, "the still-failing one is counted, not reported");
    }

    // Durable carrier (the ONE file, both arms) — an external reader needs no stdout.
    const persisted = JSON.parse(fs.readFileSync(path.join(root, READING_REL), "utf8"));
    assert.ok(persisted.parked, "the reading file carries the PARKED arm");
    assert.equal(persisted.parked.reported_passed, 1);
    assert.deepEqual(persisted.parked.entries.map((t) => t.id), ["gap-fixture-unpark-ok"]);

    // And the human-visible channel: the driver log says WHICH task.
    assert.ok(
      res.stderr.includes("gap-fixture-unpark-ok") && res.stderr.includes("body-PARKED task(s) whose DECLARED unpark check"),
      `stderr names the satisfied park:\n${res.stderr}`,
    );
    // Still read-only end-to-end: neither task's marker nor status moved.
    for (const f of ["gap-fixture-unpark-ok.md", "gap-fixture-unpark-no.md"]) {
      const text = fs.readFileSync(path.join(root, "tasks", f), "utf8");
      assert.ok(/^\*\*PARKED\b/m.test(text), `${f}: marker untouched by the driver`);
      assert.ok(/^status:\s*ready\b/m.test(text), `${f}: status untouched by the driver`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(k) — a span the declaration DISOWNS as deprecated is a CITATION, not the live check", () => {
  const root = makeRoot("unpark-deprecated");
  try {
    // The EXACT shape of tasks/gap-prompt-compact-pilot.md's `## Unpark` block: its only code span
    // is named to be disowned (「旧谓词（`X`）已废弃」). Running that citation reported
    // `unpark-passed` forever while the task body itself said the condition did NOT hold.
    writeParkedTask(root, "gap-fixture-deprecated-only", {
      declaration:
        "- **解除停放 = 人工裁定**（本节记录即裁定）。⛔ 旧谓词（artifact 里 `realRetryDriven===true`）**已废弃**：artifact 由本任务的 AC2 写入。",
    });
    // The mirror: a deprecation in a NEIGHBOURING sentence must NOT disown an unrelated live check —
    // otherwise 「就有个已经废弃的旧检查」 would silently drop every task that mentions one.
    writeParkedTask(root, "gap-fixture-deprecated-then-live", {
      declaration: "- **unpark 检查（只读、可直接跑）**：旧谓词 `false` 已废弃。现用：`true`",
    });
    const out = readBoard(root).parked;

    const only = out.tasks.find((t) => t.id === "gap-fixture-deprecated-only");
    assert.equal(only.command, null, `a disowned citation is NOT run as the command: ${JSON.stringify(only)}`);
    assert.equal(only.state, "no-unpark-check", `a body that only disowns a predicate declares no live check: ${JSON.stringify(only)}`);
    assert.ok(only.note.includes("DEPRECATED"), `the note says WHY there is no command: ${only.note}`);

    const live = out.tasks.find((t) => t.id === "gap-fixture-deprecated-then-live");
    assert.equal(live.command, "true", `the first LIVE span is the command: ${JSON.stringify(live)}`);
    assert.equal(live.state, "unpark-passed", `a live check still runs and is reported: ${JSON.stringify(live)}`);
    assert.deepEqual(out.entries.map((t) => t.id), ["gap-fixture-deprecated-then-live"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(l) — a bare shell ASSIGNMENT exits 0 by construction (硬规则 4): never unpark-passed", () => {
  const root = makeRoot("unpark-assignment");
  try {
    writeParkedTask(root, "gap-fixture-assignment", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`FOO===true`",
    });
    // A quoted VALUE carrying a separator is still one assignment, ⛔ not a second command.
    writeParkedTask(root, "gap-fixture-quoted-assignment", {
      declaration: '- **unpark 检查（只读、可直接跑）**：`FOO="a;b"`',
    });
    // Positive control IN THE SAME RUN: a genuine check must still be judged, so the repair cannot be
    // faked by reporting `not-evaluated` for everything.
    writeParkedTask(root, "gap-fixture-real-check", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`false`",
    });
    const out = readBoard(root).parked;

    for (const id of ["gap-fixture-assignment", "gap-fixture-quoted-assignment"]) {
      const t = out.tasks.find((x) => x.id === id);
      assert.equal(t.state, "not-evaluated", `an assignment's exit 0 is an identity, not a measurement: ${JSON.stringify(t)}`);
      assert.ok(t.note.includes("bare shell ASSIGNMENT"), `the note names the non-measurement: ${t.note}`);
    }
    const real = out.tasks.find((x) => x.id === "gap-fixture-real-check");
    assert.equal(real.state, "unpark-still-blocked", `a genuine failing check still reads still-blocked: ${JSON.stringify(real)}`);
    assert.deepEqual(out.entries, [], "neither an assignment nor a failing check is reported as an unparked task");
    assert.equal(out.counts["unpark-passed"], 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(m) — a TERMINAL task's stale marker is COUNTED but never evaluated or reported (tasks/gap-meta-parkedunparkstate)", () => {
  // THE DEFECT THIS PINS: the population is selected by the line-start marker alone, which says nothing
  // about status. A `done` task whose marker was never deleted therefore sat in `entries` forever as an
  // actionable `unpark-passed`, and the only remedy the reading offered was 「a person should delete
  // that marker」. Measured 2026-12-21T04:44:07Z (parking.parked.entries):
  // `gap-ac255-worker-kind-explicit-stop-never-resumed` — status `done`, state `unpark-passed` — every
  // round. A terminal task can never be dispatched again, so its park cannot be cleared by anybody.
  const root = makeRoot("unpark-terminal");
  try {
    // Both carry the byte-identical declaration, and `true` PASSES in both cases: the ONLY difference
    // is the status. A detector that keyed on the command could not separate them (the split must come
    // from the status layer, not from the declaration).
    const declaration = "- **unpark 检查（只读、可直接跑）**：`true`";
    writeParkedTask(root, "gap-fixture-done-parked", { status: "done", declaration });
    writeParkedTask(root, "gap-fixture-superseded-parked", { status: "superseded", declaration });
    writeParkedTask(root, "gap-fixture-live-parked", { status: "todo", declaration });
    const out = readBoard(root).parked;

    // ① Nothing is silently dropped: every marker-carrying task is still counted, and the terminal ones
    //    are NAMED (枚举，不布尔 — a bare count nobody can act on is not a reading).
    assert.equal(out.parked_total, 3, `every PARKED task stays counted: ${JSON.stringify(out)}`);
    assert.deepEqual(
      out.terminal_markers.map((t) => `${t.id}:${t.status}`),
      ["gap-fixture-done-parked:done", "gap-fixture-superseded-parked:superseded"],
      `terminal markers are named with their status: ${JSON.stringify(out.terminal_markers)}`,
    );
    assert.equal(
      out.tasks.length + out.terminal_markers.length,
      out.parked_total,
      "the evaluated population + the terminal residue partition parked_total",
    );
    // ② ⛔ Neither terminal task gets a VERDICT — the check was never run for them.
    for (const id of ["gap-fixture-done-parked", "gap-fixture-superseded-parked"]) {
      assert.equal(out.tasks.find((x) => x.id === id), undefined, `${id} must not be evaluated at all`);
      assert.ok(!out.entries.some((e) => e.id === id), `${id} must never be an actionable entry`);
    }
    // ③ The negative control IN THE SAME RUN: the live task with the SAME passing check IS reported —
    //    so the repair cannot be faked by blanket suppression (硬规则 4: the arm must still be able to
    //    fire, or its silence proves nothing).
    assert.deepEqual(out.entries.map((e) => e.id), ["gap-fixture-live-parked"], `only the live task is actionable: ${JSON.stringify(out.entries)}`);
    assert.equal(out.entries[0].status, "todo");
    assert.equal(out.counts["unpark-passed"], 1, "counts bucket the EVALUATED population only");
    assert.equal(
      Object.values(out.counts).reduce((a, b) => a + b, 0),
      out.tasks.length,
      "the four states partition the evaluated population",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(n) — a pass must SURVIVE the PARKED marker being removed (tasks/gap-meta-isbareassignmentcommand)", () => {
  // THE DEFECT THIS PINS: `checkParkedOne` minted `unpark-passed` on ANY exit-0 declared check, so a
  // declaration whose SUCCESS CONDITION IS 「still parked」 —
  //   grep -q '^\*\*PARKED\*\*' tasks/<id>.md && echo still-parked
  // — was published as an actionable un-park (measured 2026-12-24T21:28:04Z, `reportedPassed:1`, the
  // entry's own output `still-parked`). A pass is a READING only if it survives the marker being
  // removed; the falsifiability half runs the SAME command over a marker-stripped copy.
  const root = makeRoot("unpark-marker-removed");
  try {
    const invId = "gap-fixture-inverted";
    const genId = "gap-fixture-genuine";
    // ① The inverted declaration: its exit 0 IS the still-parked state (the marker is present).
    writeParkedTask(root, invId, {
      declaration: `- **unpark 检查（只读、可直接跑）**：\`grep -q '^\\*\\*PARKED\\*\\*' tasks/${invId}.md && echo still-parked\``,
    });
    // ② The PRODUCER'S real shape (meta-driver.renderHumanCallBody): it reads the un-park RULING the
    //    manager writes into the body, so it survives marker removal in both directions.
    writeParkedTask(root, genId, {
      declaration: `- **unpark 检查（只读、可直接跑）**：\`grep -q '^## 人的裁定' tasks/${genId}.md && echo ruled\` —— 输出 \`ruled\` 即解除 park`,
    });

    const before = readBoard(root).parked;
    const inv = before.tasks.find((t) => t.id === invId);
    const genBefore = before.tasks.find((t) => t.id === genId);
    assert.equal(inv.exitCode, 0, `precondition: the inverted command DID exit 0 — the marker is present: ${JSON.stringify(inv)}`);
    assert.equal(
      inv.state,
      "not-evaluated",
      `a check whose exit 0 IS the still-parked state must not be a verdict: ${JSON.stringify(inv)}`,
    );
    assert.ok(/marker removed|falsif/.test(inv.note), `the note names the falsifiability failure: ${inv.note}`);
    assert.ok(!before.entries.some((e) => e.id === invId), "⛔ the inverted declaration is never an actionable entry");
    assert.equal(genBefore.state, "unpark-still-blocked", `with no ruling written the genuine check still fails: ${JSON.stringify(genBefore)}`);

    // ③ The ruling is now written into the body (the manager's act) — the SAME check flips to a PASS,
    //    so the repair cannot be faked by never reporting one.
    fs.appendFileSync(
      path.join(root, "tasks", `${genId}.md`),
      `\n## 人的裁定\n\n- 2026-12-25 fixture: the blocking record is cleared for ${genId}.\n`,
    );
    const after = readBoard(root).parked;
    const genAfter = after.tasks.find((t) => t.id === genId);
    assert.equal(genAfter.state, "unpark-passed", `a check that survives marker removal IS a pass: ${JSON.stringify(genAfter)}`);
    assert.deepEqual(after.entries.map((e) => e.id), [genId], `only the surviving pass is actionable: ${JSON.stringify(after.entries)}`);

    // ④ ⛔ THE FALSIFIABILITY HALF IS NOT SEAM-INJECTABLE: pinning the `run` seam to 「exit 0 +
    //    still-parked」 (the exact injection tasks/gap-meta-isbareassignmentcommand's AC uses) must not
    //    mint a pass — otherwise a host could forge 「it survived marker removal」.
    const invertedBody = fs.readFileSync(path.join(root, "tasks", `${invId}.md`), "utf8");
    const forged = checkParkedOne(invId, "needs-human", invertedBody, {
      cwd: root,
      capability: () => ({ capability: "read-only", code: "injected", reasons: [] }),
      run: () => ({ code: 0, timedOut: false, output: "still-parked", error: null }),
    });
    assert.notEqual(forged.state, "unpark-passed", `the seam may not certify its own pass: ${JSON.stringify(forged)}`);
    assert.equal(forged.state, "not-evaluated", `a pinned seam leaves no verdict, not a pass: ${JSON.stringify(forged)}`);

    // ⑤ The stripping predicate is line-start only: a quoted mention of the marker is NOT stripped.
    assert.equal(
      stripParkedMarkerLines("**PARKED**（x）\nbody quotes `**PARKED**`\n  **PARKED** (y)"),
      "body quotes `**PARKED**`",
      "the copy drops marker LINES, never a quoted citation of the marker inside prose",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(o) — a `## Unpark` HEADING declaration is READ, and only its ANNOUNCED span is run", () => {
  // THE DEFECT THIS PINS (tasks/gap-ac1060-unpark-check-subject-and-polarity): the declaration reader
  // knew only BULLET/BOLD label lines, so `tasks/gap-prompt-compact-real-retry-observation.md`'s
  //   ## Unpark / 完成检查
  //   - 只读命令（可直接跑）：`node -e "…"`
  // read as `no-unpark-check` — 「a runnable check exists」 and 「no check exists」 had the same value.
  // Measured 2026-12-27 (parking.parked.counts): unpark-still-blocked 0 / no-unpark-check 3.
  const root = makeRoot("unpark-heading");
  try {
    // ① The live heading shape, opposite commands under the SAME heading: a reader that echoed the
    //    declaration could not separate them.
    writeParkedTask(root, "gap-fixture-heading-ok", {
      declaration: "- 只读命令（可直接跑）：`echo cleared` —— 输出 `cleared` 即解除 park。",
    });
    writeParkedTask(root, "gap-fixture-heading-no", {
      declaration: "- 只读命令（可直接跑）：`false` —— 输出 `cleared` 即解除 park。",
    });
    // ② A prose path cited ABOVE the check must NOT be executed as the command: taking the first span in
    //    a `## Unpark` SECTION is how `- **入场条件**：…（从 `.quay/x.jsonl` 计数）` would run a path.
    writeParkedTask(root, "gap-fixture-heading-prose-first", {
      declaration:
        "- **入场条件（只读）**：从 `.quay/worker-outcome.jsonl` 按 task 计数，`QUAY_X` 只按 id 设置。\n" +
        "- 只读命令（可直接跑）：`false`",
    });
    // ③ A section whose ONLY span is prose is NOT executed and says so — `no-unpark-check`, ⛔ not a run.
    writeParkedTask(root, "gap-fixture-heading-prose-only", {
      declaration: "- **当前状态**：artifact 不存在（见 `docs/analysis/prompt-compact-pilot.json`）⇒ 保持 PARKED。",
    });
    const out = readBoard(root).parked;

    const ok = out.tasks.find((t) => t.id === "gap-fixture-heading-ok");
    assert.equal(ok.command, "echo cleared", `the heading form's announced span IS the command: ${JSON.stringify(ok)}`);
    assert.equal(ok.state, "unpark-passed", `a heading declaration really runs: ${JSON.stringify(ok)}`);
    const no = out.tasks.find((t) => t.id === "gap-fixture-heading-no");
    assert.equal(no.command, "false", `the heading form is read in BOTH directions: ${JSON.stringify(no)}`);
    assert.equal(no.state, "unpark-still-blocked", `a failing heading check is still blocked: ${JSON.stringify(no)}`);

    const proseFirst = out.tasks.find((t) => t.id === "gap-fixture-heading-prose-first");
    assert.equal(
      proseFirst.command,
      "false",
      `the ANNOUNCED span wins over a prose path cited above it: ${JSON.stringify(proseFirst)}`,
    );
    assert.equal(proseFirst.state, "unpark-still-blocked", `and it is really run: ${JSON.stringify(proseFirst)}`);

    const proseOnly = out.tasks.find((t) => t.id === "gap-fixture-heading-prose-only");
    assert.equal(proseOnly.command, null, `an un-announced span is ⛔ not executed: ${JSON.stringify(proseOnly)}`);
    assert.equal(proseOnly.state, "no-unpark-check", `no announced command ⇒ no-unpark-check: ${JSON.stringify(proseOnly)}`);
    assert.ok(
      proseOnly.note.includes("NOT announced as a command") && proseOnly.note.includes("prompt-compact-pilot.json"),
      `the note NAMES the span it refused to run (⛔ not 「本来就没写命令」): ${proseOnly.note}`,
    );
    assert.deepEqual(out.entries.map((t) => t.id), ["gap-fixture-heading-ok"], `only the passing one is actionable: ${JSON.stringify(out.entries)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(p) — a later PROSE label line may not shadow a live check above it", () => {
  // THE DEFECT THIS PINS: 「last label line wins」 treated `- **解除停放 = 人工裁定**（本节记录即裁定）…`
  // as a re-declaration, so a body that had JUST been given a real check above it still read
  // `no-unpark-check` (measured 2026-12-27 on tasks/gap-prompt-compact-pilot.md — the task's own reader
  // fix silently discarded the subject it had just been given). The LAST *REAL* declaration must win,
  // and the shadowing label line must be NAMED on the entry rather than dropped.
  const root = makeRoot("unpark-shadow");
  try {
    const id = "gap-fixture-shadowed";
    writeParkedTask(root, id, {
      declaration:
        `- **unpark 检查（只读、可直接跑）**：\`grep -q '^## 人的裁定' tasks/${id}.md && echo ruled\` —— 输出 \`ruled\`。\n` +
        "- **解除停放 = 人工裁定**（本节记录即裁定）。⛔ 旧谓词（artifact 里 `realRetryDriven===true`）**已废弃**。",
    });
    // The negative control IN THE SAME RUN: with the ruling written, the very same body PASSES — the
    // reader did not merely pick a command, it picked the one the body means.
    fs.appendFileSync(path.join(root, "tasks", `${id}.md`), `\n## 人的裁定\n\n- 2026-12-27 fixture ruling.\n`);

    const out = readBoard(root).parked;
    const t = out.tasks.find((x) => x.id === id);
    assert.equal(
      t.command,
      `grep -q '^## 人的裁定' tasks/${id}.md && echo ruled`,
      `the LIVE check wins over the later prose bullet: ${JSON.stringify(t)}`,
    );
    assert.equal(t.state, "unpark-passed", `and it is really run: ${JSON.stringify(t)}`);
    assert.equal(t.polarity, "normal", `a pass that survived marker removal is measured normal: ${JSON.stringify(t)}`);
    assert.ok(
      /later label line|re-read it/.test(t.note) && /已废弃|deprecated citation/.test(t.note),
      `the shadowing label line is NAMED on the actionable entry, ⛔ not dropped silently: ${t.note}`,
    );

    // And a body whose ONLY declaration is that prose bullet still reads `no-unpark-check` (the fix did
    // not turn a prose body into a subject).
    writeParkedTask(root, "gap-fixture-prose-only-body", {
      declaration: "- **解除停放 = 人工裁定**（本节记录即裁定）。⛔ 旧谓词（`x===true`）**已废弃**。",
    });
    const prose = readBoard(root).parked.tasks.find((x) => x.id === "gap-fixture-prose-only-body");
    assert.equal(prose.state, "no-unpark-check", `a prose-only body is still no-unpark-check: ${JSON.stringify(prose)}`);
    assert.ok(prose.note.includes("DEPRECATED"), `and the note says WHY: ${prose.note}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(q) — POLARITY is measured, never assumed (硬规则 3b: three distinct values)", () => {
  // tasks/gap-ac1060-unpark-check-subject-and-polarity AC2: an exit-0-is-still-parked check must read
  // `not-evaluated` with the DIRECTION named (「exit 0 是 still-parked，marker 移除后 exit 1」) — never
  // `unpark-passed`, and never `unpark-still-blocked` (we have no verdict). One run, all three values.
  const root = makeRoot("unpark-polarity");
  try {
    const invId = "gap-fixture-inv";
    writeParkedTask(root, invId, {
      declaration: `- **unpark 检查（只读、可直接跑）**：\`grep -q '^\\*\\*PARKED\\*\\*' tasks/${invId}.md && echo still-parked\``,
    });
    writeParkedTask(root, "gap-fixture-red", {
      declaration: "- **unpark 检查（只读、可直接跑）**：`false`",
    });
    const okId = "gap-fixture-ruled";
    writeParkedTask(root, okId, {
      declaration: `- **unpark 检查（只读、可直接跑）**：\`grep -q '^## 人的裁定' tasks/${okId}.md && echo ruled\``,
    });
    fs.appendFileSync(path.join(root, "tasks", `${okId}.md`), `\n## 人的裁定\n\n- 2026-12-27 fixture ruling.\n`);

    const out = readBoard(root).parked;

    const inv = out.tasks.find((t) => t.id === invId);
    assert.equal(inv.state, "not-evaluated", `exit 0 = still-parked is NOT a verdict: ${JSON.stringify(inv)}`);
    assert.equal(inv.polarity, "inverted", `and the direction IS measured: ${JSON.stringify(inv)}`);
    assert.ok(
      inv.note.includes("exit 0 是 still-parked，marker 移除后 exit 1"),
      `the note names BOTH the direction and its evidence: ${inv.note}`,
    );
    assert.notEqual(inv.state, "unpark-passed", "⛔ a reversed check may never be a pass");
    assert.notEqual(inv.state, "unpark-still-blocked", "⛔ and it may never be a 「still blocked」 verdict either");
    assert.ok(!out.entries.some((e) => e.id === invId), "⛔ never an actionable entry");

    const red = out.tasks.find((t) => t.id === "gap-fixture-red");
    assert.equal(red.state, "unpark-still-blocked", `a red check is still blocked: ${JSON.stringify(red)}`);
    assert.equal(
      red.polarity,
      "unestablished",
      `⛔ 「只是今天红」 is NOT evidence about what exit 0 would mean: ${JSON.stringify(red)}`,
    );

    const ok = out.tasks.find((t) => t.id === okId);
    assert.equal(ok.state, "unpark-passed", `a ruling-reading check passes: ${JSON.stringify(ok)}`);
    assert.equal(ok.polarity, "normal", `a pass that survived marker removal is measured normal: ${JSON.stringify(ok)}`);

    // The three values really partition this run — a reader that stamped one constant could not.
    assert.deepEqual(
      out.tasks.map((t) => t.polarity).sort(),
      ["inverted", "normal", "unestablished"],
      `all three polarity values occur in ONE run: ${JSON.stringify(out.tasks.map((t) => [t.id, t.polarity]))}`,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2(j) — the REAL store: the PARKED arm partitions the population and reports only re-run-green checks", (t) => {
  const out = readBoard(REPO_ROOT).parked;
  assert.equal(out.evaluated, true, "the real repo has a tasks/ dir");
  // The population is partitioned by the EVALUATED tasks (four states) PLUS the terminal residue —
  // ⛔ parked_total alone, which would let a terminal task vanish from the counts unnoticed.
  assert.equal(
    Object.values(out.counts).reduce((a, b) => a + b, 0) + out.terminal_markers.length,
    out.parked_total,
    `counts + terminal_markers must partition the PARKED store: ${JSON.stringify(out.counts)} + ${out.terminal_markers.length} vs ${out.parked_total}`,
  );
  assert.equal(
    Object.values(out.counts).reduce((a, b) => a + b, 0),
    out.tasks.length,
    "the four states partition the evaluated population",
  );
  for (const m of out.terminal_markers) {
    assert.ok(m.status === "done" || m.status === "superseded", `only a terminal status may be parked as residue: ${JSON.stringify(m)}`);
    assert.ok(!out.entries.some((e) => e.id === m.id), `a terminal task is never an actionable entry: ${m.id}`);
  }
  assert.equal(out.entries.length, out.counts["unpark-passed"]);
  for (const e of out.entries) {
    assert.ok(e.command, `a reported PARKED task must carry the command that passed: ${JSON.stringify(e)}`);
    assert.equal(e.exitCode, 0, `a reported park's command exited 0: ${JSON.stringify(e)}`);
    if (e.expectedOutput) {
      assert.ok(e.output.includes(e.expectedOutput), `the declared token really appears in the output: ${JSON.stringify(e)}`);
    }
  }
  // ⛔ Not vacuous: if the real board carries NO runnable declaration at all, this arm has no live
  // subject and its `entries: []` would be indistinguishable from a broken detector. Say so honestly
  // instead of passing silently (hard rule 3b).
  if (out.counts["unpark-passed"] + out.counts["unpark-still-blocked"] === 0) {
    t.skip("no body-PARKED task on the real board declares a runnable unpark check — the arm is not exercisable here");
    return;
  }
  assert.ok(out.parked_total > 0, "the real board carries body-PARKED tasks");
});
