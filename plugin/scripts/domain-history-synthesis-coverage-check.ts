// domain-history-synthesis-coverage-check.ts — THE ZERO-MODEL PRECONDITION that a finished domain run
// could even be REDUCED (task gap-domain-history-synthesis-catalog-must-cover-unit-citations;
// GOAL-932 / AC-1108).
//
// ── THE DEFECT THIS CHECK EXISTS TO CATCH BEFORE ANYONE PAYS ─────────────────────────────────────
// The GLOBAL pass prints each unit's decoded answer so it can carry the unit's relations unchanged,
// and it may only print them as the `s…`/`f…` tokens its OWN catalog binds. A unit answer may cite a
// fact the global prompt's per-family `FACT_PRINT_LIMIT` prefix did not reach — and then the prompt
// BUILD refuses `answer-unit-evidence-unprintable` and the run dies AFTER every map shard was paid
// for. Measured: `rep-20261231T145156Z-881bb1` (compact, v9) spent 4 model calls, then refused on
// the `event` fact `lifecycle-457a3a…` (ordinal 47 of the family's 114).
//
// The repair makes the selection 「the family prefix ∪ every fact a unit answer cites」. This check is
// the DURABLE ARTIFACT that says so without trusting the repair: it replays a REAL run's retained
// unit replies through the shipping decoder — ⛔ zero model calls, ⛔ no writes — and asserts that
// EVERY citation of EVERY unit answer has a token in the catalog the global prompt would print.
//
// ── THREE-VALUED, NEVER BOOLEAN (硬规则 3/3b) ────────────────────────────────────────────────────
//   0  every citation is covered by the synthesis catalog
//   1  a citation is NOT covered — each one is LISTED with {unitId, ref, taskId, factId|heading}
//   3  NOT EVALUATED — the run / its approved snapshot / a unit answer could not be read, or the
//      frozen corpus no longer re-derives the run's `inputHash`. This is its OWN code: 「I could not
//      read the material」 must never share an exit code with 「I read it and it is covered」.
//
// ── THE NEGATIVE CONTROL (`--probe-drop-fact`) ──────────────────────────────────────────────────
// A check nobody has seen go red is a check nobody knows bites. `--probe-drop-fact <source:factId>`
// removes ONE fact from the selection before the catalog is bound, which must turn the citations of
// that fact into exit-1 findings. ⛔ It is a PROBE SEAM for the negative control only — it is not an
// option a run may be configured with, and it never changes what the production prompt prints.
//
// Usage:
//   node --experimental-strip-types plugin/scripts/domain-history-synthesis-coverage-check.ts \
//     --root <project root> [--run <runId>] [--probe-drop-fact <source:factId>] [--json]
//
// Exit: 0 covered / 1 uncovered (listed) / 3 not-evaluated (named) / 2 usage error.

import fs from "node:fs";
import path from "node:path";
import { flagValue, isDirectEntrySafe } from "./gate-script-base.ts";
import { isPlainRecord } from "./plain-record.ts";
import * as SNAP from "../../packages/quay/src/semantic/domain-history/snapshot.ts";
import * as TP from "../../packages/quay/src/semantic/domain-history/task-prompts.ts";
import * as CA from "../../packages/quay/src/semantic/domain-history/compact-answer.ts";
import * as TA from "../../packages/quay/src/semantic/domain-history/task-analyzer.ts";
import * as S from "../../packages/quay/src/report/report-service.ts";
import { domainSnapshotFilePath } from "../../packages/quay/src/report/run-store/layout.ts";
import type { AnalyzerRefusal } from "../../packages/quay/src/semantic/domain-history/analyzer.ts";
import type { PromptFacts } from "../../packages/quay/src/semantic/domain-history/task-prompts.ts";
import type { ReferenceCatalog } from "../../packages/quay/src/semantic/domain-history/reference-catalog.ts";

