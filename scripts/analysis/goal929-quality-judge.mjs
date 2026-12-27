#!/usr/bin/env node
// goal929-quality-judge.mjs — GOAL-929 / AC-1084: the THREE-ARM QUALITY JUDGE for the semantic
// batch-inference transport decision.
//
// ── THE QUESTION THIS FILE ANSWERS ─────────────────────────────────────────────────────────────
// Counts of claims/entities/openQuestions are NOT correctness. The pre-judge evidence
// (`docs/analysis/direct-warmup-prompt-opt-20261227.json`) showed the counts of the direct arms can
// be tuned by the prompt in either direction (−38% … +123%), which proves only that counts are
// controllable — not that the extracted reading is TRUE. This judge therefore compares three arms
// on ONE FIXED SECTION SET and scores each section on SOURCE-ANCHORED CORRECTNESS measures:
//
//   · `claude-code`        the incumbent (production default transport), read from the production
//                          extraction objects (the reference arm / label source),
//   · `direct-base`        direct HTTP with the DEFAULT prompt (same question as the incumbent),
//   · `direct-conservative` direct HTTP with the adopted conservative-granularity prompt prefix.
//
// ── WHAT "CORRECT" MEANS HERE, AND WHAT IT DOES NOT ────────────────────────────────────────────
// Three deterministic, source-anchored measures (a rubric, not a model's opinion):
//   G  GROUNDING   an extracted entity that the section's own text never names is a fabrication;
//   S  SUPPORT     a claim whose distinctive tokens are not in the section is not a reading of it;
//   A  ANCHORING   an open question about something the section never mentions is off-section;
//   O  OMISSION    a source-grounded entity the reference extracted and this arm did not is a miss.
// A model-judged semantic equivalence is NOT attempted (a same-model judge grading its own arms
// would be a self-confirming instrument, 硬规则 4). The rubric's limits are stated in the report.
//
// ── THE INSTRUMENT MUST BE CALIBRATED BEFORE IT MAY JUDGE (硬规则 3b) ─────────────────────────
// Every measure is first READ ON THE REFERENCE ARM. If the reference arm itself fails the
// instrument floor (e.g. its claims are not text-anchored either), the measure CANNOT rank anything:
// the verdict is `not-evaluated` (exit 3), never `pass`. A judge with no 「无法评估」 state cannot
// distinguish 「查过且合格」 from 「没查成」.
//
// ── MODES ─────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal929-quality-judge.mjs --check
//       Read docs/analysis/goal929-quality-judge.json and RE-MEASURE it: every row is recomputed
//       from the embedded payloads + section text, the gates are recomputed from the rubric, and
//       the report's own decision must agree. Exit 0 = pass, 1 = fail/refused, 3 = not-evaluated.
//   node scripts/analysis/goal929-quality-judge.mjs --run [--sections N] [--from-report]
//       Produce the report (the only mode that talks to a model). `--from-report` re-uses the
//       FROZEN identity list from an existing report; otherwise a new fixed set is selected and
//       frozen into the report.
//   node scripts/analysis/goal929-quality-judge.mjs --negative-control
//       Prove the checker can bite: mutate copies of the report (missing arm, dropped row,
//       not-evaluated row, hallucinated entities, tampered measures, counts-only basis, unfrozen
//       set) and require EVERY mutation to be rejected. Exit 0 only if all are rejected.
//
// ── WHAT THIS FILE DOES NOT DO ────────────────────────────────────────────────────────────────
// It does not switch the production transport, does not write semantic-cache objects, does not
// change the prompt selection (`buildBatchExtractionPrompt` default stays byte-identical), and does
// not touch task-worker/fix-worker argv, roles or tool permissions. It only READS tasks, the
// semantic store and the existing carriers, and locally calls the two direct arms.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

import {
  CANONICALIZATION_VERSION,
  CONSERVATIVE_GRANULARITY_PROMPT_VARIANT,
  EXTRACTION_CONTRACT_VERSION,
} from "../../packages/quay/src/semantic/section-contract.ts";
import {
  TASK_SEMANTIC_PROMPT_SCHEMA,
  batchSectionId,
  buildBatchExtractionPrompt,
  parseBatchExtractionAnswer,
  validateExtractionPayload,
} from "../../packages/quay/src/semantic/task-semantic-service.ts";
import { buildTaskSemanticKeys } from "../../packages/quay/src/semantic/semantic-fingerprint.ts";
import { createSemanticStore } from "../../packages/quay/src/semantic/semantic-store.ts";
import {
  DEFAULT_WARMUP_HTTP_MAX_TOKENS,
  createHttpAnthropicWarmupCallFn,
} from "../../packages/quay/src/cli/semantic-warmup.ts";
import { sha256Hex } from "../../packages/quay/src/kernel/sha256.ts";
import { stableStringify } from "../../packages/quay/src/semantic/semantic-fingerprint.ts";
import { escapeRegExp } from "../../packages/quay/src/kernel/regex-escape.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");
const REPORT_REL = path.join("docs", "analysis", "goal929-quality-judge.json");
const REPORT_SCHEMA = "quay.goal929-quality-judge/v1";
const SET_SCHEMA = "quay.goal929-quality-judge.section-set/v1";
const RUBRIC_ID = "goal929-quality-judge/rubric-v1";

const DEFAULT_STORE_ROOT = "/data/home/yale/work/quay";
const DEFAULT_SERVED_MODEL = "v4.1flash";
const DEFAULT_DIRECT_MODEL = "deepseek-v4.1-flash";
const DEFAULT_SECTIONS = 189;
const DEFAULT_BATCH_SIZE = 10;
const DEFAULT_CONCURRENCY = 8;
const DEFAULT_CALL_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_CALL_ATTEMPTS = 3;

// ── THE ARMS ─────────────────────────────────────────────────────────────────────────────────
/** The three arms the Goal names, with the ONE difference each carries. `promptVariant` is the
 *  production selector (`buildBatchExtractionPrompt(opts)`), never a hand-written prompt copy. */
const ARMS = [
  {
    id: "claude-code",
    label: "Claude Code launcher (production default, the reference)",
    transport: "claude-code",
    promptVariant: "default",
    role: "reference",
  },
  {
    id: "direct-base",
    label: "direct HTTP, DEFAULT prompt (same question as the reference)",
    transport: "http-anthropic",
    promptVariant: "default",
    role: "candidate",
  },
  {
    id: "direct-conservative",
    label: "direct HTTP, conservative-granularity prefix (the adopted prompt)",
    transport: "http-anthropic",
    promptVariant: CONSERVATIVE_GRANULARITY_PROMPT_VARIANT,
    role: "candidate",
  },
];
const ARM_IDS = ARMS.map((a) => a.id);
const REFERENCE_ARM = "claude-code";
/** The arm whose correctness decides the rollout question (GOAL-929 adopted the conservative
 *  prefix; the base arm is carried to show what the prefix buys). */
const ROLLOUT_CANDIDATE_ARM = "direct-conservative";

// ── THE RUBRIC (declared BEFORE the run; `--check` binds the report to this fingerprint) ──────
/**
 * Every number below is declared here so it cannot be re-tuned after seeing the result: the report
 * carries `rubricFingerprint(RUBRIC)` and `--check` recomputes it from THIS code, so changing a
 * threshold is a code change (visible in git), never an edit to the report (硬规则 9).
 *
 * THE INSTRUMENT WAS CALIBRATED ON THE REFERENCE ARM BEFORE IT WAS ALLOWED TO JUDGE (硬规则 3b/4c),
 * and the first calibration FAILED on three of its own measures. The revisions are recorded in the
 * report (`instrumentRevisions`) with the v1 reading that forced each one:
 *  1. ABSOLUTE grounding floor 0.95 → NON-INFERIORITY to the reference. Why: literal grounding,
 *     measured on the incumbent's OWN entities, is 0.921 on this set. An absolute 0.95 floor would
 *     have failed the incumbent — an instrument whose scale is unknown cannot carry an absolute
 *     target (硬规则 4), so the gate compares arms measured by the SAME instrument in the SAME run.
 *  2. OPEN-QUESTION anchoring was 「>= 50% of the question's distinctive tokens appear in the
 *     section」 → 「>= 1 distinctive token appears」. Why: the incumbent's own question set scored
 *     0.427 under the strict definition (a genuine open question names what is ABSENT, so it need
 *     not repeat the section's vocabulary), i.e. the measure could not clear its own instrument
 *     floor. The loose definition reads 0.877 on the incumbent — enough to rank arms.
 *  3. CLAIM OMISSION is NOT a gate. Why: the reference's claims are a verbose reading (measured mean
 *     length in every report) and the arms are terse, so token containment of a long reference claim
 *     inside a concise arm claim drops below threshold on PARAPHRASE, not omission — the measure
 *     would penalize conciseness. It is recorded per section as a difference, never as a verdict.
 * The only ABSOLUTE gate that remains is entity omission, and it is stated as a POLICY, not a
 * measurement: 「at most 1 in 5 of the reference's source-grounded named artifacts may be missed」.
 * The raw rate is recorded next to it, so a stricter reader can re-judge without re-running.
 */
/**
 * The calibration record. It is part of the report because the instrument was REVISED after its own
 * first calibration failed — hiding that would be the 「读不懂 ⇒ 伪装成合格」 shape (硬规则 3b). Each
 * entry names the v1 reading that could not support a verdict and what replaced it.
 */
const INSTRUMENT_REVISIONS = Object.freeze([
  {
    revision: "entity-grounding-v1 → non-inferiority",
    v1: "absolute floor 0.95 on the arm's literal entity grounding",
    v1ReferenceReading: 0.885,
    why: "the incumbent's OWN entities scored 0.885 under the strict definition, so a 0.95 floor would have failed the label source. An absolute target on a measure whose scale is set by the corpus and the extractor is not a measurement (硬规则 4); the gate became non-inferiority to the reference measured by the SAME instrument in the SAME run.",
    alsoFixed: "canonical entity keys (leading descriptor + trailing separator normalization, section's own task id counts as grounded context) — v1 compared display strings, which counted 「commit cad0a6a」 vs 「cad0a6a」 as a miss.",
  },
  {
    revision: "open-question-anchoring-v1 → ≥1 distinctive token",
    v1: "an open question had to carry >= 50% of its distinctive tokens in the section",
    v1ReferenceReading: 0.427,
    why: "the incumbent's own open questions scored 0.427: a genuine open question names what is ABSENT, so requiring it to repeat the section's vocabulary rejects the very reading the judge must anchor on. The measure could not clear its own instrument floor (0.60) and was redefined to 「names at least one thing the section mentions」 (reference 0.877).",
  },
  {
    revision: "claim-omission-v1 → reported, not gated",
    v1: "two-way token containment; gated at 25% omission",
    why: "the reference's claims are a verbose reading and the arms are terse (mean claim length is reported per arm), so the measure drops below threshold on PARAPHRASE. Its v1 two-way form also used the SECTION bag in one direction instead of the other claim's bag — a bug that made identical facts read as omissions. Corrected to one-way (did the arm carry the reference claim's content) and demoted to a reported difference.",
  },
]);

export const THRESHOLDS = Object.freeze({
  // instrument calibration floors (read on the reference arm; a measure below its floor is unusable)
  entityGroundingReferenceCalibrationMin: 0.8,
  claimSupportReferenceCalibrationMin: 0.6,
  openQuestionAnchorReferenceCalibrationMin: 0.6,
  // non-inferiority margins against the reference arm's OWN reading in the same run
  entityGroundingDropMax: 0.05,
  claimSupportDropMax: 0.1,
  openQuestionAnchorDropMax: 0.1,
  // the one absolute policy ceiling (entity omission) + a per-section catastrophe ceiling
  entityOmissionArmMax: 0.2,
  entityOmissionSectionMax: 0.6,
  // degenerate extraction (and the section floor that makes it meaningful)
  emptyExtractionMax: 0,
  substantiveSectionMinChars: 400,
  // measure definitions
  claimTokenSupportRatio: 0.6,
  claimOmissionTokenSupportRatio: 0.6,
  // sample floor
  minSections: 100,
});

