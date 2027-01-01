// domain-history/task-prompts.ts — the PROMPT/CORPUS half of Quay's own task/theme domain
// synthesis (GOAL-932 / AC-1104, task gap-domain-history-task-theme-synthesis).
//
// ── WHAT THIS IS ────────────────────────────────────────────────────────────────────────────────
// A LEAF that turns ONE frozen authority-aware corpus (`DomainHistorySnapshot`) plus a
// deterministic shard plan into prompt BYTES. ⛔ It reads no file, spawns no process, consults no
// model and holds no mutable state: `prompt(shard, corpus)` is a pure function of its arguments, so
// `sha256(prompt)` is a real shard-cache axis (a corpus change is a cache MISS, not a silent reuse).
//
// ── THE DOMAIN LOGIC IS ADAPTED, NOT COPIED (provenance: docs/analysis/domain-history-thsr-provenance.json) ──
// The behaviour — sort + chunk task ids into deterministic batches whose id hashes their membership;
// give each batch a frozen slice of the task material (sections with content hashes and excerpts);
// make the GLOBAL pass see the per-unit readings so cross-unit relationships can be found — is the
// pure domain shape of the THSR task-history pipeline. The EXPRESSION here is Quay's own, because the
// upstream project is AGPL-3.0-or-later while this repository is MIT: verbatim text is not
// licence-compatible, so every symbol is RE-IMPLEMENTED against Quay's contract types. See
// `docs/analysis/domain-history-thsr-provenance.json` for the per-symbol ledger and the licence
// determination (and `scripts/analysis/domain-history-task-analysis.mjs`'s VERBATIM-FREE arm, which
// fails if any upstream source line appears verbatim in these files).
//
// ── EVERY SHARD PROMPT CARRIES ITS OWN BINDING ─────────────────────────────────────────────────
// Each prompt header names (a) the codec/prompt version, (b) the shard id it answers, and (c) a
// `corpusDigest` = sha256 over EXACTLY the frozen material printed in that prompt. The reply must
// echo the digest, so an answer recorded against a DIFFERENT corpus cannot be decoded as this
// corpus's reading (the codec's `answer-corpus-drift`). The digest is not a decoration: it is the
// only thing that binds a replayed reply to the material it was produced from when the runtime's
// own `inputHash` (which folds unrelated rows) has moved.
//
// ── TASK-ONLY IS A STATED SCOPE, NOT AN ABSENCE ───────────────────────────────────────────────
// The prompt names the ONE family this analysis reads (`task`) and refuses the others in words, so a
// reply that reports `goal`/`commit`/`event`/`attempt`/`session-ref` as `evaluated-zero` is a
// NAMED codec refusal (`answer-fabricated-coverage`) rather than a reading nobody checked.

import { sha256Hex } from "../../kernel/sha256.ts";
import { isPlainRecord } from "../../kernel/plain-record.ts";
import { canonicalJson } from "./contract.ts";
import type { TemporalReading } from "./contract.ts";
import type { DomainHistorySnapshot, DomainSnapshotSection, DomainSnapshotTask } from "./snapshot.ts";
import type { AttemptFact, CommitFact, DomainFact, DomainFactsBundle, EventFact, GoalFact, SessionRefFact } from "./facts.ts";

// ── identity of this producer's bytes ──────────────────────────────────────────────────────

// v4: the synthesis prompt DECLARES the dependency-edge spelling (`->` / `→`, exactly two endpoints)
// and the basis shape states the format. The prompt bytes are a cache axis, so a reply produced
// against v3's silent format must not be read as an answer to v4's stated one.
// ── v5: THE QUANTITATIVE CLAIMS (task gap-domain-history-structured-quantitative-claims) ────────
// The answer shape now prints `counts` and `scope`, and `QUANTITATIVE_CLAIMS_RULE` is a new
// instruction line, so the BYTES move and the axis moves with them: a v4 shard was produced by a
// model that was never asked where a number belongs. ⛔ The codec version does NOT move — both fields
// are OPTIONAL, so every payload accepted under the previous codec still reads exactly as it did;
// the judge only refuses more.
// ── v6: ONE SPELLING FOR A COUNT (task gap-domain-history-counts-drop-refs) ────────────────────
// ⛔ BOTH v5 shapes moved, and for a reason that cost a paid run per facet:
//   • the `refs` list is GONE from `counts` (it made ONE field carry TWO readings — 「the family's
//     size」 and 「these records」 — and the codec now REFUSES a payload that still writes it, so a
//     shape that printed it would be teaching a spelling the judge refuses);
//   • `value` prints a BARE NUMBER (`42`), ⛔ never the quoted placeholder `"<the integer you
//     counted>"` — measured on rep-20270101T123252Z-f6f62e (105,298 tokens): the reply copied the
//     example and was refused for it (`must be a non-negative INTEGER (got "42")`).
// The rule line states both in one sentence. ⛔ The codec version still does not move: a count is
// still OPTIONAL, and every payload that was ACCEPTED under v5 (`{family, value}` with no `refs`)
// reads exactly as it did — the judge only refuses more.
export const TASK_PROMPT_VERSION = "quay-domain-history-task-prompt/v6";
export const TASK_UNIT_ANSWER_SCHEMA = "quay-domain-history-task-unit-answer/v1";
export const TASK_SYNTHESIS_ANSWER_SCHEMA = "quay-domain-history-task-synthesis/v1";
export const TASK_UNIT_SHARD_PREFIX = "task:units:";
export const TASK_SYNTHESIS_SHARD_ID = "task:synthesis";

/** How many task units ONE map shard carries. A real parameter (it bounds one prompt), ⛔ not a
 *  stand-in for 「unlimited」: a unit set that does not fit the budget is a named `plan-unbuildable`. */
export const TASK_BATCH_SIZE = 4;

/** How much of a frozen section's excerpt the prompt prints. The HASH is always over the FULL
 *  frozen excerpt; truncation is disclosed per section, so a decoder never mistakes a shortened
 *  quote for the bytes it cites. */
export const TASK_SECTION_EXCERPT_CHARS = 600;

// ── the corpus the codecs validate against ────────────────────────────────────────────────

