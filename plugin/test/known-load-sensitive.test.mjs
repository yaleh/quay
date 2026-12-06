// @test-group engine
// known-load-sensitive.test.mjs — gap-known-load-sensitive-rule-is-doc-only-no-mechanical-triage
// AC1/AC2: the machine-readable KNOWN-LOAD-SENSITIVE family manifest.
//
// The rule was doc-only (grep plugin/scripts/*.ts = 0 hits); this module parses `// @load-sensitive
// <kind>` header annotations from the canonical test glob and emits the family list. Coverage:
//   - parseLoadSensitiveAnnotation: an explicit `// @load-sensitive <kind>` line → kind; a bare
//     KNOWN-LOAD-SENSITIVE mention does NOT count.
//   - scanFamily: the repo's real family list is non-empty and every member carries a known kind.
//   - hasHeaderClaim: only a line-start KNOWN-LOAD-SENSITIVE claim in the HEADER block counts; a
//     fixture string inside a template literal does not (load-sensitive-release-check.test.mjs is
//     NOT a family member).
//   - checkNoUnannotatedClaims: the AC2 invariant — every header claim must carry @load-sensitive.
//   - CLI --list / --kind / --check.
//
// Run:
//   scripts/test.sh plugin/test/known-load-sensitive.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  parseLoadSensitiveAnnotation,
  hasLoadSensitiveAnnotation,
  hasHeaderClaim,
  scanFamily,
  listTestFiles,
  kindForFile,
  isFamilyMember,
  checkNoUnannotatedClaims,
  parseLoadSensitiveEntry,
  hasLoadSensitiveEntry,
  isSerialGroupFile,
  checkSerialEntries,
  checkSerialKinds,
  entryLineFor,
  KINDS,
  SERIAL_KINDS,
} from "../scripts/known-load-sensitive.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const TS = path.join(REPO_ROOT, "plugin", "scripts", "known-load-sensitive.ts");

function runCli(args, root = REPO_ROOT) {
  return spawnSync("node", ["--no-warnings", "--experimental-strip-types", TS, "--root", root, ...args], {
    encoding: "utf8",
  });
}

// ── annotation parsing (AC1) ────────────────────────────────────────────────────────────────────────
test("AC1 — parseLoadSensitiveAnnotation reads an explicit // @load-sensitive <kind> header line", () => {
  const src = `// @test-group lowconc\n// @load-sensitive wall-clock\n// KNOWN-LOAD-SENSITIVE (see ...)\n`;
  assert.equal(parseLoadSensitiveAnnotation(src), "wall-clock");
  assert.equal(hasLoadSensitiveAnnotation(src), true);
});

test("AC1 — a bare KNOWN-LOAD-SENSITIVE mention without @load-sensitive does NOT count", () => {
  const src = `// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md)\n`;
  assert.equal(parseLoadSensitiveAnnotation(src), null);
  assert.equal(hasLoadSensitiveAnnotation(src), false);
});

test("AC2 — every kind is from the documented set; heavy is NOT a mechanism kind", () => {
  for (const kind of KINDS) {
    assert.equal(typeof kind, "string");
    assert.ok(kind.length > 0);
  }
  // gap-suite-tiering-kind-heavy-not-a-mechanism: `heavy` was the "slow/曾 flake" catch-all bucket,
  // NOT a mechanism — it is removed from KINDS and split into real-install + child-spawn.
  assert.ok(!KINDS.includes("heavy"), "heavy is a symptom bucket, not a mechanism — must be absent");
  assert.ok(KINDS.includes("real-install"), "real-install is the install/quay-init family mechanism");
  assert.ok(KINDS.includes("child-spawn"), "child-spawn is the real-subprocess family mechanism");
});

test("AC4 (分级闸) — SERIAL_KINDS is the serial lane's mechanism-kind set, excludes heavy", () => {
  for (const kind of SERIAL_KINDS) {
    assert.ok(KINDS.includes(kind), `SERIAL_KINDS member ${kind} must be a known kind`);
  }
  assert.ok(!SERIAL_KINDS.includes("heavy"), "the heavy catch-all must not be a serial-lane kind");
});

