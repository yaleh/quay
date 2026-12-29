// section-contract.ts — the ONE versioned canonical-section contract for task semantic extraction
// (task gap-quay-semantic-section-contract-cache, GOAL-920 S1).
//
// ── WHAT THIS FILE IS ────────────────────────────────────────────────────────────────────────────
// A *derived*, *versioned* view of the shape section-heading tables. The tables themselves live in
// exactly one place — `packages/quay/src/kernel/shape-sections.ts` (`SHAPE_SECTIONS`) — and this
// module does NOT restate them: every canonical slot, heading alias list and canonical heading is
// GENERATED from that table at module load (`canonicalContract()`). Adding a registered heading
// variant there (e.g. a new AC suffix) therefore reaches the extraction contract with no second
// edit, and a heading this module does not know is a heading the two judges do not know either.
//
// What this file ADDS on top of the tables is the identity of a *section instance*:
//
//   (shape, canonical slot, occurrence)   ← the stable address of one semantic section
//
// The tables answer 「this heading belongs to the AC dimension」; they do not answer 「which of the
// THREE `## AC` headings in this body is this, and is its text the same text the cached extraction
// was computed from」. That second question is what the semantic cache is keyed on, so it must be
// answered by a contract with its OWN version, bumpable independently of the tables.
//
// ── THE THREE STATES THAT MUST NEVER COLLAPSE (硬规则 3b) ─────────────────────────────────────────
// A task body can be (a) a registered shape, (b) a body carrying `##` headings none of which is a
// registered shape carrier, (c) a body with no `##` heading at all. (b) and (c) are DIFFERENT
// readings — 「无法识别」 vs 「缺失」 — and neither is 「shape 识别成功、section 数为 0」. They are
// published as `shapeState` (`recognized` | `unrecognized-shape` | `missing-shape`) and they are
// never counted as sections, hits, misses or deferrals.
//
// ── WHY `sectionBlocks` IS NOT A SECOND `extractSection` ────────────────────────────────────────
// `kernel/extract-section.ts` answers 「give me the body of the FIRST `## X` section」 — text only, no
// positions, no occurrence index. The extraction contract needs ALL section instances with their
// document position and a per-instance occurrence counter, which that signature structurally cannot
// return. This module therefore walks the body itself, applying the SAME termination rule (a block
// ends at the next heading of the same-or-shallower depth), and the PURE single-heading lookup keeps
// its single definition in the kernel. One deliberate strictness difference: a markdown heading
// requires whitespace after the `#` run (`##Acceptance` is not a heading), whereas `extractSection`'s
// `\s*` tolerates a zero-space form. The contract is a NEW canonicalization and requires the
// CommonMark form; the older judge is untouched, so no behavior of `task check`/`ready-pool-check`
// moves with this file.

import { createHash } from "node:crypto";
import { SHAPE_SECTIONS } from "../kernel/shape-sections.ts";
import { detectShape, MIN_SECTION_CHARS, type TaskShape } from "../kernel/task-shape-artifacts.ts";

/** Bump when the canonicalization of a section's SOURCE changes (whitespace/heading normalization).
 *  Every fingerprint carries it, so a bump invalidates every cached extraction by construction —
 *  that is the point: a cache hit must mean 「same semantic input under the same canonicalization」. */
export const CANONICALIZATION_VERSION = "quay-section-canonicalization/v1";

/** Bump when the extraction contract (what counts as one extractable unit, what output shape is
 *  requested) changes. Distinct from the canonicalization version on purpose: normalizing source
 *  text and changing what we ASK of the model are different reasons to invalidate. */
export const EXTRACTION_CONTRACT_VERSION = "quay-section-extraction/v1";

