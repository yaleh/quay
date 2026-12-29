// domain-history/task-codec.ts — the STRICT RESPONSE CODEC of Quay's task/theme domain synthesis
// (GOAL-932 / AC-1104, task gap-domain-history-task-theme-synthesis, Plan 4).
//
// ── WHAT A CODEC IS HERE ────────────────────────────────────────────────────────────────────────
// A pure function: reply TEXT + the frozen corpus → either a decoded payload or ONE NAMED refusal.
// ⛔ It never repairs, never fills a default, never drops an item to make a shape fit. 「读不懂的回复」
// must not be readable as 「没有关系/没有主题」 (硬规则 3/3b): every adverse reading gets its own code,
// so a caller can tell a truncated answer from a malicious one.
//
//   answer-malformed-json        the bytes are not JSON
//   answer-truncated             the JSON ends mid-structure (a cut-off reply)
//   answer-wrong-shard           the reply answers a DIFFERENT shard than the one asked
//   answer-shape-invalid         a required field/container is absent or of the wrong type
//   answer-corpus-drift          the reply was produced against material this run does not hold
//   answer-incomplete-unit       the reply omits a task the shard asked about
//   answer-unknown-task          the reply names a task outside the frozen corpus/unit
//   answer-unknown-unit          the reply names a unit that is not in the plan
//   answer-missing-ref           an evidence reference does not resolve to a frozen section
//   answer-unresolved-ref        an evidence reference is structurally empty
//   answer-cross-scope-ref       a reference names ANOTHER workspace's scope
//   answer-unsafe-locator        a reference is an escape shape (absolute/`..`/`~`/scheme)
//   answer-excerpt-mismatch      the cited excerpt hash is not the frozen section's excerpt
//   answer-claims-encoding       domain structure is encoded in a claims/claimStrings array
//   answer-unknown-endpoint      a relation endpoint is neither a frozen task nor a listed theme
//   answer-self-relation         a relation's two endpoints are the same subject
//   answer-multi-evidence-missing a cross-unit relation carries fewer than two evidence refs
//   answer-omitted-relation      the global pass dropped a relation a unit pass recorded
//   answer-fabricated-coverage   the reply claims a coverage reading it cannot have made
//   answer-unlabelled-member     a theme member carries a label the frozen row does not have
//   answer-theme-basis-mismatch  a theme's stated basis (label/edge) is not true of its members
//   answer-duplicate-theme       two themes claim the same key
//   answer-empty-synthesis       the global pass returned no theme and no relation
//
// ── WHY THE CORPUS IS THE JUDGE ───────────────────────────────────────────────────────────────
// A reply may only cite what the APPROVED artifact actually froze: the task must be in the corpus,
// the section heading must be a frozen section, and `excerptHash` must be that section's frozen
// excerpt hash. The codec therefore re-derives the citation rather than trusting the reply — which is
// what makes 「misleading/missing/wrong-scope refs」 adversarial cases fail by NAME instead of sliding
// into the report.
//
// ── AND WHY THE REDUCE IS CHECKED, NOT ASSUMED ────────────────────────────────────────────────
// The global pass is a REDUCE over the unit readings. A reduce that silently drops a unit's relation
// is a lossy synthesis, so `decodeSynthesisAnswer` requires every unit relation to be carried again
// (`answer-omitted-relation`). Cross-unit relations must carry TWO evidence refs (one per side) —
// 「跨单元的断言」 with a single quote is a claim, not a reading.

import {
  RELATION_DIRECTIONS,
  SOURCE_KINDS,
  canonicalJson,
  locatorRefProblem,
  type EvidenceRef,
  type RelationDirection,
  type SourceKind,
  type SubjectRef,
  type TemporalReading,
} from "./contract.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
import { isPlainRecord } from "../../kernel/plain-record.ts";
import { isAnalyzerRefusal, refuseAnalyzer, type AnalyzerOk, type AnalyzerRefusal } from "./analyzer.ts";
import {
  TASK_SYNTHESIS_ANSWER_SCHEMA,
  TASK_UNIT_ANSWER_SCHEMA,
  promptTaskOf,
  corpusDigestOf,
  type CorpusTask,
  type TaskCorpus,
  type TaskUnit,
} from "./task-prompts.ts";

// ── the decoded shapes ────────────────────────────────────────────────────────────────────

export interface RawRelation {
  kind: string;
  direction: RelationDirection;
  /** The endpoint as the reply wrote it (a task id or a theme key) — resolved at assembly. */
  fromRef: string;
  toRef: string;
  labels: string[];
  note: string;
  evidence: EvidenceRef[];
}

export interface RawOpenItem {
  kind: string;
  question: string;
  reason: string | null;
  category: string | null;
  status: string | null;
  evidence: EvidenceRef[];
}

export interface RawDevelopment {
  expectation: string;
  interpretation: string;
  currentBoundary: string;
  evidence: EvidenceRef[];
}

export interface DecodedUnitTask {
  taskId: string;
  themeKeys: string[];
  claimedStatus: string | null;
  development: RawDevelopment | null;
  openItems: RawOpenItem[];
}

export interface DecodedUnitAnswer {
  shardId: string;
  unitId: string;
  tasks: DecodedUnitTask[];
  relations: RawRelation[];
}

export interface RawTheme {
  key: string;
  title: string | null;
  summary: string | null;
  labels: string[];
  members: Array<{ taskId: string; labels: string[] }>;
  basis: { kind: "label" | "dependency-edge" | "none"; value: string | null };
  evidence: EvidenceRef[];
}

