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
//   answer-relation-direction-contradicts-frozen
//                                a GLOBAL-pass `depends_on` edge points AGAINST the frozen
//                                `dependsOn` field
//   answer-multi-evidence-missing a cross-unit relation carries fewer than two evidence refs
//   answer-omitted-relation      the global pass dropped a relation a unit pass recorded
//   answer-fabricated-coverage   the reply claims a coverage reading it cannot have made
//   answer-unlabelled-member     a theme member carries a label the frozen row does not have
//   answer-theme-basis-mismatch  a theme's stated basis (label/edge) is not true of its members
//   answer-basis-not-a-label     a LABEL basis value is not one readable label token (a FORMAT reading)
//   answer-basis-partial-label   the named label is real and carried by SOME members only (a FACT reading)
//   answer-edge-syntax-invalid   a dependency-edge basis value is not ONE edge in a declared spelling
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
  evidenceRefOfFact,
  evidenceRefTaskIds,
  hasMixedReferenceKinds,
  isFactReferenceObject,
  readFactReference,
  resolveFactReference,
} from "./fact-evidence.ts";
import {
  TASK_SECTION_EXCERPT_CHARS,
  TASK_SYNTHESIS_ANSWER_SCHEMA,
  TASK_UNIT_ANSWER_SCHEMA,
  promptTaskOf,
  corpusDigestOf,
  synthesisFactMaterial,
  unitFactMaterial,
  type CorpusSection,
  type CorpusTask,
  type SynthesisUnitInput,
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
  /** Present ⇔ the reply asserted numbers/membership. Absent is NOT zero claims (硬规则 6). */
  counts?: QuantitativeCount[];
  scope?: UnitScopeClaim[];
}

// ── the quantitative claims (task gap-domain-history-structured-quantitative-claims) ──────────
// TWO families, because they answer two questions the prose used to answer alone:
//   `counts` — 「这个族有几条」  (a FAMILY TOTAL, checked against the frozen family's recordCount)
//   `scope`  — 「这个主题在不在本 unit」 (a MEMBERSHIP, checked against the frozen unit)
// ⛔ Both are OPTIONAL: a reply that asserts neither reads exactly as it did before, so no existing
// recording's payload digest moves. Present ⇒ judged; absent ⇒ nothing to judge (⛔ never a pass).

/** One asserted count — `{family, value}` and NOTHING ELSE (task
 *  gap-domain-history-counts-drop-refs). A count is a FAMILY TOTAL: 「这个族有几条」, checked against
 *  the frozen family's own `recordCount`. ⛔ There is exactly ONE legal spelling for a count.
 *
 *  ── WHY THE SECOND SPELLING WENT (`refs`, removed 2027-01-01) ───────────────────────────────
 *  This interface used to carry `refs: string[] | null`, the reply's OWN enumeration, so one field
 *  had two readings (「the family's size」 and 「how many of these records」) and a run paid for it:
 *  `refs: []` counted zero (rep-20270101T121437Z-d2948b, 70,526 tokens); `refs: ["t…"]` was judged by
 *  the translator BEFORE the token was resolved to a frozen id, so every refs-bearing count was
 *  unverifiable (the run this change unblocks); and the shape printed a third spelling the judge
 *  refused (rep-20270101T123252Z-f6f62e). Meanwhile the defects `counts` exists to kill are FAMILY
 *  counts (「两次 attempt」, 「五个文件」) and unit MEMBERSHIP (「本 unit 之外」) — neither needs an
 *  enumerated list, and `scope` already carries membership properly. So the field keeps ONE meaning:
 *  a count is a family total, and a payload that still says `refs` is refused BY NAME rather than
 *  read as a spelling this validator does not see. */
export interface QuantitativeCount {
  family: SourceKind;
  value: number;
}

/** One asserted membership. `subject` is a frozen task id; `inUnit` says whether it sits inside the
 *  unit this answer is about. The adverse claims this field replaces (`rel:c79eff9b93b26135`,
 *  `open:goal-commit-attempt-facts#2`) were exactly this sentence, written in prose, unwitnessed. */
export interface UnitScopeClaim {
  subject: string;
  inUnit: boolean;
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
  /** Same optionality as the unit answer: absent ⇔ the reply asserted no number/membership. */
  counts?: QuantitativeCount[];
  scope?: UnitScopeClaim[];
}

// ── JSON extraction ──────────────────────────────────────────────────────────────────────

interface StructureScan {
  /** The first non-whitespace character (⛔ `{` alone is not enough: a leading `[` answers a LIST). */
  first: string;
  /** The byte index just past the closing bracket, or `null` when the structure never closes. */
  closedAt: number | null;
  /** Non-whitespace follows the closing bracket. */
  trailing: boolean;
}

/** Scan the reply's structure WITHOUT repairing anything: brace depth outside string literals, the
 *  index it closes at, and whether anything follows. This is what lets 「截断」、「追加了第二份文档」
 *  and 「根本不是 JSON」 be three different readings instead of one guess (硬规则 3b). */
function scanStructure(text: string): StructureScan {
  let depth = 0;
  let inString = false;
  let escaped = false;
  let started = false;
  let closedAt: number | null = null;
  const firstNonSpace = text.search(/\S/);
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (!started) {
      if (/\s/.test(char)) continue;
      started = true;
    }
    if (closedAt !== null) continue;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "{" || char === "[") depth += 1;
    else if (char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) closedAt = index + 1;
    }
  }
  const first = firstNonSpace === -1 ? "" : text[firstNonSpace];
  const trailing = closedAt === null ? false : text.slice(closedAt).trim() !== "";
  return { first, closedAt, trailing };
}

/** Extract ONE JSON object from a reply — and only ONE. Accepted: the WHOLE reply is a JSON object,
 *  or the WHOLE reply is one fenced ```json block holding a JSON object. ⛔ Rejected (by the caller's
 *  named refusal, never silently repaired): a LIST-wrapped object, and an object followed by more
 *  content — brace-slicing used to turn both of those into 「a valid answer」 (S5). */
export function extractJsonObject(text: string): string | null {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const direct = parseWhole(trimmed);
  if (direct.state === "ok") return isPlainRecord(direct.value) ? JSON.stringify(direct.value) : null;
  // ONE fenced block, and nothing outside it. A fence with prose around it is not a reply we can
  // trust to be the whole answer either.
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/i.exec(trimmed);
  if (fenced && typeof fenced[1] === "string") {
    const inner = parseWhole(fenced[1].trim());
    if (inner.state === "ok" && isPlainRecord(inner.value)) return JSON.stringify(inner.value);
  }
  return null;
}

function parseWhole(text: string): { state: "ok"; value: unknown } | { state: "error"; message: string } {
  try {
    return { state: "ok", value: JSON.parse(text) };
  } catch (error) {
    return { state: "error", message: (error as Error).message ?? "" };
  }
}

/** A parse failure split into the readings a caller must be able to tell apart: a CUT-OFF reply, a
 *  reply that carries a valid JSON value which is NOT an object (a list-wrapped answer), a reply that
 *  carries MORE THAN ONE document, and text that is simply not JSON.
 *
 *  EXPORTED for the COMPACT protocol (`compact-answer.ts`): 「the bytes are not a JSON object」 must be
 *  read the SAME way whichever answer contract the reply declares. A second parser beside this one
 *  would let a truncated compact reply be reported as something other than `answer-truncated`. */