/** The prompt/schema namespace an extraction was produced under. Part of the fingerprint (a prompt
 *  change must not reuse an old object), versioned here so a caller never invents one ad hoc.
 *
 *  ⛔ ONE definition point (硬规则 5b, task gap-meta-extraction-prompt-schema): the extraction plane
 *  (`task-semantic-service.ts`, the routine and the batched warmup drain) writes every cached
 *  extraction under THIS namespace, the fingerprint defaults to it, and `validateReport` requires a
 *  report's contract to carry it. It used to be declared a SECOND time in `task-semantic-service.ts`
 *  as `TASK_SEMANTIC_PROMPT_SCHEMA` with a different literal, so `versionsConsistent` could never
 *  hold for a report built from the production cache — every real report read 「built under a
 *  different contract version than this code」. That name is now an alias of this constant. The
 *  value is the literal the production cache is ALREADY written under, so unifying the two
 *  declarations invalidates no cached object and needs no re-extraction. */
export const EXTRACTION_PROMPT_SCHEMA = "quay-task-semantic-extract-prompt/v1";

/**
 * ── PROMPT VARIANTS (task gap-model-batch-prompt-granularity) ─────────────────────────────────────
 * A variant is a DIFFERENT QUESTION asked of the same canonical section, so it is a different
 * namespace: the fingerprint carries the prompt schema, and selecting another variant therefore
 * misses every object cached under the previous one BY CONSTRUCTION (no remembered migration).
 *
 * `default` IS the production prompt and its namespace is `EXTRACTION_PROMPT_SCHEMA` unchanged —
 * ⛔ selecting nothing must not invalidate anything. `conservative-granularity/v1` is the adopted
 * fix for the direct-vs-Claude quality gap (base direct merges independent claims and omits named
 * entities): a SHORT user prefix only, no system prompt and no open-question appendix.
 *
 * ── WHY v2 IS A SEPARATE VARIANT AND NOT AN EDIT OF v1 ───────────────────────────────────────────
 * The GOAL-929 quality judge measured v1 at entity omission 0.2012 against a 0.20 policy ceiling
 * (508/2525 named entities missed; two sections above the 0.60 per-section ceiling). That reading is
 * only ATTRIBUTABLE while the text that produced it is unchanged: editing v1's lines in place would
 * leave the failing baseline and the passing successor claiming to be the same question, i.e. a
 * rubric that moved and no longer says so. So `v2` is registered beside v1 and v1's text is frozen
 * (`CONSERVATIVE_GRANULARITY_PREFIX_LINES` is asserted byte-identical by its test).
 *
 * ⛔ Available ≠ enabled. Nothing in this repo selects a variant by default; the rollout flag
 * (`loop.semantic_warmup.prompt_variant`) is the opt-in and lives with the transport rollout task.
 */
export const CONSERVATIVE_GRANULARITY_PROMPT_VARIANT = "conservative-granularity/v1";

/** `conservative-granularity/v2` — v1's lines PLUS one further instruction aimed at the MEASURED
 *  miss kinds (task gap-model-batch-conservative-omission-close). The judge's deficit decomposition
 *  is the specification, not a guess: of 508 missed reference-grounded entities, 196 were ids, 163
 *  prose-named things (`node --test`, `quay complete`, `Validation §4`, `OUTER-LOOP`), 110 symbols
 *  and 38 paths — v1's prefix only asks for paths/symbols/fields/methods/metrics/filenames. */
export const CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT = "conservative-granularity/v2";

export const EXTRACTION_PROMPT_VARIANTS = [
  "default",
  CONSERVATIVE_GRANULARITY_PROMPT_VARIANT,
  CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT,
] as const;

export type ExtractionPromptVariant = (typeof EXTRACTION_PROMPT_VARIANTS)[number];

/** The production selection. A call that does not name a variant gets exactly this. */
export const DEFAULT_EXTRACTION_PROMPT_VARIANT: ExtractionPromptVariant = "default";

export function isExtractionPromptVariant(value: unknown): value is ExtractionPromptVariant {
  return typeof value === "string" && (EXTRACTION_PROMPT_VARIANTS as readonly string[]).includes(value);
}

/**
 * The prompt/schema namespace ONE variant's extractions are cached under.
 *
 * The variant id is a SUFFIX of the base schema, never a second base literal (硬规则 5b): a base
 * literal copied here would drift the moment `EXTRACTION_PROMPT_SCHEMA` is bumped, and every
 * variant object would then claim a base it no longer matches. `default` returns the base
 * unchanged — that is the whole point, and a test asserts the LITERAL so a silent switch goes red.
 *
 * ⛔ An unknown variant THROWS. Returning the default schema for it would make 「I did not
 * understand the selection」 indistinguishable from 「default was selected」 (硬规则 3b), and the
 * caller would then cache a variant answer as a production hit.
 */