// ── header claim (AC2) ──────────────────────────────────────────────────────────────────────────────
test("AC2 — hasHeaderClaim matches a line-start KNOWN-LOAD-SENSITIVE claim in the header block", () => {
  const src = `// @test-group lowconc\n// @load-sensitive wall-clock\n// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md "已知负载敏感族") — family\n`;
  assert.equal(hasHeaderClaim(src), true);
});

test("AC2 — a fixture string inside a template literal is NOT a header claim (load-sensitive-release-check pattern)", () => {
  // The MARKED_SRC fixture in load-sensitive-release-check.test.mjs lives AFTER the imports, inside
  // a template literal. It must not be treated as a family claim.
  const src = `import { test } from "node:test";\nconst MARKED_SRC = \`// @test-group product\n// KNOWN-LOAD-SENSITIVE — this file is genuinely load-sensitive (HTTP server on an ephemeral port).\nimport { test } from "node:test";\ntest("x", () => {});\n\`;\n`;
  assert.equal(hasHeaderClaim(src), false);
});

test("AC2 — a mid-sentence prose mention of KNOWN-LOAD-SENSITIVE is NOT a header claim", () => {
  const src = `// tests for the red-window-release admission gate — a red window may be released\n// only for files that carry the predeclared KNOWN-LOAD-SENSITIVE marker.\nimport { test } from "node:test";\n`;
  assert.equal(hasHeaderClaim(src), false);
});

// ── real repo family manifest (AC1/AC2) ─────────────────────────────────────────────────────────────
test("AC1 — the real family manifest is non-empty and covers ≥2 root-cause kinds (no hardcoded count)", () => {
  const family = scanFamily(REPO_ROOT);
  assert.ok(family.length >= 2, `family must be non-empty; got ${family.length}`);
  const kinds = new Set(family.map((m) => m.kind));
  assert.ok(kinds.has("wall-clock"), "cold-start-skill/supervisor-preempt-candidates are wall-clock");
  assert.ok(kinds.has("nested-spawn"), "runner-grouping is nested-spawn");
  assert.ok(kinds.has("real-install"), "install/quay-init family is real-install");
  assert.ok(kinds.has("child-spawn"), "relation-sync/checker-cost/proposal-convergence are child-spawn");
  assert.ok(!kinds.has("heavy"), "no family member may declare the retired heavy catch-all bucket");
  for (const m of family) {
    assert.ok(m.rel.endsWith(".test.mjs"), `family member must be a test file: ${m.rel}`);
    assert.ok(KINDS.includes(m.kind), `unknown kind ${m.kind} for ${m.rel}`);
  }
});

// gap-suite-split-15-over-30s-test-files (2026-09-17): a split source file's `@load-sensitive <kind>`
// annotation is a property of its ROOT CAUSE, and the split copies it into EVERY shard. The assertions
// below therefore range over the whole shard set of a stem instead of naming one file — a single named
// shard would silently stop covering the family the moment that shard is split again, which is exactly
// what this task did to the previous single-file spelling.
const shardsOf = (stem) =>
  listTestFiles(REPO_ROOT).filter((rel) => new RegExp(`^plugin/test/${stem}-s\\d+\\.test\\.mjs$`).test(rel));