/** The decision POLICY, declared in code so `--check` can bind the report to it. */
export const DECISION_POLICY = Object.freeze({
  id: "goal929-quality-judge/decision-policy-v1",
  rule:
    "PASS requires: (a) all three arms carry one evaluated row per frozen section, (b) the instrument is calibrated on the reference arm, (c) the REFERENCE arm itself passes the correctness gate (a label source that fails is not usable as a label source), and (d) the ROLLOUT CANDIDATE passes. A failing COMPARISON arm does not block: GOAL-929 adopted the conservative prefix BECAUSE the base prompt is deficient, so requiring the discarded prompt to pass would make the adoption impossible to enact — its measured failure is recorded as a named finding instead.",
  rolloutCandidateArm: ROLLOUT_CANDIDATE_ARM,
  referenceArm: REFERENCE_ARM,
});

/** The rubric as it is written INTO the report and fingerprinted. */
export const RUBRIC = Object.freeze({
  id: RUBRIC_ID,
  question:
    "On a fixed section set, are the direct-HTTP arms (base prompt / conservative prefix) as CORRECT as the Claude Code incumbent — where correct = source-grounded entities, section-supported claims, section-anchored open questions, and no material omission of the incumbent's grounded reading?",
  referenceArm: REFERENCE_ARM,
  decisionPolicy: DECISION_POLICY,
  measures: [
    {
      id: "entityGrounding",
      kind: "grounding",
      gated: true,
      reading: "fraction of an arm's entities whose canonical name literally occurs in the section's canonical text (a section's own task id counts as grounded context)",
      defect: "an extracted entity the section never names (fabrication)",
      thresholds: ["entityGroundingDropMax", "entityGroundingReferenceCalibrationMin"],
    },
    {
      id: "entityOmission",
      kind: "omission",
      gated: true,
      reading: "fraction of the reference arm's SOURCE-GROUNDED entities (canonical names) that this arm does not enumerate",
      defect: "a named artifact present in the section and in the reference reading, missed here",
      thresholds: ["entityOmissionArmMax", "entityOmissionSectionMax"],
      note: "the ONLY absolute ceiling in this rubric: no instrument floor is possible for an omission measure, because the reference's omission of its own reading is 0 by construction. The value is therefore declared as POLICY and the raw rate is reported beside it.",
    },
    {
      id: "claimSupport",
      kind: "grounding",
      gated: true,
      reading: `fraction of an arm's claims whose distinctive tokens are >= ${THRESHOLDS.claimTokenSupportRatio} present in the section`,
      defect: "a claim the section's text does not support",
      thresholds: ["claimSupportDropMax", "claimSupportReferenceCalibrationMin"],
    },
    {
      id: "claimOmission",
      kind: "difference",
      gated: false,
      reading: `fraction of the reference arm's claims with no single arm claim carrying >= ${THRESHOLDS.claimOmissionTokenSupportRatio} of their distinctive tokens`,
      defect: "indicative only: a reference claim this arm may have dropped",
      thresholds: [],
      whyNotGated:
        "MEASURED LIMIT: the reference's claims are a verbose reading and the arms are terse (mean claim length is recorded per arm), so token containment drops below threshold on PARAPHRASE, not on a dropped fact. Gating it would penalize conciseness — the opposite of correctness — so it is reported as a per-section difference and never as a verdict.",
    },
    {
      id: "openQuestionAnchor",
      kind: "grounding",
      gated: true,
      reading: "fraction of an arm's openQuestions that name at least ONE thing the section mentions (a genuine open question names what is ABSENT, so it cannot be required to repeat the section's vocabulary)",
      defect: "an open question about nothing the section mentions",
      thresholds: ["openQuestionAnchorDropMax", "openQuestionAnchorReferenceCalibrationMin"],
    },
    {
      id: "emptyExtraction",
      kind: "degenerate",
      gated: true,
      reading: `sections with >= ${THRESHOLDS.substantiveSectionMinChars} non-whitespace chars where the arm returned ZERO claims`,
      defect: "an arm that silently extracts nothing from a substantive section",
      thresholds: ["emptyExtractionMax"],
    },
  ],
  countsAreNotCorrectness:
    "claims/entities/openQuestions COUNTS are recorded (they are the difference the prompt moves) but NO gate is derived from them: every gate above is a rate over grounded/omitted items. A gate expressed as a count can be passed by padding and failed by being concise, which is why the counts are reported as differences and never as the verdict.",
  limits: [
    "Correctness here is SOURCE-ANCHORED, not semantic truth: it can catch fabrication, unsupported paraphrase and omission of the incumbent's reading, but two arms can both be grounded and still read the section differently. A model-judged equivalence pass is NOT claimed.",
    "The reference arm is the production extraction (claude-code transport, default prompt). It is a LABEL SOURCE, not ground truth: its own grounding/anchoring readings are reported, and an uncalibrated reference makes the judge answer not-evaluated.",
    "Omission is measured against the reference arm's grounded entities, so an entity the reference itself missed is invisible to the omission gate; and a compositionally expressed group (e.g. a range `M01–M09` where the reference enumerated nine ids) can still read as an omission.",
    "PASS is non-inferiority under the declared policy, not equivalence: the report states the candidate's measured entity-recall deficit beside the verdict.",
  ],
  thresholds: THRESHOLDS,
  calibrationRecord: INSTRUMENT_REVISIONS,
  diagnostics: {
    entityKind:
      "DECLARED, DIAGNOSTIC-ONLY classifier over an entity string: path (contains `/` or carries a source extension) | symbol (single identifier-shaped token) | id (dash-joined or M<n> / ADR-/DIR-/AC- prefixed) | cjk-phrase | prose. paths+symbols = the ARTIFACT population the conservative prompt enumerates. It is printed beside every omission reading so the reader can see how much of a deficit is missed artifacts and how much is the default prompt's wider taxonomy (ids and prose) — ⛔ never used to compute the gate.",
    artifactOnlyOmission:
      "reported next to the gated omission rate; the gate uses the FULL reference population as declared before the run",
  },
});

/** The content address of the rubric: the report may not carry a different one. */
export function rubricFingerprint(rubric = RUBRIC) {
  return "sha256:" + sha256Hex(stableStringify(rubric));
}

// ── small helpers ────────────────────────────────────────────────────────────────────────────
function usage() {
  return `usage: node scripts/analysis/goal929-quality-judge.mjs [mode] [options]

modes (default --check):
  --check                 read ${REPORT_REL} and RE-MEASURE it (exit 0 pass / 1 fail / 3 not-evaluated)
  --run                   produce the report (talks to the model: the two direct arms only)
  --negative-control      prove the checker rejects missing/failing/tampered evidence
  --help                  this text

options for --run:
  --root <dir>            corpus root holding tasks/ and .quay/semantic-cache
                          (default ${DEFAULT_STORE_ROOT}; the reference arm is READ from it, never written)
  --tasks-dir <dir>       task markdown dir (default <root>/tasks)
  --sections <n>          size of the fixed section set for a NEW run (default ${DEFAULT_SECTIONS})
  --from-report           re-use the FROZEN identity list of the existing report (no new set)
  --replay-raw            REBUILD the report from the raw arm rows already on disk (no model call)
  --raw-dir <dir>         where raw arm rows are written/read (default <repo>/.quay/goal929-quality-judge-raw)
  --model <id>            direct-arm model id (default ${DEFAULT_DIRECT_MODEL})
  --base-url <url>        Anthropic-format base URL (default ANTHROPIC_BASE_URL)
  --batch-size <n>        sections per request (default ${DEFAULT_BATCH_SIZE})
  --concurrency <n>       in-flight requests (default ${DEFAULT_CONCURRENCY})
  --timeout-ms <n>        per-call wall bound (default ${DEFAULT_CALL_TIMEOUT_MS})
  --out <path>            report path (default <repo>/${REPORT_REL})
  --dry-run               select the fixed set and print the plan; no model call, no write

exit codes: 0 pass | 1 fail or refused | 2 usage/IO error | 3 not-evaluated (evidence or instrument)`;
}

function flagValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return null;
  const v = argv[i + 1];
  return v && !v.startsWith("--") ? v : null;
}

function intFlag(argv, name, fallback, min = 0) {
  const raw = flagValue(argv, name);
  if (raw === null) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) throw new Error(`${name} requires an integer >= ${min} (got ${JSON.stringify(raw)})`);
  return n;
}

const boolFlag = (argv, name) => argv.includes(name);

function readTasks(tasksDir) {
  const out = [];
  for (const file of fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md")).sort()) {
    let text;
    try {
      text = fs.readFileSync(path.join(tasksDir, file), "utf8");
    } catch {
      continue;
    }
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
    if (!m) continue;
    let fm;
    try {
      fm = parseYaml(m[1]);
    } catch {
      continue;
    }
    if (!fm || typeof fm !== "object" || typeof fm.id !== "string") continue;
    out.push({
      id: fm.id,
      title: typeof fm.title === "string" ? fm.title : "",
      status: typeof fm.status === "string" ? fm.status : null,
      labels: Array.isArray(fm.labels) ? fm.labels : null,
      body: m[2],
    });
  }
  return out;
}

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
const TOKEN_SPLIT_RE = /[^\p{L}\p{N}_]+/u;
const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "are", "was", "were", "not", "but",
  "its", "their", "which", "when", "what", "who", "how", "why", "can", "cannot", "must", "may",
  "should", "would", "could", "shall", "will", "have", "has", "had", "than", "then", "them", "they",
  "there", "here", "each", "every", "any", "all", "one", "two", "only", "also", "more", "most",
  "does", "did", "done", "off", "out", "per", "via", "etc", "关于", "以及", "并且", "因此", "如果",
  "这个", "那个", "一个", "没有", "不是", "可以", "需要", "必须", "应当", "已经", "仍然",
]);

