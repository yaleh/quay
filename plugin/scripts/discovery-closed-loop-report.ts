#!/usr/bin/env node
// discovery-closed-loop-report.ts — 架构发现自主闭环的**读侧总账**：一条 finding 从载体记录走到「修完
// 之后还复发吗」的**逐环读数**，以及每个常驻轮**按类枚举**的结局。
// (tasks/gap-discovery-closed-loop-acceptance-report-finding-to-merge-to-effect-on-real-hosts)
//
// ── THE QUESTION THIS MAKES ASKABLE ───────────────────────────────────────────────────────────────
// For each architecture-discovery finding, ON REAL HOSTS: did it actually close the loop?
//
//     carrier record → verifier/refuter verdicts → Task filed via ABI → merged on develop
//                    → post-merge EFFECT re-test (did the concept recur?)
//
// and, per resident round, WHICH of the enumerated outcomes happened. Both halves used to be
// unanswerable without an ad-hoc grep, and the ad-hoc greps disagreed with each other — that
// disagreement is the reason this task exists (see the Proposal's baseline paragraph).
//
// ── WHAT MUST NOT COUNT AS SUCCESS (explicit; the Proposal names these) ───────────────────────────
// `ingested N`, `not-triggered`, `verified` round state, `scan ran`, a Portfolio row without a merged
// fix, and a merged fix without a post-merge effect reading are ALL **intermediate states**. This
// report therefore never emits a single "success" boolean: it emits the CHAIN, one link at a time.
//
// ── THE EFFECT LINK IS A PREDICTION CHECKED AGAINST A MEASUREMENT (task
//    gap-discovery-verify-loop-refuter-and-independent-effect) ─────────────────────────────────────
// The post-merge effect used to be ONE mechanical reading — «the concept did not recur» — and `closed`
// was true when it came back negative. That is 硬规则 4 推论四's shape («没复现» and «修好了» were the
// same word). The effect link is now the fix task's OWN falsifiable prediction (`## Effect Prediction`,
// written at filing time) checked against that measurement, with three INDEPENDENT values:
// `prediction-confirmed` / `prediction-refuted` / `no-prediction` — and `not-evaluated:<reason>` when
// the prediction or the measurement could not be read (硬规则 3b). The old recurrence reading is kept
// beside it as `effect.recurrence`, so «nobody predicted» and «it did not recur» are different words at
// different levels. `closed` therefore requires EVERY link to be a value (which includes a REFUTER
// reading) AND the prediction to be matched by the measurement.
//
// ── EVERY LINK IS A VALUE OR AN EXPLICIT `not-evaluated:<reason>` (硬规则 3b) ─────────────────────
// `null` is never used for "could not read". A link that could not be read carries the string
// `not-evaluated:<reason>` naming WHY, so "I looked and found nothing" and "I could not look" are
// different words on every line — the failure mode this repo's 硬规则 3b exists to stop (a judge that
// cannot read its input must not return a value shaped like the passing one).
//
// ── ROUND CLASSES ARE ENUMERATED, NEVER BOOLEAN (the Proposal's Plan item 1) ──────────────────────
// `ran-with-clusters | ran-empty | not-due | budget-blocked(calls) | budget-blocked(usd) |
//  call-failure(<class>) | stopped-mid-round | disabled | engine-failure` — plus `unclassified(<reason>)`,
// which exists so that a shape this classifier does not know is REPORTED rather than silently dropped
// into one of the named buckets. Every class is counted SEPARATELY; there is no `blocked: true`.
//
// ── THE CLASS COMES FROM A TYPED FIELD, PROSE IS ONLY A LABELLED LEGACY LANE ───────────────────────
// (gap-discovery-report-typed-outcome-classification) `fact.value.outcome` is the producer's own
// STRUCTURED outcome — the vocabulary is declared ONCE in `driver-runtime.ts` (`FACT_OUTCOMES`) and
// stamped by the producers (`probe-routine.ts`, `quality-gate-driver.ts`). When it is present it DECIDES
// the class and the `reason` prose is never consulted: a successful scan whose reason merely contains a
// refusal phrase stays a success, and a kill-switch record phrased like a scan stays `disabled`.
// Records that PREDATE the contract are still classifiable from prose, but every row now carries
// `source` (`typed-outcome` / `typed-kind` / `legacy-prose` / `invalid-outcome`) and every round block
// counts the sources, so «decided by the contract» and «decided by prose» are two different readings
// instead of one number (硬规则 3b). ⛔ An outcome token that is present but NOT a member is
// `unclassified(outcome:<x>)` — never a success bucket, never silently prose-classified.
//
// ── REUSE, NEVER RE-DERIVE (硬规则 5b) ────────────────────────────────────────────────────────────
// The concept key comes from the ledger module's own `conceptKeyOfCluster` (the SAME value the round
// writes and the batch ingester dedups on); the landing commit from the portfolio module's own
// `deriveFixLandedCommit`; the recurrence reading from its `deriveRecurred`; the origin vocabulary from
// its `ORIGINS` / `AUTONOMOUS_ORIGINS`; the "half-round was interrupted" token from the driver's own
// `STOPPED_MID_ROUND`. A second copy of any of those would be a second definition to keep in step.
// The engine modules are resolved through the OSD routine's own `resolveEngineModule` and imported at
// RUNTIME (never a static `docs/analysis/...` import — that path is not shipped with the artifact).
// The ROUTINE lineage's identity is `routine-file-gate.ts`'s own `routineConceptKey` (the value the
// filing template writes into the task body and `probe-routine.ts` writes into the carrier), and its
// derived task id is that module's own `routineTaskId` — ⛔ no local re-spelling of either.
//
// ── TWO SOURCE PATHS, DECLARED AT THEIR BOUNDARIES (task gap-routine-finding-task-effect-lineage) ──
// `hosts[].findings` reports architecture-discovery findings from the PORTFOLIO projection.
// `hosts[].routine_lineage` reports each ROUTINE finding's own six links — finding, filing/task, task
// lifecycle, worker/fan-in/gate, merge, post-merge effect — read from the ROUTINE CARRIERS directly:
// `.quay/routine-findings.jsonl` (finding + filing-round), `.quay/task-status-events.jsonl`,
// `.quay/worker-outcome.jsonl`, `.quay/fan-in-step-trace.jsonl` and `.quay/gate-events.jsonl` (the last
// three FILTERED by task id — the gate store is 244 MB on this host). The Portfolio is deliberately NOT
// consulted for it: a routine finding is filed, dispatched and closed without ever entering the
// Portfolio (MEASURED 2026-12-10: the four findings the task names carry 0 Portfolio rows and all four
// have a task), so a Portfolio-only reader would print nothing for them — indistinguishable from
// «no such finding». Neither path reports the other's population.
//
// ── READ-ONLY, DETERMINISTIC, NEVER A GATE ────────────────────────────────────────────────────────
// This script opens every carrier `O_RDONLY` and WRITES NOTHING — no carrier, no cache, no ledger. It
// spends no model call and changes no budget. Same inputs ⇒ byte-identical output: no wall-clock "now"
// enters the report (every cutoff is taken from a value IN the carriers — a merge commit's own time).
//
// ── EXIT CODES ────────────────────────────────────────────────────────────────────────────────────
//   0  a report was produced (⛔ NOT "the loop is closed" — that is a field, not an exit code)
//   2  a usage error, or an input that could not be READ at all (no host root, unreadable carrier set)
// The report is deliberately NOT wired into `runner-static-gate.ts`; a ratchet over it would be a
// different task with its own baseline.
//
// Usage:
//   node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts \
//     --host=quay=/data/home/yale/work/quay --json
//   … --host=<name>=<root> (repeatable; default: one host, basename of --root (default: this repo))
//   … --routine=<name>     (repeatable; default: open-semantic-discovery) — the resident routine whose
//                            per-round Facts are classified. When OMITTED, the routine LINEAGE covers
//                            every routine the carrier names (a silently OSD-only lineage would hide
//                            every other routine's findings).
//   … --since=<iso>        (default: none) — the OBSERVATION WINDOW, applied to ROUNDS and to the
//                            routine-lineage POPULATION (a concept is in it when one of its scans is).
//                            Findings are otherwise reported whole (their carriers are not windowed), so
//                            a finding whose chain started before the window is still visible.
//   … --json               machine output; otherwise a text rendering of the same object.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawnSync } from "node:child_process";
import { isDirectEntry, parseArgs as baseParseArgs } from "./gate-script-base.ts";
// The ONE "plain record" narrowing (kernel leaf, finding `asrecord-pair`, routine `semantic-dedup-scan`).
// `isObj` is the local reading name used by ~20 call sites; the BODY exists once, in the leaf.
import { isPlainRecord as isObj } from "../../packages/quay/src/kernel/plain-record.ts";
import { SCRIPT_REPO_ROOT, resolveEngineModule, readRefuterStage } from "./open-semantic-discovery-routine.ts";
import { STOPPED_MID_ROUND, isFactOutcome, type FactOutcome } from "./driver-runtime.ts";
import {
  routineConceptKey,
  routineTaskId,
  // The numeric architecture-metric vocabulary is declared at the WRITE site (the filing template) and
  // imported here so there is ONE definition of each name/token across the two sides (硬规则 5b).
  ARCHITECTURE_METRIC,
  CONCEPT_RECURS_METRIC,
  ARCHITECTURE_METRIC_KINDS,
  ARCHITECTURE_METRIC_COMPARATORS,
  ARCHITECTURE_INSTRUMENT_VERSIONS,
} from "./routine-file-gate.ts";

// ── the carriers this report reads (relative to a host's SHARED checkout) ─────────────────────────

/** The Portfolio: the finding ledger — one line per finding, plus append-only correction/rating/domain
 *  lines. This is the finding CARRIER of record; every chain starts here. */
const PORTFOLIO_REL = ".quay/discovery-portfolio.jsonl";
/** The OSD carrier: `scan-round` + one `cluster` record per finding, carrying the verifier/refuter
 *  verdicts and (since gap-discovery-findings-lack-stable-identity…) the concept identity. */
const OSD_FINDINGS_REL = ".quay/open-semantic-discovery-findings.jsonl";
/** arch-discovery's mechanical carrier: `finding` records keyed by `finding_fp`. */
const ARCH_FINDINGS_REL = ".quay/arch-discovery-findings.jsonl";
/** The routine-findings carrier (semantic-dedup-scan / freshness-refresh findings). */
const ROUTINE_FINDINGS_REL = ".quay/routine-findings.jsonl";
/** The cross-project dogfood carrier — same cluster shape as OSD's (`verifier_verdict` /
 *  `refutation_verdict` / `confirmed`), so it shares OSD's reader. */
const DOGFOOD_FINDINGS_REL = ".quay/cross-project-dogfood-findings.jsonl";
/** The round carrier the resident driver writes: one record per resident round, each holding a Fact
 *  named after the routine it ran. */
const QUALITY_ROUND_REL = ".quay/quality-round.jsonl";

// ── the ROUTINE-LINEAGE evidence carriers (the second source path; see `ROUTINE_SOURCE_DECLARATION`) ─
//
// ⛔ ALL FOUR are read FILTERED BY TASK ID (`readCarrierFiltered`), never whole:
//   `.quay/gate-events.jsonl` is 244 MB / 807k lines on this host (measured 2026-12-10) and the report
//   needs at most a handful of records per task. A whole-file JSON.parse pass costs ~0.8 GB RSS for
//   two matching lines; the filtered line reader costs ~80 MB and the same half second.
const TASK_STATUS_EVENTS_REL = ".quay/task-status-events.jsonl";
const WORKER_OUTCOME_REL = ".quay/worker-outcome.jsonl";
const FAN_IN_STEP_TRACE_REL = ".quay/fan-in-step-trace.jsonl";
const GATE_EVENTS_REL = ".quay/gate-events.jsonl";

/** The Portfolio line kinds. Declared HERE, character-for-character as `discovery-portfolio.mjs` names
 *  them, because the report reads the RAW lines (it needs line numbers for the citation) rather than
 *  going through `readPortfolio` — which folds the same kinds together and loses the line. */
const PORTFOLIO_KIND = "portfolio_finding";
const PORTFOLIO_CORRECTION_KIND = "portfolio_correction";

/** The finding carrier each `origin_carrier` value names → how its verdict is read. A carrier absent
 *  from this table is NOT assumed verdict-less: the link becomes `not-evaluated:…` naming the carrier. */
const VERDICT_READERS: Record<string, { rel: string; kind: string }> = {
  [OSD_FINDINGS_REL]: { rel: OSD_FINDINGS_REL, kind: "cluster" },
  [DOGFOOD_FINDINGS_REL]: { rel: DOGFOOD_FINDINGS_REL, kind: "dogfood-cluster" },
  [ARCH_FINDINGS_REL]: { rel: ARCH_FINDINGS_REL, kind: "finding" },
  [ROUTINE_FINDINGS_REL]: { rel: ROUTINE_FINDINGS_REL, kind: "finding" },
};

/** The carriers whose verdicts are read with the CLUSTER shape (`verifier_verdict` /
 *  `refutation_verdict` / `confirmed`). Both writers emit that vocabulary; naming them together keeps
 *  the reader from growing a second, drifting copy for the second host. */
const CLUSTER_SHAPED_CARRIERS: readonly string[] = [OSD_FINDINGS_REL, DOGFOOD_FINDINGS_REL];

// ── the enumerated round classes (the Proposal's Plan item 1, verbatim, + one escape hatch) ────────

export const ROUND_CLASSES = Object.freeze([
  "ran-with-clusters",
  "ran-empty",
  "not-due",
  "budget-blocked(calls)",
  "budget-blocked(usd)",
  "call-failure(<class>)",
  "stopped-mid-round",
  "disabled",
  "engine-failure",
] as const);

/** The escape hatch. A Fact whose shape this classifier does not recognise lands HERE, named, rather
 *  than in one of the buckets above — so a new refusal shape shows up as itself in the table instead of
 *  silently inflating `budget-blocked`. ⛔ It is NOT a ninth member of ROUND_CLASSES: the nine are the
 *  vocabulary the task declares, and adding a tenth to that list would be claiming a class that has
 *  never been observed. */
export const UNCLASSIFIED_PREFIX = "unclassified(";

/** WHICH reading decided a row's class. Four values, because "a structured field said so" (contract or
 *  the pre-contract `scan-round` shape), "the prose said so" (a record older than the contract) and "a
 *  structured field was present but unintelligible" are three DIFFERENT claims about the same row. */
export type FactClassSource = "typed-outcome" | "typed-kind" | "legacy-prose" | "invalid-outcome";

// ── the chain, in order (AC3's link sequence) ─────────────────────────────────────────────────────

export const LINK_ORDER = Object.freeze(["carrier", "verifier", "refuter", "task", "merge", "effect"] as const);
export type LinkName = (typeof LINK_ORDER)[number];

// ── small pure helpers ────────────────────────────────────────────────────────────────────────────

const isStr = (x: unknown, min = 0): boolean => typeof x === "string" && x.trim().length >= min;

/** THE "could not read it" value. Every link uses this shape and no other. */
export const notEvaluated = (reason: string): string => `not-evaluated:${reason}`;
const isNotEvaluated = (x: unknown): boolean => isStr(x, 1) && String(x).startsWith("not-evaluated:");

/** The contract token → this report's class name. IDENTITY for the five substantive states (one
 *  vocabulary; ⛔ a second mapping table would be a second definition to keep in step, 硬规则 5b), and
 *  `unknown` is its OWN class — ⛔ never folded into a success/failure bucket. */
export const FACT_OUTCOME_CLASS: Readonly<Record<FactOutcome, string>> = Object.freeze({
  "ran-with-clusters": "ran-with-clusters",
  "ran-empty": "ran-empty",
  "not-due": "not-due",
  "disabled": "disabled",
  "failed": "failed",
  unknown: notEvaluated("fact-outcome-unknown"),
});

/** One `*.jsonl` carrier, read line-by-line. Returns the parseable records WITH their 1-based line
 *  numbers (the citation the chain carries) and the count of lines that did not parse. A carrier that
 *  is ABSENT is its own state (`present:false`) — never an empty record list that reads as "no data". */
export interface CarrierRead {
  rel: string;
  file: string | null;
  present: boolean;
  lines: number;
  records: { rec: Record<string, unknown>; line: number }[];
  malformed_lines: number;
  /** Parseable records that carry NO string `kind`. For a kind-bearing carrier every line is supposed
   *  to declare one, so a label-less line is a record whose ROLE was lost — it must be counted and
   *  named, ⛔ never silently folded into "not a finding" (see `KIND_BEARING_CARRIERS`). */
  kindless_lines: number;
  reason: string | null;
}

/** Carriers whose reader contract requires a `kind` on every line (the finding/verdict carriers).
 *  ⛔ `quality-round.jsonl` is deliberately NOT here: its records are round heartbeats keyed by
 *  `round`/`facts`, they legitimately carry no `kind`, and requiring one would turn a whole healthy
 *  carrier into 90k "violations". The distinction is positional (per carrier), not a keyword guess. */
export const KIND_BEARING_CARRIERS: readonly string[] = [
  PORTFOLIO_REL,
  OSD_FINDINGS_REL,
  ARCH_FINDINGS_REL,
  ROUTINE_FINDINGS_REL,
  DOGFOOD_FINDINGS_REL,
];

export function readCarrier(root: string | null, rel: string): CarrierRead {
  const base: CarrierRead = { rel, file: null, present: false, lines: 0, records: [], malformed_lines: 0, kindless_lines: 0, reason: null };
  if (root === null) return { ...base, reason: "no-shared-checkout-could-be-named-for-this-host" };
  const file = path.join(root, rel);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return { ...base, file, present: false, reason: code === "ENOENT" ? null : `carrier-unreadable:${code ?? String(e)}` };
  }
  const records: { rec: Record<string, unknown>; line: number }[] = [];
  let malformed = 0;
  let kindless = 0;
  const kindRequired = KIND_BEARING_CARRIERS.includes(rel);
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!.trim();
    if (raw === "") continue;
    try {
      const rec = JSON.parse(raw) as unknown;
      if (isObj(rec)) {
        records.push({ rec, line: i + 1 });
        // A line whose `kind` was deleted (or never written) is a RECORD whose role is unknown. It
        // parses, so `malformed_lines` never saw it, and a kind-filtering reader then silently drops
        // it — the row would vanish from the chain while the carrier still looked clean (硬规则 3b).
        if (kindRequired && !isStr(rec.kind, 1)) kindless += 1;
      } else malformed += 1;
    } catch {
      malformed += 1;
    }
  }
  return { ...base, file, present: true, lines: lines.length - 1, records, malformed_lines: malformed, kindless_lines: kindless, reason: null };
}

/** `git merge-base --is-ancestor <sha> <branch>` — is this commit ON the landing branch?
 *  `null` (its own value) when the question could not be ASKED (git unrunnable / sha unknown), so a
 *  verification failure never reads as "not on develop" (硬规则 3b). */
export function isOnBranch(root: string, sha: string, branch: string): boolean | null {
  const r = spawnSync("git", ["-C", root, "merge-base", "--is-ancestor", sha, branch], { encoding: "utf8" });
  if (r.error || r.status === null) return null;
  if (r.status === 0) return true;
  if (r.status === 1) return false; // a real "no" — the only exit code that means "not an ancestor"
  return null;                      // 128 etc. = the question could not be asked (bad sha / no branch)
}

// ── the SHARED CHECKOUT: a report about REAL carriers must name the same checkout the writers use ──

/** Resolve the host's shared checkout. Read from git (`--git-common-dir`), never guessed from the
 *  caller's cwd: run from a task worktree, `.quay/` in the worktree is NOT where the loops write. */
export function sharedCheckoutOf(root: string): { ok: boolean; root: string | null; reason: string | null } {
  const r = spawnSync("git", ["-C", root, "rev-parse", "--git-common-dir"], { encoding: "utf8" });
  if (r.error) return { ok: false, root: null, reason: `git-unrunnable:${r.error.code ?? r.error.message}` };
  if (r.status !== 0) return { ok: false, root: null, reason: `git-rev-parse-exited-${r.status}` };
  let common = String(r.stdout ?? "").trim();
  if (common === "") return { ok: false, root: null, reason: "empty-git-common-dir" };
  if (!path.isAbsolute(common)) common = path.join(root, common);
  const shared = path.dirname(common);
  if (!fs.existsSync(shared)) return { ok: false, root: null, reason: `${shared}-does-not-exist` };
  return { ok: true, root: shared, reason: null };
}