export function parseReply(text: unknown): AnalyzerOk<Record<string, unknown>> | AnalyzerRefusal {
  if (typeof text !== "string" || text.trim() === "") {
    return refuseAnalyzer("answer-absent", "task-reply", "the reply carries no text — nothing was recorded for this shard");
  }
  const extracted = extractJsonObject(text);
  if (extracted !== null) return { ok: true, value: JSON.parse(extracted) as Record<string, unknown> };
  const trimmed = text.trim();
  const scan = scanStructure(trimmed);
  const whole = scan.closedAt !== null && !scan.trailing ? parseWhole(trimmed) : { state: "error" as const, message: "" };
  if (whole.state === "ok" && !isPlainRecord(whole.value)) {
    return refuseAnalyzer(
      "answer-not-an-object",
      "task-reply",
      `the reply is valid JSON but not ONE OBJECT (it starts with ${JSON.stringify(scan.first)}) — a list-wrapped or scalar answer is refused, ⛔ never unwrapped into a payload`,
    );
  }
  if (scan.closedAt !== null && scan.trailing) {
    return refuseAnalyzer(
      "answer-malformed-json",
      "task-reply",
      "the reply carries MORE THAN ONE JSON document (a complete structure followed by more content) — an answer is ONE object, ⛔ never sliced out of a longer stream",
    );
  }
  if (scan.closedAt === null && (scan.first === "{" || scan.first === "[")) {
    return refuseAnalyzer(
      "answer-truncated",
      "task-reply",
      "the reply ends before its JSON closes; a cut-off answer is a TRUNCATED reading, never an empty one",
    );
  }
  const direct = parseWhole(trimmed);
  const message = direct.state === "error" ? direct.message : "";
  return refuseAnalyzer("answer-malformed-json", "task-reply", `the reply is not JSON (${message || "the reply carries no JSON object"})`);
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
  /** The reply's DECLARATION that it read only the section's prefix (task
   *  gap-domain-history-truncated-citation-must-declare-prefix). Read here, JUDGED in `resolveRef`
   *  against the frozen section's own length — ⛔ never trusted as a fact about the material. */
  readPrefix: boolean;
}

function readRef(value: unknown, subject: string, index: number): AnalyzerOk<RefInput> | AnalyzerRefusal {
  const at = `${subject}.evidence[${index}]`;
  if (!isPlainRecord(value)) {
    return refuseAnalyzer(
      "answer-shape-invalid",
      at,
      "an evidence reference must be an object — either a frozen section {taskId, section, excerptHash} or a frozen fact {source, factId, rawHash}",
    );
  }
  const taskId = requiredString(value.taskId, at, "taskId");
  if (isAnalyzerRefusal(taskId)) return taskId;
  const section = requiredString(value.section, at, "section (the heading as the frozen body writes it)");
  if (isAnalyzerRefusal(section)) return section;
  const scope = value.workspaceScope;
  if (scope !== undefined && scope !== null && typeof scope !== "string") {
    return refuseAnalyzer("answer-cross-scope-ref", at, "workspaceScope must be a string or null");
  }
  // ⛔ `readPrefix` is a BOOLEAN declaration, not a truthy value: `"yes"` / `1` / `null` are the shape
  // error they look like, so a reply cannot satisfy the declaration with something the codec reads
  // one way and a report prints another.
  const declared = value.readPrefix;
  if (declared !== undefined && declared !== null && typeof declared !== "boolean") {
    return refuseAnalyzer(
      "answer-shape-invalid",
      `${at}.readPrefix`,
      "readPrefix is a boolean declaration (`true` ⇔ 「the prompt showed me only this section's prefix」); ⛔ a string, a number or an explicit null does not declare anything",
    );
  }
  return {
    ok: true,
    value: {
      taskId: taskId.value,
      section: section.value,
      excerptHash: typeof value.excerptHash === "string" ? value.excerptHash : null,
      workspaceScope: typeof scope === "string" ? scope : null,
      readPrefix: declared === true,
    },
  };
}

/**
 * Build the typed `EvidenceRef` for ONE verified frozen section. ⛔ EXPORTED so the COMPACT protocol
 * cites through the SAME builder: a v4 reply (`{taskId, section, excerptHash}`) and a v5 reply
 * (`"s7f3a12-03"`) that name the same section must decode to BYTE-IDENTICAL spans. Two builders
 * would make 「the short id reconstructs the exact original span/hash」 a claim about two functions
 * agreeing, which is exactly the kind of equality that stops being true silently.
 */
export function evidenceRefOfSection(
  corpus: TaskCorpus,
  taskId: string,
  section: CorpusSection,
  selector: string,
  index: number,
): EvidenceRef {
  const frozenHash = section.excerptHash as string;
  return {
    evidenceId: `ev:${taskId}:${selector}#${index}`,
    locator: { workspaceScope: corpus.scope, source: "task", ref: taskId, selector },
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
  };
}