/** One frozen section as the codec can VERIFY it: the excerpt hash is the hash of the frozen raw
 *  span, and the text is the same slice (so an excerpt cited by a reply can be re-hashed). */
export interface CorpusSection {
  slot: string | null;
  heading: string;
  state: string;
  /** The scanner's namespace-qualified canonical content hash, or null for a non-present row. */
  contentHash: string | null;
  /** sha256 of the frozen raw excerpt (`contentSpan.excerptHash`), or null when there is no span. */
  excerptHash: string | null;
  excerpt: string | null;
  start: number | null;
  end: number | null;
}

export interface CorpusTask {
  taskId: string;
  title: string;
  status: string | null;
  labels: string[];
  dependsOn: string[];
  goalAc: string | null;
  shape: string;
  shapeState: string;
  recordHash: string;
  bodyHash: string | null;
  body: string | null;
  sections: CorpusSection[];
}

/** ONE frozen fact as the corpus carries it: its identity, its bytes and a deterministic one-line
 *  reading. ⛔ The `raw` bytes are the SAME bytes an evidence span cites, so a prompt that printed a
 *  fact and a report that cites it are citing one object. */
export interface CorpusFact {
  factId: string;
  source: string;
  raw: string;
  rawHash: string;
  summary: string;
  /** The tasks this fact names (⛔ empty ⇔ it names no task — not 「names none of the selection」). */
  taskIds: string[];
}

export interface CorpusFactFamily {
  source: string;
  state: string;
  recordCount: number | null;
  omitted: number | null;
  familyDigest: string;
  observedThrough: string | null;
  facts: CorpusFact[];
  diagnostics: string[];
}

/** The frozen fact material a corpus carries (AC-1105). `null` ⇔ this corpus was frozen without a
 *  facts bundle — the task-only shape, byte-identical to the pre-AC-1105 corpus. */
export interface CorpusFacts {
  factsHash: string;
  observedThrough: string | null;
  families: CorpusFactFamily[];
  byId: Map<string, CorpusFact>;
}

export interface TaskCorpus {
  scope: string;
  /** The observation cutoff the corpus was frozen at (`null` ⇔ the freeze named none). */
  observedThrough: string | null;
  observedAt: TemporalReading;
  tasks: CorpusTask[];
  byId: Map<string, CorpusTask>;
  /** The frozen facts, when the snapshot carried a bundle. */
  facts: CorpusFacts | null;
}

function corpusSection(section: DomainSnapshotSection): CorpusSection {
  const span = section.contentSpan;
  return {
    slot: section.slot === null ? null : String(section.slot),
    heading: section.heading,
    state: section.state,
    contentHash: section.contentHash,
    excerptHash: span === null ? null : span.excerptHash,
    excerpt: span === null ? null : span.excerpt,
    start: span === null ? null : span.start,
    end: span === null ? null : span.end,
  };
}

function corpusTask(task: DomainSnapshotTask): CorpusTask {
  return {
    taskId: task.taskId,
    title: task.title.value ?? "",
    status: task.status.value,
    labels: Array.isArray(task.labels.value) ? [...task.labels.value] : [],
    dependsOn: Array.isArray(task.dependsOn.value) ? [...task.dependsOn.value] : [],
    goalAc: task.goalAc.value,
    shape: task.shape,
    shapeState: task.shapeState,
    recordHash: task.recordHash,
    bodyHash: typeof task.body?.hash === "string" ? task.body.hash : null,
    body: typeof task.body?.value === "string" ? task.body.value : null,
    sections: task.sections.map(corpusSection),
  };
}

/** How much of a free-text reading the ONE-LINE summary carries. Bounded so that one pathological
 *  assertion message cannot push a fact's reading past the block that prints it (and past the
 *  prompt's budget) — the fact's own `raw` bytes stay the authority for the whole value. */
const READING_CHARS = 160;

/** ONE optional scalar reading, printed **only when the record states it**.
 *
 *  ⛔ A missing value prints NOTHING — never `key=`, `key=null` or `key=unknown`. Each of those
 *  three turns 「the record does not say」 into a token a reply can quote back as if it had read a
 *  value, which is the same defect as inventing one (硬规则 3/3b). A field that is ABSENT from the
 *  printed line is the honest spelling of 「the record does not state this」.
 *
 *  Strings are quoted (and clipped to {@link READING_CHARS}) so the key/value boundary survives a
 *  free-text value with spaces — the shipped failure reasons are whole sentences, and an unquoted
 *  one would let a reader attribute half of the reason to the next key. */
function reading(key: string, value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean") return ` ${key}=${String(value)}`;
  const text = value.trim();
  if (text === "") return "";
  return ` ${key}=${JSON.stringify(text.length > READING_CHARS ? `${text.slice(0, READING_CHARS)}…` : text)}`;
}

/** A deterministic ONE-LINE reading of a fact. The summary is what a prompt prints beside the
 *  fact's bytes; it is derived (⛔ never authored by a model) and holds no field the fact does not
 *  carry. The four statuses an attempt record conflates elsewhere are printed under their OWN names:
 *  `process=` (the process attempt), `fanIn=` (the mechanical fan-in), `task=` (the task's own
 *  status, when the fact links one) and `goal=` — so a reader cannot collapse them. */
