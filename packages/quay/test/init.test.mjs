// @test-group product
// DIR-098: quay init tests — RED->GREEN per ADR-001.
//
// Tests cover AC1-AC6 from the task's Acceptance Criteria.
// Run: node --test --experimental-test-coverage packages/quay/test/init.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { makeTmpDir } from "../../../plugin/test/helpers/tmp-workspace.mjs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import YAML from "yaml";
import { QUAY_CLI, QUAY_NATIVE_CLI } from "./helpers/cli-entry.mjs";
import {
  generateConfigContent,
  mcpEntryForProvider,
  generateProfilesContent,
  generateLaunchSettingsContent,
  generateAgentsMd,
  CLOSED_SET_ITEMS,
  classifyConfig,
  reconcileConfigContent,
  buildInitReport,
  corruptBackupPathFor,
  LOOP_VERSION_DEFAULTS,
  migrateStaleMcpEntry,
  providerEntryFile,
  retireProjectPluginLink,
} from "../src/init.ts";
import { SERVE_BINDING_FALLBACK } from "../src/serve/view/serve-binding.ts";
// The project-scope version cross-check reader (gap-init-plugin-version-crosscheck-project-scope-shadow):
// the ONE module that reads the install record, unit-tested here for its three states.
import { projectScopedVersionReading } from "../src/core/loaded-version.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const quayBin = QUAY_CLI;
const nativeBin = QUAY_NATIVE_CLI;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function tmpDir(tag) {
  const d = makeTmpDir(`quay-init-${tag}-`);
  // AC-331 (gap-init-cli-lays-full-closed-set-and-detects-project-values-without-the-shell-script):
  // the CLI's fresh install now RESOLVES the target's test command and FAILS CLOSED when it cannot —
  // the shipped shell entry's behaviour, ported. Seed the cheapest detectable shape (the ladder's
  // first rung, `scripts/test.sh`) so every fixture below is a real project. Tests that need the
  // fail-closed arm use `bareTmpDir()`.
  seedDetectable(d);
  return d;
}

/** Give `d` a detectable test command (the ladder's first rung). */
function seedDetectable(d) {
  fs.mkdirSync(path.join(d, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(d, "scripts", "test.sh"), "#!/bin/bash\necho test\n");
}

/** A tmp dir with NO detectable test command — the fail-closed arm's input. */
function bareTmpDir(tag) {
  return makeTmpDir(`quay-init-${tag}-`);
}

function runQuay(args, cwd) {
  return execFileSync("node", [quayBin, ...args], { encoding: "utf8", cwd });
}

function runNative(args, cwd) {
  return execFileSync("node", [nativeBin, ...args], { encoding: "utf8", cwd });
}

function runQuayAllowFail(args, cwd) {
  try {
    return { stdout: execFileSync("node", [quayBin, ...args], { encoding: "utf8", cwd }), exitCode: 0 };
  } catch (err) {
    if (err.code !== undefined) {
      return { stdout: err.stdout ?? "", stderr: err.stderr ?? "", exitCode: err.status ?? 1 };
    }
    return { stdout: "", stderr: String(err), exitCode: 1 };
  }
}

function runNativeAllowFail(args, cwd) {
  try {
    return { stdout: execFileSync("node", [nativeBin, ...args], { encoding: "utf8", cwd }), exitCode: 0 };
  } catch (err) {
    if (err.code !== undefined) {
      return { stdout: err.stdout ?? "", stderr: err.stderr ?? "", exitCode: err.status ?? 1 };
    }
    return { stdout: "", stderr: String(err), exitCode: 1 };
  }
}

// ---------------------------------------------------------------------------
// RED tests — verify the feature does NOT exist before implementation.
// These assert the PRE-implementation state.
// ---------------------------------------------------------------------------

test("RED: quay init does not exist before implementation (usage error)", () => {
  // Before implementation, `quay init` should be an unknown command.
  // Since we ARE implementing it now, this test documents the baseline.
  const dir = tmpDir("red1");
  const out = runQuayAllowFail(["init"], dir);
  // After implementation, init should succeed (not be an unknown command).
  assert.ok(
    out.stdout.includes("Created") || out.stdout.includes("config.yml") || out.exitCode === 0,
    "quay init should exist and succeed"
  );
});

// ---------------------------------------------------------------------------
// GREEN tests — verify the implementation works correctly.
// ---------------------------------------------------------------------------

// AC1: quay init at a plain project root creates .quay/config.yml + tasks/ dir
test("AC1: quay init creates config and tasks dir", () => {
  const dir = tmpDir("ac1");
  const out = runQuay(["init"], dir);

  assert.ok(out.includes("Created"), "should print 'Created'");
  assert.ok(fs.existsSync(path.join(dir, ".quay", "config.yml")), ".quay/config.yml should exist");
  assert.ok(fs.statSync(path.join(dir, ".quay", "config.yml")).isFile(), "config should be a file");
  assert.ok(fs.existsSync(path.join(dir, "tasks")), "tasks/ dir should exist");
  assert.ok(fs.statSync(path.join(dir, "tasks")).isDirectory(), "tasks/ should be a directory");

  // Verify config content has all 3 sections
  const configContent = fs.readFileSync(path.join(dir, ".quay", "config.yml"), "utf8");
  assert.ok(configContent.includes("providers:"), "config must have providers section");
  assert.ok(configContent.includes("gates:"), "config must have gates section");
  assert.ok(configContent.includes("loop:"), "config must have loop section");
  assert.ok(configContent.includes("native:"), "config must declare native provider");
  assert.ok(configContent.includes("enabled: true"), "config must have enabled provider");
});

// AC1b: quay init at a Node.js project root suggests Node-appropriate gates
test("AC1b: quay init at Node.js project root suggests node-test gate", () => {
  const dir = tmpDir("ac1b");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "test" }));
  const out = runQuay(["init"], dir);

  const configContent = fs.readFileSync(path.join(dir, ".quay", "config.yml"), "utf8");
  assert.ok(configContent.includes("node-tests"), "Node project should suggest node-tests gate");
  assert.ok(configContent.includes("node --test test/*.mjs"), "Node project should suggest node --test");
});

// AC2: quay init at a Go project root suggests Go-appropriate gate
test("AC2: quay init at Go project root suggests go-test gate", () => {
  const dir = tmpDir("ac2");
  fs.writeFileSync(path.join(dir, "go.mod"), "module test\n\ngo 1.21\n");
  const out = runQuay(["init"], dir);

  const configContent = fs.readFileSync(path.join(dir, ".quay", "config.yml"), "utf8");
  assert.ok(configContent.includes("go-tests"), "Go project should suggest go-tests gate");
  assert.ok(configContent.includes("go test ./..."), "Go project should suggest go test ./...");
});

// AC3: plain `quay init` UPGRADES an existing config (GOAL-029 single engine) — it neither refuses
// nor clobbers. (Was: "quay init refuses to overwrite existing config". The refusal contract was
// replaced by the human ruling of 2026-10-07: an existing config is the normal input, and the
// upgrade must be reachable WITHOUT a flag, because the shipped entry is a plain re-run.)
test("AC3: plain quay init UPGRADES an existing config (no refusal, no clobber)", () => {
  const dir = tmpDir("ac3");
  // First init succeeds.
  runQuay(["init"], dir);
  const cfgPath = path.join(dir, ".quay", "config.yml");
  assert.ok(fs.existsSync(cfgPath), "config should exist after first init");

  // A user's own comment must survive the second run (comment-preserving upgrade).
  const before = fs.readFileSync(cfgPath, "utf8").replace(/^providers:/m, "# a user comment\nproviders:");
  fs.writeFileSync(cfgPath, before);

  const out = runQuayAllowFail(["init"], dir);
  assert.equal(out.exitCode, 0, `a second init must upgrade, not refuse:\n${out.stderr}`);
  const after = fs.readFileSync(cfgPath, "utf8");
  assert.ok(after.includes("# a user comment"), "the user's own comment must survive the upgrade");
  assert.ok(after.includes("providers:"), "the upgraded config still carries its sections");
});

// AC3b (AC-330, rewritten): the overwrite mode is GONE, and the retired selector is a hard error.
// The old shape ("--force rewrites the file, mtime moves") is exactly what the ruling removed: a
// second mode whose semantics had to be kept in step with the state-based one. What replaces it is
// the negative control — the flag is REJECTED, and the config on disk is left byte-identical.
test("AC3b: the retired overwrite selector is refused and does NOT touch the config", () => {
  const dir = tmpDir("ac3b");
  const cfgPath = path.join(dir, ".quay", "config.yml");
  runQuay(["init"], dir);
  const firstMtime = fs.statSync(cfgPath).mtimeMs;
  const firstBytes = fs.readFileSync(cfgPath, "utf8");

  const start = Date.now();
  while (Date.now() - start < 100) { /* busy-wait */ }

  const out = runQuayAllowFail(["init", "--force"], dir);
  assert.equal(out.exitCode, 1, "a retired option must fail closed, never run with other semantics");
  assert.match(out.stderr, /unrecognized option: --force/, "and it names the option it rejected");
  assert.equal(fs.readFileSync(cfgPath, "utf8"), firstBytes, "nothing on disk moved");
  assert.equal(fs.statSync(cfgPath).mtimeMs, firstMtime, "the file was not even rewritten identically");
});

// AC-330: the OTHER retired selector (`--reconcile`) is refused the same way. Kept as its own case
// because the two flags took different code paths before the removal (an overwrite vs. the upgrade
// engine), so one could survive while the other did not.
test("AC-330: the retired reconcile selector is refused with its own message", () => {
  const dir = tmpDir("ac330-reconcile");
  runQuay(["init"], dir);
  const cfgPath = path.join(dir, ".quay", "config.yml");
  const before = fs.readFileSync(cfgPath, "utf8");
  const out = runQuayAllowFail(["init", "--reconcile", "--root", dir], dir);
  assert.equal(out.exitCode, 1, "the retired selector is a usage error");
  assert.match(out.stderr, /unrecognized option: --reconcile/);
  assert.match(out.stderr, /already upgrades an existing config/, "the message says what to do instead");
  assert.equal(fs.readFileSync(cfgPath, "utf8"), before, "and changes nothing");
});

// AC4: quay init --dry-run prints config to stdout, does NOT touch disk
test("AC4: quay init --dry-run prints to stdout, does not write to disk", () => {
  const dir = tmpDir("ac4");
  const out = runQuay(["init", "--dry-run"], dir);

  assert.ok(out.includes("providers:"), "dry-run should print providers section");
  assert.ok(out.includes("gates:"), "dry-run should print gates section");
  assert.ok(out.includes("loop:"), "dry-run should print loop section");
  assert.ok(out.includes("Dry run"), "dry-run should mention it is a dry run");
  assert.ok(!fs.existsSync(path.join(dir, ".quay", "config.yml")), "dry-run must NOT write config");
  assert.ok(!fs.existsSync(path.join(dir, "tasks")), "dry-run must NOT create tasks dir");
});

// ── AC-330: the `--json` report contract ───────────────────────────────────────────────────────────
// The report exists so a consumer (a script, the MCP tool) can act on init WITHOUT scraping prose.
// The contract asserted here is the FIELD SET (an absent field is a silent read error downstream) and
// the stdout purity (one JSON document — a stray human line makes the whole thing unparseable).
test("AC-330: init --json prints ONE parseable report on stdout and the human lines move to stderr", () => {
  const dir = tmpDir("ac330-json-fresh");
  const r = spawnSync("node", [quayBin, "init", "--json"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, `--json init must succeed:\n${r.stderr}`);

  const report = JSON.parse(r.stdout); // ← the purity assertion: ANY extra stdout line throws here
  for (const field of [
    "outcome", "configState", "dryRun", "validated", "issues", "warnings",
    "configPath", "tasksDir", "added", "migrated", "removed", "pinned", "dropped",
    "unknownKeys", "pluginLink",
  ]) {
    assert.ok(field in report, `the report must carry \`${field}\` (got: ${Object.keys(report).join(", ")})`);
  }
  assert.equal(report.outcome, "written", "a fresh install reports `written`");
  assert.equal(report.configState, "absent", "and the pre-state it judged");
  assert.equal(report.validated, true, "the generated config was judged by the official validator and passed");
  assert.equal(report.dryRun, false, "nothing above was a dry run");
  assert.deepEqual(report.added, [], "a fresh install has nothing to fill");
  assert.equal(typeof report.pluginLink.state, "string", "the .quay/plugin link status is carried as its own state");
  // No `serve:` defaults were written, so the report can never claim to have filled one.
  assert.ok(!Object.keys(report).includes("addedServe"), "the retired serve-fill field is gone from the contract");
  assert.ok(!/^serve:/m.test(fs.readFileSync(report.configPath, "utf8")), "and no serve: section exists on disk");
  // The human-facing half really did move: stdout carried only the JSON.
  assert.equal(r.stdout.trim().split("\n")[0], "{", "stdout starts with the JSON document");
  assert.match(r.stderr, /Created .*config\.yml/, "the progress line went to stderr instead");
});

test("AC-330: init --json on an EXISTING config reports the upgrade diff (fill / migrate / warnings)", () => {
  const dir = tmpDir("ac330-json-upgrade");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".quay", "config.yml"),
    "serve:\n  host: \"10.1.2.3\"\n  port: 4001\nx_user_extra: 1\nloop:\n  board: native\n  merge_target: integration\n",
  );
  const r = spawnSync("node", [quayBin, "init", "--json", "--root", dir], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.outcome, "reconciled");
  assert.equal(report.configState, "valid");
  assert.ok(report.added.includes("gates"), `the fill must be reported (got: ${report.added.join(", ")})`);
  assert.ok(report.migrated.some((m) => m.startsWith("merge_target: integration -> develop")), `the migration must be reported (got: ${report.migrated.join(", ")})`);
  assert.ok(report.unknownKeys.includes("x_user_extra"), "an unrecognized key is reported as kept");
  assert.ok(report.warnings.some((w) => w.includes("x_user_extra")), "…and materialized as an operator-facing warning");
  assert.equal(report.validated, true, "the upgraded candidate passed the official validator");
  // The user's own serve binding survives the upgrade — the report is about loop/config keys, and
  // `serve:` is never touched by it.
  const after = fs.readFileSync(path.join(dir, ".quay", "config.yml"), "utf8");
  assert.match(after, /host: "10\.1\.2\.3"/, "the pinned host survives");
  assert.match(after, /port: 4001/, "the pinned port survives");
});