function resolveRef(
  value: unknown,
  subject: string,
  index: number,
  corpus: TaskCorpus,
  citationMode: CitationContractMode = "live",
): AnalyzerOk<EvidenceRef> | AnalyzerRefusal {
  const at = `${subject}.evidence[${index}]`;
  // ── TWO ADMISSIBLE EVIDENCE KINDS, ONE RESOLVER (task gap-domain-history-compact-fact-citations)
  // A fact reference is discriminated BY POSITION (see `fact-evidence.ts`), never by resemblance. A
  // reference that carries BOTH sides is refused instead of having one side silently preferred — a
  // citation of two uncertain things is a citation of nothing.
  if (hasMixedReferenceKinds(value)) {
    return refuseAnalyzer(
      "answer-shape-invalid",
      at,
      "an evidence reference carries BOTH a section citation ({taskId, section, excerptHash}) and a fact citation ({source, factId, rawHash}) — one reference cites ONE frozen object",
    );
  }
  if (isFactReferenceObject(value)) {
    const read = readFactReference(value, at);
    if (isAnalyzerRefusal(read)) return read;
    const resolved = resolveFactReference(corpus, read.value, at);
    if (isAnalyzerRefusal(resolved)) return resolved;
    return { ok: true, value: evidenceRefOfFact(resolved.value, { scope: corpus.scope, observedAt: corpus.observedAt }) };
  }
  const read = readRef(value, subject, index);
  if (isAnalyzerRefusal(read)) return read;
  const ref = read.value;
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
  // ── ONE HEADING, MANY OCCURRENCES (task gap-domain-history-duplicate-heading-addressability) ──
  // A frozen task body can carry the SAME heading twice (the real corpus's
  // `gap-domain-history-real-project-evaluation` has two `## Needs-Human` sections). A v4-style
  // citation names (taskId, heading, excerptHash) and NOT a position, so the occurrence must be
  // decided by the HASH the reply carries — `find(heading)` would hand every citation of that
  // heading the FIRST occurrence and refuse a correct citation of the second one as
  // `answer-excerpt-mismatch`, a false claim about the reply's bytes.
  const candidates = task.sections.filter((candidate) => candidate.heading === ref.section && candidate.excerptHash !== null);
  if (candidates.length === 0) {
    return refuseAnalyzer(
      "answer-missing-ref",
      at,
      `task ${JSON.stringify(ref.taskId)} carries no frozen section heading ${JSON.stringify(ref.section)} — a citation must name a section the artifact actually froze`,
    );
  }
  if (ref.excerptHash === null) {
    return refuseAnalyzer("answer-unresolved-ref", at, `the reference does not carry the excerptHash of ${JSON.stringify(ref.section)} — a citation without a hash cannot be checked`);
  }
  // Accept the raw-span hash the prompt printed, OR the section's canonical content hash (the
  // contract's own `DomainTaskSection.contentHash`) — the two name the SAME frozen section, and a
  // caller that copies either is citing the right bytes. Anything else is a mismatch.
  const canonicalOf = (candidate: CorpusSection): string | null =>
    candidate.contentHash === null ? null : candidate.contentHash.replace(/^sha256:/, "");
  const matches = candidates.filter((candidate) => {
    if (ref.excerptHash === candidate.excerptHash) return true;
    const canonical = canonicalOf(candidate);
    return canonical !== null && ref.excerptHash === canonical;
  });
  if (matches.length === 0) {
    const carried = candidates
      .map((candidate) => `${String(candidate.excerptHash).slice(0, 12)}…`)
      .join(", ");
    return refuseAnalyzer(
      "answer-excerpt-mismatch",
      at,
      `excerptHash ${JSON.stringify(ref.excerptHash)} is neither the frozen excerpt hash nor the section's canonical content hash of ANY of the ${candidates.length} frozen section(s) heading ${JSON.stringify(ref.section)} in ${JSON.stringify(ref.taskId)} (carried: ${carried}) — a cited excerpt must hash the bytes it points at`,
    );
  }
  // MORE THAN ONE match is only possible when two occurrences of one heading carry BYTE-IDENTICAL
  // excerpts: their excerpt hashes are equal by construction, and a v4 citation carries nothing that
  // could tell them apart. The frozen corpus order decides (a stated, deterministic rule), and the
  // bytes such a citation quotes are the same either way. ⛔ It is never a rescan for 「a section
  // with this heading」 — every candidate already matched the hash the reply carried.
  const section = matches[0];
  const resolved = evidenceRefOfSection(corpus, ref.taskId, section, ref.section, index);
  // ── 「I WAS SHOWN ONLY A PREFIX」 IS A FACT THE REPLY MUST DECLARE AND THIS JUDGE CAN CHECK ──────
  // (task gap-domain-history-truncated-citation-must-declare-prefix)
  // The prompt prints a section as its first `TASK_SECTION_EXCERPT_CHARS` characters (`excerptTruncated`
  // in the material), while the citation below resolves to the WHOLE frozen span — so a citation of a
  // long section makes an assertion about bytes the reply never saw, and it LOOKS complete. A prompt
  // rule forbidding that (v10) measurably did not work: three published reports asserted 「the record
  // never states X」 about sections whose X sits one window past where the reply stopped (plantuml
  // `open:gap-compound-layout-proportion#0` at char 637/788, plantuml
  // `open:gap-placement-strategy-encapsulation#0` at char 1087/1535, wesep `dev:wesep-web-runtime`
  // about a COMPLETE 1854-char section). So the boundary is now a FIELD the reply must set and this
  // judge verifies — ⛔ the window itself is NOT widened (moving the wall does not fix
  // 「asserting beyond your view」), and ⛔ a citation at or under the window is untouched.
  const sectionChars = typeof section.excerpt === "string" ? section.excerpt.length : 0;
  const window = TASK_SECTION_EXCERPT_CHARS;
  const overWindow = sectionChars > window;
  // ── THE BOUNDARY IS COMPUTED, ⛔ NOT ASKED FOR (task gap-domain-history-counts-drop-refs) ──────
  // The prompt prints a section as its first `TASK_SECTION_EXCERPT_CHARS` characters, and WHICH
  // sections those are is a property of the FROZEN material — this decoder knows it exactly, the reply
  // does not. Asking the reply to declare it made the answer depend on a comparison the model cannot
  // make: measured across three paid runs (`rep-20270101T173416Z-b9bd17` u003 at 48,820 + 4,529,
  // `rep-20270101T161808Z-4a8448` u003 at 57,822, `rep-20270101T173215Z-eeb1bf` u002 at 25,141) the
  // reply declared a prefix on a section that FITS (`answer-prefix-declaration-unfounded`) and then
  // omitted it on a 612-char one (`answer-truncated-citation-undeclared`) — the same shard, both ways
  // wrong, because 612 and 600 are indistinguishable in the printed excerpt.
  // So neither spelling is refused here: the boundary is ANNOTATED from the frozen lengths for every
  // citation of an over-window section, and a written declaration is IGNORED (its SHAPE is still
  // checked upstream — a malformed field is a spelling error, ⛔ never silently dropped).
  // ── THE BOUNDARY IS MEASURED FROM THE FROZEN SECTION, ⛔ NEVER TAKEN FROM THE REPLY ───────────
  // The reply's `readPrefix: true` is a DECLARATION; the numbers printed beside it are the codec's own
  // reading of the frozen section against the shipping window, so a report cannot print a softer
  // boundary than the material has.
  //
  // ⛔ A HISTORICAL REPLAY IS NOT ANNOTATED. Its whole property is that it decodes to the SAME answer
  // the earlier codec produced for the same bytes — and the answer object is not inert: it is folded
  // into a synthesis prompt's `corpusDigest` (the reduce's binding). Adding a field there moved that
  // digest and broke the retained paid campaign's own replay (`CORPUS-DIGEST-MOVED`). So the boundary
  // is recorded exactly where the declaration was required AND made: a LIVE answer.
  return {
    ok: true,
    // ⛔ `overWindow` ALONE decides the annotation now — not `overWindow && the reply declared it`.
    // The qualifier is printed because the material has a boundary, ⛔ not because the reply admitted
    // one; `citationMode` still keeps a HISTORICAL replay unannotated, because its answer object is
    // folded into the reduce's `corpusDigest` and must stay the object the earlier codec produced.
    value: overWindow && citationMode === "live" ? { ...resolved, readPrefix: { shownChars: window, sectionChars } } : resolved,
  };
}

/**
 * WHOSE CONTRACT JUDGES A CITATION'S PREFIX DECLARATION (task
 * gap-domain-history-truncated-citation-must-declare-prefix).
 *
 *  · `live` (the default, and the only mode the run path ever uses) — the reply is being read as an
 *    answer to THIS contract, which ASKED for the declaration, so an over-window citation that omits
 *    it is refused and a declaration the material does not support is refused too.
 *  · `historical` — the caller is REPLAYING bytes a model produced under an EARLIER contract, before
 *    `readPrefix` existed. The acceptance is history: the replay exists to re-derive hashes, spans and
 *    the SAME answer object, ⛔ not to re-ask a question that reply was never given. Nothing is hidden
 *    by it — the reply is not re-judged as an answer to today's contract, which is exactly what the
 *    codec version axis says (`compact/v4` is not `compact/v3`).
 *
 * ⛔ It is an explicit caller decision, never inferred from the reply: a reply cannot declare itself
 * historical, or every reply could escape the check by looking old.
 */
export type CitationContractMode = "live" | "historical";

/**
 * Resolve an evidence ARRAY.
 *
 * `requiredTaskId` is the task a TASK-SPECIFIC statement belongs to (a development, an open item), or
 * `null` where the slot is not about one task (a theme, a relation). It exists because a FACT carries
 * its own declared task association and a section carries its owner: citing a fact about ANOTHER task
 * in `development` of this one would be a citation of the wrong bytes, and the array length would not
 * notice. ⛔ Section citations keep the v4 semantics exactly (any frozen section resolves) — the rule
 * is applied only where the frozen material itself declares an association.
 */
