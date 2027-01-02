// @test-group engine
// role-carrier-criterion-address-check.test.mjs — RED/GREEN for the standing reading
// (plugin/scripts/role-carrier-criterion-address-check.ts,
//  gap-ac1024-role-carrier-criterion-address-binding).
//
// THE FIVE ARMS the task names, each driven through the REAL CLI on a REAL goals/ tree written to
// `mkdtemp` (⛔ never the repo's own `goals/` — the fixtures must be mutable):
//   1. positive control        — an unmutated role-carrier criterion bound to the facade's live home;
//   2. init.ts-grep red arm    — a NON-superseded criterion reading `packages/quay/src/init.ts` by
//                                literal path ⇒ exit 1;
//   3. superseded exemption    — the SAME criterion superseded by another record ⇒ exempt and NAMED;
//   4. address-stale red arm   — the facade re-exports a renamed carrier while the criterion is
//                                unchanged ⇒ exit 1 naming BOTH specifiers;
//   5. goals dir unreadable    — exit 2 NOT-EVALUATED, ⛔ never an empty pass (硬规则 3b).
// The address arm is the one the task's DoD singles out: it is DERIVED from the facade, so a checker
// that instead hard-coded the live home as a literal would stay green on arm 4 — the ablation arm at
// the bottom proves the delivery reds where that alternative would not (硬规则 9 + 4b).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  FACADE_REL,
  INIT_ENTRY_LITERAL,
  accessorImportSpecifiers,
  evaluate,
  facadeRelative,
  isRoleCarrierCriterion,
  readFacadeAccessorTarget,
  readsInitEntryLiteral,
  resolveCriterionSpecifier,
} from "../scripts/role-carrier-criterion-address-check.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const CHECKER = path.join(REPO_ROOT, "plugin", "scripts", "role-carrier-criterion-address-check.ts");

/** The shipped facade's shape: a NAMED re-export of the accessor from the carrier module. The
 *  fixture reproduces only the one line the reading is derived from. */
const LIVE_HOME = "./init/profiles-carrier.ts";
const facadeText = (target = LIVE_HOME) =>
  `// fixture facade — the live home is the re-export below, and nowhere else.\nexport { generateProfilesContent, upgradeProfilesCarrier } from "${target}";\n`;

/** A criterion bound to the live home by BEHAVIOR (the AC-1024 form), with both role strings so the
 *  positional role-carrier predicate sees it through either arm. */
const behaviorCriterion = (spec = `./${FACADE_REL.replace(/\/init\.ts$/, "/init/profiles-carrier.ts")}`) =>
  `node --experimental-strip-types --input-type=module -e 'import {generateProfilesContent} from "${spec}";` +
  `const t=generateProfilesContent("acme");` +
  `const miss=["semantic-extractor","report-synthesizer"].filter(r=>!new RegExp("^  "+r+":","m").test(t));` +
  `if(miss.length)process.exit(1)'`;

/** The AC-1013 form: the template's OLD home read as a path literal, no accessor import. */
const literalCriterion = () =>
  `node -e "const fs=require('fs');const i=fs.readFileSync('${INIT_ENTRY_LITERAL}','utf8');` +
  `const miss=['semantic-extractor','report-synthesizer'].filter(r=>!i.includes(r));` +
  `if(miss.length)process.exit(1)"`;