export function factSummaryOf(fact: DomainFact): string {
  switch (fact.source) {
    case "goal": {
      const goal = fact as GoalFact;
      const links = goal.taskLinks.length > 0 ? ` tasks=${goal.taskLinks.map((link) => link.taskId).join(",")}` : "";
      return `${goal.factId} [${goal.recordKind}] status=${goal.status ?? "unknown"}${goal.parentGoal ? ` under=${goal.parentGoal}` : ""}${links}`;
    }
    case "commit": {
      const commit = fact as CommitFact;
      const links = commit.links.length > 0
        ? ` links=${commit.links.map((link) => `${link.targetKind}:${link.targetId}(${link.basis})`).join(",")}`
        : " links=none";
      return `${commit.sha.slice(0, 12)} ${commit.subject}${links} committer=${commit.committedAt ?? "unknown"}`;
    }
    case "event": {
      const event = fact as EventFact;
      // The two carriers are printed under their OWN names: a lifecycle transition is not a gate
      // verdict, and collapsing them would let a status write read as an acceptance (or the reverse).
      const bound = event.association.basis === "direct-task"
        ? ""
        : ` via ${event.association.basis} ${event.association.chain.join("→")} tasks=${event.association.taskIds.join(",")}`;
      if (event.carrier === "task-status-events") {
        return `lifecycle ${event.from ?? "unknown"}→${event.to ?? "unknown"} on ${event.association.targetId} kind=${event.kind ?? "unknown"} at ${event.at ?? "unknown"} source=${event.recordSource}${event.inferred ? "(inferred)" : ""}${bound}${event.reason ? ` reason=${event.reason.slice(0, 120)}` : ""}`;
      }
      return `gate ${event.gate ?? "unknown"}=${event.verdict ?? "unknown"} on ${event.association.targetId}${bound} at ${event.at ?? "unknown"}${event.reason ? ` reason=${event.reason.slice(0, 120)}` : ""}`;
    }
    case "attempt": {
      const attempt = fact as AttemptFact;
      // ── WHY IT ENDED THAT WAY IS PART OF THE READING ────────────────────────────────────────────
      // The `raw` bytes printed beside this line are the frozen attempt ROW. That row states
      // `processFinalState` / `fanInOutcome` and ⛔ NOT why — so a projection that stopped at the
      // state left 「an attempt ended `exited-not-landed`」 with no answer to 「and?」. The measured
      // damage (quay-cohort `rep-20261231T172824Z-8b1ed5`, re-review): a reviewer read the printed
      // block, saw no reason, and reported 「the frozen attempt rows carry no failure reason」 about
      // rows that DO carry one (`process.failureReason`, `fanIn.reason`). An absence of the
      // PROJECTION was read as an absence of the FACT (硬规则 3/3b).
      //
      // Each reason is printed ONLY where the record states it (`reading()` — ⛔ never `reason=""`),
      // and the sibling scalars the same `raw` drops for the same reason are printed on the same
      // rule: they answer the two questions a reader actually asks of an attempt — 「how did the
      // process end」 (`exit` / `signal` / `timedOut`) and 「what did the fan-in do instead」
      // (`fanInStep` / `landed`). ⛔ Bounded by construction: every one of them is ONE scalar, and
      // the log PATHS (`fanIn.suiteLog` / `fanIn.fanInLog`) are deliberately NOT printed — a path
      // is a locator whose bytes nobody can read from the prompt, so printing one would invite
      // 「the log says …」 about material this projection never carried.
      return `${attempt.factId} task=${attempt.taskId ?? "unknown"} run=${attempt.runId ?? "none"} process=${attempt.process.finalState ?? "unknown"}${reading("exit", attempt.process.exitCode)}${reading("signal", attempt.process.signal)}${attempt.process.timedOut === true ? " timedOut=true" : ""}${reading("processReason", attempt.process.failureReason)} fanIn=${attempt.fanIn.outcome ?? "none"}${reading("fanInStep", attempt.fanIn.step)}${reading("fanInReason", attempt.fanIn.reason)}${reading("landed", attempt.fanIn.landedSha)} dispatched=${attempt.times.dispatchedAt ?? "unknown"} exited=${attempt.times.processExitedAt ?? "unknown"} endedAtBasis=${attempt.endedAtBasis}`;
    }
    case "session-ref": {
      const ref = fact as SessionRefFact;
      return `${ref.factId} (opaque scope-qualified session reference; no content is read)`;
    }
  }
}

function factTaskIds(fact: DomainFact): string[] {
  switch (fact.source) {
    case "goal":
      return (fact as GoalFact).taskLinks.map((link) => link.taskId);
    case "commit":
      return (fact as CommitFact).links.filter((link) => link.targetKind === "task").map((link) => link.targetId);
    case "event":
      // EVERY task the association names — a gate event on a linked CRITERION belongs to all the
      // frozen tasks whose `goal_ac` names that criterion, not to one arbitrarily chosen one.
      return [ ...(fact as EventFact).association.taskIds ];
    case "attempt": {
      const taskId = (fact as AttemptFact).taskId;
      return taskId === null ? [] : [taskId];
    }
    case "session-ref":
      return [];
  }
}

/** Project a frozen bundle into the corpus's fact material. ONE projection: the prompts and the
 *  codecs both read `TaskCorpus.facts`, so the bytes a model saw and the bytes a decoder accepted
 *  cannot be two different corpora (硬规则 5b). */
export function corpusFactsOf(bundle: DomainFactsBundle | null | undefined): CorpusFacts | null {
  if (!bundle || !Array.isArray(bundle.families)) return null;
  const families: CorpusFactFamily[] = bundle.families.map((family) => {
    const facts: CorpusFact[] = family.items.map((item) => ({
      factId: item.factId,
      source: item.source,
      raw: item.raw,
      rawHash: item.rawHash,
      summary: factSummaryOf(item),
      taskIds: factTaskIds(item),
    }));
    return {
      source: family.source,
      state: family.state,
      recordCount: family.recordCount,
      omitted: family.omitted,
      familyDigest: family.familyDigest,
      observedThrough: family.observedThrough,
      facts,
      diagnostics: [...family.diagnostics],
    };
  });
  const byId = new Map<string, CorpusFact>();
  for (const family of families) for (const fact of family.facts) byId.set(`${family.source}:${fact.factId}`, fact);
  return { factsHash: bundle.factsHash, observedThrough: bundle.observedThrough ?? null, families, byId };
}

/** Project the FROZEN snapshot into the corpus the prompt prints and the codec verifies. Two
 *  readers, ONE projection — a prompt built from a second projection would make the bytes the
 *  model saw and the bytes the codec accepted two different corpora. */
export function buildTaskCorpus(snapshot: DomainHistorySnapshot, observedAt: TemporalReading): TaskCorpus {
  const tasks = (Array.isArray(snapshot.tasks) ? snapshot.tasks : []).map(corpusTask);
  const byId = new Map<string, CorpusTask>();
  for (const task of tasks) byId.set(task.taskId, task);
  return {
    scope: snapshot.manifest.workspaceScope,
    observedThrough: typeof snapshot.frozenAt === "string" ? snapshot.frozenAt : null,
    observedAt,
    tasks,
    byId,
    facts: corpusFactsOf(snapshot.facts ?? null),
  };
}