const USAGE = [
  "usage: domain-history-synthesis-coverage-check.ts --root <project root> [--run <runId>] [--probe-drop-fact <source:factId>] [--json]",
  "",
  "Replays a REAL domain-history (compact) run's retained unit replies through the shipping decoder —",
  "zero model calls, zero writes — and asserts that every citation of every unit answer has a token in",
  "the catalog the GLOBAL (synthesis) prompt would print.",
  "",
  "exit 0 = every citation covered; 1 = uncovered citations (listed); 3 = not evaluated (named); 2 = usage.",
].join("\n");

// ── the record this check reports ────────────────────────────────────────────────────────────────

/** ONE evidence citation, as the check reads it OFF the decoded answer (⛔ never from the reply text:
 *  the answer the runtime projects is the DECODED one, so the citation the check judges is the one
 *  the projection would have to print). */
export interface Citation {
  unitId: string;
  /** Position inside the unit answer — the same shape the refusal subject uses
   *  (`units[<id>].answer.tasks[1].development.evidence[6]`). */
  ref: string;
  /** The frozen task the citation sits under (`null` for a relation, which belongs to no one row). */
  taskId: string | null;
  kind: "section" | "fact";
  /** A section citation's frozen heading. */
  heading: string | null;
  /** A fact citation's `source`. */
  source: string | null;
  /** A fact citation's frozen id. */
  factId: string | null;
  /** A section citation's OCCURRENCE hash. A heading is NOT an address — the corpus really carries
   *  repeated headings (task gap-domain-history-duplicate-heading-addressability), so the token is
   *  bound per occurrence and the citation names it by (task, heading, excerptHash). */
  excerptHash: string | null;
  /** A fact citation's frozen content hash (the same occurrence argument, for facts). */
  rawHash: string | null;
}

/** Is this object the DECODED `EvidenceRef` shape the shipping codec builds (`{locator, spans}`)?
 *  Read BY POSITION (硬规则 2) — the same rule `compact-answer.ts` projects by, so a note that
 *  MENTIONS a fact id is never counted as a citation. */
function isDecodedEvidenceRef(value: unknown): boolean {
  return isPlainRecord(value) && isPlainRecord(value.locator) && Array.isArray(value.spans);
}

/** What ONE decoded evidence reference NAMES — the citation's `taskId` is the object's OWN owner
 *  when it has one: a section locator names the frozen task the span belongs to (`locator.ref`), so
 *  a section cited from a RELATION is still addressed to its row. A fact names no single owner (its
 *  `taskLinks` may name several), so it falls back to the row the citation SITS UNDER. */
function citationTargetOf(value: unknown, citingTaskId: string | null): Pick<Citation, "taskId" | "kind" | "heading" | "source" | "factId" | "excerptHash" | "rawHash"> {
  const ref = value as { locator: Record<string, unknown>; spans: unknown[] };
  const source = typeof ref.locator.source === "string" ? ref.locator.source : "";
  const named = typeof ref.locator.ref === "string" ? ref.locator.ref : "";
  const span = ref.spans.length > 0 && isPlainRecord(ref.spans[0]) ? ref.spans[0] : null;
  const excerptHash = span !== null && typeof span.excerptHash === "string" ? span.excerptHash : null;
  const rawHash = span !== null && typeof span.rawHash === "string" ? span.rawHash : null;
  if (source === "task") {
    return {
      taskId: named === "" ? citingTaskId : named,
      kind: "section",
      heading: typeof ref.locator.selector === "string" ? ref.locator.selector : null,
      source: null,
      factId: null,
      excerptHash,
      rawHash: null,
    };
  }
  return { taskId: citingTaskId, kind: "fact", heading: null, source, factId: named, excerptHash: null, rawHash };
}