// ── the engine modules (runtime import, reused loader) ────────────────────────────────────────────

/** The narrow slice of `docs/analysis/discovery-experience-ledger.mjs` this report consumes. */
export interface LedgerModule {
  conceptKeyOfCluster: (rec: unknown) => string | null;
  /** The ledger's OWN component normalization (line suffixes stripped, deduped, sorted). Consumed here
   *  so the report can ask "does this record carry a SUBJECT at all?" with the same normalization the
   *  key is built from — a second normalizer would be a second answer to that question. */
  normalizeConceptComponents: (components: unknown) => string[];
}
/** The narrow slice of `docs/analysis/discovery-portfolio.mjs` this report consumes. */
export interface PortfolioModule {
  readPortfolio: (root: string, opts?: Record<string, unknown>) => {
    ok: boolean;
    records: Record<string, unknown>[];
    ratings: Record<string, unknown>[];
    assignments: Record<string, unknown>[];
    corrections: Record<string, unknown>[];
    orphan_corrections: string[];
    file: string | null;
    malformed_lines: number;
    reason?: string;
  };
  deriveFixLandedCommit: (root: string, fixTask: unknown, opts?: Record<string, unknown>) => {
    ok: boolean;
    commit?: string | null;
    committed_at?: number | null;
    subject?: string | null;
    reason: string;
  };
  deriveRecurred: (root: string, opts?: { components?: unknown; since?: unknown }) => {
    recurred: boolean | null;
    reason: string;
    evidence_outcome_ids: string[];
  };
  ORIGINS: readonly string[];
  AUTONOMOUS_ORIGINS: readonly string[];
}

export interface EngineModules {
  ok: boolean;
  reason: string | null;
  ledger: LedgerModule | null;
  portfolio: PortfolioModule | null;
}

/**
 * Load the two engine modules the report needs, at RUNTIME, through the OSD routine's own resolver.
 * ⛔ A failure is NOT fatal for the report: the carrier counts and the round classes need no engine
 * module, so an unresolvable engine degrades the module-dependent LINKS to
 * `not-evaluated:OPEN_DISCOVERY_MODULES_UNRESOLVED:<detail>` while the rest of the report still prints.
 * That is the honest shape — "the engine could not be read" must not turn into either a crash (no
 * report at all) or a blank link (indistinguishable from a clean one).
 */
