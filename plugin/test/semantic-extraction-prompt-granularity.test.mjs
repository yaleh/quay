// @test-group engine
// semantic-extraction-prompt-granularity.test.mjs — the versioned conservative prompt variant
// (task gap-model-batch-prompt-granularity, GOAL-1000 model-batch AC-1083).
//
// WHAT THIS FILE PROVES (each arm a COMPUTED reading, never a claim):
//   A1 POSITIVE VARIANT SHAPE — the conservative variant carries the short granularity prefix
//      (separate bullets/requirements as claims · do not split one assertion's examples/qualifiers ·
//      enumerate named file paths/symbols/fields/methods/metrics/test filenames) and adds NOTHING
//      else: no system prompt, no open-question appendix, and a bounded number of added characters.
//   A2 UNCHANGED DEFAULT — with no variant selected the prompt text is byte-identical to the
//      pre-variant prompt (frozen baseline in this file, NOT produced by the module under test), and
//      its cache namespace is still the frozen literal `quay-task-semantic-extract-prompt/v1`.
//   A3 CACHE-KEY / VERSION — selecting the variant changes the prompt schema, therefore the semantic
//      fingerprint, therefore a PRE-CHANGE object is a `miss` (never a hit) under the variant. The
//      same object stays a `hit` under the default, so the invalidation is scoped to the selection.
//   A4 NEGATIVE CONTROLS — the three mutations the AC names are failures of A1/A2/A3 themselves:
//      prefix removed ⇒ A1 red (the prefix lines are asserted individually); a long system
//      instruction or openQuestions appendix added ⇒ A1 red (added-set equality + length + role
//      markers); default selection silently switched ⇒ A2 red (frozen literal + frozen text).
//      `selectExtractionPromptVariant` is fail-closed: a malformed opt-in throws, and 「I did not
//      understand the flag」 is never reported as 「default selected」 (硬规则 3b).
//
// Run: node --test plugin/test/semantic-extraction-prompt-granularity.test.mjs

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CONSERVATIVE_GRANULARITY_PROMPT_VARIANT,
  CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT,
  DEFAULT_EXTRACTION_PROMPT_VARIANT,
  EXTRACTION_PROMPT_SCHEMA,
  EXTRACTION_PROMPT_VARIANTS,
  isExtractionPromptVariant,
  promptSchemaForVariant,
  selectExtractionPromptVariant,
} from "../../packages/quay/src/semantic/section-contract.ts";
import {
  CONSERVATIVE_GRANULARITY_PREFIX_LINES,
  CONSERVATIVE_GRANULARITY_V2_ADDITION_LINES,
  CONSERVATIVE_GRANULARITY_V2_PREFIX_LINES,
  buildBatchExtractionPrompt,
  extractionPromptSelection,
} from "../../packages/quay/src/semantic/task-semantic-service.ts";
import {
  buildTaskSemanticKeys,
  diffSectionKeys,
  sectionIdentity,
} from "../../packages/quay/src/semantic/semantic-fingerprint.ts";
import { createSemanticStore } from "../../packages/quay/src/semantic/semantic-store.ts";

// ── the FROZEN baseline: what the production prompt said BEFORE the variant ────────────────────
// ⛔ Built here by hand on purpose. Deriving it from the module under test would make 「the default
// did not move」 a tautology (硬规则 4): the expectation must not be produced by the code it judges.
const BASELINE_SCHEMA = "quay-task-semantic-extract-prompt/v1";
const BASELINE_RULES = [
  "Rules:",
  "- id: copy the SECTION id VERBATIM (`s1`, `s2`, … — the short id in that section's header). It is the only way an answer is matched to a section.",
  "- Emit exactly one item per section. Never merge two sections, never omit one, never invent an id.",
  "- summary: at most 200 characters, in the section's own language, stating what the section commits to. Keep it short: the WHOLE reply must stay valid JSON.",
  "- claims: each falsifiable statement the section makes (may be empty; omit items you have nothing to add for).",
  "- entities: file paths, task ids, goal ids or symbols the section names (may be empty).",
  "- openQuestions: what the section leaves undecided or unverified (may be empty).",
];