function normalizeForGrounding(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[`"'“”‘’«»]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The canonical key of an entity NAME. Two readings that name the same artifact must compare equal
 * even when one of them wraps it in a description or a trailing separator:
 *   「commit cad0a6a」 ≡ 「cad0a6a」,   「packages/quay/src/」 ≡ 「packages/quay/src」,
 *   「`createAdrStore`」 ≡ 「createAdrStore」.
 * ⛔ Only a LEADING descriptor followed by whitespace is stripped, so an id that CONTAINS such a
 * word (`DIR-027`, `ADR-001`) is never mangled.
 */
function canonicalEntityKey(value) {
  return normalizeForGrounding(value)
    .replace(/^(commits?|sessions?|tasks?|prs?|issues?|files?|paths?|symbols?|tests?|scripts?|lines?|milestones?)\s+/, "")
    .replace(/[.:;,)\]}\/]+$/u, "")
    .trim();
}

function distinctiveTokens(value) {
  const out = [];
  for (const raw of String(value ?? "").toLowerCase().split(TOKEN_SPLIT_RE)) {
    const token = raw.replace(/^_+|_+$/g, "");
    if (token.length < 3) continue;
    if (STOPWORDS.has(token)) continue;
    out.push(token);
  }
  return out;
}

function cjkBigrams(token) {
  const out = [];
  for (let i = 0; i + 1 < token.length; i += 1) out.push(token.slice(i, i + 2));
  return out;
}

/** Token bag + CJK bigram bag of a section's canonical text, built once per section. */
function buildSectionBag(text) {
  const tokens = new Set(distinctiveTokens(text));
  const bigrams = new Set();
  for (const raw of String(text ?? "").toLowerCase().split(TOKEN_SPLIT_RE)) {
    if (!raw || !CJK_RE.test(raw)) continue;
    for (const bigram of cjkBigrams(raw)) bigrams.add(bigram);
  }
  const normalized = normalizeForGrounding(text);
  return { tokens, bigrams, normalized };
}

/** How much of `text`'s distinctive content occurs in the section, in [0,1]. */
function tokenSupport(text, bag) {
  const tokens = distinctiveTokens(text);
  if (tokens.length === 0) return { ratio: null, tokens: 0 };
  let sum = 0;
  for (const token of tokens) {
    if (bag.tokens.has(token)) {
      sum += 1;
      continue;
    }
    if (CJK_RE.test(token)) {
      const bigrams = cjkBigrams(token);
      if (bigrams.length > 0) {
        sum += bigrams.filter((b) => bag.bigrams.has(b)).length / bigrams.length;
      }
    }
  }
  return { ratio: sum / tokens.length, tokens: tokens.length };
}

/**
 * ENTITY KIND — a DECLARED classifier used only for a DIAGNOSTIC, never for a gate.
 *
 * Why it exists: the reference arm was extracted under the DEFAULT prompt, whose entity rule names
 * 「file paths, task ids, goal ids or symbols」, while the conservative prompt names 「file paths/
 * symbols/fields/methods/metrics/test filenames」. Comparing an arm's whole entity set against a
 * reference population that also carries ids and prose therefore mixes MISSED ARTIFACTS with a
 * DIFFERENT ENTITY TAXONOMY. The report prints both populations side by side; the GATE stays on the
 * full population exactly as declared before the run — a gate is not re-scoped after seeing that its
 * population flatters the candidate.
 */
const ARTIFACT_EXTENSION_RE = /\.(ts|mts|cts|js|mjs|cjs|json|jsonl|md|sh|bash|ya?ml|toml|tsx|jsx|css|html)$/iu;
function entityKind(entity) {
  const raw = String(entity ?? "").trim();
  if (raw === "") return "empty";
  if (raw.includes("/") || ARTIFACT_EXTENSION_RE.test(raw.replace(/[.:;,)\]}`]+$/u, ""))) return "path";
  if (/^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+$/.test(raw) || /^[Mm]\d+$/u.test(raw) || /^(?:exp|DIR|ADR|AC|GOAL|QN|ARCH|META|FILE)-?\d/iu.test(raw)) return "id";
  if (/^[A-Za-z_$][\w$]*$/u.test(raw)) return "symbol";
  if (/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u.test(raw)) return "cjk-phrase";
  return "prose";
}
const ARTIFACT_KINDS = new Set(["path", "symbol"]);
const ENTITY_KINDS = ["path", "symbol", "id", "cjk-phrase", "prose", "empty"];

/**
 * Is this string named by the section? The entity is grounded when its CANONICAL key occurs in the
 * section's canonical text, or when it is the section's own task id (the task body does not have to
 * restate its own identity — that is context, not a claim about the section's text).
 */
