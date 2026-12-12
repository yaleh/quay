// @test-group engine
// literal-checker-main-template.test.mjs — the shared `main()` template for the literal/static
// checkers (routine `semantic-dedup-scan`, finding `literal-checker-main-pairs`, runId
// `semantic-dedup-scan-1796485979137`, verdict `real-duplication`, suggestedAction `extract`).
//
// THE FINDING, verbatim from its rationale: "Pair-1 mains differ only in name/description/violation
// render; pair-2 already shares parseArgs+walker, leaving identical glue; no template exists." The
// two pairs are kernel-sibling-resolution-check / target-identity-literal-check (`--root` / `--json` /
// `--no-block`, three-state verdict) and worktree-namespace-literal-check / serve-binding-literal-check
// (`--root` / `--json`, `{ok, reason}` report). A third report-shaped sibling the finding did not name
// — registry-path-literal-check — carried the same glue (hard rule 5b: 修好一个 ≠ 只有一个).
//
// THE FIX: gate-script-base.ts#runCheckerCli / #runReportCli own the flag spec, the root default, the
// `--json` arm, the verdict/`PASS|FAIL` line, the stream choice and the exit-code mapping. Each
// checker keeps only its name, help text, check function and (report family) advisory render.
//
// WHAT THIS FILE PINS — and why each half can take a false value (硬规则 2/3b):
//   (1) the EXTRACTION: none of the five carriers still carries a glue atom, and each calls exactly
//       one template. The predicate is exercised BOTH ways on synthetic sources below — a "before"
//       main must read as carrying the glue, an "after" main must read as clean — so a broken
//       predicate cannot pass by never matching anything.
//   (2) the BEHAVIOR PRESERVED: the CLIs keep their exit codes and their output shape. `--no-block`
//       downgrades FAIL to 0; NOT-EVALUATED keeps exit 3 even under `--no-block` (an unreadable
//       input is not a pass). The exit mapping is asserted directly on the pure function, and the
//       end-to-end arms are spawned against real trees (the real repo for PASS, a fixture for RED).

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { checkerVerdictExitCode } from "../scripts/gate-script-base.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = fs.realpathSync(path.resolve(__dirname, "..", "scripts"));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

/** The five carriers the finding's two pairs plus its unnamed sibling cover. */
const CHECKER_CLI_CARRIERS = [
  { file: "kernel-sibling-resolution-check.ts", template: "runCheckerCli" },
  { file: "target-identity-literal-check.ts", template: "runCheckerCli" },
  { file: "worktree-namespace-literal-check.ts", template: "runReportCli" },
  { file: "serve-binding-literal-check.ts", template: "runReportCli" },
  { file: "registry-path-literal-check.ts", template: "runReportCli" },
];

/** The glue atoms — each was a byte-identical line in every `main()` the extraction folded away.
 *  A carrier that re-grows ANY of them has re-created the duplication, whatever it is named. */
