// @test-group engine
// plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs — the GLOBAL pass's
// ANSWER SHAPE must not teach a spelling the codec refuses
// (task gap-domain-history-synthesis-shape-teaches-unrefusable-spelling; GOAL-932 / AC-1104).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// A prompt whose example contradicts its own prose is a defect in the PRODUCT, and its cost is paid
// by the model: the reply is refused for obeying the example more closely than the rule. Two paid
// evaluations were refused that way —
//   · `rep-20261231T102225Z-52c050` re-worded a carried relation's `note` (the shape said
//     「what this relation means in your reading」) → `answer-relation-drift`;
//   · `wesep-js` assigned a theme label to a member whose frozen row does not carry it (the shape
//     said 「that member's ORIGINAL labels for this theme」) → `answer-unlabelled-member`.
//
//  1 ARM SHAPE-AGREES      the prompt `compactSynthesisPrompt` ACTUALLY produces states both rules
//                          and prints neither of the two refusable placeholders.
//  2 ARM OLD-TEMPLATE-FAILS the same predicate run over the v7 template text FAILS — so the check is
//                          a measurement, not a tautology (硬规则 4 推论三: a criterion that cannot
//                          fail proves nothing).
//
// ⛔ No test here calls a model, writes a workspace, or invokes a build. The material is the prompt
// the shipping builder produces from a frozen corpus, plus one kept-verbatim fixture of the defect.

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));

// ── THE PREDICATE ─────────────────────────────────────────────────────────────────────────────
//
// Every entry names a rule the CODEC already enforces (`task-codec.ts`), or a placeholder the codec
// refuses. ⛔ The list is read against the PROMPT BYTES the builder emits, never against this file's
// own text, so a template edit that re-introduces either defect fails here.
const REFUSABLE_PLACEHOLDERS = [
  // task-codec.ts compares a carried relation's note BYTE FOR BYTE (`answer-relation-drift`).
  'note: "<what this relation means in your reading>"',
  '"<what this relation means in your reading>"',
  // task-codec.ts requires a member's labels to be a SUBSET of the frozen row (`answer-unlabelled-member`).
  'labels: ["<that member\'s ORIGINAL labels for this theme>"]',
  '"<that member\'s ORIGINAL labels for this theme>"',
];

const REQUIRED_RULES = [
  // the note is copied, not composed
  "copied VERBATIM",
  "COPIED from the unit answer that recorded it",
  "never a new reading",
  // the member's labels are a subset of the row's own
  "SUBSET of that task's frozen",
  "never a label the row does not carry",
  "never the theme key",
];

function shapeProblemsOf(promptText) {
  const problems = [];
  for (const placeholder of REFUSABLE_PLACEHOLDERS) {
    if (promptText.includes(placeholder)) {
      problems.push(`teaches a placeholder the codec refuses: ${JSON.stringify(placeholder)}`);
    }
  }
  for (const rule of REQUIRED_RULES) {
    if (!promptText.includes(rule)) {
      problems.push(`does not state a rule the codec enforces: ${JSON.stringify(rule)}`);
    }
  }
  return problems;
}

// ── THE FROZEN CORPUS THE PROMPT IS BUILT FROM ────────────────────────────────────────────────
//
// Minimal on purpose: the shape block is corpus-independent, and a tiny corpus keeps this witness
// hermetic. The hashes are fixed hex so `corpusDigestOf` is deterministic.
const HASH = "a".repeat(64);
function corpusTask(taskId, labels, headings) {
  return {
    taskId,
    id: taskId,
    status: "todo",
    labels,
    dependsOn: [],
    goalAc: null,
    shape: "plan",
    recordHash: HASH,
    sections: headings.map((heading, index) => ({
      slot: String(index + 1),
      heading,
      state: "present",
      contentHash: HASH,
      excerptHash: HASH,
    })),
  };
}