function entityIsGrounded(entity, bag, context = {}) {
  const key = canonicalEntityKey(entity);
  if (key === "") return false;
  if (context.taskIdKey && key === context.taskIdKey) return true;
  const raw = normalizeForGrounding(entity);
  for (const candidate of [key, raw]) {
    if (candidate === "") continue;
    if (candidate.length >= 3) {
      if (bag.normalized.includes(candidate)) return true;
      continue;
    }
    // very short names ("AC", "id") must match on a token boundary, not inside another word
    const re = new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRegExp(candidate)}([^\\p{L}\\p{N}_]|$)`, "u");
    if (re.test(bag.normalized)) return true;
  }
  return false;
}

/** Do two canonical entity keys name the same artifact? (equal, or one names a path/scope of the other) */
function sameNamedArtifact(a, b) {
  if (a === "" || b === "") return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 3 && long.includes(short);
}

function ratio(numerator, denominator) {
  return denominator > 0 ? numerator / denominator : null;
}

function asArray(value) {
  return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
}

function payloadOf(row) {
  if (!row || row.evaluated !== true) return null;
  const check = validateExtractionPayload({
    summary: row.summary,
    claims: row.claims,
    entities: row.entities,
    openQuestions: row.openQuestions,
  });
  return check.ok ? check.payload : null;
}

// ── MEASUREMENT: one row (one section, one arm) against one reference row ────────────────────
/**
 * `measureRow` is the ONLY implementation of the rubric's arithmetic. `--run` calls it to write the
 * report and `--check` calls it again to RE-MEASURE the report; a disagreement is a refusal, which
 * is what makes 「the report says it passed」 insufficient evidence.
 */
export function measureRow({ payload, referencePayload, sectionText, taskId }) {
  const bag = buildSectionBag(sectionText);
  const context = { taskIdKey: canonicalEntityKey(taskId ?? "") };
  const entities = asArray(payload?.entities);
  const claims = asArray(payload?.claims);
  const openQuestions = asArray(payload?.openQuestions);

  // G — grounding: does the section name what the arm says it names?
  const groundedEntities = entities.filter((e) => entityIsGrounded(e, bag, context));
  // S — support: is each claim anchored in the section's own text?
  const claimSupports = claims.map((c) => tokenSupport(c, bag));
  const supportedClaims = claimSupports.filter((s) => s.ratio === null || s.ratio >= THRESHOLDS.claimTokenSupportRatio);
  // A — anchoring: does each open question name at least ONE thing the section mentions? A genuine
  // open question asks about what is ABSENT, so demanding it echo the section's vocabulary was
  // measured to reject the incumbent's own questions (see the rubric's calibration record).
  const oqAnchored = openQuestions.map((q) => {
    const tokens = distinctiveTokens(q);
    if (tokens.length === 0) return true; // nothing distinctive to place off-section
    return tokens.some((token) => bag.tokens.has(token) || (CJK_RE.test(token) && cjkBigrams(token).some((b) => bag.bigrams.has(b))));
  });
  const anchoredOpenQuestions = oqAnchored.filter(Boolean);

  // O — omission: the reference's SOURCE-GROUNDED entities this arm does not carry (canonical keys).
  const armEntityKeys = entities.map((e) => canonicalEntityKey(e)).filter((k) => k !== "");
  const referenceEntities = referencePayload ? asArray(referencePayload.entities) : [];
  const groundedReferenceEntities = referenceEntities.filter((e) => entityIsGrounded(e, bag, context));
  const missedEntities = groundedReferenceEntities.filter(
    (e) => !armEntityKeys.some((candidate) => sameNamedArtifact(canonicalEntityKey(e), candidate)),
  );
  // DIAGNOSTIC decomposition (never a gate — see entityKind): how much of the omission is the
  // artifact population the adopted prompt actually enumerates, and how much is the reference's
  // wider taxonomy (ids / prose)?
  const referenceGroundedByKind = Object.fromEntries(ENTITY_KINDS.map((k) => [k, 0]));
  for (const e of groundedReferenceEntities) referenceGroundedByKind[entityKind(e)] += 1;
  const missedByKind = Object.fromEntries(ENTITY_KINDS.map((k) => [k, 0]));
  for (const e of missedEntities) missedByKind[entityKind(e)] += 1;
  const artifactGrounded = ENTITY_KINDS.filter((k) => ARTIFACT_KINDS.has(k)).reduce((acc, k) => acc + referenceGroundedByKind[k], 0);
  const artifactMissed = ENTITY_KINDS.filter((k) => ARTIFACT_KINDS.has(k)).reduce((acc, k) => acc + missedByKind[k], 0);

  // claim omission is MEASURED but (see the rubric) not gated: the reference's claims are verbose and
  // the arms terse, so token containment below threshold tracks paraphrase, not a dropped fact.
  const referenceClaims = referencePayload ? asArray(referencePayload.claims) : [];
  const referenceClaimBags = new Map(referenceClaims.map((c) => [c, buildSectionBag(c)]));
  const missedClaims = referenceClaims.filter((referenceClaim) => {
    const refBag = referenceClaimBags.get(referenceClaim);
    return !claims.some((armClaim) => {
      const support = tokenSupport(referenceClaim, buildSectionBag(armClaim));
      // one direction only: 「did the arm carry the reference claim's content?」. The reverse
      // direction would penalize an arm for having MORE detail, which is not an omission.
      if (refBag.tokens.size === 0) return true;
      return support.ratio !== null && support.ratio >= THRESHOLDS.claimOmissionTokenSupportRatio;
    });
  });

  const nonWhitespaceChars = String(sectionText ?? "").replace(/\s+/gu, "").length;

  return {
    entityGrounding: {
      total: entities.length,
      grounded: groundedEntities.length,
      fabricated: entities.length - groundedEntities.length,
      rate: ratio(groundedEntities.length, entities.length),
    },
    entityOmission: {
      referenceGrounded: groundedReferenceEntities.length,
      missed: missedEntities.length,
      rate: ratio(missedEntities.length, groundedReferenceEntities.length),
      missedEntities,
      // diagnostic only (the gate above uses the FULL population):
      byKind: { referenceGrounded: referenceGroundedByKind, missed: missedByKind },
      artifactOnly: {
        referenceGrounded: artifactGrounded,
        missed: artifactMissed,
        rate: ratio(artifactMissed, artifactGrounded),
        note: "paths + symbols only — the population the conservative prompt explicitly enumerates; reported for interpretation, not gated",
      },
    },
    claimSupport: {
      total: claims.length,
      supported: supportedClaims.length,
      unsupported: claims.length - supportedClaims.length,
      rate: ratio(supportedClaims.length, claims.length),
      meanClaimChars: claims.length ? Math.round(claims.reduce((acc, c) => acc + c.length, 0) / claims.length) : null,
      unsupportedExamples: claims.filter((_, i) => !(claimSupports[i].ratio === null || claimSupports[i].ratio >= THRESHOLDS.claimTokenSupportRatio)).slice(0, 3),
    },
    claimOmission: {
      referenceClaims: referenceClaims.length,
      missed: missedClaims.length,
      rate: ratio(missedClaims.length, referenceClaims.length),
      gated: false,
      whyNotGated: "verbose-vs-terse token containment: reported as a difference, never a verdict",
      missedExamples: missedClaims.slice(0, 3),
    },
    openQuestionAnchor: {
      total: openQuestions.length,
      anchored: anchoredOpenQuestions.length,
      rate: ratio(anchoredOpenQuestions.length, openQuestions.length),
      offSectionExamples: openQuestions.filter((_, i) => !oqAnchored[i]).slice(0, 3),
    },
    emptyExtraction: claims.length === 0 && nonWhitespaceChars >= THRESHOLDS.substantiveSectionMinChars,
    nonWhitespaceChars,
  };
}

/** Set-wide aggregation of row measures. Rates are computed from SUMMED counts, never as a mean of
 *  per-section rates: a 2-entity section would otherwise weigh as much as a 40-entity one. */
function aggregateArm(rows) {
  const sum = (pick) => rows.reduce((acc, row) => acc + (pick(row) ?? 0), 0);
  const entitiesGrounded = sum((r) => r.measures.entityGrounding.grounded);
  const entitiesTotal = sum((r) => r.measures.entityGrounding.total);
  const referenceGrounded = sum((r) => r.measures.entityOmission.referenceGrounded);
  const missed = sum((r) => r.measures.entityOmission.missed);
  const artifactGrounded = sum((r) => r.measures.entityOmission.artifactOnly?.referenceGrounded);
  const artifactMissed = sum((r) => r.measures.entityOmission.artifactOnly?.missed);
  const claimsSupported = sum((r) => r.measures.claimSupport.supported);
  const claimsTotal = sum((r) => r.measures.claimSupport.total);
  const referenceClaims = sum((r) => r.measures.claimOmission.referenceClaims);
  const missedClaims = sum((r) => r.measures.claimOmission.missed);
  const oqAnchored = sum((r) => r.measures.openQuestionAnchor.anchored);
  const oqTotal = sum((r) => r.measures.openQuestionAnchor.total);
  const claims = rows.reduce((acc, r) => acc + r.measures.claimSupport.total, 0);
  const claimChars = rows.reduce((acc, r) => acc + (r.measures.claimSupport.meanClaimChars ?? 0) * r.measures.claimSupport.total, 0);
  const byKindGrounded = Object.fromEntries(ENTITY_KINDS.map((k) => [k, sum((r) => r.measures.entityOmission.byKind?.referenceGrounded?.[k])]));
  const byKindMissed = Object.fromEntries(ENTITY_KINDS.map((k) => [k, sum((r) => r.measures.entityOmission.byKind?.missed?.[k])]));
  return {
    rows: rows.length,
    meanClaimChars: claims > 0 ? Math.round(claimChars / claims) : null,
    entityGroundingRate: ratio(entitiesGrounded, entitiesTotal),
    entityOmissionRate: ratio(missed, referenceGrounded),
    entityOmissionArtifactRate: ratio(artifactMissed, artifactGrounded),
    entityOmissionArtifactCounts: { referenceGrounded: artifactGrounded, missed: artifactMissed },
    entityOmissionByKind: { referenceGrounded: byKindGrounded, missed: byKindMissed },
    claimSupportRate: ratio(claimsSupported, claimsTotal),
    claimOmissionRate: ratio(missedClaims, referenceClaims),
    openQuestionAnchorRate: ratio(oqAnchored, oqTotal),
    emptyExtractions: rows.filter((r) => r.measures.emptyExtraction).length,
    totals: {
      entities: entitiesTotal,
      entitiesGrounded,
      referenceGroundedEntities: referenceGrounded,
      omittedEntities: missed,
      claims: claimsTotal,
      claimsSupported,
      referenceClaims,
      omittedClaims: missedClaims,
      openQuestions: oqTotal,
      openQuestionsAnchored: oqAnchored,
    },
  };
}

/**
 * Instrument calibration: read each measure ON THE REFERENCE ARM. A measure whose reference reading
 * is missing or below its floor cannot rank arms, so the whole judge is `not-evaluated`.
 */
function calibrate(armSummaries) {
  const reference = armSummaries[REFERENCE_ARM];
  const checks = [
    {
      measure: "entityGrounding",
      reading: reference?.entityGroundingRate ?? null,
      floor: THRESHOLDS.entityGroundingReferenceCalibrationMin,
      direction: "min",
    },
    {
      measure: "claimSupport",
      reading: reference?.claimSupportRate ?? null,
      floor: THRESHOLDS.claimSupportReferenceCalibrationMin,
      direction: "min",
    },
    {
      measure: "openQuestionAnchor",
      reading: reference?.openQuestionAnchorRate ?? null,
      floor: THRESHOLDS.openQuestionAnchorReferenceCalibrationMin,
      direction: "min",
    },
  ].map((check) => {
    // 缺值 = 未查 (硬规则 6): a null reading is `evaluated:false`, never a pass and never a fail.
    if (check.reading === null || check.reading === undefined) {
      return { ...check, evaluated: false, ok: false, reason: `NO_READING: the reference arm reported no ${check.measure} reading (e.g. it extracted zero openQuestions) — the measure cannot be calibrated` };
    }
    const ok = check.reading >= check.floor;
    return { ...check, evaluated: true, ok, reason: ok ? null : `REFERENCE_BELOW_INSTRUMENT_FLOOR: reference ${check.measure} ${check.reading.toFixed(3)} < ${check.floor}` };
  });
  return {
    evaluated: checks.every((c) => c.evaluated),
    checks,
    failures: checks.filter((c) => c.evaluated && !c.ok),
  };
}

/** The arm gate: every criterion the rubric declares, recomputed from the rows. */
export function gateArm(armId, rows, summary, calibration) {
  const criteria = [];
  const push = (id, ok, detail) => criteria.push({ id, ok, detail });
  const perSection = (pick) => rows.map((r) => ({ identity: r.identity, value: pick(r) }));
  const readingOf = (measure) => calibration.checks.find((c) => c.measure === measure)?.reading ?? null;

  // G — grounding, as NON-INFERIORITY to the reference measured by the same instrument
  const referenceGrounding = readingOf("entityGrounding");
  push(
    "entityGrounding.nonInferiority",
    summary.entityGroundingRate !== null &&
      referenceGrounding !== null &&
      summary.entityGroundingRate >= referenceGrounding - THRESHOLDS.entityGroundingDropMax,
    `entity grounding ${fmt(summary.entityGroundingRate)} >= reference ${fmt(referenceGrounding)} - ${THRESHOLDS.entityGroundingDropMax}`,
  );
  // O — omission (the only absolute policy ceiling in the rubric)
  push(
    "entityOmission.set",
    summary.entityOmissionRate !== null && summary.entityOmissionRate <= THRESHOLDS.entityOmissionArmMax,
    `entity omission ${fmt(summary.entityOmissionRate)} <= ${THRESHOLDS.entityOmissionArmMax} (declared policy: at most 1 in 5 named artifacts missed)`,
  );
  const omissionSection = perSection((r) => r.measures.entityOmission.rate);
  const worstOmission = omissionSection.filter((s) => s.value !== null).sort((a, b) => b.value - a.value)[0] ?? null;
  push(
    "entityOmission.sectionCeiling",
    worstOmission === null || worstOmission.value <= THRESHOLDS.entityOmissionSectionMax,
    `worst section entity omission ${fmt(worstOmission?.value)} <= ${THRESHOLDS.entityOmissionSectionMax}${worstOmission ? ` (${worstOmission.identity})` : ""}`,
  );
  // S — claim support, as non-inferiority
  const referenceSupport = readingOf("claimSupport");
  push(
    "claimSupport.nonInferiority",
    summary.claimSupportRate !== null && referenceSupport !== null && summary.claimSupportRate >= referenceSupport - THRESHOLDS.claimSupportDropMax,
    `claim support ${fmt(summary.claimSupportRate)} >= reference ${fmt(referenceSupport)} - ${THRESHOLDS.claimSupportDropMax}`,
  );
  // A — open-question anchoring, as non-inferiority (an arm that emits none is honestly unmeasurable
  // on this dimension, not silently green: the fact is recorded on the row and in the summary)
  const anchorRef = readingOf("openQuestionAnchor");
  push(
    "openQuestionAnchor.nonInferiority",
    summary.openQuestionAnchorRate === null || (anchorRef !== null && summary.openQuestionAnchorRate >= anchorRef - THRESHOLDS.openQuestionAnchorDropMax),
    summary.openQuestionAnchorRate === null
      ? "no openQuestions emitted by this arm (anchoring is unmeasurable for it; the rubric does not gate a dimension the arm leaves empty)"
      : `openQuestion anchoring ${fmt(summary.openQuestionAnchorRate)} >= reference ${fmt(anchorRef)} - ${THRESHOLDS.openQuestionAnchorDropMax}`,
  );
  // degenerate extraction
  push(
    "emptyExtraction.zero",
    summary.emptyExtractions <= THRESHOLDS.emptyExtractionMax,
    `empty extractions ${summary.emptyExtractions} <= ${THRESHOLDS.emptyExtractionMax}`,
  );

  return {
    arm: armId,
    verdict: criteria.every((c) => c.ok) ? "pass" : "fail",
    criteria,
    failed: criteria.filter((c) => !c.ok).map((c) => c.id),
  };
}

function fmt(value) {
  return value === null || value === undefined ? "n/a" : Number(value).toFixed(3);
}

/** `a - b`, or null when either reading is absent (缺值 ≠ 0, 硬规则 6). */
function delta(a, b) {
  return a === null || a === undefined || b === null || b === undefined ? null : Number((a - b).toFixed(6));
}

/**
 * The report's decision, recomputed from the rows under {@link DECISION_POLICY}:
 *   missing arm / unevaluated row / uncalibrated instrument → `not-evaluated` (exit 3);
 *   the REFERENCE arm failing its gate → `fail` (the label source is not usable as a label source);
 *   the ROLLOUT CANDIDATE failing its gate → `fail`;
 *   a failing COMPARISON arm → recorded as a named finding, and the candidate's own verdict stands.
 * Anything unmeasured is never `pass`.
 */
export function decide({ arms, calibration }) {
  const missing = ARM_IDS.filter((id) => !arms[id]);
  if (missing.length > 0) {
    return { verdict: "not-evaluated", code: 3, reason: `MISSING_ARM_EVIDENCE: ${missing.join(", ")}`, blockingArms: missing, findings: [] };
  }
  for (const id of ARM_IDS) {
    const rows = arms[id].rows ?? [];
    const notEvaluated = rows.filter((r) => r.evaluated !== true);
    if (notEvaluated.length > 0) {
      return {
        verdict: "not-evaluated",
        code: 3,
        reason: `NOT_EVALUATED_ROWS: ${id} has ${notEvaluated.length} unevaluated row(s) (e.g. ${notEvaluated[0].identity}: ${notEvaluated[0].reason ?? "no reason recorded"})`,
        blockingArms: [id],
        findings: [],
      };
    }
  }
  const uncalibrated = calibration.checks.filter((c) => !c.evaluated || !c.ok);
  if (!calibration.evaluated || uncalibrated.length > 0) {
    return {
      verdict: "not-evaluated",
      code: 3,
      reason: `INSTRUMENT_NOT_CALIBRATED: ${uncalibrated.map((c) => c.reason ?? `${c.measure} unreadable`).join(" | ")}`,
      blockingArms: [REFERENCE_ARM],
      findings: [],
    };
  }

  const referenceFailed = arms[REFERENCE_ARM].gate?.verdict !== "pass";
  const candidateFailed = arms[ROLLOUT_CANDIDATE_ARM].gate?.verdict !== "pass";
  const findings = ARM_IDS.filter((id) => arms[id].gate?.verdict !== "pass" && id !== ROLLOUT_CANDIDATE_ARM && id !== REFERENCE_ARM).map((id) => ({
    arm: id,
    finding: `ARM_FAILED_CORRECTNESS_GATE: ${id} fails ${arms[id].gate.failed.join(", ")} — recorded so the decision is read with the comparison arm's defect in view; it does not block because ${id} is NOT the arm that would be deployed`,
  }));

  if (referenceFailed) {
    return {
      verdict: "fail",
      code: 1,
      reason: `REFERENCE_ARM_FAILED: ${REFERENCE_ARM} fails ${arms[REFERENCE_ARM].gate.failed.join(", ")} — a label source that fails the rubric cannot anchor the comparison`,
      blockingArms: [REFERENCE_ARM],
      findings,
    };
  }
  if (candidateFailed) {
    return {
      verdict: "fail",
      code: 1,
      reason: `CANDIDATE_ARM_FAILED: ${ROLLOUT_CANDIDATE_ARM} fails ${arms[ROLLOUT_CANDIDATE_ARM].gate.failed.join(", ")}`,
      blockingArms: [ROLLOUT_CANDIDATE_ARM],
      rollback: "rollout stays blocked; the production transport remains claude-code",
      findings,
    };
  }
  const candidate = arms[ROLLOUT_CANDIDATE_ARM].summary;
  return {
    verdict: "pass",
    code: 0,
    reason: `${ROLLOUT_CANDIDATE_ARM} passes every rubric criterion on ${arms[ROLLOUT_CANDIDATE_ARM].rows.length} fixed sections, measured against ${REFERENCE_ARM} in the same run`,
    blockingArms: [],
    notEquivalent: {
      statement: `PASS here is NON-INFERIORITY under the declared rubric, NOT equivalence: ${ROLLOUT_CANDIDATE_ARM} still omits ${fmt(candidate.entityOmissionRate)} of the incumbent's source-grounded named entities (declared policy ceiling ${THRESHOLDS.entityOmissionArmMax})`,
      entityOmissionRate: candidate.entityOmissionRate,
      declaredCeiling: THRESHOLDS.entityOmissionArmMax,
    },
    rollout: `permitted under DECISION_POLICY ${DECISION_POLICY.id}: the transport rollout task (T6) may proceed under its own opt-in evidence, and must carry this non-equivalence finding (entity recall deficit) into the rollout decision`,
    findings,
  };
}

