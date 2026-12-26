#!/usr/bin/env node
// GOAL-926 · AC-1041 — MULTI-CHECKOUT EVIDENCE REPORT VALIDATOR (read-only report checker).
//
// ── WHAT IT ANSWERS ─────────────────────────────────────────────────────────────────────────────
// AC-1041's expect: PASS only after a USER-RUN, reproducible report proves the candidate Goal-branch
// code completed the real development flow in at least two disposable checkouts of the same selected
// project, over a shared temporary remote, with all required positive/negative cases (the seven
// families), no writes to the original project directories or the production remote, and actual
// shadow-vs-decision readings without a second Claim.
//
// This file is the AC-1041 criterion carrier
// (`node scripts/analysis/goal926-multicheckout-evidence-check.mjs`). It does NOT run that
// high-risk validation and it does NOT fabricate its readings: it reads a report the USER produced
// and judges whether the report actually PROVES the expect above. An absent, empty, incomplete,
// internally inconsistent report — or one that claims a write / a second Claim — is RED.
//
// ── THE ONE INVARIANT (hard rules 3 / 3b / 4 / 4c) ─────────────────────────────────────────────
// "The report file exists" is NOT "the validation happened". The report's state is THREE-VALUED,
// never a boolean:
//
//   absent                  the report is not on disk (or cannot be read) — NOT a pass
//   present-but-incomplete  a report exists but at least one required reading is missing, empty,
//                           shared between families, inconsistent with the carriers it names, or
//                           claims a write / a second Claim
//   present-and-complete    every required reading is present, independent, and consistent
//
// A ZERO count (writes to the original project directories / the production remote; second Claims)
// is accepted as a MEASUREMENT only when the report carries a LIVE WITNESS
// (`isolation.witness.lines > 0` plus the classifier's positive AND negative controls) — otherwise
// the zero is unobserved and red (hard rule 4: a quantity that cannot take a false value is not a
// measurement).
//
// ── WHAT "ALL REQUIRED POSITIVE/NEGATIVE CASES" MEANS (AC-1041 expect, 2026-12-21) ────────────
// The phrase is mechanically the SEVEN families below; each needs its OWN independent readings and
// one family's readings may not stand in for another's (reading ids are globally unique):
//
//   ① concurrent-admission         并发 admission
//   ② overlap-touches-refusal      重叠 Touches 拒绝
//   ③ disjoint-control             disjoint control（同仓不相交 Touches 可同时获准）
//   ④ renewal-and-expiry-reclaim   续租与过期回收（含 owner 活性判定）
//   ⑤ stale-generation-negatives   旧 generation 的 release / result / landing 三条负控
//   ⑥ fan-in-success               fan-in 成功路径
//   ⑦ shadow-vs-decision           shadow 决定与实际决定逐项对照，且证明没有第二次 Claim
//
// ── MODES ──────────────────────────────────────────────────────────────────────────────────────
//   (default) --selfcheck     validate an in-memory QUALIFIED FIXTURE report and run every negative
//                             arm in a real child process. This is the AC-1041 criterion reading:
//                             it proves the CHECKER works. ⛔ It does NOT prove AC-1041 is complete
//                             — the user-run report is still required (see `ac1041` in the output).
//   --report <path>           validate a REAL report. Exit 0 iff present-and-complete.
//
// ── NEGATIVE ARMS (each runs as a REAL child process; the first stderr line names the arm) ─────
//   1  absent-report                  --report <missing path>         ⇒ exit 1, state absent
//   2  unparseable-report             the file is not JSON            ⇒ exit 1
//   3  single-checkout                one checkout                    ⇒ exit 1
//   4  writes-original-project        originalProjectWrites=1         ⇒ exit 1
//   5  writes-production-remote       productionRemoteWrites=1        ⇒ exit 1
//   6  shadow-missing                 family ⑦ deleted                ⇒ exit 1
//   7  second-claim                   secondClaimCount=1              ⇒ exit 1
//   8  family-missing                 family ⑥ deleted                ⇒ exit 1
//   9  reading-id-shared              one reading stands for two      ⇒ exit 1
//  10  shared-remote-not-temporary    temporary=false                 ⇒ exit 1
//  11  candidate-sha-not-checked-out  candidateSha ∉ checkout heads   ⇒ exit 1
//  12  witness-dead                   witness.lines=0                 ⇒ exit 1
//   control  qualified-fixture         a complete report               ⇒ exit 0 (green is not constant)
//
// ── EXIT CODES ─────────────────────────────────────────────────────────────────────────────────
//   0  --selfcheck: the fixture validates AND every arm fires. --report: present-and-complete.
//   1  any red: absent / unparseable / present-but-incomplete / an arm that did NOT fire
//   3  NOT-EVALUATED: the selfcheck itself could not run (temp dir / spawn failure)
//
// ── WHAT THIS CHECK CANNOT CATCH ───────────────────────────────────────────────────────────────
// It cannot prove the report was produced by a real user run — provenance is unverifiable from the
// artifact alone; that adjudication stays human (AC-1041 expect). What it CAN do is refuse a report
// whose readings are missing, shared between families, internally inconsistent with the carriers it
// names, or that claims a write / a second Claim. It also makes no claim that AC-1041 is complete.
//
// ⛔ STRUCTURAL SANDBOX: `--report` writes nothing; `--selfcheck` writes only inside a
//    `mkdtemp` directory under `os.tmpdir()`, which it removes unless `--keep-temp` is set.
//
// ADR-007: this file adds no package dependency and no import edge, so L_D / L_G are not measured
// by it (the dark-axis reading is recorded in the task body, not here).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal926-multicheckout-evidence-report";
export const CHECK_SCHEMA = "quay.goal926-multicheckout-evidence-check";
export const SCHEMA_VERSION = 1;
export const REPORT_REL = "docs/analysis/goal926-multicheckout-evidence-report.json";
export const SCRIPT_REL = "scripts/analysis/goal926-multicheckout-evidence-check.mjs";
export const HARNESS_REL = "plugin/test/goal926-multicheckout-validation.test.mjs";

