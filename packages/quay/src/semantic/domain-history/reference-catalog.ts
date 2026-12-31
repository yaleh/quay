// domain-history/reference-catalog.ts — the FROZEN SHORT-REFERENCE CATALOG of Quay's task/theme
// domain synthesis (GOAL-932 / AC-1104, task gap-domain-history-compact-answer-contract, Plan 2).
//
// ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
// The v4 answer contract asked the model to RETYPE every citation: `{taskId, section, excerptHash}`,
// where `section` is the frozen heading verbatim (in this workspace, Chinese, and in the wider corpus
// freely near-duplicate — `Rhf` vs `RHF`). Q8's real runs failed exactly there: a copied section name
// that did not match the frozen heading, `development.evidence` placed a level too high, an unbalanced
// JSON document. None of those are modelling errors — they are TRANSCRIPTION errors, and a protocol
// that requires transcription will keep producing them.
//
// The catalog removes the transcription: this module freezes ONE deterministic table mapping a short
// opaque token (`s7f3a12-03`) to the object it names (one section of one task and its exact frozen
// span), and the answer contract lets the model SELECT a token. The model never writes a heading, a
// task id or a hash in order to cite one — and the runtime never guesses what a mistyped citation
// "probably meant".
//
// ── WHAT IS ADMISSIBLE EVIDENCE, AND WHAT IS STILL THE JUDGE ───────────────────────────────────
// ⛔ This module does NOT relax the truth conditions. A short id is an ADDRESS, not a claim: it
// resolves to the SAME frozen section the v4 reference pointed at, and the decoded `EvidenceRef` is
// built by the SAME builder `task-codec.ts` uses (`evidenceRefOfSection`), so a v5 answer and a v4
// answer that cite the same section produce byte-identical spans. Everything the v4 codec refused
// (invented labels, a hash that is not the section's, a task outside the corpus, a cross-scope ref)
// is still refused, with its own name.
//
// ── FOUR DISTINCT ADVERSE READINGS, NEVER ONE ─────────────────────────────────────────────────
// Every token carries the catalog's own 6-hex TAG (`s<tag>-<n>`), derived from the binding digest of
// exactly the objects this catalog froze. That makes four different failures four different codes
// (硬规则 3/3b — 「读不懂」 must never be readable as 「合格」):
//
//   answer-foreign-ref      the token's tag is NOT this catalog's ⇒ it came from another shard, run
//                           or workspace. The reply is answering a different material.
//   answer-unknown-ref      the tag IS this catalog's but no such ordinal was ever bound (a typo, or
//                           an id the reply invented).
//   answer-ref-reassigned   the token resolves, but the object it names no longer re-derives from
//                           the corpus (heading/hash/span drifted) ⇒ the mapping was modified after
//                           the prompt was printed. This is the case where a lenient reader would
//                           "resolve" a citation to the wrong frozen bytes.
//   answer-catalog-drift    the reply echoes a `catalogDigest` that is not this catalog's ⇒ it was
//                           produced against a catalog this run does not hold (an incompatible old
//                           reply replayed as if it were this run's answer).
//
// ── DETERMINISM IS A PROPERTY OF THE BYTES, NOT OF ITERATION ORDER ─────────────────────────────
// Tasks are bound in sorted task-id order and sections in the corpus's own frozen order, so the same
// (corpus, shard, scope) always yields byte-identical refs — `catalogDigest` is therefore a real
// cache axis (a corpus change is a MISS, not a silent reuse), and a resumed/replayed run re-derives
// the refs a stored reply used.

import { canonicalJson } from "./contract.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
import { refuseAnalyzer, isAnalyzerRefusal, type AnalyzerOk, type AnalyzerRefusal } from "./analyzer.ts";
import type { CorpusFact, CorpusSection, CorpusTask, TaskCorpus } from "./task-prompts.ts";

/** The version of the catalog SCHEMA. Bumped when the meaning of a token changes, so a stored reply
 *  cannot be read under a schema it was not produced against. */
export const REFERENCE_CATALOG_VERSION = "quay-domain-history-reference-catalog/v1";

/** How many hex characters of the binding digest form a token's TAG. Six characters over the frozen
 *  binding is far beyond the collision budget of one shard's catalog, and keeps the token short
 *  enough that a model copies it as ONE unit (the whole point of the protocol). */
export const REFERENCE_TAG_CHARS = 6;

/** The three kinds of object a reply may cite. `task` is an ENDPOINT (a relation side, a member, an
 *  evidence owner); `section` is a CITATION (a frozen span); `fact` is a frozen mechanical fact. */
export type ReferenceKind = "task" | "section" | "fact";