export function promptSchemaForVariant(variant: ExtractionPromptVariant): string {
  if (variant === DEFAULT_EXTRACTION_PROMPT_VARIANT) return EXTRACTION_PROMPT_SCHEMA;
  if (isExtractionPromptVariant(variant)) return `${EXTRACTION_PROMPT_SCHEMA}+${variant}`;
  throw new Error(`UNKNOWN_PROMPT_VARIANT: ${JSON.stringify(variant)} (known: ${EXTRACTION_PROMPT_VARIANTS.join(", ")})`);
}

/**
 * Read a ROLLOUT FLAG into a variant selection, fail-closed.
 *
 * `absent` (undefined/null) and `false` mean 「not enabled」 ⇒ `default`: the production prompt stays
 * the production prompt. `true` enables the adopted conservative variant. An explicit variant id is
 * accepted verbatim. ⛔ Anything else — a typo (`"cons"`), a number, an object, `""` — THROWS with a
 * named reason instead of falling back to `default`: a malformed opt-in that silently reads as
 * 「off」 is a rollout nobody can tell failed, and one that silently reads as 「on」 would switch the
 * production prompt on a typo. Neither is a default.
 */
export function selectExtractionPromptVariant(flag: unknown): ExtractionPromptVariant {
  if (flag === undefined || flag === null || flag === false) return DEFAULT_EXTRACTION_PROMPT_VARIANT;
  if (flag === true) return CONSERVATIVE_GRANULARITY_PROMPT_VARIANT;
  if (isExtractionPromptVariant(flag)) return flag;
  throw new Error(`UNKNOWN_PROMPT_VARIANT_FLAG: ${JSON.stringify(flag)} (expected absent/false, true, or one of: ${EXTRACTION_PROMPT_VARIANTS.join(", ")})`);
}

/** The document/object schema versions this module writes. */
export const SEMANTIC_OBJECT_SCHEMA = "quay-extraction-object/v1";
export const SEMANTIC_INDEX_SCHEMA = "quay-semantic-index/v1";

/** The four artifact dimensions every registered shape declares (the `SHAPE_SECTIONS` keys). A
 *  `finding`-shape task has no `plan` dimension — that is the shape's spec, not a waiver here. */
export type CanonicalSlot = "proposal" | "plan" | "ac" | "dod";

/** The registered shapes, in the table's own order. `unknown` is NOT a shape: an unregistered body
 *  carries no one. */
export const REGISTERED_SHAPES = ["contract", "finding", "plan", "proposal"] as const;
export type RegisteredShape = (typeof REGISTERED_SHAPES)[number];

/** `recognized` — a registered shape carrier heading was found.
 *  `unrecognized-shape` — the body has `##` headings, but none is a registered shape carrier.
 *  `missing-shape` — the body has no `##` heading at all.
 *  ⛔ These three are independent readings; none of them equals 「0 sections」. */
export type ShapeState = "recognized" | "unrecognized-shape" | "missing-shape";

export interface SlotContract {
  slot: CanonicalSlot;
  /** Every heading (exact text, no `##`) the tables register for this slot, in table order. */
  headings: string[];
  /** The canonical heading used to canonicalize a section's source: the FIRST registered variant
   *  (`Finding` for a finding-shape proposal slot, `Contract` for a contract-shape plan slot). */
  canonicalHeading: string;
}

export interface ShapeContract {
  shape: RegisteredShape;
  slots: SlotContract[];
}

/** The contract, GENERATED from `SHAPE_SECTIONS` — never hand-listed. */
export function canonicalContract(): ShapeContract[] {
  return REGISTERED_SHAPES.map((shape) => ({
    shape,
    slots: Object.entries(SHAPE_SECTIONS[shape]).map(([slot, headings]) => ({
      slot: slot as CanonicalSlot,
      headings: [...(headings as readonly string[])],
      canonicalHeading: (headings as readonly string[])[0],
    })),
  }));
}

