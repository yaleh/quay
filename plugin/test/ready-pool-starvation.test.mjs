// @test-group engine
// ready-pool-starvation.test.mjs — the READ-ONLY starvation reading
// (tasks/gap-ready-pool-starvation-readings).
//
// The loop reported "the ready pool is empty" as ONE number (pool=0) — the reason classes and the
// blocked tasks behind it were only obtainable by reading ~3400 task bodies by hand. This test pins
// the mechanism that answers it: every non-terminal task lands in EXACTLY ONE reason class, the
// classes add up to the excluded total (the `starvation-partition` invariant), the five named classes
// (parked / needs-human / touches-missing / deps-unmet / non-dispatchable-label) count exactly, and
// an unreadable input reads NOT-EVALUATED instead of zero.
//
// AC1 five classes counted · AC2 production total + top-N · AC3 unreadable ⇒ evaluated:false (no
// zero-fill) · AC4 node --test · AC5 catalog declaration · AC6 scoped gate
// Contract control: removing a PARKED marker removes the task from the `parked` count; restoring it
// puts the count back.
//
// Run: scripts/test.sh plugin/test/ready-pool-starvation.test.mjs
//   or: node --test plugin/test/ready-pool-starvation.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

import { fourArtifactBody, makeWorkspace, writeTask } from "./helpers/ready-pool-check-harness.mjs";
import {
  ACTIONABLE_RANK,
  REASON_PRECEDENCE,
  acOpenReading,
  analyzeStarvation,
  classifyStarvation,
  parkedMarkerLine,
} from "../../plugin/scripts/ready-pool-starvation.ts";

const SCRIPT = fileURLToPath(new URL("../../plugin/scripts/ready-pool-starvation.ts", import.meta.url));

/** A task file carrying a `depends_on:` relation edge (the shared harness writer has no such field).
 *  Kept local and explicit rather than widening the 22-shard harness for one field. */
function writeDepTask(root, id, { status = "ready", deps = [], labels = ["gap"], body }) {
  const fm = ["---", `id: ${id}`, `title: fixture ${id}`, `status: ${status}`, "labels:", ...labels.map((l) => `  - ${l}`), "parent: null", "children: []", "depends_on:", ...deps.map((d) => `  - ${d}`), "extra:", "  schema: v1", "---"].join("\n");
  fs.writeFileSync(path.join(root, "tasks", `${id}.md`), `${fm}\n\n${body}`);
}

/** The five-class fixture. Each blocked task is constructed so exactly ONE class can fire, so the
 *  per-class counts are a genuine reading and not an artifact of the precedence order. */
function fiveReasonFixture(t, tag) {
  const root = makeWorkspace(tag);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "code", "landed.ts"), "export const landed = 1;\n");
  const okTouches = ["- code/landed.ts", "- tasks/gap-self.md"];

  // — the five named classes (AC1) —
  writeTask(root, "gap-parked", {
    status: "ready",
    labels: ["gap"],
    body: "> **PARKED (outer ruling) — execution suspended.**\n\n" + fourArtifactBody({ touches: okTouches }),
  });
  writeTask(root, "gap-needs-human", {
    status: "needs-human",
    labels: ["gap"],
    body: fourArtifactBody({ touches: okTouches }),
  });
  writeTask(root, "gap-touches-missing", {
    status: "ready",
    labels: ["gap"],
    body: fourArtifactBody({ touches: ["- code/does-not-exist.ts"] }),
  });
  writeDepTask(root, "gap-deps-unmet", {
    deps: ["gap-todo-eligible"],
    body: fourArtifactBody({ touches: okTouches }),
  });
  writeTask(root, "gap-label-fixture", {
    status: "ready",
    labels: ["fixture"],
    body: fourArtifactBody({ touches: okTouches }),
  });

  // — the rest of the partition (reachable classes, not fixture padding) —
  writeTask(root, "gap-compound", {
    status: "todo",
    labels: ["gap"],
    role: "compound",
    body: fourArtifactBody({ touches: okTouches }),
  });
  writeTask(root, "gap-todo-eligible", {
    status: "todo",
    labels: ["gap"],
    body: fourArtifactBody({ touches: okTouches }),
  });
  writeTask(root, "gap-weird-status", {
    status: "blocked-legacy",
    labels: ["gap"],
    body: fourArtifactBody({ touches: okTouches }),
  });

  // — dispatchable + terminal controls —
  writeTask(root, "gap-dispatchable", {
    status: "ready",
    labels: ["gap"],
    body: fourArtifactBody({ touches: ["- code/landed.ts", "- tasks/gap-dispatchable.md"] }),
  });
  writeTask(root, "gap-done", { status: "done", labels: ["gap"], body: fourArtifactBody({ touches: okTouches }) });
  writeTask(root, "gap-superseded", { status: "superseded", labels: ["gap"], body: fourArtifactBody({ touches: okTouches }) });

  return root;
}

