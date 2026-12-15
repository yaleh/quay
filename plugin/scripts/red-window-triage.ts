#!/usr/bin/env node
// red-window-triage.ts — the mechanical red-window triage: partition suite failures into the
// KNOWN-LOAD-SENSITIVE family (in-family) vs everything else (not-in-family), auto-issue the
// isolated-rerun command for in-family failures, and record the rerun verdict back into the suite
// state. (tasks/gap-known-load-sensitive-rule-is-doc-only-no-mechanical-triage, AC3/AC4/AC6)
//
// Before this module, red-window triage was DOC-ONLY: fast-mode-loop-tick.md's 判读规则 said "if the
// fail lands in the family, rerun the family in isolation before concluding", but NO code enforced
// it — a human/agent had to REMEMBER to do the isolated rerun, and a non-family failure
// (test-file-snapshot baseline REMOVED vs runner-grouping AC7 zz- fixture) could be swept into the
// 'environmental' bucket because nothing partitioned in-family vs not-in-family.
//
// This module makes the triage mechanical and traceable:
//   1. PARTITION — read .quay/full-suite-state.json, and for each failure resolve whether its file
//      is a family member (machine-readable manifest from known-load-sensitive.ts — the single
//      source). Write `in_family` + `kind` onto each failure in the state file.
//   2. AUTO-TRIGGER — for in-family failures, emit the EXACT isolated-rerun command (only the
//      family files, low load) and record it as `isolate_rerun` on the failure. The outer runs it.
//   3. VERDICT — `--record-verdict <index> green|red` writes the rerun result back:
//        green ⇒ environmental (+ kind), red ⇒ NOT environmental, escalate.
//   4. BAND — `--band` exits non-zero when any in-family failure lacks an isolate_rerun verdict
//      (the Contract `family_failures_unverified = 0` band).
//
// A NOT-IN-FAMILY failure is NEVER auto-isolated (AC4 negative control): it is reported
// not-in-family and treated as a real candidate unless independent evidence says otherwise.
//
// Usage:
//   node --no-warnings --experimental-strip-types plugin/scripts/red-window-triage.ts \
//     --partition [--state <file>] [--root <dir>]      # partition + write in_family/kind + emit isolate commands
//   node --no-warnings --experimental-strip-types plugin/scripts/red-window-triage.ts \
//     --record-verdict <index> <green|red> [--state <file>] [--root <dir>]
//   node --no-warnings --experimental-strip-types plugin/scripts/red-window-triage.ts \
//     --band [--state <file>] [--root <dir>]
//
// Exit: 0 ok; 1 a --band violation (an in-family failure lacks an isolate_rerun verdict) or a
// --record-verdict out-of-range index; 2 usage/env error; 3 the state write was REFUSED because a
// NEWER suite run now owns the state file (this round's triage result was NOT recorded — re-run
// against the current round).
//
// ⚠️ GENERATION GUARD (finding `write-state-unguarded-on-full-suite-state`, routine
// `semantic-dedup-scan`): the state file has exactly ONE writer family — runner-state-write.ts's
// runId generation guard. This module used to keep its own private `writeState` that called
// `writeJsonAtomic` directly, so a `--partition` / `--record-verdict` run racing a live round was
// last-write-wins: the runner's `running` state (or an early-red) could be clobbered by a triage
// verdict computed from a superseded read. The private writer is GONE — both write paths route
// through `writeStateGuarded`, and a refusal exits 3 instead of reporting a record that never landed
// (硬规则 3b: "not recorded" must not share the success vocabulary).

import { repoRoot } from "./repo-root.ts";
import path from "node:path";
import { fileURLToPath } from "node:url";
// getArgValue now lives in gate-script-base.ts as `flagValue` (it was one of the byte-identical
// copies of the indexOf+next-arg idiom in plugin/scripts; .quay/routine-findings.jsonl finding
// `arg-parsing-helper-family`, routine `semantic-dedup-scan`).
// `readJsonOrNull` — the shared parse-or-null reader; the local private copy it replaces was
// byte-identical (semantic-dedup-scan finding `read-current-state-duplicate`).
import { isDirectEntry, flagValue, readJsonOrNull } from "./gate-script-base.ts";
import { scanFamily, kindForFile, isFamilyMember } from "./known-load-sensitive.ts";
// ⛔ NOT write-json-atomic.ts directly — the state file's single writer family is
// runner-state-write.ts, whose `writeStateGuarded` refuses a write from a SUPERSEDED generation
// (finding `write-state-unguarded-on-full-suite-state`).
import { readStateRunId, writeStateGuarded } from "./runner-state-write.ts";
import { fullSuiteStatePath } from "./quay-state-paths.ts";