export async function loadEngineModules(): Promise<EngineModules> {
  const load = async (file: string): Promise<Record<string, unknown> | null> => {
    const r = resolveEngineModule(SCRIPT_REPO_ROOT, file);
    if (r.path === null) return null;
    try {
      return (await import(/* @vite-ignore */ pathToFileURLHref(r.path))) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  const ledger = await load("discovery-experience-ledger.mjs");
  const portfolio = await load("discovery-portfolio.mjs");
  const missing: string[] = [];
  if (ledger === null || !isFn(ledger.conceptKeyOfCluster) || !isFn(ledger.normalizeConceptComponents)) missing.push("discovery-experience-ledger.mjs");
  if (portfolio === null || !isFn(portfolio.readPortfolio) || !isFn(portfolio.deriveFixLandedCommit)) {
    missing.push("discovery-portfolio.mjs");
  }
  if (missing.length > 0) {
    return { ok: false, reason: `OPEN_DISCOVERY_MODULES_UNRESOLVED:${missing.join("+")}`, ledger: null, portfolio: null };
  }
  return {
    ok: true,
    reason: null,
    ledger: ledger as unknown as LedgerModule,
    portfolio: portfolio as unknown as PortfolioModule,
  };
}

const isFn = (x: unknown): boolean => typeof x === "function";
/** Built without the `url` import so the module's own import list stays as short as it reads. */
const pathToFileURLHref = (p: string): string => new URL(`file://${p}`).href;

// ── ROUND CLASSIFICATION ──────────────────────────────────────────────────────────────────────────

export interface RoundRow {
  /** The resident round's own timestamp, as the round carrier recorded it. */
  ts: string | null;
  round: unknown;
  run_id: unknown;
  cls: string;
  /** The Fact's own reason string, verbatim — the citation for the class. */
  reason: string;
  detail: Record<string, unknown> | null;
  /** WHICH reading produced `cls` (see `FactClassSource`). A row whose class came from the typed
   *  contract and one whose class came from legacy prose are the same `cls` string but different
   *  claims, so the difference is a field, not a footnote. */
  source: FactClassSource;
}

/**
 * Classify ONE routine Fact out of a resident round record. PURE.
 *
 * THE ORDER OF THE TESTS IS THE PRECEDENCE RULE, and the two halves of it are different in kind:
 *   ⓪–② TYPED — decided by a STRUCTURED field (`value.outcome` from the contract, `value.kind ===
 *      "scan-round"` from the pre-contract producer, the record's own `stopped_mid_round` /
 *      `skipped_routines` flags). When `value.outcome` is a contract member it DECIDES the class and the
 *      `reason` prose is never read: «a scan found nothing» cannot be re-read as «the scan did not run»
 *      just because the reason happens to contain a refusal word, and the reverse (硬规则 2).
 *   ③–⑨ LEGACY PROSE — only for records that predate the contract (no `value.outcome` and no
 *      `scan-round` kind). Kept so a historical carrier stays readable, but every such row is labelled
 *      `source:"legacy-prose"` and counted separately in the round block.
 *
 * @param fact the `{name, value, state, reason}` Fact from a `quality-round` record
 * @param record the containing record (for `stopped_mid_round` / `skipped_routines`)
 * @param routine the routine name this Fact is about
 */
export function classifyRoundFact(
  fact: Record<string, unknown>,
  record: Record<string, unknown>,
  routine: string,
): { cls: string; reason: string; detail: Record<string, unknown> | null; source: FactClassSource } {
  const reason = isStr(fact.reason, 1) ? String(fact.reason) : "";
  const state = isStr(fact.state, 1) ? String(fact.state) : "";
  const value = isObj(fact.value) ? fact.value : {};

  // ① the ROUND-LEVEL interruption readings win over the Fact's own words: a round the caller recorded
  //    as interrupted did not finish, whatever the last Fact it managed to emit says. Both are
  //    STRUCTURED fields on the record — this is the typed half, ⛔ not prose.
  if (record.stopped_mid_round === true || isObj(record.stopped_mid_round)) {
    return { cls: "stopped-mid-round", reason, detail: isObj(record.stopped_mid_round) ? record.stopped_mid_round : null, source: "typed-kind" };
  }
  if (Array.isArray(record.skipped_routines) && record.skipped_routines.includes(routine)) {
    return { cls: "stopped-mid-round", reason, detail: { skipped_routines: record.skipped_routines }, source: "typed-kind" };
  }

  // ② THE CONTRACT. `value.outcome` is the producer's own outcome word; the vocabulary is declared once
  //    in driver-runtime's `FACT_OUTCOMES`. ⛔ Present ⇒ it decides, full stop. Present but NOT a member
  //    ⇒ its own `unclassified(outcome:<x>)` (a structured field we could not read must not borrow a
  //    success/failure class name — 硬规则 3b).
  if (value.outcome !== undefined) {
    if (isFactOutcome(value.outcome)) {
      const cls = FACT_OUTCOME_CLASS[value.outcome];
      return { cls, reason, detail: { outcome: value.outcome }, source: "typed-outcome" };
    }
    return { cls: `${UNCLASSIFIED_PREFIX}outcome:${JSON.stringify(value.outcome)})`, reason, detail: null, source: "invalid-outcome" };
  }

  // ②b A RECORD WRITTEN BEFORE THE CONTRACT, by a producer that ALREADY emitted structured fields: the
  //    probe track has carried `triggerState` ∈ {fired, not-due, blocked} (+ `fired` / `findings`) since
  //    long before `outcome` existed, and some records predate even `triggerState` (measured on the real
  //    carrier: two `not-due` rows written 2026-12-09T16:47/17:01 carry only `fired:false`). Reading
  //    THOSE is still a TYPED read (⛔ not prose) — it is what lets the real, historical carrier be
  //    classified instead of re-labelled "unclassified" forever.
  //    ⛔ A value carrying neither field (e.g. a driver-owned routine) falls through to the prose lane.
  //    ⛔ `fired:false` WITHOUT `triggerState` is «did not fire, WHY is not on the record» ⇒ `unknown`,
  //    ⛔ not `not-due` (the reason may just as well have been a halt or an absent instrument).
  {
    const triggerState = isStr(value.triggerState, 1) ? String(value.triggerState) : null;
    const fired = value.fired === true ? true : value.fired === false ? false : null;
    if (triggerState === "not-due") {
      return { cls: "not-due", reason, detail: { triggerState }, source: "typed-kind" };
    }
    if (triggerState === "blocked") {
      // fired:false + blocked = the producer could not run its scan (halted / instrument absent / spec
      // unreadable / argv unavailable). Not a result ⇒ its own `unknown`, ⛔ not ran-empty.
      return { cls: notEvaluated("fact-outcome-unknown"), reason, detail: { triggerState, fired }, source: "typed-kind" };
    }
    if (triggerState === "fired" || (triggerState === null && fired === true)) {
      if (state === "failed") return { cls: "failed", reason, detail: { triggerState, fired }, source: "typed-kind" };
      if (typeof value.findings === "number") {
        const n = value.findings;
        return { cls: n > 0 ? "ran-with-clusters" : "ran-empty", reason, detail: { triggerState, fired, findings: n }, source: "typed-kind" };
      }
      // A fired run whose outcome the producer could not settle (e.g. the FILE-ONLY guard could not read
      // the tree, so its output was not trusted) is a blocked reading, never a zero-finding success.
      return { cls: notEvaluated("fact-outcome-unknown"), reason, detail: { triggerState, fired }, source: "typed-kind" };
    }
    if (triggerState === null && fired === false) {
      return { cls: notEvaluated("fact-outcome-unknown"), reason, detail: { fired: false }, source: "typed-kind" };
    }
  }

  // ③ …and the routine's OWN half-round token, which the driver and the routine share (driver-runtime's
  //    `STOPPED_MID_ROUND`) — reused rather than re-spelled. (Prose: a pre-contract record only.)
  if (reason.includes(STOPPED_MID_ROUND)) return { cls: "stopped-mid-round", reason, detail: null, source: "legacy-prose" };

  // ④ engine failure: the round could not even load the modules it drives.
  if (/engine modules unresolved/i.test(reason)) return { cls: "engine-failure", reason, detail: null, source: "legacy-prose" };

  // ⑤ disabled: the kill switch. Recognises BOTH spellings in the carriers
  //    (`disabled: …` from OSD, `not-evaluated:disabled — …` from the other routines) and the
  //    `enabled:false` value, so a host that has switched the track off is not read as "not due".
  if (/^disabled\b/.test(reason) || /^not-evaluated:disabled\b/.test(reason) || value.enabled === false) {
    return { cls: "disabled", reason, detail: null, source: "legacy-prose" };
  }

  // ⑥ budget refusals, separated by WHICH ceiling refused — the two are different facts about the host
  //    (a calls ceiling says the rate is the binding constraint; a usd ceiling says the price is).
  if (/^budget-24h\b/.test(reason) || reason.startsWith("not-evaluated:budget-24h")) {
    return { cls: "budget-blocked(calls)", reason, detail: null, source: "legacy-prose" };
  }
  if (/^budget-usd-24h\b/.test(reason) || reason.startsWith("not-evaluated:budget-usd-24h")) {
    return { cls: "budget-blocked(usd)", reason, detail: null, source: "legacy-prose" };
  }

  // ⑦ not due: the schedule said no. Both spells again.
  if (/^not due\b/.test(reason) || reason.startsWith("not-evaluated:not-due")) {
    return { cls: "not-due", reason, detail: null, source: "legacy-prose" };
  }

  // ⑧ the round RAN, in the PRE-CONTRACT producer's typed shape: `scan-round` is the value the routine
  //    emits for a round it actually executed; the cluster count splits it into the two ran classes.
  //    ⛔ `state` is NOT consulted as the primary signal here: the value's own `kind` is what the routine
  //    writes when it ran, and a round whose Fact is a scan-round with clusters is not the same reading
  //    as one without.
  if (value.kind === "scan-round") {
    const clusters = isObj(value.clusters) ? value.clusters : {};
    const total = typeof clusters.total === "number" ? clusters.total : null;
    if (total === null) {
      return { cls: `${UNCLASSIFIED_PREFIX}scan-round-without-cluster-count)`, reason, detail: null, source: "typed-kind" };
    }
    return { cls: total > 0 ? "ran-with-clusters" : "ran-empty", reason, detail: { clusters_total: total }, source: "typed-kind" };
  }

  // ⑨ a named call failure: `not-evaluated:<class>: …`. The class is the token between the colons —
  //    taken from the reason, so a NEW failure class appears in the table as itself.
  const m = /^not-evaluated:([A-Za-z0-9._-]+)\b/.exec(reason);
  if (m) return { cls: `call-failure(${m[1]})`, reason, detail: null, source: "legacy-prose" };

  // ⑩ nothing above matched. Report the shape itself rather than filing it under a name that would be a
  //    claim about it (硬规则 3b).
  const head = reason === "" ? state || "<no-reason>" : reason.slice(0, 48);
  return { cls: `${UNCLASSIFIED_PREFIX}${head})`, reason, detail: null, source: "legacy-prose" };
}

/**
 * Walk the round carrier and classify every Fact about `routine`, inside the observation window.
 *
 * ⛔ One resident ROUND may emit more than one Fact for the same routine across the driver's life (a
 * restart re-evaluates); this report does NOT deduplicate them. Each Fact is a separate OBSERVATION by
 * the driver, and collapsing two observations into one would be inventing a round identity the carrier
 * does not carry (the `round` counter resets on restart, so it cannot serve as one).
 */
export function classifyRounds(
  carrier: CarrierRead,
  routine: string,
  since: string | null,
): { rows: RoundRow[]; classes: Record<string, number>; sources: Record<string, number>; records_examined: number; not_evaluated: string | null } {
  const rows: RoundRow[] = [];
  const classes: Record<string, number> = {};
  const sources: Record<string, number> = {};
  let examined = 0;
  if (!carrier.present) {
    return { rows, classes, sources, records_examined: 0, not_evaluated: notEvaluated(`round-carrier-absent:${carrier.rel}`) };
  }
  if (carrier.malformed_lines > 0) {
    // A partially-parseable round carrier means the class table is over a TRUNCATED population. Say so
    // rather than printing counts that silently omit the unreadable rounds.
    return {
      rows,
      classes,
      sources,
      records_examined: 0,
      not_evaluated: notEvaluated(`round-carrier-partial:${carrier.malformed_lines}-unparseable-line(s)`),
    };
  }
  for (const { rec } of carrier.records) {
    const ts = isStr(rec.ts, 1) ? String(rec.ts) : null;
    if (since !== null) {
      if (ts === null) continue;
      if (Date.parse(ts) < Date.parse(since)) continue;
    }
    const facts = Array.isArray(rec.facts) ? rec.facts : [];
    const matching = facts.filter((f) => isObj(f) && f.name === routine);
    if (matching.length === 0) continue;
    examined += 1;
    for (const f of matching) {
      const c = classifyRoundFact(f, rec, routine);
      classes[c.cls] = (classes[c.cls] ?? 0) + 1;
      sources[c.source] = (sources[c.source] ?? 0) + 1;
      rows.push({ ts, round: rec.round ?? null, run_id: rec.run_id ?? null, cls: c.cls, reason: c.reason, detail: c.detail, source: c.source });
    }
  }
  return { rows, classes, sources, records_examined: examined, not_evaluated: null };
}

// ── THE CHAIN ─────────────────────────────────────────────────────────────────────────────────────

export interface HostFinding {
  finding_id: string;
  carrier: { rel: string; line: number; kind: string; id: string | null };
  /** The finding's identity, or an explicit `not-evaluated:<reason>` when none could be derived —
   *  ⛔ never `null` and ⛔ never a `<none>` placeholder (AC2). */
  concept_key: string;
  concept_key_reason: string | null;
  /** WHERE the key came from — a row's own field, a derivation from the origin record, or a derivation
   *  from the row itself. The three are different readings of "this is the same concept", so they are
   *  not collapsed into one (硬规则 3b). */
  concept_key_from: string | null;
  origin: string | null;
  origin_class: "autonomous" | "known-non-autonomous" | "unknown";
  origin_ref: string | null;
  origin_carrier: string | null;
  verifier: unknown;
  refuter: unknown;
  /** WHY an `undetermined` refutation did not settle — the OSD refuter's own four-value vocabulary,
   *  read through the SAME `readRefuterStage` the refuter writes behind. `null` for a determinate
   *  verdict AND for a record that carries no refutation at all; the `refuter` link's own value is what
   *  tells those two apart. */
  refuter_cause: string | null;
  /** WHERE each verdict was read from — the "real ids at every link" half of AC3. `null` when the link
   *  could not be resolved to a record at all. */
  verifier_source: { rel: string; line: number } | null;
  refuter_source: { rel: string; line: number } | null;
  confirmed: boolean | null;
  outcome: unknown;
  task_id: unknown;
  task_status: unknown;
  merge_commit: unknown;
  effect: unknown;
  chain: { complete: boolean; closed: boolean; furthest_link: string; missing: string[] };
}

/** Which origin vocabulary member a raw value is, with `unknown` as its OWN value (AC4). An absent or
 *  out-of-vocabulary origin is `unknown` — never folded into the autonomous share's numerator, and
 *  never folded into a "non-autonomous" bucket either (it is not known to be either). */
export function originClassOf(raw: unknown, origins: readonly string[], autonomous: readonly string[]): HostFinding["origin_class"] {
  if (!isStr(raw, 1)) return "unknown";
  const v = String(raw);
  if (!origins.includes(v)) return "unknown";
  return autonomous.includes(v) ? "autonomous" : "known-non-autonomous";
}

/** Resolve the CARRIER RECORD a Portfolio row points at — the row's `origin_carrier` + `origin_ref`.
 *  ⛔ ONE resolution rule, shared by the verdicts AND the concept key (硬规则 5b): the record a verdict
 *  is read from and the record a subject is derived from must be the same record, or a row could be
 *  judged by one cluster and keyed by another. */
function resolveOriginRecord(
  host: { carriers: Map<string, CarrierRead> },
  row: Record<string, unknown>,
):
  | { ok: true; rec: Record<string, unknown>; line: number; rel: string; kind: string }
  | { ok: false; reason: string; rel: string | null; kind: string | null } {
  const originCarrier = isStr(row.origin_carrier, 1) ? String(row.origin_carrier) : null;
  const ref = isStr(row.origin_ref, 1) ? String(row.origin_ref) : isStr(row.finding_id, 1) ? String(row.finding_id) : null;
  if (originCarrier === null) return { ok: false, reason: "no-origin_carrier-on-the-finding-row", rel: null, kind: null };
  const reader = VERDICT_READERS[originCarrier];
  if (reader === undefined) {
    return { ok: false, reason: `no-verdict-reader-for-origin_carrier:${originCarrier}`, rel: null, kind: null };
  }
  const carrier = host.carriers.get(reader.rel);
  if (carrier === undefined || !carrier.present) {
    return { ok: false, reason: `origin-carrier-absent:${reader.rel}`, rel: reader.rel, kind: reader.kind };
  }
  const hit = findOriginRecord(carrier, reader.rel, reader.kind, originCarrier, ref);
  if (hit === null) return { ok: false, reason: `no-${reader.kind}-record-for:${String(ref)}`, rel: reader.rel, kind: reader.kind };
  return { ok: true, rec: hit.rec, line: hit.line, rel: reader.rel, kind: reader.kind };
}

/** WHAT AN ABSENT `refutation_verdict` MEANS, per origin carrier.
 *
 *  ⛔ THE TWO ARE DIFFERENT FACTS and must not share a word (硬规则 3b):
 *    • OSD / dogfood — the refuter STAGE exists and ran; this particular record carries no answer. The
 *      absence is about the RECORD.
 *    • arch-discovery / routine-scan — the writer has no refuter stage at all (measured 2026-10-22:
 *      0 of the arch `finding` records and 0 of the routine `finding` records carry the field). The
 *      absence is about the MECHANISM. This task wires the READ side for all three origins; it does not
 *      pretend the two writers grew a stage they do not have.
 *  Both values are `not-evaluated:` — never a verdict — so neither can be read as «refuted» or «survived». */
const REFUTER_ABSENCE_REASON: Record<string, string> = {
  [OSD_FINDINGS_REL]: "no-refutation_verdict-on-the-cluster-record",
  [DOGFOOD_FINDINGS_REL]: "no-refutation_verdict-on-the-dogfood-cluster-record",
  [ARCH_FINDINGS_REL]: "arch-discovery-has-no-refuter-stage",
  [ROUTINE_FINDINGS_REL]: "routine-scan-has-no-refuter-stage",
};

/** Read the verifier/refuter verdicts out of the carrier the finding's `origin_carrier` names.
 *
 *  ⛔ ONE REFUTER READER FOR ALL THREE ORIGINS (硬规则 5b): the refuter's field names and vocabulary are
 *  the OSD round's own, so they are read through `readRefuterStage` — the SAME function the OSD round
 *  writes behind. Before this task the arch/routine branches did not read the field at all: they returned
 *  a hard-coded `not-evaluated:<origin>-has-no-refuter-stage`, which meant a record that DID carry a
 *  refutation could never have been seen. The hard-coded reason now survives ONLY as the fallback for a
 *  record that carries no `refutation_verdict`, where it states a true fact about the mechanism. */
function verdictsFor(
  host: { carriers: Map<string, CarrierRead> },
  row: Record<string, unknown>,
): { verifier: unknown; refuter: unknown; refuter_cause: string | null; confirmed: boolean | null; source: { rel: string; line: number } | null } {
  const resolved = resolveOriginRecord(host, row);
  if (!resolved.ok) {
    return { verifier: notEvaluated(resolved.reason), refuter: notEvaluated(resolved.reason), refuter_cause: null, confirmed: null, source: null };
  }
  const rec = resolved.rec;
  const source = { rel: resolved.rel, line: resolved.line };
  // THE SHARED READING: a record that carries the refuter's own fields is consumed on every origin.
  const refuter = readRefuterStage(rec);
  const refuterValue: unknown = refuter.verdict !== null
    ? refuter.verdict
    : notEvaluated(REFUTER_ABSENCE_REASON[resolved.rel] ?? `no-refuter-record-reader-for:${resolved.rel}`);
  if (CLUSTER_SHAPED_CARRIERS.includes(resolved.rel)) {
    return {
      verifier: isStr(rec.verifier_verdict, 1) ? String(rec.verifier_verdict) : notEvaluated("no-verifier_verdict-on-the-cluster-record"),
      refuter: refuterValue,
      refuter_cause: refuter.undetermined_cause,
      confirmed: typeof rec.confirmed === "boolean" ? rec.confirmed : null,
      source,
    };
  }
  if (resolved.rel === ARCH_FINDINGS_REL) {
    return {
      verifier: isStr(rec.verdict, 1) ? String(rec.verdict) : notEvaluated("no-verdict-on-the-arch-finding-record"),
      refuter: refuterValue,
      refuter_cause: refuter.undetermined_cause,
      confirmed: null,
      source,
    };
  }
  // routine-findings: the scan's own mechanical verdict, plus the SAME shared refuter reading.
  return {
    verifier: isStr(rec.verdict, 1) ? String(rec.verdict) : notEvaluated("no-verdict-on-the-routine-finding-record"),
    refuter: refuterValue,
    refuter_cause: refuter.undetermined_cause,
    confirmed: null,
    source,
  };
}

/** Find the origin record a Portfolio row points at, per carrier convention. */
function findOriginRecord(
  carrier: CarrierRead,
  rel: string,
  kind: string,
  originCarrier: string,
  ref: string | null,
): { rec: Record<string, unknown>; line: number } | null {
  if (ref === null) return null;
  if (CLUSTER_SHAPED_CARRIERS.includes(rel)) {
    return carrier.records.find(({ rec }) => rec.kind === kind && rec.record_id === ref) ?? null;
  }
  if (rel === ARCH_FINDINGS_REL) {
    return carrier.records.find(({ rec }) => rec.kind === kind && rec.finding_fp === ref) ?? null;
  }
  // routine-findings: the origin_ref convention is `<runId>#<findingId>`.
  const at = ref.lastIndexOf("#");
  if (at <= 0) return null;
  const runId = ref.slice(0, at);
  const findingId = ref.slice(at + 1);
  void originCarrier;
  return carrier.records.find(({ rec }) => rec.kind === kind && rec.runId === runId && rec.findingId === findingId) ?? null;
}

// ── THE EFFECT PREDICTION (Plan item 2) — an INDEPENDENT prediction, not just «did it recur?» ────────
//
// THE DEFECT THIS CLOSES (task gap-discovery-verify-loop-refuter-and-independent-effect, fact 3): the
// effect link used to be ONE mechanical reading — «the same concept key did not recur after the fix» —
// and `closed` was true when that reading came back negative. That is 硬规则 4 推论四's shape: «没复现»
// and «修好了» were the same word, and nothing said what the fix PREDICTED. An independent Evaluator is
// exactly a prediction made BEFORE the fix lands, checked against the measurement AFTER it does.
//
// WHERE THE PREDICTION LIVES: the FIX TASK's own body, in a `## Effect Prediction` section written at
// filing time (the routine filing template now emits one; see `renderRoutineTaskBody`). ⛔ Not the
// portfolio row and not the carrier record: those are written by the ingester AFTER the fix landed, so a
// prediction stored there could be — and historically would be — written with hindsight. The fix task is
// the artifact that exists BEFORE the merge, which is what makes «prediction» the right word.
//
// THREE INDEPENDENT VALUES (AC3), never a boolean:
//   `prediction-confirmed` — a prediction was written AND the post-merge measurement matched it;
//   `prediction-refuted`   — a prediction was written AND the measurement contradicted it;
//   `no-prediction`        — the fix task was READ and carries no `## Effect Prediction` section.
// An effect that could not be judged at all stays `not-evaluated:<reason>` (never one of the three), and
// an UNREADABLE/unparseable prediction is also `not-evaluated:` — «I could not read the prediction» must
// not be filed under «no prediction was written» (硬规则 3b).
//
// ⛔ THE OLD RECURRENCE READING IS KEPT, as a SUB-READING (`effect.recurrence`), never deleted: it is the
// measurement the prediction is checked against, and `no-prediction` therefore still shows what the
// mechanical reading said. That is what keeps `no-prediction` from being isomorphic to the old
// `no-recurrence-after-fix` (AC3): they are different words at different levels.
export const EFFECT_KINDS = Object.freeze(["prediction-confirmed", "prediction-refuted", "no-prediction"] as const);
export type EffectKind = (typeof EFFECT_KINDS)[number];

/** The closed vocabulary of FALSIFIABLE metrics a prediction may name. ⛔ A metric outside this list is
 *  `not-evaluated:unknown-effect-prediction-metric:<name>` — a report that answered a metric it does not
 *  know how to measure would be inventing its own verdict (硬规则 3b).
 *
 *  TWO metrics, TWO INDEPENDENT QUESTIONS (task gap-routine-effect-metric-postmerge):
 *    · `concept_recurs_after_merge` — «is the same concept key seen again after the merge?» (boolean);
 *    · `architecture_metric_after_merge` — «did the ORIGINAL numeric reading the finding was filed about
 *      reach the bound it named?» (a number compared against a comparator/target).
 *  «The concept did not recur» is NOT evidence that the number moved into its target: a fix can be
 *  complete and non-recurring while the metric stays outside its bound. They are therefore judged
 *  independently and printed beside each other — ⛔ never collapsed into one field.
 *
 *  ⛔ The metric NAME and the architecture vocabulary are declared in `routine-file-gate.ts`, the WRITE
 *  site (the filing template is the only artifact that exists before the merge), and imported here so
 *  one definition serves both sides (硬规则 5b). */
export const EFFECT_PREDICTION_METRICS = Object.freeze([CONCEPT_RECURS_METRIC, ARCHITECTURE_METRIC] as const);

/** The three INDEPENDENT states a numeric metric effect can be in. `not-evaluated` is its own value, not
 *  a flavour of «refuted»: an unmeasured metric must never read as «the fix did not reach its target». */
export const ARCHITECTURE_METRIC_EFFECT_STATES = Object.freeze(["confirmed", "refuted", "not-evaluated"] as const);

export interface EffectPrediction {
  metric: string;
  /** The boolean claim of a `concept_recurs_after_merge` prediction. `null` for a numeric metric, whose
   *  claim is carried by `comparator`/`target` (a numeric prediction has no `true`/`false` to state). */
  expected: boolean | null;
  statement: string | null;
  /** When the prediction was written, as the task states it. ⛔ Reported, never guessed: `null` when the
   *  body carries no `recorded_at:` line (absence is absence). */
  recorded_at: string | null;
  /** ── the numeric architecture-metric fields (all `null` for `concept_recurs_after_merge`) ── */
  reading_kind: string | null;
  scope: string | null;
  /** The generated inventory key at the time of writing. ⛔ Recorded, never the identity: the LOGICAL
   *  `scope` is what survives a re-spelled key (see `resolveInventoryReading`). */
  reading_key: string | null;
  /** The ORIGINAL reading the finding was filed about. */
  value: number | null;
  comparator: string | null;
  target: number | null;
  instrument: string | null;
  instrument_version: string | null;
  /** The carrier record the original reading came from. A number with no provenance cannot be re-checked. */
  provenance: string | null;
}

export type EffectPredictionRead =
  | { state: "present"; prediction: EffectPrediction }
  | { state: "absent" }
  | { state: "unreadable"; reason: string }
  | { state: "unparseable"; reason: string }
  | { state: "unknown-metric"; metric: string };

const unbacktick = (s: string): string => s.replace(/^`+|`+$/g, "").trim();

/** Read a fix task's `## Effect Prediction` section. PURE over the file's bytes.
 *
 *  The five outcomes are deliberately separate: an ABSENT section means «nobody predicted», an
 *  UNREADABLE task file means «I could not look», an UNPARSEABLE section means «something is there but I
 *  cannot read it», and an UNKNOWN METRIC means «a prediction exists that this report cannot measure».
 *  Folding any two of them together would recreate 硬规则 3b. */
export function readEffectPrediction(root: string | null, taskId: string | null): EffectPredictionRead {
  if (root === null) return { state: "unreadable", reason: "no-shared-checkout-could-be-named" };
  if (taskId === null) return { state: "unreadable", reason: "the-finding-carries-no-fix-task-to-predict-from" };
  const file = path.join(root, "tasks", `${taskId}.md`);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return { state: "unreadable", reason: code === "ENOENT" ? `no-task-file:tasks/${taskId}.md` : `task-file-unreadable:${code ?? String(e)}` };
  }
  const heading = /^##\s+Effect Prediction\s*$/im.exec(text);
  if (heading === null) return { state: "absent" };
  const rest = text.slice(heading.index + heading[0].length);
  const nextHeading = /^##\s+\S/m.exec(rest);
  const section = nextHeading === null ? rest : rest.slice(0, nextHeading.index);
  const field = (name: string): string | null => {
    const m = new RegExp(`^\\s*[-*]\\s*${name}\\s*:\\s*(.+)$`, "im").exec(section);
    return m === null ? null : unbacktick(m[1]!);
  };
  const metric = field("metric");
  if (metric === null || metric === "") return { state: "unparseable", reason: "the-section-carries-no-metric-line" };
  // ⛔ THE METRIC IS CHECKED FIRST: a metric this report does not know how to measure must not then be
  //    parsed field-by-field (a `vibes_are_good` prediction that happens to carry a malformed `expected`
  //    line would be filed under «unparseable» instead of «a metric I cannot measure» — two different
  //    claims, 硬规则 3b).
  if (!(EFFECT_PREDICTION_METRICS as readonly string[]).includes(metric)) return { state: "unknown-metric", metric };

  // `expected` is REQUIRED for the boolean metric and OPTIONAL for the numeric one (whose claim is the
  // comparator/target pair). When present it must still be a real boolean — never coerced.
  let expected: boolean | null = null;
  const expectedRaw = field("expected");
  if (expectedRaw !== null) {
    if (/^true$/i.test(expectedRaw)) expected = true;
    else if (/^false$/i.test(expectedRaw)) expected = false;
    else return { state: "unparseable", reason: `expected-is-not-true/false:${JSON.stringify(expectedRaw)}` };
  }

  const blank: Omit<EffectPrediction, "metric" | "expected" | "statement" | "recorded_at"> = {
    reading_kind: null, scope: null, reading_key: null, value: null, comparator: null, target: null,
    instrument: null, instrument_version: null, provenance: null,
  };

  if (metric === CONCEPT_RECURS_METRIC) {
    if (expected === null) return { state: "unparseable", reason: "the-section-carries-no-expected-line" };
    return {
      state: "present",
      prediction: { metric, expected, statement: field("statement"), recorded_at: field("recorded_at"), ...blank },
    };
  }

  // ── `architecture_metric_after_merge`: every field below is REQUIRED, each with its OWN reason ──────
  const text_ = (name: string): string | { error: string } => {
    const v = field(name);
    return v === null || v === "" ? { error: `the-architecture-metric-prediction-carries-no-${name}-line` } : v;
  };
  const number_ = (name: string): number | { error: string } => {
    const v = text_(name);
    if (typeof v !== "string") return v;
    const n = Number(v);
    return Number.isFinite(n) ? n : { error: `${name}-is-not-a-number:${JSON.stringify(v)}` };
  };
  const readingKind = text_("reading_kind");
  if (typeof readingKind !== "string") return { state: "unparseable", reason: readingKind.error };
  if (!(ARCHITECTURE_METRIC_KINDS as readonly string[]).includes(readingKind)) {
    return { state: "unparseable", reason: `reading_kind-outside-the-closed-vocabulary:${readingKind}` };
  }
  const scope = text_("scope");
  if (typeof scope !== "string") return { state: "unparseable", reason: scope.error };
  const value = number_("value");
  if (typeof value !== "number") return { state: "unparseable", reason: value.error };
  const comparator = text_("comparator");
  if (typeof comparator !== "string") return { state: "unparseable", reason: comparator.error };
  if (!(ARCHITECTURE_METRIC_COMPARATORS as readonly string[]).includes(comparator)) {
    return { state: "unparseable", reason: `comparator-outside-the-closed-vocabulary:${comparator}` };
  }
  const target = number_("target");
  if (typeof target !== "number") return { state: "unparseable", reason: target.error };
  const instrument = text_("instrument");
  if (typeof instrument !== "string") return { state: "unparseable", reason: instrument.error };
  const provenance = text_("provenance");
  if (typeof provenance !== "string") return { state: "unparseable", reason: provenance.error };
  const instrumentVersion = field("instrument_version");
  if (instrumentVersion !== null && !(ARCHITECTURE_INSTRUMENT_VERSIONS as readonly string[]).includes(instrumentVersion)) {
    return { state: "unparseable", reason: `instrument_version-outside-the-closed-vocabulary:${instrumentVersion}` };
  }
  return {
    state: "present",
    prediction: {
      metric, expected, statement: field("statement"), recorded_at: field("recorded_at"),
      reading_kind: readingKind, scope, reading_key: field("reading_key"),
      value, comparator, target, instrument, instrument_version: instrumentVersion, provenance,
    },
  };
}

// ── THE NUMERIC POST-MERGE READING (task gap-routine-effect-metric-postmerge) ─────────────────────────
//
// WHERE THE NUMBER COMES FROM: the routine carrier's own `scan-round` records. Each round carries an
// `inventory` map of numeric readings (`{"files:plugin/scripts": 347, "entities:packages/quay/src":
// 1204, …}`) — the SAME carrier and the SAME records the recurrence sub-reading already reads, so this
// adds no scanner and no carrier (Plan: «reuse existing readers and carriers»).
//
// THREE THINGS THAT MUST NOT COLLAPSE INTO ONE «not-evaluated» (AC4), each with its own reason:
//   1. NO SCAN RAN AFTER THE MERGE       ⇒ `no-scan-of-<routine>-ran-after-the-merge` (empty window);
//   2. THE SCAN CANNOT SUPPLY THE READING ⇒ `incompatible-source-scope:<detail>` — the round was read,
//      but it carries no reading for that logical scope / that kind (a DIFFERENT claim: the observation
//      happened and does not cover the thing being predicted);
//   3. A DIFFERENT INSTRUMENT GENERATION  ⇒ `incompatible-instrument-version:predicted=…,observed=…` —
//      the number exists but is not the same quantity (bare scope key = file count; typed key =
//      entity/functions/… count). Comparing across generations would invent a measurement.
// A round that ran but recorded NO numeric inventory is #2's sibling with its own reason
// (`…-carries-no-numeric-inventory`): «the scan ran» is not «the scan measured anything».
//
// THE LOGICAL SCOPE IS THE IDENTITY, THE GENERATED KEY IS NOT: the instrument re-spells the key between
// rounds (measured on this host's `.quay/routine-findings.jsonl`: `packages/quay/src` → `files:packages/
// quay/src` → `entities:packages/quay/src`). A prediction whose `reading_key` no longer exists is still
// comparable when `<reading_kind>:<scope>` (or, for the file count, the bare `<scope>`) is present — the
// resolution is REPORTED (`key_resolution`) rather than assumed.

/** One `scan-round` record's own reading — the numeric measurement source, separate from `RoutineScanRef`
 *  (which is the per-concept scan list and must not grow an inventory map it never used). */
export interface ScanRoundReading {
  run_id: string | null;
  ts: string | null;
  line: number;
  probe: string | null;
  inventory: Record<string, number> | null;
}

/** The numeric half of a round's `inventory`, or `null` when it recorded none. ⛔ Strings and booleans in
 *  there are dropped rather than coerced: `"n/a"` is not the number 0. */
export function numericInventoryOf(raw: unknown): Record<string, number> | null {
  if (!isObj(raw)) return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  return Object.keys(out).length === 0 ? null : out;
}

/** Which INSTRUMENT GENERATION a round's inventory was written in, derived from the key namespace. The
 *  carrier records no version field, so this is the reading that can actually be taken — reported as a
 *  value, never assumed (`null` when the round has no numeric inventory at all). */
export function instrumentVersionOf(inventory: Record<string, number> | null): string | null {
  if (inventory === null) return null;
  const keys = Object.keys(inventory);
  if (keys.length === 0) return null;
  const typed = keys.filter((k) => {
    const at = k.indexOf(":");
    return at > 0 && (ARCHITECTURE_METRIC_KINDS as readonly string[]).includes(k.slice(0, at));
  });
  if (typed.length === keys.length) return "typed-inventory";
  if (typed.length === 0) return "legacy-bare";
  return "mixed";
}

/** Apply a comparator OUTSIDE any round's state. `null` for a comparator outside the closed vocabulary
 *  (the reader rejects those, so this is unreachable from a parsed prediction — but a second caller must
 *  not get a silent `false`, i.e. a silent «refuted»). */
function compareToTarget(value: number, comparator: string, target: number): boolean | null {
  switch (comparator) {
    case "<": return value < target;
    case "<=": return value <= target;
    case ">": return value > target;
    case ">=": return value >= target;
    case "==": return value === target;
    case "!=": return value !== target;
    default: return null;
  }
}

const scopeOfInventoryKey = (key: string): string => {
  const at = key.indexOf(":");
  const head = at > 0 ? key.slice(0, at) : null;
  return head !== null && (ARCHITECTURE_METRIC_KINDS as readonly string[]).includes(head) ? key.slice(at + 1) : key;
};

/** Find the reading for the predicted (kind, logical scope) in ONE round's inventory.
 *  Resolution order — each step REPORTED, never silently substituted:
 *    1. the prediction's own generated key (`exact-generated-key`);
 *    2. the canonical typed key `<kind>:<scope>` (`typed-key…` / `regenerated-key-same-logical-scope`);
 *    3. the legacy bare `<scope>` key — ONLY for `files`, whose count the pre-typing generation wrote
 *       under the bare scope (measured on the real carrier; ⛔ an `entities` prediction must not be
 *       resolved from a file count).
 *  Anything else is a SCOPE incompatibility and says exactly which half is missing. */
export function resolveInventoryReading(
  inventory: Record<string, number>,
  prediction: Pick<EffectPrediction, "reading_kind" | "scope" | "reading_key">,
): { key: string; value: number; resolution: string } | { error: string } {
  const kind = String(prediction.reading_kind);
  const scope = String(prediction.scope);
  const own = prediction.reading_key;
  if (own !== null && typeof inventory[own] === "number") return { key: own, value: inventory[own]!, resolution: "exact-generated-key" };
  const typed = `${kind}:${scope}`;
  if (typeof inventory[typed] === "number") {
    return { key: typed, value: inventory[typed]!, resolution: own === null ? "typed-key-from-reading_kind+scope" : "regenerated-key-same-logical-scope" };
  }
  if (kind === "files" && typeof inventory[scope] === "number") {
    return { key: scope, value: inventory[scope]!, resolution: own === null ? "legacy-bare-scope-key" : "regenerated-key-same-logical-scope" };
  }
  const sameScope = Object.keys(inventory).filter((k) => scopeOfInventoryKey(k) === scope);
  if (sameScope.length === 0) return { error: `the-post-merge-scan-carries-no-reading-for-scope-${scope}` };
  return { error: `the-post-merge-scan-carries-no-${kind}-reading-for-scope-${scope} (observed: ${sameScope.join(",")})` };
}

/** WHERE a numeric post-merge reading may be looked for. Two declared source paths, and the portfolio
 *  chain honestly says it has none (⛔ not «the routine did not scan»): */
export interface ArchitectureMetricSource {
  since: string;
  routine: string | null;
  /** `routine-carriers-direct` — the scans of THIS routine from `.quay/routine-findings.jsonl`;
   *  `portfolio-projection` — a chain that reads no routine scan carrier at all. */
  source_path: "routine-carriers-direct" | "portfolio-projection";
  scans: readonly ScanRoundReading[];
}

/** Compare a numeric prediction against the LATEST post-merge `scan-round` reading of the same logical
 *  scope. Returns `{state, reason, evaluated, …}` — ⛔ never a bare boolean: «could not look» and «looked
 *  and it is outside the bound» are different values (硬规则 3b), and AC4 requires each to say why. */
export function readArchitectureMetricAfterMerge(
  prediction: EffectPrediction,
  source: ArchitectureMetricSource,
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    metric: prediction.metric,
    reading_kind: prediction.reading_kind,
    scope: prediction.scope,
    predicted_reading_key: prediction.reading_key,
    original_value: prediction.value,
    comparator: prediction.comparator,
    target: prediction.target,
    instrument: prediction.instrument,
    predicted_instrument_version: prediction.instrument_version,
    provenance: prediction.provenance,
    since: source.since,
    source_path: source.source_path,
  };
  const notEvaluatedMetric = (reason: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    ...base, evaluated: false, state: "not-evaluated", reason: notEvaluated(reason), ...extra,
  });

  if (source.source_path === "portfolio-projection") {
    return notEvaluatedMetric("incompatible-source-scope:the-portfolio-projection-chain-reads-no-routine-scan-carrier", { scans_after_merge: null });
  }
  const sinceMs = Date.parse(source.since);
  const later = source.scans.filter((s) => s.ts !== null && Number.isFinite(Date.parse(s.ts)) && Date.parse(s.ts) > sinceMs);
  const routineName = String(source.routine ?? "(unknown-routine)");
  if (later.length === 0) {
    return notEvaluatedMetric(`no-scan-of-${routineName}-ran-after-the-merge`, { scans_after_merge: 0 });
  }
  const numeric = later.filter((s) => s.inventory !== null && Object.keys(s.inventory).length > 0);
  if (numeric.length === 0) {
    return notEvaluatedMetric(`post-merge-scan-of-${routineName}-carries-no-numeric-inventory`, {
      scans_after_merge: later.length,
      numeric_scans_after_merge: 0,
    });
  }
  // THE LATEST numeric reading after the merge. ⛔ Not the first: a later round supersedes an earlier one
  // for the same scope, and reporting the oldest would let a fix be judged by a pre-fix-era number.
  const reading = numeric.reduce((a, b) => (Date.parse(String(b.ts)) >= Date.parse(String(a.ts)) ? b : a));
  const observedVersion = instrumentVersionOf(reading.inventory);
  const withReading = {
    ...base,
    scans_after_merge: later.length,
    numeric_scans_after_merge: numeric.length,
    reading_run_id: reading.run_id,
    reading_ts: reading.ts,
    reading_line: reading.line,
    observed_instrument_version: observedVersion,
  };
  if (prediction.instrument_version !== null && prediction.instrument_version !== observedVersion) {
    return {
      ...withReading, evaluated: false, state: "not-evaluated",
      reason: notEvaluated(`incompatible-instrument-version:predicted=${prediction.instrument_version},observed=${String(observedVersion)}`),
    };
  }
  if (prediction.instrument !== null && reading.probe !== null && prediction.instrument !== reading.probe) {
    return {
      ...withReading, evaluated: false, state: "not-evaluated",
      reason: notEvaluated(`incompatible-instrument:predicted=${prediction.instrument},observed=${reading.probe}`),
    };
  }
  const resolved = resolveInventoryReading(reading.inventory!, prediction);
  if ("error" in resolved) {
    return { ...withReading, evaluated: false, state: "not-evaluated", reason: notEvaluated(`incompatible-source-scope:${resolved.error}`) };
  }
  const satisfies = compareToTarget(resolved.value, String(prediction.comparator), Number(prediction.target));
  if (satisfies === null) {
    return {
      ...withReading, evaluated: false, state: "not-evaluated",
      reason: notEvaluated(`comparator-outside-the-closed-vocabulary:${String(prediction.comparator)}`),
    };
  }
  return {
    ...withReading,
    evaluated: true,
    state: satisfies ? "confirmed" : "refuted",
    observed_reading_key: resolved.key,
    key_resolution: resolved.resolution,
    post_merge_value: resolved.value,
    delta_from_prediction_value: prediction.value === null ? null : resolved.value - prediction.value,
    satisfies_target: satisfies,
    reason: satisfies ? "THE_POST_MERGE_READING_SATISFIES_THE_PREDICTED_TARGET" : "THE_POST_MERGE_READING_DOES_NOT_SATISFY_THE_PREDICTED_TARGET",
  };
}