function resolveEvidenceList(
  value: unknown,
  subject: string,
  corpus: TaskCorpus,
  min: number,
  requiredTaskId: string | null = null,
  citationMode: CitationContractMode = "live",
): AnalyzerOk<EvidenceRef[]> | AnalyzerRefusal {
  if (!Array.isArray(value)) {
    return refuseAnalyzer(
      "answer-shape-invalid",
      `${subject}.evidence`,
      "evidence must be an array of references — a frozen section {taskId, section, excerptHash} or a frozen fact {source, factId, rawHash}",
    );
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
    const resolved = resolveRef(raw, subject, index, corpus, citationMode);
    if (isAnalyzerRefusal(resolved)) return resolved;
    if (requiredTaskId !== null && resolved.value.locator.source !== "task") {
      const declared = evidenceRefTaskIds(resolved.value, corpus);
      if (!declared.has(requiredTaskId)) {
        return refuseAnalyzer(
          "answer-fact-unbound-task",
          `${subject}.evidence[${index}]`,
          `the reference cites ${resolved.value.locator.source}:${resolved.value.locator.ref}, whose OWN declared task association is ${JSON.stringify([...declared])} — it does not name ${JSON.stringify(requiredTaskId)}, so it cannot support a claim about that task (⛔ being printed in the catalog is not an association)`,
        );
      }
    }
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
  /** `historical` ⇔ these bytes were produced under an EARLIER contract and are being REPLAYED, so the
   *  prefix declaration (which that contract never asked for) is not demanded. ⛔ Default `live`:
   *  the run path never sets this, and a reply cannot claim it for itself. See
   *  {@link CitationContractMode}. */
  citationMode?: CitationContractMode;
}

/**
 * The frozen DIRECTION of one `depends_on` edge, or `null` when this rule has nothing to say.
 *
 * `dependsOn` is the one relation the frozen corpus states DIRECTIONALLY (`task.dependsOn` is the
 * list of ids THAT task depends on), so a reply that writes `from → to` while the corpus says
 * `to.dependsOn ∋ from` has inverted the claim: 「X depends on Y」 where the field says 「Y depends on
 * X」. Measured on the quay-cohort report `rep-20261231T172824Z-8b1ed5`: 9 `depends_on` relations
 * were emitted and 3 of them pointed backwards against the frozen fields — e.g. `evaluation → release`
 * while `gap-domain-history-release-standalone-verification.dependsOn` is
 * `['gap-domain-history-real-project-evaluation']`. Every one of them passed, because NOTHING read
 * the direction (a relation was judged on its shape, its citations and its endpoints' existence).
 *
 * THREE-WAY, and each answer is a different reading (硬规则 3):
 *   · the `from` row DOES declare `to`  → the edge agrees with the corpus ⇒ LEGAL (`null` here).
 *   · NEITHER row declares the other     → the edge is not a frozen dependency at all. That is a
 *                                          DIFFERENT defect (`answer-unknown-endpoint` territory or
 *                                          an inferred relation) and ⛔ NOT this rule's verdict, so
 *                                          this rule stays silent rather than stealing it.
 *   · only the `to` row declares `from`  → the reply inverted a declared edge ⇒ REFUSED, named.
 * ⛔ A relation of any OTHER kind (`precedes`, `complements`, …) is not judged here: the corpus
 * states no frozen direction for those, so a check applied to them would be a check with no input.
 * ⛔ A non-task endpoint (a theme: a bundle of members, with no `dependsOn` of its own) is likewise
 * outside the rule — there is no frozen row to contradict.
 *
 * ⛔ APPLIED ONLY BY THE GLOBAL PASS (`relationList`'s `judgeDependencyDirection`): the reduce is the
 * pass that claims a dependency edge over the whole graph. A unit answer's inverted edge is not lost
 * by that — the reduce must carry every unit relation unchanged (`answer-omitted-relation` /
 * `answer-relation-drift`), so it reaches this very check as the same edge one pass later.
 */
function dependencyDirectionContradiction(
  kind: string,
  fromRef: string,
  toRef: string,
  corpus: TaskCorpus,
): string | null {
  if (kind !== "depends_on") return null;
  const from = corpus.byId.get(fromRef);
  const to = corpus.byId.get(toRef);
  if (from === undefined || to === undefined) return null;
  if (from.dependsOn.includes(toRef)) return null;
  if (!to.dependsOn.includes(fromRef)) return null;
  return `the relation declares ${JSON.stringify(fromRef)} depends_on ${JSON.stringify(toRef)}, but the frozen field says the reverse: ${JSON.stringify(toRef)}.dependsOn contains ${JSON.stringify(fromRef)} and ${JSON.stringify(fromRef)}.dependsOn does not contain ${JSON.stringify(toRef)} — an inverted dependency edge is not the frozen relation (record it as ${JSON.stringify(toRef)} → ${JSON.stringify(fromRef)})`;
}

function relationList(
  value: unknown,
  subject: string,
  corpus: TaskCorpus,
  options: {
    endpoints: (ref: string) => boolean;
    minEvidence: (fromRef: string, toRef: string) => number;
    endpointProblem: (ref: string) => string | null;
    /** The frozen task ids that CONSTITUTE one endpoint (a task is itself; a theme is its members).
     *  A relation that spans two subjects must be cited from BOTH sides, and 「两侧」 is a fact about
     *  the endpoints, ⛔ never a count of the reference array. */
    sideTaskIds: (ref: string) => ReadonlySet<string> | null;
    /** Whether a `depends_on` edge is judged against the frozen `dependsOn` DIRECTION. TRUE for the
     *  GLOBAL pass (the reduce is the one that states a dependency claim over the whole graph, which
     *  is the shape the published report inverted); FALSE for the UNIT pass — see that call site for
     *  why nothing escapes and what it protects. */
    judgeDependencyDirection: boolean;
    /** See {@link CitationContractMode} — threaded so a replayed relation's prefix citation is
     *  measured but not demanded of a reply that was never asked. */
    citationMode?: CitationContractMode;
  },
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
    // ── A DIRECTIONAL CLAIM IS CHECKED AGAINST THE FIELD IT CAME FROM ────────────────────────────
    // AFTER the endpoints resolve (an unknown endpoint is its own reading) and BEFORE the citations:
    // a relation that points the wrong way is refusable whatever it cites, and reporting a citation
    // problem first would name a repair the reader does not need. See
    // `dependencyDirectionContradiction` for why a non-`depends_on` kind and a non-frozen direction
    // are ⛔ not this rule's verdict. Only the pass that was asked to judge direction does so.
    if (options.judgeDependencyDirection) {
      const inverted = dependencyDirectionContradiction(kind.value, from.value, to.value, corpus);
      if (inverted !== null) {
        return refuseAnalyzer("answer-relation-direction-contradicts-frozen", at, inverted);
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
    const evidence = resolveEvidenceList(raw.evidence, at, corpus, 1, null, options.citationMode ?? "live");
    if (isAnalyzerRefusal(evidence)) return evidence;
    if (min > 1) {
      if (evidence.value.length < min) {
        return refuseAnalyzer("answer-multi-evidence-missing", at, `a cross-unit relation needs at least ${min} evidence references (got ${evidence.value.length})`);
      }
      // ⛔ COUNT IS NOT COVERAGE (S1): two copies of the SAME side's citation are not evidence that
      // two units' material was joined, so the floor is `min` DISTINCT CITATIONS — and every TASK
      // endpoint of the relation must actually be cited. A THEME endpoint is the one exception: a
      // theme is a cluster with no locator of its own, so it is cited THROUGH the material the reply
      // names (⛔ requiring one of its own members would reject every theme endpoint, which is not
      // preservation either).
      //
      // A CITATION's address is (source, ref) — for a section that is its task, exactly as before;
      // for a fact it is the fact, so repeating one fact is repeating one citation. And a citation
      // covers a side through its DECLARED task association (`evidenceRefTaskIds`): a fact names the
      // tasks its own frozen record links, and a fact that names BOTH endpoints is still ONE citation
      // (it cannot satisfy a two-citation floor by itself — a multi-task fact plus nothing else is
      // `answer-multi-evidence-missing`, never a joined relation).
      const addresses = evidence.value.map((ref) => `${ref.locator.source}\u0000${ref.locator.ref}`);
      const distinct = new Set(addresses);
      if (distinct.size < min) {
        return refuseAnalyzer(
          "answer-multi-evidence-missing",
          at,
          `the relation ${JSON.stringify(from.value)}->${JSON.stringify(to.value)} cites ${evidence.value.length} reference(s) but only ${distinct.size} DISTINCT citation(s) (${JSON.stringify([...distinct].map((entry) => entry.replace("\u0000", ":")))}) — repeating one side's citation is not a second side`,
        );
      }
      const citedTasks = new Set<string>();
      for (const ref of evidence.value) for (const taskId of evidenceRefTaskIds(ref, corpus)) citedTasks.add(taskId);
      const fromSide = options.sideTaskIds(from.value);
      const toSide = options.sideTaskIds(to.value);
      const fromCited = fromSide === null ? null : [...fromSide].some((taskId) => citedTasks.has(taskId));
      const toCited = toSide === null ? null : [...toSide].some((taskId) => citedTasks.has(taskId));
      if (fromCited === false || toCited === false) {
        const missing = [fromCited === false ? `from ${JSON.stringify(from.value)}` : null, toCited === false ? `to ${JSON.stringify(to.value)}` : null].filter(Boolean).join(" and ");
        return refuseAnalyzer(
          "answer-multi-evidence-missing",
          at,
          `the relation ${JSON.stringify(from.value)}->${JSON.stringify(to.value)} cites ${evidence.value.length} reference(s) but NONE from ${missing} — each TASK endpoint of a spanning relation must be cited, and a citation covers an endpoint only through its OWN declared task association (a fact about another task does not)`,
        );
      }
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
  const expectedDigest = corpusDigestOf(expectedTasks.map(promptTaskOf), true, undefined, unitFactMaterial(input.corpus, input.unit.taskIds));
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
      const evidence = resolveEvidenceList(raw.development.evidence, `${at}.development`, input.corpus, 1, taskId.value, input.citationMode ?? "live");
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
        const evidence = resolveEvidenceList(item.evidence, itemAt, input.corpus, 1, taskId.value, input.citationMode ?? "live");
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
    citationMode: input.citationMode ?? "live",
    endpoints: (ref) => unitTaskIds.has(ref),
    minEvidence: () => 1,
    endpointProblem: (ref) => (input.corpus.byId.has(ref) ? "sits in another unit — a cross-unit relation belongs to the global pass" : "is not in the frozen corpus"),
    // A unit relation never spans two subjects (its evidence floor is 1), so the endpoint's own task
    // is the whole side. Kept total so the rule is ONE function, not a special case per pass.
    sideTaskIds: (ref) => (unitTaskIds.has(ref) ? new Set([ref]) : null),
    // ⛔ NOT judged here: the dependency DIRECTION is a property of the SYNTHESIS claim (see
    // `relationList`'s option and `dependencyDirectionContradiction`). Nothing escapes by it — the
    // reduce must carry every unit relation unchanged (`answer-omitted-relation` /
    // `answer-relation-drift`), so an inverted unit edge reaches the global pass as the same edge and
    // is refused THERE. Keeping the map pass free of it is also what keeps a shipped reading
    // instrument evaluable: `domain-history-synthesis-coverage-check.ts` replays RETAINED UNIT
    // replies to judge citation coverage, and a semantic verdict it does not ask about must not turn
    // that reading into NOT-EVALUATED.
    judgeDependencyDirection: false,
  });
  if (isAnalyzerRefusal(relations)) return relations;
  // ── THE QUANTITATIVE CLAIMS, JUDGED LAST SO EVERY STRUCTURAL READING KEEPS ITS OWN CODE ──────
  // A reply with a malformed `tasks` entry must still be refused as `answer-shape-invalid` for THAT
  // entry; judging a number first would let a broken answer report a quantitative code instead of
  // the defect it actually has.
  const counts = quantitativeCountProblem(payload, input.corpus, input.unit.taskIds);
  if (counts) return counts;
  const scope = unitScopeProblem(payload, input.corpus, input.unit.taskIds);
  if (scope) return scope;
  return {
    ok: true,
    value: {
      shardId: input.shardId,
      unitId: input.unit.unitId,
      tasks,
      relations: relations.value,
      ...("counts" in payload && payload.counts !== null && payload.counts !== undefined ? { counts: payload.counts as QuantitativeCount[] } : {}),
      ...("scope" in payload && payload.scope !== null && payload.scope !== undefined ? { scope: payload.scope as UnitScopeClaim[] } : {}),
    },
  };
}

// ── the synthesis answer ────────────────────────────────────────────────────────────────

export interface SynthesisDecodeInput {
  shardId: string;
  corpus: TaskCorpus;
  /** The decoded unit answers — the reduce's input, and the set the reply must not drop. */
  units: ReadonlyArray<SynthesisUnitInput>;
  /** reply text */
  text: string | null | undefined;
  /** See {@link UnitDecodeInput.citationMode}. */
  citationMode?: CitationContractMode;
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
        // ── WHAT THIS RUN ACTUALLY COLLECTED (AC-1105) ──────────────────────────────────
        // The evidence is the CORPUS, not a constant: a family is reportable exactly when the
        // frozen facts carry it, and then its state and EXACT count must match. A family this run
        // did not collect has no count at all, so 「未采集」 can never be claimed as 「采集了零条」.
        const family = entry.source === "task"
          ? null
          : (corpus.facts?.families.find((candidate) => candidate.source === entry.source) ?? null);
        if (entry.source !== "task" && family === null) {
          return refuseAnalyzer(
            "answer-fabricated-coverage",
            `${key}.${entry.source}`,
            `the reply reports a reading for the ${JSON.stringify(entry.source)} family, which this analysis did NOT collect — an uncollected family has no count and may not be reported as evaluated (⛔ especially not as evaluated-zero)`,
          );
        }
        const expectedState = family === null
          ? (corpus.tasks.length === 0 ? "evaluated-zero" : "evaluated-nonzero")
          : family.state;
        const expectedCount = family === null ? corpus.tasks.length : family.recordCount;
        if (entry.state !== undefined && expectedCount !== null && entry.state !== expectedState) {
          return refuseAnalyzer("answer-fabricated-coverage", `${key}.${entry.source}.state`, `the ${entry.source} family reads ${expectedState}${expectedCount === null ? "" : ` (${expectedCount} record(s))`}; the reply claims ${JSON.stringify(entry.state)}`);
        }
        if (entry.recordCount !== undefined && entry.recordCount !== expectedCount) {
          return refuseAnalyzer("answer-fabricated-coverage", `${key}.${entry.source}.recordCount`, `the frozen ${entry.source} family holds ${JSON.stringify(expectedCount)} record(s); the reply claims ${JSON.stringify(entry.recordCount)}`);
        }
        continue;
      }
      if (isPlainRecord(entry)) {
        const named = Object.keys(entry).filter((source) => (SOURCE_KINDS as readonly string[]).includes(source));
        if (named.length > 0) {
          const uncollected = named.filter((source) => source !== "task" && !(corpus.facts?.families.some((family) => family.source === source) ?? false));
          if (uncollected.length > 0) {
            return refuseAnalyzer(
              "answer-fabricated-coverage",
              `${key}`,
              `the reply claims coverage for ${JSON.stringify(uncollected)}, which this analysis did not collect — an uncollected family may not appear as a reading`,
            );
          }
          // A collected family named INSIDE an object entry is a reading claim this codec cannot
          // check against a count: refuse it by name rather than let an unchecked count through.
          return refuseAnalyzer(
            "answer-fabricated-coverage",
            `${key}`,
            `the reply nests a coverage claim for ${JSON.stringify(named)} inside an object entry — a collected family must be claimed as its own {source, state, recordCount} entry so its count can be checked`,
          );
        }
      }
    }
  }
  return null;
}