/** Every citation of ONE decoded unit answer, in document order. */
export function citationsOf(unitId: string, answer: unknown): Citation[] {
  const out: Citation[] = [];
  const walk = (value: unknown, at: string, taskId: string | null): void => {
    if (Array.isArray(value)) {
      for (const [index, entry] of value.entries()) walk(entry, `${at}[${index}]`, taskId);
      return;
    }
    if (!isPlainRecord(value)) return;
    if (isDecodedEvidenceRef(value)) {
      out.push({ unitId, ref: at, ...citationTargetOf(value, taskId) });
      return;
    }
    // A `tasks[]` entry names its own frozen row; carry it down so a finding says WHICH row's reading
    // could not be carried (a relation has no owner row — `null`, ⛔ never a guess).
    const nextTask = typeof value.taskId === "string" ? value.taskId : taskId;
    for (const [key, entry] of Object.entries(value)) walk(entry, `${at}.${key}`, nextTask);
  };
  walk(answer, `units[${unitId}].answer`, null);
  return out;
}

/** Why a citation has no token, or `null` when it has EXACTLY one.
 *
 *  ⛔ Exactly one, mirroring `compact-answer.ts#catalogTokenOfEvidence` — including its OCCURRENCE
 *  rule: a section is named by (task, heading, excerptHash) and a fact by (source, factId, rawHash),
 *  because a heading is not an address. Dropping the hash would report five `Needs-Human` tokens of
 *  one task as 「this citation resolves to several」, i.e. it would cry wolf about the duplicate-
 *  heading corpus (task gap-domain-history-duplicate-heading-addressability) on every run. */
export function uncoveredReason(catalog: ReferenceCatalog, citation: Citation): string | null {
  if (citation.kind === "section") {
    const matches = catalog.sections.filter(
      (entry) => entry.taskId === citation.taskId && entry.heading === citation.heading && (citation.excerptHash === null || entry.excerptHash === citation.excerptHash),
    );
    if (matches.length === 1) return null;
    return matches.length === 0
      ? `the catalog binds no section token for ${JSON.stringify(citation.heading)} of task ${JSON.stringify(citation.taskId)} (excerptHash ${JSON.stringify(citation.excerptHash)})`
      : `the catalog binds ${matches.length} section tokens for ${JSON.stringify(citation.heading)} of task ${JSON.stringify(citation.taskId)} — a citation that resolves to several tokens names no object`;
  }
  const matches = catalog.facts.filter(
    (entry) => entry.source === citation.source && entry.factId === citation.factId && (citation.rawHash === null || entry.rawHash === citation.rawHash),
  );
  if (matches.length === 1) return null;
  return matches.length === 0
    ? `the catalog binds no token for ${JSON.stringify(citation.source)} fact ${JSON.stringify(citation.factId)} (rawHash ${JSON.stringify(citation.rawHash)}) — the selection the prompt would print does not carry it (truncated OR absent from the corpus)`
    : `the catalog binds ${matches.length} tokens for ${JSON.stringify(citation.source)} fact ${JSON.stringify(citation.factId)}`;
}

// ── reading the run (disk only — ⛔ no model, no network) ────────────────────────────────────────

interface RunReading {
  runId: string;
  runDir: string;
  inputHash: string;
  snapshotId: string;
  shardIds: string[];
  promptVersion: string | null;
}

type Reading<T> = { ok: true; value: T } | { ok: false; reason: string };

function readJsonFile(file: string): Reading<unknown> {
  if (!fs.existsSync(file)) return { ok: false, reason: `${file} does not exist` };
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (error) {
    return { ok: false, reason: `${file} is not readable JSON (${error instanceof Error ? error.message : String(error)})` };
  }
}

/** The newest compact domain-history run under `<root>/.quay/reports/runs` that retained at least one
 *  unit reply, or the run the caller named. */