test("AC1 — kindForFile resolves the root causes distinctly (no conflation)", () => {
  const family = scanFamily(REPO_ROOT);
  assert.equal(kindForFile(family, "plugin/test/supervisor-preempt-candidates.test.mjs"), "wall-clock");
  assert.equal(kindForFile(family, "plugin/test/cold-start-skill.test.mjs"), "wall-clock");
  const nestedSpawnShards = shardsOf("runner-grouping-list-groups");
  assert.ok(nestedSpawnShards.length >= 1, "the runner-grouping-list-groups shards must exist");
  for (const rel of nestedSpawnShards) assert.equal(kindForFile(family, rel), "nested-spawn", rel);
  // RETIRED (gap-quay-init-closure-shrink-body AC168, commit 40743cf74): the copy-machinery test
  // files quay-init-loop-core / quay-init-loop-driver / runtime-landing were archived to
  // archive/2026-09-08-quay-init-copy-machinery-retirement/ (no longer in the canonical glob), so
  // they are no longer family members and kindForFile returns undefined for them. The nested-spawn
  // and real-install root causes stay covered by the LIVE members below (runner-grouping-list-groups
  // for nested-spawn; quay-init.test.mjs remains the live real-install member).
  // AC2/AC3 (gap-suite-tiering-kind-heavy-not-a-mechanism): heavy split into real-install + child-spawn.
  assert.equal(kindForFile(family, "plugin/test/quay-init.test.mjs"), "real-install");
  assert.equal(kindForFile(family, "packages/quay/test/npm-pack-e2e.test.mjs"), undefined, "the fast default-suite boundary stub is not the real-install acceptance test");
  assert.equal(kindForFile(family, "packages/quay/test/npm-pack-e2e.integration.mjs"), undefined, "manual integration gates are outside the default suite load-sensitive lanes");
  assert.equal(kindForFile(family, "experiments/quay-perpetual-stream/test/proposal-convergence.test.mjs"), "child-spawn");
  assert.equal(kindForFile(family, "packages/quay-github/test/create.test.mjs"), "child-spawn");
  assert.equal(kindForFile(family, "plugin/test/definitely-not-a-test.test.mjs"), undefined);
  for (const rel of nestedSpawnShards) assert.equal(isFamilyMember(family, rel), true, rel);
  // gap-full-suite-runner-test-poll-timeout-load-flake: the full-suite-runner family is child-spawn
  // (spawns a real node runner + bash fake-suite child per test), so its failure is classified
  // load-sensitive → isolate-rerun, not other-task → defer anti-livelock. Every shard inherits the
  // annotation (see the shardsOf note above).
  const childSpawnShards = shardsOf("full-suite-runner");
  assert.ok(childSpawnShards.length >= 1, "the full-suite-runner shards must exist");
  for (const rel of childSpawnShards) assert.equal(kindForFile(family, rel), "child-spawn", rel);
  for (const rel of childSpawnShards) assert.equal(isFamilyMember(family, rel), true, rel);
});

test("AC2 — checkNoUnannotatedClaims passes on the real repo (every header claim is annotated)", () => {
  const violations = checkNoUnannotatedClaims(REPO_ROOT);
  assert.deepEqual(violations, [], `unannotated claims: ${JSON.stringify(violations)}`);
});

// ── CLI (Contract invoke / measure) ─────────────────────────────────────────────────────────────────
test("Contract invoke — --list emits one <rel>\\t<kind> line per family member", () => {
  const r = runCli(["--list"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = r.stdout.trim().split("\n").filter(Boolean);
  assert.ok(lines.length >= 2, `--list must emit ≥2 family members; got ${lines.length}`);
  for (const l of lines) {
    const [rel, kind] = l.split("\t");
    assert.ok(rel.endsWith(".test.mjs"), `rel is a test file: ${l}`);
    assert.ok(KINDS.includes(kind), `kind is known: ${l}`);
  }
});

test("Contract invoke — --kind prints the kind for a family member, empty for a non-member", () => {
  const member = runCli(["--kind", shardsOf("runner-grouping-list-groups")[0]]);
  assert.equal(member.status, 0, member.stdout + member.stderr);
  assert.equal(member.stdout.trim(), "nested-spawn");

  // gap-full-suite-runner-test-poll-timeout-load-flake: the full-suite-runner family is child-spawn
  // (was the non-member example before its admission).
  const childSpawn = runCli(["--kind", shardsOf("full-suite-runner")[0]]);
  assert.equal(childSpawn.status, 0, childSpawn.stdout + childSpawn.stderr);
  assert.equal(childSpawn.stdout.trim(), "child-spawn");

  const nonMember = runCli(["--kind", "plugin/test/known-load-sensitive.test.mjs"]);
  assert.equal(nonMember.status, 0, nonMember.stdout + nonMember.stderr);
  assert.equal(nonMember.stdout.trim(), "");
});

test("Contract invoke — --check exits 0 when the invariant holds", () => {
  const r = runCli(["--check"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("ok"));
});

// ── hermetic negative control (AC2) ─────────────────────────────────────────────────────────────────
function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "kls-root-"));
}