// ── THE QUANTITATIVE CLAIMS (task gap-domain-history-structured-quantitative-claims) ─────────────
// `counts` and `scope` exist because the 2027-01-01 re-review of `rep-20270101T061738Z-852dd9` found
// that EVERY surviving adverse claim of this class was a number or a membership written in FREE PROSE
// — material no validator reads. Four of the 32 sampled claims:
//   `dev:contract-capabilities`      「两次 attempt 在 step=suite 以 HARD RED 结束」 — the record holds
//                                    ONE; the other stopped at `step=ac-precheck` and never reached
//                                    the suite at all.
//   `dev:identity-legacy-report-compat` 「五个文件记为 shipped」 and then listed SIX; `analyzer.ts` is
//                                    not in the shipped list at all (it appears in `## Touches`).
//   `rel:c79eff9b93b26135`           「两个任务在本 unit 之外」 — both were inside it; the out-of-unit
//                                    count was 0.
//   `open:goal-commit-attempt-facts#2` 「该任务不在本 unit 的冻结材料里、状态不可见」 — it was one of
//                                    the ten frozen tasks and read `done`.
// In the SAME run every STRUCTURED claim checked to zero errors (311/311 citations, 9/9 `depends_on`
// directions, 60/60 mechanical open items, 10/10 statuses, 5/5 themes). The difference was not the
// model: it was whether a validator read the assertion. So the number moves into a field.
//
// ⛔ ZERO TOLERANCE, and THREE states — never two (硬规则 3b). 「不能核对」 is its own code
// (`answer-count-unverifiable` / `answer-scope-subject-unfrozen`), because a family this run never
// collected has NO count and a subject this corpus never froze has NO membership; letting either
// share an output word with PASS would make "I could not check" indistinguishable from "it checked
// out" — the exact defect (硬规则 3) this family of codes exists to refuse.