function resolveRun(root: string, runId: string | null): Reading<RunReading> {
  const runsDir = path.join(root, ".quay", "reports", "runs");
  if (!fs.existsSync(runsDir)) return { ok: false, reason: `${runsDir} does not exist — this workspace has no report runs` };
  const candidates = runId !== null
    ? [runId]
    : fs.readdirSync(runsDir).filter((name) => fs.existsSync(path.join(runsDir, name, "run.json"))).sort().reverse();
  if (candidates.length === 0) return { ok: false, reason: `${runsDir} carries no run` };
  const rejected: string[] = [];
  for (const candidate of candidates) {
    const runDir = path.join(runsDir, candidate);
    const manifest = readJsonFile(path.join(runDir, "run.json"));
    if (!manifest.ok) { rejected.push(`${candidate}: ${manifest.reason}`); continue; }
    if (!isPlainRecord(manifest.value)) { rejected.push(`${candidate}: run.json is not an object`); continue; }
    const analyzer = manifest.value.analyzer;
    if (!isPlainRecord(analyzer) || analyzer.kind !== "domain-history") { rejected.push(`${candidate}: not a domain-history analyzer`); continue; }
    // WHICH CONTRACT the run answered — from the DECLARED axis, else from the codec the run actually
    // ran (a run written before `answerProtocol` existed carries no axis at all; its `codecVersion`
    // is still the contract that decoded it, and only the compact codec reads a catalog). The two
    // readings are kept apart in the output so 「declared compact」 and 「predates the axis」 never
    // look the same.
    const codecVersion = typeof analyzer.codecVersion === "string" ? analyzer.codecVersion : "";
    const compactByCodec = codecVersion.startsWith("quay-domain-history-task-codec/compact/");
    if (analyzer.answerProtocol !== "compact" && !(analyzer.answerProtocol === undefined && compactByCodec)) {
      rejected.push(`${candidate}: answerProtocol ${JSON.stringify(analyzer.answerProtocol)} / codecVersion ${JSON.stringify(codecVersion)} — only the compact contract prints a catalog`);
      continue;
    }
    const frozen = isPlainRecord(analyzer.frozenInput) ? analyzer.frozenInput : null;
    const accepted = isPlainRecord(analyzer.accepted) ? analyzer.accepted : null;
    const plan = isPlainRecord(analyzer.plan) && Array.isArray(analyzer.plan.shards) ? analyzer.plan.shards : [];
    const inputHash = frozen !== null && typeof frozen.inputHash === "string" ? frozen.inputHash : null;
    const snapshotId = accepted !== null && typeof accepted.snapshotId === "string" ? accepted.snapshotId : null;
    if (inputHash === null || snapshotId === null) { rejected.push(`${candidate}: the manifest names no frozen input hash / accepted snapshot`); continue; }
    const shardIds = plan
      .filter((shard) => isPlainRecord(shard) && shard.kind === "map" && typeof shard.shardId === "string")
      .map((shard) => String((shard as Record<string, unknown>).shardId));
    if (runId === null && !fs.existsSync(path.join(runDir, "analyzer-attempts"))) { rejected.push(`${candidate}: no retained analyzer attempts`); continue; }
    return {
      ok: true,
      value: {
        runId: candidate,
        runDir,
        inputHash,
        snapshotId,
        shardIds,
        promptVersion: typeof analyzer.promptVersion === "string" ? analyzer.promptVersion : null,
      },
    };
  }
  return { ok: false, reason: `no compact domain-history run with retained unit replies was found:\n  ${rejected.slice(0, 6).join("\n  ")}` };
}

/** The APPROVED snapshot the run was prepared from — persisted by content address under the run
 *  store, or carried by the campaign bundle that produced it. */
function resolveSnapshot(root: string, snapshotId: string): Reading<unknown> {
  const direct = domainSnapshotFilePath(root, snapshotId);
  const read = readJsonFile(direct);
  if (read.ok) return read;
  for (const layout of ["domain-history-evaluation", "domain-history-compact-pilot"]) {
    const campaigns = path.join(root, ".quay", layout);
    if (!fs.existsSync(campaigns)) continue;
    for (const name of fs.readdirSync(campaigns).sort().reverse()) {
      const candidate = readJsonFile(path.join(campaigns, name, "snapshot.json"));
      if (candidate.ok && isPlainRecord(candidate.value) && candidate.value.snapshotId === snapshotId) return candidate;
    }
  }
  return { ok: false, reason: `the run's approved snapshot ${JSON.stringify(snapshotId)} is not on disk (looked in ${direct} and the campaign bundles)` };
}