export interface CatalogTaskEntry {
  ref: string;
  kind: "task";
  taskId: string;
}

export interface CatalogSectionEntry {
  ref: string;
  kind: "section";
  /** The task's own short id, so a reply names the owner without retyping a long task id. */
  taskRef: string;
  taskId: string;
  /** The frozen heading — PRESERVED AS SOURCE DATA. ⛔ It is not a name the model invents, and the
   *  answer contract never asks the model to write it. */
  heading: string;
  state: string;
  contentHash: string | null;
  excerptHash: string;
  start: number;
  end: number;
  /** The frozen excerpt the prompt prints, so the model can READ the span it is selecting. */
  excerpt: string;
}

export interface CatalogFactEntry {
  ref: string;
  kind: "fact";
  factId: string;
  source: string;
  rawHash: string;
}

export type CatalogEntry = CatalogTaskEntry | CatalogSectionEntry | CatalogFactEntry;

export interface ReferenceCatalog {
  version: string;
  /** The workspace the frozen material belongs to — a ref from another scope is foreign. */
  scope: string;
  /** The shard this catalog was frozen FOR. The synthesis pass gets its own (whole-corpus) catalog. */
  shardId: string;
  /** The run address the catalog was frozen under. */
  inputHash: string;
  /** The 6-hex tag every token in this catalog carries. */
  tag: string;
  /** sha256 over the BINDING (kind/taskId/heading/hash/span), before refs are assigned. */
  bindingDigest: string;
  /** sha256 over the bound entries INCLUDING their refs — the value a reply must echo. */
  digest: string;
  tasks: CatalogTaskEntry[];
  sections: CatalogSectionEntry[];
  facts: CatalogFactEntry[];
}

export interface ReferenceCatalogInput {
  corpus: TaskCorpus;
  shardId: string;
  inputHash: string;
  /** The tasks this shard froze. ⛔ The model may only select from these. */
  taskIds: readonly string[];
  /**
   * The facts THIS PROMPT ACTUALLY PRINTED, in the order it printed them.
   *
   * ⛔ Not 「every fact that names this unit」: the prompt truncates each family to
   * `FACT_PRINT_LIMIT`, so a catalog bound from the corpus would hand the model tokens for material
   * it was never shown — and a reply citing one would be refused as `answer-unknown-ref` for a
   * reason that is the runtime's own doing. The caller passes the printed selection; this module
   * never re-derives it.
   */
  facts?: readonly CorpusFact[];
}

function pushTask(tasks: CatalogTaskEntry[], seen: Set<string>, task: CorpusTask): void {
  if (seen.has(task.taskId)) return;
  seen.add(task.taskId);
  tasks.push({ ref: "", kind: "task", taskId: task.taskId });
}

/** Every frozen section of ONE task, in the corpus's own order. A section WITHOUT an excerpt hash
 *  is not citable (it has no frozen bytes to point at), so it is not bound — listing it would invite
 *  the reply to cite a span the codec must then refuse. */
function citableSections(task: CorpusTask): CorpusSection[] {
  return task.sections.filter((section) => typeof section.excerptHash === "string" && section.excerptHash !== "");
}

/** A section's frozen span, normalized exactly the way {@link CatalogSectionEntry} stores it. ONE
 *  normalization, so 「the span the catalog bound」 and 「the span the corpus carries」 are compared
 *  as the same shape instead of one of them silently being `undefined`. */
function frozenSpanOf(section: CorpusSection): { start: number; end: number } {
  return {
    start: typeof section.start === "number" ? section.start : 0,
    end: typeof section.end === "number" ? section.end : 0,
  };
}

function sectionBinding(taskId: string, section: CorpusSection): Record<string, unknown> {
  return {
    kind: "section",
    taskId,
    heading: section.heading,
    contentHash: section.contentHash,
    excerptHash: section.excerptHash,
    start: section.start,
    end: section.end,
  };
}

function factBinding(fact: CorpusFact): Record<string, unknown> {
  return { kind: "fact", factId: fact.factId, source: fact.source, rawHash: fact.rawHash };
}

/** The facts a shard may cite, de-duplicated and stably ordered. ⛔ The SELECTION is the caller's
 *  (`unitFactMaterial` / `synthesisFactMaterial` printed it); only its ORDER is settled here. */
function boundFacts(facts: readonly CorpusFact[] | undefined): CorpusFact[] {
  if (!facts || facts.length === 0) return [];
  const byKey = new Map<string, CorpusFact>();
  for (const fact of facts) byKey.set(`${fact.source}:${fact.factId}`, fact);
  return [...byKey.entries()]
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .map((entry) => entry[1]);
}