function countNumber(value: unknown, at: string): AnalyzerOk<number> | AnalyzerRefusal {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    return refuseAnalyzer("answer-shape-invalid", at, `a count value must be a JSON NUMBER that is a non-negative integer (got ${JSON.stringify(value)}) — ⛔ neither a fraction nor a QUOTED STRING is a reading of records: write 42, ⛔ never "42"`);
  }
  return { ok: true, value };
}

/** Judge `counts[]` against the frozen material. Every entry must be reconcilable with a number this
 *  run can DERIVE (the frozen family's `recordCount`, or — for `task` — the corpus itself), and the
 *  asserted value must be that number. Absent ⇒ nothing claimed ⇒ nothing judged.
 *
 *  ⛔ ONE SPELLING, NAMED (task gap-domain-history-counts-drop-refs): a count is a FAMILY TOTAL,
 *  `{family, value}`. A payload that still carries `refs` is refused BY NAME — ⛔ never silently
 *  ignored, because a field the validator does not read is a spelling that can carry a claim nothing
 *  checks (the exact defect class `answer-fabricated-coverage` and the prose numbers share). */
function quantitativeCountProblem(
  payload: Record<string, unknown>,
  corpus: TaskCorpus,
  /** The tasks THIS answer was asked about: a unit pass's own unit, or (absent) the whole corpus for
   *  the global pass. The task family's honest count is the material the reply was SHOWN — measured on
   *  rep-20270101T135653Z-cab602, where a unit of 4 tasks honestly counted 4 and the judge compared it
   *  against the corpus's 10 (task gap-domain-history-counts-drop-refs). */
  askedTaskIds?: ReadonlyArray<string>,
): AnalyzerRefusal | null {
  if (!("counts" in payload)) return null;
  const raw = payload.counts;
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) return refuseAnalyzer("answer-shape-invalid", "counts", `counts must be an array of {family, value} (got ${JSON.stringify(raw)})`);
  for (const [index, entry] of raw.entries()) {
    const at = `counts[${index}]`;
    if (!isPlainRecord(entry)) return refuseAnalyzer("answer-shape-invalid", at, "a count must be an object {family, value}");
    const family = entry.family;
    if (typeof family !== "string" || !(SOURCE_KINDS as readonly string[]).includes(family)) {
      return refuseAnalyzer("answer-shape-invalid", `${at}.family`, `${JSON.stringify(family)} is not a contract source family (${JSON.stringify(SOURCE_KINDS)})`);
    }
    // ── THE REMOVED FIELD IS REFUSED BY NAME, ⛔ NEVER IGNORED ────────────────────────────────
    // `refs` used to mean 「this count is of THOSE records」. That made ONE field carry TWO readings
    // (a family total, and a subset of records), and a count of a subset is not a thing this report
    // ever needs: the adverse claims `counts` exists for are FAMILY counts and unit membership, and
    // `scope` carries the membership. So the spelling is gone, and a reply that still writes it is
    // told exactly that — a refusal naming the ONE spelling is the only outcome that cannot be read as
    // 「the field was accepted」 (硬规则 3b: 「not evaluated」 must not share a shape with 「fine」).
    if ("refs" in entry) {
      return refuseAnalyzer(
        "answer-count-refs-not-in-contract",
        `${at}.refs`,
        `a count is a FAMILY TOTAL — \`{family: ${JSON.stringify(family)}, value: <a bare integer>}\` and nothing else — so \`refs\` is NOT part of this contract; ⛔ drop the field and state the family's own size. A count of SPECIFIC records is not a smaller count: membership is stated with \`scope\`, and the family's size is the frozen \`recordCount\` printed for it.`,
      );
    }
    const value = countNumber(entry.value, `${at}.value`);
    if (isAnalyzerRefusal(value)) return value;

    let expected: number;
    if (family === "task") {
      // The task family has no FACT family entry — its count is the number of tasks this answer was
      // ASKED about: a unit pass's own unit, or the whole corpus for the global pass.
      expected = askedTaskIds === undefined ? corpus.tasks.length : askedTaskIds.length;
    } else {
      const frozenFamily = corpus.facts?.families.find((candidate) => candidate.source === family) ?? null;
      if (frozenFamily === null) {
        return refuseAnalyzer(
          "answer-count-unverifiable",
          `${at}.family`,
          `the reply counts the ${JSON.stringify(family)} family, which this analysis did NOT collect — an uncollected family has NO count at all, so ${JSON.stringify(value.value)} cannot be checked (⛔ and ⛔ it is not zero)`,
        );
      }
      if (frozenFamily.recordCount === null) {
        return refuseAnalyzer(
          "answer-count-unverifiable",
          `${at}.family`,
          `the frozen ${JSON.stringify(family)} family states no recordCount (state ${JSON.stringify(frozenFamily.state)}) — there is no frozen number for ${JSON.stringify(value.value)} to be compared with`,
        );
      }
      expected = frozenFamily.recordCount;
    }
    if (value.value !== expected) {
      return refuseAnalyzer(
        "answer-count-contradicts-frozen",
        at,
        `the reply counts ${JSON.stringify(value.value)} ${family} record(s), but the frozen material holds ${JSON.stringify(expected)} — the asserted number and the material it is counted from must be ONE number`,
      );
    }
  }
  return null;
}

/** Judge `scope[]` against the frozen unit. `subject` must be a frozen task and `inUnit` must agree
 *  with the unit's own task list. `unitTaskIds` is the unit this answer is ABOUT: the map pass's own
 *  unit, or (for the reduce) every task the plan placed in a unit. */
function unitScopeProblem(
  payload: Record<string, unknown>,
  corpus: TaskCorpus,
  unitTaskIds: ReadonlyArray<string>,
): AnalyzerRefusal | null {
  if (!("scope" in payload)) return null;
  const raw = payload.scope;
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) return refuseAnalyzer("answer-shape-invalid", "scope", `scope must be an array of {subject, inUnit} (got ${JSON.stringify(raw)})`);
  const inUnit = new Set(unitTaskIds);
  for (const [index, entry] of raw.entries()) {
    const at = `scope[${index}]`;
    if (!isPlainRecord(entry)) return refuseAnalyzer("answer-shape-invalid", at, "a scope claim must be an object {subject, inUnit}");
    const subject = requiredString(entry.subject, `${at}.subject`, "subject (a frozen task id)");
    if (isAnalyzerRefusal(subject)) return subject;
    // ⛔ BOOLEAN, NOT THREE-VALUED: 「我不知道」 is expressed by OMITTING the claim, so a reply that
    // writes one has committed to a side. A nulled field would let 「not checked」 wear the shape of
    // 「checked and false」 (硬规则 3b).
    if (typeof entry.inUnit !== "boolean") {
      return refuseAnalyzer("answer-shape-invalid", `${at}.inUnit`, `inUnit must be true or false (got ${JSON.stringify(entry.inUnit)}) — a membership the reply did not read is OMITTED, ⛔ never nulled`);
    }
    if (!corpus.byId.has(subject.value)) {
      return refuseAnalyzer(
        "answer-scope-subject-unfrozen",
        `${at}.subject`,
        `${JSON.stringify(subject.value)} is no frozen task of this corpus — membership can only be stated of material this run froze, and there is nothing here to check it against`,
      );
    }
    const actual = inUnit.has(subject.value);
    if (entry.inUnit !== actual) {
      return refuseAnalyzer(
        "answer-scope-contradicts-frozen",
        at,
        `${JSON.stringify(subject.value)} is ${actual ? "INSIDE" : "OUTSIDE"} this unit's frozen task list (${JSON.stringify([...inUnit])}), but the reply states the opposite — membership is READ from the unit, ⛔ never asserted over it`,
      );
    }
  }
  return null;
}

export interface SynthesisCheckInput {
  shardId: string;
  corpus: TaskCorpus;
  units: ReadonlyArray<SynthesisUnitInput>;
  payload: Record<string, unknown>;
  /** See {@link UnitDecodeInput.citationMode}. */
  citationMode?: CitationContractMode;
}