test("AC-330: a dry run reports `dryRun: true` and carries the candidate text; nothing is written", () => {
  const dir = tmpDir("ac330-json-dryrun");
  const r = spawnSync("node", [quayBin, "init", "--json", "--dry-run"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.dryRun, true);
  assert.equal(report.outcome, "dry-run");
  assert.ok(typeof report.content === "string" && report.content.includes("loop:"), "the candidate text rides in `content`");
  assert.ok(!fs.existsSync(path.join(dir, ".quay")), "and nothing was written");
});

// AC5: quay init --root scaffolds at specified path
test("AC5: quay init --root scaffolds at specified path", () => {
  const dir = tmpDir("ac5");
  const targetDir = path.join(dir, "subdir");
  fs.mkdirSync(targetDir, { recursive: true });
  seedDetectable(targetDir);

  const out = runQuay(["init", "--root", targetDir], dir); // cwd is parent, --root is subdir
  assert.ok(out.includes("Created"), "init --root should succeed");
  assert.ok(fs.existsSync(path.join(targetDir, ".quay", "config.yml")), "config should be at --root path");
  assert.ok(fs.existsSync(path.join(targetDir, "tasks")), "tasks/ should be at --root path");

  // The parent dir (CWD) should NOT have config
  assert.ok(!fs.existsSync(path.join(dir, ".quay", "config.yml")), "config must NOT be at CWD when --root is used");
});

// AC6: Generated config is valid YAML and quay task list succeeds
test("AC6: generated config is valid and quay task list works", () => {
  const dir = tmpDir("ac6");
  runQuay(["init"], dir);

  // Run quay task list against the new workspace
  const out = runQuay(["task", "list"], dir);
  assert.ok(
    out.includes("No tasks found") || out.includes("quay-native mcp"),
    "quay task list should work against the new workspace"
  );
});

// AC7: Generated config contains inline comments documenting every supported field
test("AC7: generated config contains inline comments for all sections", () => {
  const dir = tmpDir("ac7");
  runQuay(["init"], dir);

  const configContent = fs.readFileSync(path.join(dir, ".quay", "config.yml"), "utf8");

  // Providers section docs
  assert.ok(configContent.includes("enabled: true/false"), "should document enabled field");
  assert.ok(configContent.includes("mcp_entry:"), "should document mcp_entry field");
  assert.ok(configContent.includes("GitHub provider"), "should document GitHub provider");
  assert.ok(configContent.includes("default_task_status"), "should document default_task_status");

  // Gates section docs
  assert.ok(configContent.includes("it0 gates"), "should document it0 gate type");
  assert.ok(configContent.includes("ADR gates"), "should document adr gate type");
  assert.ok(configContent.includes("Fixed-script gates"), "should document fixed gate type");
  assert.ok(configContent.includes("Coverage-floor gate"), "should document coverageFloor gate type");
  assert.ok(configContent.includes("Red-green gate"), "should document redGreen gate type");
  assert.ok(configContent.includes("cwd"), "should document cwd option");
  assert.ok(configContent.includes("timeoutMs"), "should document timeoutMs option");

  // Loop section docs
  assert.ok(configContent.includes("stop:"), "should document stop field");
  assert.ok(configContent.includes("policy:"), "should document policy field");
  assert.ok(configContent.includes("execution:"), "should document execution field");
  assert.ok(configContent.includes("audit:"), "should document audit field");
  assert.ok(configContent.includes("concurrency:"), "should document concurrency field");
  assert.ok(configContent.includes("routines:"), "should document routines field");
});

// AC8 (AC-330, rewritten): the help must document the CURRENT flags and must NOT advertise the two
// retired modes. `--reconcile` is checked on the SOURCE too (not just the rendered help): a flag kept
// in the source but hidden from help is the "visible ≠ executed" shape this AC exists to close.
test("AC8: quay init --help documents the current flags and advertises no retired mode", () => {
  const dir = tmpDir("ac8");
  const out = runQuay(["init", "--help"], dir);

  assert.ok(out.includes("--dry-run"), "help should document --dry-run");
  assert.ok(out.includes("--root"), "help should document --root");
  assert.ok(out.includes("--json"), "help should document the --json report");
  assert.ok(out.includes("--project"), "help should document --project");
  assert.ok(out.includes("quay init"), "help should mention quay init");
  assert.ok(!out.includes("--force"), `help must not advertise an overwrite mode:\n${out}`);
  assert.ok(!out.includes("--reconcile"), `help must not advertise a reconcile selector:\n${out}`);

  // The source half — `--reconcile` must be gone from the CLI surface entirely.
  const cliSrc = fs.readFileSync(path.join(__dirname, "..", "src", "cli", "init.ts"), "utf8");
  assert.ok(!cliSrc.includes("--reconcile"), "the CLI source must not carry a reconcile mode");
  const helpSrc = fs.readFileSync(path.join(__dirname, "..", "src", "cli", "help.ts"), "utf8");
  assert.ok(!helpSrc.includes("--reconcile"), "the shared help source must not carry one either");
});

// AC10: quay-native init works identically
test("AC10: quay-native init creates config and tasks dir", () => {
  const dir = tmpDir("ac10");
  const out = runNative(["init"], dir);

  assert.ok(out.includes("Created"), "quay-native init should print 'Created'");
  assert.ok(fs.existsSync(path.join(dir, ".quay", "config.yml")), ".quay/config.yml should exist");
  assert.ok(fs.existsSync(path.join(dir, "tasks")), "tasks/ dir should exist");

  // Verify config content
  const configContent = fs.readFileSync(path.join(dir, ".quay", "config.yml"), "utf8");
  assert.ok(configContent.includes("providers:"), "config must have providers section");
  assert.ok(configContent.includes("gates:"), "config must have gates section");
  assert.ok(configContent.includes("loop:"), "config must have loop section");
});

// AC10b: quay-native init --dry-run works
test("AC10b: quay-native init --dry-run prints to stdout", () => {
  const dir = tmpDir("ac10b");
  const out = runNative(["init", "--dry-run"], dir);

  assert.ok(out.includes("providers:"), "native dry-run should print providers");
  assert.ok(!fs.existsSync(path.join(dir, ".quay")), "native dry-run must NOT write .quay/ dir");
});

// AC10c: a second `quay-native init` must never CLOBBER an existing config.
//
// ⛔ WHY THIS IS NOT A BARE "exitCode === 1": the native CLI acquires the Core ENGINE through the
// `quay/init` bare specifier, which — inside a git worktree, where `node_modules` is a link to the
// main checkout — resolves to the MAIN checkout's Core, not this worktree's. So this assertion must
// hold under BOTH the retired "refuse with exit 1" contract and the new single-engine "upgrade in
// place" contract (GOAL-029): whichever arm fires, the user's own content is never replaced
// wholesale. The PRECISE upgrade contract is pinned by the GOAL-029 tests below, which drive the
// Core CLI by relative path and therefore observe THIS worktree's engine.
test("AC10c: quay-native init never clobbers an existing config", () => {
  const dir = tmpDir("ac10c");
  runNative(["init"], dir);
  const cfgPath = path.join(dir, ".quay", "config.yml");
  const withUserNote = fs.readFileSync(cfgPath, "utf8").replace(/^providers:/m, "# keep-my-note\nproviders:");
  fs.writeFileSync(cfgPath, withUserNote);

  const out = runNativeAllowFail(["init"], dir);
  assert.ok(out.exitCode === 0 || out.exitCode === 1, `a second native init must be handled, got exit ${out.exitCode}`);
  const after = fs.readFileSync(cfgPath, "utf8");
  // The single-engine contract is the ONLY arm left (AC-330 removed the "refuse an existing config"
  // mode): it UPGRADED in place, so the user's own content survives. The refusal arm that used to
  // live here asserted a `--force`-shaped message — a mode that no longer exists.
  assert.equal(out.exitCode, 0, `an existing config is upgraded, never refused:\n${out.stderr}`);
  assert.ok(after.includes("# keep-my-note"), "an upgrade preserves the user's own content (not a clobber)");
});

// AC10d (AC-330, rewritten): the native CLI carries the SAME retired-option guard as Core. The old
// shape ("native --force overwrites") is gone with the flag; what must hold now is that native
// REJECTS it — otherwise the two CLIs would disagree about what init accepts.
test("AC10d: quay-native refuses the retired overwrite selector too", () => {
  const dir = tmpDir("ac10d");
  runNative(["init"], dir);
  const out = runNativeAllowFail(["init", "--force"], dir);
  assert.equal(out.exitCode, 1, "native init must fail closed on the retired option");
  assert.match(out.stderr, /unrecognized option: --force/, "and name it");
});

// AC10e: quay-native init --root scaffolds at specified path
test("AC10e: quay-native init --root scaffolds at specified path", () => {
  const dir = tmpDir("ac10e");
  const targetDir = path.join(dir, "subdir");
  fs.mkdirSync(targetDir, { recursive: true });
  seedDetectable(targetDir);

  runNative(["init", "--root", targetDir], dir);
  assert.ok(fs.existsSync(path.join(targetDir, ".quay", "config.yml")), "config at --root path");
  assert.ok(!fs.existsSync(path.join(dir, ".quay", "config.yml")), "no config at CWD");
});

// Edge: no project type detection defaults to generic suggestions
test("edge: no project type yields generic test suggestions", () => {
  const dir = tmpDir("edge-generic");
  runQuay(["init"], dir);
  const configContent = fs.readFileSync(path.join(dir, ".quay", "config.yml"), "utf8");
  assert.ok(
    configContent.includes("no project-type detected") || configContent.includes("your-test-command-here"),
    "no-package.json project should have generic test command"
  );
});

// ---------------------------------------------------------------------------
// gap-cli-quay-init-collides-with-the-canonical-slash-quay-init (2026-08-07).
// CLI `quay init` (DIR-098, empty task-store scaffold) collides in name with
// the /quay:init skill (the canonical loop-laydown path). `quay init --loop`
// used to silently swallow the flag and exit 0 reporting success while laying
// down nothing but the empty store (reproduced live on B). The fix: fail closed
// on --loop and point at /quay:init; disambiguate both help surfaces.
// ---------------------------------------------------------------------------

// AC1: quay init --loop must NOT silently succeed — fail closed, point at /quay:init.
test("AC1-collision: quay init --loop fails closed and points at /quay:init", () => {
  const dir = tmpDir("collision-ac1");
  const out = runQuayAllowFail(["init", "--loop"], dir);
  assert.notEqual(out.exitCode, 0, "quay init --loop must exit non-zero");
  assert.ok(
    out.stderr.includes("--loop") && out.stderr.includes("/quay:init"),
    "error must mention the --loop flag and the /quay:init skill"
  );
  assert.ok(
    !fs.existsSync(path.join(dir, ".quay", "config.yml")),
    "quay init --loop must NOT write the empty-store scaffold (still the wrong action)"
  );
});

// Contract measure: `quay init --loop --dry-run` must exit non-zero (baseline was 0).
test("AC1-collision: quay init --loop --dry-run exits non-zero and writes nothing", () => {
  const dir = tmpDir("collision-measure");
  const out = runQuayAllowFail(["init", "--loop", "--dry-run"], dir);
  assert.notEqual(out.exitCode, 0, "quay init --loop --dry-run must exit non-zero");
  assert.ok(out.stderr.includes("/quay:init"), "error must point at /quay:init");
  assert.ok(!fs.existsSync(path.join(dir, ".quay")), "no .quay/ written");
  assert.ok(!fs.existsSync(path.join(dir, "tasks")), "no tasks/ written");
});

// AC2: both help surfaces disambiguate init from the /quay:init skill.
test("AC2-collision: quay init --help disambiguates from /quay:init", () => {
  const dir = tmpDir("collision-ac2");
  const out = runQuay(["init", "--help"], dir);
  assert.ok(out.includes("/quay:init"), "init --help must point at /quay:init");
  assert.ok(out.includes("--loop"), "init --help must state --loop is not a CLI init flag");
  assert.ok(out.includes("EMPTY task store"), "init --help must say it scaffolds an EMPTY task store");
});

test("AC2-collision: top-level quay --help disambiguates init from /quay:init", () => {
  const dir = tmpDir("collision-ac2b");
  const out = runQuay(["--help"], dir);
  assert.ok(out.includes("/quay:init"), "top-level --help must mention /quay:init");
  assert.ok(out.includes("EMPTY task store"), "top-level --help must say init scaffolds an EMPTY task store");
});

// AC3 negative control (AC-330, rewritten): the legit empty-store flags still behave unchanged —
// plain init exits 0, AND a second plain init on the same workspace still exits 0 (it upgrades).
// The `--force` arm that used to be the control here is now a REFUSAL, asserted above.
test("AC3-collision negative control: plain init still succeeds, twice", () => {
  const dir = tmpDir("collision-ac3");
  const first = runQuayAllowFail(["init"], dir);
  assert.equal(first.exitCode, 0, "plain quay init still exits 0");
  assert.ok(fs.existsSync(path.join(dir, ".quay", "config.yml")));
  const second = runQuayAllowFail(["init"], dir);
  assert.equal(second.exitCode, 0, "a second plain init still exits 0 (it upgrades in place)");
});

// quay-native shares the same silent-swallow defect — reject --loop there too.
test("AC1-collision: quay-native init --loop fails closed and points at /quay:init", () => {
  const dir = tmpDir("collision-native");
  const out = runNativeAllowFail(["init", "--loop"], dir);
  assert.notEqual(out.exitCode, 0, "quay-native init --loop must exit non-zero");
  assert.ok(out.stderr.includes("/quay:init"), "native error must point at /quay:init");
  assert.ok(!fs.existsSync(path.join(dir, ".quay")), "no .quay/ written");
});

// ---------------------------------------------------------------------------
// gap-init-scaffolds-mcp-entry-to-raw-ts-fails-on-installed-copy (2026-08-11).
// `quay init`'s generated config MUST select the provider MCP server launch
// entry by the RESOLVED provider-path form:
//   - INSTALLED form (provider path under node_modules, e.g. `./node_modules/quay-native`)
//     launches the bundled `./dist/quay-native.js` — raw `.ts` under node_modules is
//     refused by Node >=23.7 (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING), so the
//     bundled JS is the only runnable form there.
//   - DEV form (provider path inside the repo tree, e.g. `./packages/quay-native`)
//     keeps the raw `./bin/quay-native.ts` entry.
// ---------------------------------------------------------------------------

test("gap-installed-form: node_modules provider path -> bundled dist mcp_entry", () => {
  // AC-331 / gap-project-quay-pointer-… (D): the FRESH template no longer emits a native `mcp_entry`
  // at all — Core resolves the native binding from its own plugin root, so a declared entry would
  // freeze the runtime to the version that wrote the config. The CHOOSER still has to discriminate
  // the two forms (it is what a non-native provider's `mcp_entry` would be built from), so the
  // assertion is repointed at the chooser itself — same rule, same intent, still falsifiable.
  const entry = mcpEntryForProvider("./node_modules/quay-native");
  assert.ok(
    entry.includes('"./dist/quay-native.js"'),
    "installed form must launch the bundled dist JS (no type-stripping under node_modules)"
  );
  assert.ok(
    !entry.includes('"./bin/quay-native.ts"'),
    "installed form must NOT reference the raw .ts entry (it would hit ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING)"
  );
  // And the generated native provider must carry NEITHER binding key.
  const content = generateConfigContent({
    providerId: "native",
    providerPath: "./node_modules/quay-native",
    isNode: false,
    isGo: false,
  });
  assert.doesNotMatch(content, /^\s*path:/m, "the native provider must not declare a path");
  assert.doesNotMatch(content, /^\s*mcp_entry:/m, "the native provider must not declare an mcp_entry");
});

test("gap-dev-form: repo-tree provider path keeps the raw .ts mcp_entry", () => {
  const entry = mcpEntryForProvider("./packages/quay-native");
  assert.ok(entry.includes('"./bin/quay-native.ts"'), "dev form must keep the raw TypeScript entry");
});

test("gap-mcp-entry-for-provider unit: node_modules vs repo-tree discrimination", () => {
  assert.equal(
    mcpEntryForProvider("./node_modules/quay-native"),
    '["node", "./dist/quay-native.js", "mcp"]',
    "node_modules path -> dist bundle"
  );
  assert.equal(
    mcpEntryForProvider("./packages/quay-native"),
    '["node", "./bin/quay-native.ts", "mcp"]',
    "repo-tree path -> raw .ts"
  );
  assert.equal(
    mcpEntryForProvider("../packages/quay-native"),
    '["node", "./bin/quay-native.ts", "mcp"]',
    "relative repo-tree path -> raw .ts"
  );
  assert.equal(
    mcpEntryForProvider("C:\\npm\\node_modules\\quay-native"),
    '["node", "./dist/quay-native.js", "mcp"]',
    "windows-style node_modules path -> dist bundle"
  );
});

// gap-quay-init-launch-settings-template-missing-permissions-and-exclude-dynamic
// (2026-08-11). `quay init` must lay down `.claude/launch.settings.json` with
// `permissions.defaultMode: "bypassPermissions"` so a cold-start inner does NOT hit a
// permission prompt on its own loop scripts (measured F1/F2 on ad-arm1 archguard:
// monitor-mount-check.sh approval box). AC154 (profile 抽层): the flag-only params
// (excludeDynamicSystemPromptSections / promptSuggestions) + profiles/roles now live in the
// SIBLING `.quay/profiles.yml` scaffold — launch.settings.json carries ONLY Claude Code keys.
// ---------------------------------------------------------------------------

test("gap-launch-settings: quay init lays down .claude/launch.settings.json (bypassPermissions, no _launchSpec) + .quay/profiles.yml", () => {
  const dir = tmpDir("launchsettings");
  const out = runQuay(["init"], dir);

  assert.ok(out.includes("launch.settings.json"), "quay init should report the launch.settings.json scaffold");
  assert.ok(out.includes("profiles.yml"), "quay init should report the .quay/profiles.yml scaffold (AC154)");
  const settingsPath = path.join(dir, ".claude", "launch.settings.json");
  assert.ok(fs.existsSync(settingsPath), ".claude/launch.settings.json should be laid down by quay init");
  const s = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  assert.equal(
    s.permissions?.defaultMode,
    "bypassPermissions",
    "permissions.defaultMode must be bypassPermissions (F1 — inner must not hit permission prompt)"
  );
  assert.ok(!("_launchSpec" in s), "_launchSpec must be gone from launch.settings.json (AC154 profile 抽层)");

  // AC154: the profile carrier is a SIBLING scaffold laid down beside launch.settings.json.
  const profilesPath = path.join(dir, ".quay", "profiles.yml");
  assert.ok(fs.existsSync(profilesPath), ".quay/profiles.yml should be laid down by quay init (AC154)");
  const rawP = fs.readFileSync(profilesPath, "utf8");
  assert.match(rawP, /excludeDynamicSystemPromptSections: true/, "profiles.yml must carry excludeDynamicSystemPromptSections: true");
  assert.match(rawP, /promptSuggestions: false/, "profiles.yml must carry promptSuggestions: false");
  // AC4 (gap-quay-init-profiles-template-omits-every-role-the-drivers-request): the role session
  // names are DERIVED from the project, never quay's literal `quay-` prefix — a third-party project
  // that copied quay's names collided with quay's OWN sessions, and cross-session delivery addresses
  // peers by name ⇒ misrouting. The temp dir is `<...>/quay-init-launchsettings-XXXX`, so the
  // derived manager name is that basename + `-manager`.
  const derived = path.basename(dir);
  assert.match(rawP, new RegExp(`name: ${derived}-manager`), `profiles.yml must derive the manager session name from the project (${derived}-manager)`);
  // ⛔ Not `!startsWith("quay-")`: the temp dir itself is named `quay-init-…`, so a correct derived
  // name may legitimately begin with `quay-`. The defect is the LITERAL shipped name, so assert on
  // that exact shape — the shipped template's own `quay-<role>` values, which must not survive.
  for (const role of ["manager", "outer", "task-worker", "selector", "fix-worker", "pool-judge", "meta-driver"]) {
    assert.ok(!new RegExp(`^\\s*name: quay-${role}\\s*$`, "m").test(rawP), `role "${role}" must not keep the shipped literal session name quay-${role}`);
  }
  assert.ok(!/^\s*inner:\s*$/m.test(rawP), "the retired `inner` role must not be laid down (SPEC-tmux-retirement-2026-09-03)");
  for (const role of ["task-worker", "selector", "fix-worker", "pool-judge", "meta-driver"]) {
    assert.match(rawP, new RegExp(`^\\s+${role}:\\s*$`, "m"), `profiles.yml must define the ${role} role the drivers request`);
  }
});

// gap-quay-init-profiles-template-omits-every-role-the-drivers-request, Plan item 1: the inline
// template in src/init.ts and the checked-in plugin/.quay/profiles.yml (what quay-init.sh copies
// into a project, and what quay-launch.sh falls back to on a bare machine) used to be two
// hand-maintained copies that silently diverged — the shipped 7-role carrier was "fixed" once while
// the init path kept laying down the 3-role inline one. They are bound here by an executable
// invariant instead of by discipline: ONE byte-for-byte assertion, so a one-sided edit cannot land.
// gap-quay-init-sh-becomes-a-shim-over-bin-quay-init-and-callers-switch: the launch carrier gets the
// SAME executable invariant as its profiles sibling below. It did not have one, and the two writers
// had silently diverged — the inline template's env block was missing the two
// `CLAUDE_CODE_DISABLE_*` keys the shipped file has carried since 2026-08-11, so a project
// initialised through the TS engine got a settings file the shell-initialised one did not. With the
// shell entry reduced to a shim this is the only writer, so the drift would have become permanent.
test("launch settings carrier: the inline template IS the shipped template byte-for-byte (single source + invariant)", () => {
  const shipped = fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "plugin", ".claude", "launch.settings.json"), "utf8");
  assert.equal(
    generateLaunchSettingsContent(),
    shipped,
    "src/init.ts's launch template must reproduce plugin/.claude/launch.settings.json byte-for-byte — edit BOTH or neither",
  );
});

test("profiles carrier: the inline template IS the shipped carrier byte-for-byte (single source + invariant)", () => {
  const shipped = fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "plugin", ".quay", "profiles.yml"), "utf8");
  assert.equal(
    generateProfilesContent("quay"),
    shipped,
    "src/init.ts's template must reproduce plugin/.quay/profiles.yml byte-for-byte for project `quay` — edit BOTH or neither"
  );
  assert.notEqual(
    generateProfilesContent("some-other-project"),
    shipped,
    "the template must be parameterised: a different project may not reuse quay's session names"
  );
});

// ── the HOST surface (2026-12-07 user-space decision, RECONCILED by AC-932 2026-12-14) ─────────────
// The quay MCP server is supplied ONCE at USER scope by the installed host plugin, and `quay init`
// NEVER re-declares it: no `command`/`args`, no `default_tools_approval_mode`. What it lays is
// `.agents/skills/` (the agy workspace FALLBACK, empty unless `--agents-skills`), `AGENTS.md` (the
// resident guide, single-sourced: byte-identical to `plugin/.codex/AGENTS.md`), and — CONDITIONALLY —
// a minimal `.codex/config.toml`:
//   arm A (a user-level quay MCP exists) ⇒ NO project file at all;
//   arm B (no user-level quay MCP)      ⇒ the file, carrying ONLY `mcp.projectAllowedKeys` from
//                                          `plugin/hosts.json` (a project-relative `cwd`) and never a
//                                          `command`/`args` pair.
// Both arms are driven through a fixture HOME / CODEX_HOME, so the reading is the SAME on every
// machine (an ambient developer config cannot decide which arm runs).

const HOSTS_JSON = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "plugin", "hosts.json"), "utf8"));
const CODEX_PROJECT_ALLOWED_KEYS = HOSTS_JSON.hosts.codex.mcp.projectAllowedKeys;

/** A fixture HOME whose user-level Codex config ENABLES the quay plugin — arm A's input. */
function codexHomeWithUserLevelQuay(tag) {
  const home = makeTmpDir(`quay-init-codex-a-${tag}-`);
  const codexHome = path.join(home, ".codex");
  fs.mkdirSync(codexHome, { recursive: true });
  fs.writeFileSync(
    path.join(codexHome, "config.toml"),
    ['[marketplaces.quay-local]', 'source = "/fixture/quay-marketplace"', '', '[plugins."quay@quay-local"]', "enabled = true", ""].join("\n"),
    "utf8"
  );
  return { HOME: home, CODEX_HOME: codexHome };
}

/** A fixture HOME with NO user-level quay MCP — arm B's input. */
function codexHomeWithoutUserLevelQuay(tag) {
  const home = makeTmpDir(`quay-init-codex-b-${tag}-`);
  const codexHome = path.join(home, ".codex");
  fs.mkdirSync(codexHome, { recursive: true });
  return { HOME: home, CODEX_HOME: codexHome };
}

/** Run `quay init` with an explicit HOME / CODEX_HOME (the arm's input). */
function runQuayWithHome(args, cwd, homeEnv) {
  return execFileSync("node", [quayBin, ...args], { encoding: "utf8", cwd, env: { ...process.env, ...homeEnv } });
}

/** The `key = value` assignments inside the `[mcp_servers.quay]` table (empty when the table is absent). */
function codexQuayTableKeys(text) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.trim() === "[mcp_servers.quay]");
  if (start === -1) return null;
  const keys = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\s*\[/.test(line)) break;
    const m = line.match(/^\s*([A-Za-z0-9_-]+)\s*=/);
    if (m) keys.push(m[1]);
  }
  return keys;
}

/** The host-doctor JSON report for `codex` against a workspace/home pair. */
function hostDoctorCodex(workspace, home) {
  const doctor = path.resolve(__dirname, "..", "..", "..", "plugin", "scripts", "host-doctor.ts");
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", doctor, "--json", "--workspace", workspace, "--home", home, "--host", "codex"],
    { encoding: "utf8", env: { ...process.env, HOME: home, CODEX_HOME: path.join(home, ".codex") }, timeout: 120_000 }
  );
  const report = JSON.parse(r.stdout);
  const host = report.hosts.find((h) => h.host === "codex");
  return Object.fromEntries(host.checks.map((c) => [c.name, c.state]));
}