const GLUE_ATOMS = [
  // the report trios' hand-written flag spec (`usage: "[--root <dir>] [--json]"` + the flags map)
  { what: "the report-family parse spec", re: /usage:\s*"\[--root <dir>\] \[--json\]"/ },
  { what: "the report-family flags map", re: /flags:\s*\{\s*root:\s*\{\s*type:\s*"string"\s*\}/ },
  // the report trios' pretty-print JSON emit
  { what: "the report JSON emit", re: /JSON\.stringify\(\s*report,\s*null,\s*2\s*\)/ },
  // the report trios' verdict line
  { what: "the PASS|FAIL line", re: /\$\{\s*report\.ok\s*\?\s*"PASS"\s*:\s*"FAIL"\s*\}/ },
  // the pair-1 checkers' hand-rolled flag reads
  { what: "the flagValue --root read", re: /flagValue\(\s*argv\s*,\s*"--root"\s*\)/ },
  { what: "the argv.includes --json read", re: /argv\.includes\(\s*"--json"\s*\)/ },
  { what: "the argv.includes --no-block read", re: /argv\.includes\(\s*"--no-block"\s*\)/ },
];

/** Which glue atoms `source` carries. */
function glueAtomsIn(source) {
  return GLUE_ATOMS.filter((a) => a.re.test(source)).map((a) => a.what);
}

function templateCall(source) {
  const checker = /\brunCheckerCli\s*\(/.test(source);
  const report = /\brunReportCli\s*\(/.test(source);
  if (checker && report) return "both";
  return checker ? "runCheckerCli" : report ? "runReportCli" : null;
}

function runChecker(file, args) {
  const abs = path.join(SCRIPTS, file);
  return spawnSync("node", ["--no-warnings", "--experimental-strip-types", abs, ...args], {
    encoding: "utf8",
    timeout: 120_000,
  });
}

/** A fixture tree with BOTH pair-1 violation forms (one file each) under the two scan roots. */
function violatingFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "literal-main-template-"));
  fs.mkdirSync(path.join(root, "packages", "quay", "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "packages", "quay", "src", "a.ts"), 'export const DOC_BRANCH = "author";\n');
  fs.writeFileSync(
    path.join(root, "packages", "quay", "src", "b.ts"),
    'import path from "node:path";\nexport const p = path.join(__dirname, "x.sh");\n',
  );
  return root;
}

// ── (1) the extraction ──────────────────────────────────────────────────────────────────────────────

test("the glue predicate takes BOTH values — a pre-extraction main carries it, an extracted one does not", () => {
  // Verbatim shape of what was folded away (worktree-namespace-literal-check's retired main).
  const before = `function main(argv) {
  const parsed = baseParseArgs(["node", "x", ...argv], {
    minArgs: 0,
    usage: "[--root <dir>] [--json]",
    unknown: "skip",
    flags: { root: { type: "string" }, json: { type: "boolean" } },
  });
  const root = typeof parsed.flags.root === "string" ? parsed.flags.root : process.cwd();
  const report = check(root);
  if (parsed.flags.json === true) process.stdout.write(JSON.stringify(report, null, 2) + "\\n");
  else process.stdout.write(\`x: \${report.ok ? "PASS" : "FAIL"} — \${report.reason}\\n\`);
  return report.ok ? 0 : 1;
}`;
  // The pair-1 shape (flagValue + argv.includes) must read as glue too.
  const beforePair1 = `function main(argv) {
  const root = path.resolve(flagValue(argv, "--root") ?? DEFAULT_ROOT);
  const json = argv.includes("--json");
  const noBlock = argv.includes("--no-block");
}`;
  // What replaced them: ONE template call; no spec, no render, no exit mapping.
  const after = `function main(argv) {
  return runReportCli(argv, { name: "x", check: (root) => check(root), render: (r) => "" });
}`;
  assert.ok(glueAtomsIn(before).length >= 4, `the retired main must read as carrying the glue, saw ${glueAtomsIn(before).join(", ")}`);
  assert.ok(glueAtomsIn(beforePair1).length >= 2, "the retired pair-1 main must read as carrying the glue");
  assert.deepEqual(glueAtomsIn(after), [], "an extracted main must carry NO glue atom");
  assert.equal(templateCall(before), null, "the retired main calls no template");
  assert.equal(templateCall(beforePair1), null, "the retired pair-1 main calls no template");
  assert.equal(templateCall(after), "runReportCli", "the extracted main calls exactly one template");
});

for (const { file, template } of CHECKER_CLI_CARRIERS) {
  test(`${file} — delegates to ${template} and keeps no glue of its own`, () => {
    const src = fs.readFileSync(path.join(SCRIPTS, file), "utf8");
    assert.equal(templateCall(src), template, `${file} must call exactly the ${template} template`);
    assert.deepEqual(glueAtomsIn(src), [], `${file} re-grew glue the template owns: ${glueAtomsIn(src).join(", ")}`);
  });
}

// ── (2) the behavior the extraction must NOT change ───────────────────────────────────────────────

test("checkerVerdictExitCode: 0/1/3, and --no-block downgrades ONLY fail (never not-evaluated)", () => {
  assert.equal(checkerVerdictExitCode("pass", false), 0);
  assert.equal(checkerVerdictExitCode("fail", false), 1);
  assert.equal(checkerVerdictExitCode("fail", true), 0, "--no-block is the REPORT-ONLY downgrade");
  assert.equal(checkerVerdictExitCode("not-evaluated", false), 3);
  assert.equal(
    checkerVerdictExitCode("not-evaluated", true),
    3,
    "an unreadable input is not a pass — --no-block must not turn exit 3 into exit 0 (硬规则 3b)",
  );
});

test("all five CLIs still PASS on the real checkout (exit 0, name-prefixed line)", () => {
  for (const { file } of CHECKER_CLI_CARRIERS) {
    const name = file.replace(/\.ts$/, "");
    const res = runChecker(file, ["--root", REPO_ROOT]);
    const text = `${res.stdout}${res.stderr}`;
    assert.equal(res.status, 0, `${name} --root <repo> exit ${res.status}: ${text.slice(0, 200)}`);
    assert.match(text, new RegExp(`^${name}: PASS`, "m"), `${name} must name itself on the PASS line`);
  }
});

test("the pair-1 CLIs still RED on a violating tree (exit 1 / --no-block 0 / --json fail)", () => {
  const root = violatingFixture();
  try {
    for (const file of ["kernel-sibling-resolution-check.ts", "target-identity-literal-check.ts"]) {
      const name = file.replace(/\.ts$/, "");

      const red = runChecker(file, ["--root", root]);
      assert.equal(red.status, 1, `${name} must exit 1 on a violation: ${red.stderr.slice(0, 200)}`);
      assert.match(red.stderr, new RegExp(`^${name}: RED \\(\\d+`), `${name} must report RED on stderr`);

      const noBlock = runChecker(file, ["--root", root, "--no-block"]);
      assert.equal(noBlock.status, 0, `${name} --no-block must downgrade to exit 0`);
      assert.match(noBlock.stderr, /REPORT-ONLY \(\d+ .+\) — not fail-closed/, `${name} --no-block must say REPORT-ONLY`);

      const json = runChecker(file, ["--root", root, "--json"]);
      assert.equal(json.status, 1, `${name} --json keeps the FAIL exit code`);
      const doc = JSON.parse(json.stdout.trim());
      assert.equal(doc.status, "fail");
      assert.equal(doc.ok, false);
      assert.ok(doc.total >= 1, `${name} --json must count the violation(s)`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the report-family CLIs still say FAIL (exit 1) when the invariant is broken", () => {
  // worktree-namespace: a SECOND double-quoted spelling of the namespace name.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "literal-main-template-wt-"));
  try {
    fs.mkdirSync(path.join(root, "packages", "quay", "src"), { recursive: true });
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "scripts", "second-reader.ts"), 'const ns = "quay-worktrees";\n');
    const res = runChecker("worktree-namespace-literal-check.ts", ["--root", root]);
    assert.equal(res.status, 1, `expected FAIL, got ${res.status}: ${res.stdout.slice(0, 200)}`);
    assert.match(res.stdout, /^worktree-namespace-literal-check: FAIL — /m);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
