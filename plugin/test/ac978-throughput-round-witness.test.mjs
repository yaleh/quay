// @test-group engine
// plugin/test/ac978-throughput-round-witness.test.mjs —
// tasks/gap-ac978-throughput-round-witness-falsifiability (GOAL-918 / AC-978).
//
// What this file judges: AC-978's criterion — the one that decides whether the quality driver's
// `throughput-ab-refresh` routine is *producing rounds* — is FALSIFIABLE. Its green currently
// carries no information, because nothing in the repo ever observes it going red for the RIGHT
// reason (硬规则 4: a criterion that can only be satisfied is not a measurement; 硬规则 3b: a
// mechanism RENAME and a mechanism STOPPAGE must not share one shape).
//
// Three witness surfaces, and only these three (the routine itself is NOT touched):
//
//   ① THE FIVE EXIT ARMS of the criterion text, run VERBATIM in a throwaway cwd against
//      constructed `.quay/quality-round.jsonl` carriers:
//        recent round (30min old, 120min interval)   ⇒ exit 0
//        stale round  (300min old, 120min interval)  ⇒ exit 1
//        a round whose value.mode does not match     ⇒ exit 1 (no matching Fact)
//        a round with no intervalMinutes             ⇒ exit 3 (not-evaluated, never "pass")
//        action:"disabled"                           ⇒ exit 3 (not-evaluated)
//   ② TWO NEGATIVE CONTROLS — the criterion copy itself is mutated, so the arms above cannot be
//      satisfied by a test that never reads the criterion text:
//        `iv*2` → `iv*20`                  ⇒ the STALE fixture flips to exit 0 (the tolerance
//                                             literal is the binding one, not decoration)
//        `name==='throughput-ab-refresh'` → `…-v2` ⇒ the RECENT fixture flips to exit 1 (the
//                                             bearing literal is the binding one)
//   ③ LITERAL BINDING ON BOTH SIDES — the criterion's two bearing literals must be the ones the
//      routine ACTUALLY emits:
//        behaviour side — call `runThroughputAbRefreshRound({root: <empty temp root>})` and compare
//                         the returned Fact's `name` / `value.mode` against the literals extracted
//                         from the criterion text (⛔ reads behaviour, never greps the source);
//        criterion side — `goals/AC-978-*.md` is exactly ONE carrier and its folded criterion
//                         starts with `node -e "` and ends with `"` (unparseable ⇒ RED, never a
//                         skip — a skipped binding is a green with no measurement in it).
//      The two sides are the same assertion read from opposite ends: rename the routine's emitted
//      mode and the criterion silently stops matching (its exit 1 is then indistinguishable from
//      "the routine stopped running"); rename the criterion's literal and this file reds.
//
// Plus one PINNED KNOWN LIMIT (⛔ not an endorsement): the criterion reads `intervalMinutes` off the
// same Fact it is judging, so an absurd interval self-certifies. The arm below pins that
// self-certification as a REPLAYABLE reading — if the AC's 口径 is ever tightened, this test reds
// to say "re-anchor the bound", instead of the limit drifting out of sight.
//
// ⛔ NOT here, by design: the production carrier. Every arm runs in a throwaway temp root; the
//    production round-cadence reading is the task's own read-only evidence, not something a unit
//    test can manufacture.
//
// Run:
//   node --test plugin/test/ac978-throughput-round-witness.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import vm from "node:vm";
import { createGoalStore } from "../../packages/quay/src/core/goal-store.ts";
import { runThroughputAbRefreshRound } from "../scripts/throughput-ab-refresh-routine.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const CARRIER_REL = path.join(".quay", "quality-round.jsonl");

/** The AC-978 goal record as the GOAL STORE hands it out — the same reader the driver's judge runs
 *  (`createGoalStore(goals).list()`), never a copy and never a hand-rolled parse of the file.
 *
 *  A YAML plain scalar folds its continuation lines with spaces; the store applies that parser, so
 *  `criterion` here is byte-identical to what the driver executes. A hand-joined copy would differ
 *  in every line break and prove nothing about the real judge.
 *
 *  Exactly ONE AC-978 record is REQUIRED: two carriers would make "the criterion" ambiguous while
 *  every arm below still passed against whichever one the store happened to return first (hard rule
 *  3b — an ambiguity must not wear the shape of a pass). */
function ac978Record() {
  const store = createGoalStore(path.join(REPO_ROOT, "goals"));
  const records = store.list({ includeEvidence: false }).filter((g) => String(g.id) === "AC-978");
  assert.equal(
    records.length,
    1,
    `goals/ must carry exactly ONE AC-978 record (found ${records.length}) — ` +
      "this test reads the criterion from the goal store, never from a copy",
  );
  const rec = records[0];
  assert.equal(rec.id, "AC-978", "the carrier read must be the AC-978 goal record");
  assert.ok(
    typeof rec.criterion === "string" && rec.criterion.length > 0,
    "the AC-978 goal record must carry a non-empty criterion — an empty/unparseable one is NOT a pass",
  );
  return rec;
}