const REPO_ROOT = repoRoot();

export interface TriageFailure {
  line: string;
  file?: string;
  /** true when the failing file is a KNOWN-LOAD-SENSITIVE family member (AC3 partition). */
  in_family?: boolean;
  /** the family kind (wall-clock | nested-spawn | heavy | ...) — one root cause = one kind. */
  kind?: string;
  /** the exact isolated-rerun command issued for this family failure (auto-trigger). */
  isolate_rerun?: string;
  /** the verdict after the isolated rerun: "green" (environmental) | "red" (not environmental). */
  isolate_rerun_result?: string;
}

export interface TriageState {
  state: string;
  reason?: string;
  failures?: TriageFailure[];
  [k: string]: unknown;
}

// ── Partition ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Partition one failure against the family manifest. Returns the failure enriched with
 * `in_family` + `kind` (when the failing file is a family member). A failure with no resolvable
 * file stays `in_family: false` (never auto-isolated — AC4).
 */
export function partitionFailure(failure, family) {
  const out = { ...failure };
  if (!out.file) {
    out.in_family = false;
    return out;
  }
  const kind = kindForFile(family, out.file);
  out.in_family = kind !== undefined;
  if (kind !== undefined) out.kind = kind;
  return out;
}

/**
 * Partition all of a state's failures against the family manifest.
 * @returns {{failures: TriageFailure[], inFamily: string[], notInFamily: string[]}}
 */
export function partitionFailures(failures, family) {
  const out = [];
  const inFamily = [];
  const notInFamily = [];
  for (const f of failures ?? []) {
    const p = partitionFailure(f, family);
    out.push(p);
    if (p.in_family) inFamily.push(p.file);
    else notInFamily.push(p.file ?? "(no file context)");
  }
  return { failures: out, inFamily, notInFamily };
}

/**
 * Build the EXACT isolated-rerun command for a set of in-family failing files. Runs ONLY the family
 * files, at low load (no --test-concurrency splice — scripts/test.sh's derived default is 1 on a
 * 4-core box, i.e. serial). One command per line, absolute path resolved against `root`.
 */
export function buildIsolateRerunCommand(inFamilyRels, root) {
  const files = [...new Set(inFamilyRels)]
    .filter((f) => f && !String(f).startsWith("(no"))
    .map((f) => path.join(root, f));
  if (files.length === 0) return null;
  return `bash scripts/test.sh ${files.join(" ")}`;
}

/**
 * Enrich a state's failures with the family partition + issue isolate_rerun commands for in-family
 * failures. Pure (no I/O) — the caller writes the state back.
 */
export function applyTriage(state, family, root) {
  const { failures, inFamily, notInFamily } = partitionFailures(state.failures, family);
  let command = null;
  if (inFamily.length > 0) {
    command = buildIsolateRerunCommand(inFamily, root);
    for (const f of failures) {
      if (f.in_family && !f.isolate_rerun && command) f.isolate_rerun = command;
    }
  }
  return { state: { ...state, failures }, inFamily, notInFamily, command };
}

// ── Band / verdict ───────────────────────────────────────────────────────────────────────────────────

/** The Contract measure `family_failures_unverified` — in-family failures WITHOUT an isolate_rerun. */
export function unverifiedFamilyFailures(failures) {
  return (failures ?? []).filter((f) => f.in_family && !f.isolate_rerun);
}

/** Record an isolated-rerun verdict back onto one failure. Pure — caller writes the state. */
export function recordVerdict(failures, index, verdict) {
  if (!failures || index < 0 || index >= failures.length) return null;
  const f = { ...failures[index] };
  f.isolate_rerun_result = verdict;
  const out = [...failures];
  out[index] = f;
  return out;
}

// ── I/O helpers ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Record a triage result through the state file's GENERATION-GUARDED writer. Returns false (and the
 * file is left untouched) when a NEWER run owns the state — the caller must report that the result
 * was NOT recorded rather than printing a success line over a stale file (硬规则 3b).
 */
function persistTriagedState(stateFile, triaged) {
  return writeStateGuarded(stateFile, triaged);
}

/** One-line refusal diagnostic naming both generations — the operator needs to see WHICH round won.
 *  Exported for the test that pins "the refusal names the REAL on-disk generation, not the triaged
 *  one" (a message printing only the stale runId would be indistinguishable from a success line). */
export function refusedMessage(mode, stateFile, triagedRunId) {
  const onDisk = readStateRunId(stateFile);
  return (
    `red-window-triage ${mode}: state write REFUSED — a NEWER suite run now owns ${stateFile} ` +
    `(on-disk runId=${onDisk ?? "(none)"}, triaged runId=${triagedRunId ?? "(none)"}); ` +
    `this round's triage result was NOT recorded — re-run against the current round\n`
  );
}