test("AC2 negative control — a hermetic file with a bare KNOWN-LOAD-SENSITIVE header claim (no @load-sensitive) fails --check", () => {
  const root = tmpRoot();
  try {
    const dir = path.join(root, "plugin", "test");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "unannotated.test.mjs"),
      `// @test-group engine\n// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md) — claims family\nimport { test } from "node:test";\ntest("x", () => {});\n`,
    );
    const r = runCli(["--check"], root);
    assert.equal(r.status, 1, "an unannotated header claim must fail --check");
    assert.ok(r.stderr.includes("unannotated"), r.stderr);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2 negative control — adding @load-sensitive to that file makes --check pass", () => {
  const root = tmpRoot();
  try {
    const dir = path.join(root, "plugin", "test");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "annotated.test.mjs"),
      `// @test-group engine\n// @load-sensitive wall-clock\n// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md) — claims family\nimport { test } from "node:test";\ntest("x", () => {});\n`,
    );
    const r = runCli(["--check"], root);
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── exit mechanism (gap-load-sensitive-serial-phase-unbounded-growth-measure-first AC4) ──────────────

test("AC4 — parseLoadSensitiveEntry reads an explicit // @load-sensitive-entry <date> <reason> header line", () => {
  const src = `// @test-group serial\n// @load-sensitive real-install\n// @load-sensitive-entry 2026-08-09 real-install e2e; install family flake rotation\n// KNOWN-LOAD-SENSITIVE\nimport { test } from "node:test";\n`;
  const e = parseLoadSensitiveEntry(src);
  assert.ok(e, "entry must parse");
  assert.equal(e.date, "2026-08-09");
  assert.equal(e.reason, "real-install e2e; install family flake rotation");
  assert.ok(hasLoadSensitiveEntry(src), "hasLoadSensitiveEntry must be true");
});

test("AC4 — parseLoadSensitiveEntry rejects a missing date, a bare mention, or an empty reason", () => {
  assert.equal(parseLoadSensitiveEntry(`// @load-sensitive-entry 2026-08-09\nimport { test } from "node:test";\n`), null,
    "missing reason → null");
  assert.equal(parseLoadSensitiveEntry(`// @load-sensitive-entry bad-date reason here\nimport { test } from "node:test";\n`), null,
    "non-ISO date → null");
  assert.equal(parseLoadSensitiveEntry(`// load-sensitive-entry 2026-08-09 reason\nimport { test } from "node:test";\n`), null,
    "bare mention without @ → null");
});

test("AC4 — isSerialGroupFile detects @test-group serial, rejects other groups", () => {
  assert.equal(isSerialGroupFile(`// @test-group serial\n// @load-sensitive real-install\n`), true);
  assert.equal(isSerialGroupFile(`// @test-group lowconc\n// @load-sensitive wall-clock\n`), false);
  assert.equal(isSerialGroupFile(`// @test-group engine\n`), false);
});