function withFixture(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rc-crit-addr-"));
  try {
    fs.mkdirSync(path.join(root, "goals"), { recursive: true });
    fs.mkdirSync(path.join(root, "packages", "quay", "src", "init"), { recursive: true });
    fs.writeFileSync(path.join(root, FACADE_REL), facadeText());
    // The carrier module need not exist for an ADDRESS judgment (nothing is executed), but writing it
    // keeps the fixture a plausible tree rather than an address-only stub.
    fs.writeFileSync(
      path.join(root, "packages", "quay", "src", "init", "profiles-carrier.ts"),
      "export function generateProfilesContent(name) { return `  semantic-extractor: ${name}\\n  report-synthesizer: ${name}\\n`; }\n",
    );
    return fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

/** A goal record whose criterion block is `criterion` (the same `---` frontmatter shape the store
 *  writes). `supersedes` reproduces AC-1024's relation to AC-1013. */
function writeGoal(root, { id, criterion, supersedes = [] }) {
  const indented = criterion
    .split("\n")
    .map((l) => `  ${l}`)
    .join("\n");
  const supersedeBlock = supersedes.length
    ? `supersedes:\n${supersedes.map((s) => `  - ${s}`).join("\n")}\n`
    : "";
  const body = `---\nid: ${id}\ntitle: t\nstatus: active\nkind: criterion\ncriterion: |-\n${indented}\n${supersedeBlock}---\n`;
  fs.writeFileSync(path.join(root, "goals", `${id}-fixture.md`), body);
}

function runChecker(root, extra = []) {
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", CHECKER, "--root", root, ...extra],
    { encoding: "utf8" },
  );
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function jsonReport(root) {
  const r = runChecker(root, ["--json"]);
  return { r, report: JSON.parse(r.stdout) };
}

// ── the positional predicates (driven directly, the same way the CLI is) ─────────────────────────
test("predicate: role-carrier is positional (accessor import OR both role strings), and never prose", () => {
  assert.equal(isRoleCarrierCriterion(behaviorCriterion()), true, "the accessor import arm");
  assert.equal(
    isRoleCarrierCriterion("grep -q semantic-extractor f && grep -q report-synthesizer f"),
    true,
    "the both-role-strings arm (no import)",
  );
  assert.equal(isRoleCarrierCriterion("grep -q semantic-extractor f"), false, "ONE role string is not enough");
  assert.equal(isRoleCarrierCriterion("node --test plugin/test/x.test.mjs"), false);
  assert.equal(isRoleCarrierCriterion(undefined), false);
  assert.equal(readsInitEntryLiteral(literalCriterion()), true);
  assert.equal(readsInitEntryLiteral(importedFrom("./init/profiles-carrier.ts")), false);
  assert.equal(
    readsInitEntryLiteral("cat packages/quay/src/init.ts.bak"),
    false,
    "the literal is BOUNDED: init.ts.bak is a different file",
  );
  assert.equal(
    readsInitEntryLiteral("cat packages/quay/src/init/profiles-carrier.ts"),
    false,
    "init/profiles-carrier.ts is the live home, not the stale entry",
  );
});

/** A helper only for the boundary assertion above. */
function importedFrom(spec) {
  return `import { generateProfilesContent } from "${spec}"`;
}

test("address normalization: a criterion specifier resolves from the repo root, the facade's from its dir", () => {
  assert.equal(resolveCriterionSpecifier("./packages/quay/src/init/profiles-carrier.ts"), "packages/quay/src/init/profiles-carrier.ts");
  assert.equal(facadeRelative("packages/quay/src/init/profiles-carrier.ts"), "./init/profiles-carrier.ts");
  assert.equal(facadeRelative("packages/quay/src/init/renamed-carrier.ts"), "./init/renamed-carrier.ts");
  assert.equal(accessorImportSpecifiers(behaviorCriterion())[0], "./packages/quay/src/init/profiles-carrier.ts");
  assert.deepEqual(accessorImportSpecifiers("grep semantic-extractor f"), [], "a bare mention is not an address binding");
  assert.equal(readFacadeAccessorTarget(facadeText()), "./init/profiles-carrier.ts");
  assert.equal(readFacadeAccessorTarget(facadeText("./init/renamed-carrier.ts")), "./init/renamed-carrier.ts");
  assert.equal(
    readFacadeAccessorTarget("export { somethingElse } from \"./x.ts\";\n"),
    null,
    "a facade that stops re-exporting the accessor is UNDERIVABLE (null), never silently clean",
  );
});

// ── ARM 1 — positive control ────────────────────────────────────────────────────────────────────
test("positive control: an unmutated role-carrier criterion bound to the facade's live home is green", () => {
  withFixture((root) => {
    writeGoal(root, { id: "AC-1024", criterion: behaviorCriterion() });
    const { r, report } = jsonReport(root);
    assert.equal(r.code, 0, `expected green, got ${r.code}: ${r.stderr}`);
    assert.equal(report.evaluated, true);
    assert.deepEqual(report.violations, []);
    assert.equal(report.liveHome, "packages/quay/src/init/profiles-carrier.ts");
  });
});

// ── ARM 2 — init.ts-grep red arm ────────────────────────────────────────────────────────────────
test("init.ts-grep red arm: a non-superseded criterion reading the old home is exit 1 and NAMED", () => {
  withFixture((root) => {
    writeGoal(root, { id: "AC-900", criterion: literalCriterion() });
    const r = runChecker(root);
    assert.equal(r.code, 1, `expected red, got ${r.code}: ${r.stderr}`);
    assert.match(r.stderr, /AC-900/);
    assert.match(r.stderr, new RegExp(INIT_ENTRY_LITERAL.replace(/[.]/g, "\\.")));
    const { report } = jsonReport(root);
    assert.equal(report.violations.length, 1, JSON.stringify(report.violations));
    assert.equal(report.violations[0].kind, "path-literal");
    assert.deepEqual(report.exempt, [], "no supersede relation ⇒ no exemption");
  });
});

// ── ARM 3 — superseded exemption ────────────────────────────────────────────────────────────────
test("superseded exemption arm: the SAME criterion superseded by another record is exempt and named", () => {
  withFixture((root) => {
    writeGoal(root, { id: "AC-900", criterion: literalCriterion() });
    writeGoal(root, { id: "AC-901", criterion: behaviorCriterion(), supersedes: ["AC-900"] });
    const { r, report } = jsonReport(root);
    assert.equal(r.code, 0, `a superseded criterion must be exempt, got ${r.code}: ${r.stderr}`);
    assert.equal(report.evaluated, true);
    assert.deepEqual(report.violations, []);
    assert.equal(report.exempt.length, 1, JSON.stringify(report.exempt));
    assert.equal(report.exempt[0].id, "AC-900");
    assert.deepEqual(report.exempt[0].supersededBy, ["AC-901"]);
    // ...and the reverse control: DROP the supersede relation and the same fixture goes red.
    withFixture((redRoot) => {
      writeGoal(redRoot, { id: "AC-900", criterion: literalCriterion() });
      writeGoal(redRoot, { id: "AC-901", criterion: behaviorCriterion() });
      assert.equal(runChecker(redRoot).code, 1, "without supersedes the literal criterion is a violation");
    });
  });
});

// ── ARM 4 — address-stale red arm ───────────────────────────────────────────────────────────────
test("address-stale red arm: the facade re-exports a renamed carrier while the criterion is unchanged", () => {
  withFixture((root) => {
    writeGoal(root, { id: "AC-1024", criterion: behaviorCriterion() });
    // The ONLY mutation: the facade now points at a renamed module. The criterion is untouched.
    fs.writeFileSync(path.join(root, FACADE_REL), facadeText("./init/renamed-carrier.ts"));
    const r = runChecker(root);
    assert.equal(r.code, 1, `expected the address arm to red, got ${r.code}: ${r.stderr}`);
    assert.match(r.stderr, /AC-1024/);
    assert.match(r.stderr, /\.\/init\/profiles-carrier\.ts/, "the criterion's (stale) address must be named");
    assert.match(r.stderr, /\.\/init\/renamed-carrier\.ts/, "the facade's (new) live home must be named");
    const { report } = jsonReport(root);
    assert.equal(report.violations.length, 1, JSON.stringify(report.violations));
    assert.equal(report.violations[0].kind, "address-stale");
  });
});

// ── ARM 5 — goals dir unreadable ────────────────────────────────────────────────────────────────
test("goals dir unreadable exit-2 arm: a missing goals/ is NOT-EVALUATED, never an empty pass", () => {
  withFixture((root) => {
    fs.rmSync(path.join(root, "goals"), { recursive: true, force: true });
    const r = runChecker(root);
    assert.equal(r.code, 2, `expected NOT-EVALUATED (2), got ${r.code}: ${r.stderr}`);
    assert.match(r.stderr, /NOT-EVALUATED/);
    const { r: jr, report } = jsonReport(root);
    assert.equal(jr.code, 2);
    assert.equal(report.evaluated, false);
    // The bone key is the canonical `reason` — `cause` was the drift this task fixed
    // (gap-routine-semantic-dedup-scan-not-evaluated-envelope-nine): a reader keyed on the shared key
    // read `undefined` here and the NOT-EVALUATED state degraded into "no reason given".
    assert.equal(report.cause, undefined, "`cause` must not reappear — not-evaluated-report.ts owns the bone key");
    assert.match(report.reason, /goals-dir-absent/);
    assert.equal(report.countsPolicy, "zero");
  });
});

// ── three-value surface (task AC5): 0 / 1 / 2 are DISTINCT ──────────────────────────────────────
test("three-state: an unrelated criterion is 0, an unreadable root is 2, a stale literal is 1", () => {
  withFixture((root) => {
    writeGoal(root, { id: "AC-777", criterion: "node --test plugin/test/some-unrelated.test.mjs" });
    const { r, report } = jsonReport(root);
    assert.equal(r.code, 0);
    assert.equal(report.evaluated, true);
    assert.deepEqual(report.violations, []);
    assert.deepEqual(report.roleCarrier, [], "an unrelated criterion is not role-carrier");
  });
  const missing = path.join(os.tmpdir(), `rc-crit-absent-${process.pid}-${Date.now()}`);
  const r2 = runChecker(missing);
  assert.equal(r2.code, 2, "a nonexistent --root is NOT-EVALUATED");
  assert.match(r2.stderr, /NOT-EVALUATED/);
  withFixture((root) => {
    writeGoal(root, { id: "AC-901", criterion: literalCriterion() });
    assert.equal(runChecker(root).code, 1);
  });
});

// ── ablation (task DoD): the derivation is what makes arm 4 red ────────────────────────────────
test("ablation: a hard-coded live-home reader is green on the facade-rename fixture where the delivery reds", () => {
  withFixture((root) => {
    writeGoal(root, { id: "AC-1024", criterion: behaviorCriterion() });
    fs.writeFileSync(path.join(root, FACADE_REL), facadeText("./init/renamed-carrier.ts"));
    // The ALTERNATIVE implementation the task forbids: compare against the literal live home instead
    // of reading the facade. It cannot notice the rename, so it reports no violation.
    const HARD_CODED_LIVE_HOME = "packages/quay/src/init/profiles-carrier.ts";
    const report = evaluate(root);
    const hardCoded = report.roleCarrier.flatMap((c) =>
      c.accessorSpecifiers
        .map(resolveCriterionSpecifier)
        .filter((s) => s !== HARD_CODED_LIVE_HOME)
        .map((s) => ({ id: c.id, spec: s })),
    );
    assert.deepEqual(hardCoded, [], "the ablation stays GREEN — it is structurally blind to the facade change");
    assert.equal(report.violations.length, 1, "the delivery READS the facade and therefore reds");
  });
});

// ── the SHIPPED corpus (the production carrier, ⛔ not a fixture) ──────────────────────────────
test("the repository's own goals/: 0 violations and AC-1013 is the single named exemption", () => {
  const goalsDir = path.join(REPO_ROOT, "goals");
  assert.ok(fs.existsSync(goalsDir), `no ${goalsDir}`);
  const { r, report } = jsonReport(REPO_ROOT);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(report.evaluated, true);
  assert.deepEqual(report.violations, [], `shipped role-carrier criteria must bind the live home: ${JSON.stringify(report.violations)}`);
  assert.deepEqual(report.exempt.map((e) => e.id), ["AC-1013"], "AC-1013 is the ONE human-superseded exemption");
  assert.match(report.liveHome, /profiles-carrier\.ts$/, "the live home must be derived from the facade");
});