export interface DecodedSynthesisAnswer {
  shardId: string;
  themes: RawTheme[];
  relations: RawRelation[];
}

// ── JSON extraction ──────────────────────────────────────────────────────────────────────

/** Extract ONE JSON object from a reply. A bare object, a fenced block, or an object embedded in
 *  prose are accepted — a reply that carries an ARRAY or no object at all is `null` (the caller turns
 *  that into a named refusal, ⛔ never into an empty payload). */
export function extractJsonObject(text: string): string | null {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const candidates: string[] = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced && typeof fenced[1] === "string") candidates.push(fenced[1].trim());
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (isPlainRecord(parsed)) return JSON.stringify(parsed);
    } catch {
      // try the next candidate
    }
  }
  return null;
}

/** A parse failure split into the two readings a caller must be able to tell apart: a CUT-OFF reply
 *  and a reply that is simply not JSON. */
function parseReply(text: unknown): AnalyzerOk<Record<string, unknown>> | AnalyzerRefusal {
  if (typeof text !== "string" || text.trim() === "") {
    return refuseAnalyzer("answer-absent", "task-reply", "the reply carries no text — nothing was recorded for this shard");
  }
  const extracted = extractJsonObject(text);
  if (extracted === null) {
    // Why the two are distinguishable: a truncated JSON body is the signature of a cut stream (a
    // real failure mode of a model transport), while other text is a malformed answer. They lead to
    // different decisions (retry the call vs. record a bad recording), so they get different codes.
    const slice = text.trim();
    const looksCut = !slice.endsWith("}") && (slice.startsWith("{") || slice.includes("```"));
    try {
      JSON.parse(slice);
    } catch (error) {
      const message = (error as Error).message ?? "";
      const unterminated = /Unterminated|Unexpected end of JSON input|end of data/i.test(message);
      if (unterminated || looksCut) {
        return refuseAnalyzer(
          "answer-truncated",
          "task-reply",
          `the reply ends before its JSON closes (${message || "no closing brace"}); a cut-off answer is a TRUNCATED reading, never an empty one`,
        );
      }
      return refuseAnalyzer("answer-malformed-json", "task-reply", `the reply is not JSON (${message})`);
    }
    return refuseAnalyzer("answer-malformed-json", "task-reply", "the reply carries no JSON OBJECT (an array or a bare scalar is not an answer)");
  }
  try {
    const parsed: unknown = JSON.parse(extracted);
    if (!isPlainRecord(parsed)) return refuseAnalyzer("answer-malformed-json", "task-reply", "the extracted JSON is not an object");
    return { ok: true, value: parsed };
  } catch (error) {
    return refuseAnalyzer("answer-malformed-json", "task-reply", `the reply is not JSON (${(error as Error).message})`);
  }
}

// ── shared field readers (each names what it refused) ────────────────────────────────────

function requiredString(value: unknown, subject: string, what: string): AnalyzerOk<string> | AnalyzerRefusal {
  if (typeof value !== "string" || value.trim() === "") {
    return refuseAnalyzer("answer-shape-invalid", subject, `${what} must be a non-empty string (got ${JSON.stringify(value)})`);
  }
  return { ok: true, value };
}

function optionalString(value: unknown, subject: string, what: string): AnalyzerOk<string | null> | AnalyzerRefusal {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== "string") return refuseAnalyzer("answer-shape-invalid", subject, `${what} must be a string or null (got ${JSON.stringify(value)})`);
  return { ok: true, value: value === "" ? null : value };
}

function stringArray(value: unknown, subject: string, what: string): AnalyzerOk<string[]> | AnalyzerRefusal {
  if (value === undefined || value === null) return { ok: true, value: [] };
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    return refuseAnalyzer("answer-shape-invalid", subject, `${what} must be an array of strings (got ${JSON.stringify(value)})`);
  }
  return { ok: true, value: value as string[] };
}

/** Domain structure belongs in named fields. A reply that carries a non-empty claims array is
 *  refused by name at the CODEC, not later by the report validator: `claims` is exactly the
 *  encoding this contract exists to keep out. */
function claimsProblem(node: unknown, at: string): AnalyzerRefusal | null {
  if (Array.isArray(node)) {
    for (const [index, child] of node.entries()) {
      const problem = claimsProblem(child, `${at}[${index}]`);
      if (problem) return problem;
    }
    return null;
  }
  if (!isPlainRecord(node)) return null;
  for (const [key, value] of Object.entries(node)) {
    if ((key === "claims" || key === "claimStrings") && Array.isArray(value) && value.length > 0) {
      return refuseAnalyzer(
        "answer-claims-encoding",
        `${at}.${key}`,
        `${value.length} entr(ies) encode domain structure as claim strings — relations/themes/developments/openItems are first-class fields, ⛔ never a claims array`,
      );
    }
    const nested = claimsProblem(value, `${at}.${key}`);
    if (nested) return nested;
  }
  return null;
}

// ── evidence resolution (the citation judge) ─────────────────────────────────────────────

interface RefInput {
  taskId: string;
  section: string;
  excerptHash: string | null;
  workspaceScope: string | null;
}