/** Bind ONE deterministic catalog for a shard. Pure: the same arguments always produce the same
 *  bytes, refs and digests (⛔ no clock, no iteration over an unordered map). */
export function buildReferenceCatalog(input: ReferenceCatalogInput): ReferenceCatalog {
  const { corpus, shardId, inputHash, taskIds } = input;
  const ordered: CorpusTask[] = [];
  for (const taskId of [...new Set(taskIds)].sort()) {
    const task = corpus.byId.get(taskId);
    if (task !== undefined) ordered.push(task);
  }
  // The synthesis pass freezes the WHOLE corpus (its material is every task), so it must bind every
  // task the corpus holds rather than only the ids the caller happened to pass.
  if (shardId === "task:synthesis") {
    for (const task of [...corpus.tasks].sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0))) {
      if (!ordered.some((entry) => entry.taskId === task.taskId)) ordered.push(task);
    }
    ordered.sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
  }

  const material: Record<string, unknown>[] = [];
  for (const task of ordered) {
    material.push({ kind: "task", taskId: task.taskId });
    for (const section of citableSections(task)) material.push(sectionBinding(task.taskId, section));
  }
  const facts = boundFacts(input.facts);
  for (const fact of facts) material.push(factBinding(fact));

  const bindingDigest = sha256Hex(
    canonicalJson({ version: REFERENCE_CATALOG_VERSION, scope: corpus.scope, shardId, inputHash, material }),
  );
  const tag = bindingDigest.slice(0, REFERENCE_TAG_CHARS);

  const tasks: CatalogTaskEntry[] = [];
  const sections: CatalogSectionEntry[] = [];
  const factEntries: CatalogFactEntry[] = [];
  const taskRefById = new Map<string, string>();
  for (const [index, task] of ordered.entries()) {
    const ref = `t${tag}-${String(index + 1).padStart(2, "0")}`;
    taskRefById.set(task.taskId, ref);
    tasks.push({ ref, kind: "task", taskId: task.taskId });
  }
  let sectionOrdinal = 0;
  for (const task of ordered) {
    const taskRef = taskRefById.get(task.taskId) as string;
    for (const section of citableSections(task)) {
      sectionOrdinal += 1;
      sections.push({
        ref: `s${tag}-${String(sectionOrdinal).padStart(2, "0")}`,
        kind: "section",
        taskRef,
        taskId: task.taskId,
        heading: section.heading,
        state: section.state,
        contentHash: section.contentHash,
        excerptHash: section.excerptHash as string,
        start: typeof section.start === "number" ? section.start : 0,
        end: typeof section.end === "number" ? section.end : 0,
        excerpt: typeof section.excerpt === "string" ? section.excerpt : "",
      });
    }
  }
  for (const [index, fact] of facts.entries()) {
    factEntries.push({
      ref: `f${tag}-${String(index + 1).padStart(2, "0")}`,
      kind: "fact",
      factId: fact.factId,
      source: fact.source,
      rawHash: fact.rawHash,
    });
  }

  const digest = sha256Hex(
    canonicalJson({
      version: REFERENCE_CATALOG_VERSION,
      bindingDigest,
      tasks: tasks.map((entry) => [entry.ref, entry.taskId]),
      sections: sections.map((entry) => [entry.ref, entry.taskId, entry.heading, entry.excerptHash, entry.start, entry.end]),
      facts: factEntries.map((entry) => [entry.ref, entry.source, entry.factId, entry.rawHash]),
    }),
  );

  return {
    version: REFERENCE_CATALOG_VERSION,
    scope: corpus.scope,
    shardId,
    inputHash,
    tag,
    bindingDigest,
    digest,
    tasks,
    sections,
    facts: factEntries,
  };
}

/** The catalog's index, as a prompt block prints it. ⛔ Exclusive: a ref absent from this index is
 *  the ONLY thing a reply may not cite, which is what makes `answer-unknown-ref` honest. */
export function catalogIndexOf(catalog: ReferenceCatalog): Record<string, unknown> {
  return {
    version: catalog.version,
    catalogDigest: catalog.digest,
    tag: catalog.tag,
    refs: [
      ...catalog.tasks.map((entry) => ({ ref: entry.ref, kind: entry.kind, taskId: entry.taskId })),
      ...catalog.sections.map((entry) => ({
        ref: entry.ref,
        kind: entry.kind,
        task: entry.taskRef,
        taskId: entry.taskId,
        heading: entry.heading,
      })),
      ...catalog.facts.map((entry) => ({ ref: entry.ref, kind: entry.kind, source: entry.source, factId: entry.factId })),
    ],
  };
}