/** The relations ONE unit reading actually recorded. `answer` is the decoded MAP payload (the same
 *  value the prompt printed), so 「the reduce dropped/rewrote it」 is judged against the reading, not
 *  against a count. */
export function unitRelationsOf(unit: SynthesisUnitInput): RawRelation[] {
  const answer = unit.answer;
  if (!isPlainRecord(answer) || !Array.isArray(answer.relations)) return [];
  return answer.relations as unknown as RawRelation[];
}

/** A relation's identity as the reduce must preserve it: kind/direction/endpoints PLUS the stated
 *  note and the cited references. Matching only the first four let a synthesis invert what a unit
 *  said and still publish (S3). */
function relationIdentity(relation: RawRelation): string {
  const cited = (Array.isArray(relation.evidence) ? relation.evidence : [])
    .map((ref) => `${ref?.locator?.ref ?? ""}\u0000${ref?.locator?.selector ?? ""}`)
    .sort();
  return [relation.kind, relation.direction, relation.fromRef, relation.toRef, relation.note ?? "", cited.join("\u0001")].join("\u0000");
}

// ── DEPENDENCY-EDGE SYNTAX: THE DECLARED SPELLINGS, AND ONLY THEM ─────────────────────────
//
// A theme's `basis.value` names a frozen edge. Q8 measured the cost of an UNDECLARED format: the
// reduce wrote `A → B`, the codec split on `->` only, `to` stayed `undefined`, and the refusal said
// 「the frozen corpus carries no dependency edge A → B」 — a FALSE CORPUS ASSERTION standing in for a
// parse failure (硬规则 3b). Two readings must never share one code:
//
//   answer-edge-syntax-invalid   the value is not ONE edge in a DECLARED spelling (a PARSE reading)
//   answer-theme-basis-mismatch  the value parses, and the frozen corpus does not carry that edge
//                                (a FACT reading)
//
// The endpoint charset EXCLUDES the arrow characters on purpose: `a->b->c` would otherwise "parse"
// as `a → b->c` and an existing `a->b` edge would silently accept a malformed multi-edge value.
const DEPENDENCY_EDGE_ARROWS = ["->", "→"] as const;
const DEPENDENCY_EDGE_PATTERN = /^\s*([^\s>→]+)\s*(?:->|→)\s*([^\s>→]+)\s*$/u;

/** Split a declared edge spelling into its two endpoints, or refuse BY NAME. ⛔ Never a guess: the
 *  value must carry exactly one arrow and exactly two non-empty endpoints. */
export function parseDependencyEdge(value: string): AnalyzerOk<{ from: string; to: string }> | AnalyzerRefusal {
  const match = DEPENDENCY_EDGE_PATTERN.exec(value);
  if (match === null) {
    return refuseAnalyzer(
      "answer-edge-syntax-invalid",
      "basis.value",
      `${JSON.stringify(value)} is not one dependency edge in a declared spelling — write exactly two non-empty endpoints joined by ${DEPENDENCY_EDGE_ARROWS.map((arrow) => JSON.stringify(arrow)).join(" or ")} (e.g. "from->to" or "from→to"); ⛔ a syntactically valid edge the corpus does not carry is a DIFFERENT refusal (the corpus is never blamed for a parse)`,
    );
  }
  const from = match[1] as string;
  const to = match[2] as string;
  // The pattern already excludes whitespace/arrows, so the two guards below are the DECLARED
  // contract stated where a reader (and a test) can see it: two non-empty, distinct endpoints.
  if (from === "" || to === "") {
    return refuseAnalyzer("answer-edge-syntax-invalid", "basis.value", `one endpoint of ${JSON.stringify(value)} is empty — a dependency edge joins two non-empty task ids`);
  }
  if (from === to) {
    return refuseAnalyzer("answer-edge-syntax-invalid", "basis.value", `${JSON.stringify(value)} has the SAME task on both sides — a self edge is not a dependency edge`);
  }
  return { ok: true, value: { from, to } };
}

/** Decode the GLOBAL (reduce) answer from TEXT: parse, refuse claims-encoded structure, then judge the
 *  payload against the corpus and the unit readings. */
