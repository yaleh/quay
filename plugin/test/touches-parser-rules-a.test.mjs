// @test-group engine
// touches-parser-rules-a.test.mjs — task gap-touches-parser-a-self-describing (AC2 / AC3).
//
// THE GAP THIS TEST CLOSES: the three `## Touches` rules already had ONE implementation
// (`plugin/scripts/touches-parser.ts` delegating to `packages/quay/src/domain/touches-annotation.ts`),
// but they had NO NAME and NO agent-visible code, so a rejection could not say WHICH rule fired —
// "the annotation was treated as literal text" and "that label spelling is not recognized" were the
// same untyped failure. `diagnoseTouches` names them; the two kernel tables are the naming point.
//
//   AC2  DISCRIMINATION MATRIX — for every problem code X, an input that violates rule X produces
//        the code set EXACTLY {X}: no sibling code rides along. A matrix that only asserted
//        "X is present" would pass for a diagnostic that screams every code at every input.
//   AC3  POSITIVE ARM on the REAL registry + the REAL `--help` rendering (the code is present and
//        its rendered meaning is the table's), and NEGATIVE ARM on an INJECTED registry with rule X
//        removed (X vanishes AND the reading on the SAME input changes: section heading / entry
//        paths / tags). ⛔ The negative arm alone is not a measurement (硬规则 4 推论三) — an
//        injected-registry-only assertion proves the comparator works, not that the real registry
//        is wired. Both arms run, and the positive one reads the shipped CLI's stdout, not the table.
//
// Run:
//   node --test plugin/test/touches-parser-rules-a.test.mjs
//   scripts/test.sh plugin/test/touches-parser-rules-a.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { diagnoseTouches, parseTouchEntries, parseTouchEntriesWithTags, extractTouchesSection } from "../scripts/touches-parser.ts";
import { isConcreteTouchPathToken } from "../../packages/quay/src/domain/touches-annotation.ts";
import {
  TOUCHES_PROBLEM_CODES,
  TOUCHES_READING_CODES,
  TOUCHES_RULE_IDS,
} from "../../packages/quay/src/domain/touches-annotation.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const CLI_SHIM = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.js");

const body = (...lines) => ["## Touches", "", ...lines].join("\n");
const codes = (d) => d.problems.map((p) => p.code);
const codeSet = (d) => [...new Set(codes(d))].sort();

// ── the table itself ─────────────────────────────────────────────────────────────────────────────
test("tables: 4 problem codes + 3 reading codes, all unique, every rule covered", () => {
  assert.equal(TOUCHES_PROBLEM_CODES.length, 4);
  assert.equal(TOUCHES_READING_CODES.length, 3);

  const all = [...TOUCHES_PROBLEM_CODES, ...TOUCHES_READING_CODES];
  const ids = all.map((r) => r.code);
  assert.equal(new Set(ids).size, ids.length, "codes must be unique — a reused code makes an absence look like a presence (硬规则 8)");
  for (const row of all) {
    assert.match(row.code, /^touches-[a-z-]+$/, `${row.code} must be a code-shaped id the help surface can be parsed for`);
    assert.ok(row.atom && row.meaning, `${row.code} must carry an atom and a meaning`);
    assert.ok(TOUCHES_RULE_IDS.includes(row.rule), `${row.code} names rule ${row.rule}, which is not one of ${TOUCHES_RULE_IDS.join(", ")}`);
  }
  // Every rule is named by at least one code — otherwise a rule exists with no surface at all.
  for (const rule of TOUCHES_RULE_IDS) {
    assert.ok(all.some((r) => r.rule === rule), `rule ${rule} has no code — it would be unnameable`);
  }
});