/** Look an entry up by its exact token. ⛔ No trimming repair, no case folding, no prefix search:
 *  a token either WAS assigned by this catalog or it was not (硬规则 2 — position, not resemblance). */
export function catalogEntryOf(catalog: ReferenceCatalog, ref: unknown): CatalogEntry | null {
  if (typeof ref !== "string") return null;
  const token = ref.trim();
  if (token === "") return null;
  for (const entry of catalog.tasks) if (entry.ref === token) return entry;
  for (const entry of catalog.sections) if (entry.ref === token) return entry;
  for (const entry of catalog.facts) if (entry.ref === token) return entry;
  return null;
}

/** Which kind a token NAMES, without looking it up — the prefix letter decides, so an
 *  `answer-unknown-ref` message can say whether the reply meant a task, a span or a fact. */
export function referenceKindLetter(ref: string): ReferenceKind | null {
  const letter = ref.trim()[0];
  if (letter === "t") return "task";
  if (letter === "s") return "section";
  if (letter === "f") return "fact";
  return null;
}

/** The token's tag, or `null` when the token does not even carry the `<letter><tag>-<n>` shape. */
export function referenceTagOf(ref: string): string | null {
  const match = /^[tsf]([0-9a-f]{1,32})-\d+$/i.exec(ref.trim());
  return match === null ? null : match[1].toLowerCase();
}

export interface ReferenceResolveContext {
  /** The shard whose catalog the reply is being decoded against. */
  shardId: string;
  /** The digest the reply ECHOED, when the schema requires one. `null` ⇔ the caller does not check
   *  it (the legacy v4 shape carries no catalog). */
  echoedDigest: string | null;
  subject: string;
}

/**
 * Resolve ONE token against the catalog the prompt printed — or refuse it by NAME.
 *
 * The four adverse readings are deliberately separate: a reply that answered another shard, a reply
 * that invented an id, a catalog whose mapping was modified after the prompt was printed, and a reply
 * produced against an incompatible catalog are FOUR different defects with four different repairs.
 * Collapsing them into one 「bad reference」 code would make each of them invisible.
 */
export function resolveReference(
  catalog: ReferenceCatalog,
  ref: unknown,
  context: ReferenceResolveContext,
): AnalyzerOk<CatalogEntry> | AnalyzerRefusal {
  const at = `${context.subject}`;
  if (typeof ref !== "string" || ref.trim() === "") {
    return refuseAnalyzer("answer-shape-invalid", at, "a reference must be one catalog token string (e.g. \"s7f3a12-03\")");
  }
  if (context.echoedDigest !== null && context.echoedDigest !== catalog.digest) {
    return refuseAnalyzer(
      "answer-catalog-drift",
      at,
      `the reply echoes catalogDigest ${JSON.stringify(context.echoedDigest)} but this shard's catalog is ${catalog.digest.slice(0, 12)}… — the reply answers a catalog this run does not hold`,
    );
  }
  if (catalog.shardId !== context.shardId) {
    return refuseAnalyzer(
      "answer-catalog-drift",
      at,
      `the catalog was frozen for shard ${JSON.stringify(catalog.shardId)}, not ${JSON.stringify(context.shardId)} — a ref is only meaningful inside the prompt that printed it`,
    );
  }
  const token = String(ref).trim();
  const kindLetter = referenceKindLetter(token);
  if (kindLetter === null) {
    return refuseAnalyzer(
      "answer-unknown-ref",
      at,
      `reference ${JSON.stringify(token)} does not have a catalog token shape (<t|s|f><tag>-<n>) — an invented id is not a reading`,
    );
  }
  const tag = referenceTagOf(token);
  if (tag === null) {
    return refuseAnalyzer("answer-unknown-ref", at, `reference ${JSON.stringify(token)} carries no catalog tag`);
  }
  if (tag !== catalog.tag) {
    return refuseAnalyzer(
      "answer-foreign-ref",
      at,
      `reference ${JSON.stringify(token)} carries tag ${JSON.stringify(tag)} but this shard's catalog is tagged ${JSON.stringify(catalog.tag)} — the id belongs to another shard, run or workspace`,
    );
  }
  const entry = catalogEntryOf(catalog, token);
  if (entry === null) {
    return refuseAnalyzer(
      "answer-unknown-ref",
      at,
      `reference ${JSON.stringify(token)} is tagged with this catalog but binds nothing in it — the id was not printed in this prompt`,
    );
  }
  if (entry.kind !== kindLetter) {
    // A token whose PREFIX says one kind but whose binding says another is a KIND MISMATCH, not an
    // unknown id: the catalog bound it, so 「this id was never printed」 would be a false statement
    // about the runtime's own table (硬规则 3b).
    return refuseAnalyzer(
      "answer-ref-kind-mismatch",
      at,
      `reference ${JSON.stringify(token)} is written as a ${kindLetter} id but binds a ${entry.kind} — a known token of the wrong kind, ⛔ not an unknown one`,
    );
  }
  return { ok: true, value: entry };
}