// ── CHECK (pure): re-measure a report and re-derive its verdict ──────────────────────────────
/**
 * `checkReport` is PURE: it takes a parsed report (already read from disk by the caller) and
 * returns `{code, reasons, checks}`. `--check` writes it out; `--negative-control` feeds it
 * MUTATED copies, which is how the checker's ability to bite is demonstrated rather than asserted.
 */
export function checkReport(report, opts = {}) {
  const reasons = [];
  const checks = [];
  const note = (id, ok, detail) => {
    checks.push({ id, ok, detail });
    if (!ok) reasons.push(`${id}: ${detail}`);
  };
  const expectedFingerprint = opts.rubricFingerprint ?? rubricFingerprint();

  if (!report || typeof report !== "object") {
    return { code: 3, verdict: "not-evaluated", reasons: ["REPORT_UNUSABLE: the report is not an object"], checks };
  }

  // 1 — the report is a report
  note("schema", report.schema === REPORT_SCHEMA, `schema ${JSON.stringify(report.schema)} === ${REPORT_SCHEMA}`);

  // 2 — a NAMED, FROZEN fixed section set
  const set = report.sectionSet;
  const identities = Array.isArray(set?.identities) ? set.identities : [];
  const sections = Array.isArray(set?.sections) ? set.sections : [];
  note("sectionSet.named", typeof set?.name === "string" && set.name.trim() !== "" && typeof set?.rule === "string" && set.rule.trim() !== "",
    `named fixed set ${JSON.stringify(set?.name)} with a selection rule`);
  note("sectionSet.size", identities.length >= THRESHOLDS.minSections, `${identities.length} sections >= ${THRESHOLDS.minSections}`);
  note("sectionSet.unique", new Set(identities).size === identities.length, `${new Set(identities).size} unique identities of ${identities.length}`);
  note("sectionSet.count", set?.count === identities.length, `declared count ${set?.count} === ${identities.length} identities`);
  note("sectionSet.text", sections.length === identities.length && sections.every((s) => typeof s?.text === "string" && typeof s?.sourceHash === "string"),
    `every frozen identity carries its canonical text + sourceHash (${sections.filter((s) => typeof s?.text === "string").length}/${identities.length})`);
  const identitySet = new Set(identities);
  const sectionByIdentity = new Map(sections.map((s) => [s.identity, s]));

  // 3 — the rubric the report claims is THE rubric this code declares
  note("rubric.fingerprint", report.rubric?.fingerprint === expectedFingerprint,
    `rubric fingerprint ${JSON.stringify(report.rubric?.fingerprint)} === ${expectedFingerprint} (thresholds cannot be re-tuned in the report)`);
  const rubricMeasures = new Set((report.rubric?.measures ?? []).map((m) => m?.id));
  note("rubric.measures", ["entityGrounding", "entityOmission", "claimSupport", "openQuestionAnchor"].every((id) => rubricMeasures.has(id)),
    `rubric declares the four GATED correctness measures (${[...rubricMeasures].join(", ")})`);
  note("decision.policy", report.decision?.policy === DECISION_POLICY.id,
    `decision policy ${JSON.stringify(report.decision?.policy)} === ${DECISION_POLICY.id} (the pass/fail rules are code, not prose)`);
  note("instrument.revisions", Array.isArray(report.instrumentRevisions) && report.instrumentRevisions.length > 0,
    `instrument calibration record present (${report.instrumentRevisions?.length ?? 0} revision(s)): an instrument revised after its own calibration failed must say so`);

  // 4 — three arms, each with a complete row per frozen section
  const arms = report.arms ?? {};
  const missingArms = ARM_IDS.filter((id) => !arms[id]);
  note("arms.present", missingArms.length === 0, `three arms present${missingArms.length ? `; missing ${missingArms.join(", ")}` : ""}`);
  note("arms.identity", ARM_IDS.every((id) => !arms[id] || (arms[id].transport && arms[id].promptVariant)),
    "each arm names its transport and prompt variant");

  const recomputed = {};
  let rowsComplete = missingArms.length === 0;
  let rowsEvaluated = true;
  let measuresAgree = true;
  const measureDrift = [];
  let unevaluatedDetail = null;
  for (const id of ARM_IDS) {
    const arm = arms[id];
    if (!arm) continue;
    const rows = Array.isArray(arm.rows) ? arm.rows : [];
    const ids = rows.map((r) => r.identity);
    const idsOk = ids.length === identities.length && ids.every((x) => identitySet.has(x)) && new Set(ids).size === ids.length;
    if (!idsOk) {
      rowsComplete = false;
      note(`rows.complete.${id}`, false, `${rows.length} row(s) for ${identities.length} frozen identities`);
    }
    const recomputedRows = [];
    for (const row of rows) {
      if (row.evaluated !== true) {
        rowsEvaluated = false;
        unevaluatedDetail = unevaluatedDetail ?? `${id}:${row.identity} (${row.reason ?? "no reason recorded"})`;
        continue;
      }
      const section = sectionByIdentity.get(row.identity);
      if (!section) continue;
      const payload = payloadOf(row);
      if (!payload) {
        rowsEvaluated = false;
        unevaluatedDetail = unevaluatedDetail ?? `${id}:${row.identity} (payload invalid: ${validateExtractionPayload(row).reason})`;
        continue;
      }
      const referenceRow = arms[REFERENCE_ARM]?.rows?.find((r) => r.identity === row.identity);
      // ⛔ the RECORDED measures are never the gate's input: they are only compared against this
      // recomputation, so a hand-edited `measures` block cannot carry a verdict.
      const recomputedMeasures = measureRow({
        payload,
        referencePayload: payloadOf(referenceRow),
        sectionText: section.text,
        taskId: section.taskId ?? row.identity.split("|")[0],
      });
      if (!row.measures || stableStringify(row.measures) !== stableStringify(recomputedMeasures)) {
        measuresAgree = false;
        if (measureDrift.length < 5) measureDrift.push(`${id}:${row.identity}`);
      }
      recomputedRows.push({ identity: row.identity, evaluated: true, measures: recomputedMeasures });
    }
    recomputed[id] = { rows: recomputedRows, summary: aggregateArm(recomputedRows) };
  }
  note("rows.complete", rowsComplete, rowsComplete ? "every arm carries one row per frozen identity" : "an arm's rows do not cover the frozen set exactly once");
  note("rows.evaluated", rowsEvaluated, rowsEvaluated ? "every row is evaluated" : `unevaluated row ${unevaluatedDetail}`);
  note("rows.remeasured", measuresAgree, measuresAgree ? "every recorded measure recomputes from the payloads + frozen text" : `recorded measures disagree with a re-measurement in ${measureDrift.join(", ")}`);

  // 5 — the rubric did not degrade to counts
  const basis = Array.isArray(report.decision?.basis) ? report.decision.basis : [];
  const countsOnly = basis.length > 0 && basis.every((b) => /count|claims-count|entities-count|openquestions-count/i.test(String(b)));
  note("decision.notCountsOnly", basis.length >= 2 && !countsOnly,
    countsOnly
      ? `the decision basis is counts only (${basis.join(", ")}) — counts are not correctness`
      : `decision basis names ${basis.length} criterion/criteria: ${basis.slice(0, 6).join(", ")}`);
  const measuresContainCountsOnly = ["entityGrounding", "entityOmission", "claimSupport", "claimOmission"].some((id) => rubricMeasures.has(id));
  note("rubric.notCountsOnly", measuresContainCountsOnly, "the rubric carries grounding/omission measures, not just counts");

  // 6 — hard stop: incomplete evidence is NOT a verdict about quality
  if (!rowsComplete || !rowsEvaluated || missingArms.length > 0) {
    return { code: 3, verdict: "not-evaluated", reasons, checks, recomputed };
  }
  if (!measuresAgree) {
    return { code: 1, verdict: "fail", reasons, checks, recomputed };
  }

  // 7 — recalibrate the instrument and re-derive every gate from the recomputed rows
  const summaries = Object.fromEntries(ARM_IDS.map((id) => [id, recomputed[id].summary]));
  const calibration = calibrate(summaries);
  const gates = Object.fromEntries(ARM_IDS.map((id) => [id, gateArm(id, recomputed[id].rows, summaries[id], calibration)]));
  const decision = decide({
    arms: Object.fromEntries(ARM_IDS.map((id) => [id, { rows: recomputed[id].rows, gate: gates[id], summary: summaries[id] }])),
    calibration,
  });

  const recordedVerdict = report.decision?.verdict ?? null;
  note("decision.agrees", recordedVerdict === decision.verdict,
    `report says ${JSON.stringify(recordedVerdict)}, the rows say ${JSON.stringify(decision.verdict)} (${decision.reason})`);
  const recordedArmVerdicts = Object.fromEntries(ARM_IDS.map((id) => [id, arms[id]?.gate?.verdict ?? null]));
  const armVerdictsAgree = ARM_IDS.every((id) => recordedArmVerdicts[id] === gates[id].verdict);
  note("arms.gate.agrees", armVerdictsAgree,
    `recorded arm verdicts ${JSON.stringify(recordedArmVerdicts)} vs recomputed ${JSON.stringify(Object.fromEntries(ARM_IDS.map((id) => [id, gates[id].verdict])))}`);
  // The report must SAY what the rows say about a failing comparison arm: a silently-missing finding
  // would leave a measured defect unreadable at the top of the document.
  const recordedFindings = new Set((report.decision?.findings ?? []).map((f) => f?.arm));
  const expectedFindings = (decision.findings ?? []).map((f) => f.arm);
  note("decision.findings.agrees", expectedFindings.every((arm) => recordedFindings.has(arm)),
    expectedFindings.length === 0
      ? "no comparison-arm finding is required"
      : `the failing comparison arm(s) ${expectedFindings.join(", ")} are named in the report's findings`);

  if (decision.verdict === "pass" && reasons.length === 0) {
    return { code: 0, verdict: "pass", reasons, checks, recomputed, calibration, gates, decision };
  }
  // A pass the checker cannot confirm is a fail, never a pass (硬规则 3b).
  if (decision.verdict === "pass") {
    return { code: 1, verdict: "fail", reasons, checks, recomputed, calibration, gates, decision };
  }
  return { code: decision.code, verdict: decision.verdict, reasons, checks, recomputed, calibration, gates, decision };
}