/**
 * THE POST-MERGE EFFECT READING (Plan items 2-3). The MEASUREMENT is taken AFTER the merge commit's own
 * time — never before it, and never from the fix task's own AC — and is then checked against the fix
 * task's own prediction.
 *
 * Two independent measurements, both from real carriers:
 *   (a) the OSD carrier: does the SAME concept key occur again, strictly after the landing?
 *   (b) the evidence store, through the portfolio module's own `deriveRecurred` (the SAME derivation
 *       the Portfolio row's `recurred` field is built from, reused rather than re-implemented).
 *
 * A reading that could not be taken is `not-evaluated:<reason>` — and if no measurement could be taken
 * the whole link is `not-evaluated`, because "we could not look" must not read as "it did not recur"
 * (硬规则 3b; this is precisely the value AC5's negative control turns on).
 */
function effectReading(
  host: { root: string | null; carriers: Map<string, CarrierRead>; modules: EngineModules; conceptKeyOf: (rec: unknown) => string | null },
  row: Record<string, unknown>,
  merge: { sha: string; committed_at_iso: string } | null,
  conceptKey: string | null,
  taskId: string | null,
): unknown {
  if (merge === null) return notEvaluated("no-merge-commit-to-read-the-effect-after");
  const since = merge.committed_at_iso;

  // (a) later occurrences of the same concept, by concept key.
  const osd = host.carriers.get(OSD_FINDINGS_REL);
  let conceptReading: Record<string, unknown> | null = null;
  if (!host.modules.ok) {
    conceptReading = { source: "open-semantic-discovery-carrier", evaluated: false, reason: notEvaluated(String(host.modules.reason)) };
  } else if (osd === undefined || !osd.present) {
    conceptReading = { source: "open-semantic-discovery-carrier", evaluated: false, reason: notEvaluated(`carrier-absent:${OSD_FINDINGS_REL}`) };
  } else {
    // ⛔ THE FINDING'S OWN RESOLVED KEY, not a second derivation: the row's `concept_key` field when it
    //    carries one (the stable identity the ingest writes), else the shared derivation. Re-deriving it
    //    here would let the key the row is identified by and the key its recurrence is judged by differ.
    const key = conceptKey;
    if (key === null) {
      conceptReading = { source: "open-semantic-discovery-carrier", evaluated: false, reason: notEvaluated("the-finding-has-no-concept-key-to-recur") };
    } else {
      const sinceMs = Date.parse(since);
      const later = osd.records
        .filter(({ rec }) => rec.kind === "cluster" && isStr(rec.ts, 1) && Date.parse(String(rec.ts)) > sinceMs)
        .filter(({ rec }) => host.conceptKeyOf(rec) === key)
        .map(({ rec, line }) => ({ record_id: rec.record_id ?? null, ts: rec.ts ?? null, line }));
      conceptReading = {
        source: "open-semantic-discovery-carrier",
        evaluated: true,
        concept_key: key,
        since,
        recurred: later.length > 0,
        later_occurrences: later,
        reason: later.length > 0 ? "SAME_CONCEPT_KEY_AFTER_THE_MERGE" : "NO_LATER_OCCURRENCE_OF_THIS_CONCEPT_KEY",
      };
    }
  }

  // (b) the evidence store, via the portfolio module's own recurrence derivation.
  let storeReading: Record<string, unknown>;
  if (!host.modules.ok || host.modules.portfolio === null) {
    storeReading = { source: "architecture-evidence-store", evaluated: false, reason: notEvaluated(String(host.modules.reason)) };
  } else if (host.root === null) {
    storeReading = { source: "architecture-evidence-store", evaluated: false, reason: notEvaluated("no-shared-checkout-could-be-named") };
  } else {
    const d = host.modules.portfolio.deriveRecurred(host.root, { components: row.components, since });
    storeReading = {
      source: "architecture-evidence-store",
      evaluated: d.recurred !== null,
      recurred: d.recurred,
      evidence_outcome_ids: d.evidence_outcome_ids,
      reason: d.recurred === null ? notEvaluated(`deriveRecurred:${d.reason}`) : d.reason,
    };
  }

  const readings = [conceptReading, storeReading];
  const recurredHits = readings.filter((r) => r !== null && r.evaluated === true && r.recurred === true);
  const evaluated = readings.filter((r) => r !== null && r.evaluated === true);
  // THE MECHANICAL SUB-READING, unchanged in substance: it used to BE the effect link; it is now the
  // measurement the prediction is checked against. Its three states keep their old words.
  const recurrence: { kind: string | null; reason: string; since: string; readings: unknown[] } =
    recurredHits.length > 0
      ? { kind: "recurred-after-fix", since, readings, reason: "AT_LEAST_ONE_READING_FOUND_THE_CONCEPT_AGAIN_AFTER_THE_MERGE" }
      : evaluated.length === readings.length
        ? { kind: "no-recurrence-after-fix", since, readings, reason: "EVERY_READING_WAS_TAKEN_AND_NONE_FOUND_A_RECURRENCE" }
        : { kind: null, reason: notEvaluated(`effect-not-evaluated:${readings.filter((r) => r !== null && r.evaluated !== true).map((r) => String(r!.reason)).join("+")}`), since, readings };

  // ── THE PREDICTION vs THE MEASUREMENT ──────────────────────────────────────────────────────────────
  // ⛔ A NUMERIC prediction is judged by the numeric reading, NOT by the recurrence sub-reading: this
  //    chain reads no routine scan carrier, so it says so with its own reason instead of pretending the
  //    routine never scanned (see `readArchitectureMetricAfterMerge`).
  const predictionSource = taskId === null ? null : `tasks/${taskId}.md#Effect Prediction`;
  const read = readEffectPrediction(host.root, taskId);
  if (read.state === "present" && read.prediction.metric === ARCHITECTURE_METRIC) {
    const metricEffect = readArchitectureMetricAfterMerge(read.prediction, { since, routine: null, source_path: "portfolio-projection", scans: [] });
    return judgeArchitecturePrediction(read.prediction, since, recurrence, readings, predictionSource, metricEffect);
  }
  return judgePrediction(read, since, recurrence, readings, predictionSource);
}

/**
 * Check a fix task's OWN prediction against a post-merge MEASUREMENT. ONE implementation for both
 * chains (the Portfolio findings above and the routine findings beside them): 「prediction confirmed」
 * must mean the same thing in both places, and a second copy would be a second definition to keep in
 * step (硬规则 5b).
 *
 * The five prediction states are kept apart (absent / unreadable / unparseable / unknown-metric /
 * present): an ABSENT section means «nobody predicted», an UNREADABLE task file means «I could not
 * look», and neither may be filed under the other (硬规则 3b). When a prediction exists but the
 * measurement could not be taken, the link is `not-evaluated` — ⛔ answering «confirmed» or «refuted»
 * there would be inventing the measurement.
 */
function judgePrediction(
  read: EffectPredictionRead,
  since: string,
  recurrence: { kind: string | null; reason: string },
  readings: unknown[],
  predictionSource: string | null,
): unknown {
  if (read.state === "unreadable") return notEvaluated(`effect-prediction-unreadable:${read.reason}`);
  if (read.state === "unparseable") return notEvaluated(`effect-prediction-unparseable:${read.reason}`);
  if (read.state === "unknown-metric") return notEvaluated(`unknown-effect-prediction-metric:${read.metric}`);

  if (read.state === "absent") {
    // A DEFINITE state about the fix task — and it carries the measurement beside it so the two are
    // visibly different readings rather than one word doing double duty (AC3).
    return {
      kind: "no-prediction",
      since,
      recurrence,
      readings,
      prediction_source: predictionSource,
      // ⛔ `metric_effect` is ALWAYS present when an effect object is returned, so «which metric was
      //    predicted, and what did it read» can never be inferred from `kind` alone. With no prediction
      //    there is no metric to judge — a third state, ⛔ not a silent «refuted».
      metric_effect: { metric: null, state: "not-evaluated", evaluated: false, reason: "NO_PREDICTION_NAMES_A_METRIC" },
      reason: "THE_FIX_TASK_CARRIES_NO_EFFECT_PREDICTION_SECTION",
    };
  }

  const prediction = read.prediction;
  // ⛔ WHEN was the prediction written, relative to the landing? Reported, not enforced: a prediction
  //    recorded AFTER the merge it claims to anticipate is a POST-HOC claim, and the reader must be able
  //    to see that (硬规则 3b: an unreadable/absent value must not be shaped like a real one). `null`
  //    when the body states no `recorded_at` — absence is absence.
  const recorded_after_merge =
    prediction.recorded_at !== null && Number.isFinite(Date.parse(prediction.recorded_at))
      ? Date.parse(prediction.recorded_at) > Date.parse(since)
      : null;

  if (recurrence.kind === null) {
    // The prediction EXISTS but the metric cannot be measured ⇒ the link is not evaluated. Answering
    // «confirmed» or «refuted» here would be inventing the measurement (硬规则 3b).
    return notEvaluated(`effect-prediction-cannot-be-checked:${String(recurrence.reason).replace(/^not-evaluated:/, "")}`);
  }
  // The concept metric is the only one that reaches this function (the numeric metric is dispatched to
  // `judgeArchitecturePrediction` by both callers), so this arm is total over its input.
  const measuredValue = recurrence.kind === "recurred-after-fix";
  const matched = measuredValue === prediction.expected;
  return {
    kind: matched ? "prediction-confirmed" : "prediction-refuted",
    since,
    recurrence,
    readings,
    prediction: { ...prediction, source: predictionSource, recorded_after_merge },
    measured: { metric: prediction.metric, evaluated: true, value: measuredValue, from: recurrence.kind },
    // The SAME shape the numeric path emits (`metric` + `state` + `evaluated` + `reason`), so a reader can
    // ask «what did the predicted metric say?» without branching on the metric name.
    metric_effect: {
      metric: prediction.metric,
      state: matched ? "confirmed" : "refuted",
      evaluated: true,
      value: measuredValue,
      from: recurrence.kind,
      reason: matched ? "THE_MEASURED_VALUE_MATCHES_THE_PREDICTION" : "THE_MEASURED_VALUE_CONTRADICTS_THE_PREDICTION",
    },
    reason: matched ? "THE_MEASURED_VALUE_MATCHES_THE_PREDICTION" : "THE_MEASURED_VALUE_CONTRADICTS_THE_PREDICTION",
  };
}

/**
 * Judge a NUMERIC architecture-metric prediction against its own post-merge reading.
 *
 * WHY IT IS A SEPARATE JUDGE (⛔ not another arm of `judgePrediction`): the two metrics are measured on
 * different carriers by different instruments. Sharing the boolean arm would make one of them look like
 * a special case of the other — and the failure mode this task exists to prevent is exactly «the concept
 * did not recur, therefore the metric must have reached its target».
 *
 * ⛔ THE RECURRENCE SUB-READING IS STILL CARRIED, unchanged, beside `metric_effect`: `recurrence` is the
 * `concept_recurs_after_merge` measurement, `metric_effect` is the numeric one. Two fields, two
 * questions, no field doing double duty (AC1; 硬规则 4 推论四).
 *
 * THREE outcomes, never two: `confirmed` / `refuted` / `not-evaluated`. When the reading could not be
 * taken, the object still carries `evaluated:false` so `linkValued` keeps the chain OPEN — «could not
 * look» must never read as `refuted`, which would be a clean-looking verdict invented from an empty
 * observation window (硬规则 3b; AC4).
 */
function judgeArchitecturePrediction(
  prediction: EffectPrediction,
  since: string,
  recurrence: { kind: string | null; reason: string },
  readings: unknown[],
  predictionSource: string | null,
  metricEffect: Record<string, unknown>,
): Record<string, unknown> {
  const recorded_after_merge =
    prediction.recorded_at !== null && Number.isFinite(Date.parse(prediction.recorded_at))
      ? Date.parse(prediction.recorded_at) > Date.parse(since)
      : null;
  const state = String(metricEffect.state);
  const kind = state === "confirmed" ? "prediction-confirmed" : state === "refuted" ? "prediction-refuted" : null;
  return {
    // `evaluated:false` is what makes the chain treat an unmeasured metric as MISSING rather than as a
    // value — the whole point of keeping the three states apart.
    evaluated: kind !== null,
    kind,
    since,
    recurrence,
    readings,
    metric_effect: metricEffect,
    prediction: { ...prediction, source: predictionSource, recorded_after_merge },
    measured: {
      metric: prediction.metric,
      evaluated: kind !== null,
      value: kind === null ? null : metricEffect.post_merge_value,
      from: kind === null ? null : "post-merge-scan-round-inventory",
    },
    // The metric reading's own reason, verbatim: `THE_POST_MERGE_READING_…` for a taken reading and
    // `not-evaluated:<explicit-cause>` for one that could not be taken (⛔ never a bare `null`).
    reason: metricEffect.reason,
  };
}

/** The task file's own frontmatter status, read from the shared checkout. */
function taskStatusOf(root: string | null, taskId: string): unknown {
  if (root === null) return notEvaluated("no-shared-checkout-could-be-named");
  const file = path.join(root, "tasks", `${taskId}.md`);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return notEvaluated(code === "ENOENT" ? `no-task-file:tasks/${taskId}.md` : `task-file-unreadable:${code ?? String(e)}`);
  }
  const m = /^status:\s*(.+)$/m.exec(text);
  return m ? m[1]!.trim() : notEvaluated("task-file-carries-no-status-line");
}