test("AC1: the five named reason classes each count exactly once, and the partition sums", (t) => {
  const root = fiveReasonFixture(t, "five");
  const report = analyzeStarvation({ tasksDir: path.join(root, "tasks"), root, top: 10 });

  assert.equal(report.evaluated, true, `expected an evaluated report, got ${report.reason}`);

  // The five AC1 classes — each fixture task fires exactly one of them.
  assert.equal(report.reasons.parked, 1, "parked");
  assert.equal(report.reasons["needs-human"], 1, "needs-human");
  assert.equal(report.reasons["touches-missing"], 1, "touches-missing");
  assert.equal(report.reasons["deps-unmet"], 1, "deps-unmet");
  assert.equal(report.reasons["non-dispatchable-label"], 1, "non-dispatchable-label");

  // The rest of the partition.
  assert.equal(report.reasons["compound-role"], 1, "compound-role");
  assert.equal(report.reasons["todo-awaiting-promotion"], 1, "todo-awaiting-promotion");
  assert.equal(report.reasons.unknown, 1, "unknown (a status outside the five-word lifecycle)");

  // Invariant `starvation-partition`: every excluded task landed on exactly one reason.
  assert.equal(report.total, 8, "total is the sum of the class counts");
  assert.equal(report.excludedTotal, 8, "eight non-terminal tasks are blocked");
  assert.equal(
    report.total,
    Object.values(report.reasons).reduce((a, n) => a + n, 0),
    "total === sum(reasons)",
  );
  assert.equal(report.excludedTotal, report.total, "sum(reasons) === excludedTotal");

  // The reason vocabulary is enumerated: every class is PRESENT (an absent key would let a missing
  // class read as "no starvation there").
  for (const r of REASON_PRECEDENCE) assert.ok(r in report.reasons, `reasons.${r} is reported`);
  assert.equal(Object.keys(report.reasons).length, REASON_PRECEDENCE.length);

  // A ready task that fails every blocking check is dispatchable, NOT starved.
  assert.deepEqual(report.dispatchable, ["gap-dispatchable"]);

  // Terminal tasks never enter the population (hard rule 3b: "done" is not a starvation class).
  assert.equal(report.scanned, 11, "all 11 files were scanned");
  assert.equal(report.population.todo, 2);
  assert.equal(report.population.ready, 5);
  assert.equal(report.population["needs-human"], 1);
  assert.equal(report.population.other, 1, "the unrecognized status row is counted, not dropped");

  // topBlocked is ordered by actionability, then id — deterministic.
  const ranks = report.topBlocked.map((b) => ACTIONABLE_RANK[b.reason]);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), "topBlocked is actionability-ordered");
  assert.ok(report.topBlocked.every((b) => typeof b.id === "string" && typeof b.detail === "string"));
});

test("AC1/precedence: a task matching several classes lands on the FIRST one, never two", (t) => {
  const root = makeWorkspace("precedence");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // needs-human + PARKED + fixture label + unmet dep + missing touches: all five at once.
  writeDepTask(root, "gap-all-five", {
    status: "needs-human",
    deps: ["gap-missing-dep"],
    labels: ["fixture"],
    body: "> **PARKED**\n\n" + fourArtifactBody({ touches: ["- code/nope.ts"] }),
  });
  const report = analyzeStarvation({ tasksDir: path.join(root, "tasks"), root, top: 10 });
  assert.equal(report.evaluated, true);
  assert.equal(report.reasons["needs-human"], 1, "an explicit human gate outranks every body/kind signal");
  assert.equal(report.excludedTotal, 1, "one task, one reason — never double-counted");
  for (const r of REASON_PRECEDENCE) {
    if (r !== "needs-human") assert.equal(report.reasons[r], 0, `${r} must be 0`);
  }
});