// ── the fact material ONE prompt prints (and the digest that binds it) ────────────────────

/** How many facts of one family ONE prompt prints. A REAL bound: `printed` and `total` are both
 *  printed beside it, so a shortened list can never be read as the family's size. */
export const FACT_PRINT_LIMIT = 24;

export interface PromptFact {
  factId: string;
  source: string;
  summary: string;
  raw: string;
  rawHash: string;
  taskIds: string[];
}

export interface PromptFactFamily {
  source: string;
  state: string;
  recordCount: number | null;
  omitted: number | null;
  familyDigest: string;
  /** How many of this family's facts the CORPUS holds. */
  total: number;
  /** How many of them THIS prompt prints (⇔ `printed.length`). */
  printed: number;
  facts: PromptFact[];
}

export interface PromptFacts {
  schema: "quay-domain-history-task-facts/v1";
  factsHash: string;
  observedThrough: string | null;
  families: PromptFactFamily[];
}

/** WHICH of a family's (already selected + factId-sorted) facts ONE prompt PRINTS.
 *
 *  ── THE DEFECT THIS UNION REPLACES (task
 *     gap-domain-history-synthesis-catalog-must-cover-unit-citations) ───────────────────────────
 *  The selection used to be `selected.slice(0, FACT_PRINT_LIMIT)` — a prefix, per family, of a
 *  `selected` that the GLOBAL pass filled with EVERY fact. So the synthesis prompt always hit the
 *  cap and printed a PREFIX, while a unit prompt (which selects far fewer) printed its whole slice.
 *  A unit could therefore legitimately cite a fact the global prompt bound NO token for, and
 *  「carry the unit's relation unchanged」 became impossible to satisfy: measured on
 *  `rep-20261231T145156Z-881bb1` (compact, v9), the global prompt BUILD refused
 *  `answer-unit-evidence-unprintable` for the `event` fact `lifecycle-457a3a…` (ordinal 47 of 114,
 *  i.e. a fact the prefix kept off the page).
 *
 *  ⇒ the selection is now the family's first `FACT_PRINT_LIMIT` **UNION every fact a UNIT answer
 *  actually cites**, re-sorted by `factId` so the order stays deterministic. ⛔ The cap is NOT
 *  raised: `FACT_PRINT_LIMIT` is shared with the UNIT prompts (`promptFactsOf` is the ONE builder),
 *  so raising it would move every unit prompt's bytes for a defect that has nothing to do with the
 *  cap's size. ⛔ And the union is bounded by what the units actually CITED — never 「every fact that
 *  names a task」, which would print whole families.
 *
 *  `cited === null` ⇔ the caller asked for the plain prefix (the UNIT prompts, unchanged). */
function printedSelectionOf(selected: readonly CorpusFact[], cited: ReadonlySet<string> | null, source: string): CorpusFact[] {
  const kept = selected.slice(0, FACT_PRINT_LIMIT);
  if (cited === null) return kept;
  // Only the OVERFLOW can be added: a cited fact inside the prefix is already printed, and
  // de-duplicating by identity keeps a fact from appearing twice when it is both.
  const overflow = selected.slice(FACT_PRINT_LIMIT).filter((fact) => cited.has(`${source}:${fact.factId}`));
  if (overflow.length === 0) return kept;
  return kept.concat(overflow).sort((a, b) => (a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0));
}

/** The `source:factId` key of every FACT a unit ANSWER cites.
 *
 *  Read BY POSITION (硬规则 2): a decoded answer's evidence is the `{locator, spans}` object the
 *  shipping codec builds (`evidenceRefOfSection` / `evidenceRefOfFact`), and nothing else in a
 *  decoded answer has that shape — a summary or a note that MENTIONS a fact id is not a citation.
 *  `source === "task"` is a SECTION locator (bound by the catalog's task rows), so it contributes no
 *  fact key. An `answer` of `null` (a unit that has not been answered yet) cites nothing — ⛔ it is
 *  never read as 「an empty answer」 that would make the union empty on its behalf. */
export function citedFactKeysOf(units: ReadonlyArray<SynthesisUnitInput> | null | undefined): Set<string> {
  const keys = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
      return;
    }
    if (!isPlainRecord(value)) return;
    if (isPlainRecord(value.locator) && Array.isArray(value.spans)) {
      const source = typeof value.locator.source === "string" ? value.locator.source : null;
      const ref = typeof value.locator.ref === "string" ? value.locator.ref : null;
      if (source !== null && source !== "task" && ref !== null) keys.add(`${source}:${ref}`);
      // ⛔ No descent into the evidence object itself: a span carries hashes, never citations.
      return;
    }
    for (const entry of Object.values(value)) walk(entry);
  };
  for (const unit of units ?? []) walk(unit?.answer ?? null);
  return keys;
}

function promptFactsOf(facts: CorpusFacts | null, select: (fact: CorpusFact) => boolean, cited?: ReadonlySet<string>): PromptFacts | null {
  if (facts === null) return null;
  return {
    schema: "quay-domain-history-task-facts/v1",
    factsHash: facts.factsHash,
    observedThrough: facts.observedThrough,
    families: facts.families.map((family) => {
      const selected = family.facts
        .filter(select)
        .slice()
        .sort((a, b) => (a.factId < b.factId ? -1 : a.factId > b.factId ? 1 : 0));
      const printed = printedSelectionOf(selected, cited === undefined ? null : cited, family.source).map((fact) => ({
        factId: fact.factId,
        source: fact.source,
        summary: fact.summary,
        raw: fact.raw,
        rawHash: fact.rawHash,
        taskIds: [...fact.taskIds],
      }));
      return {
        source: family.source,
        state: family.state,
        recordCount: family.recordCount,
        omitted: family.omitted,
        familyDigest: family.familyDigest,
        // ⚠️ `total` is the family's OWN size, ⛔ not the filtered subset's: a unit prompt that
        // printed 2 of 60 facts still says 60, so 「读了一页」 never renders as 「只有两条」.
        total: family.facts.length,
        printed: printed.length,
        facts: printed,
      };
    }),
  };
}

