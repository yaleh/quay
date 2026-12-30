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

// ── identity of this producer's bytes ──────────────────────────────────────────────────────

export const TASK_PROMPT_VERSION = "quay-domain-history-task-prompt/v2";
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

export interface TaskCorpus {
  scope: string;
  /** The observation cutoff the corpus was frozen at (`null` ⇔ the freeze named none). */
  observedThrough: string | null;
  observedAt: TemporalReading;
  tasks: CorpusTask[];
  byId: Map<string, CorpusTask>;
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
  };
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
  };
  return sha256Hex(canonicalJson(digestMaterial));
}

// ── the prompts ───────────────────────────────────────────────────────────────────────────

const SCOPE_STATEMENT =
  "SCOPE: this analysis reads ONE source family, `task` (the frozen task store rows printed below). " +
  "`goal`, `commit`, `event`, `attempt` and `session-ref` are NOT collected for this run. Do not report " +
  "any of them as evaluated, evaluated-zero, or empty: an uncollected family has NO count at all.";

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
  const header = {
    prompt: TASK_PROMPT_VERSION,
    pass: "task-units",
    answerSchema: TASK_UNIT_ANSWER_SCHEMA,
    shardId: input.unit.shardId,
    unitId: input.unit.unitId,
    inputHash: input.inputHash,
    workspaceScope: input.corpus.scope,
    corpusDigest: corpusDigestOf(tasks, true),
    unitTaskIds: [...input.unit.taskIds],
    tasks,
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
  };
  return [
    JSON.stringify(header, null, 2),
    "",
    "INSTRUCTIONS",
    SCOPE_STATEMENT,
    ...SHARED_RULES.map((rule) => `- ${rule}`),
    "- One `tasks` entry per task printed above — no more, no fewer.",
    "- Every `relations` entry must name two DIFFERENT tasks from this unit.",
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
  const header = {
    prompt: TASK_PROMPT_VERSION,
    pass: "task-synthesis",
    answerSchema: TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TASK_SYNTHESIS_SHARD_ID,
    inputHash: input.inputHash,
    workspaceScope: input.corpus.scope,
    corpusDigest: corpusDigestOf(tasks, false, units),
    units,
    tasks: digested,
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
      basis: { kind: "label | dependency-edge | none", value: "<the label or edge you grouped by, or null>" },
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
  };
  return [
    JSON.stringify(header, null, 2),
    "",
    "INSTRUCTIONS",
    SCOPE_STATEMENT,
    ...SHARED_RULES.map((rule) => `- ${rule}`),
    "- This is the GLOBAL pass over the units listed above: a relation whose two endpoints sit in DIFFERENT units is exactly what this pass exists to record.",
    "- Every relation a unit pass recorded must be carried here UNCHANGED — same kind, direction, from, to, note and evidence references. The global pass REDUCES the units, it does not rewrite or drop their readings; a re-worded note is a different claim and is refused by name.",
    "- Each theme names at least one label, and each of its members lists the frozen labels that put it there.",
    "- If you group a theme by a label or a dependency edge, say so in `basis`; a theme grouped by nothing says `{\"kind\":\"none\",\"value\":null}`.",
    "",
    "ANSWER SHAPE (a description, not a schema; the codec is the authority):",
    JSON.stringify(answer, null, 2),
    "",
  ].join("\n");
}