/** The three-valued report state. ⛔ Never collapse this to a boolean (hard rule 3). */
export const REPORT_STATES = Object.freeze({
  ABSENT: "absent",
  INCOMPLETE: "present-but-incomplete",
  COMPLETE: "present-and-complete",
});

/**
 * The seven families AC-1041's expect names, with the reading expectations each must carry.
 * `requires` is the positive/negative obligation; `mustMention` are the named sub-cases that must
 * appear in the family's reading cases (the three stale-generation negative controls).
 */
export const REQUIRED_FAMILIES = Object.freeze([
  { key: "concurrent-admission", label: "① 并发 admission", requires: ["positive"] },
  { key: "overlap-touches-refusal", label: "② 重叠 Touches 拒绝", requires: ["negative"] },
  { key: "disjoint-control", label: "③ disjoint control（同仓不相交 Touches 可同时获准）", requires: ["positive"] },
  { key: "renewal-and-expiry-reclaim", label: "④ 续租与过期回收（含 owner 活性判定）", requires: ["positive", "negative"] },
  {
    key: "stale-generation-negatives",
    label: "⑤ 旧 generation 的 release / result / landing 三条负控",
    requires: ["negative"],
    mustMention: ["release", "result", "landing"],
  },
  { key: "fan-in-success", label: "⑥ fan-in 成功路径", requires: ["positive"] },
  { key: "shadow-vs-decision", label: "⑦ shadow 决定与实际决定逐项对照，且证明没有第二次 Claim", requires: ["positive"] },
]);

// ── helpers ────────────────────────────────────────────────────────────────────────────────────

const SHA40 = /^[0-9a-f]{40}$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "";
}

function isNonNegativeInteger(value) {
  return Number.isInteger(value) && value >= 0;
}

/** True iff `child` is `parent` or lives underneath it (both resolved first). */
function underDir(child, parent) {
  const c = path.resolve(child);
  const p = path.resolve(parent);
  return c === p || c.startsWith(p + path.sep);
}

