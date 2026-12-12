// @test-group product
// goal-round-carrier.test.mjs — the ONE reader of the goal driver's round log
// (tasks/gap-goal-next-unchanged-rounds-escalation, AC-943).
//
// WHAT IS UNDER TEST: `readGoalNextHistory` / `readRoundLogTail` /
// `goalNextNotEvaluatedProvenance` in `packages/quay/src/core/goal-round-carrier.ts`. Two consumers
// read the same file — the goal-driver (which feeds the projection's `history`) and the Core CLI — so
// the properties below are the contract both depend on:
//   · a BOUNDED tail read that drops a half-line at the window edge (a truncated record must never be
//     parsed as a record);
//   · rounds with no readable `goal-next` fact are FILTERED OUT (a stop request legitimately leaves
//     the fact absent — that round says nothing about any row, so it neither counts nor breaks);
//   · `null` when the file cannot be read, ⛔ NEVER `[]` (an empty history means "read it, this is the
//     first round"; conflating the two reports a 50-round wait as brand new — hard rule 3b);
//   · `maxRounds` keeps the NEWEST N (oldest → newest), because a streak counts backwards from now.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  readGoalNextHistory,
  readRoundLogTail,
} from "../src/core/goal-round-carrier.ts";

/** Repo root of THIS checkout (a task worktree during dispatch). */
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const _created = [];
function tmpDir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `goal-round-carrier-${tag}-`));
  _created.push(dir);
  return dir;
}
test.after(() => {
  for (const dir of _created) fs.rmSync(dir, { recursive: true, force: true });
});

/** The row shape a round's `goal-next` fact carries (only `ac`/`gapState` matter to the reader — it
 *  does ⛔ not validate rows: a row it cannot fully understand is still that round's reading). */
const row = (ac = "AC-001") => ({ goal: "GOAL-001", ac, gapState: "world-gated", rank: "world-gated", owner: "world", action: { kind: "wait", reason: "x" } });

/** One round record, in the envelope `computeRoundRecord` writes. `rows === null` ⇒ the round ran but
 *  produced NO `goal-next` fact (e.g. it was truncated by a stop request). `ts: null` ⇒ a record with
 *  NO timestamp at all (the caller cannot claim an age for it). */
function roundRecord(round, rows, { evaluated = true, ts = "2026-11-07T00:00:00.000Z" } = {}) {
  const facts = rows === null
    ? [{ name: "goal-ring", value: { goalCount: 1 }, state: "verified", reason: "fixture" }]
    : [{
        name: "goal-next",
        value: { rows, evaluated, cause: evaluated ? null : "fixture-cause" },
        state: evaluated ? "verified" : "not-evaluated",
        reason: "fixture",
      }];
  const rec = { round, run_id: "test-run", facts };
  if (ts !== null) rec.ts = ts;
  return rec;
}

function writeCarrier(dir, records) {
  const file = path.join(dir, "goal-round.jsonl");
  fs.writeFileSync(file, records.map((r) => `${JSON.stringify(r)}\n`).join(""), "utf8");
  return file;
}

test("AC5: a carrier with 8 identical `goal-next` rows reads back as 8 rounds, oldest → newest", () => {
  const dir = tmpDir("eight");
  const file = writeCarrier(dir, Array.from({ length: 8 }, (_, i) => roundRecord(i + 1, [row()])));

  const history = readGoalNextHistory(file);
  assert.ok(Array.isArray(history), "the file exists and parses ⇒ an array, ⛔ not null");
  assert.equal(history.length, 8, "every round carried the fact ⇒ every round is in the history");
  assert.deepEqual(history.map((r) => r.round), [1, 2, 3, 4, 5, 6, 7, 8], "ordered OLDEST → NEWEST (the streak counts backwards from the newest)");
  for (const h of history) assert.deepEqual(h.rows, [row()], "the rows travel verbatim — the reader does not re-derive them");
});

