// @test-group engine
// ratchet-baseline.test.mjs — tasks/gap-routine-semantic-dedup-scan-baseline-reader-septuplication:
// the ONE shrink-only ratchet reader/writer that the `semantic-dedup-scan` routine's
// `baseline-reader-septuplication` finding (kind identity-replication, verdict real-duplication)
// asked to be extracted out of SEVEN byte-identical reader bodies + THREE near-identical writer
// bodies.
//
// This file is the module's DIRECT unit test. The refactored call sites keep their own tests
// (task-ac-carryover-check / task-contract-check / bare-dir-touches-check /
// touches-one-entry-one-path-check / threshold-scope-check), which is what proves the extraction
// changed no observable behaviour; this file proves the mechanism itself, including the arms a
// call-site test would only reach through a whole-store fixture.
//
// Bidirectionality (硬规则 2): every refusal arm asserts BOTH that the write was refused AND that
// nothing was written to disk — the refusal reason alone is satisfiable by a function that returns
// early after writing.
//
// Run:
//   scripts/test.sh plugin/test/ratchet-baseline.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASELINE_COUNT_RE,
  RATCHET_RESOLVED_LABEL,
  baselinePath,
  checkBaselineShrinkOnly,
  diffRatchetBaseline,
  formatRatchetTerm,
  judgeRatchet,
  parseBaselineCount,
  parseRatchetEntryLines,
  parseRatchetBaselineText,
  ratchetNewEntriesLabel,
  ratchetReportRow,
  ratchetWriteRequested,
  readRatchetBaseline,
  writeRatchetBaseline,
} from "../scripts/ratchet-baseline.ts";

// Every mkdtemp result goes into this carrier, which the single after() hook below drains —
// the tmp-leak-pairing-check / test-isolation-check R6 pairing requirement.
const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

function mkTmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ratchet-baseline-"));
  tmpDirs.push(dir);
  return dir;
}

/** The three per-consumer knobs, so every call site in this file differs only where a real
 *  consumer does. */
function opts(extra = {}) {
  return {
    headerLines: ["# demo-baseline.md — shrink-only", "#", "# Format: one entry per line."],
    entriesLabel: "violations",
    newEntryLabel: "violation(s)",
    overCeilingAdvice: "fix violations, do not add them",
    ...extra,
  };
}

const REL = "docs/analysis/demo-baseline.md";

// ── the pure text half ──────────────────────────────────────────────────────────────────────────

test("parseRatchetBaselineText: comments/blanks dropped, entries trimmed, ceiling read", () => {
  const { baseline, baselineCount } = parseRatchetBaselineText(
    "# demo — a header\n#\n# baseline-count: 3\n\n  tasks/a.md: V1  \ntasks/b.md: V2\n",
  );
  assert.equal(baselineCount, 3);
  assert.deepEqual([...baseline], ["tasks/a.md: V1", "tasks/b.md: V2"]);
});

test("parseRatchetBaselineText: absent ceiling token ⇒ null (no ceiling enforced), NOT 0", () => {
  // 硬规则 3b: "no ceiling recorded" must not be spelled the same way as "ceiling is zero".
  const { baseline, baselineCount } = parseRatchetBaselineText("# demo\n\ntasks/a.md: V1\n");
  assert.equal(baselineCount, null);
  assert.deepEqual([...baseline], ["tasks/a.md: V1"]);
});

test("parseRatchetBaselineText: a '#' INSIDE an entry is not a comment (only a line-initial one is)", () => {
  const { baseline } = parseRatchetBaselineText("# hash-in-entry\ntasks/a.md: V#1\n");
  assert.deepEqual([...baseline], ["tasks/a.md: V#1"]);
});

// tasks/gap-routine-semantic-dedup-scan-parse-line-list-identical: the entry-line grammar is its
// own export now that TWO consumers (`parseExemptionList` / `parseViolationList`) delegate to it.
// These arms pin what the delegation must preserve: ORDER (the callers re-emit the list as
// authored), `\r?\n` (a CRLF file must not leave `\r` glued to each entry), and the fact that the
// list form does NOT collapse duplicates (the Set form does, one layer up).
test("parseRatchetEntryLines: order preserved, blanks/comments dropped, entries trimmed", () => {
  assert.deepEqual(
    parseRatchetEntryLines("# header\n\n  tasks/b.md: V2  \n#\ntasks/a.md: V1\n"),
    ["tasks/b.md: V2", "tasks/a.md: V1"],
  );
});