/**
 * Re-derive a SECTION token against the corpus ACTUALLY in hand.
 *
 * A catalog is a mapping, and a mapping can be modified. This is the check that a lenient resolver
 * skips: after the token resolves, the object it names must still be the object the corpus froze —
 * same task, same heading, same excerpt hash, same span. If it is not, the citation would point at
 * bytes that are not the ones the reply was asked about (`answer-ref-reassigned`).
 *
 * ── THE OCCURRENCE, NOT THE HEADING (task gap-domain-history-duplicate-heading-addressability) ──
 * The frozen corpus really carries REPEATED headings — `gap-domain-history-real-project-evaluation`
 * has two `## Needs-Human` sections. The catalog prints ONE TOKEN PER OCCURRENCE, each bound to its
 * own span and excerpt hash, so 「which section does this token name」 must be answered by the
 * binding the token CARRIES. A `find(candidate => candidate.heading === entry.heading)` returns the
 * FIRST occurrence for every token of that heading, so the 2nd..Nth occurrence could never re-derive
 * and were reported as `answer-ref-reassigned` — a false claim that the mapping changed after the
 * prompt was printed (Q8 round 7, shard `task:units:u001-cc5d78e8cf07`, token `s688440-29`).
 * ⛔ Nor is 「SOME section with that heading exists」 enough: the token is verified against the
 * span AND the excerpt hash it was bound to, so a genuinely drifted occurrence still refuses.
 */
export function verifySectionEntry(
  entry: CatalogSectionEntry,
  corpus: TaskCorpus,
  subject: string,
): AnalyzerOk<{ task: CorpusTask; section: CorpusSection }> | AnalyzerRefusal {
  const task = corpus.byId.get(entry.taskId);
  if (task === undefined) {
    return refuseAnalyzer(
      "answer-ref-reassigned",
      subject,
      `catalog token ${JSON.stringify(entry.ref)} names task ${JSON.stringify(entry.taskId)}, which the corpus in hand does not carry`,
    );
  }
  const occurrences = task.sections.filter((candidate) => candidate.heading === entry.heading);
  if (occurrences.length === 0) {
    return refuseAnalyzer(
      "answer-ref-reassigned",
      subject,
      `catalog token ${JSON.stringify(entry.ref)} names section ${JSON.stringify(entry.heading)} of ${JSON.stringify(entry.taskId)}, but that heading is not in the corpus in hand`,
    );
  }
  const section = occurrences.find((candidate) => {
    const span = frozenSpanOf(candidate);
    return span.start === entry.start && span.end === entry.end && candidate.excerptHash === entry.excerptHash;
  });
  if (section === undefined) {
    const carry = occurrences
      .map((candidate) => {
        const span = frozenSpanOf(candidate);
        return `${span.start}..${span.end}/${String(candidate.excerptHash).slice(0, 12)}…`;
      })
      .join(", ");
    return refuseAnalyzer(
      "answer-ref-reassigned",
      subject,
      `catalog token ${JSON.stringify(entry.ref)} no longer re-derives: the corpus carries ${occurrences.length} occurrence(s) of ${JSON.stringify(entry.heading)} (${carry}) and none is the bound span ${entry.start}..${entry.end}/hash ${String(entry.excerptHash).slice(0, 12)}… — the mapping was changed after the prompt was printed`,
    );
  }
  return { ok: true, value: { task, section } };
}

/** The catalog an answer must be decoded against, or a refusal that says WHY it cannot be built.
 *  ⛔ A missing corpus/task set is `not-evaluated`-shaped, never an empty catalog that would make
 *  every ref `answer-unknown-ref` (which would blame the reply for the runtime's own absence). */
export function requireCatalog(
  catalog: ReferenceCatalog | null | undefined,
  shardId: string,
): AnalyzerOk<ReferenceCatalog> | AnalyzerRefusal {
  if (catalog === null || catalog === undefined) {
    return refuseAnalyzer(
      "answer-catalog-absent",
      shardId,
      "no reference catalog was supplied — a compact answer cites tokens, so a decode without the catalog cannot be evaluated (⛔ not 「no citations」)",
    );
  }
  return { ok: true, value: catalog };
}

export { isAnalyzerRefusal };