test("AC-932 arm A: a user-level quay MCP ⇒ init writes NO project .codex/config.toml, and host-doctor's consumerProjectMcp passes", () => {
  const env = codexHomeWithUserLevelQuay("a");
  const dir = tmpDir("ac-932-arm-a");
  runQuayWithHome(["init"], dir, env);

  assert.ok(
    !fs.existsSync(path.join(dir, ".codex", "config.toml")),
    "with a user-level quay MCP the project must re-declare nothing — no .codex/config.toml"
  );
  const skills = path.join(dir, ".agents", "skills");
  assert.ok(fs.existsSync(skills) && fs.statSync(skills).isDirectory(), ".agents/skills must be a directory");
  const agents = path.join(dir, "AGENTS.md");
  assert.ok(fs.existsSync(agents) && fs.statSync(agents).isFile(), "AGENTS.md must be a file");
  const guide = fs.readFileSync(agents, "utf8");
  assert.match(guide, /supplied ONCE at user scope/, "AGENTS.md must say the MCP server is user-scoped");
  assert.match(guide, /\/quay-task-operator/, "AGENTS.md must carry agy's slash invocation syntax");
  assert.match(guide, /default_tools_approval_mode/, "AGENTS.md must say the approval key is deliberately absent");

  const states = hostDoctorCodex(dir, env.HOME);
  assert.equal(states["codex.consumerProjectMcp"], "passed", "no project file is the desired consumer state — an explicit pass");
});

test("AC-932 arm B: no user-level quay MCP ⇒ init lays a cwd-only .codex/config.toml with allowed keys only", () => {
  const env = codexHomeWithoutUserLevelQuay("b");
  const dir = tmpDir("ac-932-arm-b");
  runQuayWithHome(["init"], dir, env);

  const cfgPath = path.join(dir, ".codex", "config.toml");
  assert.ok(fs.existsSync(cfgPath) && fs.statSync(cfgPath).isFile(), ".codex/config.toml must be laid when the user level has no quay MCP");
  const text = fs.readFileSync(cfgPath, "utf8");

  const keys = codexQuayTableKeys(text);
  assert.ok(keys !== null, "the file must carry a [mcp_servers.quay] table");
  assert.ok(keys.length > 0, "the table must carry at least the cwd key");
  for (const k of keys) {
    assert.ok(CODEX_PROJECT_ALLOWED_KEYS.includes(k), `key ${k} is not in plugin/hosts.json mcp.projectAllowedKeys (${CODEX_PROJECT_ALLOWED_KEYS})`);
  }
  assert.ok(!/^\s*(command|args)\s*=/m.test(text), "⛔ the project config must NOT re-declare the server (command/args)");
  const cwd = text.match(/^\s*cwd\s*=\s*"([^"]*)"/m)?.[1];
  assert.ok(typeof cwd === "string" && cwd !== "", "cwd must be declared");
  assert.ok(path.isAbsolute(cwd) === false, "cwd must be project-relative, never an absolute host path");
  assert.ok(fs.statSync(path.resolve(dir, cwd)).isDirectory(), `cwd ${JSON.stringify(cwd)} must resolve to a directory from the project root`);

  const skills = path.join(dir, ".agents", "skills");
  assert.ok(fs.existsSync(skills) && fs.statSync(skills).isDirectory(), ".agents/skills must be a directory");
  const agents = path.join(dir, "AGENTS.md");
  assert.ok(fs.existsSync(agents) && fs.statSync(agents).isFile(), "AGENTS.md must be a file");

  const states = hostDoctorCodex(dir, env.HOME);
  assert.equal(states["codex.consumerProjectMcp"], "passed", "a cwd-only project table does not re-declare the server");
  assert.equal(states["codex.workspaceCwd"], "passed", "the declared cwd must resolve");
});

test("host surface: CLOSED_SET_ITEMS carries .codex/config.toml + AGENTS.md + .agents/skills", () => {
  for (const item of [".codex/config.toml", ".agents/skills", "AGENTS.md"]) {
    assert.ok(CLOSED_SET_ITEMS.includes(item), `CLOSED_SET_ITEMS must include ${item}`);
  }
});

test("host surface: --agents-skills writes symlinks; the default writes none", () => {
  const plain = tmpDir("agents-skills-off");
  runQuay(["init"], plain);
  assert.deepEqual(
    fs.readdirSync(path.join(plain, ".agents", "skills")),
    [],
    "default init must write no skills symlinks"
  );

  const flagged = tmpDir("agents-skills-on");
  runQuay(["init", "--agents-skills", "--plugin-root", path.resolve(__dirname, "..", "..", "..", "plugin")], flagged);
  const linked = fs.readdirSync(path.join(flagged, ".agents", "skills")).sort();
  assert.ok(linked.length > 0, "--agents-skills must create symlinks");
  assert.ok(linked.includes("quay-task-operator"), "the portable operator skill must be linked");
  for (const name of linked) {
    const p = path.join(flagged, ".agents", "skills", name);
    assert.ok(fs.lstatSync(p).isSymbolicLink(), `${name} must be a symlink, not a copy`);
    assert.ok(fs.existsSync(p), `${name} must resolve to a real skill directory`);
  }
});

test("host surface: --auto-commit-confirm commits the closed set (AGENTS.md + the cwd-only .codex/config.toml)", () => {
  // Arm B (no user-level quay MCP) so the conditional member is actually written and staged — the
  // auto-commit staging loop is DERIVED from CLOSED_SET_ITEMS, and this is the arm that proves it.
  const env = codexHomeWithoutUserLevelQuay("autocommit");
  const dir = tmpDir("host-autocommit");
  const g = (args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  g(["init", "-q", "-b", "main"]);
  g(["config", "user.name", "init-test"]);
  g(["config", "user.email", "init@example.com"]);
  let out;
  try {
    out = { stdout: runQuayWithHome(["init", "--root", dir, "--auto-commit-confirm"], dir, env), exitCode: 0 };
  } catch (err) {
    out = { stdout: err.stdout ?? "", stderr: err.stderr ?? "", exitCode: err.status ?? 1 };
  }
  assert.equal(out.exitCode, 0, out.stderr ?? out.stdout);
  const tracked = g(["ls-files"]).split("\n");
  assert.ok(tracked.includes("AGENTS.md"), "auto-commit must track AGENTS.md");
  assert.ok(tracked.includes(".codex/config.toml"), "the closed set stages the conditional Codex project config when it was laid");
});

test("codex AGENTS.md carrier: the inline template IS the shipped template byte-for-byte (single source + invariant)", () => {
  const shipped = fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "plugin", ".codex", "AGENTS.md"), "utf8");
  assert.equal(
    generateAgentsMd(),
    shipped,
    "src/init.ts's AGENTS.md template must reproduce plugin/.codex/AGENTS.md byte-for-byte — edit BOTH or neither"
  );
});

test("gap-launch-settings: quay-native init lays down the same launch.settings.json + profiles.yml", () => {
  const dir = tmpDir("launchsettings-native");
  const out = runNative(["init"], dir);
  assert.ok(out.includes("launch.settings.json"), "quay-native init should report the launch.settings.json scaffold");
  assert.ok(out.includes("profiles.yml"), "quay-native init should report the .quay/profiles.yml scaffold");

  const settingsPath = path.join(dir, ".claude", "launch.settings.json");
  assert.ok(fs.existsSync(settingsPath), "quay-native init should lay down .claude/launch.settings.json");
  const s = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  assert.equal(s.permissions?.defaultMode, "bypassPermissions");
  assert.ok(!("_launchSpec" in s), "_launchSpec must be gone from launch.settings.json (AC154)");

  const profilesPath = path.join(dir, ".quay", "profiles.yml");
  assert.ok(fs.existsSync(profilesPath), "quay-native init should lay down .quay/profiles.yml");
  assert.match(fs.readFileSync(profilesPath, "utf8"), /excludeDynamicSystemPromptSections: true/);
});

test("gap-launch-settings: quay init --dry-run does NOT write launch.settings.json", () => {
  const dir = tmpDir("launchsettings-dryrun");
  const out = runQuay(["init", "--dry-run"], dir);
  assert.ok(out.includes("launch.settings.json"), "dry-run should preview the launch.settings.json path");
  assert.ok(out.includes("profiles.yml"), "dry-run should preview the profiles.yml path");
  assert.ok(!fs.existsSync(path.join(dir, ".claude")), "dry-run must NOT write .claude/ dir");
  assert.ok(!fs.existsSync(path.join(dir, ".quay", "config.yml")), "dry-run must NOT write config");
  assert.ok(!fs.existsSync(path.join(dir, ".quay", "profiles.yml")), "dry-run must NOT write profiles.yml");
});

// AC-330 (rewritten): `--force` used to overwrite a stale `.claude/launch.settings.json`. With the
// overwrite mode gone, the lay-down is CREATE-IF-ABSENT — an existing file is the user's and init
// leaves it alone, exactly as it leaves every other key it does not own. The negative control is the
// half that survives: a FRESH init still lays down a correct file.
test("gap-launch-settings: init lays down a correct launch.settings.json and never clobbers an existing one", () => {
  const dir = tmpDir("launchsettings-force");
  runQuay(["init"], dir);
  const settingsPath = path.join(dir, ".claude", "launch.settings.json");

  const fresh = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  assert.equal(fresh.permissions?.defaultMode, "bypassPermissions", "a fresh init lays down bypassPermissions");
  assert.ok(!("_launchSpec" in fresh), "and carries no pre-AC154 _launchSpec");

  // A user's own (even stale-shaped) copy is NOT init's to overwrite.
  const staleRaw = JSON.stringify(
    { $schema: "https://json.schemastore.org/claude-code-settings.json", _launchSpec: { excludeDynamicSystemPromptSections: false } },
    null,
    2,
  );
  fs.writeFileSync(settingsPath, staleRaw, "utf8");

  runQuay(["init"], dir);
  assert.equal(fs.readFileSync(settingsPath, "utf8"), staleRaw, "an existing launch.settings.json is left byte-identical");
});

// ---------------------------------------------------------------------------
// gap-ac168-quay-init-contract-closed-set (2026-09-07).
// The CLI `quay init` laydown must be a SUBSET of the SPEC §6 closed set (the
// QUAY-INIT-CLOSED-SET:BEGIN/END marker block in
// orchestration/SPEC-plugin-lifecycle-single-bundle-2026-09-02.md). This is the
// machine-readable contract the AC-168 goal criterion reads: produced ⊆ allowed,
// else fail. The negative control proves the check can take false (delete one
// allowed line ⇒ red), so this is a measurement, not a恒真回显 (硬规则 4).
// ---------------------------------------------------------------------------

const SPEC_CLOSED_SET_PATH = path.join(__dirname, "../../..", "orchestration", "SPEC-plugin-lifecycle-single-bundle-2026-09-02.md");