/** The folded criterion text (`quay goal get AC-978 --json` ⇒ `.criterion`). */
function criterionText() {
  return ac978Record().criterion;
}

/** Strip the `node -e "` / `"` wrapper off the criterion, asserting it is the expected shape. */
function criterionScript(text) {
  const m = /^node -e "([\s\S]*)"$/.exec(text);
  assert.ok(
    m,
    "the AC-978 criterion must be a `node -e \"…\"` one-liner (leading `node -e \"` and trailing `\"`); " +
      `got head ${JSON.stringify(text.slice(0, 24))} tail ${JSON.stringify(text.slice(-8))} — an unparseable ` +
      "criterion is RED, never a skip",
  );
  return m[1];
}

/** One carrier row in the shape the quality driver writes (one Fact per round). */
function roundRow({ ageMinutes, intervalMinutes = 120, action = "current", name = "throughput-ab-refresh", mode = "throughput-ab-refresh-round" }) {
  const value = { mode, action };
  if (intervalMinutes !== null) value.intervalMinutes = intervalMinutes;
  return {
    round: 1,
    run_id: "ac978-witness-fixture",
    ts: new Date(Date.now() - ageMinutes * 60_000).toISOString(),
    halted: false,
    facts: [{ name, value, state: "verified", reason: null }],
  };
}

/** Run the criterion script verbatim in a per-run-unique cwd carrying `rows`.
 *  `rows === null` ⇒ no carrier is written at all (the "unreadable carrier" control). */
