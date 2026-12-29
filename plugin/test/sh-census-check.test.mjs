// @test-group engine
// sh-census-check.test.mjs — the two-way control for plugin/scripts/sh-census-check.ts
// (tasks/gap-arch-sh-census-check, AC1–AC6).
//
// WHY A TWO-WAY CONTROL AND NOT JUST A GREEN RUN: a checker that can only ever print PASS is not a
// check (CLAUDE.md 硬规则 3b — a structurally-always-green check is more expensive than no check,
// because the record makes it look like the obligation is being executed). So every RED fixture below
// is a REAL tree on disk, and the assertions are on the READING (which file, which interpreter, which
// pair), never on a boolean.
//
// TWO FAMILIES OF ASSERTION:
//   · FIXTURES (hermetic temp trees, `git init` + `git add` so `git ls-files` is the real data source):
//     each proves one judgment BITES on a defect it claims to catch, plus the negative controls that it
//     does NOT bite on the correct form (comment/string mentions; `node --test`; a symlink).
//   · THE REAL REPO: AC2/AC3/AC4/AC5 are readings on THIS repository, so they are asserted here — the
//     script count is compared against an INDEPENDENT shell pipeline (the AC2 command itself, not a
//     frozen literal), and the ratchet axes are compared against the committed baseline file (not a
//     literal pin, which would fight the ratchet's own reason to exist: when Phase 1/5 shrink the
//     shell layer, the baseline is lowered and these assertions follow it automatically).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runThroughShellPipe, runToFile, writeExitingProducer, writeExitCodeProducer } from "./helpers/shell-pipe-producer.mjs";
import {
  BASELINE_AXES,
  BASELINE_FILE_REL,
  EXCEPTIONS_FILE_REL,
  buildFixture,
  countCodeLines,
  decide,
  extractEmbeddedInterpreters,
  measuredOf,
  parseExceptions,
  readCensus,
  scanCopies,
} from "../scripts/sh-census-check.ts";
import { checkBaselineShrinkOnly, judgeRatchet } from "../scripts/ratchet-baseline.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** The real-repo census, read ONCE for all the AC assertions below. Reading it costs ~4s (it walks
 *  the 50MB reference corpus); five independent readings would make this file the slowest in the
 *  scoped gate for no extra information — the tree does not change between the tests in one run. */
let realCensusCache = null;
const realCensus = () => (realCensusCache ??= readCensus(REPO_ROOT));