test("control: removing the PARKED marker removes the task from `parked`; restoring puts it back", (t) => {
  const root = fiveReasonFixture(t, "control");
  const tasksDir = path.join(root, "tasks");
  const parkedPath = path.join(tasksDir, "gap-parked.md");
  const before = fs.readFileSync(parkedPath, "utf8");

  const baseline = analyzeStarvation({ tasksDir, root, top: 10 });
  assert.equal(baseline.reasons.parked, 1, "baseline: one parked task");

  fs.writeFileSync(parkedPath, before.replace(/> \*\*PARKED[^\n]*\n\n/, ""));
  const unmarked = analyzeStarvation({ tasksDir, root, top: 10 });
  assert.equal(unmarked.reasons.parked, 0, "the PARKED count drops when the marker is removed");
  assert.ok(unmarked.dispatchable.includes("gap-parked"), "the task becomes dispatchable, not unknown");
  assert.equal(unmarked.excludedTotal, baseline.excludedTotal - 1, "the partition shrinks by exactly one");

  fs.writeFileSync(parkedPath, before);
  const restored = analyzeStarvation({ tasksDir, root, top: 10 });
  assert.equal(restored.reasons.parked, 1, "restoring the marker restores the count");
  assert.equal(restored.total, baseline.total, "and the original partition");
});

test("AC3: an unreadable input is NOT-EVALUATED with a named reason — never a zero-filled report", (t) => {
  const root = makeWorkspace("unreadable");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const missingDir = analyzeStarvation({ tasksDir: path.join(root, "no-such-store"), root });
  assert.equal(missingDir.evaluated, false);
  assert.equal(missingDir.reason, "tasks-dir-missing");
  for (const field of ["reasons", "total", "excludedTotal", "population", "dispatchable", "acOpenTotal", "scanned"]) {
    assert.equal(missingDir[field], null, `${field} must be null, not a zero-shaped value (hard rule 3b)`);
  }

  const noDir = analyzeStarvation({ tasksDir: null, root });
  assert.equal(noDir.evaluated, false);
  assert.equal(noDir.reason, "tasks-dir-not-provided");
  assert.equal(noDir.reasons, null);

  // A single unreadable FILE inside a readable store is also unreadable INPUT: a partial partition
  // would claim "N starved" while an unknown number of rows went unjudged.
  if (process.getuid && process.getuid() !== 0) {
    writeTask(root, "gap-readme", { status: "todo", labels: ["gap"], body: fourArtifactBody() });
    const sealed = path.join(root, "tasks", "gap-sealed.md");
    writeTask(root, "gap-sealed", { status: "ready", labels: ["gap"], body: fourArtifactBody() });
    fs.chmodSync(sealed, 0o000);
    t.after(() => {
      try {
        fs.chmodSync(sealed, 0o644);
      } catch {
        /* best effort */
      }
    });
    const partial = analyzeStarvation({ tasksDir: path.join(root, "tasks"), root });
    assert.equal(partial.evaluated, false);
    assert.match(partial.reason, /^task-file-unreadable: gap-sealed\.md/);
    assert.equal(partial.reasons, null);
  }
});

test("topBlocked is capped at --top and says when it truncated", (t) => {
  const root = fiveReasonFixture(t, "topn");
  const tasksDir = path.join(root, "tasks");
  const full = analyzeStarvation({ tasksDir, root, top: 10 });
  assert.equal(full.topBlocked.length, full.excludedTotal);
  assert.equal(full.truncated, false);

  const two = analyzeStarvation({ tasksDir, root, top: 2 });
  assert.equal(two.topBlocked.length, 2, "top-N caps the list");
  assert.equal(two.truncated, true, "and reports that it truncated");
  assert.equal(two.total, full.total, "the counts are NOT capped — only the list is");
  const zero = analyzeStarvation({ tasksDir, root, top: 0 });
  assert.equal(zero.topBlocked.length, 0);
  assert.equal(zero.truncated, true);
});

