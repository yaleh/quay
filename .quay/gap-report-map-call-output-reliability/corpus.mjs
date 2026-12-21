#!/usr/bin/env node
// corpus.mjs — ONE definition of this task's FIXED CORPUS, shared by every evidence script.
//
// The task's finding (and AC1/AC2/AC6) is quantified over THREE real Claude runs recorded
// 2026-12-20: 65 map attempts, 14 failed (21.5%). The production carrier KEEPS GROWING — every new
// `report run --model` appends a run, so a script that reads `.quay/reports/runs/*` changes its
// answer whenever someone runs the thing it is measuring (硬规则 4c: a criterion's quantity must
// survive to the moment it is read). Hence:
//
//   default  the three named runs ONLY ⇒ the finding's numbers stay reproducible verbatim
//   --all    every run in the carrier   ⇒ the CURRENT reading, reported as such, never asserted
//
// ⛔ This is not a fixture: every entry is read from the production run manifests. The scope is the
// only thing pinned, and it is pinned to the run IDs the finding names.

import fs from "node:fs";
import path from "node:path";

/** The three real Claude runs the finding quantifies over (verbatim from the task body). */
export const CORPUS_RUN_IDS = Object.freeze([
  "rep-20261220T050529Z-2cb334",
  "rep-20261220T051451Z-98a1f1",
  "rep-20261220T053015Z-4184f5",
]);

/** `kind === "map" && status !== "reused"` — the finding's own predicate. */
const isMapAttempt = (c) => c.kind === "map" && c.status !== "reused";

/**
 * Read the fixed corpus (or the whole carrier with `all:true`).
 *
 * @returns {{
 *   scope: "corpus" | "all",
 *   runsDir: string,
 *   attempts: Array<Record<string, any>>,   // each with `runId`
 *   perRun: Array<{runId:string, phase:string, attempts:number, ok:number, fail:number}>,
 *   missing: string[],                      // corpus run IDs with no manifest (⛔ not "zero failures")
 * }}
 */
export function loadMapAttempts(runsDir, { all = false } = {}) {
  const present = fs
    .readdirSync(runsDir)
    .filter((d) => fs.existsSync(path.join(runsDir, d, "run.json")))
    .sort();
  const wanted = all ? present : present.filter((d) => CORPUS_RUN_IDS.includes(d));
  const missing = all ? [] : CORPUS_RUN_IDS.filter((id) => !present.includes(id));

  const attempts = [];
  const perRun = [];
  for (const name of wanted) {
    const manifest = JSON.parse(fs.readFileSync(path.join(runsDir, name, "run.json"), "utf8"));
    const map = (manifest.modelCalls ?? []).filter(isMapAttempt);
    if (map.length === 0) continue;
    const ok = map.filter((c) => c.status === "ok").length;
    perRun.push({ runId: manifest.runId, runName: name, phase: manifest.phase, attempts: map.length, ok, fail: map.length - ok });
    for (const c of map) attempts.push({ ...c, runId: manifest.runId });
  }
  return { scope: all ? "all" : "corpus", runsDir, attempts, perRun, missing };
}

/** Aggregate over a loaded scope: total / failed / failure rate. */
export function summarize(attempts) {
  const failed = attempts.filter((c) => c.status !== "ok");
  return {
    total: attempts.length,
    failed: failed.length,
    failureRatePct: attempts.length === 0 ? null : Number(((failed.length / attempts.length) * 100).toFixed(1)),
    failedAttempts: failed,
  };
}