function runCriterion(script, rows) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "ac978-crit-"));
  try {
    if (rows !== null) {
      fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
      fs.writeFileSync(path.join(ws, CARRIER_REL), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    }
    return spawnSync(process.execPath, ["-e", script], { cwd: ws, encoding: "utf8" });
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

/** Replace exactly one occurrence, failing loudly when the anchor moved or appeared twice. */
function mutateOnce(text, from, to) {
  const hits = text.split(from).length - 1;
  assert.equal(hits, 1, `the criterion must contain ${JSON.stringify(from)} exactly once (found ${hits}) — ` +
    "a negative control whose anchor moved is a control that silently stops controlling");
  return text.replace(from, to);
}

// ── ① the five exit arms ───────────────────────────────────────────────────────────────────────

test("AC-978 判据出口臂 recent→0：30min 前的回合在 120min 间隔内 ⇒ exit 0", () => {
  const r = runCriterion(criterionScript(criterionText()), [roundRow({ ageMinutes: 30 })]);
  assert.equal(r.status, 0, `a 30min-old round within a 120min interval must pass; stderr=${r.stderr}`);
  const out = JSON.parse(r.stdout.trim());
  assert.equal(out.intervalMinutes, 120, "the printed reading must echo the Fact's own interval");
  assert.equal(out.action, "current");
  assert.ok(out.ageMinutes > 0 && out.ageMinutes < 120, `ageMinutes must be the round's wall-clock age; got ${out.ageMinutes}`);
});

test("AC-978 判据出口臂 stale→1：300min 前的回合超出 2×120min ⇒ exit 1 并说出 beyond 2x", () => {
  const r = runCriterion(criterionScript(criterionText()), [roundRow({ ageMinutes: 300 })]);
  assert.equal(r.status, 1, `a 300min-old round must be RED; stdout=${r.stdout} stderr=${r.stderr}`);
  assert.match(r.stderr, /beyond 2x its declared 120min interval/, `the red must NAME the bound; got ${JSON.stringify(r.stderr)}`);
});

test("AC-978 判据出口臂 无匹配 Fact→1：回合在但 value.mode 不匹配 ⇒ exit 1", () => {
  const r = runCriterion(criterionScript(criterionText()), [
    roundRow({ ageMinutes: 30, mode: "throughput-ab-refresh-something-else" }),
  ]);
  assert.equal(r.status, 1, `a carrier with no matching round Fact must be RED (never "no data ⇒ green"); stderr=${r.stderr}`);
  assert.match(r.stderr, /no throughput-ab-refresh production round fact on the carrier/);
});

test("AC-978 判据出口臂 缺 intervalMinutes→3：无法判断 ≠ 通过 ⇒ exit 3", () => {
  const r = runCriterion(criterionScript(criterionText()), [roundRow({ ageMinutes: 30, intervalMinutes: null })]);
  assert.equal(r.status, 3, `a round that does not declare its interval is NOT-EVALUATED (3), never 0; stderr=${r.stderr}`);
  assert.match(r.stderr, /routine does not declare its interval/);
});

test("AC-978 判据出口臂 disabled→3：无法识别的 action ⇒ exit 3", () => {
  const r = runCriterion(criterionScript(criterionText()), [roundRow({ ageMinutes: 30, action: "disabled" })]);
  assert.equal(r.status, 3, `action:"disabled" must be NOT-EVALUATED (3), never a pass; stderr=${r.stderr}`);
  assert.match(r.stderr, /unrecognized routine action "disabled"/);
});

// ── ② negative controls: the criterion text is the thing being judged ──────────────────────────

test("AC-978 负控制 容差字面量被读：iv*2→iv*20 后 stale 夹具翻绿（exit 0）", () => {
  const mutated = criterionScript(mutateOnce(criterionText(), "iv*2", "iv*20"));
  const r = runCriterion(mutated, [roundRow({ ageMinutes: 300 })]);
  assert.equal(
    r.status,
    0,
    `with the tolerance widened 10x the SAME stale fixture must pass — if it still reds, the criterion ` +
      `text is not what is being executed and the arms above prove nothing; stderr=${r.stderr}`,
  );
});

test("AC-978 负控制 承重字面量被读：name 绑定被替换后 recent 夹具翻红（exit 1）", () => {
  const mutated = criterionScript(mutateOnce(criterionText(), "name==='throughput-ab-refresh'", "name==='throughput-ab-refresh-v2'"));
  const r = runCriterion(mutated, [roundRow({ ageMinutes: 30 })]);
  assert.equal(
    r.status,
    1,
    `with the name binding moved the SAME recent fixture must red ("no ... fact on the carrier") — that ` +
      `is the shape a routine RENAME would take, and it must be distinguishable from a pass; stderr=${r.stderr}`,
  );
  assert.match(r.stderr, /no throughput-ab-refresh production round fact on the carrier/);
});

// ── ③ literal binding on both sides ───────────────────────────────────────────────────────────

test("AC-978 字面量绑定 行为侧：runThroughputAbRefreshRound 发出的 name/mode 就是判据里的两个字面量", async () => {
  const text = criterionText();
  const nameLiteral = /name===?'([^']+)'/.exec(text);
  const modeLiteral = /\.mode===?'([^']+)'/.exec(text);
  assert.ok(nameLiteral, "the criterion must carry a `name==='…'` binding — an unextractable one is RED, never skipped");
  assert.ok(modeLiteral, "the criterion must carry a `value.mode==='…'` binding — an unextractable one is RED, never skipped");

  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "ac978-fact-"));
  try {
    const fact = await runThroughputAbRefreshRound({ root: ws });
    assert.equal(fact.name, nameLiteral[1], `the routine's emitted Fact name (${JSON.stringify(fact.name)}) must be the criterion's binding (${JSON.stringify(nameLiteral[1])}) — a rename here silently turns the criterion's red into "no ... fact on the carrier"`);
    assert.equal(fact.value.mode, modeLiteral[1], `the routine's emitted value.mode (${JSON.stringify(fact.value.mode)}) must be the criterion's binding (${JSON.stringify(modeLiteral[1])})`);
    assert.equal(fact.value.action, "no-carrier", "an empty root is the no-carrier arm: the emitted shape is judged, not a spawn");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC-978 字面量绑定 判据侧：goals/AC-978-*.md 恰一个载体，折行文本以 `node -e \"` 开头、以 `\"` 结尾", () => {
  const text = criterionText();
  assert.ok(text.startsWith('node -e "'), `the criterion must start with \`node -e "\`; got ${JSON.stringify(text.slice(0, 16))}`);
  assert.ok(text.endsWith('"'), `the criterion must end with \`"\`; got ${JSON.stringify(text.slice(-16))}`);
  // The script must PARSE as a program — a fold that splits a string literal is a syntax error, and a
  // syntax error exits non-zero for a reason that has nothing to do with the round (hard rule 3b).
  // `vm.Script` compiles without executing, so this arm cannot spawn the producer or touch a carrier.
  assert.doesNotThrow(
    () => new vm.Script(criterionScript(text), { filename: "AC-978-criterion.js" }),
    "the extracted criterion must be a syntactically valid node program (folding bug?)",
  );
});

// ── ④ the pinned known limit (⛔ not an endorsement) ──────────────────────────────────────────

test("AC-978 自证上限钉子：intervalMinutes 由被judged的同一 Fact 自带 ⇒ 100000min 让 300min 前回合通过", () => {
  const r = runCriterion(criterionScript(criterionText()), [roundRow({ ageMinutes: 300, intervalMinutes: 100_000 })]);
  assert.equal(
    r.status,
    0,
    "PINNED KNOWN LIMIT: the bound is read off the same Fact being judged, so a self-declared 100000min " +
      "interval certifies a 5h-old round. If this reds, the AC's 口径 changed — re-anchor the bound in the " +
      `task body rather than loosening this arm; stderr=${r.stderr}`,
  );
});