test("AC5 negative control: a MISSING carrier is `null`, ⛔ NOT an empty array", () => {
  const dir = tmpDir("missing");
  const missing = path.join(dir, "nope.jsonl");
  const history = readGoalNextHistory(missing);
  assert.equal(history, null, "unreadable ⇒ null (its own value)");
  assert.notDeepEqual(history, [], "⛔ `[]` would say 'read it, this is the first round' — the opposite of what happened");
  // Control on the other side: an EMPTY (but present) carrier IS a readable history with zero rounds.
  const empty = writeCarrier(dir, []);
  assert.deepEqual(readGoalNextHistory(empty), [], "a present-but-empty carrier is a genuine empty reading");
});

test("AC5: `maxRounds` keeps the NEWEST N rounds", () => {
  const dir = tmpDir("cap");
  const file = writeCarrier(dir, Array.from({ length: 12 }, (_, i) => roundRecord(i + 1, [row()])));
  const history = readGoalNextHistory(file, { maxRounds: 5 });
  assert.equal(history.length, 5);
  assert.deepEqual(history.map((r) => r.round), [8, 9, 10, 11, 12], "the newest five, still oldest → newest (⛔ the oldest five)");
});

test("AC5: rounds with no readable fact are FILTERED OUT — they neither count nor break", () => {
  const dir = tmpDir("filtered");
  const file = writeCarrier(dir, [
    roundRecord(1, [row()]),
    roundRecord(2, null), // truncated by a stop request: no goal-next fact at all
    roundRecord(3, [row("AC-002")]),
    roundRecord(4, [row()], { evaluated: false }), // the fact exists but as NOT-EVALUATED
    roundRecord(5, [row()]),
  ]);
  const history = readGoalNextHistory(file);
  assert.deepEqual(history.map((r) => r.round), [1, 3, 5], "only the rounds that actually carry a reading");
  assert.deepEqual(history.map((r) => r.rows[0].ac), ["AC-001", "AC-002", "AC-001"], "and their rows are the ones that round emitted");
});

test("AC5/4c: the tail read drops a HALF LINE at the window edge (a truncated record is not a record)", () => {
  const dir = tmpDir("half-line");
  const file = writeCarrier(dir, [
    roundRecord(1, [row()]),
    roundRecord(2, [row()]),
    roundRecord(3, [row()]),
  ]);
  const full = fs.statSync(file).size;
  // A window that starts in the MIDDLE of line 2: its first bytes are a fragment of a real record.
  const windowBytes = Math.floor(full / 2);
  const tail = readRoundLogTail(file, windowBytes);
  assert.ok(tail.lines.length > 0);
  for (const line of tail.lines.filter((l) => l.trim() !== "")) {
    assert.doesNotThrow(() => JSON.parse(line), `every complete line still parses (got: ${line.slice(0, 60)}…)`);
  }
  // The fragment was dropped, so nothing "parses" into a record that was never written whole.
  const history = readGoalNextHistory(file, { maxBytes: windowBytes });
  assert.ok(Array.isArray(history));
  for (const h of history) assert.ok([1, 2, 3].includes(h.round), `every returned round is a whole one (got ${h.round})`);
});

// ── the FAILURE REASON the same round already carries (task gap-meta-readgoalnextcarrier) ─────────
//
// Driven through the REAL `quay goal next` CLI — the surface the task names — because the defect is
// "what the projection surface REPORTS", not "what a helper returns": a unit-level assertion on a
// helper could go green while the CLI still printed only the cause code. `--round-log` points the
// reader at a fixture carrier and `--root` at a scratch dir, so ⛔ no goal store, no provider.

/** Run `quay goal next` against a fixture carrier; returns its exit status + merged stderr/stdout.
 *  `extraArgs` lets a caller ask for `--json` (the streams are also kept apart, because the JSON
 *  reading and the human reading live on DIFFERENT streams — stdout vs stderr). */