interface Attempt { shardId: string; attempt: number; execution: number; outcome: string; rawText: string | null }

/** The retained replies of ONE run, keyed by shard id — the LAST attempt of each shard, plus the
 *  first ACCEPTED one (a shard that was refused and then repaired has both, and only the accepted
 *  bytes are the reading the reduce would project). */
function readAttempts(runDir: string): Reading<Map<string, Attempt>> {
  const dir = path.join(runDir, "analyzer-attempts");
  if (!fs.existsSync(dir)) return { ok: false, reason: `${dir} does not exist — the run retained no replies` };
  const byShard = new Map<string, Attempt>();
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith(".json")) continue;
    const record = readJsonFile(path.join(dir, name));
    if (!record.ok || !isPlainRecord(record.value)) continue;
    const value = record.value;
    if (typeof value.shardId !== "string") continue;
    const attempt: Attempt = {
      shardId: value.shardId,
      attempt: typeof value.attempt === "number" ? value.attempt : 0,
      execution: typeof value.execution === "number" ? value.execution : 0,
      outcome: typeof value.outcome === "string" ? value.outcome : "unknown",
      rawText: typeof value.rawText === "string" && value.rawText !== "" ? value.rawText : null,
    };
    if (attempt.rawText === null) continue;
    const previous = byShard.get(attempt.shardId);
    const better = previous === undefined
      || (previous.outcome !== "accepted" && attempt.outcome === "accepted")
      || (previous.outcome === attempt.outcome && (attempt.execution > previous.execution || (attempt.execution === previous.execution && attempt.attempt > previous.attempt)));
    if (better) byShard.set(attempt.shardId, attempt);
  }
  if (byShard.size === 0) return { ok: false, reason: `${dir} carries no retained reply text` };
  return { ok: true, value: byShard };
}

function refusalText(refusal: AnalyzerRefusal): string {
  return `${refusal.code}: ${refusal.subject}: ${refusal.reason}`;
}

// ── the probe seam (NEGATIVE CONTROL ONLY) ───────────────────────────────────────────────────────

/** Remove ONE fact from the printed selection. ⛔ This exists so the check can be SEEN to bite; it is
 *  never something a run is configured with, and the positive path never calls it. */