function readRef(value: unknown, subject: string, index: number): AnalyzerOk<RefInput> | AnalyzerRefusal {
  const at = `${subject}.evidence[${index}]`;
  if (!isPlainRecord(value)) return refuseAnalyzer("answer-shape-invalid", at, "an evidence reference must be an object {taskId, section, excerptHash}");
  const taskId = requiredString(value.taskId, at, "taskId");
  if (isAnalyzerRefusal(taskId)) return taskId;
  const section = requiredString(value.section, at, "section (the heading as the frozen body writes it)");
  if (isAnalyzerRefusal(section)) return section;
  const scope = value.workspaceScope;
  if (scope !== undefined && scope !== null && typeof scope !== "string") {
    return refuseAnalyzer("answer-cross-scope-ref", at, "workspaceScope must be a string or null");
  }
  return {
    ok: true,
    value: {
      taskId: taskId.value,
      section: section.value,
      excerptHash: typeof value.excerptHash === "string" ? value.excerptHash : null,
      workspaceScope: typeof scope === "string" ? scope : null,
    },
  };
}

function resolveRef(value: unknown, subject: string, index: number, corpus: TaskCorpus): AnalyzerOk<EvidenceRef> | AnalyzerRefusal {
  const read = readRef(value, subject, index);
  if (isAnalyzerRefusal(read)) return read;
  const ref = read.value;
  const at = `${subject}.evidence[${index}]`;
  if (ref.workspaceScope !== null && ref.workspaceScope !== corpus.scope) {
    return refuseAnalyzer(
      "answer-cross-scope-ref",
      at,
      `the reference names workspace ${JSON.stringify(ref.workspaceScope)} but this analysis froze ${JSON.stringify(corpus.scope)} — a reply may not cite another workspace's bytes`,
    );
  }
  const escape = locatorRefProblem(ref.taskId);
  if (escape !== null) {
    return refuseAnalyzer("answer-unsafe-locator", at, `taskId ${JSON.stringify(ref.taskId)} is not a workspace-relative handle (${escape})`);
  }
  const task = corpus.byId.get(ref.taskId);
  if (!task) {
    return refuseAnalyzer("answer-unknown-task", at, `task ${JSON.stringify(ref.taskId)} is not in the frozen corpus the prompt printed`);
  }
  const section = task.sections.find((candidate) => candidate.heading === ref.section && candidate.excerptHash !== null);
  if (!section) {
    return refuseAnalyzer(
      "answer-missing-ref",
      at,
      `task ${JSON.stringify(ref.taskId)} carries no frozen section heading ${JSON.stringify(ref.section)} — a citation must name a section the artifact actually froze`,
    );
  }
  if (ref.excerptHash === null) {
    return refuseAnalyzer("answer-unresolved-ref", at, `the reference does not carry the excerptHash of ${JSON.stringify(ref.section)} — a citation without a hash cannot be checked`);
  }
  const frozenHash = section.excerptHash as string;
  // Accept the raw-span hash the prompt printed, OR the section's canonical content hash (the
  // contract's own `DomainTaskSection.contentHash`) — the two name the SAME frozen section, and a
  // caller that copies either is citing the right bytes. Anything else is a mismatch.
  const canonical = section.contentHash === null ? null : section.contentHash.replace(/^sha256:/, "");
  if (ref.excerptHash !== frozenHash && ref.excerptHash !== canonical) {
    return refuseAnalyzer(
      "answer-excerpt-mismatch",
      at,
      `excerptHash ${JSON.stringify(ref.excerptHash)} is neither the frozen excerpt hash (${frozenHash.slice(0, 12)}…) nor the section's canonical content hash (${String(canonical).slice(0, 12)}…) of ${JSON.stringify(ref.section)} — a cited excerpt must hash the bytes it points at`,
    );
  }
  return {
    ok: true,
    value: {
      evidenceId: `ev:${ref.taskId}:${ref.section}#${index}`,
      locator: { workspaceScope: corpus.scope, source: "task", ref: ref.taskId, selector: ref.section },
      spans: [
        {
          start: typeof section.start === "number" ? section.start : 0,
          end: typeof section.end === "number" ? section.end : 0,
          rawHash: frozenHash,
          excerpt: typeof section.excerpt === "string" ? section.excerpt : "",
          excerptHash: frozenHash,
        },
      ],
      observedAt: corpus.observedAt,
    },
  };
}

function resolveEvidenceList(
  value: unknown,
  subject: string,
  corpus: TaskCorpus,
  min: number,
): AnalyzerOk<EvidenceRef[]> | AnalyzerRefusal {
  if (!Array.isArray(value)) {
    return refuseAnalyzer("answer-shape-invalid", `${subject}.evidence`, "evidence must be an array of {taskId, section, excerptHash} references");
  }
  if (value.length < min) {
    return refuseAnalyzer(
      "answer-missing-ref",
      `${subject}.evidence`,
      `at least ${min} evidence reference(s) are required here (got ${value.length}) — a reading with no citation is an assertion`,
    );
  }
  const out: EvidenceRef[] = [];
  for (const [index, raw] of value.entries()) {
    const resolved = resolveRef(raw, subject, index, corpus);
    if (isAnalyzerRefusal(resolved)) return resolved;
    out.push(resolved.value);
  }
  return { ok: true, value: out };
}

// ── the unit answer ──────────────────────────────────────────────────────────────────────

export interface UnitDecodeInput {
  shardId: string;
  unit: TaskUnit;
  corpus: TaskCorpus;
  text: string | null | undefined;
}