/** Run `fn(root)` on a fresh hermetic git fixture and remove it afterwards. */
function withFixture(files, opts = {}, fn) {
  const root = buildFixture(files, opts);
  try {
    return fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const GLUE = '#!/usr/bin/env bash\nset -eu\ngit -C "$1" merge --ff-only develop\nkill -TERM "$pid"\n';
/** 6 code lines, one of them an embedded `python3` (the count the AC-310 read-path fixtures baseline at). */
const PY_HEREDOC = '#!/usr/bin/env bash\nset -u\nresult="$(python3 - "$1" <<\'PY\'\nprint("hello")\nPY\n)"\necho "$result"\n';

// ── the position judgment (硬规则 2) — the core of the 口径 ──────────────────────────────────────────

test("a python3 heredoc IS an embedded interpreter (its `python3` is a command word)", () => {
  const src = '#!/usr/bin/env bash\nx="$(python3 - "$1" <<\'PY\'\nprint(1)\nPY\n)"\necho "$x"\n';
  assert.deepEqual(extractEmbeddedInterpreters(src).map((h) => h.interpreter), ["python3"]);
});

test("pure git/process glue has NO embedded interpreter (the AC3 negative direction)", () => {
  assert.deepEqual(extractEmbeddedInterpreters(GLUE), []);
});

test("a comment or a string mentioning python3/node is NOT a command position (硬规则 2 negative control)", () => {
  const src = [
    "#!/usr/bin/env bash",
    "# this script does NOT run python3 itself",
    'hint="use python3 or node --experimental-strip-types here"',
    "echo \"$hint\"",
  ].join("\n");
  assert.deepEqual(extractEmbeddedInterpreters(src), []);
});

test("a heredoc BODY containing `python3` does not count; the declaring command DOES", () => {
  const bodyOnly = "#!/usr/bin/env bash\ncat <<'NOTE' > /dev/null\nrun python3 to do it\nNOTE\necho done\n";
  assert.deepEqual(extractEmbeddedInterpreters(bodyOnly), []);
  const declared = "#!/usr/bin/env bash\npython3 - <<'PY'\nprint(1)\nPY\n";
  assert.deepEqual(extractEmbeddedInterpreters(declared).map((h) => h.interpreter), ["python3"]);
});

test("`$( … )` inside DOUBLE QUOTES is still a command position (the repo's dominant embedding form)", () => {
  // This is the shape that made the naive reading wrong: develop-deliver-tgz.sh / capability-catalog.sh
  // both embed python3 inside `x="$(python3 - <<'PY' …)"`. Masking double quotes wholesale would zero
  // the reading — a constant-zero quantity indistinguishable from "everything is fine" (硬规则 4).
  const src = '#!/usr/bin/env bash\nout="$(python3 - "$x" <<\'PY\'\nprint(1)\nPY\n)"\n';
  assert.deepEqual(extractEmbeddedInterpreters(src).map((h) => h.interpreter), ["python3"]);
});

test("`node` counts only with --experimental-strip-types / -e / --eval / a .ts argument", () => {
  const run = (l) => extractEmbeddedInterpreters(`#!/usr/bin/env bash\n${l}\n`).map((h) => h.interpreter);
  assert.deepEqual(run('node --no-warnings --experimental-strip-types "${SCRIPT_DIR}/x.ts"'), ["node"]);
  assert.deepEqual(run('exec node --experimental-strip-types "$SELF_DIR/y.ts"'), ["node"]);
  assert.deepEqual(run("node -e 'console.log(1)'"), ["node"]);
  assert.deepEqual(run('node --test "plugin/test/**/*.test.mjs"'), []); // the test runner is not an embedded program
  assert.deepEqual(run('node "${tmp}/stub.mjs" "$scenario" > "${portfile}"'), []); // plain .mjs without a flag
});

test("a `node:*)` case pattern is not a command word (the `\\b` trap)", () => {
  // `\bnode\b` matches inside `node:*)` — the `:` is a non-word char. That line is a CASE PATTERN, not
  // a command, and counting it would inflate the census (measured: develop-deliver-tgz.sh:438).
  const src = "#!/usr/bin/env bash\ncase \"$1\" in\n  node:*) continue ;;\nesac\n";
  assert.deepEqual(extractEmbeddedInterpreters(src), []);
});

test("a multi-line single-quoted string stays masked, and a heredoc resumes the cmdsub it started in", () => {
  const src = [
    "#!/usr/bin/env bash",
    "msg='line one",
    "python3 is not run here",
    "line three'",
    'out="$(python3 - <<\'PY\'',
    "print('inner')",
    "PY",
    ')"',
    "echo \"$msg$out\"",
  ].join("\n");
  const hits = extractEmbeddedInterpreters(src);
  assert.deepEqual(hits.map((h) => h.interpreter), ["python3"]);
  assert.equal(hits[0].line, 5);
});

test("countCodeLines drops blank lines and pure-comment lines (including the shebang)", () => {
  // Only `set -eu` and `echo hi` are code: the shebang is a comment line, blank/whitespace-only
  // lines are dropped, and an indented `#` comment is still a comment.
  assert.equal(countCodeLines("#!/usr/bin/env bash\n\n# a comment\nset -eu\n   \n  # indented comment\necho hi\n"), 2);
});

// ── the exception list ──────────────────────────────────────────────────────────────────────────────

test("parseExceptions reads `<path>  # <reason>` and rejects a line with no reason", () => {
  const ok = parseExceptions("# header comment\n\nplugin/scripts/a.sh  # a reason here\n");
  assert.deepEqual(ok, [{ path: "plugin/scripts/a.sh", reason: "a reason here" }]);
  assert.equal(parseExceptions("plugin/scripts/a.sh\n"), null, "a line with no `#` reason is unparseable");
  assert.equal(parseExceptions("plugin/scripts/a.sh  #\n"), null, "an EMPTY reason is unparseable");
  assert.deepEqual(parseExceptions("  # a full-line comment is fine\n"), [], "a leading-`#` line is a comment, not a broken entry");
});

// ── the copier scan ─────────────────────────────────────────────────────────────────────────────────

test("byte-identical non-symlink copies are duplicates; a symlink is NOT (it is counted separately)", () => {
  withFixture(
    {
      "plugin/scripts/dup.sh": GLUE,
      "experiments/exp/scripts/dup.sh": GLUE,
      "plugin/scripts/linked.sh": GLUE,
      "plugin/scripts/other.sh": GLUE,
      "experiments/exp/scripts/other.sh": "#!/usr/bin/env bash\necho different\n",
    },
    { symlinks: { "experiments/exp/scripts/linked.sh": "../../../plugin/scripts/linked.sh" } },
    (root) => {
      const tracked = execFileSync("git", ["-C", root, "ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
      const scan = scanCopies(root, tracked);
      assert.deepEqual(scan.duplicates, [{ experimentsPath: "experiments/exp/scripts/dup.sh", pluginPath: "plugin/scripts/dup.sh" }]);
      assert.equal(scan.symlinked.length, 1);
      assert.equal(scan.symlinked[0].experimentsPath, "experiments/exp/scripts/linked.sh");
      // same name, DIFFERENT bytes — reported, but counted as neither a duplicate nor a symlink.
      assert.deepEqual(scan.differingSameName, [{ experimentsPath: "experiments/exp/scripts/other.sh", pluginPath: "plugin/scripts/other.sh" }]);
    },
  );
});

// ── the ratchet judgment ────────────────────────────────────────────────────────────────────────────

test("checkBaselineShrinkOnly: equal and lower pass, a raise is caught, absent HEAD is labelled bootstrap", () => {
  const head = { embeddedInterpreterLines: 8666, duplicateCopies: 38 };
  assert.deepEqual(checkBaselineShrinkOnly({ ...head }, head, BASELINE_AXES), { raised: [], bootstrap: false });
  assert.deepEqual(checkBaselineShrinkOnly({ embeddedInterpreterLines: 0, duplicateCopies: 0 }, head, BASELINE_AXES), { raised: [], bootstrap: false });
  assert.deepEqual(checkBaselineShrinkOnly({ ...head, duplicateCopies: 39 }, head, BASELINE_AXES), { raised: ["duplicateCopies"], bootstrap: false });
  assert.deepEqual(checkBaselineShrinkOnly({ embeddedInterpreterLines: 9, duplicateCopies: 9 }, null, BASELINE_AXES), { raised: [], bootstrap: true });
});

// The module's OWN ratchet axes (BASELINE_AXES above) are what these arms pin: the verdict itself is
// ratchet-baseline.ts's `judgeRatchet` (semantic-dedup-scan `judge-facade-pair` deleted this module's
// one-line `judge` facade), so what a sh-census regression would look like here is the wrong AXIS
// LIST, not a wrong body.
test("judgeRatchet on sh-census' axes reds on EITHER axis and on a raised baseline, and greens only when all three hold", () => {
  const base = { embeddedInterpreterLines: 100, duplicateCopies: 5 };
  assert.equal(judgeRatchet({ embeddedInterpreterLines: 100, duplicateCopies: 5 }, base, base, base, BASELINE_AXES).ok, true);
  assert.deepEqual(judgeRatchet({ embeddedInterpreterLines: 101, duplicateCopies: 5 }, base, base, base, BASELINE_AXES).over, ["embeddedInterpreterLines"]);
  assert.deepEqual(judgeRatchet({ embeddedInterpreterLines: 100, duplicateCopies: 6 }, base, base, base, BASELINE_AXES).over, ["duplicateCopies"]);
  assert.deepEqual(judgeRatchet({ embeddedInterpreterLines: 0, duplicateCopies: 0 }, base, { ...base, duplicateCopies: 6 }, base, BASELINE_AXES).baselineRaised, ["duplicateCopies"]);
});

// ── the NOT-EVALUATED paths (硬规则 3b) ─────────────────────────────────────────────────────────────

test("a repo with no .sh, and a non-git directory, both report evaluated:false with exit 2 — never exit 0", () => {
  withFixture({ "README.md": "# nothing\n" }, {}, (root) => {
    const d = decide(root);
    assert.equal(d.reading.evaluated, false);
    assert.equal(d.code, 2);
  });
  withFixture({ "plugin/scripts/a.sh": GLUE }, { git: false }, (root) => {
    const d = decide(root);
    assert.equal(d.reading.evaluated, false);
    assert.equal(d.code, 2);
  });
});

test("an unparseable exception list is NOT-EVALUATED, not a reading that silently dropped the entry", () => {
  withFixture(
    {
      "plugin/scripts/a.sh": GLUE,
      [EXCEPTIONS_FILE_REL]: "plugin/scripts/a.sh\n",
      "plugin/sh-census-baseline.json": JSON.stringify({ embeddedInterpreterLines: 0, duplicateCopies: 0 }),
    },
    {},
    (root) => {
      const d = decide(root);
      assert.equal(d.reading.evaluated, false);
      assert.equal(d.code, 2);
    },
  );
});

// ── the TRACKED-TREE READ PATH (gap-ac310-…: the worktree is not the data source) ───────────────────
//
// AC-310's criterion failed 122/9311 readings (1.31 %) with a cause that reads「副本又回来了」while the
// real quantity was `evaluated:false`. The path that produced it: this checker is the only GOAL-025
// judge that reads the whole tracked `.sh` set, and the worktree it read is rewritten under it every
// round (git's checkout unlinks and re-creates each entry, so a fast reader can see ENOENT for a file
// that exists before and after). The two tests below are the two-way control for that path: the
// worktree copy disappearing must NOT destroy the reading, and a file unreadable from BOTH sources
// must still be NOT-EVALUATED — the fix adds a second source, it never subtracts a failure.

test("AC-310: a tracked .sh deleted from the WORKTREE is still read (from the git index) — evaluated stays true", () => {
  withFixture(
    {
      [EXCEPTIONS_FILE_REL]: "",
      [BASELINE_FILE_REL]: JSON.stringify({ embeddedInterpreterLines: 6, duplicateCopies: 0 }),
      "plugin/scripts/py.sh": PY_HEREDOC,
    },
    {},
    (root) => {
      fs.rmSync(path.join(root, "plugin/scripts/py.sh")); // the index keeps it (⛔ NOT `git rm`)
      const d = decide(root);
      assert.equal(d.reading.evaluated, true, d.reading.reason ?? "");
      assert.equal(d.code, 0);
      const f = d.reading.files.find((x) => x.path === "plugin/scripts/py.sh");
      assert.deepEqual(f?.embedded, ["python3"], "the content must come from the index blob, not from an absent path");
    },
  );
});

test("AC-310 negative control: unreadable from the WORKTREE **and** the index ⇒ still NOT-EVALUATED, never a silent zero", () => {
  withFixture(
    {
      [EXCEPTIONS_FILE_REL]: "",
      [BASELINE_FILE_REL]: JSON.stringify({ embeddedInterpreterLines: 0, duplicateCopies: 0 }),
      "plugin/scripts/glue.sh": GLUE,
    },
    {},
    (root) => {
      fs.rmSync(path.join(root, "plugin/scripts/glue.sh"));
      // An index entry pointing at an object that does not exist: the SECOND source fails too.
      execFileSync(
        "git",
        ["-c", "core.hooksPath=/dev/null", "update-index", "--add", "--cacheinfo", `100644,${"0".repeat(39)}1,plugin/scripts/glue.sh`],
        { cwd: root, stdio: "pipe" },
      );
      const d = decide(root);
      assert.equal(d.reading.evaluated, false, "a file unreadable everywhere must NOT read as an empty file");
      assert.equal(d.code, 2);
      assert.match(d.reading.reason ?? "", /could not read 1 tracked \*\.sh/);
    },
  );
});

// ── the REAL REPO (AC2/AC3/AC4/AC5/AC6) ─────────────────────────────────────────────────────────────

test("AC2: the census is read from the real repo and totals.scripts equals the INDEPENDENT shell count", () => {
  const reading = realCensus();
  assert.equal(reading.evaluated, true, reading.reason ?? "");
  const independent = Number(
    execFileSync(
      "bash",
      ["-c", "git -C \"$1\" ls-files '*.sh' | grep -v 'checker-mutation-cases/' | grep -v '^archive/' | wc -l", "_", REPO_ROOT],
      { encoding: "utf8" },
    ).trim(),
  );
  assert.equal(reading.totals.scripts, independent, "the census set must equal the independent AC2 command's output");
  assert.ok(independent > 100, `expected a real census, got ${independent}`);
  // The `find` pollution this task exists to prevent: `.claude/worktrees/*` copies must appear ZERO times.
  assert.equal(reading.files.filter((f) => f.path.includes(".claude/worktrees/")).length, 0);
});

test("AC3: two known program-shells have a non-empty `embedded`; two known pure-glue shells have an empty one", () => {
  const reading = realCensus();
  const by = new Map(reading.files.map((f) => [f.path, f]));
  for (const p of ["plugin/scripts/develop-deliver-tgz.sh", "plugin/scripts/capability-catalog.sh"]) {
    assert.ok((by.get(p)?.embedded.length ?? 0) > 0, `${p} must read as an embedded-interpreter program`);
  }
  for (const p of ["plugin/scripts/os-anchor-install.sh", "plugin/scripts/dead-loop-check.sh"]) {
    assert.deepEqual(by.get(p)?.embedded, [], `${p} is known pure glue and must NOT be counted`);
  }
  assert.ok(reading.totals.embeddedInterpreterScripts > 0, "a reading of 0 embedded scripts means the checker is broken, not that the tree is clean");
  assert.ok(reading.totals.embeddedInterpreterLines > 0);
});

test("AC4: the duplicate axis is proven on a fixture pair; the real repo reports ZERO duplicates — its gate-script-base.ts mirror is now a SYMLINK (the AC-310 state)", () => {
  // ⛔ The original form of this test asserted that the REAL repo still contains a byte-identical
  // non-symlink pair (`experiments/quay-perpetual-stream/scripts/gate-script-base.ts`). That became
  // structurally unsatisfiable on 2026-09-19: gap-arch-duplicate-copies-zero converted all 39 such
  // copies to symlinks to make AC-310's criterion read `duplicateCopies === 0`, and the pair this
  // test named is one of them. The axis control did NOT disappear with it — it lives in the hermetic
  // fixture above ("byte-identical non-symlink copies are duplicates; a symlink is NOT"), which
  // proves the judgment BITES on a real pair instead of relying on the repo happening to contain one.
  // What the real-repo half must now pin is the landed state, and it pins it in the direction that
  // carries information: the once-duplicated path is reported as a SYMLINK (not merely "absent from
  // duplicates", which a broken scan would also produce — 硬规则 3b).
  const reading = realCensus();
  const MIRROR = "experiments/quay-perpetual-stream/scripts/gate-script-base.ts";
  const sym = reading.symlinked.find((s) => s.experimentsPath === MIRROR);
  assert.ok(sym, `${MIRROR} must be reported as a SYMLINK copy — the conversion target of gap-arch-duplicate-copies-zero`);
  assert.equal(sym.target, "../../../plugin/scripts/gate-script-base.ts", "the mirror must point at its plugin-side counterpart, in the relative form every mirror uses (an absolute link breaks in a worktree/clone)");
  assert.equal(
    reading.duplicates.find((d) => d.experimentsPath === MIRROR),
    undefined,
    "the converted mirror must NOT still be counted as a duplicate",
  );
  assert.equal(reading.totals.duplicateCopies, 0, "the AC-310 zero-duplicates state");
  assert.ok(reading.totals.symlinkedCopies >= 1, "the experiments→plugin symlink copies must be counted separately");
  assert.equal(reading.totals.duplicateCopies, reading.duplicates.length);
  assert.equal(reading.totals.symlinkedCopies, reading.symlinked.length);
});

test("AC5: exception-listed files still APPEAR in files[] (exception:true) and are summed into exceptionLines", () => {
  const reading = realCensus();
  const by = new Map(reading.files.map((f) => [f.path, f]));
  for (const p of ["plugin/scripts/verify-deliver-coldstart.sh", "plugin/scripts/supervisor-deliver.sh"]) {
    assert.equal(by.get(p)?.exception, true, `${p} must be marked exception:true`);
  }
  assert.ok(reading.totals.exceptionLines > 0, "exception lines must be reported separately (they are excluded from the ratchet, not from visibility)");
  assert.deepEqual(reading.exceptionMissing, [], "every exception-listed path must exist in the track set");
  // The excluded file's lines must be in exceptionLines and OUT of the ratchet axis.
  const excl = reading.files.filter((f) => f.exception);
  assert.equal(
    reading.totals.exceptionLines,
    excl.reduce((n, f) => n + f.codeLines, 0),
  );
  // The ratchet axis is EXACTLY the non-exception embedded files' lines — recomputed from files[],
  // so an exception file silently leaking back into the axis is caught here.
  assert.equal(
    reading.totals.embeddedInterpreterLines,
    reading.files.filter((f) => !f.exception && f.embedded.length > 0).reduce((n, f) => n + f.codeLines, 0),
    "embeddedInterpreterLines must be the non-exception embedded files' lines and nothing else",
  );
  assert.equal(reading.orphanMethod, "static-basename-match", "the orphan reading must be labelled a static candidate");
});

// ── AC-315 — THE THIRD AXIS: a FIXED ceiling on the exception list ────────────────────────────────
// Source of truth: `goals/AC-315-shell-层棘轮不回升-…-exceptionlines-不.md` 的 `criterion` 第三段,
// 逐字 `if(j.totals.exceptionLines>7500){ echo "CAUSE=exception-list-grew …" >&2; exit 1; }`.
// 7500 = 2026-09-20 例外清单 7 个文件的 exceptionLines 实测（6293+207+194+146+192+297+171）,
// 用来堵「把文件加进例外清单以逃棘轮」。
//
// WHY THIS GATE HAD TO MOVE HERE (the mechanism reading, not a story): the previous round
// (`0f839f56a`) shrank the exception list 7516→7490 but left the ceiling OUT of the suite —
// `grep -c '7500' plugin/test/sh-census-check.test.mjs` returned 0 at both `0f839f56a` and HEAD.
// So `process-budget.sh` 207→352 (+145) and `verify-deliver-coldstart.sh` 6283→6284 (+1) landed
// with the scoped gate and the full suite GREEN; only the goal-driver's criterion reddened, weeks
// later. A ceiling whose only owner is a deferred goal is a global sum with no owner: the worker
// who eats the budget cannot see it in its own gate. This assertion is that owner.
//
// 降低是安全方向（余量恢复就是本条的目的）；抬高被 AC-315 禁止（⛔ 不要为了变绿改这个常量）。
const EXCEPTION_LINES_CEILING = 7500;

/**
 * The AC-315 judgment as a standalone predicate: return the violation message, or `null` when the
 * reading is at-or-below the ceiling.
 * 硬规则 3b — "cannot evaluate" gets its OWN value, it never shares the shape of "passes": a
 * missing/non-numeric `totals.exceptionLines` THROWS a NOT-EVALUATED error instead of returning
 * `null` (which a caller would read as "clean").
 */
function exceptionCeilingViolation(totals) {
  if (!totals || typeof totals.exceptionLines !== "number" || !Number.isFinite(totals.exceptionLines)) {
    throw new Error("exceptionLines NOT-EVALUATED — census 未给出可比较的 totals.exceptionLines（缺值 ≠ 合格）");
  }
  if (totals.exceptionLines > EXCEPTION_LINES_CEILING) {
    return `exceptionLines=${totals.exceptionLines} > ${EXCEPTION_LINES_CEILING} — 例外清单被合法增长顶破固定上限（goals/AC-315 的 criterion 第三段）`;
  }
  return null;
}

/** Assert form — clean ⇒ returns; over the ceiling or not-evaluated ⇒ throws (the negative control). */
function assertExceptionCeiling(totals) {
  const violation = exceptionCeilingViolation(totals);
  if (violation !== null) throw new Error(violation);
}

test("AC-315: exceptionLines is under the FIXED 7500 ceiling on the real repo — and the ceiling can bite", () => {
  const reading = realCensus();
  // ① 真实仓库断言（这条就是「下一次 +1 行在 fan-in 就变红」的落地）。
  assertExceptionCeiling(reading.totals);
  assert.ok(
    reading.totals.exceptionLines <= EXCEPTION_LINES_CEILING,
    `the real reading ${reading.totals.exceptionLines} must be ≤ ${EXCEPTION_LINES_CEILING}`,
  );
  // ② 负控：喂 7501 ⇒ 必须抛（一个恒真的断言不是测量，硬规则 4）。
  assert.throws(
    () => assertExceptionCeiling({ exceptionLines: EXCEPTION_LINES_CEILING + 1 }),
    /exceptionLines=7501 > 7500/,
    "a reading one line over the ceiling must be REFUSED — otherwise the guard proves nothing",
  );
  // ③ 边界方向：恰好等于上限是合格的（降低是安全方向，等式不能被误判成超限）。
  assert.doesNotThrow(() => assertExceptionCeiling({ exceptionLines: EXCEPTION_LINES_CEILING }));
  // ④ 未评估与合格不同形（硬规则 3b）。
  assert.throws(() => assertExceptionCeiling({}), /NOT-EVALUATED/);
});

test("AC6: the committed baseline EXISTS and equals the live reading on both ratchet axes", () => {
  const reading = realCensus();
  const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, BASELINE_FILE_REL), "utf8"));
  assert.deepEqual(measuredOf(reading), {
    embeddedInterpreterLines: raw.embeddedInterpreterLines,
    duplicateCopies: raw.duplicateCopies,
  });
  // And the gate itself is GREEN on the real tree (the reading is ≤ the baseline it just recorded).
  assert.equal(decide(REPO_ROOT).code, 0);
});

// ── AC-305 (gap-ac305-sh-census-json-pipe-exit-truncation) ──────────────────────────────────────────
// THE CARRIER AC-305's THIRD ARM ACTUALLY USES. The checker was healthy (`--selftest` green, a
// `--json > file` redirect complete) while `--json | node -e …JSON.parse…` read `Unterminated string
// … at position 8192`: Node writes stdout to a PIPE asynchronously, and `process.exit(main(...))`
// killed the process before libuv flushed it (硬规则 4c — the reading did not survive the layer
// between producer and consumer). The 23 tests this file carried did not include ONE that put the
// payload through a pipe, so the contract could be (and was) false on landing day.
//
// ⛔ THE CARRIER IS NOT INTERCHANGEABLE — do not "simplify" these arms back to `spawn(stdio:"pipe")`.
// Node hands a spawned child a SOCKETPAIR (`/proc/<pid>/fd/1` → `socket:[…]`, never `pipe:[…]`), whose
// buffer swallows the whole payload, so a `process.exit()` producer reads COMPLETE through it and the
// assertion silently proves nothing. Measured 2026-12-11 on the 86,187-byte fixture reading:
//     shell pipe (`… | wc -c`)   →  8,192   (truncated EVERY run)
//     spawn stdio pipe           → 86,187   (complete EVERY run — arm is hollow)
//     file redirect              → 86,187   (complete: file writes are synchronous)
// Hence `runThroughShellPipe` (helpers/shell-pipe-producer.mjs): a real `bash -c 'producer | consumer'`,
// which is also literally the carrier AC-305's third arm uses.
//
// ⚠️ WHY THE >64 KiB ARM EXISTS — the REAL-REPO payload (53,551 B) is not a reliable negative control:
// unter `process.exit()` + a shell pipe it read 8192 in 7 of 10 cold runs and the FULL 53551 in 3 (the
// race resolves on libuv chunk completion, not on a constant). A payload larger than one pipe buffer
// (65,536 B here) is truncated EVERY time, so that arm is the one that can still fail deterministically.
// ⛔ Do not delete it as "redundant" — it is the half that makes "did the producer regress?" answerable.

const SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "sh-census-check.ts");
const producerOf = (args) => ({ cmd: process.execPath, args: ["--no-warnings", "--experimental-strip-types", SCRIPT, ...args] });

