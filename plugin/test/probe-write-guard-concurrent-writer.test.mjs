// @test-group engine
// Witness for gap-meta-probe-write-guard: the FILE-ONLY guard must not void a whole semantic round
// because ANOTHER mechanism wrote a tracked carrier while the probe was running.
//
// Defect (production, 5 recorded rounds — see .quay/meta-driver-round.jsonl): the guard compared
// before/after `git status --porcelain` sets and called every newly-dirty file the probe's own
// write. A concurrent driver flipping a task file (the 2026-12-20 violation was
// `tasks/gap-ac1024-role-carrier-criterion-address-binding.md`, owned by another mechanism) made
// the round `state:failed` and silently dropped every proposal/decision/task from that round.
//
// Fix under test: writes on paths whose write face is another mechanism (tasks/goals/adr/meta
// stores, `.quay/` runtime carriers) are ATTRIBUTED, recorded in the fact, and do not void the
// round; a write the probe itself makes anywhere else still voids it (negative arms below).
// Both arms are required: the concurrent arm alone would pass for a guard that never fails.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  EXTERNALLY_WRITTEN_PREFIXES,
  attributeProbeWriteViolations,
  isExternallyWrittenPath,
  probeWriteViolations,
  snapshotTrackedChanges,
} from "../scripts/probe-write-guard.ts";
import { runMetaRound } from "../scripts/meta-driver.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.join(HERE, "..");
const REPO_ROOT = path.join(PLUGIN_ROOT, "..");

/** A real git workspace: guards read `git status`, so a bare temp dir is not a fixture. */
function mkRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "probe-write-guard-"));
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "witness@example.invalid");
  git("config", "user.name", "witness");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  const taskFile = path.join(root, "tasks", "another-mechanism-owns-this.md");
  const probeFile = path.join(root, "plugin", "scripts", "probe-owned.ts");
  fs.writeFileSync(taskFile, "---\nid: another-mechanism-owns-this\n---\n## Finding\nv1\n");
  fs.writeFileSync(probeFile, "// tracked source the probe must never touch\nexport const x = 1;\n");
  git("add", "-A");
  git("commit", "-qm", "fixture");
  return { root, git, taskFile, probeFile };
}