function relationList(
  value: unknown,
  subject: string,
  corpus: TaskCorpus,
  options: { endpoints: (ref: string) => boolean; minEvidence: (fromRef: string, toRef: string) => number; endpointProblem: (ref: string) => string | null },
): AnalyzerOk<RawRelation[]> | AnalyzerRefusal {
  if (value === undefined || value === null) return { ok: true, value: [] };
  if (!Array.isArray(value)) return refuseAnalyzer("answer-shape-invalid", `${subject}.relations`, "relations must be an array");
  const out: RawRelation[] = [];
  for (const [index, raw] of value.entries()) {
    const at = `${subject}.relations[${index}]`;
    if (!isPlainRecord(raw)) return refuseAnalyzer("answer-shape-invalid", at, "a relation must be an object {kind, direction, from, to, labels, note, evidence}");
    const kind = requiredString(raw.kind, at, "kind (the ORIGINAL relation kind)");
    if (isAnalyzerRefusal(kind)) return kind;
    const direction = requiredString(raw.direction, at, "direction");
    if (isAnalyzerRefusal(direction)) return direction;
    if (!(RELATION_DIRECTIONS as readonly string[]).includes(direction.value)) {
      return refuseAnalyzer("answer-shape-invalid", at, `direction must be one of ${JSON.stringify(RELATION_DIRECTIONS)} (got ${JSON.stringify(direction.value)})`);
    }
    const from = requiredString(raw.from, at, "from");
    if (isAnalyzerRefusal(from)) return from;
    const to = requiredString(raw.to, at, "to");
    if (isAnalyzerRefusal(to)) return to;
    if (from.value === to.value) {
      return refuseAnalyzer("answer-self-relation", at, `from and to are the same subject ${JSON.stringify(from.value)}`);
    }
    for (const [side, ref] of [["from", from.value], ["to", to.value]] as const) {
      if (!options.endpoints(ref)) {
        const why = options.endpointProblem(ref);
        return refuseAnalyzer("answer-unknown-endpoint", at, `${side} ${JSON.stringify(ref)} ${why ?? "is not an endpoint of this pass"}`);
      }
    }
    const labels = stringArray(raw.labels, at, "labels");
    if (isAnalyzerRefusal(labels)) return labels;
    const note = optionalString(raw.note, at, "note");
    if (isAnalyzerRefusal(note)) return note;
    if (note.value === null) {
      return refuseAnalyzer("answer-shape-invalid", at, "a relation must state what it means in `note` — an inferred relation with nothing stated is an empty claim");
    }
    const min = options.minEvidence(from.value, to.value);
    // ONE reference is the floor for any relation (a relation with no citation is an assertion);
    // the cross-subject floor is judged SEPARATELY below, so 「一条证据都没有」 and 「跨主体但只引了一侧」
    // are two different named readings.
    const evidence = resolveEvidenceList(raw.evidence, at, corpus, 1);
    if (isAnalyzerRefusal(evidence)) return evidence;
    if (min > 1 && evidence.value.length < min) {
      return refuseAnalyzer("answer-multi-evidence-missing", at, `a cross-unit relation needs at least ${min} evidence references (got ${evidence.value.length})`);
    }
    out.push({ kind: kind.value, direction: direction.value as RelationDirection, fromRef: from.value, toRef: to.value, labels: labels.value, note: note.value, evidence: evidence.value });
  }
  return { ok: true, value: out };
}

/** Decode ONE unit (map) answer. Every task the shard asked about must appear exactly once; the
 *  reply's corpus digest must be the one its prompt printed. */