// ── RUN: produce the report ──────────────────────────────────────────────────────────────────
function selectEligibleSections({ storeRoot, tasksDir, servedModel, promptSchema, extractionContract }) {
  const store = createSemanticStore({ root: storeRoot });
  const resolver = store.createResolver();
  const tasks = readTasks(tasksDir);
  const eligible = [];
  const excluded = { invalidReferencePayload: 0, sourceHashMismatch: 0, noReferenceObject: 0, deferred: 0, unknownShape: 0 };
  let scannedSections = 0;
  for (const task of tasks) {
    const keys = buildTaskSemanticKeys({
      workspaceScope: store.scope,
      task,
      servedModel,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      extractionContract,
      promptSchema,
    });
    if (keys.shapeState !== "recognized") {
      excluded.unknownShape += 1;
      continue;
    }
    for (const { section, fingerprint } of keys.sections) {
      scannedSections += 1;
      if (section.deferred || section.nonWhitespaceChars < THRESHOLDS.substantiveSectionMinChars) {
        // The judge's sections must be SUBSTANTIVE for the empty-extraction measure to mean
        // anything; the floor is declared once in the rubric thresholds.
        excluded.deferred += 1;
        continue;
      }
      const resolved = resolver(fingerprint.key);
      if (resolved.state !== "hit") {
        excluded.noReferenceObject += 1;
        continue;
      }
      const object = resolved.object;
      if (!object || object.sourceHash !== section.sourceHash) {
        excluded.sourceHashMismatch += 1;
        continue;
      }
      const check = validateExtractionPayload(object.payload);
      if (!check.ok) {
        excluded.invalidReferencePayload += 1;
        continue;
      }
      const identity = `${keys.taskId}|${section.slot}#${section.occurrence}|${fingerprint.key}`;
      eligible.push({
        identity,
        taskId: keys.taskId,
        title: keys.title,
        slot: section.slot,
        occurrence: section.occurrence,
        shape: keys.shape,
        sourceHash: section.sourceHash,
        text: section.canonicalContent,
        nonWhitespaceChars: section.nonWhitespaceChars,
        referencePayload: check.payload,
        referenceObject: { objectId: object.objectId, extractedAt: object.extractedAt, servedModel: object.servedModel, promptSchema: object.promptSchema },
      });
    }
  }
  return { store, eligible, excluded, scannedSections, tasks: tasks.length };
}

/** Even-stride selection over the identity-sorted eligible list: deterministic, spread across the
 *  corpus (an alphabetical head would test only one part of it), and described by a NAME + RULE so
 *  the set is fixed rather than implied. */
function freezeSectionSet({ eligible, sections, scannedSections, excluded, corpus }) {
  const sorted = [...eligible].sort((a, b) => (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0));
  const n = Math.min(sections, sorted.length);
  if (n < THRESHOLDS.minSections) {
    throw new Error(`NOT_ENOUGH_ELIGIBLE_SECTIONS: ${sorted.length} eligible, rubric floor is ${THRESHOLDS.minSections}`);
  }
  const stride = sorted.length / n;
  const chosen = [];
  for (let i = 0; i < n; i += 1) chosen.push(sorted[Math.floor(i * stride)]);
  return {
    schema: SET_SCHEMA,
    name: `goal929-qj-${n}-v1`,
    rule: `every section whose production (claude-code) extraction object is intact under servedModel=${corpus.servedModel} promptSchema=${corpus.promptSchema} extractionContract=${corpus.extractionContract}, substantive (>= ${THRESHOLDS.substantiveSectionMinChars} non-ws chars), sorted by identity, then every floor(k * ${sorted.length}/${n})-th entry (even stride) — deterministic and spread across the corpus`,
    frozenAt: new Date().toISOString(),
    count: chosen.length,
    corpusSize: { tasks: corpus.tasks, scannedSections, eligible: sorted.length, excluded },
    identities: chosen.map((s) => s.identity),
    sections: chosen.map((s) => ({
      identity: s.identity,
      taskId: s.taskId,
      slot: s.slot,
      occurrence: s.occurrence,
      sourceHash: s.sourceHash,
      nonWhitespaceChars: s.nonWhitespaceChars,
      text: s.text,
    })),
  };
}

/** One direct arm: batch (production prompt builder) → parse per item → ONE single-item retry for
 *  the items that were malformed/missing — the SAME shape the production drain uses. */
async function runDirectArm({ arm, items, callFn, batchSize, concurrency, timeoutMs, runId }) {
  const rows = new Array(items.length);
  const counters = { calls: 0, batchCalls: 0, singleCalls: 0, retried: 0, failed: 0, callFailures: 0, http429: 0, errors: [] };
  const tokens = { inputTokens: null, outputTokens: null, cacheReadInputTokens: null, cacheCreationInputTokens: null };
  const latencies = [];
  const addTokens = (usage) => {
    if (!usage) return;
    for (const key of Object.keys(tokens)) {
      if (typeof usage[key] === "number") tokens[key] = (tokens[key] ?? 0) + usage[key];
    }
  };
  const batches = [];
  for (let i = 0; i < items.length; i += batchSize) batches.push(items.slice(i, i + batchSize));

  const call = async (prompt, kind) => {
    for (let attempt = 1; attempt <= DEFAULT_MAX_CALL_ATTEMPTS; attempt += 1) {
      const started = Date.now();
      const result = await callFn(prompt, { root: ".", timeoutMs, runId, items: 1 });
      counters.calls += 1;
      if (kind === "batch") counters.batchCalls += 1;
      else counters.singleCalls += 1;
      latencies.push(Date.now() - started);
      addTokens(result.tokens);
      if (result.status === 429) counters.http429 += 1;
      if (result.ok && typeof result.body === "string" && result.body.trim() !== "") return result;
      counters.errors.push({ kind, attempt, status: result.status ?? null, reason: String(result.reason ?? "EMPTY_ANSWER").slice(0, 240) });
      if (attempt < DEFAULT_MAX_CALL_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
    counters.callFailures += 1;
    return null;
  };

  const setRow = (item, payload, extra) => {
    rows[item.index] = {
      identity: item.section.identity,
      evaluated: true,
      summary: payload.summary,
      claims: payload.claims,
      entities: payload.entities,
      openQuestions: payload.openQuestions,
      ...extra,
    };
  };
  const setUnEvaluated = (item, reason) => {
    rows[item.index] = { identity: item.section.identity, evaluated: false, reason };
  };

  const runBatch = async (batch) => {
    const aliases = batch.map((_, i) => batchSectionId(i));
    const prompt = buildBatchExtractionPrompt(batch.map((b) => b.item), { promptVariant: arm.promptVariant });
    const result = await call(prompt, "batch");
    if (!result) {
      for (const entry of batch) setUnEvaluated(entry, `BATCH_CALL_FAILED: ${counters.errors.at(-1)?.reason ?? "unknown"}`);
      counters.failed += batch.length;
      return;
    }
    const answer = parseBatchExtractionAnswer(result.body, aliases);
    const retry = [];
    for (const verdict of answer.items) {
      const m = /^s(\d+)$/.exec(verdict.identity);
      const index = m ? Number(m[1]) - 1 : -1;
      const entry = index >= 0 && index < batch.length ? batch[index] : null;
      if (!entry) continue;
      const check = verdict.ok ? validateExtractionPayload(verdict.payload) : { ok: false, reason: verdict.reason };
      if (check.ok) {
        setRow(entry, check.payload, { source: "batch" });
        continue;
      }
      retry.push({ entry, reason: check.reason ?? "ITEM_REJECTED" });
    }
    for (const { entry, reason } of retry) {
      counters.retried += 1;
      const singlePrompt = buildBatchExtractionPrompt([entry.item], { promptVariant: arm.promptVariant });
      const single = await call(singlePrompt, "single");
      if (!single) {
        setUnEvaluated(entry, `SINGLE_RETRY_FAILED after ${reason}`);
        counters.failed += 1;
        continue;
      }
      const parsed = parseBatchExtractionAnswer(single.body, ["s1"]);
      const verdict = parsed.items[0];
      const check = verdict && verdict.ok ? validateExtractionPayload(verdict.payload) : { ok: false, reason: verdict?.reason ?? parsed.reason ?? reason };
      if (check.ok) {
        setRow(entry, check.payload, { source: "single" });
      } else {
        setUnEvaluated(entry, `ITEM_INVALID after single retry: ${check.reason}`);
        counters.failed += 1;
      }
    }
  };

  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= batches.length) return;
      await runBatch(batches[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, batches.length)) }, () => worker()));

  return {
    rows: rows.filter(Boolean),
    counters: { ...counters, sections: items.length },
    tokens,
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      max: latencies.length ? Math.max(...latencies) : null,
      n: latencies.length,
    },
  };
}

function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function buildReport({ sectionSet, corpus, armResults, directMeta, referenceBySection }) {
  const sectionByIdentity = new Map(sectionSet.sections.map((s) => [s.identity, s]));
  const referenceRows = sectionSet.sections.map((section) => {
    const payload = referenceBySection.get(section.identity).payload;
    return {
      identity: section.identity,
      evaluated: true,
      summary: payload.summary,
      claims: payload.claims,
      entities: payload.entities,
      openQuestions: payload.openQuestions,
      source: "production-extraction-object",
    };
  });

  const arms = {};
  for (const arm of ARMS) {
    const rows = arm.id === REFERENCE_ARM ? referenceRows : armResults[arm.id];
    const referenceByRow = new Map(referenceRows.map((r) => [r.identity, r]));
    const measured = rows.map((row) => {
      if (row.evaluated !== true) return row;
      const section = sectionByIdentity.get(row.identity);
      const referenceRow = referenceByRow.get(row.identity);
      const referencePayload = payloadOf(referenceRow);
      const measures = measureRow({ payload: payloadOf(row), referencePayload, sectionText: section.text, taskId: section.taskId });
      return {
        ...row,
        sourceHash: section.sourceHash,
        measures,
        // the per-section DIFFERENCE against the reference reading, carried on the row itself so a
        // reader never has to join two blocks to see where an arm departs from the incumbent
        vsReference:
          arm.id === REFERENCE_ARM
            ? null
            : (() => {
                const referenceMeasures = measureRow({ payload: referencePayload, referencePayload, sectionText: section.text, taskId: section.taskId });
                return {
                  claims: measures.claimSupport.total - referenceMeasures.claimSupport.total,
                  entities: measures.entityGrounding.total - referenceMeasures.entityGrounding.total,
                  openQuestions: measures.openQuestionAnchor.total - referenceMeasures.openQuestionAnchor.total,
                  entityGroundingDelta: delta(measures.entityGrounding.rate, referenceMeasures.entityGrounding.rate),
                  claimSupportDelta: delta(measures.claimSupport.rate, referenceMeasures.claimSupport.rate),
                  openQuestionAnchorDelta: delta(measures.openQuestionAnchor.rate, referenceMeasures.openQuestionAnchor.rate),
                };
              })(),
      };
    });
    const summary = aggregateArm(measured.filter((r) => r.evaluated === true));
    arms[arm.id] = {
      id: arm.id,
      label: arm.label,
      transport: arm.transport,
      promptVariant: arm.promptVariant,
      role: arm.role,
      rows: measured,
      summary,
      ...(arm.id === REFERENCE_ARM
        ? {
            provenance: {
              source: "production extraction objects (.quay/semantic-cache/objects)",
              whyThisIsTheClaudeCodeArm:
                "the production default transport is claude-code and the direct transport is opt-in and never writes cache objects (its bench harness only reads); every object under the default prompt namespace is therefore a production claude-code extraction",
              objects: referenceRows.length,
              extractedAtMin: minOf(sectionSet.sections.map((s) => referenceBySection.get(s.identity)?.object?.extractedAt)),
              extractedAtMax: maxOf(sectionSet.sections.map((s) => referenceBySection.get(s.identity)?.object?.extractedAt)),
            },
          }
        : { run: directMeta[arm.id] }),
    };
  }

  const summaries = Object.fromEntries(ARM_IDS.map((id) => [id, arms[id].summary]));
  const calibration = calibrate(summaries);
  for (const id of ARM_IDS) {
    arms[id].gate = gateArm(id, arms[id].rows.filter((r) => r.evaluated === true), summaries[id], calibration);
  }
  const decision = decide({
    arms: Object.fromEntries(ARM_IDS.map((id) => [id, { rows: arms[id].rows, gate: arms[id].gate, summary: arms[id].summary }])),
    calibration,
  });

  return {
    schema: REPORT_SCHEMA,
    generatedAt: new Date().toISOString(),
    scope: "validation only; the production transport stays claude-code and no semantic-cache object is written",
    question: RUBRIC.question,
    corpus,
    sectionSet: { ...sectionSet, sections: sectionSet.sections, identities: sectionSet.identities },
    rubric: { ...RUBRIC, fingerprint: rubricFingerprint() },
    arms,
    referenceArm: REFERENCE_ARM,
    rolloutCandidateArm: ROLLOUT_CANDIDATE_ARM,
    calibration,
    decision: {
      verdict: decision.verdict,
      policy: DECISION_POLICY.id,
      reason: decision.reason,
      blockingArms: decision.blockingArms,
      findings: decision.findings ?? [],
      notEquivalent: decision.notEquivalent ?? null,
      rollout: decision.rollout ?? null,
      rollback: decision.rollback ?? null,
      reJudgeOptions: Object.fromEntries(ARM_IDS.map((id) => [id, {
        entityOmissionRate_gatedPopulation: arms[id].summary.entityOmissionRate,
        entityOmissionRate_artifactOnly_DIAGNOSTIC: arms[id].summary.entityOmissionArtifactRate,
        note: "⛔ the verdict above uses the gated population; the artifact-only reading is printed so a reader can see how much of the deficit is the default prompt's wider entity taxonomy (ids/prose) rather than a missed file path or symbol. Re-scoping the gate to the artifact population is a HUMAN policy decision, not this script's.",
      }])),
      basis: [
        "entityGrounding.nonInferiority",
        "entityOmission.set",
        "entityOmission.sectionCeiling",
        "claimSupport.nonInferiority",
        "openQuestionAnchor.nonInferiority",
        "emptyExtraction.zero",
      ],
      differencesReportedNotGated: ["claimOmission", "claimSupport.total", "entityGrounding.total", "openQuestionAnchor.total"],
    },
    countsAreNotCorrectness: {
      statement: RUBRIC.countsAreNotCorrectness,
      rawCounts: Object.fromEntries(ARM_IDS.map((id) => [id, {
        claims: arms[id].summary.totals.claims,
        entities: arms[id].summary.totals.entities,
        openQuestions: arms[id].summary.totals.openQuestions,
        meanClaimChars: arms[id].summary.meanClaimChars,
      }])),
      countedButNotGated: "a decision derived from these numbers alone is refused by --check (decision.notCountsOnly)",
    },
    instrumentRevisions: INSTRUMENT_REVISIONS,
    perSectionCorrectness: {
      where: "each arm row carries `measures` (its own correctness readings for that section) and, for a non-reference arm, `vsReference` (the per-section difference against the incumbent)",
      rows: Object.fromEntries(ARM_IDS.map((id) => [id, arms[id].rows.length])),
    },
    limits: RUBRIC.limits,
  };
}