function frozenCorpus() {
  const tasks = [
    corpusTask("witness-alpha", ["gap", "witness"], ["Proposal", "Plan"]),
    corpusTask("witness-beta", ["gap"], ["Proposal", "Plan"]),
  ];
  return {
    scope: "ws:shape-witness",
    observedThrough: null,
    observedAt: { basis: "observed", precision: "second", at: "2026-12-31T00:00:00.000Z", interval: null },
    tasks,
    byId: new Map(tasks.map((task) => [task.taskId, task])),
    facts: null,
  };
}

function shippingSynthesisPrompt() {
  return CA.compactSynthesisPrompt({
    corpus: frozenCorpus(),
    inputHash: HASH,
    units: [{ unitId: "u000-shape", taskIds: ["witness-alpha", "witness-beta"], answer: null }],
  });
}

// ══ 1. THE SHIPPING SHAPE AGREES WITH THE VALIDATOR ═══════════════════════════════════════════

test("1 ARM SHAPE-AGREES: the GLOBAL prompt teaches neither refusable spelling, and states both rules", () => {
  const prompt = shippingSynthesisPrompt();
  const problems = shapeProblemsOf(prompt);
  assert.deepEqual(problems, [], `the shipping synthesis prompt still disagrees with the codec:\n${problems.join("\n")}`);
  // THE POSITIVE HALF, named: the two rules are addressed AT THE PLACE a model looks first. The shape
  // is pretty-printed JSON, so each pattern spans lines.
  assert.match(prompt, /"relations": \[[\s\S]*?"note": "<the unit's own `note` for this relation, copied VERBATIM/,
    "the relations[].note placeholder does not say the note is copied");
  assert.match(prompt, /"members": \[[\s\S]*?"labels": \[\s*"<a SUBSET of that task's frozen labels/,
    "the members[].labels placeholder does not say SUBSET");
  assert.equal(CA.COMPACT_PROMPT_VERSION, "quay-domain-history-task-prompt/v10",
    "the prompt BYTES changed, so the version axis must have moved with them (硬规则 3b)");
});

// ══ 2. THE SAME PREDICATE FAILS ON THE OLD TEMPLATE (⛔ not a tautology) ═══════════════════════

/** The v7 shape text, KEPT VERBATIM as the fixture of the defect this task repairs. If this text
 *  ever stops failing the predicate, the predicate has stopped measuring anything. */
const V7_TEMPLATE_TEXT = [
  '      members: [{ taskRef: "t<tag>-<nn>", labels: ["<that member\'s ORIGINAL labels for this theme>"] }],',
  '      note: "<what this relation means in your reading>",',
  "- Each theme names at least one label, and each of its members lists the frozen labels that put it there.",
  "- Every relation a unit pass recorded must be carried here UNCHANGED — same kind, direction, from, to, note and evidence tokens.",
].join("\n");

test("2 ARM OLD-TEMPLATE-FAILS: the v7 template is rejected by the SAME predicate", () => {
  const problems = shapeProblemsOf(V7_TEMPLATE_TEXT);
  assert.ok(problems.length >= 2, `the v7 template must fail on BOTH defects, got ${JSON.stringify(problems)}`);
  assert.ok(problems.some((problem) => problem.includes("what this relation means in your reading")),
    `the predicate did not catch the re-worded-note placeholder: ${JSON.stringify(problems)}`);
  assert.ok(problems.some((problem) => problem.includes("ORIGINAL labels for this theme")),
    `the predicate did not catch the assigned-label placeholder: ${JSON.stringify(problems)}`);
  // ...and it fails on the MISSING rules too, not only on the forbidden strings: the v7 text carries
  // the "carried here UNCHANGED" sentence and still says nothing about a member's labels being a
  // subset of the frozen row, which is the rule the codec actually enforces.
  assert.ok(problems.some((problem) => problem.includes("SUBSET of that task's frozen")),
    `the predicate did not notice the absent subset rule: ${JSON.stringify(problems)}`);
});