// ── AC2: the discrimination matrix ───────────────────────────────────────────────────────────────
// One POSITIVE fixture per problem code: the input violates EXACTLY that rule. One NEGATIVE
// fixture: the same shape, compliant — the code must be absent.
const PROBLEM_ARMS = [
  {
    code: "touches-annotation-halfwidth-literal",
    positive: body("- plugin/scripts/foo(bar).ts"),           // half-width paren is LITERAL — ".ts" follows it
    negative: body("- plugin/scripts/foo.ts (new)"),          // a trailing half-width (…) IS an annotation
    // The defect is real, not hypothetical: the shipped strip cuts at the paren and loses the tail.
    observed: () => diagnoseTouches(body("- plugin/scripts/foo(bar).ts")).tags[0].path,
    observedExpected: "plugin/scripts/foo",
  },
  {
    code: "touches-section-ambiguous",
    positive: ["## Touches 声明（说明段，非清单）", "", "本段是说明。", "", "## Touches", "", "- a.ts"].join("\n"),
    negative: body("- a.ts"),
    observed: () => diagnoseTouches(["## Touches 声明（说明段）", "", "本段是说明。", "", "## Touches", "", "- a.ts"].join("\n")).section.heading,
    observedExpected: "Touches",
  },
  {
    code: "touches-label-unrecognized",
    positive: body("- plugin/scripts/foo.ts (add)"),          // label-family spelling, not a recognized tag
    negative: body("- plugin/scripts/foo.ts (refactor Verify phase)"), // free prose is NOT a label
    observed: () => diagnoseTouches(body("- plugin/scripts/foo.ts (add)")).tags[0].tag,
    observedExpected: null,
  },
  {
    code: "touches-label-fullwidth",
    positive: body("- plugin/scripts/foo.ts（new）"),         // the tag spelled in FULL-WIDTH parens
    negative: body("- plugin/scripts/foo.ts（说明文字）"),    // a full-width PROSE annotation is fine
    observed: () => diagnoseTouches(body("- plugin/scripts/foo.ts（new）")).tags[0].tag,
    observedExpected: null,
  },
];

for (const arm of PROBLEM_ARMS) {
  test(`AC2 matrix: ${arm.code} — the positive fixture yields EXACTLY this code, no sibling`, () => {
    const d = diagnoseTouches(arm.positive);
    assert.deepEqual(codeSet(d), [arm.code], `expected exactly {${arm.code}}, got ${JSON.stringify(codeSet(d))}`);
    // The same code twice is still a set of one, but say so explicitly: the matrix is about the
    // CODE SET, and a duplicate entry in `problems` would be a different (also wrong) reading.
    assert.equal(codes(d).length, 1, `the violation must be reported once, got ${JSON.stringify(codes(d))}`);
    assert.equal(arm.observed(), arm.observedExpected, `${arm.code} must have a REAL observable effect (not just a message)`);
  });

  test(`AC2 matrix: ${arm.code} — the compliant fixture does not produce it`, () => {
    const d = diagnoseTouches(arm.negative);
    assert.ok(!codeSet(d).includes(arm.code), `${arm.code} fired on a compliant input: ${JSON.stringify(codeSet(d))}`);
  });
}

test("AC2 matrix: a fully clean declaration produces NO problem codes at all", () => {
  const d = diagnoseTouches(body("- plugin/scripts/foo.ts (new)", "- plugin/scripts/old.ts (delete)", "- plugin/test/x.test.mjs"));
  assert.deepEqual(d.problems, [], "a clean declaration must report nothing — otherwise 'clean' and 'broken' share a shape");
});

// ── the WHITESPACE annotation spelling (gap-refresh-snapshot-reports-carrier-over-bound-swallowed
// AC7) ───────────────────────────────────────────────────────────────────────────────────────────
// The trailing-paren strip cannot reach `path 或 alternative` / `path — 说明`, so those entries
// parsed to a "path" that matches NO file. The AC chose option (b) — the parser ACCEPTS `A 或 B` and
// returns BOTH candidates — because option "strip the tail" would silently narrow a declaration (the
// 「或」 half is a real path, not prose). The dash spelling is an EXPLANATION, so its tail is stripped
// (and ⛔ its tokens are NOT harvested: `… — 仅当本任务新增 plugin/scripts 文件时` would otherwise
// declare the bare DIRECTORY `plugin/scripts`).
const paths = (entries) => entries.map((e) => (typeof e === "string" ? e : e.path));