export function decodeSynthesisAnswer(input: SynthesisDecodeInput): AnalyzerOk<DecodedSynthesisAnswer> | AnalyzerRefusal {
  const parsed = parseReply(input.text);
  if (isAnalyzerRefusal(parsed)) return parsed;
  const claims = claimsProblem(parsed.value, "synthesis");
  if (claims) return claims;
  return checkSynthesisPayload({ shardId: input.shardId, corpus: input.corpus, units: input.units, payload: parsed.value, citationMode: input.citationMode ?? "live" });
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
  // THE BINDING COVERS THE REDUCE'S WHOLE INPUT: the digested corpus AND the map readings the
  // global prompt printed beside it. A synthesis recorded against other unit readings (a different
  // relation note, a different citation) is `answer-corpus-drift`, ⛔ never 「this run's answer」.
  // ⚠️ The FACT material is part of that binding and its SELECTION depends on the units (the family
  // prefix ∪ every fact a unit cited — task gap-domain-history-synthesis-catalog-must-cover-unit-
  // citations), so the digest must be re-derived from the SAME `input.units` the prompt printed.
  // ⛔ Re-deriving it from a prefix-only selection would refuse every honest reply by name.
  const expectedDigest = corpusDigestOf(input.corpus.tasks.map(promptTaskOf), false, input.units, synthesisFactMaterial(input.corpus, input.units));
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
    let storedBasisValue: string | null;
    if (basisKind.value === "label") {
      // ── READ, THEN JUDGE — a LABEL basis has THREE readings, not one (硬规则 3/3b) ───────────
      // The paid pilot's second campaign (rep-20261231T031432Z-6122a4) wrote the HYPHEN-JOIN of the
      // theme's own `labels` array as its basis, because the contract printed no legal spelling for
      // a cluster no single label covers (task gap-domain-history-compact-theme-basis-idiom). The
      // repair states that idiom in the ASK (prompt v7: a theme grouped by several labels says
      // `{"kind":"none","value":null}` and its already-verified `labels` array carries the grouping)
      // and keeps the three readings here APART, because they need three different repairs:
      //   answer-basis-not-a-label     the value is not ONE readable label token at all (FORMAT)
      //   answer-basis-partial-label   the label is real and SOME members carry it (FACT, and the
      //                                repair is 「name a shared label, or say none」)
      //   answer-theme-basis-mismatch  NO member carries it — an invented token or a foreign label
      // ⛔ Folding the first into a generic shape error tells the model 「your label is wrong」 when
      // the truth is 「this is not a label」; folding the second into 「mismatch」 hides that a legal
      // spelling of THIS cluster exists. Both hide the repair.
      const labelNote = `a theme grouped by several labels says {"kind":"none","value":null} and keeps them in its \`labels\` array`;
      const rawLabel: unknown = raw.basis.value;
      if (typeof rawLabel !== "string" || rawLabel.trim() === "") {
        return refuseAnalyzer(
          "answer-basis-not-a-label",
          `${at}.basis`,
          `a label basis must name ONE label string; got ${JSON.stringify(rawLabel)} — ${labelNote}`,
        );
      }
      const carriers = members.filter((member) => member.labels.includes(rawLabel));
      const missing = members.find((member) => !member.labels.includes(rawLabel));
      if (missing !== undefined && carriers.length === 0) {
        // The sentence names the FIRST member that does not carry the label — kept verbatim from the
        // reading the paid campaign recorded, so that refusal re-derives byte-identically from its
        // unchanged bytes (the paid reply is history, ⛔ not a wording to improve).
        return refuseAnalyzer(
          "answer-theme-basis-mismatch",
          `${at}.basis`,
          `theme ${JSON.stringify(key.value)} is grouped by label ${JSON.stringify(rawLabel)} but member ${JSON.stringify(missing.taskId)} does not carry it`,
        );
      }
      if (missing !== undefined) {
        return refuseAnalyzer(
          "answer-basis-partial-label",
          `${at}.basis`,
          `theme ${JSON.stringify(key.value)} is grouped by label ${JSON.stringify(rawLabel)}, carried by ${carriers.length} of ${members.length} members: member ${JSON.stringify(missing.taskId)} does not carry it — ${labelNote}`,
        );
      }
      storedBasisValue = rawLabel;
    } else {
      const basisValue = optionalString(raw.basis.value, `${at}.basis`, "value");
      if (isAnalyzerRefusal(basisValue)) return basisValue;
      storedBasisValue = basisValue.value;
    }
    if (basisKind.value === "dependency-edge") {
      if (storedBasisValue === null) return refuseAnalyzer("answer-theme-basis-mismatch", `${at}.basis`, "a dependency-edge basis must name the edge (from->to)");
      // ── PARSE, THEN JUDGE — two readings, two codes ──────────────────────────────────────
      // The Q8 defect lived exactly here: `split("->")` turned a `A → B` spelling into
      // `to = undefined` and the branch below then asserted the CORPUS lacked the edge. A value
      // this codec cannot parse is a FORMAT refusal (`answer-edge-syntax-invalid`); only a value
      // that parses is a claim the frozen rows can confirm or contradict.
      const edge = parseDependencyEdge(storedBasisValue);
      if (isAnalyzerRefusal(edge)) return edge;
      const source = input.corpus.byId.get(edge.value.from);
      if (source === undefined || !source.dependsOn.includes(edge.value.to)) {
        return refuseAnalyzer(
          "answer-theme-basis-mismatch",
          `${at}.basis`,
          `the frozen corpus carries no dependency edge ${JSON.stringify(edge.value.from)}->${JSON.stringify(edge.value.to)} — a basis must be a frozen fact, ⛔ never an assertion`,
        );
      }
    }
    const evidence = resolveEvidenceList(raw.evidence, at, input.corpus, 1, null, input.citationMode ?? "live");
    if (isAnalyzerRefusal(evidence)) return evidence;
    themes.push({ key: key.value, title: title.value, summary: summary.value, labels: labels.value, members, basis: { kind: basisKind.value as "label" | "dependency-edge" | "none", value: storedBasisValue }, evidence: evidence.value });
  }
  const unitByTask = new Map<string, string>();
  for (const unit of input.units) for (const taskId of unit.taskIds) unitByTask.set(taskId, unit.unitId);
  const themeMembers = new Map<string, Set<string>>();
  for (const theme of themes) themeMembers.set(theme.key, new Set(theme.members.map((member) => member.taskId)));
  const relations = relationList(payload.relations, "synthesis", input.corpus, {
    citationMode: input.citationMode ?? "live",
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
    // A TASK endpoint must be cited by its own material. A THEME endpoint is a CLUSTER: it has no
    // locator of its own, so it is cited through whatever the reply names (`null` = no side rule),
    // and the DISTINCT-citation floor above is what keeps a one-sided pair from passing.
    sideTaskIds: (ref) => {
      if (themeMembers.has(ref)) return null;
      return input.corpus.byId.has(ref) ? new Set([ref]) : null;
    },
    // ── THE GLOBAL PASS IS WHERE A DEPENDENCY EDGE IS A CLAIM ABOUT THE WHOLE GRAPH ──────────────
    // Judged HERE and only here: the reduce is the pass that states 「A depends on B」 between
    // subjects that may sit in different units, which is the shape the published report inverted.
    judgeDependencyDirection: true,
  });
  if (isAnalyzerRefusal(relations)) return relations;
  // ── THE QUANTITATIVE CLAIMS, AGAINST THE WHOLE PLAN'S UNIT SET ────────────────────────────────
  // The reduce spans every unit, so 「在本 unit 之外」 is read against the UNION of the plan's unit
  // task lists — a task that sits in ANY unit is inside. (`input.units` empty ⇒ nothing is in a unit,
  // which is the honest reading of a plan that placed nothing, ⛔ not "everything is inside".)
  const counts = quantitativeCountProblem(payload, input.corpus);
  if (counts) return counts;
  const scope = unitScopeProblem(payload, input.corpus, input.units.flatMap((unit) => [...unit.taskIds]));
  if (scope) return scope;
  const decoded: DecodedSynthesisAnswer = {
    shardId: input.shardId,
    themes,
    relations: relations.value,
    ...("counts" in payload && payload.counts !== null && payload.counts !== undefined ? { counts: payload.counts as QuantitativeCount[] } : {}),
    ...("scope" in payload && payload.scope !== null && payload.scope !== undefined ? { scope: payload.scope as UnitScopeClaim[] } : {}),
  };
  const reduceProblem = checkSynthesisReduce(decoded, { shardId: input.shardId, corpus: input.corpus, units: input.units });
  if (reduceProblem !== null) return reduceProblem;
  return { ok: true, value: decoded };
}

export interface SynthesisReduceInput {
  shardId: string;
  corpus: TaskCorpus;
  units: ReadonlyArray<SynthesisUnitInput>;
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
  // THE REDUCE MUST NOT DROP — AND MUST NOT REWRITE. Every relation a unit recorded is carried
  // again with the same kind/direction/endpoints, the SAME stated note and the SAME cited
  // references. Matching only the four structural fields let a synthesis invert what a unit said
  // and publish it under the unit's identity (S3) — a reduce that changes the claim is not a
  // reduce, so it is `answer-relation-drift`, a DIFFERENT reading from `answer-omitted-relation`.
  const carried = new Map<string, RawRelation[]>();
  for (const relation of decoded.relations) {
    const key = `${relation.kind}|${relation.direction}|${relation.fromRef}|${relation.toRef}`;
    const bucket = carried.get(key);
    if (bucket) bucket.push(relation);
    else carried.set(key, [relation]);
  }
  for (const unit of input.units) {
    for (const relation of unitRelationsOf(unit)) {
      const key = `${relation.kind}|${relation.direction}|${relation.fromRef}|${relation.toRef}`;
      const matches = carried.get(key);
      if (!matches || matches.length === 0) {
        return refuseAnalyzer(
          "answer-omitted-relation",
          input.shardId,
          `unit ${JSON.stringify(unit.unitId)} recorded the relation ${key} and the global pass dropped it — the synthesis reduces the units, it does not discard them`,
        );
      }
      const identity = relationIdentity(relation);
      if (!matches.some((candidate) => relationIdentity(candidate) === identity)) {
        const structural = matches[0];
        const differing: string[] = [];
        if ((structural.note ?? "") !== (relation.note ?? "")) differing.push(`note ${JSON.stringify(structural.note)} vs the unit's ${JSON.stringify(relation.note)}`);
        const citedOf = (candidate: RawRelation) =>
          (Array.isArray(candidate.evidence) ? candidate.evidence : []).map((ref) => `${ref?.locator?.ref ?? ""}#${ref?.locator?.selector ?? ""}`).sort().join(",");
        if (citedOf(structural) !== citedOf(relation)) differing.push(`evidence [${citedOf(structural)}] vs the unit's [${citedOf(relation)}]`);
        return refuseAnalyzer(
          "answer-relation-drift",
          input.shardId,
          `the global pass carried unit ${JSON.stringify(unit.unitId)}'s relation ${key} with a DIFFERENT reading (${differing.join("; ") || "a different stated content"}) — the reduce carries a unit's relation unchanged, ⛔ it does not re-word or re-cite it`,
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

/** A stable subject for a theme key (a proposed cluster — still a resolved report-local subject).
 *  The id is derived from the KEY exactly as the theme record derives its own `themeId`, so a
 *  relation's endpoint and the theme it means are the SAME subject and can be joined (S6). */
export function themeIdOf(key: string): string {
  return `theme:${sha256Hex(key).slice(0, 16)}`;
}

export function themeSubject(key: string, title: string | null): SubjectRef {
  const id = themeIdOf(key);
  return { localId: id, state: "resolved", subjectId: id, label: title };
}

export type { TemporalReading, SourceKind };