test("parseRatchetEntryLines: CRLF is one line break, not an entry with a trailing '\\r'", () => {
  assert.deepEqual(parseRatchetEntryLines("tasks/a.md: V1\r\ntasks/b.md: V2\r\n"), [
    "tasks/a.md: V1",
    "tasks/b.md: V2",
  ]);
});

test("parseRatchetEntryLines: the LIST keeps duplicates — Set-collapsing is parseRatchetBaselineText's job", () => {
  // Distinct from `parseRatchetBaselineText`, which returns a Set: a caller that re-emits the list
  // (the shrink-only writer's round-trip) must see what was authored, not a silent dedupe.
  assert.deepEqual(parseRatchetEntryLines("tasks/a.md: V1\ntasks/a.md: V1\n"), [
    "tasks/a.md: V1",
    "tasks/a.md: V1",
  ]);
  assert.equal(parseRatchetBaselineText("tasks/a.md: V1\ntasks/a.md: V1\n").baseline.size, 1);
});

test("BASELINE_COUNT_RE is unanchored at the end — the regex the seven extracted readers used", () => {
  // Pinning the exact token shape the extraction had to preserve: a trailing annotation after the
  // number still yields the number (an end-anchored regex would silently read null here).
  assert.equal("# baseline-count: 12  (re-anchored 2026-09-29)".match(BASELINE_COUNT_RE)[1], "12");
});

test("parseBaselineCount: the ceiling-only half shares the readers' grammar — the anchored copy is retired", () => {
  // tasks/gap-routine-semantic-dedup-scan-parse-baseline-count-divergent-anchor (routine
  // `semantic-dedup-scan`): this function used to be a byte-identical body in
  // test-framework-policy-check.ts AND test-isolation-check.ts, both spelling
  // `^#\s*baseline-count:\s*(\d+)\s*$` while every entry-set reader spelled
  // `^# baseline-count:\s*(\d+)`. Same token, same files, two grammars — and the ANCHORED one was
  // the WEAKER: under it a header annotated after the number read null ⇒ "no ceiling enforced"
  // (硬规则 3b), so a trailing annotation silently voided the commit-surviving AC4 backstop. The
  // bodies were identical to each other and divergent from the readers, which is why the fix is
  // extraction onto the readers' grammar rather than a third spelling.
  //
  // MUTATION CONTROL: reinstate the anchored regex and the trailing-prose arm below turns null.
  assert.equal(parseBaselineCount("# baseline-count: 51"), 51);
  assert.equal(parseBaselineCount("# baseline-count: 51  (frozen by DIR-028)\n"), 51,
    "trailing prose must not void the ceiling (this is the arm the anchored grammar failed)");
  assert.equal(parseBaselineCount("#  baseline-count: 7\n"), 7,
    "extra whitespace after '#' — read by the retired anchored copy, not by the readers; ONE grammar now reads it");
  assert.equal(parseBaselineCount("#baseline-count: 7\n"), 7, "no space after '#' at all");
  // Absent token ⇒ null, NOT 0 — "no ceiling recorded" must not be spelled like "ceiling is zero".
  assert.equal(parseBaselineCount("# a header with no ceiling token\n\ntasks/a.md: V1\n"), null);
});

test("baselinePath: the FOUR ratchets' shared derivation — a `/`-separated rel joins SEGMENTWISE", () => {
  // tasks/gap-routine-semantic-dedup-scan-baseline-file-quad (routine `semantic-dedup-scan`,
  // finding `baseline-file-quad`, kind byte-identical-body, verdict real-duplication):
  // host-repo-surface-ratchet / import-graph-check / quay-init-closure-ratchet / sh-census-check
  // each exported a `baselineFile(root)` whose body was byte-identical —
  // `path.join(root, ...BASELINE_FILE_REL.split("/"))` — differing only in the module-local
  // `BASELINE_FILE_REL` it closed over. The mechanism is now this one function; the constant stays
  // at each call site.
  //
  // This test pins the mechanism, not the call sites. The FOUR consumers' own tests
  // (host-repo-surface-ratchet / import-graph-check / quay-init-closure-ratchet / sh-census-check)
  // are what prove the extraction changed no observable path — same division of labour as the
  // reader/writer extraction above.
  assert.equal(
    baselinePath("/repo", "docs/analysis/x.baseline.json"),
    path.join("/repo", "docs", "analysis", "x.baseline.json"),
  );
  // The SEGMENTWISE arm — the observable difference from a `root + "/" + rel` concat: the rel's
  // separators are structural, so a `./` prefix and a doubled `/` normalize away instead of
  // surviving as literal path text. (MUTATION CONTROL: replace the body with `root + "/" + rel`
  // and this line yields "/repo/./plugin//x.json".)
  assert.equal(baselinePath("/repo", "./plugin//x.json"), "/repo/plugin/x.json");
});