/** The fact material a UNIT prompt prints: the facts that name one of the unit's tasks. The family
 *  ROSTER (source/state/count/digest) is printed for EVERY family, so an empty unit slice is
 *  visibly 「this unit has no linked fact」 and never 「this family does not exist」. */
export function unitFactMaterial(corpus: TaskCorpus, taskIds: readonly string[]): PromptFacts | null {
  const inUnit = new Set(taskIds);
  return promptFactsOf(corpus.facts, (fact) => fact.taskIds.some((id) => inUnit.has(id)));
}

/** The fact material the GLOBAL prompt prints: every family, its whole (bounded-print) content —
 *  the synthesis judges cross-task relationships, so a task-scoped view would hide them.
 *
 *  `units` is the reduce's OWN INPUT and the selection DEPENDS on it: a fact a unit already cited is
 *  printed even when the family's `FACT_PRINT_LIMIT` prefix would not reach it (see
 *  {@link printedSelectionOf} — without it 「carry the unit's relation unchanged」 is unsatisfiable).
 *  ⛔ The parameter is REQUIRED so a caller cannot omit it and silently get the prefix-only material,
 *  which is the drift the catalog and the printed block would then share while the answer cites a
 *  fact neither of them bound. */
export function synthesisFactMaterial(corpus: TaskCorpus, units: ReadonlyArray<SynthesisUnitInput>): PromptFacts | null {
  return promptFactsOf(corpus.facts, () => true, citedFactKeysOf(units ?? []));
}

// ── the plan: deterministic batches + one global pass ─────────────────────────────────────

export interface TaskUnit {
  unitId: string;
  shardId: string;
  taskIds: string[];
}

export interface TaskShardPlan {
  units: TaskUnit[];
  /** The ids of every unit, in plan order — what the global pass must account for. */
  unitIds: string[];
  taskIds: string[];
}

/** Chunk the SORTED task ids and name each unit by a hash of its membership: the same corpus plans
 *  the same units, and a re-ordered caller cannot shift a recording onto another batch. */
export function planTaskUnits(taskIds: readonly string[], batchSize: number = TASK_BATCH_SIZE): TaskUnit[] {
  const size = Number.isInteger(batchSize) && batchSize > 0 ? batchSize : TASK_BATCH_SIZE;
  const ordered = [...new Set(taskIds.map((id) => String(id)))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const units: TaskUnit[] = [];
  let start = 0;
  while (start < ordered.length) {
    const members = ordered.slice(start, start + size);
    const unitId = `u${String(units.length).padStart(3, "0")}-${sha256Hex(members.join("\n")).slice(0, 12)}`;
    units.push({ unitId, shardId: `${TASK_UNIT_SHARD_PREFIX}${unitId}`, taskIds: members });
    start += size;
  }
  return units;
}

/** The unit a shard id names, or `null` when the shard is not a unit shard. */
export function unitIdOfShard(shardId: string): string | null {
  return typeof shardId === "string" && shardId.startsWith(TASK_UNIT_SHARD_PREFIX)
    ? shardId.slice(TASK_UNIT_SHARD_PREFIX.length)
    : null;
}

// ── the frozen material a prompt prints (and the digest that binds it) ───────────────────

interface PromptSection {
  slot: string | null;
  heading: string;
  state: string;
  contentHash: string | null;
  excerptHash: string | null;
  chars: number;
  excerpt: string;
  excerptTruncated: boolean;
}

interface PromptTask {
  taskId: string;
  title: string;
  status: string | null;
  labels: string[];
  dependsOn: string[];
  goalAc: string | null;
  shape: string;
  recordHash: string;
  bodyHash: string | null;
  sections: PromptSection[];
}

function promptSection(section: CorpusSection): PromptSection {
  const excerpt = section.excerpt ?? "";
  const truncated = excerpt.length > TASK_SECTION_EXCERPT_CHARS;
  return {
    slot: section.slot,
    heading: section.heading,
    state: section.state,
    contentHash: section.contentHash,
    excerptHash: section.excerptHash,
    chars: excerpt.length,
    excerpt: truncated ? excerpt.slice(0, TASK_SECTION_EXCERPT_CHARS) : excerpt,
    excerptTruncated: truncated,
  };
}

/** The material ONE prompt prints for ONE task. A task the corpus does not carry is refused by the
 *  caller (a prompt that silently printed nothing would ask the model to read an absent unit). */
export function promptTaskOf(task: CorpusTask): PromptTask {
  return {
    taskId: task.taskId,
    title: task.title,
    status: task.status,
    labels: [...task.labels],
    dependsOn: [...task.dependsOn],
    goalAc: task.goalAc,
    shape: task.shape,
    recordHash: task.recordHash,
    bodyHash: task.bodyHash,
    sections: task.sections.map(promptSection),
  };
}

/** The unit reading AS THE PROMPT PRINTS IT: every evidence locator's `workspaceScope` dropped.
 *  The scope is stated ONCE in the header (`workspaceScope`), and repeating it inside every citation
 *  would make the prompt bytes — and therefore the binding digest — a fact about WHICH DIRECTORY the
 *  run happened in. A recording is a reading of the corpus, not of a path, so the material a reduce
 *  is asked about (and bound to) is scope-free. */
function withoutLocatorScope(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutLocatorScope);
  if (!isPlainRecord(node)) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "locator" && isPlainRecord(value)) {
      const locator: Record<string, unknown> = {};
      for (const [locatorKey, locatorValue] of Object.entries(value)) {
        if (locatorKey === "workspaceScope") continue;
        locator[locatorKey] = locatorValue;
      }
      out.locator = locator;
      continue;
    }
    out[key] = withoutLocatorScope(value);
  }
  return out;
}

/** The digest that binds a reply to the material printed beside it. `withExcerpts` distinguishes
 *  the map prompt (full sections) from the global prompt (digested sections) — the two are different
 *  bytes, so they are different bindings.
 *
 *  `units` is the MAP material the global prompt prints: a REDUCE answer is a reading OF ITS MAP
 *  OUTPUTS, so the binding must cover them. Without it a synthesis recorded against one set of unit
 *  readings decoded against another whose relation notes/evidence differ — the reduce's input was
 *  the one thing the binding left out. */