function listFilesRecursive(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.push(path.relative(dir, full).split(path.sep).join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

function readClosedSet(specPath) {
  const raw = fs.readFileSync(specPath, "utf8");
  const lines = raw.split("\n");
  let inBlock = false;
  const allowed = [];
  for (const line of lines) {
    if (line === "QUAY-INIT-CLOSED-SET:BEGIN") { inBlock = true; continue; }
    if (line === "QUAY-INIT-CLOSED-SET:END") { inBlock = false; continue; }
    if (inBlock && line.startsWith("- ")) allowed.push(line.slice(2));
  }
  return allowed;
}

function computeOutsideClosedSet(produced, allowed) {
  return produced.filter((p) => !allowed.includes(p));
}

test("AC168-closed-set: CLI quay init laydown ⊆ SPEC §6 closed set", () => {
  const dir = tmpDir("ac168-closedset");
  runQuay(["init", "--root", dir], dir);

  // ⛔ `scripts/test.sh` is the FIXTURE the test itself seeded (see tmpDir) — the target's own file,
  // not something init laid down. Exclude it, and assert it is really there so the exclusion cannot
  // quietly become a no-op (硬规则 2: the predicate must be run against a known-true sample).
  const FIXTURE = "scripts/test.sh";
  assert.ok(fs.existsSync(path.join(dir, FIXTURE)), "fixture precondition: the seeded test command must exist");
  const produced = listFilesRecursive(dir).filter((p) => p !== FIXTURE);
  const allowed = readClosedSet(SPEC_CLOSED_SET_PATH);

  assert.ok(allowed.length > 0, "SPEC §6 closed-set block must be non-empty");
  const outside = computeOutsideClosedSet(produced, allowed);
  assert.deepEqual(outside, [], `quay init produced files outside the closed set: ${outside.join(", ")}`);
});

test("AC168-closed-set negative control: removing .quay/config.yml from the block makes the check fail", () => {
  // The check must be able to take false — feed it a closed set missing one
  // load-bearing member and assert the produced file is flagged. (Equiv. of the
  // manual "delete .quay/config.yml from the block ⇒ red" negative control.)
  const allowed = readClosedSet(SPEC_CLOSED_SET_PATH).filter((p) => p !== ".quay/config.yml");
  const outside = computeOutsideClosedSet([".quay/config.yml"], allowed);
  assert.deepEqual(outside, [".quay/config.yml"], "a produced file missing from the block must be flagged");
});

// ---------------------------------------------------------------------------
// Branch model provisioning (gap-fan-in-merge-target-hardcoded-develop-blocks-third-party-landing)
// `quay init` now ESTABLISHES the landing baseline `develop` the fan-in/anti-drift path reads,
// instead of assuming it. These three tests pin the REGRESSION arm: init on a directory that is
// not a git repo, and on a repo that already carries quay's own topology, must behave exactly as
// before. (The positive/adoption arm lives in branch-model.test.mjs.)
// ---------------------------------------------------------------------------

test("branch model: a NON-git directory still initializes (provisioning is skipped, never fatal)", () => {
  const dir = tmpDir("bm-nogit");
  const r = runQuayAllowFail(["init", "--root", dir], dir);
  assert.equal(r.exitCode, 0, r.stderr);
  assert.equal(fs.existsSync(path.join(dir, ".quay", "config.yml")), true, "a plain dir is a first-class target");
});

test("branch model: a repo whose `develop` continues its default branch is untouched (逐字不变)", () => {
  const dir = tmpDir("bm-quay-shape");
  const g = (args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  g(["init", "-q", "-b", "main"]);
  g(["config", "user.name", "init-test"]);
  g(["config", "user.email", "init@example.com"]);
  fs.writeFileSync(path.join(dir, "a.txt"), "1\n");
  g(["add", "-A"]);
  g(["commit", "-q", "-m", "base"]);
  g(["branch", "develop"]);
  g(["branch", "author"]);
  const before = { develop: g(["rev-parse", "develop"]), author: g(["rev-parse", "author"]), main: g(["rev-parse", "main"]) };

  const r = runQuayAllowFail(["init", "--root", dir], dir);
  assert.equal(r.exitCode, 0, r.stderr);
  assert.match(r.stdout, /\[REUSED\] landing-baseline -> develop/);
  assert.equal(g(["rev-parse", "develop"]), before.develop);
  assert.equal(g(["rev-parse", "author"]), before.author);
  assert.equal(g(["rev-parse", "main"]), before.main);
});

test("branch model: --dry-run reports the plan and mutates no ref", () => {
  const dir = tmpDir("bm-dryrun");
  const r = runQuayAllowFail(["init", "--dry-run", "--root", dir], dir);
  assert.equal(r.exitCode, 0, r.stderr);
  assert.match(r.stdout, /branch model/);
  assert.equal(fs.existsSync(path.join(dir, ".quay", "config.yml")), false, "dry run writes nothing");
});

// ---------------------------------------------------------------------------
// gap-quay-init-native-reconcile / AC1 — the THREE-STATE classification.
//
// `configExists` was `fs.existsSync`: "there is a file here" answering a
// different question ("is there a config I must not clobber"). A file that
// exists but cannot be PARSED fell into the same branch as a valid one, so the
// operator was told "already exists, use --force" — a true statement about a
// name conflict, and a false one about their actual problem (硬规则 3b).
// ---------------------------------------------------------------------------

const BROKEN_YAML = "providers: [unclosed\n  bad: : :\n";

test("AC1 classifyConfig unit: absent / valid / corrupt (malformed YAML) are three distinct states", () => {
  const dir = tmpDir("ac1-classify");

  const absent = classifyConfig(path.join(dir, ".quay", "config.yml"));
  assert.equal(absent.state, "absent", "no file ⇒ absent");

  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, "providers:\n  native:\n    enabled: true\nloop:\n  board: native\n");
  const valid = classifyConfig(cfgPath);
  assert.equal(valid.state, "valid", "a parseable mapping ⇒ valid");
  assert.equal(valid.config?.providers?.native?.enabled, true, "valid carries the parsed document");

  fs.writeFileSync(cfgPath, BROKEN_YAML);
  const corrupt = classifyConfig(cfgPath);
  assert.equal(corrupt.state, "corrupt", "an unparseable file is its OWN state, not 'absent' and not 'valid'");
  assert.ok((corrupt.reason ?? "").length > 0, "the corrupt state must carry the real cause, not a generic message");

  // A top-level scalar/list parses fine as YAML but no consumer can read it as a config map.
  fs.writeFileSync(cfgPath, "- just\n- a list\n");
  assert.equal(classifyConfig(cfgPath).state, "corrupt", "a list-valued document is corrupt, not valid");
});

// AC-330 (unified with the sibling rebuild semantics): a malformed config used to be a flat REFUSAL
// that named `--reconcile` as the only way out. With the selectors gone that would be a dead end —
// no flag could ask for the repair — so the STATE now decides: an unreadable config is rebuilt from
// this version's defaults. What the old test actually protected survives verbatim: the operator is
// told the parser's REAL reason, never a name conflict, and the broken bytes are preserved rather
// than discarded.
test("AC1 corrupt: an unparseable .quay/config.yml is BACKED UP and REBUILT — exit 0, never a name conflict", () => {
  const dir = tmpDir("ac1-corrupt");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.writeFileSync(cfgPath, BROKEN_YAML);

  // spawnSync (not runQuayAllowFail) so BOTH streams are captured — the lost-project-values warning
  // goes to stderr, and execFileSync only carries stderr on a NON-zero exit.
  const out = spawnSync("node", [quayBin, "init", "--root", dir], { encoding: "utf8", cwd: dir });
  const both = out.stdout + out.stderr;
  // GOAL-029 / 人 2026-10-07: the file's STATE decides. Corrupt ⇒ salvage-by-rebuild, not refusal.
  assert.equal(out.status, 0, `an unparseable config is salvaged, not refused:\n${both}`);
  // ⛔ Pin the OLD refusal phrase verbatim, not the bare words "already exists": the rebuild path's
  // own install-steps advisory legitimately says "cannot tell whether a user-scope quay@quay install
  // already exists" (when ~/.claude/plugins/installed_plugins.json is unreadable — the CI runner's
  // scratch HOME), which is a name-conflict claim about a DIFFERENT object and must not red this test.
  assert.ok(
    !/already exists, use --force/.test(both),
    `must NOT claim a name conflict — that sends the operator after a problem that does not exist:\n${both}`
  );
  // …while the REAL cause is still voiced (硬规则 3b): the parser's own message, not "already exists".
  assert.match(both, /could not be read as a config/, "the message names what actually happened");
  assert.match(both, /YAML parse failed/, "the parser's own reason is relayed verbatim");

  // The unreadable bytes are preserved byte-identical beside the new file — "unparseable" is not
  // "worthless" (the backup is what makes the rebuild non-destructive).
  const backups = fs.readdirSync(path.join(dir, ".quay")).filter((f) => f.startsWith("config.yml.corrupt-"));
  assert.equal(backups.length, 1, `exactly one backup of the unreadable file (got: [${backups.join(", ")}])`);
  assert.equal(
    fs.readFileSync(path.join(dir, ".quay", backups[0]), "utf8"),
    BROKEN_YAML,
    "the backup is byte-identical"
  );
  assert.ok(out.stdout.includes(backups[0]), `the report names the backup path it wrote:\n${out.stdout}`);

  // The rebuild's REAL COST is voiced, never silent: the new config does not carry the old project's
  // values, so the operator must be told to re-apply them from the backup.
  assert.match(out.stderr, /project values/, `the lost-project-values warning must be printed:\n${out.stderr}`);

  // The rebuilt config is a VALID config for this version (same template as a fresh install).
  const rebuilt = YAML.parse(fs.readFileSync(cfgPath, "utf8"));
  assert.equal(rebuilt?.loop?.fork_baseline, "develop", "the rebuilt config carries this version's defaults");
  const v = runQuay(["config", "validate", "--root", dir], dir);
  assert.ok(!v.includes("error:"), `the rebuilt config passes the official validator:\n${v}`);
});

// ── The corrupt state's REBUILD contract (GOAL-029; AC-329's corrected corrupt step) ───────────────
// Plain `quay init` on an unparseable config: back the bytes up, regenerate from this version's
// defaults, validate the rebuilt body, write atomically, exit 0. The remaining fine points the
// sibling task (gap-init-surface-unified…) explicitly left here: the `rebuilt` outcome token, the
// lost-project-values warning, no-overwrite within one second, and non-zero when the rebuilt body
// itself fails validation.

test("REBUILD ④: re-running init on the rebuilt config is idempotent (byte-identical, no new backup)", () => {
  const dir = tmpDir("rebuild-idempotent");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.writeFileSync(cfgPath, BROKEN_YAML);

  const r1 = runQuayAllowFail(["init", "--root", dir], dir);
  assert.equal(r1.exitCode, 0, r1.stdout + r1.stderr);
  const after1 = fs.readFileSync(cfgPath, "utf8");

  const r2 = runQuayAllowFail(["init", "--root", dir], dir);
  assert.equal(r2.exitCode, 0, r2.stdout + r2.stderr);
  assert.equal(fs.readFileSync(cfgPath, "utf8"), after1, "a second run must not rewrite the rebuilt config");
  assert.doesNotMatch(r2.stdout, /rebuilt from this version's defaults/, "…and it is an UPGRADE now, not a rebuild");

  const backups = fs.readdirSync(path.join(dir, ".quay")).filter((f) => f.startsWith("config.yml.corrupt-"));
  assert.equal(backups.length, 1, "the second run adds no backup (nothing was corrupt this time)");
});

test("REBUILD ②: --dry-run over a corrupt config reports the backup+rebuild plan and writes NOTHING", () => {
  const dir = tmpDir("rebuild-dryrun");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.writeFileSync(cfgPath, BROKEN_YAML);

  const out = runQuayAllowFail(["init", "--root", dir, "--dry-run"], dir);
  assert.equal(out.exitCode, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /Would back up the unreadable \.quay\/config\.yml to: .*config\.yml\.corrupt-/, `a dry run must report the backup it would write:\n${out.stdout}`);
  assert.match(out.stdout, /Would rebuild it from this version's defaults/, "…and the rebuild, with its cost stated");
  assert.match(out.stdout, /Dry run — nothing written/, "and it says nothing was written");

  assert.equal(fs.readFileSync(cfgPath, "utf8"), BROKEN_YAML, "the corrupt file is untouched");
  const backups = fs.readdirSync(path.join(dir, ".quay")).filter((f) => f.startsWith("config.yml.corrupt-"));
  assert.equal(backups.length, 0, `a dry run must not write a backup (got: [${backups.join(", ")}])`);
  // "writes NOTHING" is about every file the real run would lay down, not just the config.
  assert.equal(fs.existsSync(path.join(dir, "tasks")), false, "a dry run must not create tasks/");
  assert.equal(fs.existsSync(path.join(dir, ".quay", "profiles.yml")), false, "a dry run must not create profiles.yml");
  assert.equal(fs.existsSync(path.join(dir, ".claude", "launch.settings.json")), false, "a dry run must not create launch.settings.json");
});

// AC③① — BOTH unparseable shapes the criterion uses (a duplicated map key and an unclosed flow
// bracket) must take the same salvage path: exit 0, a byte-identical backup, a config that passes the
// official validator, and a report naming the backup plus the rebuild's cost.
for (const [kind, corrupt] of [
  ["unclosed-bracket", "providers: [unclosed\n  bad: : :\n"],
  ["duplicate-key", 'loop:\n  gates:\n    - acceptance\n  gates: duplicate-makes-this-unparseable\nproviders: [unclosed\n'],
]) {
  test(`REBUILD ① (${kind}): exit 0, byte-identical backup, rebuilt config validates, report names the backup + the cost`, () => {
    const dir = tmpDir(`rebuild-kind-${kind}`);
    fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
    const cfgPath = path.join(dir, ".quay", "config.yml");
    fs.writeFileSync(cfgPath, corrupt);

    const out = spawnSync("node", [quayBin, "init", "--root", dir], { encoding: "utf8", cwd: dir });
    assert.equal(out.status, 0, `${kind}: an unparseable config is rebuilt:\n${out.stdout}${out.stderr}`);

    const backups = fs.readdirSync(path.join(dir, ".quay")).filter((f) => f.startsWith("config.yml.corrupt-"));
    assert.equal(backups.length, 1, `${kind}: exactly one backup (got: [${backups.join(", ")}])`);
    assert.equal(fs.readFileSync(path.join(dir, ".quay", backups[0]), "utf8"), corrupt, `${kind}: backup is byte-identical`);
    assert.ok(out.stdout.includes(backups[0]), `${kind}: the report names the backup path`);

    const v = runQuay(["config", "validate", "--root", dir], dir);
    assert.ok(!v.includes("error:"), `${kind}: the rebuilt config passes the official validator:\n${v}`);
  });
}

test("REBUILD ③ (unit): corruptBackupPathFor never hands back a taken name — same-second rebuilds do not overwrite", () => {
  const dir = tmpDir("rebuild-backuppath");
  const cfg = path.join(dir, ".quay", "config.yml");
  fs.mkdirSync(path.dirname(cfg), { recursive: true });
  fs.writeFileSync(cfg, "x");

  const stamp = 1_700_000_000; // a FIXED stamp: the collision arm is otherwise unreachable by construction
  const first = corruptBackupPathFor(cfg, stamp);
  assert.equal(first, `${cfg}.corrupt-${stamp}`, "the first backup uses the plain stamp");
  fs.writeFileSync(first, "first");

  const second = corruptBackupPathFor(cfg, stamp);
  assert.notEqual(second, first, "the second call must not return the name already on disk");
  fs.writeFileSync(second, "second");
  const third = corruptBackupPathFor(cfg, stamp);
  assert.notEqual(third, first);
  assert.notEqual(third, second);

  assert.equal(fs.readFileSync(first, "utf8"), "first", "the FIRST backup is untouched (the whole point)");
  assert.equal(fs.readFileSync(second, "utf8"), "second");
});

test("REBUILD ③ (integration): two rebuilds back-to-back keep BOTH backups", () => {
  const dir = tmpDir("rebuild-twice");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  const corrupt1 = "providers: [unclosed\n  bad: : :\n";
  const corrupt2 = "loop:\n  gates:\n    - acceptance\n  gates: duplicate-makes-this-unparseable\n";

  fs.writeFileSync(cfgPath, corrupt1);
  const r1 = runQuayAllowFail(["init", "--root", dir], dir);
  assert.equal(r1.exitCode, 0, r1.stdout + r1.stderr);
  fs.writeFileSync(cfgPath, corrupt2);
  const r2 = runQuayAllowFail(["init", "--root", dir], dir);
  assert.equal(r2.exitCode, 0, r2.stdout + r2.stderr);

  const backups = fs.readdirSync(path.join(dir, ".quay")).filter((f) => f.startsWith("config.yml.corrupt-")).sort();
  assert.equal(backups.length, 2, `both rebuilds left their own backup (got: [${backups.join(", ")}])`);
  const texts = backups.map((b) => fs.readFileSync(path.join(dir, ".quay", b), "utf8"));
  assert.ok(texts.includes(corrupt1), "the FIRST unreadable file's bytes survive (it was not overwritten)");
  assert.ok(texts.includes(corrupt2), "and the second one's do too");
});

test("REBUILD ⑤ (regression): a PARSEABLE config whose loop.gates names an unknown gate still FAILS — non-zero, byte-identical, names the value", () => {
  const dir = tmpDir("rebuild-badgate");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  const bad = [
    "providers:",
    "  native:",
    "    enabled: true",
    '    path: "/nonexistent/cache/quay/quay/0.10.0/vendor/quay-native"',
    '    tasks_dir: "./tasks"',
    '    mcp_entry: ["node", "/nonexistent/x.js", "mcp"]',
    "loop:",
    `  repo_root: ${dir}`,
    "  test_command: node --test",
    `  worktree_root: ${dir}-wt`,
    "  gates: no-such-gate-zz",
    "",
  ].join("\n");
  fs.writeFileSync(cfgPath, bad);

  const out = runQuayAllowFail(["init", "--root", dir], dir);
  assert.equal(out.exitCode, 1, `an unresolvable loop.gates must fail the upgrade:\n${out.stdout}${out.stderr}`);
  assert.match(out.stderr, /no-such-gate-zz/, "the refusal must NAME the incompatible user value");
  assert.equal(fs.readFileSync(cfgPath, "utf8"), bad, "a failed upgrade leaves the config byte-identical");
  const backups = fs.readdirSync(path.join(dir, ".quay")).filter((f) => f.startsWith("config.yml.corrupt-"));
  assert.equal(backups.length, 0, "a parseable-but-incompatible config is NOT corrupt — no backup is made");
});

test("REBUILD: a rebuilt body that ITSELF fails validation writes nothing and keeps the corrupt original + backup", async () => {
  // Reach the `rebuild-invalid` arm through the state it exists for: the rebuilt config omits the
  // native binding (the upgrade engine drops the retired path/mcp_entry), so if NO plugin root can be
  // resolved the validator reports NATIVE_PROVIDER_UNRESOLVABLE. `pluginRoot: ""` is the falsy seam
  // for exactly that state — the CLI maps an unset CLAUDE_PLUGIN_ROOT to `null`, which Core then
  // self-resolves, so this branch is otherwise only reachable where the plugin root is genuinely
  // missing (a bare checkout). A direct runInit call is the honest way to pin it.
  const { runInit } = await import("../src/init.ts");
  const dir = tmpDir("rebuild-invalid");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.writeFileSync(cfgPath, BROKEN_YAML);

  // ⛔ No `force`: AC-330 removed the selector from `InitOptions` — the state of the target is what
  // decides, and an unparseable config is rebuilt either way.
  const res = runInit({ root: dir, dryRun: false, pluginRoot: "" });
  assert.equal(res.outcome, "rebuild-invalid", "an invalid rebuilt body gets its own outcome, not 'rebuilt'/'written'");
  assert.ok((res.rebuildIssues ?? []).length > 0, "the failure names the offending field(s)");
  assert.ok(
    (res.rebuildIssues ?? []).some((i) => i.field.startsWith("providers")),
    `the unresolvable native provider is the named cause:\n${JSON.stringify(res.rebuildIssues)}`
  );
  assert.equal(fs.readFileSync(cfgPath, "utf8"), BROKEN_YAML, "the corrupt original is left in place");
  assert.ok(res.corruptBackupPath, "the backup path is still reported");
  assert.equal(
    fs.existsSync(res.corruptBackupPath),
    false,
    "nothing was written at all — not even the backup (the corrupt file itself is still there)"
  );
});

// AC-330: `--dry-run` on an unreadable config must PREVIEW the rebuild without touching anything —
// no rewrite, and no backup file either (a dry run writes nothing at all).
test("AC-330: --dry-run on an unreadable config previews the rebuild and writes nothing", () => {
  const dir = tmpDir("ac330-corrupt-dryrun");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".quay", "config.yml"), BROKEN_YAML);

  const out = runQuay(["init", "--dry-run", "--root", dir], dir);
  assert.match(out, /Dry run — nothing written to disk/, "the preview says so");
  assert.match(out, /loop:/, "and prints the config it would write");
  assert.equal(fs.readFileSync(path.join(dir, ".quay", "config.yml"), "utf8"), BROKEN_YAML, "the broken file is untouched");
  assert.deepEqual(
    fs.readdirSync(path.join(dir, ".quay")).filter((f) => f.startsWith("config.yml.corrupt-")),
    [],
    "a dry run creates no backup either",
  );
});

// ⛔ The quay-native arm of this test CANNOT assert the NEW behaviour in a git worktree, and that is
// a property of the worktree layout rather than of the change: `packages/quay-native/bin/quay-native.ts`
// reaches the shared logic through the bare specifier `quay/init`, which resolves through
// `node_modules/quay` → `../packages/quay`. A task worktree's `node_modules` is a symlink to the MAIN
// checkout's, so that specifier lands on the main checkout's `src/init.ts` — i.e. on whatever the main
// checkout has, not on the file under test here (verified: `require.resolve("quay/init")` from this
// worktree returns `/home/yale/work/quay/packages/quay/src/init.ts`). A test asserting the NEW native
// behavior would therefore be red for the whole life of any task branch and green only after the
// change is already on the main checkout — a check that cannot fail when it matters.
// What IS asserted here instead is the half that is a fact on this branch: quay-native's own handler
// carries the same outcome vocabulary as Core, because both call the SAME `runInit` — and, since
// AC-330, the same retired-option guard, so the two CLIs cannot disagree about what init accepts.
test("AC1 corrupt: quay-native's init handler shares Core's outcome vocabulary and retired-option guard", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "..", "quay-native", "bin", "quay-native.ts"), "utf8");
  assert.match(src, /result\.outcome === "reconciled"/, "…handles the upgrade outcomes");
  assert.match(src, /KNOWN_INIT_FLAGS/, "…and checks argv against the same retired-option allowlist");
  assert.ok(!src.includes("initFlags.force"), "the overwrite mode is gone from its flag reading");
  assert.ok(!src.includes("initFlags.reconcile"), "so is the reconcile selector");
});

// ---------------------------------------------------------------------------
// gap-quay-init-native-reconcile / AC2 — reconcile to the current version's
// defaults, replacing "skip or clobber".
//
// Regression fixture: the exact historical defect (quay-fleet, 2026-09-18) —
// a config initialized BEFORE `fork_baseline`/`merge_target` entered the
// fresh-install template. Re-running /quay:init left the file's mtime
// unchanged, forever.
// ---------------------------------------------------------------------------

const LEGACY_CONFIG = [
  "# a user's own comment that a YAML re-dump would destroy",
  "providers:",
  "  native:",
  "    enabled: true",
  "    path: \"./node_modules/quay-native\"",
  "    tasks_dir: \"./tasks\"",
  "loop:",
  "  board: \"native\"",
  "  gates: []",
  "  # the project's own tuning, which must survive verbatim",
  "  concurrency_bands: [1, 3]",
  "  my_project_key: keep-me",
  "",
].join("\n");