function workItems() {
  return [
    {
      identity: "T-1|ac#1|fp1:" + "a".repeat(64),
      taskId: "T-1",
      title: "A task whose AC has two independent requirements",
      shape: "contract",
      slot: "ac",
      occurrence: 1,
      canonicalHeading: "## Acceptance Criteria",
      canonicalContent:
        "## Acceptance Criteria\n\n- [ ] `packages/quay/src/cli/semantic-warmup.ts` keeps `batchSize` as the per-call cap.\n- [ ] `plugin/test/semantic-warmup-batching.test.mjs` still passes; `hitRate` metric is reported.\n",
      fingerprint: "fp1:" + "a".repeat(64),
      sourceHash: "sha256:" + "b".repeat(64),
      firstDirtyAt: "2026-12-27T00:00:00.000Z",
      attempts: 0,
    },
    {
      identity: "T-1|dod#1|fp1:" + "c".repeat(64),
      taskId: "T-1",
      title: "A task whose AC has two independent requirements",
      shape: "contract",
      slot: "dod",
      occurrence: 1,
      canonicalHeading: "## Definition of Done",
      canonicalContent:
        "## Definition of Done\n\n`semanticWarmupStatus()` reports `calls` and `sections`, not a boolean.\n",
      fingerprint: "fp1:" + "c".repeat(64),
      sourceHash: "sha256:" + "d".repeat(64),
      firstDirtyAt: "2026-12-27T00:00:00.000Z",
      attempts: 0,
    },
  ];
}

/** Lines of `b` that are not in `a`, as a multiset-preserving diff (order kept). */
function addedLines(a, b) {
  const counts = new Map();
  for (const line of a.split("\n")) counts.set(line, (counts.get(line) ?? 0) + 1);
  const out = [];
  for (const line of b.split("\n")) {
    const n = counts.get(line) ?? 0;
    if (n > 0) counts.set(line, n - 1);
    else out.push(line);
  }
  return out;
}

const createdDirs = [];
after(() => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});
function makeRoot(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
}

// ── A0: the vocabulary itself ──────────────────────────────────────────────────────────────────
test("A0 the variant vocabulary is closed and versioned", () => {
  assert.deepEqual(
    [...EXTRACTION_PROMPT_VARIANTS],
    ["default", "conservative-granularity/v1", "conservative-granularity/v2"],
  );
  assert.equal(DEFAULT_EXTRACTION_PROMPT_VARIANT, "default");
  assert.equal(CONSERVATIVE_GRANULARITY_PROMPT_VARIANT, "conservative-granularity/v1");
  assert.equal(CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT, "conservative-granularity/v2");
  assert.equal(isExtractionPromptVariant("default"), true);
  assert.equal(isExtractionPromptVariant("conservative-granularity/v1"), true);
  assert.equal(isExtractionPromptVariant("conservative-granularity/v2"), true);
  // Enumerated, not booleanised: three DIFFERENT non-variants are all rejected.
  for (const bogus of ["", "cons", "v1", "DEFAULT", null, 1]) {
    assert.equal(isExtractionPromptVariant(bogus), false, `isExtractionPromptVariant(${JSON.stringify(bogus)}) must be false`);
  }
});