export function corpusDigestOf(
  tasks: ReadonlyArray<PromptTask>,
  withExcerpts: boolean,
  units?: ReadonlyArray<SynthesisUnitInput>,
  facts?: PromptFacts | null,
): string {
  const material = [...tasks]
    .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0))
    .map((task) => ({
      taskId: task.taskId,
      status: task.status,
      labels: task.labels,
      dependsOn: task.dependsOn,
      goalAc: task.goalAc,
      shape: task.shape,
      recordHash: task.recordHash,
      bodyHash: task.bodyHash,
      sections: task.sections.map((section) => ({
        heading: section.heading,
        slot: section.slot,
        state: section.state,
        contentHash: section.contentHash,
        excerptHash: section.excerptHash,
        ...(withExcerpts ? { chars: section.chars } : {}),
      })),
    }));
  const digestMaterial = {
    schema: "quay-domain-history-task-corpus/v1",
    material,
    ...(units === undefined
      ? {}
      : {
          units: [...units]
            .slice()
            .sort((a, b) => (a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0))
            .map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: unit.answer === null || unit.answer === undefined ? null : withoutLocatorScope(unit.answer) })),
        }),
    // ── THE FACTS THE PROMPT PRINTED (AC-1105) ────────────────────────────────────────────
    // A shard's input is its tasks PLUS the frozen factual material printed beside them. Leaving
    // the facts out of the binding let a reply recorded against a corpus WITH commits/goals/attempts
    // decode against one WITHOUT them — the facts would then be 「attached to a manifest」 rather
    // than part of what the model read. ⛔ Omitted (not `null`) when the corpus carries no facts, so
    // every pre-AC-1105 recording still re-derives its digest byte-for-byte.
    ...(facts
      ? {
          facts: {
            schema: facts.schema,
            factsHash: facts.factsHash,
            observedThrough: facts.observedThrough,
            families: [...facts.families]
              .sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0))
              .map((family) => ({
                source: family.source,
                state: family.state,
                recordCount: family.recordCount,
                omitted: family.omitted,
                familyDigest: family.familyDigest,
                total: family.total,
                printed: family.printed,
                facts: family.facts.map((fact) => [fact.factId, fact.rawHash]),
              })),
          },
        }
      : {}),
  };
  return sha256Hex(canonicalJson(digestMaterial));
}

// ── the prompts ───────────────────────────────────────────────────────────────────────────

/** The scope sentence is DERIVED from the corpus (⛔ not a constant): a prompt that kept saying
 *  「one family」 over a corpus carrying five would make the boundary prose contradict the material
 *  printed under it. Every family the corpus does NOT carry is still refused in words. */