test("AC7 negative control: the two REAL annotated entries resolve to their file (landed 0 → >0)", () => {
  // Sample ① — the dash spelling, in the Touches of done task
  // gap-worktree-quay-snapshot-copies-multi-gb-ledgers.
  const dashEntry = "- plugin/scripts/capability-catalog-declarations.json — 仅当本任务新增 plugin/scripts 文件时";
  // Sample ② — the 「或」 spelling, in the Touches of task gap-b3-arbitration-inflight-vs-backlog.
  const huoEntry = "- plugin/scripts/slot-refill.ts 或派发脚本";
  const landed = (p) => Number(spawnSync("git", ["log", "--oneline", "--", p], { cwd: REPO_ROOT, encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean).length);

  for (const [label, entry, expected] of [
    ["① dash", dashEntry, "plugin/scripts/capability-catalog-declarations.json"],
    ["② 或", huoEntry, "plugin/scripts/slot-refill.ts"],
  ]) {
    const read = paths(parseTouchEntries(body(entry)));
    assert.deepEqual(read, [expected], `${label}: the annotation must be stripped to the real path (got ${JSON.stringify(read)})`);
    // TWO-STATE: the pre-fix reading (annotation merged into the path) is what the instrument saw as
    // `landed=0`; the fixed reading must be >0. Both halves are printed — the negative one is the
    // proof that the instrument was reading the wrong string, not that the file has no history.
    const before = landed(`${expected}${label === "① dash" ? " — 仅当本任务新增 plugin/scripts 文件时" : " 或派发脚本"}`);
    const after = landed(expected);
    assert.equal(before, 0, `${label}: the PRE-FIX path (annotation merged in) must have 0 commits — that is the landed=0 reading`);
    assert.ok(after > 0, `${label}: the fixed path must have history (landed>0), got ${after}`);
    console.log(`# AC7 ${label}: pre-fix landed=${before} · post-fix landed=${after} · path=${expected}`);
  }
});

test("AC7 alternatives: `A 或 B` returns BOTH candidate paths — neither is silently dropped", () => {
  const read = paths(parseTouchEntries(body("- scripts/test.sh 或 plugin/scripts/full-suite-runner.ts")));
  assert.deepEqual(read, ["scripts/test.sh", "plugin/scripts/full-suite-runner.ts"], "both alternatives are declared paths");
  // A prose alternative is NOT a path — but the unambiguous path half must survive.
  assert.deepEqual(paths(parseTouchEntries(body("- plugin/scripts/lifecycle.ts 或调用侧"))), ["plugin/scripts/lifecycle.ts"]);
  assert.deepEqual(paths(parseTouchEntries(body("- plugin/scripts/full-suite-runner.ts 或外层接线"))), ["plugin/scripts/full-suite-runner.ts"]);
  // ⛔ the dash spelling must NOT harvest its explanation's tokens (the real entry names a DIRECTORY).
  assert.deepEqual(
    paths(parseTouchEntries(body("- plugin/scripts/capability-catalog-declarations.json — 仅当本任务新增 plugin/scripts 文件时"))),
    ["plugin/scripts/capability-catalog-declarations.json"],
    "an explanation's `plugin/scripts` must not become a declared touch",
  );
});

test("AC7 no-regression: bare paths, `path (new)`, backticked tails, and OTHER separators keep their reading", () => {
  // The rules this task must not disturb (the AC names them): a bare path, a trailing half-width
  // paren annotation, and the residual-backtick form are unchanged.
  assert.deepEqual(paths(parseTouchEntries(body("- plugin/scripts/foo.ts"))), ["plugin/scripts/foo.ts"]);
  assert.deepEqual(paths(parseTouchEntries(body("- plugin/scripts/foo.ts (new)"))), ["plugin/scripts/foo.ts"]);
  assert.deepEqual(paths(parseTouchEntries(body("- `plugin/scripts/foo.ts` (new)"))), ["plugin/scripts/foo.ts"]);
  assert.deepEqual(paths(parseTouchEntries(body("- `plugin/scripts/foo.ts (new)`"))), ["plugin/scripts/foo.ts"]);
  // ` + ` and ` / ` composites stay ONE composite entry: they are the `touches-one-entry-one-path`
  // judgement's (sa5b-5) input, and re-reading them here would make parser and judgement disagree.
  assert.deepEqual(
    paths(parseTouchEntries(body("- plugin/scripts/a.ts + plugin/scripts/b.ts"))),
    ["plugin/scripts/a.ts + plugin/scripts/b.ts"],
  );
  // A PROSE bullet stays verbatim (out of scope; the census keeps counting it).
  assert.deepEqual(paths(parseTouchEntries(body("- 目标第三方项目 meta-cc 的数据面"))), ["目标第三方项目 meta-cc 的数据面"]);
  // …and the tag-aware reader stays in PARITY with it (the parity invariant `kernel-pure-judges`
  // asserts on fixtures, re-asserted here on the new multi-path arm).
  const doc = body("- scripts/test.sh 或 plugin/scripts/full-suite-runner.ts", "- plugin/scripts/a.ts (new)");
  assert.deepEqual(paths(parseTouchEntriesWithTags(doc)), paths(parseTouchEntries(doc)));
});

test("AC7 live census: no `## Touches` entry in tasks/*.md is left with an unstripped 或/dash annotation", () => {
  // The instrument the AC asks for: the REAL parser over the REAL store (⛔ no regex over the
  // declarations). The invariant is scoped to the TWO spellings this task resolves — a whitespace
  // tail that starts with 「或」 or a dash. A shrink-to-zero invariant, not a shrink-only grandfather
  // list. Everything else with whitespace in it is reported separately and is explicitly out of
  // scope: ` + ` / ` / ` composites (the `touches-one-entry-one-path` judgement's input) and prose
  // bullets (the AC's ② class, not required to be fixed here).
  const tasksDir = path.join(REPO_ROOT, "tasks");
  const files = fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md"));
  let entries = 0;
  const annotationLeft = [];
  const other = [];
  for (const f of files) {
    const text = fs.readFileSync(path.join(tasksDir, f), "utf8");
    const sel = extractTouchesSection(text);
    if (!sel.hasSection) continue;
    for (const p of parseTouchEntries(sel.section)) {
      entries++;
      if (!/\s/.test(p)) continue;
      const head = p.split(/\s+/)[0];
      const tail = p.replace(/^\S+\s+/, "");
      // The predicate is the parser's OWN (imported), so this census cannot drift from what the
      // parser decided; a prose bullet is not a declaration being narrowed.
      if (isConcreteTouchPathToken(head) && /^[或—–]/.test(tail)) annotationLeft.push(`${f} :: ${p}`);
      else other.push(`${f} :: ${p}`);
    }
  }
  assert.ok(entries > 0, "the census must read a non-empty store (a zero here means the predicate never ran)");
  assert.deepEqual(
    annotationLeft,
    [],
    `an 或/dash annotation is still merged into the path reading: ${annotationLeft.slice(0, 5).join(" | ")}`,
  );
  console.log(`# AC7 live census: files=${files.length} entries=${entries} or/dash-annotation=0 · other-whitespace(out of scope: ' + '/' / ' composites + prose)=${other.length}`);
});

// ── AC2: the three READING codes, each with its positive arm ─────────────────────────────────────
test("AC2 reading arm: touches-section-canonical reads the selection path (exact / fallback)", () => {
  const reading = (d) => d.readings.find((r) => r.code === "touches-section-canonical").value;
  assert.equal(reading(diagnoseTouches(body("- a.ts"))), "exact", "an exact `## Touches` heading is the canonical selection");
  assert.equal(
    reading(diagnoseTouches(["## Plan", "", "### Touches 最终清单", "", "- a.ts"].join("\n"))),
    "fallback",
    "with no exact heading the highest-level ^touches heading wins — and that is a DIFFERENT reading, not the same one",
  );
  assert.equal(reading(diagnoseTouches("## Plan\n\n- a.ts")), "absent", "'no declaration' is its own value (硬规则 3b)");
});

test("AC2 reading arm: touches-label-new / touches-label-delete count the structural tags", () => {
  const d = diagnoseTouches(body("- a.ts (new)", "- b.ts (new)", "- c.ts (delete)", "- d.ts (deleted)", "- e.ts"));
  const value = (c) => d.readings.find((r) => r.code === c).value;
  assert.equal(value("touches-label-new"), 2, "(new) entries counted");
  assert.equal(value("touches-label-delete"), 2, "(delete) and (deleted) are the SAME tag");
  assert.equal(d.tags.length, 5, "every bullet is read, tagged or not");
});

// ── AC3 POSITIVE ARM — the REAL registry + the REAL `--help` rendering ───────────────────────────
test("AC3 positive arm: the real registry reports the code AND the real `task create --help` renders it with the table's meaning", () => {
  const help = spawnSync(process.execPath, [CLI_SHIM, "task", "create", "--help"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 120000,
  });
  assert.equal(help.status, 0, `quay task create --help must exit 0 (stderr: ${help.stderr})`);
  const stdout = help.stdout;

  // One code per PROBLEM_ARMS entry, plus its input producing it under the REAL (default) registry.
  for (const arm of PROBLEM_ARMS) {
    const row = TOUCHES_PROBLEM_CODES.find((r) => r.code === arm.code);
    assert.ok(row, `${arm.code} must be in TOUCHES_PROBLEM_CODES`);
    // (a) the real registry — no injected rules — reports the code for the violating input.
    assert.deepEqual(codeSet(diagnoseTouches(arm.positive)), [arm.code], `the real registry must report ${arm.code}`);
    // (b) the real --help renders the code as [problem] WITH the same meaning (the two surfaces
    //     agree because one is derived from the other; this asserts the derivation is intact).
    const line = stdout.split("\n").find((l) => l.includes(arm.code));
    assert.ok(line, `${arm.code} is missing from the real \`quay task create --help\` stdout`);
    assert.match(line, /\[problem\]/, `${arm.code} must render with the [problem] marker`);
    assert.ok(line.includes(row.meaning), `${arm.code}'s rendered line must carry the table's meaning verbatim (drifted rendering?)`);
    assert.ok(line.includes(`rule ${row.rule}`), `${arm.code}'s rendered line must name rule ${row.rule}`);
    assert.ok(stdout.includes(row.meaning), `${arm.code}'s meaning must be in the help output`);
  }
  for (const row of TOUCHES_READING_CODES) {
    const line = stdout.split("\n").find((l) => l.includes(row.code));
    assert.ok(line, `${row.code} is missing from the real \`quay task create --help\` stdout`);
    assert.match(line, /\[reading\]/, `${row.code} must render with the [reading] marker`);
    assert.ok(line.includes(row.meaning), `${row.code}'s rendered line must carry the table's meaning verbatim`);
  }
});

// ── AC3 NEGATIVE ARM — an INJECTED registry with rule X removed ──────────────────────────────────
// Each case asserts the SAME two halves: (i) X disappears from `problems` AND reappears in
// `notEvaluated` (an independent value — "the rule was off" must not read as "checked and clean"),
// and (ii) the READING on the same input changes, so the rule is load-bearing rather than a label.
const NEGATIVE_ARMS = [
  {
    rule: "s3-7",
    code: "touches-annotation-halfwidth-literal",
    input: body("- plugin/scripts/foo.ts (new)"),
    readingChanges: (on, off) => {
      assert.deepEqual(on.tags.map((t) => t.path), ["plugin/scripts/foo.ts"]);
      assert.deepEqual(off.tags.map((t) => t.path), ["plugin/scripts/foo.ts (new)"], "with the strip rule off the ANNOTATION stays in the path reading");
    },
  },
  {
    rule: "sa5b-3",
    code: "touches-section-ambiguous",
    input: ["## Touches 声明（说明段）", "", "本段是说明。", "", "## Touches", "", "- a.ts"].join("\n"),
    readingChanges: (on, off) => {
      assert.equal(on.section.selection, "exact");
      assert.equal(on.section.heading, "Touches");
      assert.equal(off.section.selection, "latch", "with the selection rule off the FIRST ^touches heading latches");
      assert.equal(off.section.heading, "Touches 声明（说明段）", "the SECTION reading must change, not just the message");
      assert.notDeepEqual(on.readings.map((r) => r.code), off.readings.map((r) => r.code), "the section reading code must disappear from `readings`");
    },
  },
  {
    rule: "sa5b-4",
    code: "touches-label-fullwidth",
    input: body("- plugin/scripts/foo.ts（new）", "- plugin/scripts/old.ts (delete)"),
    readingChanges: (on, off) => {
      assert.deepEqual(on.tags.map((t) => t.tag), [null, "delete"]);
      assert.deepEqual(off.tags.map((t) => t.tag), [null, null], "with the label rule off NO spelling is recognized");
    },
  },
];

for (const arm of NEGATIVE_ARMS) {
  test(`AC3 negative arm: removing rule ${arm.rule} drops ${arm.code} AND changes the reading`, () => {
    const enabledRules = TOUCHES_RULE_IDS.filter((r) => r !== arm.rule);
    const off = diagnoseTouches(arm.input, { rules: enabledRules });
    const on = diagnoseTouches(arm.input);

    // (i) the code vanishes from `problems` — and is NOT reported as clean: it is not-evaluated.
    assert.ok(!codeSet(off).includes(arm.code), `${arm.code} must disappear when rule ${arm.rule} is not in the registry`);
    const notEval = off.notEvaluated.map((n) => n.code);
    assert.ok(notEval.includes(arm.code), `${arm.code} must be NOT-EVALUATED, not silently absent (硬规则 3b)`);
    assert.ok(!on.notEvaluated.some((n) => n.code === arm.code), "the real registry evaluates every code");

    // (ii) the READING on the same input changes — the rule is load-bearing.
    arm.readingChanges(on, off);
  });
}