/** Build one finding's chain. */
function buildFinding(
  host: {
    root: string | null;
    branch: string;
    carriers: Map<string, CarrierRead>;
    modules: EngineModules;
    conceptKeyOf: (rec: unknown) => string | null;
  },
  row: Record<string, unknown>,
  line: number,
): HostFinding {
  const findingId = isStr(row.finding_id, 1) ? String(row.finding_id) : `(line-${line})`;
  const origin = isStr(row.origin, 1) ? String(row.origin) : null;
  const origins = host.modules.portfolio?.ORIGINS ?? [];
  const autonomous = host.modules.portfolio?.AUTONOMOUS_ORIGINS ?? [];

  // ── the concept key: the row's own field, else DERIVED from the record the row points at, else from
  //    the row itself. Three steps, in that order, and the order matters:
  //      · a row that carries `concept_key` states its own identity — nothing to derive;
  //      · a HISTORICAL row predates the field, and the subject it must be keyed by (`concept_kind` +
  //        `components`) lives on the CARRIER RECORD it names. Deriving from the row alone would fall
  //        back to the default concern-kind and produce a key that can never match the carrier's own —
  //        i.e. a recurrence reading that is structurally blind. So the origin record is tried FIRST;
  //      · only when no origin record resolves is the row keyed by itself.
  //    ⛔ All three go through the SAME shared `conceptKeyOfCluster` — this is a choice of INPUT, never
  //    a second derivation.
  let conceptKey: string | null = isStr(row.concept_key, 1) ? String(row.concept_key) : null;
  let conceptKeyReason: string | null = null;
  let conceptKeyFrom = conceptKey === null ? null : "the-row's-own-concept_key-field";
  if (conceptKey === null) {
    if (!host.modules.ok) {
      conceptKeyReason = String(host.modules.reason);
    } else {
      // ⛔ A record must carry a SUBJECT before it can be keyed. `conceptKeyOfCluster` falls back to the
      //    default concern-kind and happily returns `<kind>|` for a record with no `components` at all —
      //    a non-null key over an EMPTY subject, which would then match every other subject-less finding
      //    as "the same concept". MEASURED (this task's own run): the routine-findings carrier keys its
      //    findings by `files`, not `components`, so deriving from those origin records produced
      //    `open-semantic-discovery|` for F01–F03. The emptiness is checked with the ledger's OWN
      //    normalization, so "has a subject" is the same question the key is built from.
      const subjectOf = (rec: Record<string, unknown>): string | null => {
        if (host.modules.ledger === null) return null;
        const comps = host.modules.ledger.normalizeConceptComponents(rec.components);
        return comps.length === 0 ? null : host.conceptKeyOf(rec);
      };
      const origin = resolveOriginRecord(host, row);
      if (origin.ok) {
        conceptKey = subjectOf(origin.rec);
        if (conceptKey !== null) conceptKeyFrom = `derived-from-origin-record:${origin.rel}:${origin.line}`;
      }
      if (conceptKey === null) {
        conceptKey = subjectOf(row);
        if (conceptKey !== null) conceptKeyFrom = "derived-from-the-portfolio-row-itself (no origin record resolved)";
      }
      if (conceptKey === null) conceptKeyReason = "neither-the-row-nor-its-origin-record-carries-a-non-empty-subject-to-derive-a-key-from";
    }
  }
  const v = verdictsFor(host, row);

  // task id — the JOIN to the task store. ⛔ The link is not "the row named an id"; it is "that id
  // RESOLVES". A `fix_task` naming a task that does not exist (renamed / never landed / typo) used to
  // count as a VALUED link (the id string was non-empty) while `task_status` separately read
  // `not-evaluated:no-task-file:…` — so a finding whose fix task was gone could still reach
  // `chain.closed:true`. The join is now valued only when the task file can actually be read: a broken
  // join is `not-evaluated` and therefore `complete:false` / `closed:false` (硬规则 3b).
  const taskStatus = isStr(row.fix_task, 1) ? taskStatusOf(host.root, String(row.fix_task)) : notEvaluated("no-fix-task-on-the-row");
  const taskId: unknown = !isStr(row.fix_task, 1)
    ? taskStatus
    : isNotEvaluated(taskStatus)
      ? taskStatus
      : String(row.fix_task);

  // merge commit: the row's own landing reading, re-derived when it carries a task but no commit.
  let merge: unknown;
  let mergeFor: { sha: string; committed_at_iso: string } | null = null;
  if (isStr(row.fix_landed_commit, 1) && typeof row.fix_landed_commit === "string") {
    const sha = String(row.fix_landed_commit);
    const committedAt = commitTimeIso(host.root, sha);
    const onBranch = host.root === null ? null : isOnBranch(host.root, sha, host.branch);
    merge = {
      sha,
      committed_at: committedAt,
      on_branch: onBranch,
      branch: host.branch,
      reason: isStr(row.fix_landed_reason, 1) ? String(row.fix_landed_reason) : null,
    };
    if (committedAt !== null && onBranch !== false) mergeFor = { sha, committed_at_iso: committedAt };
  } else if (host.modules.ok && host.modules.portfolio !== null && host.root !== null && isStr(row.fix_task, 1)) {
    const d = host.modules.portfolio.deriveFixLandedCommit(host.root, row.fix_task, { branch: host.branch });
    if (d.ok && isStr(d.commit, 1)) {
      const sha = String(d.commit);
      const committedAt = d.committed_at === null || d.committed_at === undefined ? null : new Date(Number(d.committed_at) * 1000).toISOString();
      merge = { sha, committed_at: committedAt, on_branch: isOnBranch(host.root, sha, host.branch), branch: host.branch, reason: d.reason };
      if (committedAt !== null) mergeFor = { sha, committed_at_iso: committedAt };
    } else {
      merge = notEvaluated(`deriveFixLandedCommit:${d.reason}`);
    }
  } else {
    merge = notEvaluated(isStr(row.fix_landed_reason, 1) ? String(row.fix_landed_reason) : `no-fix_landed_commit-and-${host.modules.ok ? "no-fix_task" : String(host.modules.reason)}`);
  }

  // ⛔ The PREDICTION is read from the fix task's own body — the artifact that exists BEFORE the merge.
  //    `null` (not `notEvaluated`) is passed when the row names no fix task: `readEffectPrediction` turns
  //    that into its own `unreadable:` reason, so «no task» cannot be laundered into «no prediction».
  const effect = effectReading(host, row, mergeFor, conceptKey, isStr(row.fix_task, 1) ? String(row.fix_task) : null);

  const links: Record<LinkName, unknown> = {
    carrier: { rel: PORTFOLIO_REL, line, kind: isStr(row.kind, 1) ? String(row.kind) : null, id: isStr(row.id, 1) ? String(row.id) : null },
    verifier: v.verifier,
    refuter: v.refuter,
    task: taskId,
    merge,
    effect,
  };
  let furthest = 0;
  const missing: string[] = [];
  for (let i = 0; i < LINK_ORDER.length; i++) {
    const name = LINK_ORDER[i]!;
    const val = links[name];
    const ok = name === "carrier" ? true : !isNotEvaluated(val);
    if (ok && missing.length === 0) furthest = i;
    if (!ok) missing.push(name);
  }
  const effectKind = isObj(effect) ? effect.kind : null;
  return {
    finding_id: findingId,
    carrier: links.carrier as HostFinding["carrier"],
    // ⛔ The IDENTITY field never carries `null` and never a placeholder: an underivable key is an
    // explicit `not-evaluated:<reason>` (the Plan's AC2), so «this finding has no identity» and «its
    // identity is the literal string `<none>`» cannot read the same to a consumer.
    concept_key: conceptKey ?? notEvaluated(conceptKeyReason ?? "no-concept-key-could-be-derived"),
    concept_key_reason: conceptKeyReason,
    concept_key_from: conceptKeyFrom,
    origin,
    origin_class: originClassOf(origin, origins, autonomous),
    origin_ref: isStr(row.origin_ref, 1) ? String(row.origin_ref) : null,
    origin_carrier: isStr(row.origin_carrier, 1) ? String(row.origin_carrier) : null,
    verifier: v.verifier,
    refuter: v.refuter,
    refuter_cause: v.refuter_cause,
    verifier_source: v.source,
    refuter_source: v.source,
    confirmed: v.confirmed,
    outcome: isStr(row.outcome, 1) ? String(row.outcome) : notEvaluated("no-outcome-recorded-on-the-row"),
    task_id: taskId,
    task_status: taskStatus,
    merge_commit: merge,
    effect,
    chain: {
      complete: missing.length === 0,
      // ⛔ CLOSED IS NOW TWO INDEPENDENT CONDITIONS (DoD item 1): every link is a value — which already
      //    requires the refuter link — AND the fix's own PREDICTION was matched by the measurement. The
      //    old rule (`effect === "no-recurrence-after-fix"`) accepted a mechanical non-recurrence as a
      //    closure; that is the value this task replaces.
      closed: missing.length === 0 && effectKind === "prediction-confirmed",
      closed_reason: missing.length > 0
        ? `LINKS_NOT_VALUED:${missing.join("+")}`
        : effectKind === "prediction-confirmed"
          ? "EVERY_LINK_IS_A_VALUE_AND_THE_PREDICTION_MATCHED_THE_MEASUREMENT"
          : `EVERY_LINK_IS_A_VALUE_BUT_THE_EFFECT_IS:${String(effectKind ?? (isObj(effect) ? effect.reason : effect))}`,
      furthest_link: LINK_ORDER[furthest]!,
      missing,
    },
  };
}

/** The commit's own committer time, as ISO — ⛔ the AUTHORITATIVE "after the merge" cutoff, never the
 *  wall clock at report time (a report run twice must give the same readings). */
function commitTimeIso(root: string | null, sha: string): string | null {
  if (root === null) return null;
  const r = spawnSync("git", ["-C", root, "show", "-s", "--format=%ct", sha], { encoding: "utf8" });
  if (r.error || r.status !== 0) return null;
  const t = Number(String(r.stdout ?? "").trim());
  return Number.isFinite(t) ? new Date(t * 1000).toISOString() : null;
}

// ── PER-HOST REPORT ───────────────────────────────────────────────────────────────────────────────

export interface HostReport {
  name: string;
  root: string;
  shared_checkout: string | null;
  shared_checkout_reason: string | null;
  engine: { ok: boolean; reason: string | null };
  carriers: { rel: string; file: string | null; present: boolean; lines: number; malformed_lines: number; reason: string | null; kinds: Record<string, number> }[];
  portfolio: Record<string, unknown>;
  origins: Record<string, unknown>;
  findings: HostFinding[];
  /** THE SECOND SOURCE PATH: one entry per routine concept (`routine|findingId`), each carrying the six
   *  links. See `ROUTINE_SOURCE_DECLARATION` for why this is read from the routine carriers directly. */
  routine_lineage: Record<string, unknown>;
  rounds: { routine: string; classes: Record<string, number>; class_table: { cls: string; count: number }[]; sources: Record<string, number>; rows: RoundRow[]; records_examined: number; not_evaluated: string | null };
}

export async function reportHost(name: string, rootArg: string, routines: string[] | null, since: string | null): Promise<HostReport> {
  // `null` = the caller named no routine. The ROUNDS block keeps its historical default (the OSD
  // routine); the ROUTINE LINEAGE then covers EVERY routine the carrier holds, because silently
  // restricting it to the OSD routine would make a `semantic-dedup-scan` finding invisible unless the
  // caller happened to know to ask for it — the same silent-empty shape this report exists to remove.
  const routine = routines?.[0] ?? "open-semantic-discovery";
  const shared = sharedCheckoutOf(rootArg);
  const root = shared.ok ? shared.root : null;
  const modules = await loadEngineModules();
  const carriers = new Map<string, CarrierRead>();
  for (const rel of [PORTFOLIO_REL, OSD_FINDINGS_REL, ARCH_FINDINGS_REL, ROUTINE_FINDINGS_REL, DOGFOOD_FINDINGS_REL, QUALITY_ROUND_REL]) {
    carriers.set(rel, readCarrier(root, rel));
  }
  const conceptKeyOf = (rec: unknown): string | null =>
    modules.ok && modules.ledger !== null ? modules.ledger.conceptKeyOfCluster(rec) : null;

  // ── the finding carrier: raw LINES, and the finding-only population ─────────────────────────────
  //
  // ⛔ TWO POPULATIONS, BOTH REPORTED, because the baseline's "39 findings" is the LINE count and the
  //    finding count is smaller. The Portfolio is not a list of findings: it is an append-only file
  //    whose lines are findings PLUS the two overlay kinds (domain assignments, corrections). A reader
  //    that filters nothing therefore reads 39 "findings", 18 of which carry no origin and no outcome —
  //    which is EXACTLY the shape the baseline reports. Both readings are printed, and the second is
  //    decomposed by kind, so the difference is a named count rather than a discrepancy.
  const portfolioCarrier = carriers.get(PORTFOLIO_REL)!;
  const findingLines = portfolioCarrier.records.filter(({ rec }) => rec.kind === PORTFOLIO_KIND);
  const correctionLines = portfolioCarrier.records.filter(({ rec }) => rec.kind === PORTFOLIO_CORRECTION_KIND);
  const summaryOf = (recs: { rec: Record<string, unknown> }[]) => ({
    count: recs.length,
    origin: countBy(recs.map(({ rec }) => (isStr(rec.origin, 1) ? String(rec.origin) : "(absent)"))),
    outcome: countBy(recs.map(({ rec }) => (isStr(rec.outcome, 1) ? String(rec.outcome) : "(absent)"))),
    with_fix_task: recs.filter(({ rec }) => isStr(rec.fix_task, 1)).length,
    with_fix_landed_commit: recs.filter(({ rec }) => isStr(rec.fix_landed_commit, 1)).length,
    with_recurred_field: recs.filter(({ rec }) => "recurred" in rec).length,
    with_duplicate_of: recs.filter(({ rec }) => isStr(rec.duplicate_of, 1)).length,
  });
  const linesByKind = countBy(portfolioCarrier.records.map(({ rec }) => (isStr(rec.kind, 1) ? String(rec.kind) : "(absent)")));
  // ⛔ A line whose `kind` was deleted is NOT an overlay line. The two used to be identical numbers
  // (`overlay_lines = records − findings`), so a `portfolio_finding` row that lost its label read as
  // "one more domain assignment" — a silent drop with a clean-looking summary. It is now its own count
  // AND its own `not-evaluated` reading, on the report (not just a histogram key nobody asserts on).
  const kindlessPortfolioLines = portfolioCarrier.records.filter(({ rec }) => !isStr(rec.kind, 1)).length;
  const carrierCounts = {
    /** Every parseable line, whatever its kind — the population the baseline's counts are over. */
    all_lines: summaryOf(portfolioCarrier.records),
    /** Only `kind:"portfolio_finding"` lines — the real population of findings. */
    findings_only: summaryOf(findingLines),
    /** ⛔ The baseline's headline number decomposes as this. Named per kind so "39 findings" can be
     *  traced to the lines it came from rather than argued about. */
    lines_by_kind: linesByKind,
    finding_lines: findingLines.length,
    corrections: correctionLines.length,
    /** Overlay lines = domain assignments + corrections. ⛔ A label-less line is NOT one of these. */
    overlay_lines: portfolioCarrier.records.length - findingLines.length - kindlessPortfolioLines,
    /** Parseable lines with no `kind` — a record whose ROLE could not be read (the negative control
     *  the Plan named: deleting `kind` must surface here, ⛔ never vanish into `overlay_lines`). */
    kindless_lines: kindlessPortfolioLines,
    /** `not-evaluated:<reason>` when any line lost its role, else `null`. A consumer that wants a
     *  single "could this report be read whole?" reading takes this field (硬规则 3b). */
    not_evaluated: kindlessPortfolioLines > 0
      ? notEvaluated(`portfolio-lines-without-kind:${kindlessPortfolioLines}`)
      : null,
  };

  // The CHAIN is built over the FOLDED rows: an append-only correction is how a later check overturns a
  // field, and the chain must see the corrected value (the raw population above keeps the unfolded
  // counts, which is what the baseline measured).
  let rows: Record<string, unknown>[] = findingLines.map(({ rec }) => rec);
  let foldedNote: string | null = null;
  if (!portfolioCarrier.present) {
    rows = [];
    foldedNote = notEvaluated(`portfolio-carrier-absent:${PORTFOLIO_REL}`);
  } else if (!modules.ok || modules.portfolio === null) {
    foldedNote = notEvaluated(`corrections-not-folded:${String(modules.reason)}`);
  } else if (root === null) {
    foldedNote = notEvaluated("no-shared-checkout-could-be-named");
  } else {
    const folded = modules.portfolio.readPortfolio(root, { branch: DEFAULT_BRANCH });
    if (folded.file === null) {
      rows = [];
      foldedNote = notEvaluated(`readPortfolio:${folded.reason ?? "no-file"}`);
    } else {
      rows = folded.records;
    }
  }

  const hostCtx = { root, branch: DEFAULT_BRANCH, carriers, modules, conceptKeyOf };
  const findings = rows.map((rec, i) => buildFinding(hostCtx, rec, carrierLineOf(portfolioCarrier, rec, i)));

  // ── origins (AC4) ─────────────────────────────────────────────────────────────────────────────
  const originCounts: Record<string, number> = {};
  const origins = modules.portfolio?.ORIGINS ?? [];
  const autonomous = modules.portfolio?.AUTONOMOUS_ORIGINS ?? [];
  for (const o of origins) originCounts[o] = 0;
  originCounts.unknown = 0;
  for (const f of findings) {
    if (f.origin_class === "unknown") originCounts.unknown = (originCounts.unknown ?? 0) + 1;
    else originCounts[f.origin!] = (originCounts[f.origin!] ?? 0) + 1;
  }
  const knownTotal = findings.length - (originCounts.unknown ?? 0);
  const autonomousTotal = findings.filter((f) => f.origin_class === "autonomous").length;
  // …and the SAME enumeration over the baseline's line population, so the two readings of "how many
  // findings have no origin" sit side by side instead of one silently replacing the other.
  const lineOriginCounts: Record<string, number> = {};
  for (const o of origins) lineOriginCounts[o] = 0;
  lineOriginCounts.unknown = 0;
  for (const { rec } of portfolioCarrier.records) {
    const v = isStr(rec.origin, 1) ? String(rec.origin) : null;
    const cls = originClassOf(v, origins, autonomous);
    if (cls === "unknown") lineOriginCounts.unknown = (lineOriginCounts.unknown ?? 0) + 1;
    else lineOriginCounts[v!] = (lineOriginCounts[v!] ?? 0) + 1;
  }
  const originsBlock = {
    counts: originCounts,
    unknown: originCounts.unknown ?? 0,
    known_total: knownTotal,
    autonomous: autonomousTotal,
    autonomous_share: knownTotal > 0 ? Number((autonomousTotal / knownTotal).toFixed(6)) : null,
    autonomous_share_note:
      "autonomous / findings-with-a-KNOWN-origin. The unknown count is deliberately NOT in the denominator: an unrecorded origin is not evidence of autonomy (the Proposal's explicit rule).",
    over_carrier_lines: {
      counts: lineOriginCounts,
      unknown: lineOriginCounts.unknown ?? 0,
      known_total: portfolioCarrier.records.length - (lineOriginCounts.unknown ?? 0),
      autonomous: Object.entries(lineOriginCounts)
        .filter(([k]) => autonomous.includes(k))
        .reduce((a, [, n]) => a + n, 0),
      note: "the same enumeration over ALL parseable Portfolio lines (the baseline's population). Its unknown count is the baseline's `origin: None 18`; its autonomous numerator/denominator are unchanged, because every one of those extra lines is `unknown`.",
    },
    vocabulary: origins,
    autonomous_vocabulary: autonomous,
    source: "the portfolio module's own ORIGINS / AUTONOMOUS_ORIGINS — reused, not re-spelled",
  };

  // ── rounds ────────────────────────────────────────────────────────────────────────────────────
  const roundCarrier = carriers.get(QUALITY_ROUND_REL)!;
  const rc = classifyRounds(roundCarrier, routine, since);
  const classTable = [
    ...ROUND_CLASSES.map((c) => ({ cls: c, count: rc.classes[c] ?? 0 })),
    ...Object.keys(rc.classes)
      .filter((k) => !(ROUND_CLASSES as readonly string[]).includes(k))
      .sort()
      .map((k) => ({ cls: k, count: rc.classes[k]! })),
  ];

  // ── the ROUTINE LINEAGE (the second, independently declared source path) ─────────────────────────
  // Built AFTER the rounds block so the two populations are read through their own boundaries and
  // neither can borrow the other's answer.
  const routineLineage = await buildRoutineLineage(
    { root, branch: DEFAULT_BRANCH, carriers, modules, conceptKeyOf },
    routines,
    since,
  );

  return {
    name,
    root: rootArg,
    shared_checkout: root,
    shared_checkout_reason: shared.reason,
    engine: { ok: modules.ok, reason: modules.reason },
    carriers: [...carriers.values()].map((c) => ({
      rel: c.rel,
      file: c.file,
      present: c.present,
      lines: c.lines,
      malformed_lines: c.malformed_lines,
      kindless_lines: c.kindless_lines,
      reason: c.reason,
      // The record-kind histogram: how many `cluster` / `scan-round` / `finding` / … lines each carrier
      // holds. This is what lets a claim like "212 clusters carry no evidence" be re-read off the report
      // instead of re-grepped.
      kinds: countBy(c.records.map(({ rec }) => (isStr(rec.kind, 1) ? String(rec.kind) : "(absent)"))),
    })),
    portfolio: { ...carrierCounts, read_reason: foldedNote, chain_population: findings.length, chain_population_note: "the chain is built over the CORRECTION-FOLDED rows; `findings` above is the raw line population the baseline measured" },
    origins: originsBlock,
    findings,
    routine_lineage: routineLineage,
    rounds: { routine, classes: rc.classes, class_table: classTable, sources: rc.sources, rows: rc.rows, records_examined: rc.records_examined, not_evaluated: rc.not_evaluated },
  };
}