export function dropFactFromMaterial(material: PromptFacts | null, key: string): PromptFacts | null {
  if (material === null) return null;
  const [source, ...rest] = key.split(":");
  const factId = rest.join(":");
  return {
    ...material,
    families: material.families.map((family) => {
      if (family.source !== source) return family;
      const kept = family.facts.filter((fact) => fact.factId !== factId);
      return { ...family, facts: kept, printed: kept.length };
    }),
  };
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────────

export function main(argv: string[]): number {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const root = flagValue(args, "--root");
  if (root === undefined || root === "") {
    process.stderr.write("domain-history-synthesis-coverage-check: --root is required\n");
    return 2;
  }
  const namedRun = flagValue(args, "--run") ?? null;
  const probeDrop = flagValue(args, "--probe-drop-fact") ?? null;
  const batchFlag = flagValue(args, "--batch-size");
  const batchSize = batchFlag === undefined ? TP.TASK_BATCH_SIZE : Number.parseInt(batchFlag, 10);
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    process.stderr.write(`domain-history-synthesis-coverage-check: --batch-size must be a positive integer (got ${JSON.stringify(batchFlag)})\n`);
    return 2;
  }
  const json = args.includes("--json");

  const notEvaluated = (reason: string): number => {
    if (json) process.stdout.write(`${JSON.stringify({ root, run: namedRun, state: "not-evaluated", reason }, null, 2)}\n`);
    else process.stdout.write(`domain-history-synthesis-coverage-check  root=${root}\n  NOT-EVALUATED: ${reason}\n`);
    return 3;
  };

  // ── (1) THE RUN ───────────────────────────────────────────────────────────────────────────────
  const run = resolveRun(root, namedRun);
  if (!run.ok) return notEvaluated(run.reason);
  const reading = run.value;

  // ── (2) THE FROZEN CORPUS, re-derived exactly as the analyzer would (zero model calls) ────────
  const rawSnapshot = resolveSnapshot(root, reading.snapshotId);
  if (!rawSnapshot.ok) return notEvaluated(rawSnapshot.reason);
  const verified = SNAP.verifyDomainHistorySnapshot(rawSnapshot.value);
  if (verified.state !== "ok" || !verified.snapshot) {
    return notEvaluated(`the approved snapshot does not re-derive (${verified.state})`);
  }
  const snapshot = verified.snapshot;
  const built = TA.createTaskDomainAnalyzer({ snapshot, answerProtocol: "compact" });
  if (!built.ok) return notEvaluated(`the analyzer refused the snapshot: ${refusalText(built)}`);
  const frozenInput = built.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  if (!frozenInput.ok) return notEvaluated(`the run's frozen input does not re-derive: ${refusalText(frozenInput)}`);
  if (frozenInput.value.inputHash !== reading.inputHash) {
    return notEvaluated(
      `the snapshot re-derives inputHash ${frozenInput.value.inputHash.slice(0, 12)}… but the run recorded ${reading.inputHash.slice(0, 12)}… — the corpus on disk is not the corpus this run answered`,
    );
  }
  const observedAt = typeof snapshot.frozenAt === "string"
    ? { basis: "observed" as const, precision: "second" as const, at: snapshot.frozenAt, interval: null }
    : { basis: "observed" as const, precision: "unknown" as const, at: null, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);

  // ── (3) THE PLAN the run accepted (a different plan is a different corpus reading) ────────────
  const planned = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), batchSize);
  const plannedShardIds = planned.map((unit) => unit.shardId);
  const missing = reading.shardIds.filter((shardId) => !plannedShardIds.includes(shardId));
  const extra = plannedShardIds.filter((shardId) => !reading.shardIds.includes(shardId));
  if (missing.length > 0 || extra.length > 0) {
    return notEvaluated(
      `the frozen corpus plans ${plannedShardIds.length} unit shard(s) and the run accepted ${reading.shardIds.length} — unplanned-by-corpus: ${missing.slice(0, 3).join(", ") || "none"}; unplanned-by-run: ${extra.slice(0, 3).join(", ") || "none"}`,
    );
  }

  // ── (4) THE UNIT ANSWERS, replayed through the shipping decoder ───────────────────────────────
  const attempts = readAttempts(reading.runDir);
  if (!attempts.ok) return notEvaluated(attempts.reason);
  const decodedUnits: Array<{ unitId: string; taskIds: string[]; answer: unknown }> = [];
  const unanswered: string[] = [];
  for (const unit of planned) {
    const attempt = attempts.value.get(unit.shardId);
    if (attempt === undefined || attempt.outcome !== "accepted") {
      unanswered.push(`${unit.unitId} (${attempt === undefined ? "no retained reply" : `last attempt ${attempt.outcome}`})`);
      continue;
    }
    const decoded = CA.decodeCompactUnitAnswer({
      shardId: unit.shardId,
      unit,
      corpus,
      catalog: CA.unitCatalogOf(corpus, unit, reading.inputHash),
      text: attempt.rawText,
    });
    if (!decoded.ok) return notEvaluated(`the unit reply of ${unit.unitId} does not decode under the shipping codec: ${refusalText(decoded)}`);
    decodedUnits.push({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: decoded.value });
  }
  if (unanswered.length > 0) {
    return notEvaluated(`${unanswered.length} of ${planned.length} unit shard(s) have no ACCEPTED retained reply — a coverage reading over a partial plan would report 「covered」 for material nobody answered: ${unanswered.slice(0, 4).join("; ")}`);
  }

  // ── (5) THE CATALOG the GLOBAL prompt would print (ONE selection: prefix ∪ cited) ─────────────
  const material = TP.synthesisFactMaterial(corpus, decodedUnits);
  if (material === null) return notEvaluated("the frozen corpus carries no fact bundle — there is no fact selection to cover");
  const probed = probeDrop === null || probeDrop === "" ? material : dropFactFromMaterial(material, probeDrop);
  const catalog = CA.synthesisCatalogOfMaterial(corpus, reading.inputHash, probed);

  // ── (6) EVERY CITATION OF EVERY UNIT ANSWER ──────────────────────────────────────────────────
  const citations = decodedUnits.flatMap((unit) => citationsOf(unit.unitId, unit.answer));
  const findings = [];
  for (const citation of citations) {
    const reason = uncoveredReason(catalog, citation);
    if (reason !== null) findings.push({ ...citation, reason });
  }
  const factsPrinted = material.families.reduce((sum, family) => sum + family.printed, 0);
  // WHAT THE UNION ACTUALLY ADDED, printed beside the total: `prefix` is what the same families print
  // with citations ignored, so 「the selection changed for this corpus」 is a reading, ⛔ not an inference
  // from the fact that the code changed.
  const factsPrefix = material.families.reduce((sum, family) => sum + Math.min(family.printed, TP.FACT_PRINT_LIMIT), 0);

  const payload = {
    root,
    run: reading.runId,
    state: findings.length === 0 ? "covered" : "uncovered",
    promptVersion: reading.promptVersion,
    inputHash: reading.inputHash,
    snapshotId: reading.snapshotId,
    units: planned.length,
    factsPrinted,
    factsPrefix,
    cites: citations.length,
    uncovered: findings.length,
    probeDropFact: probeDrop === null || probeDrop === "" ? null : probeDrop,
    findings,
  };
  if (json) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(`domain-history-synthesis-coverage-check  root=${root}\n`);
    process.stdout.write(`  run: ${reading.runId} (${reading.promptVersion ?? "prompt version not recorded"})\n`);
    process.stdout.write(`  snapshot: ${reading.snapshotId} — re-derived, inputHash matches the run\n`);
    process.stdout.write(`  units: ${planned.length} answered; facts printed by the global prompt: ${factsPrinted} (prefix alone: ${factsPrefix}, so the union added ${factsPrinted - factsPrefix}); citations: ${citations.length}\n`);
    if (payload.probeDropFact !== null) process.stdout.write(`  PROBE: ${payload.probeDropFact} was dropped from the selection (negative control only)\n`);
    for (const finding of findings) {
      process.stdout.write(
        `  UNCOVERED unitId=${finding.unitId} ref=${finding.ref} taskId=${finding.taskId ?? "null"} ${finding.kind === "fact" ? `factId=${finding.source}:${finding.factId}` : `heading=${JSON.stringify(finding.heading)}`} — ${finding.reason}\n`,
      );
    }
    process.stdout.write(`  ${findings.length === 0 ? "PASS" : "FAIL"} — ${findings.length} uncovered citation(s)\n`);
  }
  return findings.length === 0 ? 0 : 1;
}


if (isDirectEntrySafe("domain-history-synthesis-coverage-check")) {
  // ⛔ NOT `process.exit(main(...))`: `--json` writes a multi-KB payload through `process.stdout`,
  // which Node flushes to a PIPE asynchronously — exiting in the same tick truncates it for a
  // consumer on the far side of a shell pipe (gap-ac305-sh-census-json-pipe-exit-truncation). The
  // assignment form leaves the exit code set and lets the loop drain stdout first.
  //
  // The assignment form carries its OWN trap: a reader that closes early (`| head -2`) makes the
  // next write raise EPIPE, and an unhandled 'error' on stdout kills the process with status 1 —
  // which in THIS checker's vocabulary is its DEFINITE-FAIL 「a citation is uncovered」, not
  // 「I could not write」. Swallowing EPIPE keeps 0/1/3 meaning exactly what the header says.
  // Measured before this line: `… | head -2` ⇒ `Error: write EPIPE` + exit 1 on a CLEAN run.
  process.stdout.on("error", () => {});
  process.exitCode = main(process.argv);
}