const minOf = (values) => values.filter(Boolean).sort()[0] ?? null;
const maxOf = (values) => values.filter(Boolean).sort().at(-1) ?? null;

async function runProducer(argv) {
  const storeRoot = path.resolve(flagValue(argv, "--root") ?? DEFAULT_STORE_ROOT);
  const tasksDir = path.resolve(flagValue(argv, "--tasks-dir") ?? path.join(storeRoot, "tasks"));
  const outPath = path.resolve(flagValue(argv, "--out") ?? path.join(REPO_ROOT, REPORT_REL));
  const servedModel = flagValue(argv, "--served-model") ?? DEFAULT_SERVED_MODEL;
  const model = flagValue(argv, "--model") ?? DEFAULT_DIRECT_MODEL;
  const batchSize = intFlag(argv, "--batch-size", DEFAULT_BATCH_SIZE, 1);
  const concurrency = intFlag(argv, "--concurrency", DEFAULT_CONCURRENCY, 1);
  const timeoutMs = intFlag(argv, "--timeout-ms", DEFAULT_CALL_TIMEOUT_MS, 1);
  const requestedSections = intFlag(argv, "--sections", DEFAULT_SECTIONS, 1);
  const rawDir = path.resolve(flagValue(argv, "--raw-dir") ?? path.join(REPO_ROOT, ".quay", "goal929-quality-judge-raw"));
  const fromReport = boolFlag(argv, "--from-report");
  const dryRun = boolFlag(argv, "--dry-run");

  const scan = selectEligibleSections({
    storeRoot,
    tasksDir,
    servedModel,
    promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
  });
  const corpus = {
    root: storeRoot,
    tasksDir,
    gitHead: gitHead(storeRoot),
    scope: scan.store.scope,
    servedModel,
    promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    tasks: scan.tasks,
  };

  let sectionSet;
  let frozen = new Map();
  if (fromReport && fs.existsSync(outPath)) {
    const previous = JSON.parse(fs.readFileSync(outPath, "utf8"));
    const prevSet = previous.sectionSet;
    const byIdentity = new Map(scan.eligible.map((s) => [s.identity, s]));
    const missing = [];
    const sections = [];
    for (const identity of prevSet.identities ?? []) {
      const eligible = byIdentity.get(identity);
      if (!eligible || eligible.sourceHash !== prevSet.sections.find((s) => s.identity === identity)?.sourceHash) {
        missing.push(identity);
        continue;
      }
      sections.push({ ...eligible, text: eligible.text });
    }
    if (missing.length > 0) {
      // ⛔ never silently shrink a frozen set: a smaller set is a DIFFERENT experiment.
      throw new Error(`FROZEN_SET_NO_LONGER_RESOLVABLE: ${missing.length} of ${prevSet.identities.length} frozen identities are no longer resolvable with the same sourceHash (e.g. ${missing[0]}). Re-freeze with a new --sections run instead of shrinking the set.`);
    }
    sectionSet = { ...prevSet, sections: sections.map((s) => ({ identity: s.identity, taskId: s.taskId, slot: s.slot, occurrence: s.occurrence, sourceHash: s.sourceHash, nonWhitespaceChars: s.nonWhitespaceChars, text: s.text })) };
    frozen = new Map(sections.map((s) => [s.identity, s]));
  } else {
    sectionSet = freezeSectionSet({ eligible: scan.eligible, sections: requestedSections, scannedSections: scan.scannedSections, excluded: scan.excluded, corpus });
    frozen = new Map(sectionSet.sections.map((s) => [s.identity, scan.eligible.find((e) => e.identity === s.identity)]));
  }

  if (dryRun) {
    process.stdout.write(JSON.stringify({
      dryRun: true,
      corpus,
      sectionSet: { name: sectionSet.name, rule: sectionSet.rule, count: sectionSet.count, corpusSize: sectionSet.corpusSize },
      arms: ARMS.map((a) => ({ id: a.id, transport: a.transport, promptVariant: a.promptVariant })),
      batchesPerArm: Math.ceil(sectionSet.count / batchSize),
      concurrency,
      model,
      baseUrlHost: hostOf(process.env.ANTHROPIC_BASE_URL ?? null),
    }, null, 2) + "\n");
    return 0;
  }

  // the reference arm: production extraction objects, read only
  const referenceBySection = new Map();
  for (const section of sectionSet.sections) {
    const eligible = frozen.get(section.identity);
    referenceBySection.set(section.identity, { payload: eligible.referencePayload, object: eligible.referenceObject });
  }

  const replayRaw = boolFlag(argv, "--replay-raw");
  const armResults = {};
  const directMeta = {};
  const runId = `goal929-qj-${Date.now()}`;
  if (replayRaw) {
    // REPLAY: rebuild the report from rows already persisted on disk. The model calls are the
    // expensive, non-deterministic part; a measure/rubric fix must not require re-asking the model,
    // and a reader can reproduce the report from the same rows. ⛔ The rows are NOT re-generated and
    // NOT edited: `--replay-raw` refuses if a raw file is missing an identity or carries an
    // unevaluated row, because a shrunken set is a different experiment.
    const wanted = new Set(sectionSet.identities);
    for (const arm of ARMS.filter((a) => a.transport === "http-anthropic")) {
      const candidates = fs.existsSync(rawDir) ? fs.readdirSync(rawDir).filter((f) => f.endsWith(`-${arm.id}.json`)).sort() : [];
      if (candidates.length === 0) throw new Error(`REPLAY_RAW_MISSING: no raw rows for ${arm.id} under ${rawDir}`);
      const rawFile = path.join(rawDir, candidates.at(-1));
      const parsed = JSON.parse(fs.readFileSync(rawFile, "utf8"));
      const rows = parsed.rows ?? [];
      const present = new Set(rows.map((r) => r.identity));
      const uncovered = [...wanted].filter((id) => !present.has(id));
      if (uncovered.length > 0) throw new Error(`REPLAY_RAW_INCOMPLETE: ${rawFile} lacks ${uncovered.length} frozen identities (e.g. ${uncovered[0]})`);
      armResults[arm.id] = rows.filter((r) => wanted.has(r.identity));
      directMeta[arm.id] = { ...(parsed.meta ?? {}), replayedFrom: rawFile, replayedAt: new Date().toISOString() };
      process.stderr.write(`[goal929-qj] replayed ${arm.id} from ${rawFile} (${rows.length} rows, no model call)\n`);
    }
  } else {
  const callFn = createHttpAnthropicWarmupCallFn({
    model,
    maxTokens: DEFAULT_WARMUP_HTTP_MAX_TOKENS,
    baseUrl: process.env.ANTHROPIC_BASE_URL ?? null,
    authToken: process.env.ANTHROPIC_AUTH_TOKEN ?? process.env.ANTHROPIC_API_KEY ?? null,
  });

  const items = sectionSet.sections.map((section, index) => ({
    index,
    item: {
      identity: section.identity,
      taskId: section.taskId,
      title: frozen.get(section.identity)?.title ?? "",
      shape: frozen.get(section.identity)?.shape ?? "unknown",
      slot: section.slot,
      occurrence: section.occurrence,
      canonicalHeading: section.slot,
      canonicalContent: section.text,
      fingerprint: section.identity.split("|").at(-1) ?? "",
      sourceHash: section.sourceHash,
      firstDirtyAt: "",
      attempts: 0,
    },
    section,
  }));

  for (const arm of ARMS.filter((a) => a.transport === "http-anthropic")) {
    process.stderr.write(`[goal929-qj] running arm ${arm.id} over ${items.length} sections (${Math.ceil(items.length / batchSize)} batches, concurrency ${concurrency})\n`);
    const startedAt = new Date().toISOString();
    const result = await runDirectArm({ arm, items, callFn, batchSize, concurrency, timeoutMs, runId });
    armResults[arm.id] = result.rows;
    directMeta[arm.id] = {
      model,
      baseUrlHost: hostOf(process.env.ANTHROPIC_BASE_URL ?? null),
      startedAt,
      finishedAt: new Date().toISOString(),
      batchSize,
      concurrency,
      counters: result.counters,
      tokens: result.tokens,
      latencyMs: result.latencyMs,
    };
    // The model reads are the expensive part: persist each arm's raw rows IMMEDIATELY, so a bug in
    // the report assembly costs a code fix rather than a fresh set of model calls.
    fs.mkdirSync(rawDir, { recursive: true });
    const rawPath = path.join(rawDir, `${runId}-${arm.id}.json`);
    fs.writeFileSync(rawPath, JSON.stringify({ arm: arm.id, meta: directMeta[arm.id], rows: result.rows }, null, 2) + "\n");
    process.stderr.write(`[goal929-qj] arm ${arm.id}: ${result.counters.sections} sections, failed ${result.counters.failed}, retried ${result.counters.retried}, 429 ${result.counters.http429} (raw rows: ${rawPath})\n`);
  }
  }

  const report = buildReport({ sectionSet, corpus, armResults, directMeta, referenceBySection });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
  const check = checkReport(report);
  process.stdout.write(JSON.stringify({
    report: outPath,
    sectionSet: { name: sectionSet.name, count: sectionSet.count },
    arms: Object.fromEntries(ARM_IDS.map((id) => [id, report.arms[id].gate.verdict])),
    decision: report.decision.verdict,
    check: { code: check.code, verdict: check.verdict, reasons: check.reasons },
    bytes: fs.statSync(outPath).size,
  }, null, 2) + "\n");
  return 0;
}