function scopeStatement(corpus: TaskCorpus): string {
  const collected = ["task"];
  if (corpus.facts) {
    for (const family of corpus.facts.families) {
      if (family.state === "evaluated-zero" || family.state === "evaluated-nonzero" || family.state === "truncated") collected.push(family.source);
    }
  }
  const missing = ["goal", "commit", "event", "attempt", "session-ref"].filter((source) => !collected.includes(source));
  return [
    `SCOPE: this analysis reads ${collected.length} source family/families — ${collected.map((source) => `\`${source}\``).join(", ")} (the frozen material printed below).`,
    missing.length > 0
      ? `${missing.map((source) => `\`${source}\``).join(", ")} ${missing.length === 1 ? "is" : "are"} NOT collected for this run: do not report any of them as evaluated, evaluated-zero, or empty — an uncollected family has NO count at all.`
      : "Every contract source family is collected for this run; each family's state and EXACT recordCount are printed in the FACT FAMILIES block (a family reading `absent` / `unsupported` / `read-failed` still has NO count — do not report one).",
  ].join(" ");
}

/** What the facts block is FOR, printed only when one is present. It states the separation the
 *  cohort exists to keep: a commit or an attempt is NOT an acceptance, and a goal's own status is
 *  not the task's. */
const FACT_INSTRUCTION_UNIT = [
  "The FACT FAMILIES block is FROZEN MECHANICAL EVIDENCE, not interpretation: each entry prints its own family, its state, the family's EXACT recordCount and its one-line reading. Use it to say what the material shows — never re-count it.",
  "A commit's message mention of a task is NOT a verified implementation, and no commit or fan-in result proves that any acceptance criterion passed.",
  "A worker attempt carries FOUR separate readings — `process=` (the process exit), `fanIn=` (the mechanical fan-in), the task's own status and the goal's own status. Never report one as another.",
];

const FACT_INSTRUCTION_SYNTHESIS = [
  "The FACT FAMILIES block carries the whole frozen factual material of this analysis (goals/criteria and their task links, real git commit objects, gate events, worker attempts and opaque session references). Your synthesis must be consistent with it: a relation you record may use a fact's `factId` as an endpoint, and a fact's state is never re-counted.",
  "A task reading `done` does NOT establish that its goal was achieved, and an `achieved` goal record does not establish that its acceptance criteria passed. Keep the two separate in everything you write.",
  "A commit/fan-in outcome is a PROCESS reading, not acceptance evidence; ⛔ do not describe any fact as proof that acceptance passed.",
];

/** ── THE ONE SENTENCE THAT MOVES A NUMBER OUT OF PROSE (task
 *     gap-domain-history-structured-quantitative-claims) ──────────────────────────────────────
 *  The 2027-01-01 re-review's surviving adverse claims were numbers and unit memberships written in
 *  free text (`两次` against one record; `五个` followed by six names; `两个在本 unit 之外` when zero
 *  were). Nothing could refuse them because nothing READ them: prose is, by construction, the
 *  material the codec does not judge. So the contract states where those two readings belong, and
 *  `counts`/`scope` are checked against frozen material (see `quantitativeCountProblem` /
 *  `unitScopeProblem` in the codec). ⛔ This does not ask prose to become perfect — it removes the
 *  number and the membership from prose entirely, which is a smaller ask and a checkable one.
 *  Lives HERE (not in the compact contract) so both contracts state the SAME rule and a reply cannot
 *  be judged against wording only one of them printed. */
export const QUANTITATIVE_CLAIMS_RULE =
  "NUMBERS AND UNIT MEMBERSHIP GO IN `counts` AND `scope`, ⛔ never in a sentence. Every count you state — a family's size, how many attempts ended a certain way, how many files or tasks carry something — is one `counts` entry. ⛔ A count has exactly ONE spelling: `{\"family\": <the family>, \"value\": <an integer>}`, a FAMILY TOTAL checked against the frozen `recordCount` printed for that family. ⛔ Never add `refs`, never list the records you counted and never write the number as a string: a count is the size of the family, nothing else. Every statement about whether a task sits inside or outside this unit is one `scope` entry, `{\"subject\": <task id>, \"inUnit\": <true|false>}`. A number or membership written in `note`/`summary`/`question`/`interpretation` is an assertion nothing can check; ⛔ do not write it there. Omit both arrays entirely if you assert neither — an empty array says 「I counted zero」.";

const SHARED_RULES = [
  "Answer with ONE JSON object and nothing else (no prose, no code fence).",
  "Cite ONLY task ids and section headings that appear in the material below; copy each section's excerptHash verbatim.",
  "Domain structure belongs in the named fields (theme, member, relation, development, openItem). Do NOT encode structure in a `claims` array or in a free-text claim string.",
  "A theme's members keep the ORIGINAL label sets they carry in the frozen rows: a many-label member is not reduced to one label.",
  "Theme similarity alone does NOT merge two subjects: every member must be listed under the theme the reply means, with the labels that put it there.",
  "A relation between two units needs at least TWO evidence references, one on each side.",
  "Fields that do not apply are null (never \"\"), and a reading you did not make is null — never 0.",
];

export interface TaskUnitPromptInput {
  unit: TaskUnit;
  corpus: TaskCorpus;
  /** The report's analysis/input address (carried so a recording names the run it answered). */
  inputHash: string;
}

/** The MAP prompt: one unit's frozen task material, in full-ish (sections with hashes + excerpts). */
export function taskUnitPrompt(input: TaskUnitPromptInput): string {
  const tasks = input.unit.taskIds
    .map((taskId) => input.corpus.byId.get(taskId))
    .filter((task): task is CorpusTask => task !== undefined)
    .map(promptTaskOf);
  const facts = unitFactMaterial(input.corpus, input.unit.taskIds);
  const header = {
    prompt: TASK_PROMPT_VERSION,
    pass: "task-units",
    answerSchema: TASK_UNIT_ANSWER_SCHEMA,
    shardId: input.unit.shardId,
    unitId: input.unit.unitId,
    inputHash: input.inputHash,
    workspaceScope: input.corpus.scope,
    corpusDigest: corpusDigestOf(tasks, true, undefined, facts),
    unitTaskIds: [...input.unit.taskIds],
    tasks,
    ...(facts ? { facts } : {}),
  };
  const answer = {
    schema: TASK_UNIT_ANSWER_SCHEMA,
    shardId: input.unit.shardId,
    unitId: input.unit.unitId,
    corpusDigest: "<echo the corpusDigest above verbatim>",
    tasks: [{
      taskId: "<one entry per task printed above>",
      themeKeys: ["<stable key of a theme this task belongs to>"],
      claimedStatus: "<the status you read, or null>",
      development: {
        expectation: "<what the frozen material expects of this task>",
        interpretation: "<what the material shows about it>",
        currentBoundary: "<where the record stops>",
        evidence: [{ taskId: "<id>", section: "<heading>", excerptHash: "<that section's excerptHash>" }],
      },
      openItems: [{
        kind: "<the source's own kind, e.g. unfinished-task / needs-human-verification / documentation-gap>",
        question: "<the question this item raises>",
        reason: "<why it is open, or null>",
        category: "<a grouping label, or null>",
        status: "<the source's own status word, or null>",
        evidence: [{ taskId: "<id>", section: "<heading>", excerptHash: "<that section's excerptHash>" }],
      }],
    }],
    relations: [{
      kind: "<the ORIGINAL kind, e.g. depends_on / precedes / complements>",
      direction: "forward | reverse | bidirectional | undirected",
      from: "<taskId>",
      to: "<taskId>",
      labels: ["<source labels on the relation, may be empty>"],
      note: "<what this relation means in your reading>",
      evidence: [{ taskId: "<id>", section: "<heading>", excerptHash: "<that section's excerptHash>" }],
    }],
    // ── THE TWO STRUCTURED QUANTITATIVE FAMILIES (task
    //    gap-domain-history-structured-quantitative-claims) ──────────────────────────────────────
    // ⛔ ONE spelling per count (task gap-domain-history-counts-drop-refs): `{family, value}` and
    // nothing else. The number is a FAMILY TOTAL, checked against the frozen `recordCount` printed in
    // FACT FAMILIES, so it is a BARE JSON number — `42`, ⛔ never `"<the integer you counted>"`, because
    // a reply that copies a QUOTED placeholder is refused for obeying the example.
    counts: [{ family: "<a fact family printed in FACT FAMILIES, or `task`>", value: 42 }],
    scope: [{ subject: "<taskId>", inUnit: "<true if it is one of this unit's tasks, else false>" }],
  };
  return [
    JSON.stringify(header, null, 2),
    "",
    "INSTRUCTIONS",
    scopeStatement(input.corpus),
    ...SHARED_RULES.map((rule) => `- ${rule}`),
    ...(facts ? FACT_INSTRUCTION_UNIT : []),
    "- One `tasks` entry per task printed above — no more, no fewer.",
    "- Every `relations` entry must name two DIFFERENT tasks from this unit.",
    QUANTITATIVE_CLAIMS_RULE,
    "",
    "ANSWER SHAPE (a description, not a schema; the codec is the authority):",
    JSON.stringify(answer, null, 2),
    "",
  ].join("\n");
}

export interface SynthesisUnitInput {
  unitId: string;
  taskIds: readonly string[];
  /** The DECODED map answer for this unit — the reduce's own input. `null` ⇔ the unit has not been
   *  answered yet (a plan-time estimate), which is NOT the same as an empty answer. */
  answer: unknown;
}

export interface TaskSynthesisPromptInput {
  corpus: TaskCorpus;
  inputHash: string;
  /** The unit readings this global pass reduces. A prompt built from the unit IDS alone asks the
   *  model to synthesise material it was never shown — so the decoded answers travel here. */
  units: ReadonlyArray<SynthesisUnitInput>;
}

/** The GLOBAL prompt: the whole corpus DIGESTED (no section excerpts — the global pass judges
 *  relationships, it does not re-read prose) PLUS the decoded unit readings it is supposed to
 *  reduce, so the synthesis can see the relations/notes/theme keys each unit already recorded. */
export function taskSynthesisPrompt(input: TaskSynthesisPromptInput): string {
  const tasks = input.corpus.tasks.map(promptTaskOf);
  const digested = tasks
    .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0))
    .map((task) => ({
      taskId: task.taskId,
      status: task.status,
      labels: task.labels,
      dependsOn: task.dependsOn,
      goalAc: task.goalAc,
      shape: task.shape,
      recordHash: task.recordHash,
      sections: task.sections.map((section) => ({
        slot: section.slot,
        heading: section.heading,
        state: section.state,
        contentHash: section.contentHash,
        excerptHash: section.excerptHash,
      })),
    }));
  const units = [...input.units]
    .slice()
    .sort((a, b) => (a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0))
    .map((unit) => ({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: unit.answer === null || unit.answer === undefined ? null : withoutLocatorScope(unit.answer) }));
  // ── WHY THIS (legacy) CONTRACT PASSES NO UNITS (task
  //    gap-domain-history-synthesis-catalog-must-cover-unit-citations) ────────────────────────────
  // The union that the compact contract needs exists because a compact citation is a TOKEN the prompt
  // printed: a citation whose token was never printed cannot be written at all. This contract has no
  // catalog — its evidence is TRANSCRIBED (`{taskId, section, excerptHash}` / a fact ref) and verified
  // against the CORPUS, not against what was printed — so a unit citation here is expressible whether
  // or not its fact was printed, and there is no coverage obligation to satisfy. Widening this prompt
  // would move every stored v4 recording's `corpusDigest` (measured: the union adds 10 facts on the
  // quay cohort and 4 on wesep-js) for a defect this contract does not have.
  const facts = synthesisFactMaterial(input.corpus, []);
  const header = {
    prompt: TASK_PROMPT_VERSION,
    pass: "task-synthesis",
    answerSchema: TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TASK_SYNTHESIS_SHARD_ID,
    inputHash: input.inputHash,
    workspaceScope: input.corpus.scope,
    corpusDigest: corpusDigestOf(tasks, false, units, facts),
    units,
    tasks: digested,
    ...(facts ? { facts } : {}),
  };
  const answer = {
    schema: TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TASK_SYNTHESIS_SHARD_ID,
    corpusDigest: "<echo the corpusDigest above verbatim>",
    themes: [{
      key: "<stable theme key>",
      title: "<the theme's name>",
      summary: "<one or two sentences>",
      labels: ["<the cluster's labels; each must appear on at least one member>"],
      members: [{ taskId: "<id>", labels: ["<that member's ORIGINAL labels for this theme>"] }],
      basis: { kind: "label | dependency-edge | none", value: "<a label, or an edge written \"from->to\" / \"from→to\", or null>" },
      evidence: [{ taskId: "<id>", section: "<heading>", excerptHash: "<that section's excerptHash>" }],
    }],
    relations: [{
      kind: "<the ORIGINAL kind>",
      direction: "forward | reverse | bidirectional | undirected",
      from: "<taskId>",
      to: "<taskId>",
      labels: ["<source labels on the relation, may be empty>"],
      note: "<what this relation means in your reading>",
      evidence: [{ taskId: "<id>", section: "<heading>", excerptHash: "<that section's excerptHash>" }],
    }],
    // The SAME two structured families the map pass answers with, carried through the reduce. A count
    // or a membership stated in a `summary` is prose nothing can check (task
    // gap-domain-history-structured-quantitative-claims). ⛔ A count is a FAMILY TOTAL `{family,
    // value}` — a bare number, no `refs`, no quoted placeholder (task
    // gap-domain-history-counts-drop-refs).
    counts: [{ family: "<a fact family printed in FACT FAMILIES, or `task`>", value: 42 }],
    scope: [{ subject: "<taskId>", inUnit: "<true if it sits in one of the units listed above, else false>" }],
  };
  return [
    JSON.stringify(header, null, 2),
    "",
    "INSTRUCTIONS",
    scopeStatement(input.corpus),
    ...SHARED_RULES.map((rule) => `- ${rule}`),
    ...(facts ? FACT_INSTRUCTION_SYNTHESIS : []),
    QUANTITATIVE_CLAIMS_RULE,
    "- This is the GLOBAL pass over the units listed above: a relation whose two endpoints sit in DIFFERENT units is exactly what this pass exists to record.",
    "- Every relation a unit pass recorded must be carried here UNCHANGED — same kind, direction, from, to, note and evidence references. The global pass REDUCES the units, it does not rewrite or drop their readings; a re-worded note is a different claim and is refused by name.",
    "- Each theme names at least one label, and each of its members lists the frozen labels that put it there.",
    "- If you group a theme by a label or a dependency edge, say so in `basis`; a theme grouped by nothing says `{\"kind\":\"none\",\"value\":null}`.",
    // THE DECLARED EDGE SPELLING — stated here so the reply is not judged on a format the prompt never
    // gave (Q8: the product refused a `A → B` basis by blaming the corpus; the prompt printed edges
    // with `→` and named no spelling at all). Two declared forms, exactly two endpoints, one arrow.
    "- A `dependency-edge` basis names ONE frozen edge, exactly two non-empty task ids joined by ONE arrow: either ASCII `->` or the Unicode right arrow `→` (e.g. `gap-a->gap-b` or `gap-a → gap-b`). Any other spelling is refused as a format error; an edge the frozen corpus does not carry is refused as a false claim.",
    "",
    "ANSWER SHAPE (a description, not a schema; the codec is the authority):",
    JSON.stringify(answer, null, 2),
    "",
  ].join("\n");
}