test("concurrent writer: another mechanism's task-file write during the spawn is attributed, never blamed on the probe", () => {
  const { root, taskFile } = mkRepo();
  try {
    const before = snapshotTrackedChanges(root);
    assert.ok(before instanceof Set);
    assert.equal(before.size, 0, "fixture starts clean — every later dirty path is new");

    // Simulates a resident driver/task-ABI write landing while the probe is in flight.
    fs.writeFileSync(taskFile, "---\nid: another-mechanism-owns-this\nstatus: done\n---\n## Finding\nv2\n");

    const attribution = attributeProbeWriteViolations(before, snapshotTrackedChanges(root));
    assert.ok(attribution !== null);
    assert.deepEqual(attribution.violations, [], "a concurrent carrier write must not void the round");
    assert.deepEqual(attribution.externallyWritten, ["tasks/another-mechanism-owns-this.md"],
      "the attributed write must be RECORDED, not silently swallowed (hard rule 3b/9)");
    // Documents the pre-fix behaviour this task removes: the raw difference called it a violation.
    assert.deepEqual(probeWriteViolations(before, snapshotTrackedChanges(root)),
      ["tasks/another-mechanism-owns-this.md"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("negative arm: the probe's own write to a tracked non-carrier file still voids the round", () => {
  const { root, probeFile } = mkRepo();
  try {
    const before = snapshotTrackedChanges(root);
    fs.writeFileSync(probeFile, "// the probe edited a tracked source file\nexport const x = 2;\n");

    const attribution = attributeProbeWriteViolations(before, snapshotTrackedChanges(root));
    assert.ok(attribution !== null);
    assert.deepEqual(attribution.violations, ["plugin/scripts/probe-owned.ts"],
      "a write outside every ABI/runtime carrier is still fail-closed");
    assert.deepEqual(attribution.externallyWritten, [], "and it is NOT attributed to another mechanism");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("negative arm: an unreadable snapshot stays null — 'not evaluable' is never reported as 'no violation'", () => {
  const { root } = mkRepo();
  try {
    // A non-git directory is the readable negative control for `snapshotTrackedChanges ⇒ null`.
    const nonGit = fs.mkdtempSync(path.join(os.tmpdir(), "probe-write-guard-nogit-"));
    try {
      assert.equal(snapshotTrackedChanges(nonGit), null);
      assert.equal(attributeProbeWriteViolations(snapshotTrackedChanges(nonGit), snapshotTrackedChanges(root)), null);
      assert.equal(attributeProbeWriteViolations(snapshotTrackedChanges(root), snapshotTrackedChanges(nonGit)), null);
      assert.equal(attributeProbeWriteViolations(null, null), null);
    } finally {
      fs.rmSync(nonGit, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("external write faces are enumerated by DIRECTORY prefix (not by a filename keyword)", () => {
  for (const rel of ["tasks/x.md", "goals/GOAL-001.md", "adr/ADR-001-x.md", "meta/META-1.md", ".quay/driver-state.json"]) {
    assert.ok(isExternallyWrittenPath(rel), `${rel} must be a declared external write face`);
  }
  assert.deepEqual([...EXTERNALLY_WRITTEN_PREFIXES], ["tasks/", "goals/", "adr/", "meta/", ".quay/"]);
  for (const rel of ["plugin/scripts/tasks-helper.ts", "docs/tasks.md", "tasks.md", "README.md"]) {
    assert.ok(!isExternallyWrittenPath(rel), `${rel} merely mentions a carrier name — it is not one`);
  }
});

test("concurrent writer during a real meta round: the round keeps its proposals and records the attribution", async () => {
  const { root } = mkRepo();
  try {
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    // The round's mechanical half resolves the goal CLI through `<root>/packages`; a symlink to
    // this checkout keeps the REAL assembly path (⛔ no copied source, ⛔ no skipped readings).
    fs.symlinkSync(path.join(REPO_ROOT, "packages"), path.join(root, "packages"));
    const taskFile = path.join(root, "tasks", "another-mechanism-owns-this.md");
    // The write must come from a DIFFERENT process (the concurrent driver), not from the probe's
    // own body — otherwise the witness would only re-test "the probe wrote something".
    const writerScript =
      `require("node:fs").writeFileSync(${JSON.stringify(taskFile)}, "---\\nid: another-mechanism-owns-this\\nstatus: done\\n---\\n## Finding\\nv2\\n")`;
    const probeScript = [
      `require("node:child_process").execFileSync(process.execPath, ["-e", ${JSON.stringify(writerScript)}]);`,
      `process.stdout.write(JSON.stringify({`,
      `  divergences: [],`,
      `  proposals: [{ goal: "GOAL-001", title: "t", criterion: "c", expect: "e", origin: "witness" }],`,
      `  decisions: [], autoDrive: [],`,
      `}));`,
    ].join("\n");

    const { fact } = await runMetaRound({
      root,
      focus: "probe-write-guard witness",
      noLlm: false,
      k: 1,
      dryRun: true,
      pluginRoot: PLUGIN_ROOT,
      probeArgv: () => [process.execPath, "-e", probeScript],
    });

    assert.equal(fact.state, "verified", `the concurrent carrier write must not void the round: ${fact.reason}`);
    assert.equal(fact.value.probeWroteFiles, undefined, "no file may be blamed on the probe");
    assert.deepEqual(fact.value.probeWritesAttributedToOtherMechanisms,
      ["tasks/another-mechanism-owns-this.md"], "the other mechanism's write stays visible in the round fact");
    assert.equal(fact.value.proposalsOffered, 1, "the probe's output was parsed — the round was not dropped");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