test("AC2 reconcile: a legacy config missing the version defaults gets them — everything else untouched", () => {
  const dir = tmpDir("ac2-reconcile");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.writeFileSync(cfgPath, LEGACY_CONFIG);

  const out = runQuay(["init", "--root", dir], dir);
  assert.match(out, /upgraded to this version's defaults/, `the run reports an upgrade:\n${out}`);
  assert.match(out, /filled loop\.fork_baseline/, "the report names the key it filled");

  const after = fs.readFileSync(cfgPath, "utf8");
  const doc = YAML.parse(after);
  // The regression itself: the key that entered the template three days after this project's init.
  assert.equal(doc.loop.fork_baseline, "develop", "fork_baseline is filled from the version default");
  // ⛔ merge_target is NOT filled, and that is the designed behavior — not an omission. The version
  // does not require it: `plugin/test/quay-init.test.mjs` has an executable invariant that the loop
  // writer must NOT emit it (the audited zero-consumer key, deleted from the writer face), and
  // serve-render.ts falls back to `fork_baseline` for the dashboard. This task's AC2 named both keys
  // because the quay-fleet SYMPTOM involved both; the constraint wins (see the DoD evidence section).
  assert.equal(doc.loop.merge_target, undefined, "merge_target is deliberately NOT written (zero-consumer key)");
  // Preservation — the whole reason this is a diff and not a re-dump.
  assert.equal(doc.loop.my_project_key, "keep-me", "an unknown user key survives");
  assert.deepEqual(doc.loop.concurrency_bands, [1, 3], "a user-tuned list survives with its order intact");
  assert.equal(doc.loop.board, "native", "a pre-existing key keeps its user value");
  assert.match(after, /^# a user's own comment that a YAML re-dump would destroy$/m, "comments survive (a YAML round-trip would drop them)");
  assert.match(after, /^  # the project's own tuning, which must survive verbatim$/m, "inline comments inside the edited block survive too");

  // GOAL-029 (人 2026-10-07) INVERTS the serve reading this block used to pin. The old contract was
  // "reconcile fills serve.host/port from SERVE_VERSION_DEFAULTS"; the ruling is 「serve 默认值（等于
  // 回退值）不写进配置」 — a version-level default whose value EQUALS the code fallback says nothing,
  // so the upgrade must NOT write it. The fixture predates the key: the strong reading is now that
  // `serve:` stays ABSENT (nothing to say) and no `host:`/`port:` line appears.
  assert.doesNotMatch(out, /filled serve\./, `the upgrade must NOT write a fallback-equal serve default:\n${out}`);
  assert.equal(doc.serve, undefined, "serve: is not created when every default equals the code fallback");
  assert.doesNotMatch(after, /^\s*(host|port):/m, "no serve.host/serve.port line is written");
  // …and the fallback constant is still the ONE definition of what an absent serve means.
  assert.equal(typeof SERVE_BINDING_FALLBACK.host, "string", "the resolver's fallback stays the single definition");
});

test("AC2 reconcile: a config already current is NOT rewritten (no gratuitous rewrite)", () => {
  const dir = tmpDir("ac2-idempotent");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");

  // ⛔ TWO runs before the byte pin (GOAL-029 single engine): run 1 is the fresh write, which the
  // CLI template still births with the retired native `path`/`mcp_entry` (a follow-up task folds the
  // fresh install onto the same pipeline), so the FIRST upgrade is what reaches the fixpoint. The
  // "already current" contract is about the second upgrade onward.
  runQuay(["init", "--root", dir], dir); // fresh write
  runQuay(["init", "--root", dir], dir); // upgrade → the current config
  const first = fs.readFileSync(cfgPath, "utf8");
  const firstMtime = fs.statSync(cfgPath).mtimeMs;

  const start = Date.now();
  while (Date.now() - start < 50) { /* let mtime be able to differ */ }

  const out = runQuay(["init", "--root", dir], dir);
  assert.match(out, /already current/, `the second UPGRADE run reports a no-op:\n${out}`);
  assert.equal(fs.readFileSync(cfgPath, "utf8"), first, "content is byte-identical");
  assert.equal(fs.statSync(cfgPath).mtimeMs, firstMtime, "and the file was not written at all (mtime unchanged)");
});

// ⛔ The OLD contract this pinned ("a bare init still refuses an existing config — reconcile is
// opt-in") is REPLACED by GOAL-029: a bare `quay init` IS the upgrade path. The negative control is
// now its mirror — the bare form must reach the SAME engine as `--reconcile`, i.e. it must FILL the
// absent version-level defaults and rewrite the file. (The value preserved is that a bare init is
// not a silent no-op, not that it refuses.)
test("AC2 negative control: WITHOUT --reconcile a bare init STILL upgrades an existing config", () => {
  const dir = tmpDir("ac2-nocontrol");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.writeFileSync(cfgPath, LEGACY_CONFIG);

  const out = runQuayAllowFail(["init", "--root", dir], dir);
  assert.equal(out.exitCode, 0, `a bare init must upgrade an existing config:\n${out.stderr}`);
  const after = fs.readFileSync(cfgPath, "utf8");
  assert.notEqual(after, LEGACY_CONFIG, "and it must actually write the upgrade");
  const doc = YAML.parse(after);
  assert.equal(doc.loop.fork_baseline, "develop", "the bare form fills the same version defaults as --reconcile");
  assert.equal(doc.loop.my_project_key, "keep-me", "and preserves the user's own keys");
});

test("AC2 reconcile: a value this version considers incompatible is migrated through the declared table", () => {
  const dir = tmpDir("ac2-migrate");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.writeFileSync(cfgPath, "loop:\n  board: \"native\"\n  merge_target: integration\n");

  const out = runQuay(["init", "--root", dir], dir);
  assert.match(out, /migrated loop\.merge_target: integration -> develop/, `the migration is reported:\n${out}`);
  const doc = YAML.parse(fs.readFileSync(cfgPath, "utf8"));
  assert.equal(doc.loop.merge_target, "develop", "the retired-branch value is rewritten");
  assert.equal(doc.loop.fork_baseline, "develop", "and the fill still happens in the same pass");
});

test("AC2 reconcile unit: reconcileConfigContent edits in place — only the keys it sets appear", () => {
  const { content, report } = reconcileConfigContent("loop:\n  board: \"native\"\n");
  // `board` is supplied BY THE INPUT, so it is the one table key the fill must NOT report — a
  // reconcile that "filled" a key the config already carries would be the gratuitous rewrite this
  // function's contract forbids.
  assert.deepEqual(
    report.added.sort(),
    Object.keys(LOOP_VERSION_DEFAULTS).filter((k) => k !== "board").sort(),
    "every schema key ABSENT from the input is filled, and only those",
  );
  assert.equal(report.unchanged, false, "a fill is a change");
  // The schema is the version's REQUIREMENT list, and it is deliberately short: a key this version
  // does not require must not be silently introduced by a reconcile (that is how a dead key comes
  // back). Pinning it here means widening the schema is an explicit, reviewable edit.
  // 2026-09-24 (gap-fan-in-delta-classify-declared-doc-surfaces): widened by ONE entry —
  // `doc_surfaces`, the doc/code declaration the mechanical fan-in reads. It is a version-level
  // constant (the surfaces quay itself writes; a project extends the list), and it must reach
  // EXISTING configs through this comment-preserving reconcile rather than through
  // `ensureLoopConfig`'s whole-document re-serialisation (which drops the user's comments).
  // 2026-10-06 (gap-fresh-quay-init-config-fails-validate-on-loop-board-and-gates-that-init-never-
  // writes): widened by TWO — `board`/`gates`, the loop driver's required provider + gate. They are
  // the reason an upgrade had to reach existing configs: the validator demands them and
  // `readLoopParams` FAIL-CLOSES without them, so a 0.16.0 project could never become valid by
  // re-running init. The alternative branch (drop the requirement from the validator) was rejected
  // because BOTH keys have real readers — see the task's AC1 evidence.
  assert.deepEqual(Object.keys(LOOP_VERSION_DEFAULTS), ["board", "gates", "fork_baseline", "doc_surfaces"], "the version-required loop keys, today");
  const doc = YAML.parse(content);
  assert.equal(doc.loop.board, "native", "the pre-existing key is preserved");
  // deepEqual (not equal): a default may be a STRUCTURE (`doc_surfaces` is a list), and a reference
  // comparison would call a correctly-filled list unfilled.
  for (const k of Object.keys(LOOP_VERSION_DEFAULTS)) assert.deepEqual(doc.loop[k], LOOP_VERSION_DEFAULTS[k], `loop.${k} filled`);

  // Falsifier for the "no gratuitous rewrite" arm: the same document, once current, reports unchanged.
  const again = reconcileConfigContent(content);
  assert.equal(again.report.unchanged, true, "reconciling an already-current document reports unchanged");
  assert.equal(again.content, content, "and produces the identical bytes");
});

// ---------------------------------------------------------------------------
// gap-config-validate-requires-mcp-entry-contradicts-native-default-resolver
// AC1 — the round trip: an old config is migrated, and validate passes; a fresh
//       `quay init` output validates.
// AC5 — verify-provider-runtime-existence is no longer vacuous for the omitted
//       native binding (it verifies the plugin-root runtime, and fails when the
//       file is gone; an unresolvable plugin root is its own NOT-EVALUATED state).
// ---------------------------------------------------------------------------

const PLUGIN_ROOT = path.join(__dirname, "..", "..", "..", "plugin");

/** A git-initialised temp workspace (quay-init.sh's branch-model path needs a repo). */
function initWorkspace(tag) {
  const ws = tmpDir(tag);
  execFileSync("git", ["init", "-q"], { cwd: ws });
  execFileSync(
    "git",
    ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"],
    { cwd: ws },
  );
  return ws;
}

/** A unique DISK-backed dir (quay-init.sh's validate_worktree_root rejects tmpfs), tracked by the
 *  after() carrier below. Unique-by-construction (pid + time + random) rather than the shared
 *  helper's mkdtemp, whose root may be tmpfs. */
const _wtRoots = [];
function uniqueDiskDir(tag) {
  const base = fs.existsSync("/var/tmp") ? "/var/tmp" : os.tmpdir();
  const dir = path.join(base, `qiwt-${tag}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(dir, { recursive: true });
  _wtRoots.push(dir);
  return dir;
}
const diskWorktreeRoot = (tag) => uniqueDiskDir(`wt-${tag}`);

/** The real `quay-init.sh --loop` invocation, with this worktree's plugin as the plugin root. */
function runQuayInit(ws, { pluginRoot = PLUGIN_ROOT } = {}) {
  return spawnSync(
    "bash",
    [
      path.join(pluginRoot, "scripts", "quay-init.sh"),
      "--loop",
      "--root", ws,
      "--project", "proj",
      "--tmux-session", `p-${path.basename(ws).slice(-10)}-0:0.0`,
      "--repo-root", ws,
      "--worktree-root", diskWorktreeRoot("init"),
      "--test-command", "npm test",
    ],
    { cwd: ws, encoding: "utf8", env: { ...process.env, CLAUDE_PLUGIN_ROOT: pluginRoot } },
  );
}

test("AC1: the migration deletes the native path/mcp_entry LINES and keeps every other byte (comments included)", () => {
  const ws = initWorkspace("ac1-migrate-unit");
  try {
    const pluginVendor = path.join(PLUGIN_ROOT, "vendor", "quay-native");
    const oldConfig =
      "# my project's config — this comment must survive the migration\n" +
      "providers:\n" +
      "  native:\n" +
      "    enabled: true\n" +
      `    path: "${pluginVendor}"\n` +
      "    mcp_entry:\n" +
      "    - node\n" +
      `    - ${path.join(pluginVendor, "dist", "quay-native.js")}\n` +
      "    - mcp\n" +
      "    env:\n" +
      '      QUAY_NATIVE_TASKS_DIR: "./tasks"\n' +
      "  # a comment inside the providers block must also survive\n" +
      "loop:\n" +
      "  board: native\n" +
      "  gates: [acceptance]\n";
    fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
    const cfg = path.join(ws, ".quay", "config.yml");
    fs.writeFileSync(cfg, oldConfig);

    migrateStaleMcpEntry({
      cfgPath: cfg,
      installProvider: pluginVendor,
      installRuntime: path.join(pluginVendor, "dist", "quay-native.js"),
      installCore: path.join(PLUGIN_ROOT, "vendor", "quay", "dist", "quay.js"),
      wsRoot: ws,
      dryRun: false,
      backupTs: "test",
    });

    const after = fs.readFileSync(cfg, "utf8");
    assert.doesNotMatch(after, /^\s*path:/m, "the native path line is gone");
    assert.doesNotMatch(after, /^\s*mcp_entry:/m, "the native mcp_entry line is gone");
    assert.doesNotMatch(after, /^\s*- node$/m, "the block-sequence items are gone");
    assert.match(after, /^# my project's config — this comment must survive the migration$/m);
    assert.match(after, /^  # a comment inside the providers block must also survive$/m);
    assert.match(after, /^\s+QUAY_NATIVE_TASKS_DIR: "\.\/tasks"$/m, "unrelated lines are byte-untouched");
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC1: old config (explicit native binding) → init migration → CLI validate AND MCP config_validate both pass", async () => {
  const { registerConfigHandlers } = await import("../src/mcp-handlers.ts");
  const ws = initWorkspace("ac1-roundtrip");
  try {
    const pluginVendor = path.join(PLUGIN_ROOT, "vendor", "quay-native");
    fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
    fs.writeFileSync(
      path.join(ws, ".quay", "config.yml"),
      "# .quay/config.yml — MY project (hand-edited, keep these comments)\n" +
        "providers:\n" +
        "  native:\n" +
        "    enabled: true\n" +
        `    path: "${pluginVendor}"\n` +
        "    tasks_dir: \"./tasks\"\n" +
        "    mcp_entry:\n" +
        "    - node\n" +
        `    - ${path.join(pluginVendor, "dist", "quay-native.js")}\n` +
        "    - mcp\n" +
        "    env:\n" +
        '      QUAY_NATIVE_TASKS_DIR: "./tasks"\n' +
        "loop:\n" +
        "  board: native\n" +
        "  gates: [acceptance]\n",
    );

    const r = runQuayInit(ws);
    assert.equal(r.status, 0, `quay-init.sh must exit 0\n${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /removed: providers\.native\.path/);
    assert.match(r.stdout, /removed: providers\.native\.mcp_entry/);
    assert.match(r.stdout, /verify-provider-runtime-existence: OK \(/, "the runtime existence check is LIVE and OK");
    assert.doesNotMatch(r.stdout, /nothing to verify/);

    // CLI surface.
    const out = runQuay(["config", "validate", "--root", ws], ws);
    assert.match(out, /Config valid/);

    // MCP surface (the registered handler, not just the shared module).
    let handler = null;
    const mockServer = {
      registerTool(name, opts, h) {
        if (name === "config_validate") handler = h || null;
        return this;
      },
    };
    registerConfigHandlers(mockServer, { workspaceRoot: ws, configPath: path.join(ws, ".quay", "config.yml") });
    assert.ok(handler, "config_validate handler must be registered");
    const mcp = await handler({ checkFiles: undefined });
    assert.equal(mcp.structuredContent.ok, true, `MCP config_validate must pass, got: ${JSON.stringify(mcp.structuredContent.issues)}`);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC1/AC2: a FRESH workspace's init output validates CLEANLY (provideR axis AND loop.board/loop.gates)", () => {
  const ws = initWorkspace("ac1-fresh");
  try {
    const r = runQuayInit(ws);
    assert.equal(r.status, 0, `quay-init.sh must exit 0\n${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /verify-provider-runtime-existence: OK \(/);

    // The freshly-written config omits path/mcp_entry…
    const raw = fs.readFileSync(path.join(ws, ".quay", "config.yml"), "utf8");
    assert.doesNotMatch(raw, /^\s*mcp_entry:/m, "the fresh install writes NO native mcp_entry");

    // …and it CARRIES the two loop keys the validator requires. Before
    // gap-fresh-quay-init-config-fails-validate-on-loop-board-and-gates-that-init-never-writes this
    // test asserted the OPPOSITE (`fields` === ["loop.board","loop.gates"]) — it pinned the fresh
    // install's own defect in place, because the previous task's scope stopped at mcp_entry. The
    // reading is now the strong one: a fresh install produces ZERO errors, so a regression in either
    // writer (or a validator that grows a new required key) reds here rather than being absorbed.
    assert.match(raw, /^  board: native$/m, "the fresh install writes loop.board");
    assert.match(raw, /^  gates: \["acceptance"\]$/m, "the fresh install writes loop.gates with the built-in gate");

    const res = spawnSync("node", [quayBin, "config", "validate", "--root", ws], { cwd: ws, encoding: "utf8" });
    assert.equal(res.status, 0, `fresh init must validate with exit 0, got ${res.status}:\n${res.stdout}\n${res.stderr}`);
    const errorLines = ((res.stdout ?? "") + (res.stderr ?? "")).split("\n").filter((l) => l.startsWith("error:"));
    assert.deepEqual(errorLines, [], `a fresh install must produce NO validator errors, got: ${JSON.stringify(errorLines)}`);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC1: a FRESH `quay init` (CLI) output validates with exit 0", () => {
  const ws = initWorkspace("ac1-cliinit");
  try {
    runQuay(["init"], ws);
    const out = runQuay(["config", "validate", "--root", ws], ws);
    assert.match(out, /Config valid/);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// gap-fresh-quay-init-config-fails-validate-on-loop-board-and-gates-that-init-never-writes
//
// THE DEFECT: `loop.board`/`loop.gates` are REQUIRED by the validator AND FAIL-CLOSED in
// `readLoopParams` (which the loop-driver skill reads as the MCP `task_list` provider and the
// `gate_run` gate), but the shell fresh-install writer never emitted them and the version-level
// reconcile table did not carry them — so every fresh `/quay:init` produced a config that failed
// `quay config validate` on the very first command, and the upgrade path could never repair it.
// ---------------------------------------------------------------------------

test("AC2① (round-trip): a fresh `quay-init.sh --loop` output passes BOTH `quay config validate` and MCP config_validate", async () => {
  const { registerConfigHandlers } = await import("../src/mcp-handlers.ts");
  const ws = initWorkspace("ac2-fresh-roundtrip");
  try {
    const r = runQuayInit(ws);
    assert.equal(r.status, 0, `quay-init.sh must exit 0\n${r.stdout}\n${r.stderr}`);

    const raw = fs.readFileSync(path.join(ws, ".quay", "config.yml"), "utf8");
    const doc = YAML.parse(raw);
    assert.equal(doc.loop.board, "native", "the fresh install writes loop.board");
    assert.deepEqual(doc.loop.gates, ["acceptance"], "the fresh install writes loop.gates");

    // CLI surface.
    const out = runQuay(["config", "validate", "--root", ws], ws);
    assert.match(out, /Config valid/);

    // MCP surface — the registered handler, not just the shared module (AC2 names both).
    let handler = null;
    const mockServer = {
      registerTool(name, opts, h) {
        if (name === "config_validate") handler = h || null;
        return this;
      },
    };
    registerConfigHandlers(mockServer, { workspaceRoot: ws, configPath: path.join(ws, ".quay", "config.yml") });
    assert.ok(handler, "config_validate handler must be registered");
    const mcp = await handler({ checkFiles: undefined });
    assert.equal(mcp.structuredContent.ok, true, `MCP config_validate must pass, got: ${JSON.stringify(mcp.structuredContent.issues)}`);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC2② (round-trip): an OLD config missing loop.board/loop.gates passes after `quay init`, and the write is a TARGETED edit (no re-dump)", () => {
  const ws = initWorkspace("ac2-upgrade-roundtrip");
  try {
    fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
    // A 0.16.0-shaped config: an explicit native `path`/`mcp_entry` (both RETIRED — GOAL-029 deletes
    // them: the native binding is resolved from the plugin root), a user comment, and a user-tuned
    // block list. ⛔ Block-style scalars and STANDALONE comments only: the upgrade re-serializes
    // through YAML's Document API, which normalizes flow style, so a fixture carrying `["a"]` or a
    // trailing inline comment would make "the diff is exactly the added/removed lines" unmeasurable
    // for a reason unrelated to this task.
    const before = [
      "# a user's own comment that a YAML re-dump would destroy",
      "providers:",
      "  native:",
      "    enabled: true",
      '    path: "./vendor/quay-native"',
      "    mcp_entry:",
      "      - node",
      "      - ./bin/quay-native.ts",
      "      - mcp",
      '    tasks_dir: "./tasks"',
      "    env:",
      '      QUAY_NATIVE_TASKS_DIR: "./tasks"',
      "loop:",
      "  repo_root: /old",
      "  # the project's own tuning, which must survive verbatim",
      "  concurrency_bands:",
      "    - 1",
      "    - 3",
      "",
    ].join("\n");
    fs.mkdirSync(path.join(ws, "vendor", "quay-native", "bin"), { recursive: true });
    const cfgPath = path.join(ws, ".quay", "config.yml");
    fs.writeFileSync(cfgPath, before);

    const out = runQuay(["init", "--root", ws], ws);
    assert.match(out, /filled loop\.board/, `the upgrade must report filling board:\n${out}`);
    assert.match(out, /filled loop\.gates/, `and gates:\n${out}`);
    assert.match(out, /removed providers\.native\.path/, `and the retired binding:\n${out}`);
    assert.match(out, /removed providers\.native\.mcp_entry/, `both retired keys:\n${out}`);

    const after = fs.readFileSync(cfgPath, "utf8");
    const doc = YAML.parse(after);
    assert.equal(doc.loop.board, "native", "board is filled from the version default");
    assert.deepEqual(doc.loop.gates, ["acceptance"], "gates is filled from the version default");
    assert.equal(doc.loop.concurrency_bands[0], 1, "the user's own key survives");
    // The retired binding is GONE (GOAL-029) …
    assert.doesNotMatch(after, /^\s*path:/m, "the retired providers.native.path is deleted");
    assert.doesNotMatch(after, /^\s*mcp_entry:/m, "the retired providers.native.mcp_entry is deleted");

    // BYTE-LEVEL: every pre-existing NON-RETIRED line survives, in order ⇒ the edit removed the
    // retired lines and added the fills; no comment was lost and no unrelated value was reformatted.
    // (The retired lines are excluded by construction — deleting them is the point of the upgrade.)
    const retired = new Set(['    path: "./vendor/quay-native"', "    mcp_entry:", "      - node", "      - ./bin/quay-native.ts", "      - mcp"]);
    const afterLines = after.split("\n");
    let cursor = 0;
    for (const line of before.split("\n").filter((l) => l !== "" && !retired.has(l))) {
      const at = afterLines.indexOf(line, cursor);
      assert.ok(at >= 0, `every non-retired pre-existing line must survive byte-for-byte, missing: ${JSON.stringify(line)}\n--- after ---\n${after}`);
      cursor = at + 1;
    }

    // …and the migrated config now validates, which is the round-trip's whole point.
    const v = runQuay(["config", "validate", "--root", ws], ws);
    assert.match(v, /Config valid/);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC4: there is ONE fresh-install config writer (the TS template), and it emits the LOOP_VERSION_DEFAULTS values", () => {
  // WHAT THIS USED TO PIN: THREE writers of the same two keys — the shell's fresh-install heredoc,
  // the reconcile table, and the TS template — kept in step by hand. The first is gone: the shipped
  // entry is a ≤40-line shim over this engine (gap-quay-init-sh-becomes-a-shim-over-bin-quay-init-
  // and-callers-switch), so "one judgment, two spellings" collapsed to one. What remains is the
  // table and the template — measured through the template's REAL output, never asserted by hand.
  const tsLoop = YAML.parse(generateConfigContent({ providerId: "native", providerPath: "./x", isNode: true, isGo: false })).loop;

  // Both values must be PRESENT first (an `undefined === undefined` comparison would otherwise make
  // "the writer emits nothing" read exactly like "the writers agree").
  assert.equal(typeof tsLoop.board, "string", "the template must emit loop.board");
  assert.ok(tsLoop.board.length > 0, "loop.board must be non-empty");
  assert.ok(Array.isArray(tsLoop.gates) && tsLoop.gates.length > 0, "the template must emit a non-empty loop.gates list");
  assert.equal(tsLoop.board, LOOP_VERSION_DEFAULTS.board, "the template's board must equal the table");
  assert.deepEqual(tsLoop.gates, LOOP_VERSION_DEFAULTS.gates, "the template's gates must equal the table");

  // The falsifiable half: a SECOND writer must not come back. The retired one was a heredoc in the
  // shipped entry whose body carried this marker; if it (or any other heredoc writing .quay/config.yml)
  // reappears, the "one writer" claim above stops being true and this goes red.
  const src = fs.readFileSync(path.join(PLUGIN_ROOT, "scripts", "quay-init.sh"), "utf8");
  assert.doesNotMatch(src, /# \.quay\/config\.yml — generated by quay-init/, "the shipped entry must carry no config-writing heredoc any more");
  assert.doesNotMatch(src, /cat >[^\n]*config\.yml/, "…and no other shell writer of the config");
});

// gap-architecture-analysis-probe-not-wired-into-driver-routine-or-init AC2: a fresh workspace must be
// BORN with a standing routine that schedules the architecture-analysis probe (the only mechanism that
// really consults archguard). The entry is written, not commented: a commented example is
// indistinguishable from "no routine at all" in the generated config (硬规则 3b/9).
test("AC2: the fresh-install template scaffolds the architecture-analysis standing routine (fallback git-lens)", () => {
  const content = generateConfigContent({ providerId: "native", providerPath: "./x", isNode: true, isGo: false });
  const loop = YAML.parse(content).loop;

  assert.ok(Array.isArray(loop.routines) && loop.routines.length > 0,
    `loop.routines must be WRITTEN (not just commented) in the fresh-install template; got ${JSON.stringify(loop.routines)}`);
  const arch = loop.routines.find((r) => r && r.name === "architecture-analysis");
  assert.ok(arch, `architecture-analysis must be scaffolded; got ${JSON.stringify(loop.routines)}`);
  assert.equal(arch.probe, "architecture-analysis", "it must point at the shipped probe spec");
  // The proposal's own condition: `every(N)` is the retired iteration-count grammar and can never fire
  // in two-layer mode — a scaffolded routine with that trigger would reproduce the defect it fixes.
  assert.match(String(arch.trigger), /^interval:\d+m$/, "the trigger must be a two-layer time quantity");
  assert.match(content, /fallback: git-lens/,
    "the template must name the fallback that makes an archguard-less host safe (legible not-evaluated, not a spawn error)");
});

test("AC3: the validator accepts the init default gate name and still rejects a blank/ill-typed loop.gates", () => {
  const ws = tmpDir("ac3-gate-ref");
  fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
  const cfgPath = path.join(ws, ".quay", "config.yml");
  const withGates = (gatesLine) =>
    ["providers:", "  native:", "    enabled: true", "loop:", "  board: native", gatesLine, ""].join("\n");

  try {
    // The value the fresh install writes resolves against the BUILT-IN registry (no `gates:` section
    // in the workspace at all — the fresh-install state). Assert on exit 0 + zero `error:` lines
    // rather than on the "Config valid." banner: a config with only WARNINGS exits 0 and prints the
    // warnings instead of that banner, so matching the banner would red on an unrelated warning.
    fs.writeFileSync(cfgPath, withGates('  gates: ["acceptance"]'));
    const okOut = runQuayAllowFail(["config", "validate", "--root", ws], ws);
    assert.equal(okOut.exitCode, 0, `the init default gate name must resolve, got:\n${okOut.stdout}\n${okOut.stderr}`);
    assert.equal(
      ((okOut.stdout ?? "") + (okOut.stderr ?? "")).split("\n").filter((l) => l.startsWith("error:")).length,
      0,
      "and produce no errors",
    );

    // Negative controls: the fix relaxes NOTHING — a declared-but-empty or ill-typed value still reds.
    // spawnSync (not runQuayAllowFail): the validator writes its issues to STDOUT, and that helper's
    // error branch returns String(err) rather than the captured stream, so its `.stdout` is empty
    // exactly in the case under test.
    for (const [label, line] of [["empty string", '  gates: ""'], ["wrong type", "  gates: 3"]]) {
      fs.writeFileSync(cfgPath, withGates(line));
      const bad = spawnSync("node", [quayBin, "config", "validate", "--root", ws], { cwd: ws, encoding: "utf8" });
      assert.equal(bad.status, 1, `${label} gates must still fail:\n${bad.stdout}\n${bad.stderr}`);
      assert.match(bad.stdout ?? "", /loop\.gates/, `${label}: the issue must name loop.gates`);
    }
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC5: providerEntryFile resolves the OMITTED native binding through the plugin root (never 'nothing to verify')", () => {
  const ws = initWorkspace("ac5-reader");
  try {
    fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
    const cfg = path.join(ws, ".quay", "config.yml");
    fs.writeFileSync(cfg, "providers:\n  native:\n    enabled: true\n");
    const file = providerEntryFile(cfg, "/some/plugin/root");
    assert.equal(file, path.join("/some/plugin/root", "vendor", "quay-native", "dist", "quay-native.js"));
    // An explicit mcp_entry still wins (the old form keeps its meaning).
    fs.writeFileSync(
      cfg,
      'providers:\n  native:\n    enabled: true\n    mcp_entry: ["node", "./bin/quay-native.ts", "mcp"]\n',
    );
    assert.equal(providerEntryFile(cfg, "/some/plugin/root"), "./bin/quay-native.ts");
    // No plugin root ⇒ NOT-EVALUATED, distinguishable from a path (硬规则 3b).
    fs.writeFileSync(cfg, "providers:\n  native:\n    enabled: true\n");
    assert.match(providerEntryFile(cfg, null), /^NOT-EVALUATED:native-provider-unresolvable/);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

test("AC5: verify-provider-runtime-existence is three-state — OK / FAIL(non-zero) / NOT-EVALUATED", async () => {
  // CALLED DIRECTLY, not through the shipped shell: until
  // gap-quay-init-sh-becomes-a-shim-over-bin-quay-init-and-callers-switch the check lived in the
  // shell entry and this test `source`d it in library mode. The entry is a ≤40-line shim now (no
  // functions to source), so the check moved into the engine and is exercised through its real
  // export — the SAME code `quay init` runs at the end of every successful arm.
  const { providerRuntimeExistenceReport } = await import("../src/init.ts");
  const ws = initWorkspace("ac5-verify");
  const pluginRoot = uniqueDiskDir("ac5-pluginroot");
  const cfgPath = path.join(ws, ".quay", "config.yml");
  try {
    fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
    fs.writeFileSync(cfgPath, "providers:\n  native:\n    enabled: true\n");
    const runtime = path.join(pluginRoot, "vendor", "quay-native", "dist", "quay-native.js");
    fs.mkdirSync(path.dirname(runtime), { recursive: true });
    fs.writeFileSync(runtime, "// fixture runtime\n");

    const ok = providerRuntimeExistenceReport(cfgPath, pluginRoot);
    assert.equal(ok.ok, true, "an existing runtime is OK");
    assert.match(ok.lines.join("\n"), /verify-provider-runtime-existence: OK \(/);

    fs.rmSync(runtime);
    const missing = providerRuntimeExistenceReport(cfgPath, pluginRoot);
    // The FAIL line is an ERROR (deliberately — a failure must not be mistakable for report output).
    assert.equal(missing.ok, false, "a missing runtime must NOT read as OK");
    assert.match(missing.errors.join("\n"), /FAIL \(referenced-runtime-missing\)/);

    const noRoot = providerRuntimeExistenceReport(cfgPath, "");
    assert.equal(noRoot.ok, true, "an unresolvable plugin root is 'cannot evaluate', not a failure");
    assert.match(noRoot.lines.join("\n"), /NOT-EVALUATED — native-provider-unresolvable/);
    assert.doesNotMatch(noRoot.lines.join("\n"), /verify-provider-runtime-existence: OK/);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
    fs.rmSync(pluginRoot, { recursive: true, force: true });
  }
});

after(() => {
  for (const dir of _wtRoots) fs.rmSync(dir, { recursive: true, force: true });
});

// ── gap-quay-init-sh-upgrade-leaves-version-level-loop-defaults-unfilled ───────────────────────────
// The SHELL entry's `reconcile-config` step fills the loop-level version defaults — the ones the
// validator REQUIRES. AC-330 removed the `{ serve: false }` switch this test used to pin: there is no
// serve fill at all any more (every candidate value equalled the resolver's fallback), so the switch
// had nothing left to switch off and the section must never appear from ANY caller.
test("reconcileConfigContent fills loop version-level defaults and NEVER adds a serve: section", async () => {
  const { reconcileConfigContent } = await import("../src/init.ts");
  const raw = "# keep me\nloop:\n  repo_root: /x\n";
  const { content, report } = reconcileConfigContent(raw);
  assert.ok(report.added.includes("board") && report.added.includes("gates"),
    "loop.board and loop.gates (validator-required) must still be filled");
  assert.ok(!/^serve:/m.test(content), `no serve: section may appear:\n${content}`);
  assert.ok(content.includes("# keep me"), "comments preserved");
  // idempotent: reconciling its own output is a no-op
  assert.equal(reconcileConfigContent(content).report.unchanged, true);
});

test("AC-330: a user-pinned serve: survives an upgrade untouched and no serve default is ever added", async () => {
  const { reconcileConfigContent, upgradeConfigContent } = await import("../src/init.ts");
  const pinned = "serve:\n  host: \"10.9.8.7\"\n  port: 4321\nloop:\n  board: native\n";
  // The shell step's reconciler and the single upgrade engine are two entry points into the same
  // discipline; BOTH must leave a user's own binding byte-identical.
  const r1 = reconcileConfigContent(pinned);
  assert.match(r1.content, /host: "10\.9\.8\.7"/, "the shell reconciler keeps a pinned host");
  assert.match(r1.content, /port: 4321/, "and a pinned port");
  assert.ok(!Object.keys(r1.report).includes("addedServe"), "the report has no serve-fill field left");
  const up = upgradeConfigContent(pinned, { workspaceRoot: "/tmp" });
  assert.match(up.content, /port: 4321/, "the upgrade engine keeps a pinned port too");
  assert.doesNotMatch(up.content, /host: 0\.0\.0\.0/, "and never writes the fallback host over it");
});

// ── GOAL-029 single-engine upgrade (gap-init-single-engine-state-based-upgrade-validate-before-write) ─
// Plain `quay init` on an EXISTING config runs the ONE upgrade engine: merge in place (comment-
// preserving), retag retired keys as deleted, fill version-level defaults, then VALIDATE the
// candidate — and write only if it validates. A candidate that does not validate leaves the file
// BYTE-IDENTICAL and exits non-zero, naming the offending field.

/** A 0.16.0-shaped config: multi-line comments, an unknown key, a user-pinned serve.port, the
 *  retired native binding, and loop: missing board/gates. */
function goal029OldConfig(root) {
  return [
    "# top comment a YAML re-dump would destroy",
    "# second comment line — a multi-line comment block must survive intact",
    "x_user_extra: 1",
    "providers:",
    "  native:",
    "    enabled: true",
    '    path: "/nonexistent/cache/quay/quay/0.10.0/vendor/quay-native"',
    '    tasks_dir: "./tasks"',
    '    mcp_entry: ["node", "/nonexistent/x.js", "mcp"]',
    "loop:",
    `  repo_root: ${root}`,
    "  test_command: node --test",
    `  worktree_root: ${root}-wt`,
    "serve:",
    "  port: 4000",
    "",
  ].join("\n");
}

test("GOAL-029①: plain init upgrades an old config — comments/unknown keys/user values kept, retired keys gone, version defaults filled", () => {
  const dir = tmpDir("g029-upgrade");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.writeFileSync(cfgPath, goal029OldConfig(dir));

  // spawnSync (not runQuayAllowFail) so BOTH streams are captured — the unknown-key warning is
  // written to stderr, and runQuayAllowFail only carries stderr on a NON-zero exit.
  const out = spawnSync("node", [quayBin, "init", "--root", dir], { cwd: dir, encoding: "utf8" });
  assert.equal(out.status, 0, `plain init must upgrade, not refuse:\n${out.stdout}${out.stderr}`);
  const after = fs.readFileSync(cfgPath, "utf8");
  const doc = YAML.parse(after);

  assert.match(after, /^# top comment a YAML re-dump would destroy$/m, "the user's comment survives");
  assert.match(after, /^# second comment line.*$/m, "every line of a multi-line comment block survives");
  assert.equal(doc.x_user_extra, 1, "an unknown top-level key is PRESERVED");
  assert.match(out.stderr, /unrecognized top-level config key "x_user_extra"/, "and the operator is warned about it");
  assert.equal(doc.serve.port, 4000, "a user-pinned serve value survives verbatim");
  assert.doesNotMatch(after, /^\s*path:/m, "the retired providers.native.path is deleted");
  assert.doesNotMatch(after, /^\s*mcp_entry:/m, "the retired providers.native.mcp_entry is deleted");
  assert.equal(doc.loop.board, "native", "loop.board filled from the version defaults");
  assert.deepEqual(doc.loop.gates, ["acceptance"], "loop.gates filled from the version defaults");
  assert.equal(doc.loop.repo_root, dir, "the user's own project value is kept (not overwritten by detection)");

  const v = runQuay(["config", "validate", "--root", dir], dir);
  assert.ok(!v.includes("error:"), `the upgraded config passes the official validator (no errors):\n${v}`);
});

// ⛔ The fixture for ③/④ carries BOTH a change the engine would make (retired keys, missing
// board/fork_baseline/doc_surfaces) AND a user value the validator rejects. That combination is
// deliberate: it is the shape that makes "validate BEFORE write" observable — a config with nothing
// to change writes nothing for a reason unrelated to validation, so it cannot falsify the ordering.
// (Measured: with a fixture whose only defect was the bad gate, a write-before-validate mutation
// stayed GREEN, because `untouched` was true and no write occurred either way.)
function goal029BadGateConfig(root) {
  return goal029OldConfig(root).replace(
    `  worktree_root: ${root}-wt\n`,
    `  worktree_root: ${root}-wt\n  gates: no-such-gate-zz\n`,
  );
}

test("GOAL-029③: an unresolvable loop.gates value fails the upgrade — non-zero, config byte-identical, field named", () => {
  const dir = tmpDir("g029-incompatible");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  const bad = goal029BadGateConfig(dir);
  assert.match(bad, /gates: no-such-gate-zz/, "fixture: the bad gate reference is in place (no duplicate key)");
  assert.match(bad, /path: "/, "fixture: and there IS work the engine would do (a retired key to delete)");
  fs.writeFileSync(cfgPath, bad);

  const out = runQuayAllowFail(["init", "--root", dir], dir);
  assert.equal(out.exitCode, 1, `an unresolvable loop.gates must fail the upgrade:\n${out.stdout}${out.stderr}`);
  assert.match(out.stderr, /loop\.gates/, "the report names the offending field");
  assert.equal(fs.readFileSync(cfgPath, "utf8"), bad, "a failed upgrade leaves the config byte-identical (validate BEFORE write)");
});

test("GOAL-029④: --drop-incompatible deletes the offending value and the upgrade succeeds", () => {
  const dir = tmpDir("g029-drop");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  fs.writeFileSync(cfgPath, goal029BadGateConfig(dir));

  const out = runQuayAllowFail(["init", "--root", dir, "--drop-incompatible"], dir);
  assert.equal(out.exitCode, 0, `--drop-incompatible must let the upgrade through:\n${out.stderr}`);
  assert.match(out.stdout, /dropped loop\.gates/, "the report names what it dropped");
  const doc = YAML.parse(fs.readFileSync(cfgPath, "utf8"));
  assert.deepEqual(doc.loop.gates, ["acceptance"], "the rejected value is dropped and the required default re-filled");
  const v = runQuay(["config", "validate", "--root", dir], dir);
  assert.ok(!v.includes("error:"), `the dropped-and-refilled config validates (no errors):\n${v}`);
});

test("GOAL-029⑥: init --dry-run on an existing config reports the plan and writes nothing", () => {
  const dir = tmpDir("g029-dryrun");
  fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
  const cfgPath = path.join(dir, ".quay", "config.yml");
  const before = goal029OldConfig(dir);
  fs.writeFileSync(cfgPath, before);

  const out = runQuay(["init", "--root", dir, "--dry-run"], dir);
  assert.match(out, /would be upgraded to this version's defaults/, `dry-run reports the plan:\n${out}`);
  assert.match(out, /would-fill loop\.board/, "…including the keys it would fill");
  assert.match(out, /would-remove providers\.native\.path/, "…and the retired keys it would delete");
  assert.match(out, /Dry run — nothing written/, "and it says so");
  assert.equal(fs.readFileSync(cfgPath, "utf8"), before, "dry-run must not write the config");
});

// ---------------------------------------------------------------------------
// gap-init-branch-model-runs-before-auto-commit-fresh-repo-needs-two-runs
//
// The branch model is judged BEFORE the auto-commit — load-bearing, because it must precede the
// config WRITE (a refused project keeps its tree untouched), and the retired shell entry had the
// same order (`ensure_target_branch_model` then `auto_commit_laid_down`). But on a repository with
// ZERO commits the auto-commit is also the event that brings the model's entire INPUT into
// existence, so a single init could not converge: run 1 printed `branch model: SKIPPED` +
// `[NOT-EVALUATED] doc-branch`, then committed; run 2 created the doc branch and silently switched
// the user's working branch. These tests pin the converged behaviour and the fallback signal.
// ---------------------------------------------------------------------------

/** A git repo with N commits and a detectable test command — the fresh-repo fixtures' base. */
function freshGitRepo(tag, branch, { commit = false } = {}) {
  const dir = tmpDir(tag);
  const g = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  g("init", "-q", "-b", branch);
  g("config", "user.name", "init-test");
  g("config", "user.email", "init@example.com");
  if (commit) {
    fs.writeFileSync(path.join(dir, "a.txt"), "1\n");
    g("add", "-A");
    g("commit", "-q", "-m", "base");
  }
  return { dir, g };
}

test("AC1 (unborn repo): ONE init converges — the branch model ends DECIDED, never SKIPPED-with-no-hint", () => {
  const { dir, g } = freshGitRepo("unborn-decided", "develop");
  // Precondition, not assumption: the repository really has zero commits as init starts.
  assert.throws(() => g("rev-parse", "--verify", "HEAD"), /./, "fixture: HEAD must be unborn");

  const out = runQuayAllowFail(["init", "--root", dir, "--auto-commit-confirm"], dir);
  assert.equal(out.exitCode, 0, `one init must converge:\n${out.stdout}${out.stderr}`);
  // ⛔ The defect: this exact line, with no verdict following it, used to be all run 1 produced.
  assert.doesNotMatch(out.stdout, /branch model: SKIPPED/, `the model must be JUDGED in the same run:\n${out.stdout}`);
  assert.match(out.stdout, /branch model \(default branch: develop\)/, "a real verdict header is present");
  assert.match(out.stdout, /\[REUSED\] landing-baseline -> develop/, "…and the landing baseline is decided");
  // …and the convergence is real, not only textual: the auto-commit's commit is what made it decidable.
  assert.equal(g("rev-list", "--count", "HEAD"), "1", "the auto-commit created the first commit");
  assert.equal(g("rev-parse", "--abbrev-ref", "HEAD"), "author", "and the doc branch was established in the SAME run");
});

test("AC1 (negative control): with NO commit created, the verdict stays WITHHELD and carries an explicit needs-rerun signal", () => {
  // ⛔ The other half of AC1 — and the arm that keeps the fix honest. `--auto-commit-skip` leaves the
  // repository exactly as unborn as it started, so no second judgment can decide anything. The state
  // must keep its own NOT-EVALUATED shape (hard rule 3b) and must NAME the remedy: "SKIPPED" alone is
  // the reading this task exists to delete.
  const { dir, g } = freshGitRepo("unborn-skipped", "develop");
  const out = runQuayAllowFail(["init", "--root", dir, "--auto-commit-skip"], dir);
  assert.equal(out.exitCode, 0, `a commit-less repo is not a failure:\n${out.stdout}${out.stderr}`);
  assert.match(out.stdout, /branch model: SKIPPED/, "still honestly skipped — nothing could be judged");
  assert.match(out.stdout, /\[NOT-EVALUATED\] branch-model -> develop/, "…and it is NOT dressed as a verdict");
  assert.match(out.stdout, /re-run `quay init` once the repository has a first commit/, "the remedy is named");
  assert.throws(() => g("rev-parse", "--verify", "HEAD"), /./, "negative control: no commit was created");
});

test("AC2: when init switches the main checkout, the summary names BOTH branches", () => {
  const { dir, g } = freshGitRepo("switch-named", "main");
  // ⛔ `symbolic-ref`, not `rev-parse --abbrev-ref`: on an UNBORN HEAD `rev-parse` fails outright
  // (status 128, "ambiguous argument 'HEAD'"), so a fixture that read it that way could only ever be
  // written for an already-committed repo — which is the one shape this task is NOT about.
  const before = g("symbolic-ref", "--short", "HEAD");

  const out = runQuayAllowFail(["init", "--root", dir, "--auto-commit-confirm"], dir);
  assert.equal(out.exitCode, 0, `${out.stdout}${out.stderr}`);
  const after = g("rev-parse", "--abbrev-ref", "HEAD");
  assert.notEqual(after, before, "fixture: this run DOES move the working copy (else the test proves nothing)");

  // A `git init -b main` repo is moved TWICE, by two different steps — and each step names its OWN
  // move, which is what lets an operator trace `main -> develop -> author`. Asserting only the second
  // would let the handoff line rot away unnoticed.
  assert.match(out.stdout, /landing-baseline checkout \(from: main, to: develop\)/, "the handoff names its move");
  // ⛔ Read the two names OUT of the summary line and check them against git itself — a test that
  // grepped for a literal `/develop -> author/` would pass even if the line named the wrong branches.
  const m = out.stdout.match(/^\s*main checkout: (\S+) -> (\S+) \(this working copy was switched\)$/m);
  assert.ok(m, `the summary must name the move as its own line:\n${out.stdout}`);
  assert.equal(m[1], "develop", "…the branch the checkout was on (the handoff moved it there first)");
  assert.equal(m[2], after, "…and the branch git says it is on NOW");
});

test("AC2 (negative control): a run that moves nothing prints no main-checkout line", () => {
  // A checkout that is ALREADY off the landing baseline — the doc-branch judgment's `independent`
  // arm, the state every converged project sits in. Nothing moves, so no line may claim otherwise.
  const { dir, g } = freshGitRepo("switch-none", "develop", { commit: true });
  g("checkout", "-q", "-b", "author");
  const out = runQuayAllowFail(["init", "--root", dir, "--auto-commit-skip"], dir);
  assert.match(out.stdout, /\[NOOP\] doc-branch/, `fixture: this run's doc-branch judgment is a no-op:\n${out.stdout}`);
  assert.doesNotMatch(out.stdout, /main checkout: /, "⇒ no move line may be claimed");
  assert.equal(g("symbolic-ref", "--short", "HEAD"), "author", "and the checkout really did not move");
});

test("AC3: re-running init on the converged repo changes NOTHING (idempotent)", () => {
  const { dir, g } = freshGitRepo("converged-idempotent", "develop");
  const first = runQuayAllowFail(["init", "--root", dir, "--auto-commit-confirm"], dir);
  assert.match(first.stdout, /\[CREATED\] doc-branch -> author/, `fixture: run 1 converges:\n${first.stdout}`);

  const cfgPath = path.join(dir, ".quay", "config.yml");
  const before = {
    head: g("rev-parse", "--abbrev-ref", "HEAD"),
    branches: g("branch", "-a"),
    sha: g("rev-parse", "HEAD"),
    config: fs.readFileSync(cfgPath, "utf8"),
  };

  const second = runQuayAllowFail(["init", "--root", dir, "--auto-commit-confirm"], dir);
  assert.equal(second.exitCode, 0, `a re-run must stay clean:\n${second.stdout}${second.stderr}`);
  assert.match(second.stdout, /\[NOOP\] doc-branch -> author/, "the doc-branch judgment is a no-op");
  assert.doesNotMatch(second.stdout, /branch model: SKIPPED/, "and the model is judged, not skipped again");
  assert.equal(g("rev-parse", "--abbrev-ref", "HEAD"), before.head, "HEAD is where run 1 left it");
  assert.equal(g("branch", "-a"), before.branches, "no branch was created, moved or removed");
  assert.equal(g("rev-parse", "HEAD"), before.sha, "and no new commit appeared");
  assert.equal(fs.readFileSync(cfgPath, "utf8"), before.config, "the config is byte-identical");
});

// ---------------------------------------------------------------------------
// gap-init-plugin-version-crosscheck-project-scope-shadow
//
// `quay init` used to answer "what version is installed here" (the HIGHEST entry in the install
// record) and report nothing about "what will THIS project load" (the session layer's
// projectPath-matching project/local entry, else the user entry). When a project-scope entry is
// OLDER than the user entry, init generated a config for the version it was NOT running as while
// Claude Code loaded the older one — with zero warning. These tests pin the fix: a three-valued
// reading, a warn-only line that names BOTH versions and the scope, and a negative control that
// "cannot read the record" never reads as "match".
// ---------------------------------------------------------------------------

/** Write a fixture `~/.claude/plugins/installed_plugins.json` under a fresh HOME dir; return the HOME. */
function registryHome(tag, entries) {
  const home = makeTmpDir(`quay-init-reg-${tag}-`);
  fs.mkdirSync(path.join(home, ".claude", "plugins"), { recursive: true });
  fs.writeFileSync(
    path.join(home, ".claude", "plugins", "installed_plugins.json"),
    JSON.stringify({ version: 2, plugins: { "quay@quay": entries } }),
  );
  return home;
}

/** A minimal but REAL plugin root the post-init runtime check accepts: a `.claude-plugin/plugin.json`
 *  (whose `version` is init's own version) and the native bundle path the check requires to exist.
 *  The bundle's content is irrelevant — the freshness check compares it to ITSELF. */
function fixturePluginRoot(version) {
  const dir = makeTmpDir("quay-init-pvplugin-");
  fs.mkdirSync(path.join(dir, ".claude-plugin"), { recursive: true });
  fs.mkdirSync(path.join(dir, "vendor", "quay-native", "dist"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "quay", version }));
  fs.writeFileSync(path.join(dir, "vendor", "quay-native", "dist", "quay-native.js"), "// fixture\n");
  return dir;
}

/** Run `quay <args>` with an env override (HOME pointed at a fixture), capturing BOTH streams. */
function runQuayEnv(args, cwd, env) {
  const r = spawnSync("node", [quayBin, ...args], { encoding: "utf8", cwd, env });
  return { stdout: r.stdout ?? "", stderr: r.stderr ?? "", exitCode: r.status ?? 1 };
}

const REG_USER = (version = "0.19.0") => ({ scope: "user", installPath: "/u", version, installedAt: "t", lastUpdated: "t" });
const REG_PROJECT = (projectPath, version, scope = "project") => ({
  scope, projectPath, installPath: "/p", version, installedAt: "t", lastUpdated: "t",
});

test("plugin-version cross-check unit: the five registry fixtures yield the expected one of three states", () => {
  const root = makeTmpDir("quay-init-pvroot-");
  const self = "0.19.0";

  // ① user-only ⇒ the user entry IS this project's effective version; equal ⇒ match.
  assert.equal(projectScopedVersionReading(registryHome("userOnly", [REG_USER()]), root, self).state, "match");

  // ② project-shadows-user (OLDER) ⇒ mismatch. This is the defect: the effective version (0.17.0)
  //    is the PROJECT entry, while the highest installed version is the user entry (0.19.0).
  const shadow = projectScopedVersionReading(registryHome("shadow", [REG_PROJECT(root, "0.17.0"), REG_USER()]), root, self);
  assert.equal(shadow.state, "mismatch");
  assert.equal(shadow.loaded, "0.17.0", "the project-scope entry is the effective version");
  assert.equal(shadow.self, "0.19.0");
  assert.equal(shadow.scope, "project", "…and the tier that decided it is reported");

  // ③ project-same-version ⇒ match (the project tier still wins; the two versions agree).
  assert.equal(projectScopedVersionReading(registryHome("same", [REG_PROJECT(root, "0.19.0"), REG_USER()]), root, self).state, "match");

  // ④ registry absent ⇒ not-evaluated.
  assert.equal(projectScopedVersionReading(makeTmpDir("quay-init-reg-absent-"), root, self).state, "not-evaluated");

  // ⑤ malformed JSON ⇒ not-evaluated.
  const bad = makeTmpDir("quay-init-reg-bad-");
  fs.mkdirSync(path.join(bad, ".claude", "plugins"), { recursive: true });
  fs.writeFileSync(path.join(bad, ".claude", "plugins", "installed_plugins.json"), "{not json");
  assert.equal(projectScopedVersionReading(bad, root, self).state, "not-evaluated");
});

test("plugin-version cross-check negative control: an unreadable/empty registry is not-evaluated, NEVER match", () => {
  const root = makeTmpDir("quay-init-pvneg-root-");
  // (a) the file is simply absent.
  const absent = projectScopedVersionReading(makeTmpDir("quay-init-pvneg-absent-"), root, "0.19.0");
  assert.notEqual(absent.state, "match", "an absent registry must never read as match");
  assert.equal(absent.state, "not-evaluated");
  assert.ok(absent.reason && absent.reason.length > 0, "not-evaluated must carry a reason — a blank one reads like 'fine'");
  // (b) the record EXISTS but carries no entry for this project (only someone else's project entry).
  const otherProject = projectScopedVersionReading(
    registryHome("pvneg-other", [REG_PROJECT("/some/other/project", "0.17.0")]),
    root,
    "0.19.0",
  );
  assert.equal(otherProject.state, "not-evaluated", "a foreign project's entry answers nothing about THIS project");
  // (c) a record with no legal version at all is the same reading as an absent one, not a match.
  assert.equal(projectScopedVersionReading(registryHome("pvneg-noversion", [{ scope: "project", projectPath: root }]), root, "0.19.0").state, "not-evaluated");
});

test("plugin-version cross-check: init WARNS naming BOTH versions and the scope, exit code UNCHANGED", () => {
  const proj = tmpDir("pv-mismatch");
  const home = registryHome("pv-mismatch", [REG_PROJECT(proj, "0.17.0"), REG_USER("0.19.0")]);
  const pluginRoot = fixturePluginRoot("0.19.0"); // init IS 0.19.0; the project will load 0.17.0

  const out = runQuayEnv(["init", "--plugin-root", pluginRoot], proj, { ...process.env, HOME: home });

  // ⛔ The warning is warn-ONLY: the exit code stays 0 (硬规则 12 — a reading must not block init).
  assert.equal(out.exitCode, 0, `the warning must not change init's exit code:\n${out.stdout}${out.stderr}`);
  assert.ok(out.stderr.includes("0.17.0"), `the effective (loaded) version must be named:\n${out.stderr}`);
  assert.ok(out.stderr.includes("0.19.0"), `init's own version must be named:\n${out.stderr}`);
  assert.ok(out.stderr.includes('"project"'), `the scope that decided the effective version must be named:\n${out.stderr}`);
  // …and init really did succeed (the warning is not a symptom of a half-run).
  assert.ok(fs.existsSync(path.join(proj, ".quay", "config.yml")), "the config was still written");
});

test("plugin-version cross-check negative control: a MATCHING registry prints NO warning (exit 0)", () => {
  const proj = tmpDir("pv-match");
  const home = registryHome("pv-match", [REG_USER("0.19.0")]);
  const pluginRoot = fixturePluginRoot("0.19.0");

  const out = runQuayEnv(["init", "--plugin-root", pluginRoot], proj, { ...process.env, HOME: home });
  assert.equal(out.exitCode, 0);
  assert.doesNotMatch(out.stderr, /will load quay plugin/, `a match must not warn:\n${out.stderr}`);
});

// ── gap-init-worktree-root-default-written-unnormalized ───────────────────────────────────────────
// The DEFAULT loop.worktree_root used to be built as a string template — `${repoRoot}/../<name>-worktrees`
// — which RESOLVES correctly but PERSISTS a literal `..` segment into .quay/config.yml. Every other
// path field (tasks_dir, repo_root, QUAY_NATIVE_*_DIR) is already canonical; this was the lone
// straggler, and a non-canonical path in config is a string-equality hazard for any consumer that
// compares paths by text. Three cases pin the three arms of the fix; a fourth pins the negative
// control that keeps the first one from being vacuous.

/** A workspace ON A REAL DISK with a detectable test command. `tmpDir()` is not usable here: the
 *  default worktree root must survive `validateWorktreeRoot`'s tmpfs probe, and the resolved tmp root
 *  is a host property we do not control. `uniqueDiskDir` (/var/tmp) is the file's existing
 *  disk-backed fixture, already used by the worktree-root tests above. */
function diskWorkspace(tag) {
  const d = uniqueDiskDir(`ws-${tag}`);
  seedDetectable(d);
  return d;
}

test("worktree_root default: a fresh init with NO --worktree-root persists the RESOLVED sibling — no '..' segment", () => {
  const ws = diskWorkspace("wtroot-default");
  const out = runQuayAllowFail(["init", "--root", ws], ws);
  assert.equal(out.exitCode, 0, `a fresh init must succeed:\n${out.stdout}${out.stderr}`);

  const doc = YAML.parse(fs.readFileSync(path.join(ws, ".quay", "config.yml"), "utf8"));
  const persisted = doc.loop.worktree_root;
  assert.equal(
    persisted,
    path.resolve(ws, "..", `${path.basename(ws)}-worktrees`),
    "the persisted default is the RESOLVED sibling of repo_root (repo_root defaults to the workspace root here)",
  );
  assert.doesNotMatch(String(persisted), /(^|\/)\.\.(\/|$)/, `the persisted path carries no '..' segment:\n${persisted}`);

  // NEGATIVE CONTROL for the assertion above: on this fixture the old string template produced a
  // DIFFERENT string, so `equal(…, path.resolve(…))` is not vacuously true of any path at all.
  // If these ever coincide the first assertion would pass without testing normalization.
  assert.notEqual(
    persisted,
    `${ws}/../${path.basename(ws)}-worktrees`,
    "the string template the fix replaced would have written a different (non-canonical) string here",
  );
});

test("worktree_root default: a SECOND init on the same workspace reports .quay/config.yml unchanged (idempotent)", () => {
  const ws = diskWorkspace("wtroot-idempotent");
  const cfgPath = path.join(ws, ".quay", "config.yml");

  const first = runQuayAllowFail(["init", "--root", ws], ws);
  assert.equal(first.exitCode, 0, `the first init must succeed:\n${first.stdout}${first.stderr}`);
  const afterFirst = fs.readFileSync(cfgPath, "utf8");

  const second = runQuayAllowFail(["init", "--root", ws], ws);
  assert.equal(second.exitCode, 0, `the re-run must succeed:\n${second.stdout}${second.stderr}`);
  assert.equal(fs.readFileSync(cfgPath, "utf8"), afterFirst, "a re-run leaves .quay/config.yml BYTE-identical");
  assert.match(
    second.stdout,
    /unchanged: \.quay\/config\.yml/,
    `the re-run must REPORT the config unchanged (not silently rewrite it):\n${second.stdout}`,
  );
});

test("worktree_root explicit: --worktree-root is persisted EXACTLY as given — never normalized", () => {
  const ws = diskWorkspace("wtroot-explicit");
  // Deliberately non-canonical: this is the same hazard class as the default the fix normalizes, so
  // it discriminates "the explicit arm is untouched" from "everything got resolve()d".
  const given = `${ws}/../${path.basename(ws)}-explicit-wt`;

  const out = runQuayAllowFail(["init", "--root", ws, "--worktree-root", given], ws);
  assert.equal(out.exitCode, 0, `an explicit --worktree-root must be accepted:\n${out.stdout}${out.stderr}`);

  const doc = YAML.parse(fs.readFileSync(path.join(ws, ".quay", "config.yml"), "utf8"));
  assert.equal(doc.loop.worktree_root, given, "the operator's spelling is persisted verbatim");
  assert.notEqual(path.resolve(given), given, "fixture: the given value IS non-canonical (the check is not vacuous)");
  assert.notEqual(doc.loop.worktree_root, path.resolve(given), "…and init did NOT normalize it (only the DEFAULT is normalized)");
});

test("worktree_root existing: a non-canonical value already in config is PRESERVED on re-run (documented preserve arm)", () => {
  // The write-side decision, pinned: an existing loop.worktree_root written by an older quay keeps its
  // spelling. Silently rewriting one of the four project-derived loop values would be an unrequested
  // edit to a file this command's doctrine is to preserve; what the fix guarantees is only that quay
  // never WRITES the `/../` spelling itself again.
  const ws = diskWorkspace("wtroot-existing");
  const legacy = `${ws}/../${path.basename(ws)}-legacy-wt`;

  const seed = runQuayAllowFail(["init", "--root", ws, "--worktree-root", legacy], ws);
  assert.equal(seed.exitCode, 0, `seed init must succeed:\n${seed.stdout}${seed.stderr}`);

  const rerun = runQuayAllowFail(["init", "--root", ws], ws); // no flag: existing value wins over the default
  assert.equal(rerun.exitCode, 0, `the re-run must succeed:\n${rerun.stdout}${rerun.stderr}`);
  const doc = YAML.parse(fs.readFileSync(path.join(ws, ".quay", "config.yml"), "utf8"));
  assert.equal(doc.loop.worktree_root, legacy, "an existing value is preserved verbatim, not rewritten to the canonical default");
});

test("printNextSteps: 'Workspace ready at:' is the --root ITSELF, and agrees with loop.repo_root (never the parent dir)", () => {
  // gap-init-summary-workspace-ready-prints-parent-dir. The pre-fix summary printed
  // `path.dirname(path.dirname(tasksDir))`, which equals the workspace only while the tasks dir is
  // literally `<root>/tasks` — i.e. the bug is INVISIBLE when `--root` is the CWD (init.ts's
  // `path.join(root, "tasks")` makes the two dirnames land back on root). So the fixture must make
  // `--root` a SUBDIR of the CWD, exactly as the reported cold start did
  // (`<parent>/<project>` under `<parent>` printed `<parent>`).
  const dir = tmpDir("ready-root"); // CWD: the PARENT
  const targetDir = path.join(dir, "subdir"); // --root: the workspace
  fs.mkdirSync(targetDir, { recursive: true });
  seedDetectable(targetDir);

  const out = runQuay(["init", "--root", targetDir], dir);
  const line = out.split("\n").find((l) => l.includes("Workspace ready at:"));
  assert.ok(line, `the summary must carry a "Workspace ready at:" line:\n${out}`);

  // (1) equals the --root value…
  assert.equal(line.trim(), `Workspace ready at: ${targetDir}`);
  // …and NOT its parent — the discriminating half. `dir` is what the pre-fix expression printed.
  assert.notEqual(line.trim(), `Workspace ready at: ${dir}`, "the parent dir must never be printed as the workspace");

  // (2) …and equals the persisted loop.repo_root, i.e. the summary does not contradict the config.
  const doc = YAML.parse(fs.readFileSync(path.join(targetDir, ".quay", "config.yml"), "utf8"));
  assert.equal(doc.loop.repo_root, targetDir, "loop.repo_root is the workspace root");
  assert.equal(line.trim().slice("Workspace ready at: ".length), doc.loop.repo_root);

  // Negative-control precondition (none of the above is vacuous): the fixture really does put the
  // root one level below the CWD, and the two candidate answers really do differ.
  assert.notEqual(dir, targetDir, "fixture: --root must be a SUBDIR of the CWD for this check to bite");
});


// ---------------------------------------------------------------------------
// The DECLINED-AUTO-COMMIT path (gap-quay-init-declined-auto-commit-leaves-doc-branch-unenforced)
//
// The gap: a non-interactive `quay init` on a 0-commit repository DECLINES its auto-commit (it must
// not commit a working tree it did not create), so there is no commit to fork the doc branch from.
// If the FIRST commit is then made by an EXTERNAL process, nothing re-judges the checkout and the
// main branch stays on the landing baseline `develop` permanently. The fix carries the unestablished
// invariant out of that run as a MACHINE-READABLE `pending` signal (a dedicated field + a greppable
// line), and adds a READ-ONLY check verb (`quay init --check-doc-branch`) that fails closed once a
// commit exists and the invariant is still broken.
//
// ⛔ Falsifiability: delete the `docBranchInvariant` attachment in `runInit` (or the CLI print) and
// every assertion below reads `undefined` / matches nothing. The negative half — the checker CAN
// return a non-violated reading — lives in branch-model.test.mjs (AC2 fixture) and in the
// violated⇒satisfied transition there.
// ---------------------------------------------------------------------------

test("DECLINED auto-commit on a 0-commit repo: the run carries a machine-readable PENDING doc-branch-invariant", () => {
  const { dir, g } = freshGitRepo("declined-pending", "develop");
  assert.throws(() => g("rev-parse", "--verify", "HEAD"), /./, "fixture: HEAD must be unborn");

  // ⛔ NO --auto-commit-config and NO --auto-commit-skip: the plain non-interactive run, i.e. the
  // exact path on which the auto-commit is DECLINED. (stdin is a pipe here, so `prompt` never
  // becomes interactive — the same condition as a loop/observer session.)
  // spawnSync throughout this test: BOTH streams are captured on success AND on a non-zero exit
  // (the DECLINED line goes to stderr by design, and a violated check writes its verdict to stdout
  // while exiting 1 — `runQuayAllowFail` keeps stdout only on the success path).
  const runCli = (args) => {
    const r = spawnSync("node", [quayBin, ...args], { cwd: dir, encoding: "utf8" });
    return { stdout: r.stdout ?? "", stderr: r.stderr ?? "", exitCode: r.status ?? 1 };
  };

  const out = runCli(["init", "--root", dir]);
  assert.equal(out.exitCode, 0, `a declined commit is not a failure:\n${out.stdout}${out.stderr}`);
  assert.match(out.stderr, /auto-commit: DECLINED/, "premise: the auto-commit really declined");
  assert.throws(() => g("rev-parse", "--verify", "HEAD"), /./, "premise: no commit was created");

  // (1) The signal: a stable token + enumerated state + reason — greppable, not the generic prose.
  assert.match(
    out.stdout,
    /^doc-branch-invariant: PENDING \(reason: no-commits-yet\)/m,
    `the unestablished invariant must be a distinct machine-readable state:\n${out.stdout}`,
  );
  // …and it is NOT dressed as either of the two states it must be distinguishable from.
  assert.doesNotMatch(out.stdout, /doc-branch-invariant: SATISFIED/);
  assert.doesNotMatch(out.stdout, /doc-branch-invariant: VIOLATED/);
  // The remedy is named, so the operator's next action is not a guess.
  assert.match(out.stdout, /quay init --doc-branch-name author/);

  // (2) The SAME reading through the JSON document — no prose parsing required by a caller.
  const j = runCli(["init", "--json", "--root", dir]);
  assert.equal(j.exitCode, 0, j.stderr);
  const doc = JSON.parse(j.stdout);
  assert.equal(doc.docBranchInvariant.state, "pending");
  assert.equal(doc.docBranchInvariant.reason, "no-commits-yet");
  assert.equal(doc.docBranchInvariant.ok, true, "pending is not a failure — it is an unestablished invariant");
  assert.match(doc.docBranchInvariant.remedy, /quay init --doc-branch-name author/);

  // (3) The standalone check verb agrees on the same repository, and exits 0 (no verdict = no failure).
  const chk = runCli(["init", "--check-doc-branch", "--root", dir]);
  assert.equal(chk.exitCode, 0, `pending must not exit non-zero:\n${chk.stdout}${chk.stderr}`);
  assert.match(chk.stdout, /doc-branch-invariant: PENDING/);

  // (4) ⛔ THE GAP ITSELF: an EXTERNAL process creates the first commit. The invariant is now
  // violated, and the check verb fails closed — this is the state that used to be silent forever.
  g("add", "-A");
  g("commit", "-q", "-m", "quay workspace laydown: init six-file config surface");
  assert.equal(g("symbolic-ref", "--short", "HEAD"), "develop", "premise: the checkout is still on the baseline");
  assert.equal(g("branch", "--list", "author"), "", "premise: still no doc branch");

  const afterExternalCommit = runCli(["init", "--check-doc-branch", "--root", dir]);
  assert.equal(afterExternalCommit.exitCode, 1, `the broken invariant must now fail closed:\n${afterExternalCommit.stdout}`);
  assert.match(afterExternalCommit.stdout, /doc-branch-invariant: VIOLATED \(reason: on-baseline-no-doc-branch\)/);

  // (5) …and the remedy the output names really repairs it, on a REAL repository object.
  const remedy = runCli(["init", "--root", dir, "--doc-branch-name", "author", "--auto-commit-skip"]);
  assert.equal(remedy.exitCode, 0, `${remedy.stdout}${remedy.stderr}`);
  assert.equal(g("symbolic-ref", "--short", "HEAD"), "author");
  const final = runCli(["init", "--check-doc-branch", "--root", dir]);
  assert.equal(final.exitCode, 0, `the repaired repo must check OK:\n${final.stdout}`);
  assert.match(final.stdout, /doc-branch-invariant: SATISFIED/);
});

// ---------------------------------------------------------------------------
// The PENDING verdict must be visible where an automated consumer LOOKS
// (gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config)
//
// Measured 2026-12-17 on a real onboarding: the session ran
//   `quay init --root . --test-command 'npm test' > out 2>&1; tail -30 out`
// and the `doc-branch-invariant: PENDING` line + its remedy sat at lines 8-12 of a long report —
// `tail -30` showed only `Next steps` and `Workspace ready at: …`, exit code 0. So "the branch model
// was never established" and success were the SAME reading for the one consumer that decides whether
// to go on. The fix carries the verdict into the summary's LAST block; these tests read the tail, not
// the whole stream, because the whole-stream reading is exactly what was already passing.
// ---------------------------------------------------------------------------

/** Both streams + the exit code on success AND failure (`runQuayAllowFail` drops stderr on a red). */
function runQuayBoth(args, cwd) {
  const r = spawnSync("node", [quayBin, ...args], { cwd, encoding: "utf8" });
  return { stdout: r.stdout ?? "", stderr: r.stderr ?? "", exitCode: r.status ?? 1 };
}

test("AC1: a 0-commit non-interactive init puts PENDING + a runnable remedy in the tail-30 summary; --require-branch-model exits 1", () => {
  const { dir, g } = freshGitRepo("require-pending", "develop");
  assert.throws(() => g("rev-parse", "--verify", "HEAD"), /./, "fixture: HEAD is unborn");

  const out = runQuayBoth(["init", "--root", dir], dir);
  assert.equal(out.exitCode, 0, `a commit-less repo is not a failure:\n${out.stdout}${out.stderr}`);
  // ⛔ Read the LAST 30 LINES — the width the reported consumer actually sees.
  const tail = out.stdout.split("\n").slice(-30).join("\n");
  assert.match(
    tail,
    /doc-branch-invariant: PENDING \(reason: no-commits-yet\)/,
    `the PENDING verdict must reach the summary's tail:\n${tail}`,
  );
  // …with the remedy, and a RUNNABLE command in it (not a prose hint).
  assert.match(tail, /remedy: .*commit the laid-down workspace/);
  assert.match(tail, /`quay init --doc-branch-name \w+`/, `the remedy must name a real command:\n${tail}`);
  // The summary is the LAST block: the verdict is after `Tasks dir:`.
  const summary = out.stdout.slice(out.stdout.lastIndexOf("Next steps:"));
  assert.ok(summary.includes("doc-branch-invariant: PENDING"), "the verdict belongs to the closing block");

  // …and the strict gate turns that SAME state into a non-zero exit, which is what a script gates on.
  const req = runQuayBoth(["init", "--root", dir, "--require-branch-model"], dir);
  assert.equal(req.exitCode, 1, `pending must fail a required branch model:\n${req.stdout}${req.stderr}`);
  assert.match(req.stderr, /--require-branch-model: doc-branch-invariant: PENDING/);
});

test("AC2: a committed repo whose main checkout is on the doc branch has a QUIET summary and --require-branch-model exits 0", () => {
  const { dir, g } = freshGitRepo("require-satisfied", "main", { commit: true });
  g("checkout", "-q", "-b", "author");

  const out = runQuayBoth(["init", "--root", dir, "--auto-commit-skip"], dir);
  assert.equal(out.exitCode, 0, `${out.stdout}${out.stderr}`);
  const summary = out.stdout.slice(out.stdout.lastIndexOf("Next steps:"));
  assert.ok(summary.length > 0, `the summary block must exist:\n${out.stdout}`);
  // ⛔ `satisfied` is SILENT here: nothing to act on, so the tail carries no verdict at all.
  assert.doesNotMatch(summary, /doc-branch-invariant:/, `a satisfied invariant must not add a summary line:\n${summary}`);
  assert.doesNotMatch(summary, /remedy:/);

  const req = runQuayBoth(["init", "--root", dir, "--require-branch-model"], dir);
  assert.equal(req.exitCode, 0, `a satisfied invariant must pass:\n${req.stdout}${req.stderr}`);
  // The read-only gate prints the reading it judged (visible ≠ executed).
  assert.doesNotMatch(req.stdout + req.stderr, /--require-branch-model: doc-branch-invariant:/);
});

test("AC3 (negative control): --check-doc-branch keeps its own exit codes AND its --json field set", () => {
  // pending ⇒ 0 (a withheld verdict is not a violation) …
  const pending = freshGitRepo("check-pending", "develop");
  const p = runQuayBoth(["init", "--check-doc-branch", "--root", pending.dir], pending.dir);
  assert.equal(p.exitCode, 0, `${p.stdout}${p.stderr}`);
  assert.match(p.stdout, /^doc-branch-invariant: PENDING \(reason: no-commits-yet\)/m);

  // … violated ⇒ 1 …
  const violated = freshGitRepo("check-violated", "develop", { commit: true });
  const v = runQuayBoth(["init", "--check-doc-branch", "--root", violated.dir], violated.dir);
  assert.equal(v.exitCode, 1, `${v.stdout}${v.stderr}`);
  assert.match(v.stdout, /^doc-branch-invariant: VIOLATED \(reason: on-baseline-no-doc-branch\)/m);

  // … and the `--json` document keeps exactly the same fields (the enum, never prose).
  const j = runQuayBoth(["init", "--check-doc-branch", "--json", "--root", violated.dir], violated.dir);
  assert.equal(j.exitCode, 1, j.stderr);
  const doc = JSON.parse(j.stdout);
  assert.deepEqual(
    Object.keys(doc).sort(),
    [
      "baseline",
      "behindBaseline",
      "check",
      "checkedOut",
      "detail",
      "docBranch",
      "docBranchSha",
      "notEvaluated",
      "ok",
      "reason",
      "remedy",
      "state",
    ],
    "the --json field set is unchanged by the new flag",
  );
  assert.equal(doc.check, "doc-branch-invariant");
  assert.equal(doc.state, "violated");
  assert.equal(doc.notEvaluated, false);

  // ⛔ The two verdict verbs are two exit-code contracts over ONE reading: asking for both is
  // refused, not silently resolved in favour of either.
  const both = runQuayBoth(["init", "--check-doc-branch", "--require-branch-model", "--root", violated.dir], violated.dir);
  assert.equal(both.exitCode, 1, both.stderr);
  assert.match(both.stderr, /two different exit-code contracts/);
});

// ══ gap-quay-init-retire-project-plugin-link — `.quay/plugin` is RETIRED ═══════════════════════════
//
// Human ruling 2026-10-25: `/quay:init` no longer CREATES the project-internal guidance link. The link
// was a SECOND version resolver beside the session layer's plugin-scope rule, and the two diverge by
// construction (measured 2026-10-06: the link sat at 0.14.0 while every session loaded 0.15.0). The
// migration is: a symlink an older init left behind is DELETED; a regular file/directory at that name
// is the USER's content — refused, byte-identical; nothing there ⇒ absent.
//
// ⛔ Every assertion below drives the REAL CLI (`quay init`) against a temporary workspace with the
// real `.quay/config.yml` the first run lays down — a unit test of the function alone would pass while
// the step sat uncalled (硬规则 4 推论三: "implemented" is not "wired").

const pluginLinkPath = (ws) => path.join(ws, ".quay", "plugin");
const sha256 = (p) => createHash("sha256").update(fs.readFileSync(p)).digest("hex");

/** A real, init-able workspace: detectable test command + a FIRST init that lays the config surface. */
function retiredWorkspace(tag) {
  const ws = tmpDir(tag);
  const root = fixturePluginRoot("0.23.0");
  const r = spawnSync("node", [quayBin, "init", "--json", "--root", ws, "--plugin-root", root, "--auto-commit-skip"], { cwd: ws, encoding: "utf8" });
  assert.equal(r.status, 0, `the baseline init must succeed:\n${r.stdout}\n${r.stderr}`);
  return { ws, pluginRoot: root };
}

test("AC1 (retire) — a real init does NOT create `.quay/plugin`; the report says `absent`", () => {
  const { ws, pluginRoot } = retiredWorkspace("retire-ac1");
  assert.throws(() => fs.lstatSync(pluginLinkPath(ws)), /ENOENT/, "⛔ init must not create the link");
  // `ls -la` reading (the AC asks for it): no `.quay/plugin` entry at all.
  const listing = fs.readdirSync(path.join(ws, ".quay")).sort();
  assert.ok(!listing.includes("plugin"), `the .quay dir must carry no plugin entry (got: ${listing.join(", ")})`);

  const report = JSON.parse(
    spawnSync("node", [quayBin, "init", "--json", "--root", ws, "--plugin-root", pluginRoot, "--auto-commit-skip"], { cwd: ws, encoding: "utf8" }).stdout,
  );
  assert.equal(report.pluginLink.state, "absent", "a project with no link reports `absent` (a reading, not a skip)");
  assert.equal(report.pluginLink.path, pluginLinkPath(ws));
});

test("AC2 (retire) — a symlink left by an older init is DELETED and reported `retired`", () => {
  const { ws, pluginRoot } = retiredWorkspace("retire-ac2");
  const link = pluginLinkPath(ws);
  const oldTarget = fixturePluginRoot("0.14.0");
  fs.symlinkSync(oldTarget, link);
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true, "premise: the old-style link is present");
  assert.equal(fs.readlinkSync(link), oldTarget);

  const r = spawnSync("node", [quayBin, "init", "--json", "--root", ws, "--plugin-root", pluginRoot, "--auto-commit-skip"], { cwd: ws, encoding: "utf8" });
  assert.equal(r.status, 0, `the upgrade must succeed:\n${r.stdout}\n${r.stderr}`);
  assert.throws(() => fs.lstatSync(link), /ENOENT/, "⛔ the link must be GONE, not re-pointed");
  const report = JSON.parse(r.stdout);
  assert.equal(report.pluginLink.state, "retired");
  assert.equal(report.pluginLink.target, oldTarget, "the reading names what it removed");
});

test("AC3 (retire) — a regular DIRECTORY at the path is refused, byte-identical", () => {
  const { ws, pluginRoot } = retiredWorkspace("retire-ac3-dir");
  const link = pluginLinkPath(ws);
  fs.mkdirSync(link);
  fs.writeFileSync(path.join(link, "user-file.txt"), "the user's content\n");
  const before = sha256(path.join(link, "user-file.txt"));

  const r = spawnSync("node", [quayBin, "init", "--json", "--root", ws, "--plugin-root", pluginRoot, "--auto-commit-skip"], { cwd: ws, encoding: "utf8" });
  assert.equal(r.status, 0, `init must still succeed:\n${r.stdout}\n${r.stderr}`);
  assert.equal(fs.lstatSync(link).isDirectory(), true, "⛔ the directory must still be there");
  assert.equal(sha256(path.join(link, "user-file.txt")), before, "⛔ and its content byte-identical");
  const report = JSON.parse(r.stdout);
  assert.equal(report.pluginLink.state, "refused");
  assert.match(report.pluginLink.reason, /\.quay\/plugin/, "the reason NAMES the path");
  assert.equal(r.stderr.includes("REFUSED"), true, `the human line must say so:\n${r.stderr}`);
});

test("AC3 (retire) — a regular FILE at the path is refused, byte-identical", () => {
  const { ws, pluginRoot } = retiredWorkspace("retire-ac3-file");
  const link = pluginLinkPath(ws);
  fs.writeFileSync(link, "not a link\n");
  const before = sha256(link);

  const r = spawnSync("node", [quayBin, "init", "--json", "--root", ws, "--plugin-root", pluginRoot, "--auto-commit-skip"], { cwd: ws, encoding: "utf8" });
  assert.equal(r.status, 0, `init must still succeed:\n${r.stdout}\n${r.stderr}`);
  assert.equal(fs.lstatSync(link).isFile(), true, "⛔ the file must still be there");
  assert.equal(sha256(link), before, "⛔ and byte-identical");
  const report = JSON.parse(r.stdout);
  assert.equal(report.pluginLink.state, "refused");
  assert.match(report.pluginLink.reason, /regular file/);
});

test("AC4 (retire) — `absent` / `retired` / `refused` are three DISTINCT readings; refused is not not-evaluated", () => {
  // The three states come from the same real function over three real disk states (not hand-built).
  const absent = retireProjectPluginLink({ wsRoot: tmpDir("retire-ac4-absent"), dryRun: false, log: () => {} });
  const wsLink = tmpDir("retire-ac4-link");
  fs.mkdirSync(path.join(wsLink, ".quay"), { recursive: true });
  fs.symlinkSync("/nonexistent/plugin-tree", pluginLinkPath(wsLink));
  const retired = retireProjectPluginLink({ wsRoot: wsLink, dryRun: false, log: () => {} });
  const wsDir = tmpDir("retire-ac4-dir");
  fs.mkdirSync(pluginLinkPath(wsDir), { recursive: true });
  const refused = retireProjectPluginLink({ wsRoot: wsDir, dryRun: false, log: () => {} });

  assert.deepEqual([absent.state, retired.state, refused.state], ["absent", "retired", "refused"]);
  assert.equal(new Set([absent.state, retired.state, refused.state]).size, 3, "⛔ the three must be mutually distinct");
  assert.notEqual(refused.state, "not-evaluated", "⛔ refused is a DECIDED state, never the undecidable one");
  assert.notEqual(refused.state, "not-run", "⛔ …and never 'nobody looked'");
  assert.equal(typeof refused.reason, "string");
  // A second run after retirement is `absent` — the step is idempotent, and it does not keep claiming
  // it retired something (硬规则 4b: a reading that can only ever say one thing is not a reading).
  assert.equal(retireProjectPluginLink({ wsRoot: wsLink, dryRun: false, log: () => {} }).state, "absent");
});

test("AC5 (retire) — `--dry-run` reports on all three inputs and writes NOTHING", () => {
  const mk = (tag, seed) => {
    const ws = tmpDir(tag);
    fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
    seed(ws);
    return ws;
  };
  const linkWs = mk("retire-ac5-link", (ws) => fs.symlinkSync("/nonexistent/plugin-tree", pluginLinkPath(ws)));
  const dirWs = mk("retire-ac5-dir", (ws) => { fs.mkdirSync(pluginLinkPath(ws)); fs.writeFileSync(path.join(pluginLinkPath(ws), "f"), "x"); });
  const fileWs = mk("retire-ac5-file", (ws) => fs.writeFileSync(pluginLinkPath(ws), "y"));
  const bareWs = tmpDir("retire-ac5-bare");

  const reading = (ws) => retireProjectPluginLink({ wsRoot: ws, dryRun: true, log: () => {} });
  assert.equal(reading(linkWs).state, "would-retire", "⛔ a dry run must NOT claim it deleted anything");
  assert.equal(fs.lstatSync(pluginLinkPath(linkWs)).isSymbolicLink(), true, "and the link is still there");
  assert.equal(reading(dirWs).state, "refused");
  assert.equal(reading(fileWs).state, "refused");
  assert.equal(reading(bareWs).state, "absent");
  assert.equal(fs.readFileSync(path.join(pluginLinkPath(dirWs), "f"), "utf8"), "x", "directory content untouched");
  assert.equal(fs.readFileSync(pluginLinkPath(fileWs), "utf8"), "y", "file content untouched");

  // …and the SAME through the real CLI's `--dry-run`, on an existing workspace.
  const { ws } = retiredWorkspace("retire-ac5-cli");
  fs.symlinkSync("/nonexistent/plugin-tree", pluginLinkPath(ws));
  const r = spawnSync("node", [quayBin, "init", "--json", "--dry-run", "--root", ws], { cwd: ws, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).pluginLink.state, "would-retire");
  assert.equal(fs.lstatSync(pluginLinkPath(ws)).isSymbolicLink(), true, "⛔ --dry-run left it alone");
});

test("closed set — `.quay/plugin` is NOT a member init lays down any more", () => {
  const { ws } = retiredWorkspace("retire-closedset");
  const walk = [];
  const visit = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) visit(p);
      else walk.push(path.relative(ws, p));
    }
  };
  visit(ws);
  assert.ok(!walk.includes(path.join(".quay", "plugin")), `the link must not be laid down (got: ${walk.join(", ")})`);
  // The closure assertion (`quay-init-closure-assertion.ts`) records `isFile()` only, so a symlink was
  // never counted as a member. Pin the CONSEQUENCE the retirement depends on: an old link, if one is
  // present, is removed by the next init and therefore cannot survive into the closed set either.
  assert.throws(() => fs.lstatSync(pluginLinkPath(ws)), /ENOENT/);
});