// ── A1: positive variant shape ────────────────────────────────────────────────────────────────
test("A1 the conservative variant carries the short prefix and adds nothing else", () => {
  const items = workItems();
  const base = buildBatchExtractionPrompt(items);
  const variant = buildBatchExtractionPrompt(items, { promptVariant: CONSERVATIVE_GRANULARITY_PROMPT_VARIANT });

  // (a) the three granularity instructions are PRESENT, each exactly once (removal ⇒ red).
  assert.equal(CONSERVATIVE_GRANULARITY_PREFIX_LINES.length, 4, "the prefix is a title line + exactly three instructions");
  for (const line of CONSERVATIVE_GRANULARITY_PREFIX_LINES) {
    assert.equal(variant.split(line).length - 1, 1, `prefix line missing or duplicated: ${line}`);
  }
  assert.match(variant, /separate bullets\/requirements as separate claims/i);
  assert.match(variant, /do not split one assertion's examples\/qualifiers/i);
  assert.match(variant, /enumerate named file paths\/symbols\/fields\/methods\/metrics\/test filenames/i);

  // (b) SHORT: the whole addition is the prefix lines and nothing else (byte-exact added set).
  const added = addedLines(base, variant);
  assert.deepEqual(added, [...CONSERVATIVE_GRANULARITY_PREFIX_LINES]);
  const addedChars = added.join("\n").length;
  assert.ok(addedChars <= 700, `prefix must stay short (was ${addedChars} chars; a system prompt is not the adopted fix)`);

  // (c) NOT a system prompt: no role framing / system marker / prompt-injection scaffolding.
  for (const line of added) {
    assert.doesNotMatch(line, /^\s*(system|SYSTEM|system prompt)\s*[:\-]/);
    assert.doesNotMatch(line, /you are an? (helpful |expert |senior )?(system|assistant|ai)\b/i);
  }
  assert.equal(variant.match(/you are/gi), null, "the variant must not introduce any role framing");

  // (d) NOT an open-question appendix: the variant mentions open questions exactly as often as the
  //     default does (the existing `openQuestions` rules), i.e. ZERO new open-question instruction.
  const oqCount = (s) => (s.match(/open question/gi) ?? []).length;
  assert.equal(oqCount(variant), oqCount(base), "the variant must not add an open-question appendix");
  assert.equal(oqCount(added.join("\n")), 0, "no added line may mention open questions");

  // (e) non-vacuity: the section bodies still reach the variant prompt (else the diff above would
  //     be comparing two empty renderings).
  for (const item of items) {
    assert.ok(variant.includes(item.canonicalContent), "every section body must still be in the variant prompt");
    assert.ok(variant.includes(`task=${item.taskId} slot=${item.slot}#${item.occurrence}`));
  }
});

// ── A2: the default did NOT move ──────────────────────────────────────────────────────────────
test("A2 the default prompt text and namespace are unchanged", () => {
  const items = workItems();
  const expected = [
    `You extract ${items.length} canonical section(s) of quay tasks in ONE reply. Reply with STRICT JSON only — no prose, no markdown fence.`,
    'The JSON object must have exactly one key: {"items": [...]} with ONE item per requested section.',
    'Each item must be {"id": string, "summary": string, "claims": string[], "entities": string[], "openQuestions": string[], "version": "quay-task-semantic-extract/v1"}.',
    ...BASELINE_RULES,
    "",
    `=== SECTION id=s1 task=${items[0].taskId} slot=${items[0].slot}#${items[0].occurrence} (begin) ===`,
    `TASK TITLE: ${items[0].title}`,
    items[0].canonicalContent,
    "=== SECTION (end) ===",
    "",
    `=== SECTION id=s2 task=${items[1].taskId} slot=${items[1].slot}#${items[1].occurrence} (begin) ===`,
    `TASK TITLE: ${items[1].title}`,
    items[1].canonicalContent,
    "=== SECTION (end) ===",
    "",
  ].join("\n");

  // (a) no selection ⇒ frozen text. ⛔ A silent switch to the variant fails HERE.
  assert.equal(buildBatchExtractionPrompt(items), expected);
  // (b) an EXPLICIT default selects the same text (the selector is not the only safe path).
  assert.equal(buildBatchExtractionPrompt(items, { promptVariant: DEFAULT_EXTRACTION_PROMPT_VARIANT }), expected);
  // (c) an absent/empty `opts` object is the same as no opts at all.
  assert.equal(buildBatchExtractionPrompt(items, {}), expected);
  // (d) the default namespace is the FROZEN literal the production cache is already written under.
  assert.equal(EXTRACTION_PROMPT_SCHEMA, BASELINE_SCHEMA);
  assert.equal(promptSchemaForVariant("default"), BASELINE_SCHEMA);
  // (e) the rollout flag is OFF when absent — undefined/null/false all mean the production default.
  for (const off of [undefined, null, false]) {
    assert.equal(selectExtractionPromptVariant(off), "default");
    assert.deepEqual(extractionPromptSelection(off), { variant: "default", promptSchema: BASELINE_SCHEMA });
  }
});

// ── A3: cache-key / version, and the scoped miss ──────────────────────────────────────────────
test("A3 selecting the variant changes the schema and a pre-change object is a miss", () => {
  const items = workItems();

  // (a) the namespaces are DIFFERENT and the variant's is derived from the base (no second literal).
  const variantSchema = promptSchemaForVariant(CONSERVATIVE_GRANULARITY_PROMPT_VARIANT);
  assert.notEqual(variantSchema, BASELINE_SCHEMA);
  assert.equal(variantSchema, `${BASELINE_SCHEMA}+conservative-granularity/v1`);
  assert.ok(variantSchema.startsWith(BASELINE_SCHEMA + "+"));

  // (b) the flag pairs variant with namespace in ONE value (a caller cannot select one without the other).
  assert.deepEqual(extractionPromptSelection(true), {
    variant: CONSERVATIVE_GRANULARITY_PROMPT_VARIANT,
    promptSchema: variantSchema,
  });
  assert.deepEqual(extractionPromptSelection(CONSERVATIVE_GRANULARITY_PROMPT_VARIANT), {
    variant: CONSERVATIVE_GRANULARITY_PROMPT_VARIANT,
    promptSchema: variantSchema,
  });

  // (c) fingerprint level: the same sections under the two namespaces are ALL misses, zero hits.
  // A RECOGNIZED shape is required for any section to be scanned at all (a body the contract does
  // not know yields zero keys — 硬规则 3b), so the fixture carries a full four-artifact body.
  const body = [
    "## Proposal",
    "The proposal explains why this task exists and what it changes in the extraction plane today.",
    "",
    "## Contract",
    "The contract states what must hold before this task may land, in a sentence long enough to extract.",
    "",
    "## Acceptance Criteria",
    "- [ ] `packages/quay/src/cli/semantic-warmup.ts` keeps `batchSize` as the per-call cap it is now.",
    "- [ ] `plugin/test/semantic-warmup-batching.test.mjs` still passes and reports the `hitRate` metric.",
    "",
    "## Definition of Done",
    "The real landing is observed: `semanticWarmupStatus()` reports `calls` and `sections`, not a boolean.",
    "",
  ].join("\n");
  const task = { id: "T-1", title: items[0].title, body };
  const scope = "ws:fixture";
  const underDefault = buildTaskSemanticKeys({ workspaceScope: scope, task, servedModel: "m", promptSchema: BASELINE_SCHEMA });
  const underVariant = buildTaskSemanticKeys({ workspaceScope: scope, task, servedModel: "m", promptSchema: variantSchema });
  assert.equal(underDefault.sections.length, 4, "the fixture must scan to four sections (non-vacuity)");
  assert.equal(underVariant.sections.length, 4);
  sameIdentities(underDefault.sections, underVariant.sections);
  const diff = diffSectionKeys(underDefault.sections, underVariant.sections);
  assert.equal(diff.hit.length, 0);
  assert.equal(diff.miss.length, 4);
  assert.equal(diff.added.length + diff.removed.length, 0);
  for (const entry of underVariant.sections) {
    assert.equal(entry.fingerprint.parts.promptSchema, variantSchema);
  }
  // and the default keys are UNCHANGED by the variant's existence (no invalidation when off).
  const again = buildTaskSemanticKeys({ workspaceScope: scope, task, servedModel: "m", promptSchema: BASELINE_SCHEMA });
  assert.equal(diffSectionKeys(underDefault.sections, again.sections).hit.length, 4);

  // (d) STORE level — the AC's own sentence: a pre-change object is NOT a hit under the variant.
  const root = makeRoot("quay-prompt-granularity-");
  const store = createSemanticStore({ root });
  const written = store.writeObject({
    fingerprint: underDefault.sections[0].fingerprint.key,
    workspaceScope: scope,
    taskId: "T-1",
    shape: "contract",
    slot: underDefault.sections[0].section.slot,
    occurrence: underDefault.sections[0].section.occurrence,
    sourceHash: underDefault.sections[0].section.sourceHash,
    canonicalizationVersion: underDefault.sections[0].fingerprint.parts.canonicalizationVersion,
    extractionContract: underDefault.sections[0].fingerprint.parts.extractionContract,
    promptSchema: BASELINE_SCHEMA,
    servedModel: "m",
    extractedAt: "2026-12-27T00:00:00.000Z",
    payload: { summary: "a pre-change reading", claims: [], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" },
  });
  assert.equal(written.created, true);
  // The object is durable; the DERIVED index is what `resolve` reads, so rebuild it once (the same
  // order the extraction plane uses: object first, index derived from the facts).
  assert.equal(store.rebuildIndex().objectCount, 1);
  // the object the index knows about is still a HIT for the default namespace …
  assert.equal(store.resolve(underDefault.sections[0].fingerprint.key).state, "hit");
  // … and a MISS (not a hit, not a tombstone, not dangling) for the variant namespace.
  assert.equal(store.resolve(underVariant.sections[0].fingerprint.key).state, "miss");
});

function sameIdentities(a, b) {
  assert.deepEqual(a.map((e) => sectionIdentity(e.section)), b.map((e) => sectionIdentity(e.section)));
}

// ── A4: negative controls — the mutations the AC names go RED ──────────────────────────────────
test("A4 a malformed opt-in is fail-closed, never silently default", () => {
  // A typo must NOT read as 「off」 (which would make a rollout nobody can tell failed) and must NOT
  // read as 「on」 (which would switch the production prompt on a typo).
  for (const bogus of ["cons", "", "true", 1, 0, {}, [], "conservative-granularity"]) {
    assert.throws(
      () => selectExtractionPromptVariant(bogus),
      /UNKNOWN_PROMPT_VARIANT_FLAG/,
      `selectExtractionPromptVariant(${JSON.stringify(bogus)}) must throw`,
    );
  }
  // An unknown VARIANT cannot be rendered as the default text under a foreign namespace either.
  // (v2 is REGISTERED; the unregistered one is now v3 — a variant id is never reused.)
  assert.throws(() => promptSchemaForVariant("conservative-granularity/v3"), /UNKNOWN_PROMPT_VARIANT/);
  assert.throws(
    () => buildBatchExtractionPrompt(workItems(), { promptVariant: "conservative-granularity/v3" }),
    /UNKNOWN_PROMPT_VARIANT/,
  );
});

// ── A5: v2 — the omission-closing successor, ON TOP of an unchanged v1 ────────────────────────
//
// v1's text produced the GOAL-929 failing reading (entity omission 0.2012 vs a 0.20 ceiling), and
// that reading is only attributable while the text is unchanged. v2 must therefore be v1 PLUS an
// addition — never an edit of v1 — and must stay the same KIND of thing v1 is: a SHORT user prefix,
// no system prompt, no open-question appendix, and never selected by default.

/** Presence: every expected prefix line appears exactly once in `prompt`. */
function prefixPresenceViolations(prompt, expectedLines) {
  const violations = [];
  for (const line of expectedLines) {
    const seen = prompt.split(line).length - 1;
    if (seen !== 1) violations.push(`prefix line present ${seen}x (expected 1): ${line}`);
  }
  return violations;
}

/** SHAPE: what the variant ADDS to the base prompt is short, has no role framing and no
 *  open-question appendix. ⛔ Deliberately a predicate, so the negative controls below exercise the
 *  SAME code the positive assertion uses instead of a re-typed copy of it. */
function variantShapeViolations(base, variant) {
  const violations = [];
  const added = addedLines(base, variant);
  const addedText = added.join("\n");
  if (added.length === 0) violations.push("the variant adds nothing — it would not be a variant at all");
  if (addedText.length > 700) violations.push(`added text is ${addedText.length} chars (> 700): a system prompt is not the adopted fix`);
  for (const line of added) {
    if (/^\s*(system|SYSTEM|system prompt)\s*[:\-]/.test(line)) violations.push(`system marker in added line: ${line}`);
    if (/you are an? (helpful |expert |senior )?(system|assistant|ai)\b/i.test(line)) violations.push(`role framing in added line: ${line}`);
  }
  if ((variant.match(/you are/gi) ?? []).length > 0) violations.push("the variant introduces role framing");
  const countOpenQuestions = (text) => (text.match(/open question/gi) ?? []).length;
  if (countOpenQuestions(variant) !== countOpenQuestions(base)) violations.push("the variant adds an open-question appendix");
  return violations;
}

test("A5 conservative-granularity/v2 = v1's lines (byte-identical) + one short addition, never the default", () => {
  const items = workItems();
  const base = buildBatchExtractionPrompt(items);
  const v1 = buildBatchExtractionPrompt(items, { promptVariant: CONSERVATIVE_GRANULARITY_PROMPT_VARIANT });
  const v2 = buildBatchExtractionPrompt(items, { promptVariant: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT });

  // (a) v1's text did NOT move: the reading it produced stays attributable to it. The composition is
  //     literal (v2's prefix list starts with v1's list), and each v1 line appears once in v2.
  assert.deepEqual(
    CONSERVATIVE_GRANULARITY_V2_PREFIX_LINES.slice(0, CONSERVATIVE_GRANULARITY_PREFIX_LINES.length),
    [...CONSERVATIVE_GRANULARITY_PREFIX_LINES],
    "v2's prefix must START with v1's lines, byte-identical",
  );
  assert.deepEqual(
    addedLines(base, v1),
    [...CONSERVATIVE_GRANULARITY_PREFIX_LINES],
    "v1 still adds exactly its four lines and nothing else",
  );
  assert.deepEqual(
    addedLines(base, v2),
    [...CONSERVATIVE_GRANULARITY_PREFIX_LINES, ...CONSERVATIVE_GRANULARITY_V2_ADDITION_LINES],
    "v2 adds v1's lines plus its own addition and nothing else",
  );
  assert.deepEqual(prefixPresenceViolations(v2, CONSERVATIVE_GRANULARITY_V2_PREFIX_LINES), []);

  // (b) SHORT: the whole addition stays inside the SAME length ceiling v1 lives under — the ceiling is
  //     NOT raised for v2's benefit.
  const addedChars = addedLines(base, v2).join("\n").length;
  assert.ok(addedChars <= 700, `v2's addition must stay short (was ${addedChars} chars; the ceiling is not raised)`);

  // (c) NOT a system prompt, NOT an open-question appendix.
  assert.deepEqual(variantShapeViolations(base, v1), [], "v1 must satisfy the shared shape predicate");
  assert.deepEqual(variantShapeViolations(base, v2), [], "v2 must satisfy the shared shape predicate");

  // (d) the addition names the MISS KINDS the judge measured (ids, qualified ids, command phrases) —
  //     a v2 that merely repeats v1 would leave the deficit untouched.
  const addition = CONSERVATIVE_GRANULARITY_V2_ADDITION_LINES.join("\n");
  assert.match(addition, /\bids?\b/i);
  assert.match(addition, /command phrases?/i);
  assert.match(addition, /QN-033/);

  // (e) NAMESPACE: the suffix rule, never a second base literal.
  assert.equal(promptSchemaForVariant(CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT), `${BASELINE_SCHEMA}+conservative-granularity/v2`);
  assert.notEqual(
    promptSchemaForVariant(CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT),
    promptSchemaForVariant(CONSERVATIVE_GRANULARITY_PROMPT_VARIANT),
    "v1 and v2 must not share a cache namespace",
  );

  // (f) v2 is AVAILABLE, never DEFAULT. `true` (the rollout flag's only literal) still means v1.
  assert.equal(DEFAULT_EXTRACTION_PROMPT_VARIANT, "default");
  assert.equal(selectExtractionPromptVariant(undefined), "default");
  assert.equal(selectExtractionPromptVariant(true), CONSERVATIVE_GRANULARITY_PROMPT_VARIANT);
  assert.deepEqual(extractionPromptSelection(true), {
    variant: CONSERVATIVE_GRANULARITY_PROMPT_VARIANT,
    promptSchema: `${BASELINE_SCHEMA}+conservative-granularity/v1`,
  });
  // and the DEFAULT prompt text is still the frozen one (v2 did not leak into it)
  assert.deepEqual(addedLines(base, buildBatchExtractionPrompt(items)), []);
  assert.doesNotMatch(base, /Enumerate EVERY name/);

  // (g) non-vacuity: the section bodies still reach the v2 prompt.
  for (const item of items) {
    assert.ok(v2.includes(item.canonicalContent), "every section body must still be in the v2 prompt");
  }
});

test("A6 the four named negative controls go RED against the SAME predicate", () => {
  const items = workItems();
  const base = buildBatchExtractionPrompt(items);
  const v2 = buildBatchExtractionPrompt(items, { promptVariant: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT });

  // (1) prefix removed ⇒ presence is violated (the shape predicate alone would read 「nothing added」
  //     as clean, which is exactly why presence is a SEPARATE arm).
  const prefixRemoved = base;
  assert.notDeepEqual(prefixPresenceViolations(prefixRemoved, CONSERVATIVE_GRANULARITY_V2_PREFIX_LINES), [], "prefix removed must go red");
  assert.deepEqual(prefixPresenceViolations(v2, CONSERVATIVE_GRANULARITY_V2_PREFIX_LINES), [], "control: the real text is green");

  // (2) a system prompt added ⇒ shape red.
  const withSystem = v2 + "\nsystem: you are a meticulous extraction engine.\n";
  assert.notDeepEqual(variantShapeViolations(base, withSystem), [], "a system prompt must go red");

  // (3) open-question lines added ⇒ shape red.
  const withOpenQuestions = v2 + "\n- Add an openQuestions entry for every unverified assumption in the section.\n";
  assert.notDeepEqual(variantShapeViolations(base, withOpenQuestions), [], "an open-question appendix must go red");

  // (4) v2 selected by default ⇒ the frozen default text/selection assertions red.
  const defaultSwitched = buildBatchExtractionPrompt(items, { promptVariant: CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT });
  assert.notDeepEqual(addedLines(base, defaultSwitched), [], "if v2 became the default, the default text would have moved");
  assert.notEqual(CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT, DEFAULT_EXTRACTION_PROMPT_VARIANT);
  // the shipped default is still the frozen base text
  assert.equal(buildBatchExtractionPrompt(items), base);
  assert.deepEqual(addedLines(base, buildBatchExtractionPrompt(items)), []);
});