test("acOpen reads the open completion boxes; an absent AC/DoD section is null, never 0", (t) => {
  const root = makeWorkspace("acopen");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-with-acs", { status: "ready", labels: ["gap"], body: fourArtifactBody({ acBoxes: 5, touches: ["- code/nope.ts"] }) });
  writeTask(root, "gap-no-acs", { status: "ready", labels: ["gap"], body: "just a paragraph, no AC or DoD section at all" });
  const report = analyzeStarvation({ tasksDir: path.join(root, "tasks"), root, top: 10 });
  assert.equal(report.evaluated, true, report.reason);
  const byId = Object.fromEntries(report.topBlocked.map((b) => [b.id, b]));
  assert.equal(byId["gap-with-acs"].acOpen, 5, "five unchecked AC boxes");
  assert.equal(byId["gap-no-acs"].acOpen, null, "no AC section ⇒ null (⛔ not 0)");
  assert.equal(report.acOpenTotal, 5, "only the measurable readings are summed");
  assert.equal(report.acOpenUnknown, 1, "the unmeasurable one is counted separately, not silently added as 0");

  assert.equal(acOpenReading(fourArtifactBody({ acBoxes: 3, checkedAc: 2 })), 1);
  assert.equal(acOpenReading("no sections here"), null);
});

test("judges are single-sourced: no Touches section and a majority-missing section are both touches-missing", (t) => {
  const root = makeWorkspace("touches");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "code", "present.ts"), "export const present = 1;\n");
  writeTask(root, "gap-no-section", { status: "ready", labels: ["gap"], body: fourArtifactBody() });
  writeTask(root, "gap-mostly-missing", {
    status: "ready",
    labels: ["gap"],
    body: fourArtifactBody({ touches: ["- code/present.ts", "- code/gone-a.ts", "- code/gone-b.ts"] }),
  });
  const report = analyzeStarvation({ tasksDir: path.join(root, "tasks"), root, top: 10 });
  assert.equal(report.reasons["touches-missing"], 2);
  const byId = Object.fromEntries(report.topBlocked.map((b) => [b.id, b]));
  assert.equal(byId["gap-no-section"].detail, "no ## Touches section");
  assert.match(byId["gap-mostly-missing"].detail, /^2\/3 must-exist touches absent/);
});

test("helpers read positions, not words: the PARKED marker line and a mid-sentence mention", () => {
  const body = "intro text\n> **PARKED (ruling) — suspended**\nmore text";
  assert.equal(parkedMarkerLine(body), 2, "the marker's own line number");
  assert.equal(parkedMarkerLine("the word PARKED appears mid-sentence here"), null, "a mention is not a marker");
  const task = { id: "x", status: "ready", labels: [], frontmatterRaw: "", body: "`**PARKED**` cited in a code span" };
  assert.equal(classifyStarvation(task, new Map(), { root: null }).reason !== "parked", true, "a cited marker is not a stamp");
});

test("CLI: --json prints the report and exits 0; a missing store exits 3; --help exits 0", (t) => {
  const root = fiveReasonFixture(t, "cli");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const run = (args) => {
    try {
      const stdout = execFileSync(process.execPath, ["--no-warnings", "--experimental-strip-types", SCRIPT, ...args], { encoding: "utf8" });
      return { code: 0, stdout };
    } catch (e) {
      return { code: e.status, stdout: String(e.stdout || ""), stderr: String(e.stderr || "") };
    }
  };

  const ok = run(["--root", root, "--json"]);
  assert.equal(ok.code, 0, ok.stderr);
  const report = JSON.parse(ok.stdout);
  assert.equal(report.evaluated, true);
  assert.equal(report.total, 8);
  assert.equal(report.reasons.parked, 1);

  const capped = run(["--root", root, "--json", "--top", "3"]);
  assert.equal(JSON.parse(capped.stdout).topBlocked.length, 3);

  const human = run(["--root", root]);
  assert.equal(human.code, 0);
  assert.match(human.stdout, /total=8/);

  const absent = run(["--root", path.join(root, "no-such"), "--json"]);
  assert.equal(absent.code, 3, "NOT-EVALUATED is exit 3, never 0");
  assert.equal(JSON.parse(absent.stdout).evaluated, false);

  const help = run(["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /read-only/i);

  const bad = run(["--nope"]);
  assert.equal(bad.code, 2, "unknown flag is a usage error");
});