function parseTimestamp(value) {
  if (!isNonEmptyString(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function repoRootFromScript() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function isMainModule() {
  // Real-path comparison (same trap the sibling analysis scripts document): under a symlinked
  // worktree path the ESM loader realpaths import.meta.url while argv[1] keeps the symlink, and a
  // naive comparison exits 0 having run NOTHING — a silent pass that looks like a green criterion.
  const entry = process.argv[1];
  if (!entry) return false;
  const self = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(entry) === fs.realpathSync(self);
  } catch {
    return path.resolve(entry) === path.resolve(self);
  }
}

// ── validation: the report's shape IS the AC-1041 contract ────────────────────────────────────

/**
 * Validate ONE report object. Pure: no filesystem writes, no process exit.
 *
 * @param {unknown} report parsed JSON
 * @param {{tempRoot?: string}} [options] the disposable temp root the run's checkouts/remote live under
 * @returns {{state: string, problems: Array<{code: string, detail: string}>, assertions: Array<object>, inventory: object|null}}
 */
export function validateReport(report, options = {}) {
  const tempRoot = path.resolve(options.tempRoot || os.tmpdir());
  const problems = [];
  const add = (code, detail) => problems.push({ code, detail });

  if (!isPlainObject(report)) {
    add("report-shape", "the report is not a JSON object");
    return { state: REPORT_STATES.INCOMPLETE, problems, assertions: [], inventory: null };
  }

  if (report.schema !== SCHEMA) {
    add("schema", `report.schema must be "${SCHEMA}" (got ${JSON.stringify(report.schema)})`);
  }
  if (report.schemaVersion !== SCHEMA_VERSION) {
    add("schema-version", `report.schemaVersion must be ${SCHEMA_VERSION} (got ${JSON.stringify(report.schemaVersion)})`);
  }

  // ── producedBy: a report must name the user run that produced it ────────────────────────────
  const producedBy = report.producedBy;
  if (!isPlainObject(producedBy)) {
    add("produced-by", "report.producedBy is missing — the report must name the run that produced it");
  } else {
    if (producedBy.kind !== "user-run") {
      add(
        "produced-by-kind",
        `report.producedBy.kind must be "user-run" (got ${JSON.stringify(producedBy.kind)}) — a fixture or machine run is not the AC-1041 report`,
      );
    }
    if (!isNonEmptyString(producedBy.command)) {
      add("produced-by-command", "report.producedBy.command is empty — the report must name the command that produced it");
    }
    const started = parseTimestamp(producedBy.startedAt);
    const finished = parseTimestamp(producedBy.finishedAt);
    if (started === null) add("produced-by-started-at", "report.producedBy.startedAt is not an ISO timestamp");
    if (finished === null) add("produced-by-finished-at", "report.producedBy.finishedAt is not an ISO timestamp");
    if (started !== null && finished !== null && finished < started) {
      add("produced-by-window", "report.producedBy.finishedAt is before startedAt");
    }
  }

  // ── project: ONE selected project identity + the candidate that must actually be checked out ─
  const project = report.project;
  if (!isPlainObject(project)) {
    add("project", "report.project is missing");
  } else {
    if (!isNonEmptyString(project.selected)) {
      add("project-selected", "report.project.selected is empty — the ONE selected project identity must be named");
    }
    if (!isNonEmptyString(project.candidateBranch)) {
      add("project-candidate-branch", "report.project.candidateBranch is empty");
    }
    if (!SHA40.test(project.candidateSha || "")) {
      add("project-candidate-sha", "report.project.candidateSha is not a 40-hex sha");
    }
  }

  // ── checkouts: at least TWO, disposable, distinct, of the SAME project ──────────────────────
  const checkouts = Array.isArray(report.checkouts) ? report.checkouts : [];
  if (checkouts.length < 2) {
    add(
      "checkouts",
      `report.checkouts must list at least TWO disposable checkouts of the same project (got ${checkouts.length}) — one checkout is not the multi-instance validation AC-1041 requires`,
    );
  }
  const checkoutIds = [];
  const seenIds = new Set();
  const seenTops = new Set();
  for (let i = 0; i < checkouts.length; i++) {
    const c = checkouts[i];
    const at = `report.checkouts[${i}]`;
    if (!isPlainObject(c)) {
      add("checkout-shape", `${at} is not an object`);
      continue;
    }
    if (!isNonEmptyString(c.id)) {
      add("checkout-id", `${at}.id is empty`);
    } else if (seenIds.has(c.id)) {
      add("checkout-id-duplicate", `${at}.id "${c.id}" is declared twice`);
    } else {
      seenIds.add(c.id);
      checkoutIds.push(c.id);
    }
    if (!isNonEmptyString(c.toplevel) || !path.isAbsolute(c.toplevel || "")) {
      add("checkout-toplevel", `${at}.toplevel must be an absolute path`);
    } else {
      const top = path.resolve(c.toplevel);
      if (seenTops.has(top)) add("checkout-toplevel-duplicate", `${at}.toplevel "${top}" is not a distinct checkout`);
      seenTops.add(top);
      if (!underDir(top, tempRoot)) {
        add(
          "checkout-not-disposable",
          `${at}.toplevel "${top}" is not under the disposable temp root "${tempRoot}" — a real project directory is not a disposable checkout`,
        );
      }
    }
    if (c.disposable !== true) add("checkout-not-disposable-flag", `${at}.disposable must be true`);
    if (!isNonEmptyString(c.project)) {
      add("checkout-project", `${at}.project is empty — each checkout must name the selected project it is a checkout OF`);
    } else if (isPlainObject(project) && isNonEmptyString(project.selected) && c.project !== project.selected) {
      add(
        "checkout-project-mismatch",
        `${at}.project "${c.project}" is not the selected project "${project.selected}" — the two checkouts must be of the SAME project`,
      );
    }
    if (!SHA40.test(c.head || "")) add("checkout-head", `${at}.head is not a 40-hex sha`);
  }
  // Carrier consistency: the candidate branch must actually be checked out somewhere. A report whose
  // "candidate" sha appears in NO checkout is a set of numbers attached to the wrong carriers.
  if (
    isPlainObject(project) &&
    SHA40.test(project.candidateSha || "") &&
    checkouts.some((c) => isPlainObject(c) && isNonEmptyString(c.head))
  ) {
    const heads = checkouts.filter(isPlainObject).map((c) => c.head);
    if (!heads.includes(project.candidateSha)) {
      add(
        "candidate-sha-not-checked-out",
        `report.project.candidateSha ${project.candidateSha} is not the HEAD of any declared checkout — the candidate code was never checked out`,
      );
    }
  }

  // ── sharedRemote: ONE bare, throwaway remote shared by every checkout ───────────────────────
  const sharedRemote = report.sharedRemote;
  const productionRemotes = [];
  const originalProjectDirs = [];
  if (!isPlainObject(sharedRemote)) {
    add("shared-remote", "report.sharedRemote is missing — the checkouts must share ONE temporary remote");
  } else {
    if (!isNonEmptyString(sharedRemote.path) || !path.isAbsolute(sharedRemote.path || "")) {
      add("shared-remote-path", "report.sharedRemote.path must be an absolute path");
    } else if (!underDir(sharedRemote.path, tempRoot)) {
      add(
        "shared-remote-not-temporary",
        `report.sharedRemote.path "${sharedRemote.path}" is not under the disposable temp root "${tempRoot}" — the shared remote must be throwaway`,
      );
    }
    if (sharedRemote.kind !== "bare") {
      add("shared-remote-kind", `report.sharedRemote.kind must be "bare" (got ${JSON.stringify(sharedRemote.kind)})`);
    }
    if (sharedRemote.temporary !== true) {
      add("shared-remote-not-temporary", "report.sharedRemote.temporary must be true — the shared remote must be throwaway");
    }
    if (sharedRemote.createdByRun !== true) {
      add("shared-remote-not-created", "report.sharedRemote.createdByRun must be true — the run must build its own remote");
    }
    if (!Array.isArray(sharedRemote.usedBy)) {
      add("shared-remote-used-by", "report.sharedRemote.usedBy must list the checkout ids that share it");
    } else {
      const used = new Set(sharedRemote.usedBy);
      const missing = checkoutIds.filter((id) => !used.has(id));
      const extra = [...used].filter((id) => !checkoutIds.includes(id));
      if (missing.length) {
        add(
          "shared-remote-used-by",
          `report.sharedRemote.usedBy does not cover checkout(s): ${missing.join(", ")} — the remote is not SHARED by every checkout`,
        );
      }
      if (extra.length) add("shared-remote-used-by-unknown", `report.sharedRemote.usedBy names undeclared checkout(s): ${extra.join(", ")}`);
    }
  }

  // ── isolation: zero writes, but a zero needs a live witness ─────────────────────────────────
  const isolation = report.isolation;
  if (!isPlainObject(isolation)) {
    add("isolation", "report.isolation is missing");
  } else {
    if (!isNonNegativeInteger(isolation.originalProjectWrites)) {
      add("original-project-writes", "report.isolation.originalProjectWrites must be a non-negative integer");
    } else if (isolation.originalProjectWrites !== 0) {
      add(
        "original-project-writes",
        `report.isolation.originalProjectWrites=${isolation.originalProjectWrites} — the validation must write NOTHING to the original project directories`,
      );
    }
    if (!isNonNegativeInteger(isolation.productionRemoteWrites)) {
      add("production-remote-writes", "report.isolation.productionRemoteWrites must be a non-negative integer");
    } else if (isolation.productionRemoteWrites !== 0) {
      add(
        "production-remote-writes",
        `report.isolation.productionRemoteWrites=${isolation.productionRemoteWrites} — the validation must write NOTHING to the production remote`,
      );
    }
    if (!Array.isArray(isolation.productionRemotes) || isolation.productionRemotes.length === 0 || isolation.productionRemotes.some((r) => !isNonEmptyString(r))) {
      add("production-remotes", "report.isolation.productionRemotes must be a non-empty list of remote names");
    } else {
      productionRemotes.push(...isolation.productionRemotes);
    }
    if (
      !Array.isArray(isolation.originalProjectDirs) ||
      isolation.originalProjectDirs.length === 0 ||
      isolation.originalProjectDirs.some((d) => !isNonEmptyString(d))
    ) {
      add("original-project-dirs", "report.isolation.originalProjectDirs must be a non-empty list of directories");
    } else {
      originalProjectDirs.push(...isolation.originalProjectDirs);
    }
    if (isPlainObject(sharedRemote) && isNonEmptyString(sharedRemote.path) && productionRemotes.includes(sharedRemote.path)) {
      add("shared-remote-is-production", "report.sharedRemote.path is one of the production remotes — the shared remote must be a throwaway");
    }
    for (let i = 0; i < checkouts.length; i++) {
      const c = checkouts[i];
      if (!isPlainObject(c) || !isNonEmptyString(c.toplevel)) continue;
      if (originalProjectDirs.some((d) => underDir(c.toplevel, d))) {
        add("checkout-inside-original-project", `report.checkouts[${i}].toplevel is inside an original project directory: ${c.toplevel}`);
      }
    }

    const witness = isolation.witness;
    if (!isPlainObject(witness)) {
      add("witness", "report.isolation.witness is missing — a zero write count needs a live observer (hard rule 4)");
    } else {
      if (!isNonEmptyString(witness.kind)) add("witness-kind", "report.isolation.witness.kind is empty");
      if (!Number.isInteger(witness.lines) || witness.lines <= 0) {
        add(
          "witness-dead",
          `report.isolation.witness.lines=${JSON.stringify(witness.lines)} — the observer recorded nothing, so a zero write count cannot be distinguished from an unwatched run`,
        );
      }
      const controls = witness.controls;
      if (!isPlainObject(controls) || controls.positive !== true || controls.negative !== true) {
        add(
          "witness-controls",
          "report.isolation.witness.controls must prove the classifier fires on a known-positive AND a known-negative line (controls.positive/controls.negative = true)",
        );
      }
      const writes = witness.observedWrites;
      if (!Array.isArray(writes) || writes.length === 0) {
        add(
          "witness-observed-writes",
          "report.isolation.witness.observedWrites lists no write — the run must have written to the disposable checkouts/remote, else the zero is unobserved",
        );
      } else {
        for (let i = 0; i < writes.length; i++) {
          const w = writes[i];
          const at = `report.isolation.witness.observedWrites[${i}]`;
          if (!isPlainObject(w) || !isNonEmptyString(w.kind) || !isNonEmptyString(w.target)) {
            add("witness-write-shape", `${at} must name a kind and a target`);
            continue;
          }
          if (originalProjectDirs.some((d) => underDir(w.target, d))) {
            add("witness-wrote-original-project", `${at} wrote to an original project directory: ${w.target}`);
          }
          if (productionRemotes.some((r) => r === w.target || w.target.includes(r))) {
            add("witness-wrote-production-remote", `${at} wrote to the production remote: ${w.target}`);
          }
        }
      }
    }
  }

  // ── families: the seven independent reading groups ──────────────────────────────────────────
  const families = isPlainObject(report.families) ? report.families : null;
  const familyInventory = [];
  const readingIds = new Map(); // reading id -> family key (independence)
  if (!families) {
    add("families", "report.families is missing — the seven families are the mechanical definition of \"all required cases\"");
  } else {
    for (const def of REQUIRED_FAMILIES) {
      const family = families[def.key];
      if (!isPlainObject(family)) {
        add("family-missing", `family "${def.key}" (${def.label}) is missing from report.families`);
        familyInventory.push({ key: def.key, label: def.label, present: false, readings: 0 });
        continue;
      }
      const readings = Array.isArray(family.readings) ? family.readings : [];
      if (readings.length === 0) {
        add(
          "family-empty",
          `family "${def.key}" (${def.label}) carries NO reading — "all passed" without a per-family reading is not evidence`,
        );
        familyInventory.push({ key: def.key, label: def.label, present: true, readings: 0 });
        continue;
      }
      const expectations = new Set();
      for (let i = 0; i < readings.length; i++) {
        const r = readings[i];
        const at = `report.families["${def.key}"].readings[${i}]`;
        if (!isPlainObject(r)) {
          add("reading-shape", `${at} is not an object`);
          continue;
        }
        for (const field of ["id", "case", "expected", "observed", "evidence"]) {
          if (!isNonEmptyString(r[field])) {
            add(
              `reading-${field}`,
              `${at}.${field} is empty — a reading must name what ran, what was expected, what was observed, and where the evidence is`,
            );
          }
        }
        if (r.expectation !== "positive" && r.expectation !== "negative") {
          add("reading-expectation", `${at}.expectation must be "positive" or "negative" (got ${JSON.stringify(r.expectation)})`);
        } else {
          expectations.add(r.expectation);
        }
        if (isNonEmptyString(r.id)) {
          if (readingIds.has(r.id)) {
            add(
              "reading-id-shared",
              `reading id "${r.id}" appears in family "${readingIds.get(r.id)}" AND "${def.key}" — one reading may not stand in for two families`,
            );
          } else {
            readingIds.set(r.id, def.key);
          }
        }
      }
      for (const need of def.requires) {
        if (!expectations.has(need)) add(`family-missing-${need}`, `family "${def.key}" (${def.label}) carries no ${need} reading`);
      }
      if (def.mustMention) {
        const haystack = readings
          .filter(isPlainObject)
          .map((r) => `${r.id || ""} ${r.case || ""}`)
          .join(" | ")
          .toLowerCase();
        const missingTokens = def.mustMention.filter((token) => !haystack.includes(token));
        if (missingTokens.length) {
          add("family-missing-subcases", `family "${def.key}" does not name the required negative control(s): ${missingTokens.join(", ")}`);
        }
      }
      familyInventory.push({
        key: def.key,
        label: def.label,
        present: true,
        readings: readings.length,
        positive: readings.filter((r) => isPlainObject(r) && r.expectation === "positive").length,
        negative: readings.filter((r) => isPlainObject(r) && r.expectation === "negative").length,
      });
    }
  }

  // ── shadow family: per-decision comparison + no second Claim ─────────────────────────────────
  const shadowFamily = families && isPlainObject(families["shadow-vs-decision"]) ? families["shadow-vs-decision"] : null;
  if (shadowFamily) {
    const decisions = Array.isArray(shadowFamily.decisions) ? shadowFamily.decisions : [];
    if (decisions.length === 0) {
      add(
        "shadow-decisions",
        `family "shadow-vs-decision" carries no per-decision comparison — "shadow agreed" without the decisions is an assertion, not a reading`,
      );
    }
    for (let i = 0; i < decisions.length; i++) {
      const d = decisions[i];
      const at = `report.families["shadow-vs-decision"].decisions[${i}]`;
      if (!isPlainObject(d)) {
        add("shadow-decision-shape", `${at} is not an object`);
        continue;
      }
      if (!isNonEmptyString(d.id)) add("shadow-decision-id", `${at}.id is empty`);
      if (!isNonEmptyString(d.shadowDecision)) add("shadow-decision-shadow", `${at}.shadowDecision is empty — the shadow side was not read`);
      if (!isNonEmptyString(d.actualDecision)) add("shadow-decision-actual", `${at}.actualDecision is empty — the real decision was not read`);
    }
    if (!Number.isInteger(shadowFamily.secondClaimCount)) {
      add("second-claim-shape", `family "shadow-vs-decision".secondClaimCount must be an integer`);
    } else if (shadowFamily.secondClaimCount !== 0) {
      add("second-claim", `family "shadow-vs-decision".secondClaimCount=${shadowFamily.secondClaimCount} — the observation produced a SECOND Claim`);
    }
  }

  const complete = problems.length === 0;
  return {
    state: complete ? REPORT_STATES.COMPLETE : REPORT_STATES.INCOMPLETE,
    problems,
    assertions: complete ? buildAssertions(report) : [],
    inventory: { families: familyInventory, checkouts: checkoutIds.length, readings: readingIds.size },
  };
}

/**
 * The per-assertion inventory a COMPLETE report produced. AC-1041's AC1 asks the criterion to
 * "逐项给出它校验了报告里的哪些断言" — this is that list, and it is derived from the report itself,
 * never restated as a constant.
 */
export function buildAssertions(report) {
  const checkouts = report.checkouts;
  const shadow = report.families["shadow-vs-decision"];
  const families = REQUIRED_FAMILIES.map((def) => {
    const readings = report.families[def.key].readings;
    return {
      key: def.key,
      label: def.label,
      readings: readings.length,
      positive: readings.filter((r) => r.expectation === "positive").length,
      negative: readings.filter((r) => r.expectation === "negative").length,
    };
  });
  return [
    {
      id: "two-checkouts",
      what: "at least two disposable checkouts of the same selected project",
      validated: true,
      observed: {
        selected: report.project.selected,
        candidateSha: report.project.candidateSha,
        checkouts: checkouts.map((c) => ({ id: c.id, toplevel: c.toplevel, head: c.head })),
        distinctToplevels: new Set(checkouts.map((c) => path.resolve(c.toplevel))).size,
      },
    },
    {
      id: "shared-temporary-remote",
      what: "one shared temporary bare remote used by every checkout",
      validated: true,
      observed: {
        path: report.sharedRemote.path,
        kind: report.sharedRemote.kind,
        temporary: report.sharedRemote.temporary,
        usedBy: report.sharedRemote.usedBy,
      },
    },
    {
      id: "positive-negative-case-inventory",
      what: "the seven required families each carry their own positive/negative readings",
      validated: true,
      observed: families,
    },
    {
      id: "zero-writes-original-project",
      what: "no write to the original project directories",
      validated: true,
      observed: {
        originalProjectWrites: report.isolation.originalProjectWrites,
        originalProjectDirs: report.isolation.originalProjectDirs,
      },
    },
    {
      id: "zero-writes-production-remote",
      what: "no write to the production remote",
      validated: true,
      observed: {
        productionRemoteWrites: report.isolation.productionRemoteWrites,
        productionRemotes: report.isolation.productionRemotes,
      },
    },
    {
      id: "shadow-vs-decision",
      what: "per-decision shadow-vs-actual comparison",
      validated: true,
      observed: {
        decisions: shadow.decisions.map((d) => ({ id: d.id, shadowDecision: d.shadowDecision, actualDecision: d.actualDecision })),
        compared: shadow.decisions.length,
      },
    },
    {
      id: "second-claim-zero",
      what: "no second Claim",
      validated: true,
      observed: { secondClaimCount: shadow.secondClaimCount },
    },
  ];
}

// ── three-state classification over the REAL report path ──────────────────────────────────────

/**
 * Read and classify a report on disk. ⛔ An absent report is `absent` (a distinct state), never
 * "incomplete-but-somehow-ok" and never a pass.
 *
 * @param {string} reportPath
 * @param {{tempRoot?: string}} [options]
 * @returns {{path: string, state: string, problems: Array<{code: string, detail: string}>, assertions: Array<object>, inventory: object|null}}
 */
export function classifyReportState(reportPath, options = {}) {
  const abs = path.resolve(reportPath);
  let raw;
  try {
    raw = fs.readFileSync(abs, "utf8");
  } catch (e) {
    const why = e && e.code === "ENOENT" ? "no file at that path" : String((e && e.message) || e);
    return {
      path: abs,
      state: REPORT_STATES.ABSENT,
      problems: [{ code: "report-absent", detail: `${abs}: ${why}` }],
      assertions: [],
      inventory: null,
    };
  }
  let report;
  try {
    report = JSON.parse(raw);
  } catch (e) {
    return {
      path: abs,
      state: REPORT_STATES.INCOMPLETE,
      problems: [{ code: "report-unparseable", detail: `${abs} is not valid JSON: ${(e && e.message) || e}` }],
      assertions: [],
      inventory: null,
    };
  }
  return { path: abs, ...validateReport(report, options) };
}

// ── the qualified fixture (only ever written under mkdtemp) ──────────────────────────────────

/**
 * A structurally COMPLETE report of the required shape. It stands in for the user-run report only
 * inside `--selfcheck` (it is never written to the real report path); ⛔ its green is NOT proof
 * that AC-1041's validation happened.
 */
export function buildFixtureReport(tempRoot) {
  const root = path.resolve(tempRoot);
  const checkoutA = path.join(root, "checkout-a");
  const checkoutB = path.join(root, "checkout-b");
  const remote = path.join(root, "shared-git-remote", "shared.git");
  for (const dir of [checkoutA, checkoutB, remote]) fs.mkdirSync(dir, { recursive: true });

  const selected = "quay-selected-project";
  const candidateSha = "a".repeat(40);
  const remoteSha = "b".repeat(40);
  const reading = (id, expectation, what, expected, observed, evidence) => ({
    id,
    case: what,
    expectation,
    expected,
    observed,
    evidence,
  });

  return {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    producedBy: {
      kind: "user-run",
      harness: HARNESS_REL,
      command: `node --test ${HARNESS_REL}`,
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: "2026-01-01T00:12:34.000Z",
      host: "fixture-host",
    },
    project: { selected, candidateBranch: "goal/GOAL-926", candidateSha },
    checkouts: [
      { id: "checkout-a", toplevel: checkoutA, head: candidateSha, disposable: true, project: selected },
      { id: "checkout-b", toplevel: checkoutB, head: remoteSha, disposable: true, project: selected },
    ],
    sharedRemote: {
      path: remote,
      kind: "bare",
      temporary: true,
      createdByRun: true,
      usedBy: ["checkout-a", "checkout-b"],
    },
    families: {
      "concurrent-admission": {
        label: REQUIRED_FAMILIES[0].label,
        readings: [
          reading(
            "concurrent-admission/admit-both",
            "positive",
            "two claims for disjoint Touches are admitted concurrently",
            "both checkouts admitted in the same round",
            "checkout-a admitted at 00:01:02, checkout-b admitted at 00:01:02 (same round)",
            "t.diagnostic AC-1040/dispatch overlap=false",
          ),
        ],
      },
      "overlap-touches-refusal": {
        label: REQUIRED_FAMILIES[1].label,
        readings: [
          reading(
            "overlap-touches-refusal/refuse-second",
            "negative",
            "an overlapping-Touches claim from the second checkout is REFUSED",
            "refused with touches-overlap",
            "checkout-b refused: touches-overlap (task-a in flight in checkout-a)",
            "t.diagnostic AC-1040/dispatch overlap={\"final\":\"not-dispatched\",\"verdict\":\"touches-overlap\"}",
          ),
        ],
      },
      "disjoint-control": {
        label: REQUIRED_FAMILIES[2].label,
        readings: [
          reading(
            "disjoint-control/admit-disjoint",
            "positive",
            "a disjoint-Touches claim is admitted (the refusal is not constant)",
            "admitted",
            "checkout-b admitted with casAttempts=1 and one child spawned",
            "t.diagnostic AC-1040/dispatch disjoint={\"final\":\"exited-not-landed\",\"verdict\":\"admitted\"}",
          ),
        ],
      },
      "renewal-and-expiry-reclaim": {
        label: REQUIRED_FAMILIES[3].label,
        readings: [
          reading(
            "renewal-and-expiry-reclaim/owner-alive",
            "positive",
            "an owner-alive claim cannot be reclaimed",
            "fresh reclaim refused",
            "freshReclaimRefused=true (owner alive at generation 1)",
            "t.diagnostic AC-1040/recovery claimGeneration=1",
          ),
          reading(
            "renewal-and-expiry-reclaim/expired-reclaimed",
            "negative",
            "an expired claim is reclaimed by the other checkout at generation 2",
            "reclaimed, generation 1 -> 2",
            "reclaimGeneration=2 after the lease expired",
            "t.diagnostic AC-1040/recovery reclaimGeneration=2",
          ),
        ],
      },
      "stale-generation-negatives": {
        label: REQUIRED_FAMILIES[4].label,
        readings: [
          reading(
            "stale-generation-negatives/stale-release",
            "negative",
            "a stale-generation release is refused",
            "release refused",
            "stale release refused: claim-landing-superseded",
            "t.diagnostic AC-1040/stale release refused",
          ),
          reading(
            "stale-generation-negatives/stale-result",
            "negative",
            "a stale-generation result is refused",
            "result refused",
            "stale result refused: claim-landing-superseded",
            "t.diagnostic AC-1040/stale result refused",
          ),
          reading(
            "stale-generation-negatives/stale-landing",
            "negative",
            "a stale-generation landing is refused (ffCode=5, status unchanged)",
            "landing refused, status stays ready",
            "staleFlip={\"ok\":false,\"refused\":\"claim-landing-superseded\"} staleFfCode=5",
            "t.diagnostic AC-1040/recovery staleFfCode=5",
          ),
        ],
      },
      "fan-in-success": {
        label: REQUIRED_FAMILIES[5].label,
        readings: [
          reading(
            "fan-in-success/current-generation-lands",
            "positive",
            "the current-generation claim lands through fan-in and the other checkout sees it",
            "ffCode=0 and developAtBare == landedSha",
            "currentFlip=true currentFfCode=0 developAtBare=seenFromA",
            "t.diagnostic AC-1040/recovery currentFfCode=0",
          ),
        ],
      },
      "shadow-vs-decision": {
        label: REQUIRED_FAMILIES[6].label,
        readings: [
          reading(
            "shadow-vs-decision/compare-both-sides",
            "positive",
            "every shadow decision is compared with the real decision",
            "two decisions, both sides read, zero CAS",
            "shadow-would-refuse / shadow-would-admit, casAttempts=0 on both",
            "t.diagnostic AC-1040/shadow markers=[\"refs/heads/task/task-y\"]",
          ),
        ],
        decisions: [
          { id: "decision-1", shadowDecision: "shadow-would-refuse", actualDecision: "not-dispatched (touches-overlap)" },
          { id: "decision-2", shadowDecision: "shadow-would-admit", actualDecision: "admitted" },
        ],
        secondClaimCount: 0,
      },
    },
    isolation: {
      originalProjectWrites: 0,
      productionRemoteWrites: 0,
      originalProjectDirs: ["/home/user/src/quay-selected-project"],
      productionRemotes: ["https://example.invalid/production.git"],
      witness: {
        kind: "GIT_TRACE",
        lines: 42,
        controls: { positive: true, negative: true },
        observedWrites: [
          { kind: "checkout", target: checkoutA },
          { kind: "checkout", target: checkoutB },
          { kind: "push", target: remote },
        ],
      },
    },
  };
}

// ── selfcheck: real child processes, real exit codes, real first stderr lines ────────────────

const ARM_SPECS = [
  { name: "absent-report", missing: true, expect: /EVIDENCE-REPORT ABSENT/ },
  { name: "unparseable-report", raw: "{ this is not json", expect: /EVIDENCE-REPORT UNPARSEABLE/ },
  { name: "single-checkout", mutate: (r) => { r.checkouts = r.checkouts.slice(0, 1); }, expect: /EVIDENCE-REPORT INCOMPLETE: checkouts/ },
  { name: "writes-original-project", mutate: (r) => { r.isolation.originalProjectWrites = 1; }, expect: /original-project-writes/ },
  { name: "writes-production-remote", mutate: (r) => { r.isolation.productionRemoteWrites = 2; }, expect: /production-remote-writes/ },
  { name: "shadow-missing", mutate: (r) => { delete r.families["shadow-vs-decision"]; }, expect: /shadow-vs-decision/ },
  { name: "second-claim", mutate: (r) => { r.families["shadow-vs-decision"].secondClaimCount = 1; }, expect: /second-claim/ },
  { name: "family-missing", mutate: (r) => { delete r.families["fan-in-success"]; }, expect: /fan-in-success/ },
  {
    name: "reading-id-shared",
    mutate: (r) => { r.families["disjoint-control"].readings[0].id = r.families["concurrent-admission"].readings[0].id; },
    expect: /reading-id-shared/,
  },
  { name: "shared-remote-not-temporary", mutate: (r) => { r.sharedRemote.temporary = false; }, expect: /shared-remote-not-temporary/ },
  { name: "candidate-sha-not-checked-out", mutate: (r) => { r.project.candidateSha = "c".repeat(40); }, expect: /candidate-sha-not-checked-out/ },
  { name: "witness-dead", mutate: (r) => { r.isolation.witness.lines = 0; }, expect: /witness-dead/ },
];

function runChildReport(reportPath, tempRoot) {
  const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--report", reportPath, "--temp-root", tempRoot], {
    encoding: "utf8",
    timeout: 120_000,
  });
  const stdout = result.stdout || "";
  const stderr = (result.stderr || "").trim();
  return { exitCode: result.status, stdout, stderr, firstLine: stderr.split("\n")[0] || "" };
}

function safeParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Run the qualified-fixture control plus every negative arm. Returns the selfcheck document whose
 * `verdict.code` is the process exit code.
 */
export function runSelfcheck(options = {}) {
  const keepTemp = options.keepTemp === true;
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "goal926-multicheckout-evidence-"));
  try {
    const fixture = buildFixtureReport(tempRoot);
    const fixturePath = path.join(tempRoot, "qualified-report.json");
    fs.writeFileSync(fixturePath, `${JSON.stringify(fixture, null, 2)}\n`);

    // Control: the qualified fixture must be GREEN (proves the validator is not constant-red).
    const control = runChildReport(fixturePath, tempRoot);
    const controlState = safeParseJson(control.stdout)?.report?.state ?? null;
    const controlFired = control.exitCode === 0 && controlState === REPORT_STATES.COMPLETE;

    // The REAL report path — reported, never gated by the selfcheck (its green is not AC-1041).
    const realReportPath = path.join(repoRootFromScript(), REPORT_REL);
    const real = classifyReportState(realReportPath, { tempRoot: options.tempRoot || os.tmpdir() });

    const fixtureValidation = validateReport(fixture, { tempRoot });

    const arms = [];
    for (const spec of ARM_SPECS) {
      const reportPath = spec.missing ? path.join(tempRoot, "does-not-exist.json") : path.join(tempRoot, `${spec.name}.json`);
      if (!spec.missing) {
        if (spec.raw !== undefined) {
          fs.writeFileSync(reportPath, spec.raw);
        } else {
          const mutated = structuredClone(fixture);
          spec.mutate(mutated);
          fs.writeFileSync(reportPath, `${JSON.stringify(mutated, null, 2)}\n`);
        }
      }
      const out = runChildReport(reportPath, tempRoot);
      const fired = out.exitCode === 1 && spec.expect.test(out.firstLine);
      arms.push({
        name: spec.name,
        exitCode: out.exitCode,
        firstLine: out.firstLine,
        expected: "exit 1 + first line matching " + spec.expect.source,
        fired,
      });
    }

    const allArmsFired = arms.every((arm) => arm.fired);
    const reasons = [];
    if (!controlFired) {
      reasons.push(
        `control NOT green: the qualified fixture exited ${control.exitCode} (state=${JSON.stringify(controlState)}) — the validator is red on a complete report`,
      );
    }
    for (const arm of arms) {
      if (!arm.fired) reasons.push(`arm ${arm.name} did NOT fire: exit ${arm.exitCode}, first line ${JSON.stringify(arm.firstLine)}`);
    }
    const ok = controlFired && allArmsFired;
    const code = ok ? 0 : 1;

    return {
      schema: CHECK_SCHEMA,
      goal: "GOAL-926",
      criterion: "AC-1041",
      command: "node scripts/analysis/goal926-multicheckout-evidence-check.mjs",
      generatedAt: new Date().toISOString(),
      run: {
        mode: "selfcheck",
        criterionEligible: true,
        tempRoot: keepTemp ? tempRoot : null,
        node: process.version,
        platform: `${process.platform}-${process.arch}`,
        cwd: process.cwd(),
      },
      verdict: { ok, code, reasons },
      ac1041: {
        criterionReading: "selfcheck — this proves the CHECKER works, NOT that AC-1041 is complete",
        realReport: { path: real.path, state: real.state, problems: real.problems },
        completion:
          "not-claimed — AC-1041's expect requires a user-run report; this task delivers only the validator, and the report is absent today",
        activation: "AC-1041 stays draft; this check does not flip it",
      },
      threeState: {
        values: Object.values(REPORT_STATES),
        reachable: {
          [REPORT_STATES.ABSENT]: "arm absent-report",
          [REPORT_STATES.INCOMPLETE]:
            "arms unparseable-report / single-checkout / writes-* / shadow-missing / second-claim / family-missing / reading-id-shared / shared-remote-not-temporary / candidate-sha-not-checked-out / witness-dead",
          [REPORT_STATES.COMPLETE]: "control qualified-fixture",
        },
      },
      selfcheck: {
        assertions: fixtureValidation.assertions,
        inventory: fixtureValidation.inventory,
        controls: { qualifiedFixtureExitsZero: control.exitCode === 0, qualifiedFixtureState: controlState },
        arms,
        allArmsFired,
        armCount: arms.length,
      },
    };
  } finally {
    if (!keepTemp) {
      try {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      } catch {
        /* best-effort: a leftover mkdtemp directory must never change the verdict */
      }
    }
  }
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────