export function decodeUnitAnswer(input: UnitDecodeInput): AnalyzerOk<DecodedUnitAnswer> | AnalyzerRefusal {
  const parsed = parseReply(input.text);
  if (isAnalyzerRefusal(parsed)) return parsed;
  const payload = parsed.value;
  const claims = claimsProblem(payload, "unit");
  if (claims) return claims;
  if (payload.schema !== TASK_UNIT_ANSWER_SCHEMA) {
    return refuseAnalyzer("answer-shape-invalid", input.shardId, `schema must be ${JSON.stringify(TASK_UNIT_ANSWER_SCHEMA)} (got ${JSON.stringify(payload.schema)})`);
  }
  if (payload.shardId !== input.shardId) {
    return refuseAnalyzer(
      "answer-wrong-shard",
      input.shardId,
      `the reply answers shard ${JSON.stringify(payload.shardId)} — a recording for another shard is not this shard's answer`,
    );
  }
  if (payload.unitId !== input.unit.unitId) {
    return refuseAnalyzer("answer-wrong-shard", input.shardId, `the reply names unit ${JSON.stringify(payload.unitId)} but this shard is ${JSON.stringify(input.unit.unitId)}`);
  }
  const expectedTasks = input.unit.taskIds
    .map((taskId) => input.corpus.byId.get(taskId))
    .filter((task): task is CorpusTask => task !== undefined);
  const expectedDigest = corpusDigestOf(expectedTasks.map(promptTaskOf), true);
  if (payload.corpusDigest !== expectedDigest) {
    return refuseAnalyzer(
      "answer-corpus-drift",
      input.shardId,
      `the reply was produced against corpus digest ${JSON.stringify(payload.corpusDigest)} but this run holds ${expectedDigest.slice(0, 16)}… — a reply recorded against other material is not a reading of this corpus`,
    );
  }
  if (!Array.isArray(payload.tasks)) return refuseAnalyzer("answer-shape-invalid", input.shardId, "tasks must be an array");
  const allowed = new Set(input.unit.taskIds);
  const seen = new Set<string>();
  const tasks: DecodedUnitTask[] = [];
  for (const [index, raw] of payload.tasks.entries()) {
    const at = `unit.tasks[${index}]`;
    if (!isPlainRecord(raw)) return refuseAnalyzer("answer-shape-invalid", at, "a task reading must be an object");
    const taskId = requiredString(raw.taskId, at, "taskId");
    if (isAnalyzerRefusal(taskId)) return taskId;
    if (!allowed.has(taskId.value)) {
      return refuseAnalyzer("answer-unknown-task", at, `task ${JSON.stringify(taskId.value)} is not in this unit (${JSON.stringify(input.unit.taskIds)}) — a unit answer may not report on another unit's task`);
    }
    if (seen.has(taskId.value)) return refuseAnalyzer("answer-shape-invalid", at, `task ${JSON.stringify(taskId.value)} is reported twice`);
    seen.add(taskId.value);
    const themeKeys = stringArray(raw.themeKeys, at, "themeKeys");
    if (isAnalyzerRefusal(themeKeys)) return themeKeys;
    const claimedStatus = optionalString(raw.claimedStatus, at, "claimedStatus");
    if (isAnalyzerRefusal(claimedStatus)) return claimedStatus;
    let development: RawDevelopment | null = null;
    if (raw.development !== undefined && raw.development !== null) {
      if (!isPlainRecord(raw.development)) return refuseAnalyzer("answer-shape-invalid", `${at}.development`, "development must be an object or null");
      const expectation = requiredString(raw.development.expectation, `${at}.development`, "expectation");
      if (isAnalyzerRefusal(expectation)) return expectation;
      const interpretation = requiredString(raw.development.interpretation, `${at}.development`, "interpretation");
      if (isAnalyzerRefusal(interpretation)) return interpretation;
      const boundary = requiredString(raw.development.currentBoundary, `${at}.development`, "currentBoundary");
      if (isAnalyzerRefusal(boundary)) return boundary;
      const evidence = resolveEvidenceList(raw.development.evidence, `${at}.development`, input.corpus, 1);
      if (isAnalyzerRefusal(evidence)) return evidence;
      development = { expectation: expectation.value, interpretation: interpretation.value, currentBoundary: boundary.value, evidence: evidence.value };
    }
    const openItems: RawOpenItem[] = [];
    if (raw.openItems !== undefined && raw.openItems !== null) {
      if (!Array.isArray(raw.openItems)) return refuseAnalyzer("answer-shape-invalid", `${at}.openItems`, "openItems must be an array");
      for (const [itemIndex, item] of raw.openItems.entries()) {
        const itemAt = `${at}.openItems[${itemIndex}]`;
        if (!isPlainRecord(item)) return refuseAnalyzer("answer-shape-invalid", itemAt, "an open item must be an object");
        const kind = requiredString(item.kind, itemAt, "kind (the source's ORIGINAL kind)");
        if (isAnalyzerRefusal(kind)) return kind;
        const question = requiredString(item.question, itemAt, "question");
        if (isAnalyzerRefusal(question)) return question;
        const reason = optionalString(item.reason, itemAt, "reason");
        if (isAnalyzerRefusal(reason)) return reason;
        const category = optionalString(item.category, itemAt, "category");
        if (isAnalyzerRefusal(category)) return category;
        const status = optionalString(item.status, itemAt, "status");
        if (isAnalyzerRefusal(status)) return status;
        const evidence = resolveEvidenceList(item.evidence, itemAt, input.corpus, 1);
        if (isAnalyzerRefusal(evidence)) return evidence;
        openItems.push({ kind: kind.value, question: question.value, reason: reason.value, category: category.value, status: status.value, evidence: evidence.value });
      }
    }
    tasks.push({ taskId: taskId.value, themeKeys: themeKeys.value, claimedStatus: claimedStatus.value, development, openItems });
  }
  const missing = input.unit.taskIds.filter((taskId) => !seen.has(taskId));
  if (missing.length > 0) {
    return refuseAnalyzer("answer-incomplete-unit", input.shardId, `the reply omits ${missing.length} task(s) of this unit: ${JSON.stringify(missing)} — a unit that answered half its tasks is not a reading`);
  }
  const unitTaskIds = new Set(input.unit.taskIds);
  const relations = relationList(payload.relations, "unit", input.corpus, {
    endpoints: (ref) => unitTaskIds.has(ref),
    minEvidence: () => 1,
    endpointProblem: (ref) => (input.corpus.byId.has(ref) ? "sits in another unit — a cross-unit relation belongs to the global pass" : "is not in the frozen corpus"),
  });
  if (isAnalyzerRefusal(relations)) return relations;
  return { ok: true, value: { shardId: input.shardId, unitId: input.unit.unitId, tasks, relations: relations.value } };
}

// ── the synthesis answer ────────────────────────────────────────────────────────────────

export interface SynthesisDecodeInput {
  shardId: string;
  corpus: TaskCorpus;
  /** The decoded unit answers — the reduce's input, and the set the reply must not drop. */
  units: ReadonlyArray<{ unitId: string; taskIds: readonly string[]; relations: readonly RawRelation[] }>;
  /** reply text */
  text: string | null | undefined;
}

const COVERAGE_CLAIM_KEYS = ["coverage", "sources", "families", "evaluatedFamilies"] as const;

/** A reply may report NO coverage at all; if it tries, every entry is checked against what this
 *  analysis actually collected. A family the analysis never read can therefore never appear as
 *  `evaluated-zero` — 「未采集」 and 「采集了零条」 may not be the same answer. */