/** The shape's contract, or `null` for a shape the tables do not register. */
export function contractForShape(shape: TaskShape | string): ShapeContract | null {
  const found = canonicalContract().find((c) => c.shape === shape);
  return found ?? null;
}

/** Half-open `[start, end)` offsets into a body string. */
export interface SourceSpan {
  start: number;
  end: number;
}

/** One `##`/`#` block: its heading text, depth, body and 0-based line position. */
export interface SectionBlock {
  depth: number;
  heading: string;
  content: string;
  /** 0-based line index of the heading line. */
  headingLine: number;
  /** Offsets of the heading LINE (its text, without the trailing newline) inside the authored body. */
  headingSpan: SourceSpan;
  /** Offsets of the block's CONTENT lines inside the authored body (`content` is this slice, with
   *  line endings normalized — see `spanOffsets`). Empty for a heading with no content. */
  contentSpan: SourceSpan;
}

const HEADING_RE = /^(#{1,6})[ \t]+(\S.*?)[ \t]*$/;

/**
 * Normalize a body's line endings (`\r\n`/`\r` → `\n`) while keeping a map from every NORMALIZED
 * offset back to the AUTHORED string offset it came from.
 *
 * WHY A MAP AND NOT JUST THE NORMALIZED TEXT (GOAL-932 / AC-1102): the scanner must keep reading
 * normalized text — `HEADING_RE`'s `$` cannot match a CRLF line, which is why `sectionBlocks`
 * normalizes before scanning — but a domain-history citation has to point at the AUTHORED bytes of
 * the frozen body, not at a re-serialized copy. Without the map, a CRLF body's spans would be off by
 * one per preceding line, and an excerpt sliced with them would be a DIFFERENT string from the one
 * its hash names (the failure mode 硬规则 4c describes: a criterion whose quantity does not survive
 * the layers between production and reading). The map is additive: no existing field changes.
 */
export function spanOffsets(raw: string): { text: string; offsets: number[] } {
  const source = typeof raw === "string" ? raw : "";
  let text = "";
  const offsets: number[] = [];
  for (let i = 0; i < source.length; i += 1) {
    offsets.push(i);
    if (source[i] === "\r") {
      // CRLF is ONE line terminator: its normalized `\n` starts at the `\r` (so a span that begins
      // on that line still starts at the authored CR), and the `\n` half is consumed with it.
      if (source[i + 1] === "\n") i += 1;
      text += "\n";
    } else {
      text += source[i];
    }
  }
  offsets.push(source.length);
  return { text, offsets };
}

/**
 * ALL depth ≤ 2 blocks of `body`, in document order, each running until the next heading of the
 * same-or-shallower depth (or the end of the body) — the kernel `extractSection` termination rule.
 * Deeper headings (`### …`) are NOT separate blocks: their lines belong to the enclosing block
 * (that is what 「a `## X` section extends through its `### ` subheadings」 means).
 *
 * An H1 block is returned too (depth 1 terminates an H2 block, exactly as `extractSection` does);
 * the slot matcher below requires depth 2, so an H1 never becomes a slot.
 *
 * ⛔ LINE ENDINGS ARE NORMALIZED BEFORE SCANNING (`\r\n`/`\r` → `\n`), the same normalization
 * `canonicalizeSectionContent` performs. Without it a CRLF body's heading line keeps a trailing `\r`
 * that the exact-match rule then rejects — every section of a Windows-authored task would silently
 * become "unmapped", which is a scanner artifact masquerading as a contract verdict (measured: the
 * G2 arm of quay-semantic-section-contract.test.mjs was red for exactly this). The `content` field
 * is therefore the authored body with its line endings normalized, nothing else changed.
 *
 * `headingSpan`/`contentSpan` are offsets into the AUTHORED (un-normalized) body, mapped back
 * through `spanOffsets`, so a citation can be sliced out of the frozen bytes at exactly the
 * coordinates it names. ⛔ `content` stays the NORMALIZED slice (its documented meaning is
 * unchanged); a caller that wants authored bytes slices the body with `contentSpan`.
 */
export function sectionBlocks(body: string): SectionBlock[] {
  const source = typeof body === "string" ? body : "";
  const { text, offsets } = spanOffsets(source);
  const lines = text.split("\n");
  const lineStarts: number[] = [];
  let at = 0;
  for (const line of lines) {
    lineStarts.push(at);
    at += line.length + 1;
  }
  const rawSpan = (startNorm: number, endNorm: number): SourceSpan => ({
    start: offsets[startNorm],
    end: offsets[endNorm],
  });
  const blocks: SectionBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const m = HEADING_RE.exec(lines[i]);
    if (!m || m[1].length > 2) {
      i += 1;
      continue;
    }
    const depth = m[1].length;
    const stopRe = new RegExp(`^#{1,${depth}}[ \\t]`);
    let j = i + 1;
    while (j < lines.length && !stopRe.test(lines[j])) j += 1;
    const content = lines.slice(i + 1, j).join("\n");
    const contentStart = i + 1 < lines.length ? lineStarts[i + 1] : text.length;
    blocks.push({
      depth,
      heading: m[2],
      content,
      headingLine: i,
      headingSpan: rawSpan(lineStarts[i], lineStarts[i] + lines[i].length),
      contentSpan: rawSpan(contentStart, contentStart + content.length),
    });
    i = j;
  }
  return blocks;
}