test("AC-305: `--json` through a REAL SHELL PIPE equals the file-redirect bytes (> 8192) and parses", async () => {
  const piped = await runThroughShellPipe(producerOf(["--json"]));
  assert.equal(piped.status, 0, `the pipe consumer must succeed (stderr=${piped.stderr})`);
  assert.ok(piped.report, `the consumer's own report must be readable (stderr=${piped.stderr})`);
  // ① the reading AC-305's third arm performs — it must SUCCEED, not merely "not throw".
  assert.equal(piped.report.parseOk, true, `JSON.parse failed: ${piped.report.error ?? ""}`);
  assert.equal(piped.report.evaluated, true, "the census must be evaluated, not NOT-EVALUATED");
  assert.ok(piped.report.scripts > 0, `expected a real census, got ${piped.report.scripts}`);
  assert.equal(piped.report.filesIsArray, true);
  // ② the carrier comparison: "parses" alone is not the contract (硬规则 3b — a payload truncated at a
  //    JSON boundary parses and is WRONG). Bytes through the pipe must equal the same run's file bytes.
  const tmpDir = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "ac305-pipe-"));
  try {
    const file = runToFile(producerOf(["--json"]), path.join(tmpDir, "reading.json"));
    assert.equal(file.status, 0, `the file-redirect arm must be green (stderr=${file.stderr})`);
    assert.equal(piped.report.bytes, file.bytes, "the piped payload must be byte-identical to the file payload");
    // ③ the anti-hollow floor: if the census ever shrinks under one buffer block this arm would pass
    //    for the wrong reason, so the payload is asserted to be larger than the block it was cut at.
    assert.ok(file.bytes > 8192, `the payload must exceed the 8192-byte block this task was filed about (got ${file.bytes})`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("AC-305: a >64 KiB payload from the SAME producer arrives complete through the shell pipe (deterministic)", async () => {
  // 300 glue shells ⇒ an ~86 KB reading (measured 2026-12-11), i.e. past one pipe buffer. With
  // `process.exit(main(...))` this arm reads 8192/16384 EVERY run; with `process.exitCode` it reads
  // the full 86187 every run. That asymmetry is what makes this the determinism half of the pair.
  const files = {
    "plugin/sh-census-exceptions.txt": "",
    "plugin/sh-census-baseline.json": JSON.stringify({ embeddedInterpreterLines: 0, duplicateCopies: 0 }) + "\n",
  };
  for (let i = 0; i < 300; i++) {
    files[`plugin/scripts/glue-${String(i).padStart(4, "0")}.sh`] = "#!/usr/bin/env bash\nset -eu\necho hi\n";
  }
  const root = buildFixture(files);
  const tmpDir = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "ac305-big-"));
  try {
    const piped = await runThroughShellPipe(producerOf([root, "--json"]));
    assert.equal(piped.status, 0, `the pipe consumer must succeed (stderr=${piped.stderr})`);
    assert.ok(piped.report, "the consumer's own report must be readable");
    assert.equal(piped.report.parseOk, true, `JSON.parse failed: ${piped.report.error ?? ""}`);
    const file = runToFile(producerOf([root, "--json"]), path.join(tmpDir, "reading.json"));
    // The precondition of determinism: ⛔ if this ever fails the arm has gone hollow (the payload no
    // longer exceeds a pipe buffer) and must be re-sized, not relaxed.
    assert.ok(file.bytes > 65536, `this arm is only deterministic while the payload exceeds one pipe buffer (got ${file.bytes})`);
    assert.equal(piped.report.bytes, file.bytes, "a payload larger than one pipe buffer must still arrive complete");
    assert.equal(piped.report.evaluated, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("AC-305 carrier liveness: this host's shell pipe STILL truncates a >64 KiB `process.exit()` producer", async () => {
  // 硬规则 4 推论三 / 3b: without this arm the two tests above could be passing because the carrier
  // stopped truncating anything, and a "pipe == file" assertion would then be an echo. A fixture
  // producer with the OLD exit form MUST lose bytes here; the fixed form MUST not.
  const tmpDir = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "ac305-carrier-"));
  try {
    const payload = 120000; // > one pipe buffer
    const exiting = writeExitingProducer(tmpDir, payload);
    const fixed = writeExitCodeProducer(tmpDir, payload);
    // ⛔ `holdStdinMs` — the premise below is about the CARRIER, not about reader scheduling.
    // Measured 2026-12-29: without it this arm was red on 4 of 10 CI runs BECAUSE a fast consumer
    // drains the pipe as the producer writes, every write finds space, and the full payload lands —
    // i.e. the arm was measuring how busy the box was, while the carrier was intact. Holding the
    // consumer's stdin briefly makes the pipe full when the producer exits, so truncation follows
    // from the construction. The assertions themselves are unchanged.
    const bad = await runThroughShellPipe({ cmd: process.execPath, args: [exiting, String(payload)] }, { holdStdinMs: 250 });
    assert.ok(bad.report, "the consumer report must be readable even when the payload is truncated");
    assert.equal(bad.report.parseOk, false, "a truncated payload must NOT parse — otherwise this carrier never truncates");
    assert.ok(
      bad.report.bytes < payload,
      `the carrier must still truncate the exit() form (received ${bad.report.bytes} of ~${payload}) — if it no longer does, this task's premise changed; re-measure before relaxing anything`,
    );
    const good = await runThroughShellPipe({ cmd: process.execPath, args: [fixed, String(payload)] }, { holdStdinMs: 250 });
    assert.equal(good.status, 0, `the exitCode form must survive (stderr=${good.stderr})`);
    assert.equal(good.report.parseOk, true, "the exitCode form must arrive complete and parse");
    assert.ok(good.report.bytes > payload, `the exitCode form must deliver the whole payload (got ${good.report.bytes})`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