function coverageClaimProblem(payload: Record<string, unknown>, corpus: TaskCorpus): AnalyzerRefusal | null {
  for (const key of COVERAGE_CLAIM_KEYS) {
    if (!(key in payload)) continue;
    const claim = payload[key];
    const entries = Array.isArray(claim) ? claim : [claim];
    for (const entry of entries) {
      if (isPlainRecord(entry) && typeof entry.source === "string") {
        if (!(SOURCE_KINDS as readonly string[]).includes(entry.source)) {
          return refuseAnalyzer("answer-fabricated-coverage", `${key}.source`, `${JSON.stringify(entry.source)} is not a contract source family`);
        }
        if (entry.source !== "task") {
          return refuseAnalyzer(
            "answer-fabricated-coverage",
            `${key}.${entry.source}`,
            `the reply reports a reading for the ${JSON.stringify(entry.source)} family, which this task-only analysis did NOT collect — an uncollected family has no count and may not be reported as evaluated (⛔ especially not as evaluated-zero)`,
          );
        }
        if (entry.state !== undefined) {
          const expected = corpus.tasks.length === 0 ? "evaluated-zero" : "evaluated-nonzero";
          if (entry.state !== expected) {
            return refuseAnalyzer("answer-fabricated-coverage", `${key}.task.state`, `the task family was read as ${expected} (${corpus.tasks.length} task(s)); the reply claims ${JSON.stringify(entry.state)}`);
          }
        }
        if (entry.recordCount !== undefined && entry.recordCount !== corpus.tasks.length) {
          return refuseAnalyzer("answer-fabricated-coverage", `${key}.task.recordCount`, `the frozen task family holds ${corpus.tasks.length} record(s); the reply claims ${JSON.stringify(entry.recordCount)}`);
        }
        continue;
      }
      if (isPlainRecord(entry)) {
        const named = Object.keys(entry).filter((source) => (SOURCE_KINDS as readonly string[]).includes(source));
        if (named.length > 0) {
          return refuseAnalyzer(
            "answer-fabricated-coverage",
            `${key}`,
            `the reply claims coverage for ${JSON.stringify(named)} — this analysis collects the \`task\` family only, so no other family may appear as a reading`,
          );
        }
      }
    }
  }
  return null;
}

export interface SynthesisCheckInput {
  shardId: string;
  corpus: TaskCorpus;
  units: ReadonlyArray<{ unitId: string; taskIds: readonly string[]; relations: readonly RawRelation[] }>;
  payload: Record<string, unknown>;
}

/** Decode the GLOBAL (reduce) answer from TEXT: parse, refuse claims-encoded structure, then judge the
 *  payload against the corpus and the unit readings. */
export function decodeSynthesisAnswer(input: SynthesisDecodeInput): AnalyzerOk<DecodedSynthesisAnswer> | AnalyzerRefusal {
  const parsed = parseReply(input.text);
  if (isAnalyzerRefusal(parsed)) return parsed;
  const claims = claimsProblem(parsed.value, "synthesis");
  if (claims) return claims;
  return checkSynthesisPayload({ shardId: input.shardId, corpus: input.corpus, units: input.units, payload: parsed.value });
}

/** Judge an ALREADY-PARSED global payload. The runtime decodes each shard in isolation, so the
 *  cross-shard half of the reduce (every unit relation carried forward) is re-judged HERE, in
 *  `assemble`, against the unit answers that actually arrived. */