const usage = `red-window-triage.ts — mechanical red-window triage: partition + isolate-rerun trigger + verdict
(gap-known-load-sensitive-rule-is-doc-only-no-mechanical-triage AC3/AC4/AC6)

Usage:
  red-window-triage.ts --partition [--state <file>] [--root <dir>]
  red-window-triage.ts --record-verdict <index> <green|red> [--state <file>] [--root <dir>]
  red-window-triage.ts --band [--state <file>] [--root <dir>]

Exit: 0 ok; 1 band violation / out-of-range index; 2 usage/env error; 3 state write refused
(a NEWER run owns the state file — the triage result was NOT recorded).`;

export function main(argv) {
  const args = argv.slice(2);
  const partitionMode = args.includes("--partition");
  const bandMode = args.includes("--band");
  const recordMode = args.includes("--record-verdict");
  const root = path.resolve(flagValue(args, "--root") ?? REPO_ROOT);
  const stateFile = path.resolve(flagValue(args, "--state") ?? fullSuiteStatePath(root));
  const family = scanFamily(root);

  if (partitionMode) {
    const state = readJsonOrNull(stateFile);
    if (!state) {
      process.stderr.write(`red-window-triage: cannot read state file ${stateFile}\n`);
      return 2;
    }
    const { state: enriched, inFamily, notInFamily, command } = applyTriage(state, family, root);
    if (!persistTriagedState(stateFile, enriched)) {
      process.stderr.write(refusedMessage("--partition", stateFile, enriched.runId));
      return 3;
    }
    process.stdout.write("red-window-triage --partition:\n");
    process.stdout.write(`  in-family (${inFamily.length}): ${inFamily.join(", ") || "(none)"}\n`);
    process.stdout.write(`  not-in-family (${notInFamily.length}): ${notInFamily.join(", ") || "(none)"}\n`);
    if (command) {
      process.stdout.write(`  isolate-rerun command:\n    ${command}\n`);
    } else {
      process.stdout.write("  isolate-rerun command: (none — no in-family failures)\n");
    }
    const unverified = unverifiedFamilyFailures(enriched.failures);
    if (unverified.length > 0) {
      process.stdout.write(`  WARNING: ${unverified.length} in-family failure(s) still lack an isolate_rerun verdict — run --band\n`);
    }
    return 0;
  }

  if (recordMode) {
    const flagIdx = args.indexOf("--record-verdict");
    const idx = Number(args[flagIdx + 1]);
    const verdict = args[flagIdx + 2];
    if (!Number.isInteger(idx) || idx < 0 || (verdict !== "green" && verdict !== "red")) {
      process.stderr.write(`${usage}\n`);
      return 2;
    }
    const state = readJsonOrNull(stateFile);
    if (!state) {
      process.stderr.write(`red-window-triage: cannot read state file ${stateFile}\n`);
      return 2;
    }
    const failures = recordVerdict(state.failures, idx, verdict);
    if (failures === null) {
      process.stderr.write(`red-window-triage: --record-verdict index ${idx} out of range (failures.length=${state.failures?.length ?? 0})\n`);
      return 1;
    }
    const next = { ...state, failures };
    if (!persistTriagedState(stateFile, next)) {
      process.stderr.write(refusedMessage("--record-verdict", stateFile, state.runId));
      return 3;
    }
    process.stdout.write(
      `red-window-triage --record-verdict: failures[${idx}] isolate_rerun_result=${verdict}${state.failures[idx]?.kind ? ` (kind=${state.failures[idx].kind})` : ""}\n`
    );
    return 0;
  }

  if (bandMode) {
    const state = readJsonOrNull(stateFile);
    if (!state) {
      process.stderr.write(`red-window-triage --band: cannot read state file ${stateFile}\n`);
      return 2;
    }
    const unverified = unverifiedFamilyFailures(state.failures);
    if (unverified.length > 0) {
      for (const f of unverified) {
        process.stderr.write(`red-window-triage --band: in-family failure without isolate_rerun: ${f.file ?? f.line}\n`);
      }
      process.stderr.write(
        `red-window-triage --band: family_failures_unverified=${unverified.length} — must be 0 before labeling environmental\n`
      );
      return 1;
    }
    process.stdout.write(`red-window-triage --band: ok — family_failures_unverified=0 (${(state.failures ?? []).length} failures, all in-family failures carry isolate_rerun)\n`);
    return 0;
  }

  process.stderr.write(`${usage}\n`);
  return 2;
}

if (isDirectEntry(import.meta, undefined, "red-window-triage")) {
  process.exitCode = main(process.argv);
}