const DEFAULT_BRANCH = "develop";

function countBy(xs: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of xs) out[x] = (out[x] ?? 0) + 1;
  return out;
}

/** The line of a folded row inside the raw carrier — matched by the record's own id (a correction never
 *  rewrites the line, so the id is stable). Falls back to the row's position.
 *
 *  ⛔ NOT named `lineOf`: that name belongs to `source-text-lib.ts`'s shared position family
 *  (`lineOf(src, idx)` — the line an OFFSET falls on), which this is not — same name, different
 *  argument, different question. `plugin/test/source-text-lib.test.mjs` pins the family to one home
 *  and a private `lineOf` here reads (correctly) as a reappearing copy. */
function carrierLineOf(carrier: CarrierRead, rec: Record<string, unknown>, fallbackIndex: number): number {
  const id = isStr(rec.id, 1) ? String(rec.id) : null;
  if (id !== null) {
    const hit = carrier.records.find(({ rec: r }) => r.id === id);
    if (hit !== undefined) return hit.line;
  }
  return fallbackIndex + 1;
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// THE SECOND SOURCE PATH: A ROUTINE FINDING'S DIRECT LINEAGE
// (task gap-routine-finding-task-effect-lineage)
// ══════════════════════════════════════════════════════════════════════════════════════════════════
//
// ── THE CHOICE, DECLARED AT THE READ BOUNDARY (AC1) ────────────────────────────────────────────────
// The chain ABOVE starts from the Portfolio projection (`.quay/discovery-portfolio.jsonl`) because an
// architecture-discovery finding is RATED and CORRECTED there. A ROUTINE finding — written by
// `probe-routine.ts` into `.quay/routine-findings.jsonl` — need never enter the Portfolio at all: the
// filing gate joins it to a task inside the SAME carrier's `filing-round` record, and that task is then
// dispatched, fanned in and closed with the Portfolio never hearing about it.
//
// MEASURED on this host (2026-12-10) on the four findings this task names individually —
// `store-listwithmalformed-four-copies`, `local-recursive-walkers`, `git-wrapper-eight-contracts`,
// `god-package-kernel-domain-vs-primitives-mix`: **0 Portfolio rows carry any of them**, while all four
// have a task on the board, three are `done`, and every one has a worker-outcome + fan-in trace + gate
// events. A reader that consumed the Portfolio projection would therefore have printed NOTHING for them
// — indistinguishable from «no such finding». ⇒ The routine lineage READS THE ROUTINE CARRIERS
// THEMSELVES and does NOT consult the Portfolio for it. That is the declared choice; the Portfolio is
// not a second (silently duplicated) source for these rows, it is the source for a DIFFERENT population
// (the chain above), and both boundaries say which is which.
//
// ── SIX LINKS, EACH ITS OWN VALUE (AC1) ────────────────────────────────────────────────────────────
// finding → filing/task → task lifecycle → worker/fan-in/gate → merge → post-merge effect.
// Every link is a value or `not-evaluated:<reason>`; ⛔ no link is inferred from the one after it (a
// `done` task is not evidence that a worker ran, and a merge is not evidence that the effect was read).
// `closed` needs EVERY link valued AND the effect to be `prediction-confirmed` — the same two-condition
// rule the Portfolio chain uses. Missing evidence can therefore never read as closed/pass (AC1/AC2).

/** The six links, in the order the task states them. ⛔ Collapsing worker/fan-in/gate into one boolean
 *  would recreate 硬规则 3: «the fan-in ran» and «the gate passed» are different readings, and a run
 *  that stopped before either is a third. They are three sub-fields of ONE link because they are the
 *  three steps of ONE transition. */
export const ROUTINE_LINK_ORDER = Object.freeze([
  "finding",
  "filing",
  "task_lifecycle",
  "worker_fan_in_gate",
  "merge",
  "post_merge_effect",
] as const);
export type RoutineLinkName = (typeof ROUTINE_LINK_ORDER)[number];

/** The declared choice (see the block comment above). Printed verbatim in the report, at the boundary
 *  the reader would otherwise have to infer. */
export const ROUTINE_SOURCE_PATH = "routine-carriers-direct";

export const ROUTINE_SOURCE_DECLARATION = Object.freeze({
  choice: ROUTINE_SOURCE_PATH,
  carriers_read: [ROUTINE_FINDINGS_REL, TASK_STATUS_EVENTS_REL, WORKER_OUTCOME_REL, FAN_IN_STEP_TRACE_REL, GATE_EVENTS_REL],
  portfolio_projection_used: false,
  why:
    "A routine finding is filed, dispatched, fanned in and closed WITHOUT passing through the Portfolio — the finding→task join lives in the routine carrier's own `filing-round` record. Measured 2026-12-10: the four findings this task names carry 0 Portfolio rows and all four have a task. A Portfolio-only reader prints nothing for them, which is indistinguishable from 'no such finding'.",
  not_a_duplicate_source:
    "The Portfolio chain above reports a DIFFERENT population (architecture-discovery findings that are rated/corrected there). The routine lineage never reads the Portfolio, so no row is reported twice and neither source silently shadows the other.",
  window_rule:
    "A concept is in the population when at least one of its scans has `ts` >= `--since` (no `--since` ⇒ all scans). ALL of its scans are printed either way, because «the same concept_key across two scans» is the identity claim being made.",
});

/** A carrier read through a task-id PREFILTER: only lines that mention one of the ids are parsed. The
 *  parse is what costs memory, and the four evidence carriers are append-only logs whose records for a
 *  single task are a handful. An absent file is its own state (never an empty match list that reads as
 *  «we looked and found nothing»). */
export interface FilteredCarrierRead {
  rel: string;
  file: string | null;
  present: boolean;
  lines: number;
  matches: { rec: Record<string, unknown>; line: number }[];
  malformed_lines: number;
  reason: string | null;
}

const emptyFiltered = (root: string | null, rel: string): FilteredCarrierRead => ({
  rel,
  file: root === null ? null : path.join(root, rel),
  present: false,
  lines: 0,
  matches: [],
  malformed_lines: 0,
  reason: root === null ? "no-shared-checkout-could-be-named-for-this-host" : null,
});

export async function readCarrierFiltered(root: string | null, rel: string, needles: readonly string[]): Promise<FilteredCarrierRead> {
  const base = emptyFiltered(root, rel);
  if (root === null) return base;
  if (!fs.existsSync(base.file!)) return base;
  const wanted = needles.filter((n) => n.trim() !== "");
  // No ids to look for ⇒ the question is not «which records mention X» but «is the carrier there».
  // Counting its lines here would be a whole-file read to answer a yes/no, so only presence is read.
  if (wanted.length === 0) return { ...base, present: true };
  const matches: { rec: Record<string, unknown>; line: number }[] = [];
  let malformed = 0;
  let lineNo = 0;
  const rl = readline.createInterface({ input: fs.createReadStream(base.file!, { encoding: "utf8" }), crlfDelay: Infinity });
  try {
    for await (const raw of rl) {
      lineNo += 1;
      if (raw.trim() === "") continue;
      if (!wanted.some((n) => raw.includes(n))) continue;
      try {
        const rec = JSON.parse(raw) as unknown;
        if (isObj(rec)) matches.push({ rec, line: lineNo });
        else malformed += 1;
      } catch {
        malformed += 1;
      }
    }
  } catch (e) {
    return { ...base, present: true, lines: lineNo, matches, malformed_lines: malformed, reason: `carrier-unreadable:${(e as NodeJS.ErrnoException).code ?? String(e)}` };
  }
  return { ...base, present: true, lines: lineNo, matches, malformed_lines: malformed, reason: null };
}

/** Which of the six links carries a VALUE. `not-evaluated:` strings never do; an object that declares
 *  `evaluated:false` (the worker/fan-in/gate link, whose sub-readings are always printed) never does
 *  either. This is the ONE place the chain asks the question, so a link cannot be counted two ways. */
export const linkValued = (v: unknown): boolean => {
  if (typeof v === "string") return !isNotEvaluated(v);
  if (isObj(v) && typeof v.evaluated === "boolean") return v.evaluated;
  return true;
};

/** One scan that reported this concept — the evidence for «the SAME concept_key across two scans». */
export interface RoutineScanRef {
  run_id: string | null;
  ts: string | null;
  line: number;
  in_window: boolean;
  /** The round's own `scan-round` record, when one exists. Its `ts` is the SCAN's time; a finding
   *  record's `ts` is the same round but is repeated on every finding of it. */
  scan_round_line: number | null;
}

interface RoutineConceptDraft {
  routine: string | null;
  finding_id: string | null;
  concept_key: string | null;
  concept_key_reason: string | null;
  concept_key_from: string;
  finding_records: { rec: Record<string, unknown>; line: number }[];
  scans: RoutineScanRef[];
  run_ids: Set<string>;
  task_id: string | null;
  filing: unknown;
}

/** The filing-round join for one concept. FOUR shapes, each named, in precedence order:
 *    · `dedup_state`        — the explicit `{findingId, taskId, accepted, state, matchedKey}` map the
 *                             filing round writes (newest rounds carry it);
 *    · `id_derivation`      — the explicit map for a non-trivial id (hash suffix / collision escape);
 *    · `filed` + convention — the derived id (`routineTaskId`) listed in `filed` (rounds older than
 *                             `dedup_state`);
 *    · `rejected`           — the round REFUSED it, with the gate and the verbatim reason.
 * ⛔ The four are different claims and stay differently named. A rejected finding is a VALUED filing
 * link (the carrier answered «was it filed?» with «no, here is why») — the chain then stops at
 * `task_lifecycle`, which has no task. Folding a rejection into `not-evaluated` would hide the rate
 * gate's behaviour, which is the single most common outcome on this carrier. */
function routineFilingJoin(group: RoutineConceptDraft, filingRounds: { rec: Record<string, unknown>; line: number }[]): unknown {
  if (group.finding_id === null) return notEvaluated("the-finding-carries-no-findingId-for-a-filing-record-to-join-on");
  const candidates = filingRounds
    .filter(({ rec }) => isStr(rec.routine, 1) && String(rec.routine) === group.routine && group.run_ids.has(String(rec.runId ?? "")))
    .sort((a, b) => String(b.rec.ts ?? "").localeCompare(String(a.rec.ts ?? "")));
  if (candidates.length === 0) {
    return notEvaluated(`no-filing-round-record-for-run(s):${[...group.run_ids].join(",") || "(none)"}`);
  }
  const findingId = group.finding_id;
  for (const { rec, line } of candidates) {
    const base = { rel: ROUTINE_FINDINGS_REL, line, run_id: isStr(rec.runId, 1) ? String(rec.runId) : null, evaluated: true };
    const dedup = (Array.isArray(rec.dedup_state) ? rec.dedup_state : []).filter(isObj).find((d) => d.findingId === findingId);
    if (dedup !== undefined) {
      const taskId = isStr(dedup.taskId, 1) ? String(dedup.taskId) : null;
      return {
        ...base,
        join: "dedup_state",
        accepted: dedup.accepted === true,
        task_id: taskId,
        state: dedup.state ?? null,
        matched_key: isStr(dedup.matchedKey, 1) ? String(dedup.matchedKey) : null,
        reason: isStr(dedup.reason, 1) ? String(dedup.reason) : null,
        ...(taskId === null ? { task_id_reason: notEvaluated("the-filing-round-accepted-nothing-for-this-finding") } : {}),
      };
    }
    const idr = (Array.isArray(rec.id_derivation) ? rec.id_derivation : []).filter(isObj).find((d) => d.findingId === findingId);
    if (idr !== undefined) {
      return {
        ...base,
        join: "id_derivation",
        accepted: true,
        task_id: isStr(idr.taskId, 1) ? String(idr.taskId) : null,
        rule: idr.rule ?? null,
        escaped_from: idr.escapedFrom ?? null,
        reason: isStr(idr.note, 1) ? String(idr.note) : null,
      };
    }
    const derived = group.routine === null ? null : routineTaskId(group.routine, findingId);
    if (derived !== null && Array.isArray(rec.filed) && rec.filed.includes(derived)) {
      return {
        ...base,
        join: "filed-id-convention",
        accepted: true,
        task_id: derived,
        reason: `the-round's filed[] lists the id derived by routineTaskId(routine, findingId)`,
      };
    }
    const rejected = (Array.isArray(rec.rejected) ? rec.rejected : []).filter(isObj).find((r) => r.findingId === findingId);
    if (rejected !== undefined) {
      return {
        ...base,
        join: "rejected",
        accepted: false,
        task_id: null,
        task_id_reason: notEvaluated(`the-filing-round-rejected-this-finding:${String(rejected.gate ?? "unknown-gate")}`),
        gate: rejected.gate ?? null,
        reason: isStr(rejected.reason, 1) ? String(rejected.reason) : null,
      };
    }
  }
  // The round ran, but says NOTHING about this finding: it was below the round's filing surface (the
  // probe emitted more findings than the disposition list covers). That is an absence about the
  // RECORD, not about the mechanism ⇒ `not-evaluated` naming it (硬规则 3b).
  return notEvaluated(`no-filing-round-record-mentions-this-finding:run(s)=${[...group.run_ids].join(",")}`);
}

/** The task file's lifecycle: the CURRENT status plus the transitions the store's own event carrier
 *  recorded. ⛔ Two readings, kept apart: a task with a readable status and no transition records is
 *  «the status says done, the carrier has no history for it» — never «the lifecycle could not be read».
 *  The status is what makes the link VALUED; the transition list is reported beside it. */
function routineLifecycle(
  root: string | null,
  taskId: string | null,
  taskIdReason: string | null,
  statusEvents: FilteredCarrierRead,
): unknown {
  if (taskId === null) return taskIdReason ?? notEvaluated("no-task-was-filed-for-this-finding");
  const status = taskStatusOf(root, taskId);
  if (isNotEvaluated(status)) return status;
  const hits = statusEvents.present ? statusEvents.matches.filter(({ rec }) => rec.taskId === taskId) : [];
  const transitions = hits
    .map(({ rec, line }) => ({
      line,
      seq: typeof rec.seq === "number" ? rec.seq : null,
      from: rec.from ?? null,
      to: rec.to ?? null,
      kind: rec.kind ?? null,
      at: isStr(rec.at, 1) ? String(rec.at) : null,
      actor: isObj(rec.actor) ? rec.actor.kind ?? null : null,
    }))
    .sort((a, b) => (a.seq === null || b.seq === null ? 0 : a.seq - b.seq));
  const transitionsState = !statusEvents.present
    ? notEvaluated(`carrier-absent:${TASK_STATUS_EVENTS_REL}`)
    : statusEvents.reason !== null
      ? notEvaluated(`carrier-unreadable:${statusEvents.reason}`)
      : transitions.length === 0
        ? "no-transition-record-for-this-task"
        : "recorded";
  return {
    evaluated: true,
    task_id: taskId,
    status,
    status_source: `tasks/${taskId}.md#status`,
    transitions,
    transitions_state: transitionsState,
    first_at: transitions[0]?.at ?? null,
    last_at: transitions[transitions.length - 1]?.at ?? null,
  };
}

/** worker → fan-in → gate, exposed as THREE sub-readings and ONE link.
 *
 *  ⛔ The link is valued only when ALL THREE are present. Each is a different mechanism with its own
 *  carrier, and «the fan-in trace has a `ff` step» says nothing about whether a gate passed, while
 *  «the gate store has a `complete` event» says nothing about whether a worker ran. A task that
 *  reached `done` without one of them is a real state (human/CLI flip, cold-start without a worker
 *  record) — it is reported as `not-evaluated` with the missing part NAMED, not as «execution
 *  evidence ok» and not as «the mechanism is broken». */
function routineExecution(
  taskId: string | null,
  taskIdReason: string | null,
  carriers: { worker: FilteredCarrierRead; fanIn: FilteredCarrierRead; gate: FilteredCarrierRead },
): unknown {
  if (taskId === null) return taskIdReason ?? notEvaluated("no-task-was-filed-for-this-finding");

  const workerRead = ((): unknown => {
    const c = carriers.worker;
    if (!c.present) return notEvaluated(`carrier-absent:${WORKER_OUTCOME_REL}`);
    if (c.reason !== null) return notEvaluated(`carrier-unreadable:${c.reason}`);
    const hits = c.matches.filter(({ rec }) => rec.task === taskId);
    if (hits.length === 0) return notEvaluated(`no-worker-outcome-record-for:${taskId}`);
    const { rec, line } = hits[hits.length - 1]!;
    return {
      rel: WORKER_OUTCOME_REL,
      line,
      final_state: rec.final_state ?? null,
      exit_code: rec.exit_code ?? null,
      timed_out: rec.timed_out === true,
      started_at: isStr(rec.started_at, 1) ? String(rec.started_at) : null,
      ended_at: isStr(rec.ended_at, 1) ? String(rec.ended_at) : null,
      run_id: rec.run_id ?? null,
    };
  })();

  const fanInRead = ((): unknown => {
    const c = carriers.fanIn;
    if (!c.present) return notEvaluated(`carrier-absent:${FAN_IN_STEP_TRACE_REL}`);
    if (c.reason !== null) return notEvaluated(`carrier-unreadable:${c.reason}`);
    const hits = c.matches.filter(({ rec }) => rec.task === taskId);
    if (hits.length === 0) return notEvaluated(`no-fan-in-step-trace-record-for:${taskId}`);
    const ends = hits.filter(({ rec }) => rec.event === "step-end");
    const oks = ends.filter(({ rec }) => rec.ok === true);
    const reds = ends.filter(({ rec }) => rec.ok !== true);
    const last = ends[ends.length - 1] ?? null;
    return {
      rel: FAN_IN_STEP_TRACE_REL,
      lines: hits.map(({ line }) => line),
      run_ids: [...new Set(hits.map(({ rec }) => (isStr(rec.runId, 1) ? String(rec.runId) : "")).filter(Boolean))],
      steps_completed: oks.map(({ rec }) => rec.step ?? null).filter((s) => s !== null),
      steps_failed: reds.map(({ rec }) => rec.step ?? null).filter((s) => s !== null),
      last_step: last === null ? null : last.rec.step ?? null,
      last_step_ok: last === null ? null : last.rec.ok === true,
      merge_target: [...new Set(hits.map(({ rec }) => (isStr(rec.mergeTarget, 1) ? String(rec.mergeTarget) : "")).filter(Boolean))],
    };
  })();

  const gateRead = ((): unknown => {
    const c = carriers.gate;
    if (!c.present) return notEvaluated(`carrier-absent:${GATE_EVENTS_REL}`);
    if (c.reason !== null) return notEvaluated(`carrier-unreadable:${c.reason}`);
    const hits = c.matches.filter(({ rec }) => rec.item_id === taskId || rec.pipeline_id === taskId);
    if (hits.length === 0) return notEvaluated(`no-gate-event-record-for:${taskId}`);
    const verdicts = hits.map(({ rec, line }) => ({
      line,
      gate: rec.gate ?? null,
      verdict: rec.verdict ?? null,
      at: isStr(rec.timestamp, 1) ? String(rec.timestamp) : null,
      actor: rec.actor ?? null,
    }));
    return {
      rel: GATE_EVENTS_REL,
      verdicts,
      passed: verdicts.filter((v) => v.verdict === "pass").length,
      failed: verdicts.filter((v) => v.verdict !== "pass").map((v) => v.gate),
      malformed_lines_in_matches: c.malformed_lines,
    };
  })();

  const missing: string[] = [];
  if (!linkValued(workerRead)) missing.push("worker");
  if (!linkValued(fanInRead)) missing.push("fan_in");
  if (!linkValued(gateRead)) missing.push("gate");
  return {
    evaluated: missing.length === 0,
    state: missing.length === 0 ? "valued" : notEvaluated(`incomplete-execution-evidence:${missing.join("+")}`),
    worker: workerRead,
    fan_in: fanInRead,
    gate: gateRead,
  };
}

/** The landing commit, through the Portfolio module's OWN derivation (the same one the chain above
 *  uses — ⛔ not a second `git log` matcher here). A commit that exists but is NOT on the landing
 *  branch is `not-evaluated`, not a merge: «the fix has a commit» and «the fix landed» are different
 *  readings, and a report that folded them would call an unmerged branch a closed loop. */
function routineMerge(host: { root: string | null; branch: string; modules: EngineModules }, taskId: string | null, taskIdReason: string | null): unknown {
  if (taskId === null) return taskIdReason ?? notEvaluated("no-task-was-filed-for-this-finding");
  if (!host.modules.ok || host.modules.portfolio === null) return notEvaluated(String(host.modules.reason));
  if (host.root === null) return notEvaluated("no-shared-checkout-could-be-named");
  const d = host.modules.portfolio.deriveFixLandedCommit(host.root, taskId, { branch: host.branch });
  if (!d.ok) return notEvaluated(`deriveFixLandedCommit:${d.reason}`);
  if (!isStr(d.commit, 1)) return notEvaluated(`deriveFixLandedCommit:${d.reason}`);
  const sha = String(d.commit);
  const committedAt = d.committed_at === null || d.committed_at === undefined ? null : new Date(Number(d.committed_at) * 1000).toISOString();
  const onBranch = isOnBranch(host.root, sha, host.branch);
  if (onBranch === false) return notEvaluated(`landing-commit-is-not-on-${host.branch}:${sha}`);
  if (committedAt === null) return notEvaluated(`landing-commit-time-unreadable:${sha}`);
  return {
    evaluated: true,
    sha,
    committed_at: committedAt,
    on_branch: onBranch,
    branch: host.branch,
    source: "portfolio-module:deriveFixLandedCommit",
    reason: d.reason,
  };
}

/** The post-merge effect: does the SAME concept_key occur in a scan that ran AFTER the merge?
 *
 *  ⛔ THE TRAP THIS CLOSES: «no scan of this routine ran after the merge» is not «it did not recur».
 *  On this host (measured 2026-12-10) the last `semantic-dedup-scan` round is 14:41Z while three of the
 *  four fixes merged at 15:04Z–16:56Z — so a reader that counted occurrences only would print
 *  `no-recurrence-after-fix` for every one of them, i.e. «fixed» from an empty observation window
 *  (硬规则 4 推论四's shape). Zero later scans is therefore `not-evaluated:no-scan-of-<routine>-ran-
 *  after-the-merge`, which then makes the prediction unmeasurable — never «confirmed». */
function routineEffect(
  host: { root: string | null },
  taskId: string | null,
  conceptKey: string | null,
  routine: string | null,
  scans: RoutineScanRef[],
  routineScans: RoutineScanRef[],
  merge: { sha: string; committed_at: string } | null,
  scanRounds: readonly ScanRoundReading[],
): unknown {
  if (merge === null) return notEvaluated("no-merge-commit-to-read-the-effect-after");
  const since = merge.committed_at;
  const sinceMs = Date.parse(since);
  // ⛔ TWO DIFFERENT COUNTS, kept apart: «the routine ran a scan after the merge» (the observation
  //    window) and «a later scan CARRIED this concept» (the recurrence). The first decides whether the
  //    second is a measurement at all; folding them into one number is exactly how an empty window
  //    would read as «did not recur».
  const laterScansOfRoutine = routineScans.filter((s) => isStr(s.ts, 1) && Number.isFinite(Date.parse(String(s.ts))) && Date.parse(String(s.ts)) > sinceMs);
  const laterOccurrences = scans.filter((s) => isStr(s.ts, 1) && Number.isFinite(Date.parse(String(s.ts))) && Date.parse(String(s.ts)) > sinceMs);
  const recurrence: { kind: string | null; reason: string; since: string; scans_after_merge: number; later_occurrences: unknown[] } = (() => {
    if (conceptKey === null) {
      return { kind: null, reason: notEvaluated("the-finding-has-no-concept-key-to-recur"), since, scans_after_merge: laterScansOfRoutine.length, later_occurrences: [] };
    }
    if (laterScansOfRoutine.length === 0) {
      return { kind: null, reason: notEvaluated(`no-scan-of-${String(routine ?? "(unknown-routine)")}-ran-after-the-merge`), since, scans_after_merge: 0, later_occurrences: [] };
    }
    const later = laterOccurrences.map((s) => ({ run_id: s.run_id, ts: s.ts, line: s.line }));
    return {
      kind: later.length > 0 ? "recurred-after-fix" : "no-recurrence-after-fix",
      reason: later.length > 0 ? "SAME_CONCEPT_KEY_IN_A_SCAN_THAT_RAN_AFTER_THE_MERGE" : "EVERY_LATER_SCAN_RAN_AND_NONE_CARRIED_THIS_CONCEPT_KEY",
      since,
      scans_after_merge: laterScansOfRoutine.length,
      later_occurrences: later,
    };
  })();
  const readings = [{
    source: `routine-carrier:${ROUTINE_FINDINGS_REL}`,
    evaluated: recurrence.kind !== null,
    concept_key: conceptKey,
    ...recurrence,
  }];
  const read = readEffectPrediction(host.root, taskId);
  const predictionSource = taskId === null ? null : `tasks/${taskId}.md#Effect Prediction`;
  // ⛔ WHICH judge runs is decided by the METRIC the prediction names, ⛔ never by «the recurrence came
  //    back negative»: the numeric reading is an independent measurement of a different quantity
  //    (AC1/AC3). The recurrence sub-reading above is carried into BOTH judges unchanged.
  if (read.state === "present" && read.prediction.metric === ARCHITECTURE_METRIC) {
    const metricEffect = readArchitectureMetricAfterMerge(read.prediction, {
      since, routine, source_path: "routine-carriers-direct", scans: scanRounds,
    });
    return judgeArchitecturePrediction(read.prediction, since, recurrence, readings, predictionSource, metricEffect);
  }
  return judgePrediction(read, since, recurrence, readings, predictionSource);
}

/** Build ONE routine concept's six-link chain. */
function buildRoutineConcept(
  host: { root: string | null; branch: string; modules: EngineModules },
  group: RoutineConceptDraft,
  routineScans: RoutineScanRef[],
  scanRounds: readonly ScanRoundReading[],
  evidence: { status: FilteredCarrierRead; worker: FilteredCarrierRead; fanIn: FilteredCarrierRead; gate: FilteredCarrierRead },
): Record<string, unknown> {
  const findingLink = {
    evaluated: group.finding_records.length > 0,
    rel: ROUTINE_FINDINGS_REL,
    lines: group.finding_records.map(({ line }) => line),
    routine: group.routine,
    finding_id: group.finding_id,
    concept_key: group.concept_key ?? notEvaluated(group.concept_key_reason ?? "no-concept-key"),
    scans: group.scans,
    scan_count: group.scans.length,
    verdicts: [...new Set(group.finding_records.map(({ rec }) => (isStr(rec.verdict, 1) ? String(rec.verdict) : "not-evaluated:no-verdict-on-the-record")))],
  };
  const filing = group.filing ?? notEvaluated("the-filing-join-was-not-computed-for-this-concept");
  const taskId = isObj(filing) && isStr(filing.task_id, 1) ? String(filing.task_id) : null;
  const taskIdReason = isObj(filing) && isStr(filing.task_id_reason, 1) ? String(filing.task_id_reason) : null;
  const lifecycle = routineLifecycle(host.root, taskId, taskIdReason, evidence.status);
  const execution = routineExecution(taskId, taskIdReason, { worker: evidence.worker, fanIn: evidence.fanIn, gate: evidence.gate });
  const merge = routineMerge(host, taskId, taskIdReason);
  const effect = routineEffect(
    host as { root: string | null },
    taskId,
    group.concept_key,
    group.routine,
    group.scans,
    routineScans,
    isObj(merge) && isStr(merge.committed_at, 1) ? { sha: String(merge.sha), committed_at: String(merge.committed_at) } : null,
    scanRounds,
  );

  const links: Record<RoutineLinkName, unknown> = {
    finding: findingLink,
    filing,
    task_lifecycle: lifecycle,
    worker_fan_in_gate: execution,
    merge,
    post_merge_effect: effect,
  };
  let furthest = 0;
  const missing: string[] = [];
  for (let i = 0; i < ROUTINE_LINK_ORDER.length; i++) {
    const name = ROUTINE_LINK_ORDER[i]!;
    if (linkValued(links[name]) && missing.length === 0) furthest = i;
    if (!linkValued(links[name])) missing.push(name);
  }
  const effectKind = isObj(effect) ? effect.kind : null;
  return {
    routine: group.routine,
    finding_id: group.finding_id,
    concept_key: group.concept_key ?? notEvaluated(group.concept_key_reason ?? "no-concept-key"),
    concept_key_reason: group.concept_key_reason,
    concept_key_from: group.concept_key_from,
    task_id: taskId ?? taskIdReason ?? notEvaluated("no-task-was-filed-for-this-finding"),
    task_status: isObj(lifecycle) ? lifecycle.status : lifecycle,
    ...links,
    chain: {
      complete: missing.length === 0,
      closed: missing.length === 0 && effectKind === "prediction-confirmed",
      closed_reason: missing.length > 0
        ? `LINKS_NOT_VALUED:${missing.join("+")}`
        : effectKind === "prediction-confirmed"
          ? "EVERY_LINK_IS_A_VALUE_AND_THE_PREDICTION_MATCHED_THE_MEASUREMENT"
          : `EVERY_LINK_IS_A_VALUE_BUT_THE_EFFECT_IS:${String(effectKind ?? (isObj(effect) ? effect.reason : effect))}`,
      furthest_link: ROUTINE_LINK_ORDER[furthest]!,
      missing,
    },
  };
}

/** Collect the routine concepts (one per `routine|findingId`, over ALL scans) and apply the window. */
function collectRoutineConcepts(
  host: { carriers: Map<string, CarrierRead> },
  routines: readonly string[] | null,
  since: string | null,
): {
  drafts: RoutineConceptDraft[];
  filingRounds: { rec: Record<string, unknown>; line: number }[];
  scansByRoutine: Map<string, RoutineScanRef[]>;
  /** The routine's `scan-round` records WITH their numeric inventories — the measurement source for a
   *  numeric effect prediction. Kept SEPARATE from `scansByRoutine` on purpose: that list is the
   *  per-concept scan evidence printed into the report, and an inventory map on every scan entry would
   *  multiply the report's size by the number of concepts sharing a scan. */
  scanRoundsByRoutine: Map<string, ScanRoundReading[]>;
  reason: string | null;
} {
  const carrier = host.carriers.get(ROUTINE_FINDINGS_REL);
  if (carrier === undefined || !carrier.present) {
    return { drafts: [], filingRounds: [], scansByRoutine: new Map(), scanRoundsByRoutine: new Map(), reason: notEvaluated(`routine-carrier-absent:${ROUTINE_FINDINGS_REL}`) };
  }
  // `null` ⇒ every routine the carrier names (see `reportHost`'s note).
  const wanted = routines === null ? null : new Set(routines);
  const wantedRoutine = (r: string | null): boolean => r !== null && (wanted === null || wanted.has(r));
  const scanRoundLines = new Map<string, number>();
  const scansByRoutine = new Map<string, RoutineScanRef[]>();
  const scanRoundsByRoutine = new Map<string, ScanRoundReading[]>();
  const filingRounds: { rec: Record<string, unknown>; line: number }[] = [];
  for (const { rec, line } of carrier.records) {
    if (rec.kind === "scan-round") {
      const runId = isStr(rec.runId, 1) ? String(rec.runId) : null;
      if (runId !== null && !scanRoundLines.has(runId)) scanRoundLines.set(runId, line);
      const routine = isStr(rec.routine, 1) ? String(rec.routine) : null;
      if (wantedRoutine(routine)) {
        const list = scansByRoutine.get(routine!) ?? [];
        const ts = isStr(rec.ts, 1) ? String(rec.ts) : null;
        list.push({ run_id: runId, ts, line, in_window: since === null || (ts !== null && Number.isFinite(Date.parse(ts)) && Date.parse(ts) >= Date.parse(since)), scan_round_line: line });
        scansByRoutine.set(routine!, list);
        const rounds = scanRoundsByRoutine.get(routine!) ?? [];
        rounds.push({
          run_id: runId,
          ts,
          line,
          probe: isStr(rec.probe, 1) ? String(rec.probe) : null,
          inventory: numericInventoryOf(rec.inventory),
        });
        scanRoundsByRoutine.set(routine!, rounds);
      }
    } else if (rec.kind === "filing-round") {
      if (wantedRoutine(isStr(rec.routine, 1) ? String(rec.routine) : null)) filingRounds.push({ rec, line });
    }
  }
  // ⛔ A routine whose `scan-round` records are missing still has SCANS — the finding records name their
  //    runId and carry the round's `ts`. The observation window must not read as empty just because the
  //    round-summary line was never written, so those runs are folded in as well (⛔ not inferred from
  //    the findings of ONE concept: every runId the routine's findings name is a scan that ran).
  for (const { rec, line } of carrier.records) {
    if (rec.kind !== "finding") continue;
    const routine = isStr(rec.routine, 1) ? String(rec.routine) : null;
    const runId = isStr(rec.runId, 1) ? String(rec.runId) : null;
    if (runId === null || !wantedRoutine(routine)) continue;
    const list = scansByRoutine.get(routine!) ?? [];
    if (list.some((s) => s.run_id === runId)) continue;
    const ts = isStr(rec.ts, 1) ? String(rec.ts) : null;
    list.push({ run_id: runId, ts, line, in_window: since === null || (ts !== null && Number.isFinite(Date.parse(ts)) && Date.parse(ts) >= Date.parse(since)), scan_round_line: scanRoundLines.get(runId) ?? null });
    scansByRoutine.set(routine!, list);
  }
  const groups = new Map<string, RoutineConceptDraft>();
  for (const { rec, line } of carrier.records) {
    if (rec.kind !== "finding") continue;
    const routine = isStr(rec.routine, 1) ? String(rec.routine) : null;
    if (!wantedRoutine(routine)) continue;
    const findingId = isStr(rec.findingId, 1) ? String(rec.findingId) : null;
    // ⛔ The record's OWN `concept_key` first (the producer writes it — see probe-routine.ts), then the
    //    SHARED derivation over the same two fields. Two inputs, ONE definition (硬规则 5b); ⛔ never a
    //    third spelling, and ⛔ never the record's `symbols`/`files` (they drift between scans).
    const own = isStr(rec.concept_key, 1) ? String(rec.concept_key) : null;
    const key = own ?? routineConceptKey(routine, findingId);
    const groupId = key ?? `__unkeyed__:${line}`;
    let g = groups.get(groupId);
    if (g === undefined) {
      g = {
        routine,
        finding_id: findingId,
        concept_key: key,
        concept_key_reason: key === null ? "the-finding-record-carries-no-routine-or-no-findingId-to-key-on" : null,
        concept_key_from: own !== null ? "the-finding-record's-own-concept_key-field" : key !== null ? "derived-from-the-finding-record's-routine+findingId (routineConceptKey)" : "not-evaluated",
        finding_records: [],
        scans: [],
        run_ids: new Set<string>(),
        task_id: null,
        filing: null,
      };
      groups.set(groupId, g);
    }
    g.finding_records.push({ rec, line });
    const runId = isStr(rec.runId, 1) ? String(rec.runId) : null;
    if (runId !== null) g.run_ids.add(runId);
    const ts = isStr(rec.ts, 1) ? String(rec.ts) : null;
    const inWindow = since === null || (ts !== null && Number.isFinite(Date.parse(ts)) && Date.parse(ts) >= Date.parse(since));
    const existing = g.scans.find((s) => s.run_id === runId);
    if (existing === undefined) {
      g.scans.push({ run_id: runId, ts, line, in_window: inWindow, scan_round_line: runId === null ? null : scanRoundLines.get(runId) ?? null });
    }
  }
  // ── concepts the FILING ROUNDS name but the carrier holds no `finding` record for ─────────────────
  // ⛔ WITHOUT THIS, the `finding` link could never be missing: the population was derived FROM the
  //    finding records, so its own first link was structurally always a value — a link that cannot take
  //    a false value is not a measurement (硬规则 4). A filing round that names a findingId the carrier
  //    has no record for is a real state (a lost/truncated carrier line), and the report must show it as
  //    `finding: not-evaluated` with the filing join still readable, rather than dropping the concept —
  //    dropping it is exactly the silent-loss shape the link exists to catch.
  for (const { rec, line } of filingRounds) {
    if (!isStr(rec.routine, 1)) continue;
    const routine = String(rec.routine);
    const runId = isStr(rec.runId, 1) ? String(rec.runId) : null;
    const ts = isStr(rec.ts, 1) ? String(rec.ts) : null;
    const inWindow = since === null || (ts !== null && Number.isFinite(Date.parse(ts)) && Date.parse(ts) >= Date.parse(since));
    if (!inWindow) continue;
    const mentioned = [
      ...(Array.isArray(rec.dedup_state) ? rec.dedup_state : []),
      ...(Array.isArray(rec.id_derivation) ? rec.id_derivation : []),
      ...(Array.isArray(rec.rejected) ? rec.rejected : []),
    ].filter(isObj);
    for (const m of mentioned) {
      const findingId = isStr(m.findingId, 1) ? String(m.findingId) : null;
      if (findingId === null) continue;
      const key = routineConceptKey(routine, findingId);
      if (key === null || groups.has(key)) continue;
      groups.set(key, {
        routine,
        finding_id: findingId,
        concept_key: key,
        concept_key_reason: null,
        concept_key_from: "named-by-a-filing-round (the carrier holds no finding record for it)",
        finding_records: [],
        scans: [{ run_id: runId, ts, line, in_window: true, scan_round_line: runId === null ? null : scanRoundLines.get(runId) ?? null }],
        run_ids: new Set<string>(runId === null ? [] : [runId]),
        task_id: null,
        filing: null,
      });
    }
  }
  const drafts = [...groups.values()]
    .filter((g) => since === null || g.scans.some((s) => s.in_window))
    .sort((a, b) => String(a.concept_key ?? `~${a.finding_records[0]?.line ?? 0}`).localeCompare(String(b.concept_key ?? `~${b.finding_records[0]?.line ?? 0}`)));
  return { drafts, filingRounds, scansByRoutine, scanRoundsByRoutine, reason: null };
}

/** The whole routine-lineage block for one host — the finding→task→lifecycle→execution→merge→effect
 *  chains PLUS the declaration of where they were read from. */
async function buildRoutineLineage(
  host: { root: string | null; branch: string; carriers: Map<string, CarrierRead>; modules: EngineModules; conceptKeyOf: (rec: unknown) => string | null },
  routines: readonly string[] | null,
  since: string | null,
): Promise<Record<string, unknown>> {
  const collected = collectRoutineConcepts(host, routines, since);
  const carrier = host.carriers.get(ROUTINE_FINDINGS_REL);
  for (const d of collected.drafts) d.filing = routineFilingJoin(d, collected.filingRounds);
  const taskIds = collected.drafts
    .map((d) => (isObj(d.filing) && isStr(d.filing.task_id, 1) ? String(d.filing.task_id) : null))
    .filter((x): x is string => x !== null);
  const [status, worker, fanIn, gate] = await Promise.all([
    readCarrierFiltered(host.root, TASK_STATUS_EVENTS_REL, taskIds),
    readCarrierFiltered(host.root, WORKER_OUTCOME_REL, taskIds),
    readCarrierFiltered(host.root, FAN_IN_STEP_TRACE_REL, taskIds),
    readCarrierFiltered(host.root, GATE_EVENTS_REL, taskIds),
  ]);
  // The filing join is computed ONCE per concept — it decides the task id, and the task id is what the
  // four evidence carriers are filtered by before any of the later links can be read.
  const concepts = collected.drafts.map((d) =>
    buildRoutineConcept(
      host,
      d,
      (d.routine === null ? [] : collected.scansByRoutine.get(d.routine)) ?? [],
      (d.routine === null ? [] : collected.scanRoundsByRoutine.get(d.routine)) ?? [],
      { status, worker, fanIn, gate },
    ),
  );
  const blockedReason = collected.reason !== null
    ? collected.reason
    : carrier !== undefined && carrier.present && carrier.kindless_lines > 0
      ? notEvaluated(`routine-carrier-lines-without-kind:${carrier.kindless_lines}`)
      : null;
  if (blockedReason !== null) {
    // A carrier that could not be read WHOLE cannot yield a closed chain: a line whose `kind` was lost
    // may have been a finding, a filing round or a scan round ⇒ the population itself is uncertain.
    for (const c of concepts) {
      const chain = c.chain as Record<string, unknown>;
      chain.closed = false;
      chain.closed_reason = `LINEAGE_NOT_READABLE_WHOLE:${blockedReason}`;
    }
  }
  return {
    source_path: ROUTINE_SOURCE_PATH,
    source_declaration: ROUTINE_SOURCE_DECLARATION,
    window: {
      since,
      population_rule: ROUTINE_SOURCE_DECLARATION.window_rule,
      routines: routines === null ? "all routines the carrier names (no --routine given)" : routines,
    },
    carriers: {
      routine_findings: carrier === undefined ? { rel: ROUTINE_FINDINGS_REL, present: false, reason: notEvaluated("carrier-not-loaded") } : {
        rel: ROUTINE_FINDINGS_REL,
        present: carrier.present,
        lines: carrier.lines,
        malformed_lines: carrier.malformed_lines,
        kindless_lines: carrier.kindless_lines,
        kinds: countBy(carrier.records.map(({ rec }) => (isStr(rec.kind, 1) ? String(rec.kind) : "(absent)"))),
        reason: carrier.reason,
      },
      task_status_events: { rel: TASK_STATUS_EVENTS_REL, present: status.present, lines: status.lines, matches: status.matches.length, malformed_lines: status.malformed_lines, reason: status.reason },
      worker_outcome: { rel: WORKER_OUTCOME_REL, present: worker.present, lines: worker.lines, matches: worker.matches.length, malformed_lines: worker.malformed_lines, reason: worker.reason },
      fan_in_step_trace: { rel: FAN_IN_STEP_TRACE_REL, present: fanIn.present, lines: fanIn.lines, matches: fanIn.matches.length, malformed_lines: fanIn.malformed_lines, reason: fanIn.reason },
      gate_events: { rel: GATE_EVENTS_REL, present: gate.present, lines: gate.lines, matches: gate.matches.length, malformed_lines: gate.malformed_lines, reason: gate.reason, read: "filtered by the concept's task ids — the carrier is 244 MB on this host and one full parse costs ~0.8 GB RSS for a handful of records" },
    },
    concepts,
    counts: {
      concepts: concepts.length,
      closed: concepts.filter((c) => (c.chain as Record<string, unknown>).closed === true).length,
      with_task: taskIds.length,
      rejected_at_filing: concepts.filter((c) => isObj(c.filing) && c.filing.accepted === false).length,
      not_evaluated: concepts.filter((c) => typeof c.concept_key === "string" && isNotEvaluated(c.concept_key)).length,
      chain_missing_histogram: countBy(concepts.flatMap((c) => ((c.chain as Record<string, unknown>).missing as string[]) ?? [])),
    },
    not_evaluated: blockedReason,
  };
}

// ── rendering ─────────────────────────────────────────────────────────────────────────────────────

export function renderText(report: Record<string, unknown>): string {
  const hosts = (report.hosts as HostReport[]) ?? [];
  const out: string[] = [];
  out.push(`discovery-closed-loop-report  window.since=${String((report.window as Record<string, unknown>)?.since ?? "(none)")}`);
  for (const h of hosts) {
    out.push("");
    out.push(`══ host ${h.name}  root=${h.root}`);
    out.push(`   shared checkout: ${h.shared_checkout ?? `NOT-EVALUATED (${h.shared_checkout_reason})`}`);
    out.push(`   engine modules:  ${h.engine.ok ? "loaded" : `NOT-EVALUATED (${h.engine.reason})`}`);
    out.push(`   carriers:`);
    for (const c of h.carriers) {
      out.push(`     ${c.present ? "present" : "ABSENT "} ${c.rel}  lines=${c.lines} malformed=${c.malformed_lines} kinds=${JSON.stringify(c.kinds)}${c.reason ? `  (${c.reason})` : ""}`);
    }
    const p = h.portfolio as Record<string, unknown>;
    const all = p.all_lines as Record<string, unknown>;
    const only = p.findings_only as Record<string, unknown>;
    out.push(`   portfolio — carrier lines by kind: ${JSON.stringify(p.lines_by_kind)}`);
    out.push(`     ALL LINES (the baseline's population): n=${all.count} fixes=${all.with_fix_task} landed=${all.with_fix_landed_commit} recurred_field=${all.with_recurred_field} duplicate_of=${all.with_duplicate_of}`);
    out.push(`       origin  ${JSON.stringify(all.origin)}`);
    out.push(`       outcome ${JSON.stringify(all.outcome)}`);
    out.push(`     FINDINGS ONLY (kind="${PORTFOLIO_KIND}"): n=${only.count} fixes=${only.with_fix_task} landed=${only.with_fix_landed_commit} recurred_field=${only.with_recurred_field} duplicate_of=${only.with_duplicate_of}`);
    out.push(`       origin  ${JSON.stringify(only.origin)}`);
    out.push(`       outcome ${JSON.stringify(only.outcome)}`);
    if (p.read_reason) out.push(`     folded chain population: ${p.chain_population}  (${String(p.read_reason)})`);
    else out.push(`     folded chain population: ${p.chain_population}`);
    const o = h.origins as Record<string, unknown>;
    const ol = o.over_carrier_lines as Record<string, unknown>;
    out.push(`   origins (over findings): ${JSON.stringify(o.counts)}  unknown=${o.unknown} known=${o.known_total} autonomous=${o.autonomous} share=${o.autonomous_share === null ? "NOT-EVALUATED" : o.autonomous_share}`);
    out.push(`   origins (over all carrier lines): ${JSON.stringify(ol.counts)}  unknown=${ol.unknown} known=${ol.known_total} autonomous=${ol.autonomous}`);
    out.push(`   chain (${h.findings.length} finding(s)):`);
    for (const f of h.findings) {
      const eff = isObj(f.effect) ? f.effect : null;
      out.push(
        `     · ${f.finding_id}  origin=${f.origin ?? "(absent)"}[${f.origin_class}]` +
          `  key=${f.concept_key ?? `NOT-EVALUATED(${f.concept_key_reason})`}`,
      );
      out.push(
        `       verifier=${fmt(f.verifier)}${f.verifier_source ? ` @${f.verifier_source.rel}:${f.verifier_source.line}` : ""}` +
          ` refuter=${fmt(f.refuter)}${f.refuter_source ? ` @${f.refuter_source.rel}:${f.refuter_source.line}` : ""}` +
          ` confirmed=${f.confirmed === null ? "?" : f.confirmed}  outcome=${fmt(f.outcome)} task=${fmt(f.task_id)}${isNotEvaluated(f.task_status) ? "" : ` [${String(f.task_status)}]`}`,
      );
      const m = isObj(f.merge_commit) ? f.merge_commit : null;
      out.push(
        `       merge=${m ? `${String(m.sha).slice(0, 12)} on-${String(m.branch)}=${String(m.on_branch)} @${String(m.committed_at)}` : fmt(f.merge_commit)}`,
      );
      const rec = eff !== null && isObj(eff.recurrence) ? (eff.recurrence as Record<string, unknown>) : null;
      const me = eff !== null && isObj(eff.metric_effect) ? (eff.metric_effect as Record<string, unknown>) : null;
      out.push(
        `       effect=${eff ? `${String(eff.kind)} since=${String(eff.since)}` : fmt(f.effect)}` +
          `${eff !== null && isObj(eff.prediction) ? ` prediction=${String((eff.prediction as Record<string, unknown>).metric)}=${String((eff.prediction as Record<string, unknown>).expected)}${(eff.prediction as Record<string, unknown>).recorded_after_merge === true ? " (RECORDED-AFTER-THE-MERGE)" : ""}` : ""}` +
          `${rec ? ` recurrence=${String(rec.kind)}` : ""}` +
          // The predicted METRIC's own verdict, beside the recurrence — two readings, never one word.
          `${me ? ` metric=${String(me.metric ?? "(none)")}:${String(me.state)}${me.post_merge_value === undefined ? "" : `(${String(me.post_merge_value)})`}${typeof me.reason === "string" && isNotEvaluated(me.reason) ? ` ${String(me.reason)}` : ""}` : ""}`,
      );
      out.push(`       chain: complete=${f.chain.complete} closed=${f.chain.closed} furthest=${f.chain.furthest_link}${f.chain.missing.length ? ` missing=[${f.chain.missing.join(",")}]` : ""}`);
    }
    // ── the routine lineage (the second source path) ────────────────────────────────────────────────
    const rl = (h.routine_lineage ?? {}) as Record<string, unknown>;
    if (Object.keys(rl).length > 0) {
      const rc = (rl.counts ?? {}) as Record<string, unknown>;
      const decl = (rl.source_declaration ?? {}) as Record<string, unknown>;
      out.push(`   routine lineage — source_path=${String(rl.source_path)} (${String(decl.choice)})${rl.not_evaluated ? `  ${String(rl.not_evaluated)}` : ""}`);
      out.push(`     population: ${String(rc.concepts)} concept(s); with_task=${String(rc.with_task)} rejected_at_filing=${String(rc.rejected_at_filing)} closed=${String(rc.closed)}`);
      for (const c of (rl.concepts as Record<string, unknown>[]) ?? []) {
        const chain = c.chain as Record<string, unknown>;
        const life = c.task_lifecycle as Record<string, unknown> | null;
        const exec = c.worker_fan_in_gate as Record<string, unknown>;
        const merge = c.merge as Record<string, unknown> | null;
        const eff = c.post_merge_effect;
        out.push(`     · ${String(c.concept_key)}  scans=${String((c.finding as Record<string, unknown>)?.scan_count ?? "?")}  task=${fmt(c.task_id)}${life !== null && life !== undefined && !isNotEvaluated(life) ? ` [${String(life.status)}]` : ""}`);
        out.push(`       execution=${String(exec?.state ?? "?")}  merge=${merge && !isNotEvaluated(merge) ? `${String(merge.sha).slice(0, 12)} @${String(merge.committed_at)}` : fmt(merge)}`);
        out.push(`       effect=${isObj(eff) ? `${String(eff.kind)} recurrence=${String((eff.recurrence as Record<string, unknown> | undefined)?.kind)} scans_after_merge=${String((eff.recurrence as Record<string, unknown> | undefined)?.scans_after_merge)}` : fmt(eff)}` +
          `${isObj(eff) && isObj(eff.metric_effect) ? ` metric=${String((eff.metric_effect as Record<string, unknown>).metric ?? "(none)")}:${String((eff.metric_effect as Record<string, unknown>).state)}` : ""}`);
        out.push(`       chain: complete=${String(chain.complete)} closed=${String(chain.closed)} furthest=${String(chain.furthest_link)}${(chain.missing as string[]).length ? ` missing=[${(chain.missing as string[]).join(",")}]` : ""}`);
      }
    }
    const r = h.rounds;
    out.push(`   rounds(routine=${r.routine}, records examined=${r.records_examined})${r.not_evaluated ? `  ${r.not_evaluated}` : ""}:`);
    // WHICH reading produced the classes, next to the classes themselves: a table decided by the typed
    // contract and one decided by legacy prose are different claims even when the words are equal.
    out.push(`     class sources: ${JSON.stringify(r.sources)}`);
    for (const { cls, count } of r.class_table) out.push(`     ${String(count).padStart(5)}  ${cls}`);
    out.push(`     ${String(r.class_table.reduce((a, b) => a + b.count, 0)).padStart(5)}  TOTAL`);
  }
  return out.join("\n");
}

const fmt = (x: unknown): string => (isNotEvaluated(x) ? String(x) : isObj(x) || Array.isArray(x) ? JSON.stringify(x) : String(x));

// ── main ──────────────────────────────────────────────────────────────────────────────────────────

const USAGE =
  "--host=<name>=<root> [--host=… ] [--routine=<name>] [--since=<iso>] [--json]   (no positional args)";

export function parseHostSpec(spec: string): { name: string; root: string } | { error: string } {
  const at = spec.indexOf("=");
  if (at <= 0) return { error: `--host expects <name>=<root>, got ${JSON.stringify(spec)}` };
  const name = spec.slice(0, at).trim();
  const root = spec.slice(at + 1).trim();
  if (name === "" || root === "") return { error: `--host expects a non-empty <name> and <root>, got ${JSON.stringify(spec)}` };
  return { name, root };
}

export async function main(argv: string[] = process.argv): Promise<number> {
  const args = baseParseArgs(argv, {
    minArgs: 0,
    usage: USAGE,
    strict: true,
    flags: { host: { type: "string[]", greedy: true }, routine: { type: "string[]", greedy: true }, since: { type: "string" }, json: { type: "boolean" } },
  });
  if (args.error) {
    process.stderr.write(`${args.error}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`usage: discovery-closed-loop-report.ts ${USAGE}\n`);
    return 0;
  }
  const hostSpecs = args.lists?.host ?? [];
  const hostList: { name: string; root: string }[] = [];
  if (hostSpecs.length === 0) {
    hostList.push({ name: path.basename(process.cwd()), root: process.cwd() });
  } else {
    for (const s of hostSpecs) {
      const p = parseHostSpec(s);
      if ("error" in p) {
        process.stderr.write(`${p.error}\n`);
        return 2;
      }
      hostList.push(p);
    }
  }
  for (const h of hostList) {
    if (!fs.existsSync(h.root)) {
      process.stderr.write(`--host ${h.name}: root does not exist: ${h.root}\n`);
      return 2;
    }
  }
  const since = isStr(args.flags.since, 1) ? String(args.flags.since) : null;
  if (since !== null && !Number.isFinite(Date.parse(since))) {
    process.stderr.write(`--since is not a parseable ISO timestamp: ${since}\n`);
    return 2;
  }
  // `--routine` is EXPLICIT or absent. Absent ⇒ the rounds block keeps its historical OSD default while
  // the routine lineage covers every routine on the carrier (see `reportHost`).
  const explicitRoutines = args.lists?.routine ?? null;
  const routines = explicitRoutines ?? ["open-semantic-discovery"];

  const hosts: HostReport[] = [];
  for (const h of hostList) hosts.push(await reportHost(h.name, h.root, explicitRoutines, since));
  const report = {
    kind: "discovery-closed-loop-report",
    // ⛔ TWO SOURCE PATHS, EACH NAMED (AC1). The Portfolio projection feeds the architecture-discovery
    //    `findings` chain; the routine carriers feed `routine_lineage`. Neither reads the other's rows.
    source_paths: {
      portfolio_chain: {
        choice: "portfolio-projection",
        carriers_read: [PORTFOLIO_REL, OSD_FINDINGS_REL, ARCH_FINDINGS_REL, ROUTINE_FINDINGS_REL, DOGFOOD_FINDINGS_REL],
        applies_to: "hosts[].findings — architecture-discovery findings that are rated/corrected in the Portfolio",
      },
      routine_lineage: ROUTINE_SOURCE_DECLARATION,
    },
    window: { since, applies_to: "rounds AND the routine-lineage population — the finding carriers themselves are reported whole" },
    routines,
    effect_vocabulary: {
      kinds: EFFECT_KINDS,
      prediction_metrics: EFFECT_PREDICTION_METRICS,
      architecture_metric: {
        kinds: ARCHITECTURE_METRIC_KINDS,
        comparators: ARCHITECTURE_METRIC_COMPARATORS,
        instrument_versions: ARCHITECTURE_INSTRUMENT_VERSIONS,
        effect_states: ARCHITECTURE_METRIC_EFFECT_STATES,
        reading_source: `routine-carriers-direct:${ROUTINE_FINDINGS_REL}#scan-round.inventory`,
        note: "A numeric prediction is compared against the LATEST post-merge `scan-round` inventory reading of the same LOGICAL scope (the generated key may be re-spelled). `metric_effect.state` is one of confirmed / refuted / not-evaluated; a reading that could not be taken is `not-evaluated` with its own reason and leaves the chain OPEN.",
      },
      note: "`effect.kind` is the PREDICTION verdict (three independent values); `effect.recurrence.kind` is the mechanical recurrence sub-reading it is checked against; `effect.metric_effect` is the predicted METRIC's own verdict (`concept_recurs_after_merge` for a recurrence prediction, a numeric reading for `architecture_metric_after_merge`). These are independent readings and are printed beside each other — «the concept did not recur» is ⛔ never evidence that «the metric reached its target». An effect that could not be judged is `not-evaluated:<reason>` — never one of the three.",
    },
    hosts,
    notes: [
      "READ-ONLY: this report opens carriers O_RDONLY and writes nothing. No model call, no budget change.",
      "DETERMINISTIC: no wall-clock 'now' enters the output; every cutoff comes from a value in a carrier.",
      "Every link is a value or `not-evaluated:<reason>`. `closed` requires EVERY link to be a value — which includes a REFUTER reading — AND the fix task's own `## Effect Prediction` to be matched by the post-merge measurement.",
      "The refuter link is read through the OSD refuter's own record reader for ALL THREE origins; an origin whose writer emits no `refutation_verdict` still reads `not-evaluated:<origin>-has-no-refuter-stage`, which is a statement about the MECHANISM, not about a refuter that ran and found nothing.",
      "TWO SOURCE PATHS, DECLARED: `hosts[].findings` reads the Portfolio projection; `hosts[].routine_lineage` reads the routine carriers DIRECTLY (`.quay/routine-findings.jsonl` plus the task/lifecycle/worker/fan-in/gate evidence) and never consults the Portfolio. The four findings this report's own task names carry 0 Portfolio rows, so a Portfolio-only reader would print nothing for them.",
      "The routine lineage's `post_merge_effect` distinguishes «no scan ran after the merge» (`not-evaluated`) from «a scan ran and did not carry the concept» (`no-recurrence-after-fix`); the first is an empty observation window, ⛔ not evidence that the fix held.",
    ],
  };
  process.stdout.write(args.flags.json === true ? `${JSON.stringify(report, null, 2)}\n` : `${renderText(report as unknown as Record<string, unknown>)}\n`);
  return 0;
}

if (isDirectEntry(import.meta, process.argv[1], "discovery-closed-loop-report")) {
  // ⛔ `process.exitCode = …`, NEVER `process.exit(…)`. MEASURED on this report's own `--json` output:
  // `process.exit()` does not wait for a pending write to a PIPE, so a consumer reading
  // `… --json | jq` got a TRUNCATED document (91,646 bytes written to a file, 73,392 bytes through the
  // pipe) that failed to parse — while the same run redirected to a file looked fine. Setting the exit
  // code lets Node flush stdout and exit on its own.
  process.exitCode = await main();
}