export function checkSynthesisPayload(input: SynthesisCheckInput): AnalyzerOk<DecodedSynthesisAnswer> | AnalyzerRefusal {
  const payload = input.payload;
  if (payload.schema !== TASK_SYNTHESIS_ANSWER_SCHEMA) {
    return refuseAnalyzer("answer-shape-invalid", input.shardId, `schema must be ${JSON.stringify(TASK_SYNTHESIS_ANSWER_SCHEMA)} (got ${JSON.stringify(payload.schema)})`);
  }
  if (payload.shardId !== input.shardId) {
    return refuseAnalyzer("answer-wrong-shard", input.shardId, `the reply answers shard ${JSON.stringify(payload.shardId)}`);
  }
  const expectedDigest = corpusDigestOf(input.corpus.tasks.map(promptTaskOf), false);
  if (payload.corpusDigest !== expectedDigest) {
    return refuseAnalyzer(
      "answer-corpus-drift",
      input.shardId,
      `the reply was produced against corpus digest ${JSON.stringify(payload.corpusDigest)} but this run holds ${expectedDigest.slice(0, 16)}…`,
    );
  }
  const coverageProblem = coverageClaimProblem(payload, input.corpus);
  if (coverageProblem) return coverageProblem;
  if (!Array.isArray(payload.themes)) return refuseAnalyzer("answer-shape-invalid", input.shardId, "themes must be an array");
  const themes: RawTheme[] = [];
  const keys = new Set<string>();
  for (const [index, raw] of payload.themes.entries()) {
    const at = `synthesis.themes[${index}]`;
    if (!isPlainRecord(raw)) return refuseAnalyzer("answer-shape-invalid", at, "a theme must be an object");
    const key = requiredString(raw.key, at, "key");
    if (isAnalyzerRefusal(key)) return key;
    if (keys.has(key.value)) return refuseAnalyzer("answer-duplicate-theme", at, `theme key ${JSON.stringify(key.value)} is used twice — two themes are two subjects, never one merged by name`);
    keys.add(key.value);
    const title = optionalString(raw.title, at, "title");
    if (isAnalyzerRefusal(title)) return title;
    const summary = optionalString(raw.summary, at, "summary");
    if (isAnalyzerRefusal(summary)) return summary;
    if (title.value === null && summary.value === null) {
      return refuseAnalyzer("answer-shape-invalid", at, `theme ${JSON.stringify(key.value)} carries neither title nor summary — a theme with no name says nothing`);
    }
    const labels = stringArray(raw.labels, at, "labels");
    if (isAnalyzerRefusal(labels)) return labels;
    if (labels.value.length === 0) return refuseAnalyzer("answer-unlabelled-member", at, `theme ${JSON.stringify(key.value)} carries no label — a label cluster with no label is not a theme`);
    if (new Set(labels.value).size !== labels.value.length) {
      return refuseAnalyzer("answer-shape-invalid", at, `theme ${JSON.stringify(key.value)} repeats a label — a many-label theme keeps each label once`);
    }
    if (!Array.isArray(raw.members) || raw.members.length === 0) {
      return refuseAnalyzer("answer-shape-invalid", at, `theme ${JSON.stringify(key.value)} must name at least one member`);
    }
    const members: Array<{ taskId: string; labels: string[] }> = [];
    const memberIds = new Set<string>();
    for (const [memberIndex, member] of raw.members.entries()) {
      const memberAt = `${at}.members[${memberIndex}]`;
      if (!isPlainRecord(member)) return refuseAnalyzer("answer-shape-invalid", memberAt, "a member must be an object {taskId, labels}");
      const taskId = requiredString(member.taskId, memberAt, "taskId");
      if (isAnalyzerRefusal(taskId)) return taskId;
      if (memberIds.has(taskId.value)) return refuseAnalyzer("answer-shape-invalid", memberAt, `task ${JSON.stringify(taskId.value)} is listed twice in one theme`);
      memberIds.add(taskId.value);
      const task = input.corpus.byId.get(taskId.value);
      if (!task) return refuseAnalyzer("answer-unknown-task", memberAt, `task ${JSON.stringify(taskId.value)} is not in the frozen corpus`);
      const memberLabels = stringArray(member.labels, memberAt, "labels");
      if (isAnalyzerRefusal(memberLabels)) return memberLabels;
      if (memberLabels.value.length === 0) {
        return refuseAnalyzer("answer-unlabelled-member", memberAt, `member ${JSON.stringify(taskId.value)} carries no label — the member's ORIGINAL labels are what put it in the theme`);
      }
      for (const label of memberLabels.value) {
        if (!task.labels.includes(label)) {
          return refuseAnalyzer(
            "answer-unlabelled-member",
            memberAt,
            `member ${JSON.stringify(taskId.value)} claims label ${JSON.stringify(label)} but the frozen row carries ${JSON.stringify(task.labels)} — a member's label set is READ, never assigned`,
          );
        }
      }
      members.push({ taskId: taskId.value, labels: memberLabels.value });
    }
    const memberLabelUnion = new Set(members.flatMap((member) => member.labels));
    for (const label of labels.value) {
      if (!memberLabelUnion.has(label)) {
        return refuseAnalyzer(
          "answer-theme-basis-mismatch",
          at,
          `theme ${JSON.stringify(key.value)} labels itself ${JSON.stringify(label)} but no member carries it — the cluster's labels must come from its members`,
        );
      }
    }
    if (!isPlainRecord(raw.basis)) return refuseAnalyzer("answer-shape-invalid", at, "basis must be an object {kind, value}");
    const basisKind = requiredString(raw.basis.kind, `${at}.basis`, "kind");
    if (isAnalyzerRefusal(basisKind)) return basisKind;
    if (!["label", "dependency-edge", "none"].includes(basisKind.value)) {
      return refuseAnalyzer("answer-shape-invalid", `${at}.basis`, `kind must be label|dependency-edge|none (got ${JSON.stringify(basisKind.value)})`);
    }
    const basisValue = optionalString(raw.basis.value, `${at}.basis`, "value");
    if (isAnalyzerRefusal(basisValue)) return basisValue;
    if (basisKind.value === "label") {
      if (basisValue.value === null) return refuseAnalyzer("answer-theme-basis-mismatch", `${at}.basis`, "a label basis must name the label");
      for (const member of members) {
        if (!member.labels.includes(basisValue.value)) {
          return refuseAnalyzer(
            "answer-theme-basis-mismatch",
            `${at}.basis`,
            `theme ${JSON.stringify(key.value)} is grouped by label ${JSON.stringify(basisValue.value)} but member ${JSON.stringify(member.taskId)} does not carry it`,
          );
        }
      }
    } else if (basisKind.value === "dependency-edge") {
      if (basisValue.value === null) return refuseAnalyzer("answer-theme-basis-mismatch", `${at}.basis`, "a dependency-edge basis must name the edge (from->to)");
      const [from, to] = basisValue.value.split("->");
      const source = from === undefined ? undefined : input.corpus.byId.get(from.trim());
      if (!source || to === undefined || !source.dependsOn.includes(to.trim())) {
        return refuseAnalyzer(
          "answer-theme-basis-mismatch",
          `${at}.basis`,
          `the frozen corpus carries no dependency edge ${JSON.stringify(basisValue.value)} — a basis must be a frozen fact, ⛔ never an assertion`,
        );
      }
    }
    const evidence = resolveEvidenceList(raw.evidence, at, input.corpus, 1);
    if (isAnalyzerRefusal(evidence)) return evidence;
    themes.push({ key: key.value, title: title.value, summary: summary.value, labels: labels.value, members, basis: { kind: basisKind.value as "label" | "dependency-edge" | "none", value: basisValue.value }, evidence: evidence.value });
  }
  const unitByTask = new Map<string, string>();
  for (const unit of input.units) for (const taskId of unit.taskIds) unitByTask.set(taskId, unit.unitId);
  const relations = relationList(payload.relations, "synthesis", input.corpus, {
    // An endpoint is a frozen task OR a theme key this answer listed. The UNIT each task belongs to
    // only decides how many evidence refs a relation needs — and when this payload is checked in
    // isolation (decode time, before the other shards are read) that set is empty, so the cross-unit
    // rule is re-judged by `assemble` with the units that actually arrived.
    endpoints: (ref) => keys.has(ref) || input.corpus.byId.has(ref),
    minEvidence: (fromRef, toRef) => {
      if (keys.has(fromRef) || keys.has(toRef)) return 2;
      const fromUnit = unitByTask.get(fromRef);
      const toUnit = unitByTask.get(toRef);
      return fromUnit !== undefined && toUnit !== undefined && fromUnit !== toUnit ? 2 : 1;
    },
    endpointProblem: (ref) => "is neither a frozen task nor a theme key listed in this answer",
  });
  if (isAnalyzerRefusal(relations)) return relations;
  const decoded: DecodedSynthesisAnswer = { shardId: input.shardId, themes, relations: relations.value };
  const reduceProblem = checkSynthesisReduce(decoded, { shardId: input.shardId, corpus: input.corpus, units: input.units });
  if (reduceProblem !== null) return reduceProblem;
  return { ok: true, value: decoded };
}