/**
 * Classify a body's shape state. `recognized` iff `detectShape` (the kernel's one shape judge)
 * names a registered shape; otherwise `unrecognized-shape` when the body carries any `##` heading,
 * `missing-shape` when it carries none.
 */
export function classifyShapeState(body: string): { shape: TaskShape; shapeState: ShapeState } {
  const shape = detectShape(typeof body === "string" ? body : "");
  if (shape !== "unknown") return { shape, shapeState: "recognized" };
  const hasH2 = sectionBlocks(body).some((b) => b.depth === 2);
  return { shape, shapeState: hasH2 ? "unrecognized-shape" : "missing-shape" };
}

/** Section source canonicalization — the ONLY normalizer, versioned by CANONICALIZATION_VERSION.
 *  CRLF → LF; trailing whitespace per line stripped; runs of 3+ newlines collapsed to 2; outer
 *  whitespace trimmed. Nothing else: changing what a section SAYS must change the hash, and changing
 *  only how it is laid out must not. */
export function canonicalizeSectionContent(raw: string): string {
  return String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** sha256 of a section's canonical source (`## <canonical heading>` + canonical content). */
export function sectionSourceHash(canonicalHeading: string, canonicalContent: string): string {
  return "sha256:" + createHash("sha256").update(`## ${canonicalHeading}\n${canonicalContent}`, "utf8").digest("hex");
}

/** One semantic section instance — the unit the cache is keyed on. */
export interface CanonicalSection {
  slot: CanonicalSlot;
  /** 0-based index among the task's sections OF THIS SLOT, in document order. */
  occurrence: number;
  /** The heading exactly as authored (e.g. `AC（draft）`). */
  heading: string;
  /** The contract's canonical heading for this slot. */
  canonicalHeading: string;
  /** 0-based index among ALL of the task's mapped sections, in document order. */
  order: number;
  /** Body exactly as authored. */
  content: string;
  /** Offsets of this section's heading line inside the AUTHORED body (see `sectionBlocks`). */
  headingSpan: SourceSpan;
  /** Offsets of this section's content inside the AUTHORED body. `content` is the same slice with
   *  line endings normalized; the offsets are the coordinates a citation is sliced with. */
  contentSpan: SourceSpan;
  canonicalContent: string;
  sourceHash: string;
  nonWhitespaceChars: number;
  /** true ⇔ there is too little content for an extraction to be meaningful (see `deferred`). */
  deferred: boolean;
}

export interface SectionScan {
  shape: TaskShape;
  shapeState: ShapeState;
  /** Every mapped section instance, document order. */
  sections: CanonicalSection[];
  /** `##` headings under `recognized` that no registered variant matches — reported, never dropped. */
  unmappedHeadings: string[];
  /** Slots the shape's contract declares for which the body carries NO heading instance. */
  absentSlots: CanonicalSlot[];
  /** `null` when the shape is not recognized (there is nothing to count against). */
  slotCounts: Record<string, number> | null;
}

/** The content floor below which a section is not worth sending to a model. It is the SAME floor
 *  the artifact-completeness judge uses (`MIN_SECTION_CHARS`, kernel) — one constant, not a second
 *  number that could drift from it. */
export const SECTION_EXTRACTION_MIN_CHARS = MIN_SECTION_CHARS;

/**
 * Scan a task body into canonical section instances.
 *
 * - A `##` heading matches a slot only if its text EXACTLY equals a registered variant for the
 *   task's shape (`## Acceptance Criteria for the OLD design` and `## Finding (measured …)` are
 *   unmapped, matching the judges' exact-heading rule).
 * - Duplicate headings (same slot, any variant) become occurrence 0,1,2… — distinct identities.
 * - `AC（draft）` / `AC (draft)` are registered on the FINDING shape only, from the tables.
 * - An unrecognized/missing shape yields NO sections; that state is carried in `shapeState`.
 */
export function scanTaskSections(body: string): SectionScan {
  const { shape, shapeState } = classifyShapeState(body);
  const contract = contractForShape(shape);
  if (!contract) {
    return {
      shape,
      shapeState,
      sections: [],
      unmappedHeadings: sectionBlocks(body).filter((b) => b.depth === 2).map((b) => b.heading),
      absentSlots: [],
      slotCounts: null,
    };
  }
  const slotHeadings = new Map<string, CanonicalSlot>();
  for (const slot of contract.slots) {
    for (const heading of slot.headings) slotHeadings.set(heading, slot.slot);
  }
  const sections: CanonicalSection[] = [];
  const unmappedHeadings: string[] = [];
  const occurrences = new Map<CanonicalSlot, number>();
  const slotCounts: Record<string, number> = {};
  for (const block of sectionBlocks(body)) {
    if (block.depth !== 2) continue;
    const slot = slotHeadings.get(block.heading);
    if (!slot) {
      unmappedHeadings.push(block.heading);
      continue;
    }
    const slotContract = contract.slots.find((s) => s.slot === slot)!;
    const occurrence = occurrences.get(slot) ?? 0;
    occurrences.set(slot, occurrence + 1);
    const canonicalContent = canonicalizeSectionContent(block.content);
    const nonWhitespaceChars = canonicalContent.replace(/\s/g, "").length;
    sections.push({
      slot,
      occurrence,
      heading: block.heading,
      canonicalHeading: slotContract.canonicalHeading,
      order: sections.length,
      content: block.content,
      headingSpan: block.headingSpan,
      contentSpan: block.contentSpan,
      canonicalContent,
      sourceHash: sectionSourceHash(slotContract.canonicalHeading, canonicalContent),
      nonWhitespaceChars,
      deferred: nonWhitespaceChars < SECTION_EXTRACTION_MIN_CHARS,
    });
    slotCounts[slot] = (slotCounts[slot] ?? 0) + 1;
  }
  const absentSlots = contract.slots
    .map((s) => s.slot)
    .filter((slot) => (slotCounts[slot] ?? 0) === 0);
  return { shape, shapeState, sections, unmappedHeadings, absentSlots, slotCounts };
}

/** The published contract description — what `report plan` prints so a consumer can prove WHICH
 *  contract a plan was computed under without reading this file. */
export function describeContract(): {
  canonicalizationVersion: string;
  extractionContract: string;
  promptSchema: string;
  objectSchema: string;
  indexSchema: string;
  minSectionChars: number;
  shapes: ShapeContract[];
} {
  return {
    canonicalizationVersion: CANONICALIZATION_VERSION,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    objectSchema: SEMANTIC_OBJECT_SCHEMA,
    indexSchema: SEMANTIC_INDEX_SCHEMA,
    minSectionChars: SECTION_EXTRACTION_MIN_CHARS,
    shapes: canonicalContract(),
  };
}