test("real repo: every baseline file that carries the token yields a positive ceiling under the shared parser", () => {
  // 硬规则 4 推论三: read the PRODUCTION carriers, not a fixture. This is the non-tautological half
  // of "one grammar" — after the extraction `parseBaselineCount(t)` and
  // `parseRatchetBaselineText(t).baselineCount` are the same expression, so asserting they agree
  // would be a量 that structurally cannot fail. What CAN fail is a real header going unreadable
  // under a future grammar change.
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const carriers = [
    ...fs.readdirSync(path.join(repoRoot, "docs/analysis")).filter((f) => f.endsWith(".md")).map((f) => `docs/analysis/${f}`),
    ...fs.readdirSync(path.join(repoRoot, "plugin")).filter((f) => f.endsWith(".txt")).map((f) => `plugin/${f}`),
  ];
  const withToken = [];
  const unreadable = [];
  for (const rel of carriers) {
    const text = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    if (!/^#[ \t]*baseline-count:/m.test(text)) continue;
    withToken.push(rel);
    const n = parseBaselineCount(text);
    if (n === null || !Number.isInteger(n) || n <= 0) unreadable.push(`${rel} → ${n}`);
  }
  // Non-vacuity: the enumeration must actually have found the carriers, or the arm above is a loop
  // over nothing that passes for the wrong reason.
  assert.ok(withToken.length >= 5, `expected >=5 baseline-carrying files, found ${withToken.length}: ${withToken.join(", ")}`);
  assert.deepEqual(unreadable, [], `baseline files whose ceiling no longer parses: ${unreadable.join(", ")}`);
});

// ── the reader ──────────────────────────────────────────────────────────────────────────────────

test("readRatchetBaseline: absent file ⇒ empty set + null count (the shrink-only floor)", () => {
  const root = mkTmp();
  const { baseline, baselineCount } = readRatchetBaseline(root, REL);
  assert.equal(baseline.size, 0);
  assert.equal(baselineCount, null);
});

test("readRatchetBaseline: present file round-trips what parseRatchetBaselineText reads", () => {
  const root = mkTmp();
  fs.mkdirSync(path.join(root, "docs/analysis"), { recursive: true });
  fs.writeFileSync(path.join(root, REL), "# baseline-count: 1\n\ntasks/a.md: V1\n");
  const { baseline, baselineCount } = readRatchetBaseline(root, REL);
  assert.equal(baselineCount, 1);
  assert.deepEqual([...baseline], ["tasks/a.md: V1"]);
});

// ── the writer ──────────────────────────────────────────────────────────────────────────────────

test("writeRatchetBaseline: writes headerLines + ceiling + entries, and creates the dir", () => {
  const root = mkTmp();
  const r = writeRatchetBaseline(root, REL, ["tasks/a.md: V1", "tasks/b.md: V2"], opts());
  assert.equal(r.ok, true, r.reason);
  const text = fs.readFileSync(path.join(root, REL), "utf8");
  assert.match(text, /^# demo-baseline\.md — shrink-only\n#\n# Format: one entry per line\.\n# baseline-count: 2\n\ntasks\/a\.md: V1\ntasks\/b\.md: V2\n$/);
  assert.match(r.reason, /ratchet list written \(2 entry\/entries; ceiling 2\)/);
});

test("writeRatchetBaseline: an over-ceiling write is REFUSED and writes NOTHING", () => {
  const root = mkTmp();
  writeRatchetBaseline(root, REL, [], opts());
  const before = fs.readFileSync(path.join(root, REL), "utf8");
  const r = writeRatchetBaseline(root, REL, ["tasks/new.md: V9"], opts());
  assert.equal(r.ok, false);
  assert.match(r.reason, /current violations \(1\) exceed the ratchet ceiling \(0\)/);
  assert.equal(fs.readFileSync(path.join(root, REL), "utf8"), before, "a refused write must not touch the file");
});

test("writeRatchetBaseline: a NEW entry under the ceiling is still REFUSED (the real shrink-only arm)", () => {
  // The ceiling alone is not the ratchet: the same COUNT with a different MEMBER must still be
  // refused, which is the arm a count-only guard would let through.
  const root = mkTmp();
  writeRatchetBaseline(root, REL, ["tasks/a.md: V1"], opts());
  const r = writeRatchetBaseline(root, REL, ["tasks/b.md: V2"], opts());
  assert.equal(r.ok, false);
  assert.match(r.reason, /refusing to write: 1 NEW violation\(s\) not in the baseline/);
  assert.match(fs.readFileSync(path.join(root, REL), "utf8"), /tasks\/a\.md: V1/, "the old list survives a refused write");
});

test("writeRatchetBaseline: re-writing the SAME list is allowed; shrinking is allowed", () => {
  const root = mkTmp();
  writeRatchetBaseline(root, REL, ["tasks/a.md: V1", "tasks/b.md: V2"], opts());
  const same = writeRatchetBaseline(root, REL, ["tasks/a.md: V1", "tasks/b.md: V2"], opts());
  assert.equal(same.ok, true, same.reason);
  const shrunk = writeRatchetBaseline(root, REL, ["tasks/a.md: V1"], opts());
  assert.equal(shrunk.ok, true, shrunk.reason);
  assert.match(fs.readFileSync(path.join(root, REL), "utf8"), /# baseline-count: 2\n\ntasks\/a\.md: V1\n$/);
});

test("writeRatchetBaseline --reset: re-anchors the ceiling to the current set, once", () => {
  const root = mkTmp();
  writeRatchetBaseline(root, REL, ["tasks/a.md: V1"], opts());
  assert.equal(writeRatchetBaseline(root, REL, ["tasks/a.md: V1", "tasks/b.md: V2"], opts()).ok, false);
  const reset = writeRatchetBaseline(root, REL, ["tasks/a.md: V1", "tasks/b.md: V2"], opts({ reset: true }));
  assert.equal(reset.ok, true, reset.reason);
  assert.match(reset.reason, /RESET to 2 entry\/entries \(ceiling re-anchored to 2\)/);
  assert.match(fs.readFileSync(path.join(root, REL), "utf8"), /# baseline-count: 2\n\ntasks\/a\.md: V1\ntasks\/b\.md: V2\n$/);
  // The guard is back on immediately afterwards.
  assert.equal(writeRatchetBaseline(root, REL, ["tasks/c.md: V3"], opts()).ok, false);
});

// ── the shared shrink-only judgment (tasks/gap-routine-semantic-dedup-scan-baseline-shrink-only-copy) ──
//
// import-graph-check / sh-census-check / shipped-set-rules each exported this same three-way body;
// the mechanism now lives here and the AXIS LIST is the one thing a caller passes in. These
// assertions cover both directions: the judgment still catches a raise (so extraction lost
// nothing), and it reports only the axes the caller named (so a consumer cannot silently inherit
// another ratchet's axes).

test("checkBaselineShrinkOnly: bootstrap / worktree-null / per-axis raise, with the caller's axis list binding", () => {
  const axes = ["userAcs", "violations"];
  const head = { userAcs: 3, violations: 2 };

  // HEAD carries no baseline file ⇒ BOOTSTRAP, explicitly labelled, never "no constraint".
  assert.deepEqual(checkBaselineShrinkOnly({ userAcs: 9, violations: 9 }, null, axes), { raised: [], bootstrap: true });
  // A null WORKING-TREE baseline is not a raise (the caller's fail-closed path owns that state).
  assert.deepEqual(checkBaselineShrinkOnly(null, head, axes), { raised: [], bootstrap: false });
  // Equal and lower both pass …
  assert.deepEqual(checkBaselineShrinkOnly({ ...head }, head, axes), { raised: [], bootstrap: false });
  assert.deepEqual(checkBaselineShrinkOnly({ userAcs: 0, violations: 1 }, head, axes), { raised: [], bootstrap: false });
  // … and a raise names exactly the axes that went up.
  assert.deepEqual(checkBaselineShrinkOnly({ userAcs: 4, violations: 5 }, head, axes), { raised: ["userAcs", "violations"], bootstrap: false });
  // The caller's axis list is BINDING: an axis it did not pass is not reported.
  assert.deepEqual(checkBaselineShrinkOnly({ userAcs: 4, violations: 2 }, head, ["violations"]), { raised: [], bootstrap: false });
});

// ── the shared OVER + shrink-only VERDICT (tasks/gap-routine-semantic-dedup-scan-ratchet-judge) ──
//
// sh-census-check#judge and shipped-set-rules#judge were the same five-field body differing only in
// their `Baseline` type; import-graph-check#judge was that core plus three extra blocked axes it
// ANDs onto `ok`. The core now lives here, so these arms pin what a consumer gets back — including
// the arms a consumer's own test would only reach through a whole-store fixture.
//
// ⛔ The two FACADES were later deleted (the same routine's `judge-facade-pair` finding): each
// consumer now calls `judgeRatchet(...)` with its own `BASELINE_AXES`, so the axis list a reader
// needs is at the call site and no longer behind a same-bodied wrapper under a second name.

test("judgeRatchet: green only when NO axis is over AND the baseline was not raised past HEAD", () => {
  const axes = ["userAcs", "violations"];
  const base = { userAcs: 3, violations: 2 };
  assert.deepEqual(judgeRatchet(base, base, base, base, axes), {
    ok: true,
    over: [],
    baselineRaised: [],
    headBaseline: base,
    bootstrap: false,
  });

  // OVER names every axis above the baseline, in the CALLER's axis order — not object-key order.
  // (MUTATION CONTROL: replace `axes.filter(…)` with `Object.keys(measured).filter(…)` and this
  // array comes back ["userAcs", "violations"].)
  const overBoth = judgeRatchet({ userAcs: 5, violations: 4 }, base, base, base, ["violations", "userAcs"]);
  assert.deepEqual(overBoth.over, ["violations", "userAcs"]);
  assert.equal(overBoth.ok, false);

  // A RAISE alone reds the verdict even when no axis is over — the shrink-only half is not extra
  // credit: a green `over` with a raised baseline is the exact bypass the guard exists for.
  const raised = judgeRatchet({ userAcs: 0, violations: 0 }, base, { userAcs: 4, violations: 2 }, base, axes);
  assert.deepEqual(raised.over, []);
  assert.deepEqual(raised.baselineRaised, ["userAcs"]);
  assert.equal(raised.ok, false);

  // BOOTSTRAP is labelled (硬规则 3b), never read as "no constraint": head null ⇒ bootstrap true,
  // headBaseline null, and no raise invented out of the absence.
  const boot = judgeRatchet(base, base, base, null, axes);
  assert.deepEqual(
    { ok: boot.ok, over: boot.over, baselineRaised: boot.baselineRaised, headBaseline: boot.headBaseline, bootstrap: boot.bootstrap },
    { ok: true, over: [], baselineRaised: [], headBaseline: null, bootstrap: true },
  );

  // The axis list is BINDING for the measured side too: a consumer baseline may carry a recorded
  // non-axis reading (shipped-set's `shipped`), and this judgment must not start ratcheting it.
  // (MUTATION CONTROL: derive `over` from the measured object's keys and "shipped" is reported.)
  const withExtra = { userAcs: 3, violations: 2, shipped: 99 };
  assert.deepEqual(judgeRatchet({ userAcs: 3, violations: 2, shipped: 200 }, withExtra, withExtra, withExtra, axes).over, []);
});

// ── the per-consumer knobs really are per-consumer (the divergence this extraction PRESERVED) ────

test("the refusal nouns come from the caller — two consumers of ONE mechanism word it differently", () => {
  const root = mkTmp();
  const acOpts = {
    entriesLabel: "unowned ACs",
    newEntryLabel: "unowned AC(s)",
    overCeilingAdvice: "give the ACs a carrying successor, do not add them",
  };
  const ac = writeRatchetBaseline(root, REL, ["tasks/x.md: AC1"], opts(acOpts));
  assert.equal(ac.ok, true, ac.reason);

  // Over-ceiling arm: BOTH the entry noun and the advice come from the caller.
  const over = writeRatchetBaseline(root, REL, ["tasks/x.md: AC1", "tasks/y.md: AC2"], opts(acOpts));
  assert.equal(over.ok, false);
  assert.match(over.reason, /current unowned ACs \(2\) exceed the ratchet ceiling \(1\)/);
  assert.match(over.reason, /give the ACs a carrying successor, do not add them/);

  // New-entry arm: a DIFFERENT noun than the violation consumers use.
  const refused = writeRatchetBaseline(root, REL, ["tasks/y.md: AC2"], opts(acOpts));
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /NEW unowned AC\(s\)/);
  assert.doesNotMatch(refused.reason, /violation/, "the AC consumer must not inherit the violation wording");
});

// ── the DELTA + write precondition + report rows (tasks/gap-routine-semantic-dedup-scan-ratchet-
//    runcli-dup, routine `semantic-dedup-scan`, finding `ratchet-runcli-dup`) ────────────────────
//
// task-ac-carryover-check.ts and task-contract-check.ts re-derived the SAME growth predicate,
// baseline/resolved formulas, `--write-ratchet` precondition and JSON/text rows inside their `runCli`
// bodies, and threshold-scope-check.ts carried a third copy that had already DRIFTED (no
// `subset`/`noBlock` axis). These arms pin the one body, including the suppression axes the drifted
// copy never had — and the last test proves the consumers no longer keep their own copies.

test("diffRatchetBaseline: new / resolved / growth in ONE body, one arm per real suppression axis", () => {
  // `read(count, entries)` is a RatchetBaseline: `count === null` is the bootstrap state (no
  // `# baseline-count:` token), which 硬规则 3b keeps DISTINGUISHABLE from a real ceiling of 0.
  const read = (count, entries) => ({ baseline: new Set(entries), baselineCount: count });

  // Bootstrap: nothing to grow against, so the first entries are recorded, never a breach, and an
  // absent baseline has nothing that could be "resolved".
  assert.deepEqual(diffRatchetBaseline(["a"], read(null, [])), {
    firstBaseline: true,
    newOnes: ["a"],
    resolved: [],
    growth: false,
  });

  // Established baseline + an entry it does not list ⇒ growth (and nothing resolved).
  assert.deepEqual(diffRatchetBaseline(["a", "b"], read(1, ["a"])), {
    firstBaseline: false,
    newOnes: ["b"],
    resolved: [],
    growth: true,
  });

  // Entries that disappeared are RESOLVED — sorted, and NOT growth on their own.
  const shrunk = diffRatchetBaseline([], read(2, ["z", "a"]));
  assert.deepEqual(shrunk.resolved, ["a", "z"]);
  assert.deepEqual(shrunk.newOnes, []);
  assert.equal(shrunk.growth, false);
  // A resolved-only run is exactly the shrunk arm; an empty baseline set short-circuits it.
  assert.deepEqual(diffRatchetBaseline([], read(0, [])).resolved, []);

  // `newOnes` keeps the CALLER's order (it is a current-set filter, not a sort).
  assert.deepEqual(diffRatchetBaseline(["b", "a"], read(1, ["a"])).newOnes, ["b"]);

  const grown = ["a", "b"];
  const withBaseline = read(1, ["a"]);

  // SUBSET (a per-file run): neither axis may fire — a baseline entry absent from the subset is not
  // "resolved", and the subset's extra entry is not growth.
  const subset = diffRatchetBaseline(grown, withBaseline, { subset: true });
  assert.equal(subset.growth, false);
  assert.deepEqual(subset.resolved, []);
  assert.deepEqual(subset.newOnes, ["b"]);

  // --no-block: growth is suppressed (the grow-only ledger is the accounting) but RESOLVED is still
  // reported — the two axes are independent, which is why one flag could not express both.
  const noBlock = diffRatchetBaseline(grown, withBaseline, { noBlock: true });
  assert.equal(noBlock.growth, false);
  assert.deepEqual(diffRatchetBaseline(["b"], read(2, ["a", "z"]), { noBlock: true }).resolved, ["a", "z"]);

  // --allow-growth and --reset-baseline each suppress growth on their own.
  assert.equal(diffRatchetBaseline(grown, withBaseline, { allowGrowth: true }).growth, false);
  assert.equal(diffRatchetBaseline(grown, withBaseline, { reset: true }).growth, false);

  // The DRIFTED third consumer (threshold-scope-check) passes NO options. Its own predicate was the
  // same expression minus subset/no-block, so the defaults must reproduce it exactly — otherwise the
  // extraction silently changed the gate it shares.
  assert.equal(diffRatchetBaseline(grown, withBaseline).growth, true);
  assert.equal(diffRatchetBaseline(grown, read(null, [])).growth, false);
  assert.equal(diffRatchetBaseline(grown, read(1, ["a"]), { reset: true }).growth, false);
});

test("ratchetWriteRequested: flag AND not-growth AND full-set AND blocking", () => {
  const calm = { growth: false };
  const breach = { growth: true };
  // The one arm that writes.
  assert.equal(ratchetWriteRequested(true, calm), true);
  assert.equal(ratchetWriteRequested(true, calm, { subset: false, noBlock: false }), true);
  // Each conjunct alone refuses: the flag, a breach, a subset scan, --no-block.
  assert.equal(ratchetWriteRequested(false, calm), false);
  assert.equal(ratchetWriteRequested(true, breach), false);
  assert.equal(ratchetWriteRequested(true, calm, { subset: true }), false);
  assert.equal(ratchetWriteRequested(true, calm, { noBlock: true }), false);
});

test("ratchetReportRow: the five keys, in the one order every --json report carries", () => {
  const row = ratchetReportRow(7, 3, { newOnes: ["x"], resolved: ["y"], growth: true });
  assert.deepEqual(Object.keys(row), ["baselineCount", "currentCount", "newViolations", "resolved", "growth"]);
  assert.deepEqual(row, { baselineCount: 7, currentCount: 3, newViolations: ["x"], resolved: ["y"], growth: true });
  // Bootstrap is LABELLED (硬规则 3b): a null ceiling is carried through as null, never as 0.
  assert.equal(ratchetReportRow(null, 0, { newOnes: [], resolved: [], growth: false }).baselineCount, null);
  // The row is derived from the delta, so the caller cannot report a count that disagrees with the
  // list it printed. (MUTATION CONTROL: pass `growth: false` while `newViolations` is non-empty and
  // this row still reflects what it was given — the ROW is a projection; the caller owns the arm.)
  assert.deepEqual(ratchetReportRow(2, 1, { newOnes: ["x"], resolved: [], growth: false }).newViolations, ["x"]);
});

test("formatRatchetTerm / ratchetNewEntriesLabel: one rendering, one spelling per arm", () => {
  // Empty list ⇒ the count alone: no ` ()` artifact.
  assert.equal(formatRatchetTerm(RATCHET_RESOLVED_LABEL, []), "resolved: 0");
  assert.equal(formatRatchetTerm(RATCHET_RESOLVED_LABEL, ["a"]), "resolved: 1 (a)");
  assert.equal(formatRatchetTerm("entries", ["a", "b"]), "entries: 2 (a, b)");
  // The label decides the wording: --no-block RECORDS, the gating arm reports growth since baseline.
  assert.equal(ratchetNewEntriesLabel(true), "recorded (non-blocking)");
  assert.equal(ratchetNewEntriesLabel(false), "new since baseline");
  assert.equal(RATCHET_RESOLVED_LABEL, "resolved");
});

test("ONE definition: the three ratchet consumers no longer carry the delta / precondition formulas", () => {
  const scriptsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts");
  const read = (name) => fs.readFileSync(path.join(scriptsDir, name), "utf8");
  // 硬规则 2 (BY POSITION, not by keyword): these are the exact formula fragments the finding named
  // (.quay/routine-findings.jsonl `ratchet-runcli-dup`), not the symbol names that also occur in
  // prose. A comment mentioning `runCli` must not be able to satisfy — or break — this arm.
  const formulaTokens = [
    "!baseline.has(",
    "[...baseline]",
    "const firstBaseline =",
    "!firstBaseline && newOnes.length > 0",
  ];
  // POSITIVE CONTROL FIRST (硬规则 2, the zero side): the predicate must HIT on a sample known to
  // carry the bodies, or a zero below would mean "the scan read nothing" (硬规则 3b).
  const home = read("ratchet-baseline.ts");
  for (const token of formulaTokens) assert.ok(home.includes(token), `the shared home must carry \`${token}\``);
  // …and ZERO in each of the three consumers, each of which must CALL the shared delta instead.
  for (const consumer of ["task-ac-carryover-check.ts", "task-contract-check.ts", "threshold-scope-check.ts"]) {
    const text = read(consumer);
    for (const token of formulaTokens) {
      assert.equal(text.includes(token), false, `${consumer} must call diffRatchetBaseline, not re-derive \`${token}\``);
    }
    assert.match(text, /diffRatchetBaseline\(/, `${consumer} must CALL the shared delta`);
    assert.match(text, /ratchetWriteRequested\(/, `${consumer} must CALL the shared write precondition`);
  }
});