export interface SynthesisReduceInput {
  shardId: string;
  corpus: TaskCorpus;
  units: ReadonlyArray<{ unitId: string; taskIds: readonly string[]; relations: readonly RawRelation[] }>;
}

/**
 * THE REDUCE'S OWN VERDICT, over an ALREADY-DECODED global payload.
 *
 * Split from `checkSynthesisPayload` on purpose: the runtime decodes each shard in isolation, so the
 * cross-shard half of the judgement (nothing a unit recorded may be dropped) can only run where the
 * unit answers exist — `assemble`. Two entry points, ONE rule set, so the same payload is judged the
 * same way at decode time and at reduce time.
 */
export function checkSynthesisReduce(decoded: DecodedSynthesisAnswer, input: SynthesisReduceInput): AnalyzerRefusal | null {
  if (!isPlainRecord(decoded) || !Array.isArray(decoded.relations) || !Array.isArray(decoded.themes)) {
    return refuseAnalyzer("answer-shape-invalid", input.shardId, "the decoded synthesis payload must carry themes[] and relations[]");
  }
  if (decoded.themes.length === 0 && decoded.relations.length === 0 && input.corpus.tasks.length > 0) {
    return refuseAnalyzer(
      "answer-empty-synthesis",
      input.shardId,
      `the global pass returned neither a theme nor a relation over ${input.corpus.tasks.length} frozen task(s) — an empty synthesis is not a reading of a non-empty corpus`,
    );
  }
  // A CROSS-UNIT RELATION NEEDS TWO EVIDENCE REFS (one per side): a single quote cannot show that
  // two units' material was actually joined.
  const unitByTask = new Map<string, string>();
  for (const unit of input.units) for (const taskId of unit.taskIds) unitByTask.set(taskId, unit.unitId);
  for (const relation of decoded.relations) {
    const fromUnit = unitByTask.get(relation.fromRef);
    const toUnit = unitByTask.get(relation.toRef);
    const crossUnit = fromUnit !== undefined && toUnit !== undefined && fromUnit !== toUnit;
    if (crossUnit && relation.evidence.length < 2) {
      return refuseAnalyzer(
        "answer-multi-evidence-missing",
        input.shardId,
        `the cross-unit relation ${relation.kind} ${relation.fromRef}->${relation.toRef} carries ${relation.evidence.length} evidence reference(s); a relation that spans two units needs one citation per side`,
      );
    }
  }
  // THE REDUCE MUST NOT DROP: every relation a unit recorded is carried again, with the same
  // kind/direction/endpoints. A synthesis that silently omits one is a lossy domain report.
  const carried = new Set(decoded.relations.map((relation) => `${relation.kind}|${relation.direction}|${relation.fromRef}|${relation.toRef}`));
  for (const unit of input.units) {
    for (const relation of unit.relations) {
      const key = `${relation.kind}|${relation.direction}|${relation.fromRef}|${relation.toRef}`;
      if (!carried.has(key)) {
        return refuseAnalyzer(
          "answer-omitted-relation",
          input.shardId,
          `unit ${JSON.stringify(unit.unitId)} recorded the relation ${key} and the global pass dropped it — the synthesis reduces the units, it does not discard them`,
        );
      }
    }
  }
  return null;
}

/** The canonical digest of a decoded payload — what the shard store's `digest` records, so a
 *  recorded reply and the payload it decodes to stay bound by content. */
export function payloadDigest(payload: unknown): string {
  return sha256Hex(canonicalJson(payload));
}

/** A stable subject for a task id (the contract's resolved-subject shape for a task-level item). */
export function taskSubject(taskId: string): SubjectRef {
  return { localId: taskId, state: "resolved", subjectId: taskId, label: taskId };
}

/** A stable subject for a theme key (a proposed cluster — still a resolved report-local subject). */
export function themeSubject(key: string, title: string | null): SubjectRef {
  return { localId: `theme:${key}`, state: "resolved", subjectId: `theme:${key}`, label: title };
}

export type { TemporalReading, SourceKind };