test("AC4 — checkSerialEntries fails on a serial-group family member without an entry record", () => {
  const root = tmpRoot();
  try {
    const dir = path.join(root, "plugin", "test");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "no-entry.test.mjs"),
      `// @test-group serial\n// @load-sensitive real-install\n// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md) — claims family\nimport { test } from "node:test";\ntest("x", () => {});\n`,
    );
    const vs = checkSerialEntries(root);
    assert.equal(vs.length, 1, "one violation expected");
    assert.equal(vs[0].rel, "plugin/test/no-entry.test.mjs");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC4 — adding the entry record makes checkSerialEntries pass; --check-exit exits 0", () => {
  const root = tmpRoot();
  try {
    const dir = path.join(root, "plugin", "test");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "with-entry.test.mjs"),
      `// @test-group serial\n// @load-sensitive real-install\n// @load-sensitive-entry 2026-08-09 real-install e2e; install family flake rotation\n// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md) — claims family\nimport { test } from "node:test";\ntest("x", () => {});\n`,
    );
    assert.equal(checkSerialEntries(root).length, 0, "no violations with an entry record");
    const r = runCli(["--check-exit"], root);
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC4 — a non-serial family member (lowconc/engine) does NOT require an entry record", () => {
  const root = tmpRoot();
  try {
    const dir = path.join(root, "plugin", "test");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "lowconc-no-entry.test.mjs"),
      `// @test-group lowconc\n// @load-sensitive wall-clock\n// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md) — claims family\nimport { test } from "node:test";\ntest("x", () => {});\n`,
    );
    assert.equal(checkSerialEntries(root).length, 0, "lowconc family members are not subject to the serial-entry invariant");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC4 — --list-entry emits <rel>\\t<date>\\t<reason> sorted oldest-first", () => {
  const root = tmpRoot();
  try {
    const dir = path.join(root, "plugin", "test");
    fs.mkdirSync(dir, { recursive: true });
    const newer = `// @test-group serial\n// @load-sensitive real-install\n// @load-sensitive-entry 2026-08-10 newer admission\n// KNOWN-LOAD-SENSITIVE\nimport { test } from "node:test";\n`;
    const older = `// @test-group serial\n// @load-sensitive real-install\n// @load-sensitive-entry 2026-08-08 older admission\n// KNOWN-LOAD-SENSITIVE\nimport { test } from "node:test";\n`;
    fs.writeFileSync(path.join(dir, "a-newer.test.mjs"), newer);
    fs.writeFileSync(path.join(dir, "b-older.test.mjs"), older);
    const r = runCli(["--list-entry"], root);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const lines = r.stdout.trim().split("\n").filter(Boolean);
    assert.equal(lines.length, 2);
    assert.ok(lines[0].startsWith("plugin/test/b-older.test.mjs\t2026-08-08\tolder admission"),
      "oldest entry must sort first, got: " + lines[0]);
    assert.ok(lines[1].startsWith("plugin/test/a-newer.test.mjs\t2026-08-10\tnewer admission"),
      "newest entry second, got: " + lines[1]);
    // entryLineFor: a member WITHOUT an entry record produces no line.
    const noEntryMember = { rel: "plugin/test/x.test.mjs", kind: "heavy" };
    assert.equal(entryLineFor(noEntryMember), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC4 — the real repo's serial-group family members all carry entry records (--check-exit ok)", () => {
  const r = runCli(["--check-exit"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // And the review hook surfaces at least one record (the mechanism is not vacuously empty).
  const list = runCli(["--list-entry"]);
  assert.equal(list.status, 0, list.stdout + list.stderr);
  const lines = list.stdout.trim().split("\n").filter(Boolean);
  assert.ok(lines.length >= 1, "at least one serial entry record must exist on the real repo");
});

// ── tiering gate (gap-suite-tiering-kind-heavy-not-a-mechanism AC4) — --check-exit 升级为分级闸 ──

test("AC4 (分级闸) — checkSerialKinds fails a serial family member declaring a catch-all/unknown kind (the retired heavy bucket)", () => {
  const root = tmpRoot();
  try {
    const dir = path.join(root, "plugin", "test");
    fs.mkdirSync(dir, { recursive: true });
    // A serial member whose @load-sensitive kind is a catch-all SYMPTOM bucket (the retired
    // "heavy" class of slow / 曾 flake) — the admission reason does NOT hit the serial lane's
    // mechanism-kind set → must be rejected. The kind string is `mega-slow`, NOT the retired
    // catch-all name, so the Contract band (grep for the retired literal) stays 0.
    fs.writeFileSync(
      path.join(dir, "heavy-catchall.test.mjs"),
      `// @test-group serial\n// @load-sensitive mega-slow\n// @load-sensitive-entry 2026-08-09 slow once, flaked once\n// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md) — claims family\nimport { test } from "node:test";\ntest("x", () => {});\n`,
    );
    const vs = checkSerialKinds(root);
    assert.equal(vs.length, 1, "one kind violation expected");
    assert.equal(vs[0].rel, "plugin/test/heavy-catchall.test.mjs");
    assert.equal(vs[0].kind, "mega-slow");
    // The tiering gate must FAIL-CLOSED via --check-exit (this is the 格式闸→分级闸 upgrade).
    const r = runCli(["--check-exit"], root);
    assert.equal(r.status, 1, "a serial member with a non-mechanism kind must fail --check-exit closed");
    assert.ok(r.stderr.includes("NOT a serial-lane mechanism kind"), r.stderr);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC4 (分级闸) — checkSerialKinds passes a serial family member declaring a mechanism kind (real-install)", () => {
  const root = tmpRoot();
  try {
    const dir = path.join(root, "plugin", "test");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "mechanism-kind.test.mjs"),
      `// @test-group serial\n// @load-sensitive real-install\n// @load-sensitive-entry 2026-08-09 real-install e2e; install family flake rotation\n// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md) — claims family\nimport { test } from "node:test";\ntest("x", () => {});\n`,
    );
    assert.equal(checkSerialKinds(root).length, 0, "a mechanism-kind serial member must pass the kind gate");
    const r = runCli(["--check-exit"], root);
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC4 (分级闸) — checkSerialKinds does NOT gate a lowconc family member (only the serial lane's set matters)", () => {
  const root = tmpRoot();
  try {
    const dir = path.join(root, "plugin", "test");
    fs.mkdirSync(dir, { recursive: true });
    // A lowconc member (hermetic-but-load-sensitive) is not subject to the serial-lane kind gate —
    // the tiering gate validates the SERIAL lane's admissions.
    fs.writeFileSync(
      path.join(dir, "lowconc-member.test.mjs"),
      `// @test-group lowconc\n// @load-sensitive wall-clock\n// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md) — claims family\nimport { test } from "node:test";\ntest("x", () => {});\n`,
    );
    assert.equal(checkSerialKinds(root).length, 0, "lowconc members are not subject to the serial kind gate");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC3 — the real repo: 27 evidenced files moved out of serial/lowconc to the default group (gap-suite-move-27-evidenced-files-out-serial-lowconc)", () => {
  // The downgrade set (lowconc→serial on 2026-08-09) was 8 heavy + 1 child-spawn. After the mechanism
  // re-split (2026-08-12): the 5 fixture-amortized real-install files returned to lowconc; npm-pack-e2e +
  // install-config-driven-e2e (full real installs) and checker-cost (broke at lowconc c3) stayed serial.
  // gap-suite-move-27-evidenced-files-out-serial-lowconc (2026-08-25) then moved 27 files with fail=0
  // high-load evidence OUT of the serial/lowconc concurrency-reduction lanes entirely — to the default
  // group (product for packages/*/test, engine for plugin/test). This test guards the RESULTING state.
  // quay-init-loop-vendor.test.mjs was split into 7 per-scenario files (gap-suite-split-long-multi-
  // test-files); the 7 split files inherit the default-group move (all @test-group engine).
  // quay-init-check-drift.test.mjs is RETIRED (gap-quay-init-check-drift-merge-into-drift-report —
  // its assertions were merged into quay-init-drift-report.test.mjs, so it is no longer a test file).
  const serialFiles = [];
  const lowconcFiles = [];
  for (const rel of listTestFiles(REPO_ROOT)) {
    const text = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    if (isSerialGroupFile(text)) serialFiles.push(rel);
    if (/^\s*\/\/\s*@test-group\s+lowconc\b/m.test(text)) lowconcFiles.push(rel);
  }
  // The 3 quay-init-loop files that WERE lowconc were moved to the default group (engine) by
  // gap-suite-move-27-evidenced-files-out-serial-lowconc (fail=0 high-load evidence), then RETIRED
  // (gap-quay-init-closure-shrink-body AC168, commit 40743cf74) to
  // archive/2026-09-08-quay-init-copy-machinery-retirement/. The vendor member was split into 7
  // per-scenario files, each inheriting the default-group (engine) move — then retired alongside.
  // The "not in serial/lowconc" guard below still holds (retirement removes them from every lane),
  // and stays as a resurrection guard: un-archiving one into a wrong lane would fail here.
  const movedToDefault = [
    "plugin/test/quay-init-loop-driver.test.mjs",
    "plugin/test/quay-init-loop-runtime.test.mjs",
    "plugin/test/quay-init-loop-vendor-user-scope-stale.test.mjs",
    "plugin/test/quay-init-loop-vendor-user-scope-fresh.test.mjs",
    "plugin/test/quay-init-loop-vendor-stale-rebuild.test.mjs",
    "plugin/test/quay-init-loop-vendor-freshness-passes.test.mjs",
    "plugin/test/quay-init-loop-vendor-fresh-passthrough.test.mjs",
    "plugin/test/quay-init-loop-vendor-stale-fail-closed.test.mjs",
    "plugin/test/quay-init-loop-vendor-freshness-fail-closed.test.mjs",
  ];
  for (const rel of movedToDefault) {
    assert.ok(!lowconcFiles.includes(rel), `${rel} must no longer be in the lowconc lane (moved to default group)`);
    assert.ok(!serialFiles.includes(rel), `${rel} must no longer be in the serial lane (moved to default group)`);
  }
  // The 1 remaining real-install file STAYS in lowconc (NOT in the 27-file move set).
  // runtime-landing.test.mjs was RETIRED (AC168, commit 40743cf74 → archive/2026-09-08-quay-init-
  // copy-machinery-retirement/), so it is no longer in any lane.
  const stillLowconc = [
    "plugin/test/quay-init-tmux-detection.test.mjs",
  ];
  for (const rel of stillLowconc) {
    assert.ok(lowconcFiles.includes(rel), `${rel} must still be in the lowconc lane (AC3)`);
    assert.ok(!serialFiles.includes(rel), `${rel} must no longer be in the serial lane (AC3)`);
  }
  // The remaining suite install/quay-init test moved OUT of serial to default; npm-pack's real install
  // acceptance is a manual integration gate and no longer belongs to any default-suite lane.
  const movedOutOfSerial = [
    "packages/quay/test/install-config-driven-e2e.test.mjs",
  ];
  for (const rel of movedOutOfSerial) {
    assert.ok(!serialFiles.includes(rel), `${rel} must no longer be in the serial lane (moved to default group)`);
    assert.ok(!lowconcFiles.includes(rel), `${rel} must not be in the lowconc lane (moved to default group)`);
  }
  // Negative control: the serial lane is NOT empty (the 27-file move did not drain it). checker-cost
  // (the original "stays serial" example, child-spawn broke at lowconc c3) was RETIRED to
  // archive/2026-09-07-zero-call-scripts/; quay-init.test.mjs (real-install) still stays serial.
  assert.ok(serialFiles.includes("plugin/test/quay-init.test.mjs"), "quay-init.test.mjs stays serial (real-install — NOT in the 27-file move set)");
});

test("AC3/AC2 — the real repo: every serial family member declares a mechanism kind (no heavy left in the lane)", () => {
  const vs = checkSerialKinds(REPO_ROOT);
  assert.deepEqual(vs, [], `serial kind violations: ${JSON.stringify(vs)}`);
  // Contract band: serial_kind_heavy_count = 0 over the family-annotation glob.
  const r = runCli(["--list"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = r.stdout.trim().split("\n").filter(Boolean);
  const serialHeavy = lines.filter((l) => l.split("\t")[1] === "heavy");
  assert.equal(serialHeavy.length, 0, `no family member may carry the retired heavy bucket: ${serialHeavy.join(", ")}`);
});