function firstLineFor(result) {
  const [problem] = result.problems;
  if (result.state === REPORT_STATES.ABSENT) return `EVIDENCE-REPORT ABSENT: ${problem.detail}`;
  if (problem.code === "report-unparseable") return `EVIDENCE-REPORT UNPARSEABLE: ${problem.detail}`;
  return `EVIDENCE-REPORT INCOMPLETE: ${problem.code} — ${problem.detail}`;
}

function parseArgs(argv) {
  const opts = { mode: "selfcheck", reportPath: null, tempRoot: null, keepTemp: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--selfcheck") {
      opts.mode = "selfcheck";
    } else if (arg === "--report") {
      const value = argv[++i];
      if (!value) throw new Error("--report requires a path");
      opts.mode = "report";
      opts.reportPath = value;
    } else if (arg.startsWith("--report=")) {
      opts.mode = "report";
      opts.reportPath = arg.slice("--report=".length);
    } else if (arg === "--temp-root") {
      const value = argv[++i];
      if (!value) throw new Error("--temp-root requires a directory");
      opts.tempRoot = value;
    } else if (arg.startsWith("--temp-root=")) {
      opts.tempRoot = arg.slice("--temp-root=".length);
    } else if (arg === "--keep-temp") {
      opts.keepTemp = true;
    } else if (arg === "--json") {
      /* accepted: stdout is always one JSON document */
    } else if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (opts.mode === "report" && !opts.reportPath) throw new Error("--report requires a path");
  return opts;
}

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(`NOT-EVALUATED: ${(e && e.message) || e}`);
    return 3;
  }
  if (opts.help) {
    console.log("usage: node scripts/analysis/goal926-multicheckout-evidence-check.mjs [--selfcheck] [--keep-temp]");
    console.log("       node scripts/analysis/goal926-multicheckout-evidence-check.mjs --report <path> [--temp-root <dir>] [--json]");
    console.log("exit 0 = selfcheck green / report present-and-complete; 1 = red; 3 = not evaluated");
    return 0;
  }

  if (opts.mode === "report") {
    const result = classifyReportState(opts.reportPath, { tempRoot: opts.tempRoot || undefined });
    const ok = result.state === REPORT_STATES.COMPLETE;
    const doc = {
      schema: CHECK_SCHEMA,
      goal: "GOAL-926",
      criterion: "AC-1041",
      command: "node scripts/analysis/goal926-multicheckout-evidence-check.mjs --report <path>",
      generatedAt: new Date().toISOString(),
      run: { mode: "report", reportPath: result.path, tempRoot: opts.tempRoot ? path.resolve(opts.tempRoot) : path.resolve(os.tmpdir()) },
      verdict: {
        ok,
        code: ok ? 0 : 1,
        reasons: result.problems.map((p) => `${p.code}: ${p.detail}`),
      },
      report: result,
    };
    process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
    if (!ok) console.error(firstLineFor(result));
    return doc.verdict.code;
  }

  const doc = runSelfcheck({ keepTemp: opts.keepTemp, tempRoot: opts.tempRoot || undefined });
  process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
  if (!doc.verdict.ok) console.error(doc.verdict.reasons[0] || "NOT-EVALUATED: selfcheck failed with no reason");
  return doc.verdict.code;
}

if (isMainModule()) {
  // ⛔ Never process.exit() right after writing a large stdout: exit() truncates a piped stream at
  // the pipe buffer. Set exitCode and let the event loop drain.
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`NOT-EVALUATED: ${e && e.stack ? e.stack : e}`);
    process.exitCode = 3;
  }
}