function goalNext(dir, records, extraArgs = []) {
  const file = writeCarrier(dir, records);
  const r = spawnSync(
    process.execPath,
    ["--experimental-strip-types", path.join(REPO, "packages/quay/bin/quay.ts"), "goal", "next", "--root", dir, "--round-log", file, ...extraArgs],
    { encoding: "utf8", timeout: 60_000 },
  );
  return { status: r.status, out: `${r.stderr ?? ""}${r.stdout ?? ""}`, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** A round whose store `list` failed: `goal-ring` holds the real message, `goal-next` only the code —
 *  exactly the two-fact shape `goal-driver.ts` writes out of the SAME catch. */
const ringFailedRound = (reason) => ({
  round: 30,
  run_id: "test-run",
  ts: "2026-12-06T22:27:27.000Z",
  facts: [
    { name: "goal-ring", value: { phase: "list" }, state: "failed", reason },
    { name: "goal-next", value: { rows: [], evaluated: false, cause: "goal-list-unreadable" }, state: "not-evaluated", reason: "未评估（cause=goal-list-unreadable）" },
  ],
});

test("AC: a NOT-EVALUATED `goal next` carries the same round's goal-ring failure REASON (exit 3 kept)", () => {
  const { status, out } = goalNext(tmpDir("ring-reason"), [ringFailedRound("list failed: ETIMEDOUT after 30000ms")]);
  assert.equal(status, 3, `NOT-EVALUATED stays a distinct exit code (got ${status}: ${out.slice(0, 300)})`);
  assert.match(out, /goal-list-unreadable/, "the stable cause code still travels — the reason is added, not substituted");
  assert.match(out, /list failed: ETIMEDOUT after 30000ms/, "the underlying goal-ring reason reaches the projection surface");
});

test("AC negative control: a VERIFIED goal-ring adds no reason (the no-reading rule is what gates it)", () => {
  const { status, out } = goalNext(tmpDir("ring-verified"), [{
    round: 31,
    run_id: "test-run",
    ts: "2026-12-06T22:30:00.000Z",
    facts: [
      { name: "goal-ring", value: { goalCount: 3 }, state: "verified", reason: "SENTINEL-ring-was-fine" },
      { name: "goal-next", value: { rows: [], evaluated: false, cause: "goal-list-unreadable" }, state: "not-evaluated", reason: "未评估（cause=goal-list-unreadable）" },
    ],
  }]);
  assert.equal(status, 3);
  assert.doesNotMatch(out, /SENTINEL-ring-was-fine/, "a verified ring explains nothing about the projection ⇒ it is not appended");
});

test("AC negative control: a round with NO goal-ring fact still reports the cause code (⛔ no fabricated reason)", () => {
  const { status, out } = goalNext(tmpDir("no-ring"), [{
    round: 32,
    run_id: "test-run",
    ts: "2026-12-06T22:35:00.000Z",
    facts: [{ name: "goal-next", value: { rows: [], evaluated: false, cause: "goal-list-unreadable" }, state: "not-evaluated", reason: "未评估（cause=goal-list-unreadable）" }],
  }]);
  assert.equal(status, 3);
  assert.match(out, /goal-list-unreadable/);
  assert.doesNotMatch(out, /goal-ring/, "nothing to carry ⇒ say nothing about the ring");
});

// ── the NOT-EVALUATED reading must say WHICH round and HOW OLD ────────────────────────────────────
//    (task gap-goal-next-not-evaluated-self-describing, GOAL-914/AC-953)
//
// THE DEFECT: `goal next` printed `{evaluated:false, cause:<the projection cause code>, reason:"round
// 5 ..."}` — a round NUMBER and nothing else. "It just went red" and "it has been frozen for half a
// day" were the SAME shape (hard rule 3b), even though `ts` sits on the very record the reader already
// holds (hard rule 4c: the quantity exists at the source and was dropped before reaching the read
// surface).
// These arms drive the REAL CLI (the surface the task names), reusing this file's `goalNext` helper
// and `roundRecord` fixture — ⛔ no second fixture generator (hard rule 5b).

test("AC1/AC-953: a NOT-EVALUATED reading carries servedFrom{round,ts,ageMs} + consecutiveNotEvaluated (exit 3 kept)", () => {
  const ts = new Date(Date.now() - 3600e3).toISOString();
  const { status, stdout } = goalNext(tmpDir("self-describing"), [roundRecord(5, [row()], { evaluated: false, ts })], ["--json"]);
  assert.equal(status, 3, `NOT-EVALUATED stays its own exit code (got ${status}: ${stdout.slice(0, 300)})`);
  const j = JSON.parse(stdout);
  assert.equal(j.evaluated, false);
  assert.equal(typeof j.cause, "string", "the pre-existing cause key keeps a value — servedFrom is ADDED, not substituted");
  assert.equal(j.servedFrom.round, 5, "servedFrom names the round that answered");
  assert.equal(j.servedFrom.ts, ts, "…and its timestamp VERBATIM (no reformatting)");
  assert.ok(
    typeof j.servedFrom.ageMs === "number" && j.servedFrom.ageMs >= 3600e3 - 5000 && j.servedFrom.ageMs <= 3600e3 + 60_000,
    `ageMs measures this record's age (~1h), got ${j.servedFrom.ageMs}`,
  );
  assert.equal(j.consecutiveNotEvaluated, 1);
});

test("AC2: consecutiveNotEvaluated counts RECORDS backwards, stops at the first evaluated round, and a NO-fact round neither counts nor breaks", () => {
  const now = Date.now();
  const iso = (ago) => new Date(now - ago).toISOString();
  const ne = (round, ago) => roundRecord(round, [row()], { evaluated: false, ts: iso(ago) });
  const { status, stdout } = goalNext(tmpDir("streak"), [
    ne(2, 9000e3),
    roundRecord(3, [row()], { ts: iso(7200e3) }), // the last round that DID produce the projection ⇒ stop here
    ne(4, 5400e3),
    ne(5, 3600e3),
    roundRecord(99, null, { ts: iso(2700e3) }), // truncated by a stop request: NO goal-next fact at all
    ne(6, 1800e3),
  ], ["--json"]);
  assert.equal(status, 3);
  const j = JSON.parse(stdout);
  assert.equal(j.servedFrom.round, 6, "the newest not-evaluated record serves the reading");
  assert.equal(
    j.consecutiveNotEvaluated,
    3,
    "counts records 6, 5, 4 then stops at round 3 — a naive 'every non-evaluated record' count gives 4, a count by round NUMBER gives 1",
  );
  assert.ok(
    typeof j.servedFrom.ageMs === "number" && j.servedFrom.ageMs >= 1800e3 && j.servedFrom.ageMs < 2400e3,
    `ageMs measures the frozen projection (~30min), got ${j.servedFrom.ageMs}`,
  );
});

test("AC3 negative control: a served record with NO usable ts reports ts/ageMs null — never a fabricated 0/now (exit 3 kept)", () => {
  const { status, stdout } = goalNext(tmpDir("no-ts"), [roundRecord(9, [row()], { evaluated: false, ts: null })], ["--json"]);
  assert.equal(status, 3);
  const j = JSON.parse(stdout);
  assert.equal(j.servedFrom.round, 9, "the record is still named");
  assert.equal(j.servedFrom.ts, null, "no parseable ts ⇒ null (⛔ NOT a fabricated now)");
  assert.equal(j.servedFrom.ageMs, null, "no age can be measured ⇒ null (⛔ NOT 0, which would read as 'just happened')");
});

test("AC3b mirror: when NO record served the reading, servedFrom and consecutiveNotEvaluated are null (not 0/now)", () => {
  const { status, stdout } = goalNext(tmpDir("no-record"), [roundRecord(1, null)], ["--json"]);
  assert.equal(status, 3);
  const j = JSON.parse(stdout);
  assert.equal(j.servedFrom, null, "no carrier record ⇒ nothing to name (⛔ never an invented provenance)");
  assert.equal(j.consecutiveNotEvaluated, null, "an unmeasured streak is NOT the number 0 (hard rule 3b)");
});

test("AC6: the human (non-JSON) path names WHEN it was served and HOW MANY rounds in a row on stderr", () => {
  const ts = new Date(Date.now() - 3600e3).toISOString();
  const { status, stderr } = goalNext(tmpDir("human"), [roundRecord(5, [row()], { evaluated: false, ts })]);
  assert.equal(status, 3);
  assert.ok(stderr.includes(ts), `the human reading names WHEN the projection was served — got: ${stderr.slice(0, 300)}`);
  assert.match(stderr, /consecutive not-evaluated rounds: 1/, `…and how many rounds in a row it has been missing — got: ${stderr.slice(0, 300)}`);
});