function hostOf(url) {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

function gitHead(root) {
  try {
    const head = fs.readFileSync(path.join(root, ".git", "HEAD"), "utf8").trim();
    if (head.startsWith("ref: ")) {
      const ref = path.join(root, ".git", head.slice(5).trim());
      return fs.readFileSync(ref, "utf8").trim();
    }
    return head;
  } catch {
    return null;
  }
}

// ── CHECK mode / NEGATIVE CONTROL ───────────────────────────────────────────────────────────
function loadReport(file) {
  if (!fs.existsSync(file)) return { doc: null, reason: `REPORT_MISSING: ${file} does not exist (run --run first)` };
  try {
    return { doc: JSON.parse(fs.readFileSync(file, "utf8")), reason: null };
  } catch (error) {
    return { doc: null, reason: `REPORT_UNREADABLE: ${file}: ${error?.message ?? error}` };
  }
}

function printCheck(result, label = "--check") {
  const lines = [`${label}: ${result.verdict.toUpperCase()} (exit ${result.code})`];
  for (const check of result.checks) {
    lines.push(`  ${check.ok ? "ok  " : "FAIL"} ${check.id}: ${check.detail}`);
  }
  for (const reason of result.reasons) lines.push(`  ! ${reason}`);
  if (result.recomputed) {
    lines.push("  recomputed readings:");
    for (const id of ARM_IDS) {
      const summary = result.recomputed[id]?.summary;
      if (!summary) continue;
      lines.push(
        `    ${id}: entityGrounding=${fmt(summary.entityGroundingRate)} entityOmission=${fmt(summary.entityOmissionRate)} claimSupport=${fmt(summary.claimSupportRate)} claimOmission=${fmt(summary.claimOmissionRate)} openQuestionAnchor=${fmt(summary.openQuestionAnchorRate)} emptyExtractions=${summary.emptyExtractions}`,
      );
    }
  }
  if (result.decision) lines.push(`  decision: ${result.decision.verdict} — ${result.decision.reason}${result.decision.rollout ? ` | rollout: ${result.decision.rollout}` : ""}`);
  process.stdout.write(lines.join("\n") + "\n");
}

function runCheck(argv) {
  const outPath = path.resolve(flagValue(argv, "--out") ?? path.join(REPO_ROOT, REPORT_REL));
  const loaded = loadReport(outPath);
  if (!loaded.doc) {
    process.stdout.write(`--check: NOT-EVALUATED (exit 3)\n  ! ${loaded.reason}\n`);
    return 3;
  }
  const result = checkReport(loaded.doc);
  printCheck(result);
  return result.code;
}

/**
 * The CONTRACT self-test — the only way to demonstrate the checker's GREEN arm without pretending the
 * measured arms passed.
 *
 * The real report's verdict is whatever the rows say (this run: fail). A checker that could never
 * return 0 would satisfy "exits 0 only with …" vacuously, so the contract must be exercised in BOTH
 * directions:
 *   · IDENTITY FIXTURE: all three arms carry the REFERENCE arm's own rows → every measured gate is
 *     non-inferiority against a copy of itself and omission is 0, so the recomputed decision is
 *     `pass` and the checker MUST exit 0. (This is a fixture of the CHECKER, ⛔ not evidence that
 *     the arms passed — 硬规则 4 推论三; the real measurement is the report itself.)
 *   · REAL REPORT: must exit with exactly the code its rows imply.
 *   · MUTATIONS: see {@link runNegativeControl} — each must be rejected.
 */
function runSelfTest(argv) {
  const outPath = path.resolve(flagValue(argv, "--out") ?? path.join(REPO_ROOT, REPORT_REL));
  const loaded = loadReport(outPath);
  if (!loaded.doc) {
    process.stdout.write(`--self-test: NOT-EVALUATED (exit 3)\n  ! ${loaded.reason}\n`);
    return 3;
  }
  const real = checkReport(loaded.doc);
  const fixtures = [];

  // (1) identity fixture: every arm = the reference arm's reading
  const identity = JSON.parse(JSON.stringify(loaded.doc));
  for (const id of ARM_IDS) {
    if (id === REFERENCE_ARM) continue;
    identity.arms[id].rows = JSON.parse(JSON.stringify(identity.arms[REFERENCE_ARM].rows));
    // the fixture must be internally consistent too: the recorded per-arm verdict has to agree with
    // what the checker recomputes, or the refusal would be about the fixture's bookkeeping, not the
    // green branch this test exists to exercise
    identity.arms[id].gate = { ...identity.arms[REFERENCE_ARM].gate, arm: id };
  }
  identity.decision.verdict = "pass";
  identity.decision.findings = [];
  identity.decision.blockingArms = [];
  const identityResult = checkReport(identity);
  fixtures.push({
    fixture: "identity-arms (all three arms = the reference reading)",
    expectedExit: 0,
    exit: identityResult.code,
    verdict: identityResult.verdict,
    asExpected: identityResult.code === 0,
    note: "proves the GREEN branch is reachable and gated: fixing the rows is what turns it green, not a flag",
    reasons: identityResult.reasons.slice(0, 3),
  });

  // (2) the real report must exit with the code its own rows imply
  const realAgrees = real.code !== 0 || real.verdict === "pass";
  fixtures.push({
    fixture: "real report (as measured)",
    expectedExit: `report decision (${loaded.doc.decision?.verdict})`,
    exit: real.code,
    verdict: real.verdict,
    asExpected: realAgrees,
    reasons: real.reasons.slice(0, 3),
  });

  const negative = collectNegativeControl(outPath);
  const allOk = fixtures.every((f) => f.asExpected) && negative.allRejected;
  process.stdout.write(JSON.stringify({
    selfTest: allOk ? "PASS — green branch reachable, real report gated, every mutation rejected" : "FAIL",
    report: outPath,
    fixtures,
    negativeControl: negative.summary,
  }, null, 2) + "\n");
  return allOk ? 0 : 1;
}

/** The shared mutation suite: every entry must be rejected by `checkReport`. */
function collectNegativeControl(outPath) {
  const loaded = loadReport(outPath);
  if (!loaded.doc) return { allRejected: false, summary: { error: loaded.reason } };
  const base = loaded.doc;
  const clone = (fn) => {
    const copy = JSON.parse(JSON.stringify(base));
    fn(copy);
    return copy;
  };
  // a CANDIDATE arm is the one a forged failure must hit: corrupting the reference arm would instead
  // break the instrument (a different refusal path, also a rejection).
  const candidateArm = "direct-base";
  const mutations = [
    { name: "missing-arm", expect: [1, 3], doc: () => clone((d) => { delete d.arms[candidateArm]; }) },
    { name: "dropped-row", expect: [1, 3], doc: () => clone((d) => { d.arms[ROLLOUT_CANDIDATE_ARM].rows.pop(); }) },
    {
      name: "not-evaluated-row",
      expect: [1, 3],
      doc: () => clone((d) => {
        const row = d.arms[ROLLOUT_CANDIDATE_ARM].rows[0];
        d.arms[ROLLOUT_CANDIDATE_ARM].rows[0] = { ...row, evaluated: false, reason: "NEGATIVE_CONTROL: forged unevaluated row" };
      }),
    },
    {
      name: "failing-arm (fabricated entities)",
      expect: [1, 3],
      doc: () => clone((d) => {
        const rows = d.arms[candidateArm].rows;
        rows[0] = { ...rows[0], entities: ["nonexistent/path/negative-control-fabricated.ts", "NEGATIVE_CONTROL_ONLY_SYMBOL"] };
      }),
    },
    {
      name: "tampered-measures",
      expect: [1, 3],
      doc: () => clone((d) => {
        const row = d.arms[candidateArm].rows[0];
        row.measures = { ...row.measures, entityGrounding: { ...row.measures.entityGrounding, rate: 1, grounded: row.measures.entityGrounding.total } };
      }),
    },
    { name: "counts-only-basis", expect: [1, 3], doc: () => clone((d) => { d.decision.basis = ["claims-count", "entities-count", "openQuestions-count"]; }) },
    { name: "unfrozen-set (identity removed)", expect: [1, 3], doc: () => clone((d) => { d.sectionSet.identities.pop(); }) },
    { name: "frozen-text-removed", expect: [1, 3], doc: () => clone((d) => { d.sectionSet.sections = d.sectionSet.sections.map((s) => ({ ...s, text: undefined })); }) },
    { name: "decision-policy-forged", expect: [1, 3], doc: () => clone((d) => { d.decision.policy = "self-declared-pass"; }) },
    { name: "calibration-record-erased", expect: [1, 3], doc: () => clone((d) => { d.instrumentRevisions = []; }) },
    {
      name: "verdict-flip (claim pass with no rows)",
      expect: [1, 3],
      doc: () => clone((d) => {
        d.decision.verdict = "pass";
        d.arms[candidateArm].rows = d.arms[candidateArm].rows.map((r) => ({ identity: r.identity, evaluated: false, reason: "NEGATIVE_CONTROL: emptied" }));
      }),
    },
  ];
  const results = [];
  let allRejected = true;
  for (const mutation of mutations) {
    const result = checkReport(mutation.doc());
    const rejected = mutation.expect.includes(result.code);
    if (!rejected) allRejected = false;
    results.push({ mutation: mutation.name, expectedExit: mutation.expect, exit: result.code, verdict: result.verdict, rejected, reason: result.reasons.slice(0, 2) });
  }
  return {
    allRejected,
    summary: { result: allRejected ? "PASS — every mutation rejected" : "FAIL — a mutation was accepted", mutations: results },
    mutations: results,
  };
}

/**
 * The negative control: every mutation below MUST be rejected. This is the evidence that the
 * checker is not a rubber stamp — 硬规则 4: a gate that cannot be made to fail proves nothing.
 */
function runNegativeControl(argv) {
  const outPath = path.resolve(flagValue(argv, "--out") ?? path.join(REPO_ROOT, REPORT_REL));
  const negative = collectNegativeControl(outPath);
  if (negative.summary?.error) {
    process.stdout.write(`--negative-control: NOT-EVALUATED (exit 3)\n  ! ${negative.summary.error}\n`);
    return 3;
  }
  process.stdout.write(JSON.stringify({ negativeControl: negative.summary.result, report: outPath, mutations: negative.mutations }, null, 2) + "\n");
  return negative.allRejected ? 0 : 1;
}

// ── entry ───────────────────────────────────────────────────────────────────────────────────
async function main(argv) {
  if (boolFlag(argv, "--help") || boolFlag(argv, "-h")) {
    process.stdout.write(usage() + "\n");
    return 0;
  }
  const modes = ["--check", "--run", "--negative-control", "--self-test"].filter((m) => argv.includes(m));
  if (modes.length > 1) {
    process.stderr.write(`only one mode at a time (got ${modes.join(", ")})\n\n${usage()}\n`);
    return 2;
  }
  const mode = modes[0] ?? "--check";
  if (mode === "--run") return runProducer(argv);
  if (mode === "--negative-control") return runNegativeControl(argv);
  if (mode === "--self-test") return runSelfTest(argv);
  return runCheck(argv);
}

const invokedDirectly = process.argv[1] ? path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url)) : false;
if (invokedDirectly) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      process.stderr.write(`FATAL: ${error?.stack ?? error}\n`);
      process.exit(2);
    });
}
