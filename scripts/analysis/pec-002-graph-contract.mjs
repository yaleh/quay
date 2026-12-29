#!/usr/bin/env node
// pec-002-graph-contract.mjs — PEC-002: the EXECUTABLE proof that the typed semantic-graph
// contract (`packages/quay/src/semantic/graph/contract/graph-contract.ts`) is real, refuses the things it claims
// to refuse, and that its doc (`docs/references/pec-graph-contract.md`) has not drifted from it.
//
// ── WHY A CHECKER AND NOT A DOCUMENT ───────────────────────────────────────────────────────────
// A contract is only worth what it REFUSES. A markdown table saying "unknown must not be false"
// is satisfied by every implementation that never checks it. So the claims live in three places
// that re-read each other:
//
//   1. the runtime validator (the only real judge),
//   2. the doc's fenced samples — extracted HERE and run through that same validator,
//   3. the fixtures below — including one derived from a REAL plantuml-js report.
//
// and `--check` compares them. Adding an error code without documenting it, documenting a code
// that no longer exists, renaming an enum member, or pasting a doc sample that the validator
// rejects, each turn this red.
//
// ── THE REAL SAMPLE, AND THE DEFECT IT RECORDS (AC3) ──────────────────────────────────────────
// `.quay/task-history-reports/run-20261227T232252Z-a03121/report.json` in the plantuml-js
// workspace is a real, frozen report: `themes` = 2, `taskSemantics` = 8, `developments` = 8,
// `openItems` = 11 — and NO `relations` key at all. Reading that omission as "0 relations" (as the
// cockpit prototype did) is an inference the source never made. This checker holds BOTH readings
// as separate fixtures and asserts they are NOT the same value:
//   · `plantuml-declared-relations-omitted` → `{state:"missing",  relations:[], reason:…}`
//   · `plantuml-zero-relations-explicit`    → `{state:"evaluated", relations:[], reason:null}`
// The second is how 0 relations must be expressed; the first is what an absent field actually is.
// `plantuml-typed-relations` adds the edges the report DOES mechanically imply
// (`developments[].themeId` ⇒ `belongs_to`), with the real excerpt hashes, so the `mechanical`
// evidence type is exercised against real data rather than a hand-written guess.
//
// ── THE FOUR-STATE DISCIPLINE (硬规则 3 / 3b) ─────────────────────────────────────────────────
// Every arm is `pass` | `fail` | `not-evaluated`. The one arm that can be not-evaluated is
// `live-sample` (the plantuml-js checkout may be absent on another host): it is then reported as
// NOT-EVALUATED and — unless `--allow-missing-live-sample` — makes the whole run exit 3. It is
// never silently a pass, and never rendered as "the report has no relations".
//
// ── WHY A GREEN FROM THIS FILE IS NOT VACUOUS (硬规则 4 推论三 / 硬规则 2 的"零计数"半边) ────────
// `self-bite` takes the KNOWN-GOOD fixture and MUTATES it in memory (9 mutations), predicting the
// exact error code each must produce. A mutation that does not bite fails the run with
// `negative-control-arm-not-biting`. That is the dry-run of every predicate against a known-bad
// sample, performed on every green — including in `--check`.
//
// ── CLI ────────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/pec-002-graph-contract.mjs              human-readable verdict
//   node scripts/analysis/pec-002-graph-contract.mjs --check      the same, exit 0/1/3 (the AC arm)
//   node scripts/analysis/pec-002-graph-contract.mjs --json       one machine-readable document
//   node scripts/analysis/pec-002-graph-contract.mjs --negative-control
//                                                              only the mutations; exit 0 iff all bit
//   --doc <path>               override the contract doc (default docs/references/pec-graph-contract.md)
//   --plantuml-report <path>   override the real report sample
//                              (default $PLANTUML_JS_ROOT/.quay/task-history-reports/<run>/report.json,
//                               PLANTUML_JS_ROOT default /home/yale/work/plantuml-js)
//   --allow-missing-live-sample  downgrade the missing-live-sample case from exit 3 to a reported
//                              not-evaluated that does not block (for hosts without that checkout)
//
// Exit codes: 0 = evaluated & all arms pass; 1 = a claim drifted / a fixture bit the wrong way;
//             3 = NOT-EVALUATED (a required arm had no input it could read).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");

const DOC_REL = "docs/references/pec-graph-contract.md";
const CONTRACT_REL = "packages/quay/src/semantic/graph/contract/graph-contract.ts";
const PLANTUML_RUN_ID = "run-20261227T232252Z-a03121";
const DEFAULT_PLANTUML_ROOT = process.env.PLANTUML_JS_ROOT || "/home/yale/work/plantuml-js";
const DEFAULT_PLANTUML_REPORT = path.join(
  DEFAULT_PLANTUML_ROOT,
  ".quay",
  "task-history-reports",
  PLANTUML_RUN_ID,
  "report.json",
);

const STATE = Object.freeze({ PASS: "pass", FAIL: "fail", NOT_EVALUATED: "not-evaluated" });

// ── fixtures ──────────────────────────────────────────────────────────────────────────────────
// `H` builds a shape-valid excerpt hash. The REAL hashes below are copied from the plantuml-js
// report so the fixture is derived, not invented; their provenance is re-verified by `live-sample`.

const H = (ch) => `sha256:${String(ch).repeat(64)}`;
const FIXTURE_FINGERPRINT = H("f");
const CREATED_AT = "2026-12-28T00:00:00.000Z";

/** The real plantuml-js readings every fixture is derived from. Exported because the unit test
 *  asserts the fixture's provenance (a silently edited fixture must fail somewhere). */
export const REAL = Object.freeze({
  runId: PLANTUML_RUN_ID,
  themeId: "theme-ae0fffd19f8a",
  themeKey: "architecture-analysis-duplication-consolidation",
  themeTitle: "Routine-filed architecture-analysis duplication findings resolved by single-source extraction",
  themeTaskIds: 7,
  taskId: "gap-routine-architecture-analysis-dup-chrome-helper-triplicated",
  taskStatus: "done",
  devId: "dev-e53c371cc7d4",
  devAt: "2026-12-23T11:27:55.058Z",
  evidence: {
    taskId: "gap-routine-architecture-analysis-dup-chrome-helper-triplicated",
    section: "section-requested-action",
    startLine: 34,
    endLine: 35,
    excerptHash: "sha256:cf10cbd0f594693f2535724969857667e50747686be7a21a691780e7d5ba8dfc",
  },
  /** The counts `live-sample` re-reads from the real file (provenance for every fixture below). */
  counts: { themes: 2, developments: 8, taskSemantics: 8, openItems: 11 },
});

/** The real task-section evidence ref, in contract form (locator = the canonical derivation). */
const REAL_REF = Object.freeze({
  kind: "task-section",
  taskId: REAL.evidence.taskId,
  section: REAL.evidence.section,
  startLine: REAL.evidence.startLine,
  endLine: REAL.evidence.endLine,
  excerptHash: REAL.evidence.excerptHash,
  locator: `task:${REAL.evidence.taskId}#${REAL.evidence.section}@L${REAL.evidence.startLine}-L${REAL.evidence.endLine}`,
  capturedAt: REAL.devAt,
  datePrecision: "millisecond",
});

function baseDocument(overrides = {}) {
  return {
    contractVersion: G.GRAPH_CONTRACT_VERSION,
    graphId: "graph:pec-002-fixture",
    workspaceScope: "workspace:plantuml-js",
    createdAt: CREATED_AT,
    sourceFingerprint: FIXTURE_FINGERPRINT,
    coverage: {
      state: "full",
      scope: REAL.runId,
      includedSources: ["report.json"],
      excludedSources: [],
      note: null,
    },
    unknown: { state: "none-recorded", items: [], note: null },
    nodes: [],
    relations: G.evaluatedZeroRelations(),
    ...overrides,
  };
}

/** The theme node: real id/key/title, real instant from the development record. */
function themeNode() {
  return {
    id: `theme:${REAL.themeId}`,
    kind: "theme",
    label: REAL.themeKey,
    attrs: { key: REAL.themeKey, title: REAL.themeTitle, taskIds: String(REAL.themeTaskIds) },
    evidenceRefs: [REAL_REF],
    temporal: { at: REAL.devAt, datePrecision: "millisecond", timeSource: "status-event", reason: null },
  };
}

/** The task node: real id/status/lastEventAt (`taskSemantics[0]`). */
function taskNode() {
  return {
    id: `task:${REAL.taskId}`,
    kind: "task",
    label: REAL.taskId,
    attrs: { title: "architecture-analysis dup-finding: chrome helper triplicated", status: REAL.taskStatus },
    evidenceRefs: [REAL_REF],
    temporal: { at: REAL.devAt, datePrecision: "millisecond", timeSource: "status-event", reason: null },
  };
}

/**
 * A report SECTION node. Its temporal is deliberately `unknown` WITH a reason: the real report has
 * no per-item timestamps (`report-ui.ts` carries `perItemTimestamps: false` — PEC-001's audit), so
 * "unknown" here is a measured fact, not a missing implementation. This is the fixture that keeps
 * the unknown-with-reason path honest.
 */
function reportSectionNode() {
  return {
    id: `report-section:${REAL.runId}/themes[0]`,
    kind: "report-section",
    label: "themes[0]",
    attrs: { reportRunId: REAL.runId, section: "themes[0]" },
    evidenceRefs: [
      {
        kind: "report-section",
        reportRunId: REAL.runId,
        section: "themes[0]",
        excerptHash: H("b"),
        locator: `report:${REAL.runId}#themes[0]`,
      },
    ],
    temporal: {
      at: null,
      datePrecision: "unknown",
      timeSource: "unknown",
      reason: "task-history reports carry no per-item timestamps (report-ui.ts perItemTimestamps:false)",
    },
  };
}

function belongsToRelation() {
  return {
    id: `belongs_to:task:${REAL.taskId}->theme:${REAL.themeId}`,
    kind: "belongs_to",
    from: `task:${REAL.taskId}`,
    to: `theme:${REAL.themeId}`,
    evidenceType: "mechanical",
    evidenceRefs: [REAL_REF],
    assertedAt: REAL.devAt,
    datePrecision: "millisecond",
    note: null,
  };
}

/** Every fixture that MUST validate. */
export const VALID_FIXTURES = [
  {
    name: "minimal-empty-graph",
    why: "a workspace with no nodes still produces a legal document — empty is expressible",
    doc: baseDocument(),
  },
  {
    name: "plantuml-zero-relations-explicit",
    why: 'AC3: 0 relations expressed EXPLICITLY ({state:"evaluated", relations:[]}), not omitted',
    doc: baseDocument({ graphId: "graph:plantuml-zero", nodes: [themeNode(), taskNode()] }),
  },
  {
    name: "plantuml-declared-relations-omitted",
    why: 'the real report HAS no declared relation layer: state "missing" + reason, relations still []',
    doc: baseDocument({
      graphId: "graph:plantuml-missing",
      nodes: [themeNode(), taskNode()],
      relations: G.missingRelations('report.json carries no "relations" key at all (run-' + PLANTUML_RUN_ID + ")"),
    }),
  },
  {
    name: "plantuml-typed-relations",
    why: "the edges the report mechanically implies (developments[].themeId), with real excerpt hashes",
    doc: baseDocument({
      graphId: "graph:plantuml-typed",
      nodes: [themeNode(), taskNode(), reportSectionNode()],
      relations: { state: "evaluated", relations: [belongsToRelation()], reason: null },
      unknown: {
        state: "recorded",
        items: [
          {
            aspect: "theme-merge-lineage",
            reason: "theme-5bad7bb91680 and theme-ae0fffd19f8a were never merged, so no lineage edge exists to record",
            affectedNodeIds: [`theme:${REAL.themeId}`],
          },
        ],
        note: null,
      },
    }),
  },
];

const clone = (v) => JSON.parse(JSON.stringify(v));

/** The known-good document every mutation starts from. Exported so the unit test mutates the SAME
 *  base the checker does (one definition of "known good", not two that can drift apart). */
export function goldenDocument() {
  const fixture = VALID_FIXTURES.find((f) => f.name === "plantuml-typed-relations");
  if (!fixture) throw new Error("the plantuml-typed-relations fixture is missing");
  return clone(fixture.doc);
}

/**
 * Fixtures that MUST be refused, each naming the EXACT code it must produce. Order matters only
 * for readability. AC2's three named refusals are the first three plus the boolean one.
 */
export const ILLEGAL_FIXTURES = [
  {
    name: "unknown-node-kind",
    expect: ["UNKNOWN_NODE_KIND"],
    mutate(d) {
      d.nodes[0].kind = "concept";
    },
  },
  {
    name: "unknown-relation-kind",
    expect: ["UNKNOWN_RELATION_KIND"],
    mutate(d) {
      d.relations.relations[0].kind = "causes";
    },
  },
  {
    name: "relation-without-evidence-refs",
    expect: ["RELATION_EVIDENCE_REQUIRED"],
    mutate(d) {
      delete d.relations.relations[0].evidenceRefs;
    },
  },
  {
    name: "relation-with-empty-evidence-refs",
    expect: ["RELATION_EVIDENCE_REQUIRED"],
    mutate(d) {
      d.relations.relations[0].evidenceRefs = [];
    },
  },
  {
    name: "relations-omitted-entirely",
    expect: ["RELATIONS_OMITTED"],
    mutate(d) {
      delete d.relations;
    },
  },
  {
    name: "relations-state-is-boolean-false",
    why: 'AC2: `false` must not stand in for "unknown"/"absent" — it is not a state word at all',
    expect: ["BOOLEAN_STATE_NOT_ALLOWED"],
    mutate(d) {
      d.relations.state = false;
    },
  },
  {
    name: "unknown-ledger-state-is-boolean-false",
    expect: ["BOOLEAN_STATE_NOT_ALLOWED"],
    mutate(d) {
      d.unknown.state = false;
    },
  },
  {
    name: "coverage-state-is-boolean-false",
    expect: ["BOOLEAN_STATE_NOT_ALLOWED"],
    mutate(d) {
      d.coverage.state = false;
    },
  },
  {
    name: "temporal-unknown-flag-instead-of-word",
    why: 'the classic "unknown reified as a boolean field" shape: {unknown:true} is not a substitute for the datePrecision word',
    expect: ["MISSING_FIELD"],
    mutate(d) {
      d.nodes[0].temporal = { unknown: true, at: null, timeSource: "unknown", reason: null };
    },
  },
  {
    name: "date-precision-is-boolean-false",
    why: 'AC2 in its narrowest form: `false` in the datePrecision slot must be refused as a NON-WORD, not read as "imprecise"',
    expect: ["BOOLEAN_STATE_NOT_ALLOWED"],
    mutate(d) {
      d.nodes[0].temporal.datePrecision = false;
    },
  },
  {
    name: "unevaluated-relations-carrying-rows",
    expect: ["RELATIONS_NOT_EVALUATED_NONEMPTY"],
    mutate(d) {
      d.relations.state = "missing";
      d.relations.reason = "no relation layer";
    },
  },
  {
    name: "unevaluated-relations-without-reason",
    expect: ["RELATION_REASON_REQUIRED"],
    mutate(d) {
      d.relations.state = "out-of-coverage";
      d.relations.relations = [];
      d.relations.reason = null;
    },
  },
  {
    name: "precision-inflation",
    why: "a day-only literal declared as millisecond precision invents knowledge (PEC-005 orders on this)",
    expect: ["PRECISION_MISMATCH"],
    mutate(d) {
      d.nodes[1].temporal.at = "2026-12-23";
      d.nodes[1].temporal.datePrecision = "millisecond";
    },
  },
  {
    name: "unknown-temporal-without-reason",
    expect: ["TEMPORAL_UNKNOWN_REASON_REQUIRED"],
    mutate(d) {
      d.nodes[2].temporal.reason = null;
    },
  },
  {
    name: "unknown-temporal-with-epoch-at",
    expect: ["PRECISION_MISMATCH"],
    mutate(d) {
      d.nodes[2].temporal.at = "1970-01-01T00:00:00.000Z";
    },
  },
  {
    name: "evidence-excerpt-hash-malformed",
    expect: ["EVIDENCE_EXCERPT_HASH_INVALID"],
    mutate(d) {
      d.relations.relations[0].evidenceRefs[0].excerptHash = "sha256:not-a-hash";
    },
  },
  {
    name: "evidence-locator-disagrees-with-its-fields",
    expect: ["EVIDENCE_LOCATOR_MISMATCH"],
    mutate(d) {
      d.relations.relations[0].evidenceRefs[0].locator = "task:some-other-task#section-finding@L1-L2";
    },
  },
  {
    name: "coverage-full-with-exclusions",
    expect: ["COVERAGE_FULL_WITH_EXCLUSIONS"],
    mutate(d) {
      d.coverage.excludedSources = ["judgments.json"];
    },
  },
  {
    name: "unknown-recorded-with-no-items",
    expect: ["UNKNOWN_ITEMS_REQUIRED"],
    mutate(d) {
      d.unknown = { state: "recorded", items: [], note: null };
    },
  },
  {
    name: "unknown-item-names-a-node-that-does-not-exist",
    expect: ["RELATION_ENDPOINT_DANGLING"],
    mutate(d) {
      d.unknown.items[0].affectedNodeIds = ["theme:theme-does-not-exist"];
    },
  },
  {
    name: "relation-endpoint-dangling",
    expect: ["RELATION_ENDPOINT_DANGLING"],
    mutate(d) {
      d.relations.relations[0].to = "theme:theme-that-was-never-ingested";
      d.relations.relations[0].id = `belongs_to:task:${REAL.taskId}->theme:theme-that-was-never-ingested`;
    },
  },
  {
    name: "relation-id-is-not-the-natural-key",
    expect: ["RELATION_ID_MISMATCH"],
    mutate(d) {
      d.relations.relations[0].id = "relation-1";
    },
  },
  {
    name: "duplicate-node-id",
    expect: ["DUPLICATE_NODE_ID"],
    mutate(d) {
      d.nodes.push(clone(d.nodes[0]));
    },
  },
  {
    name: "node-id-kind-prefix-mismatch",
    expect: ["NODE_ID_KIND_MISMATCH"],
    mutate(d) {
      d.nodes[0].id = "theme-without-a-kind-prefix";
    },
  },
  {
    name: "node-attr-required-missing",
    expect: ["NODE_ATTR_REQUIRED"],
    mutate(d) {
      delete d.nodes[1].attrs.status;
    },
  },
  {
    name: "unsupported-contract-version",
    expect: ["CONTRACT_VERSION_UNSUPPORTED"],
    mutate(d) {
      d.contractVersion = "quay-pec-graph/v2";
    },
  },
  {
    name: "empty-source-fingerprint",
    why: '"" must never stand in for "could not fingerprint" — `unfingerprinted:<reason>` is the spelling',
    expect: ["SOURCE_FINGERPRINT_INVALID"],
    mutate(d) {
      d.sourceFingerprint = "";
    },
  },
  {
    name: "created-at-without-milliseconds",
    expect: ["DATE_UNPARSEABLE"],
    mutate(d) {
      d.createdAt = "2026-12-28";
    },
  },
];

/**
 * Self-bite: mutate the KNOWN-GOOD document and predict the code. This is the "dry-run the
 * predicate against a known-bad sample on every green" half of 硬规则 2 — it proves the negative
 * arms above were not satisfied by a validator that simply rejects everything.
 */
const SELF_BITE_MUTATIONS = [
  { name: "drop-relations-key", expect: ["RELATIONS_OMITTED"], mutate: (d) => { delete d.relations; } },
  { name: "node-kind-invented", expect: ["UNKNOWN_NODE_KIND"], mutate: (d) => { d.nodes[0].kind = "narrative"; } },
  { name: "relation-kind-invented", expect: ["UNKNOWN_RELATION_KIND"], mutate: (d) => { d.relations.relations[0].kind = "explains"; } },
  { name: "evidence-type-invented", expect: ["UNKNOWN_EVIDENCE_TYPE"], mutate: (d) => { d.relations.relations[0].evidenceType = "verified"; } },
  { name: "state-as-false", expect: ["BOOLEAN_STATE_NOT_ALLOWED"], mutate: (d) => { d.relations.state = false; } },
  { name: "evidence-refs-emptied", expect: ["RELATION_EVIDENCE_REQUIRED"], mutate: (d) => { d.relations.relations[0].evidenceRefs = []; } },
  { name: "precision-inflated", expect: ["PRECISION_MISMATCH"], mutate: (d) => { d.nodes[1].temporal = { at: "2026-12-23", datePrecision: "second", timeSource: "declared", reason: null }; } },
  { name: "excerpt-hash-dropped", expect: ["MISSING_FIELD"], mutate: (d) => { delete d.relations.relations[0].evidenceRefs[0].excerptHash; } },
  { name: "unknown-flag-replaces-state", expect: ["UNKNOWN_UNKNOWN_STATE"], mutate: (d) => { d.unknown = { state: "somehow-unknown", items: [] }; } },
];

// ── markdown extraction ─────────────────────────────────────────────────────────────────────

/** Fenced ```json contract-sample:valid / ```json contract-sample:illegal:CODE[,CODE] blocks. */
function extractDocSamples(markdown) {
  const out = [];
  const re = /^```json\s+contract-sample:(valid|illegal:([A-Z0-9_,]+))\s*$([\s\S]*?)^```\s*$/gm;
  let m;
  while ((m = re.exec(markdown)) !== null) {
    out.push({
      kind: m[1] === "valid" ? "valid" : "illegal",
      expect: m[2] ? m[2].split(",").filter(Boolean) : [],
      json: m[3].trim(),
      line: markdown.slice(0, m.index).split("\n").length,
    });
  }
  return out;
}

/** Fenced ```text contract-consumer-symbols block → the identifiers PEC-003 may rely on. */
function extractConsumerSymbols(markdown) {
  const m = /^```text\s+contract-consumer-symbols\s*$([\s\S]*?)^```\s*$/m.exec(markdown);
  if (!m) return null;
  return m[1]
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

/** The error-code table under `## 错误码`: every `| \`CODE\` |` row. */
function extractDocErrorCodes(markdown) {
  const start = markdown.search(/^## .*错误码.*$/m);
  if (start === -1) return null;
  const rest = markdown.slice(start);
  const end = rest.search(/\n## /);
  const section = end === -1 ? rest : rest.slice(0, end);
  const codes = [];
  for (const line of section.split("\n")) {
    const m = /^\|\s*`([A-Z][A-Z0-9_]*)`\s*\|/.exec(line.trim());
    if (m) codes.push(m[1]);
  }
  return codes;
}

/** Every inline-code token in the doc (`…`), for enum-coverage checks. */
function inlineCodeTokens(markdown) {
  const tokens = new Set();
  const re = /`([^`\n]+)`/g;
  let m;
  while ((m = re.exec(markdown)) !== null) tokens.add(m[1].trim());
  return tokens;
}

// ── source scan helpers (position-based, 硬规则 2) ───────────────────────────────────────────

/** Strip `//` and block comments while respecting string/template literals. A mention in a
 *  comment is not a declaration. */
export function stripComments(text) {
  let out = "";
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < text.length) { out += next; i += 2; continue; }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") { out += " "; i += 1; }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) { out += text[i] === "\n" ? "\n" : " "; i += 1; }
      out += "  ";
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; out += ch; i += 1; continue; }
    out += ch;
    i += 1;
  }
  return out;
}

function walkSources(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git" || entry.name === "vendor") continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSources(p, out);
    else if (/\.(ts|js|mjs)$/.test(entry.name)) out.push(p);
  }
  return out;
}

/**
 * The scanned universe: the production surfaces that could carry a SECOND copy of the graph
 * vocabulary. `plugin/test` is deliberately absent — a test that ASSERTS the vocabulary is the
 * judge, not a definition.
 */
const SCAN_ROOTS = ["packages/quay/src", "packages/quay-native/src", "packages/quay-github/src", "plugin/scripts", "scripts/analysis"];

const GRAPH_FIELD_MARKERS = ["evidenceRefs", "evidenceType", "datePrecision", "contractVersion", "sourceFingerprint"];

/** The ONE declaring home of the shared evidence-type vocabulary. `mechanical | model | proposed`
 *  answers a question BOTH contracts ask (how did this edge / this item's payload come to be
 *  asserted?), and neither contract may own the other's module — PEC's side must not reach into
 *  domain-history, and the domain side is forbidden from reaching a PEC product/integration module
 *  (its own criterion re-checks that direction). So the vocabulary lives in a neutral `semantic/`
 *  leaf and both sides import + re-export it. */
const EVIDENCE_TYPES_HOME_REL = "packages/quay/src/semantic/evidence-types.ts";

/** `name → the ONE file allowed to DECLARE it`. An ownership table, not an exclusion list: every
 *  other declaring position is a finding, so a duplicate re-introduced inside an "allowed" file
 *  (e.g. `EVIDENCE_TYPES` spelled again in the graph contract instead of imported) is still caught —
 *  which a blanket "skip this file" exclusion could never see. */
const VOCABULARY_OWNERS = Object.freeze({
  GRAPH_NODE_KINDS: CONTRACT_REL,
  GRAPH_RELATION_KINDS: CONTRACT_REL,
  EVIDENCE_TYPES: EVIDENCE_TYPES_HOME_REL,
  RELATION_STATES: CONTRACT_REL,
  GRAPH_CONTRACT_VERSION: CONTRACT_REL,
});
const REDEFINED_CONST_NAMES = Object.keys(VOCABULARY_OWNERS);
const EVIDENCE_TYPE_LITERAL_RE = /=\s*\[\s*"mechanical"\s*,\s*"model"\s*,\s*"proposed"\s*\]/g;

/** Every source file in the scanned production universe. */
function codeFiles(repoRoot) {
  return SCAN_ROOTS.flatMap((rel) => walkSources(path.join(repoRoot, rel)));
}

/** Comments blanked, strings kept (`stripComments`' contract). `null` ⇒ unreadable, never clean. */
function readStripped(file) {
  try { return stripComments(fs.readFileSync(file, "utf8")); } catch { return null; }
}

/** Does `index` sit INSIDE a string literal? `stripComments` blanks comments but deliberately keeps
 *  strings, so "is this a mention or a definition?" still needs an answer: a doc string quoting
 *  `= ["mechanical","model","proposed"]` is prose in a carrier, not a second declaration. */
function isInsideString(code, index) {
  let quote = null;
  for (let i = 0; i < index; i += 1) {
    const ch = code[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
  }
  return quote !== null;
}

/** Index of the `}` matching the `{` at `open` (string-aware), or -1. The old non-greedy
 *  `([\s\S]*?)\}` stopped at the FIRST close brace, so any nested object type truncated the body it
 *  was judging — the judge then read fields that were not the type's own. */
function matchBrace(code, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < code.length; i += 1) {
    const ch = code[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}

/** The DIRECT members of a type body — `{name, type}` for every identifier followed by `:` at
 *  brace/paren/bracket depth 0. Position is the whole point here — `contract: { evidenceTypes:
 *  string[] }` is metadata ABOUT the vocabulary and `evidenceTypes` is a different name than
 *  `evidenceType`; a substring `includes` over the whole body counted both, which is how a
 *  `CapabilityDocument` carrying `contractVersion` plus a nested `evidenceTypes` list was once
 *  reported as a graph redefinition. */
function topLevelFields(body) {
  const fields = [];
  let depth = 0;
  let quote = null;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") { depth += 1; continue; }
    if (ch === ")" || ch === "]" || ch === "}") { depth = Math.max(0, depth - 1); continue; }
    if (depth !== 0 || !/[A-Za-z_$]/.test(ch)) continue;
    const m = /^[A-Za-z_$][\w$]*/.exec(body.slice(i));
    if (m === null) continue;
    const after = body.slice(i + m[0].length);
    if (/^\s*\??\s*:/.test(after)) {
      const typeText = /^\s*\??\s*:\s*([^;,\n]*)/.exec(after);
      fields.push({ name: m[0], type: typeText === null ? "" : typeText[1] });
    }
    i += m[0].length - 1;
  }
  return fields;
}

/** The local names a file binds to the graph contract module. A member whose type is expressed
 *  THROUGH one of these CARRIES a reading of the contract (`contractVersion: typeof
 *  G.GRAPH_CONTRACT_VERSION`, `relations: G.RelationReading`) instead of re-spelling its shape —
 *  the difference between a consumer and a second definition, which a bare field-name match cannot
 *  see. */
function contractReferences(code) {
  const refs = new Set();
  const importRe = /import\s+(?:type\s+)?(?:([\w$]+)\s*,\s*)?(?:\*\s+as\s+([\w$]+)|\{([^}]*)\})\s+from\s+["'][^"']*graph-contract\.ts["']/g;
  for (const m of code.matchAll(importRe)) {
    if (m[1]) refs.add(m[1]);
    if (m[2]) refs.add(m[2]);
    for (const spec of (m[3] ?? "").split(",")) {
      const name = spec.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop().trim();
      if (name) refs.add(name);
    }
  }
  return refs;
}

/** Every `interface X {…}` / `type X = {…}` body in `code`, brace-matched. */
function typeBodies(code) {
  const out = [];
  const re = /(?:^|\n)[ \t]*(?:export\s+)?(?:declare\s+)?(?:interface|type)\s+([A-Za-z0-9_$]+)[^\n;]*?\{/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const open = m.index + m[0].length - 1;
    const close = matchBrace(code, open);
    if (close === -1) continue;
    out.push({ name: m[1], body: code.slice(open + 1, close) });
  }
  return out;
}

/**
 * Every DECLARED position of the graph vocabulary in the production tree — the raw half of the
 * ownership rule. `findFieldRedefinitions` reports positions that DISAGREE with
 * `VOCABULARY_OWNERS`; this reports them all, so a caller can assert the one-home CARDINALITY
 * directly (a name declared in zero files is as broken as one declared twice, and the two failures
 * must not share an output).
 */
export function findVocabularyDeclarations(repoRoot) {
  const declarations = [];
  for (const file of codeFiles(repoRoot)) {
    const code = readStripped(file);
    if (code === null) continue;
    const rel = path.relative(repoRoot, file);
    for (const name of REDEFINED_CONST_NAMES) {
      const re = new RegExp(`\\b(?:const|let|var)\\s+${name}\\b`, "g");
      for (const m of code.matchAll(re)) {
        declarations.push({ name, file: rel, line: code.slice(0, m.index).split("\n").length });
      }
    }
  }
  return declarations;
}

/**
 * Does any module redeclare the graph's fields/vocabulary OUTSIDE its one home? This is the
 * mechanical half of AC4 ("PEC-003's store must not redefine the graph fields"): a second copy of
 * the vocabulary is the drift, wherever it lives. Judged by POSITION at code positions — comments
 * blanked, string contents recognised, declarations matched as declarations, type members matched at
 * their own depth — and never by a bare name match; `plugin/scripts/routine-driver-consistency.ts`
 * has an unrelated local `type UnknownRecord = Record<string, unknown>` that a name-only scan would
 * wrongly flag.
 *
 * `exclude` names files that ASSERT the vocabulary rather than define it. This checker restates
 * `["mechanical","model","proposed"]` as the AC's expected set; that is the judge, not a second
 * definition, and the exclusion is this one exact path. It does NOT excuse the domain-history
 * module: a real declaration there is a real finding.
 */
export function findFieldRedefinitions(repoRoot, exclude = []) {
  const contractPath = path.resolve(repoRoot, CONTRACT_REL);
  const excluded = new Set([contractPath, ...exclude.map((p) => path.resolve(repoRoot, p))]);
  const findings = [];
  for (const file of codeFiles(repoRoot)) {
    if (excluded.has(path.resolve(file))) continue;
    const code = readStripped(file);
    if (code === null) continue;
    const rel = path.relative(repoRoot, file);

    // (1) a vocabulary name DECLARED somewhere other than its home.
    for (const name of REDEFINED_CONST_NAMES) {
      if (VOCABULARY_OWNERS[name] === rel) continue;
      if (new RegExp(`\\b(?:const|let|var)\\s+${name}\\b`).test(code)) {
        findings.push({ file: rel, kind: "const-redeclaration", detail: name });
      }
    }

    // (2) the three-word vocabulary spelled as an ASSIGNED VALUE anywhere but its home.
    if (rel !== EVIDENCE_TYPES_HOME_REL) {
      for (const m of code.matchAll(EVIDENCE_TYPE_LITERAL_RE)) {
        if (isInsideString(code, m.index)) continue;
        findings.push({ file: rel, kind: "evidence-type-literal", detail: '"mechanical","model","proposed"' });
        break;
      }
    }

    // (3) a type that takes ≥2 graph fields as its OWN members AND spells those members' types
    //     locally. A consumer carrying the contract's readings (`contractVersion: typeof
    //     G.GRAPH_CONTRACT_VERSION`, `relations: G.RelationReading`) is not a second definition.
    const refs = contractReferences(code);
    for (const { name, body } of typeBodies(code)) {
      const hits = topLevelFields(body)
        .filter((field) => GRAPH_FIELD_MARKERS.includes(field.name))
        .filter((field) => ![...refs].some((ref) => new RegExp(`\\b${ref.replace(/\$/g, "\\$")}\\b`).test(field.type)))
        .map((field) => field.name);
      if (hits.length >= 2) {
        findings.push({ file: rel, kind: "field-shape-redeclaration", detail: `${name} {${hits.join(",")}}` });
      }
    }
  }
  return findings;
}

// ── arms ────────────────────────────────────────────────────────────────────────────────────

function codesOf(result) {
  return result.ok ? [] : result.issues.map((issue) => issue.code);
}

function arm(name, fn) {
  const started = Date.now();
  try {
    const ran = fn();
    return { name, state: ran.state, detail: ran.detail, blocking: ran.blocking, ms: Date.now() - started };
  } catch (err) {
    return { name, state: STATE.FAIL, detail: `arm threw: ${(err && err.stack) || err}`, ms: Date.now() - started };
  }
}

/**
 * The AC1-named document fields. AC1 is written in prose ("契约含 contractVersion、typed nodes、…");
 * this is the machine form of the same claim, and it is checked by LOAD-BEARING, not by presence in
 * an object: deleting each one from the golden document must make the validator refuse it. A field
 * the validator would happily accept a document without is decoration, not contract.
 */
const AC1_DOCUMENT_FIELDS = [
  "contractVersion",
  "graphId",
  "workspaceScope",
  "createdAt",
  "sourceFingerprint",
  "coverage",
  "unknown",
  "nodes",
  "relations",
];

function armContractSurface() {
  const described = G.describeContract();
  const problems = [];

  if (typeof G.GRAPH_CONTRACT_VERSION !== "string" || G.GRAPH_CONTRACT_VERSION === "") problems.push("contractVersion is not a non-empty string");
  for (const key of ["contractVersion", "nodeKinds", "relationKinds", "evidenceTypes", "datePrecisions", "errorCodes"]) {
    if (!(key in described)) problems.push(`describeContract() does not expose "${key}"`);
  }
  for (const fnName of ["validateGraphDocument", "parseGraphDocument", "createGraphDocument", "validateGraphNode", "validateGraphRelation"]) {
    if (typeof G[fnName] !== "function") problems.push(`${fnName} is not exported`);
  }

  // (1) Every AC1-named document field must be load-bearing.
  for (const field of AC1_DOCUMENT_FIELDS) {
    const doc = goldenDocument();
    delete doc[field];
    if (G.validateGraphDocument(doc).ok) problems.push(`removing "${field}" was accepted — the field is not load-bearing`);
  }

  // (2) `datePrecision` must be load-bearing in BOTH carriers (a node's temporal, a relation).
  const noPrecision = goldenDocument();
  delete noPrecision.nodes[0].temporal.datePrecision;
  if (G.validateGraphDocument(noPrecision).ok) problems.push('removing nodes[0].temporal.datePrecision was accepted');
  const noRelationPrecision = goldenDocument();
  delete noRelationPrecision.relations.relations[0].datePrecision;
  if (G.validateGraphDocument(noRelationPrecision).ok) problems.push("removing relations[0].datePrecision was accepted");

  // (3) `evidenceType` accepts exactly the three AC1 words and nothing else.
  if (JSON.stringify([...G.EVIDENCE_TYPES]) !== JSON.stringify(["mechanical", "model", "proposed"])) {
    problems.push(`EVIDENCE_TYPES is ${JSON.stringify([...G.EVIDENCE_TYPES])}`);
  }
  for (const word of G.EVIDENCE_TYPES) {
    const doc = goldenDocument();
    doc.relations.relations[0].evidenceType = word;
    if (!G.validateGraphDocument(doc).ok) problems.push(`evidenceType "${word}" was rejected`);
  }
  const invented = goldenDocument();
  invented.relations.relations[0].evidenceType = "verified";
  if (G.validateGraphDocument(invented).ok) problems.push('evidenceType "verified" was accepted');

  // (4) typed nodes/relations: the closed sets must cover the AC1 minimums.
  for (const kind of ["task", "commit", "session", "report-section", "theme", "goal", "claim", "residual"]) {
    if (!G.GRAPH_NODE_KINDS.includes(kind)) problems.push(`node kind "${kind}" missing`);
  }
  for (const kind of ["derived_from", "evidenced_by", "belongs_to", "relates_to", "supersedes", "blocks"]) {
    if (!G.GRAPH_RELATION_KINDS.includes(kind)) problems.push(`relation kind "${kind}" missing`);
  }

  // (5) The four relation-reading constructors are the ONLY legal way to say "none", and they must
  //     be four DISTINCT states (硬规则 3: an enum, not a bool).
  const constructors = {
    evaluated: G.evaluatedZeroRelations(),
    missing: G.missingRelations("x"),
    unknown: G.unknownRelations("x"),
    "out-of-coverage": G.outOfCoverageRelations("x"),
  };
  const states = new Set();
  for (const [expected, reading] of Object.entries(constructors)) {
    if (reading.state !== expected) problems.push(`constructor for "${expected}" produced state "${reading.state}"`);
    states.add(reading.state);
  }
  if (states.size !== G.RELATION_STATES.length) {
    problems.push(`relation states are not distinct: ${[...states].join("|")} vs ${G.RELATION_STATES.join("|")}`);
  }

  return problems.length === 0
    ? { state: STATE.PASS, detail: `version=${G.GRAPH_CONTRACT_VERSION} loadBearingFields=${AC1_DOCUMENT_FIELDS.length} nodeKinds=${G.GRAPH_NODE_KINDS.length} relationKinds=${G.GRAPH_RELATION_KINDS.length} evidenceTypes=${G.EVIDENCE_TYPES.join("|")} relationStates=${G.RELATION_STATES.join("|")}` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armGoldenValid() {
  const problems = [];
  for (const fixture of VALID_FIXTURES) {
    const result = G.validateGraphDocument(fixture.doc);
    if (!result.ok) {
      problems.push(`${fixture.name}: ${result.issues.map((i) => `${i.code}@${i.path}`).join(", ")}`);
    }
  }
  // The four-valued verdict helper, exercised directly: `false` must not resolve to a verdict.
  const falseReading = G.verdictOf(false);
  const absentReading = G.verdictOf("absent");
  if (falseReading.value !== null || falseReading.rejectedBoolean !== true) problems.push('verdictOf(false) must be rejected, not coerced to "absent"');
  if (absentReading.value !== "absent") problems.push('verdictOf("absent") must be "absent"');
  if (G.verdictOf("unknown").value !== "unknown") problems.push('verdictOf("unknown") must be "unknown"');

  return problems.length === 0
    ? { state: STATE.PASS, detail: `valid fixtures=${VALID_FIXTURES.length} (${VALID_FIXTURES.map((f) => f.name).join(", ")})` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armPlantumlZeroRelations() {
  const explicit = VALID_FIXTURES.find((f) => f.name === "plantuml-zero-relations-explicit");
  const omitted = VALID_FIXTURES.find((f) => f.name === "plantuml-declared-relations-omitted");
  if (!explicit || !omitted) return { state: STATE.FAIL, detail: "the two zero/missing relation fixtures are absent" };
  const problems = [];

  // 1. The explicit zero is a real, validating document whose `relations` array is EMPTY and whose
  //    state says the question WAS judged. That is the only legal spelling of "0 relations".
  const explicitResult = G.validateGraphDocument(explicit.doc);
  if (!explicitResult.ok) {
    problems.push(`explicit-zero fixture does not validate: ${codesOf(explicitResult).join(",")}`);
  } else if (explicitResult.document.relations.state !== "evaluated" || explicitResult.document.relations.relations.length !== 0) {
    problems.push(`explicit-zero fixture is not {state:"evaluated", relations:[]}`);
  }

  // 2. The omitted-layer reading is a DIFFERENT state, and it is not silently `evaluated`.
  const missingResult = G.validateGraphDocument(omitted.doc);
  if (!missingResult.ok) {
    problems.push(`missing-layer fixture does not validate: ${codesOf(missingResult).join(",")}`);
  } else if (missingResult.document.relations.state !== "missing") {
    problems.push(`missing-layer fixture state is "${missingResult.document.relations.state}", expected "missing"`);
  }

  // 3. The two readings must be distinguishable — this is the whole point of AC3.
  if (explicit.doc.relations.state === omitted.doc.relations.state) {
    problems.push('"0 relations" and "no relation layer" collapse to the same state');
  }

  // 4. Deleting the relations key entirely is REFUSED (omission cannot mean zero).
  const stripped = clone(explicit.doc);
  delete stripped.relations;
  const strippedCodes = codesOf(G.validateGraphDocument(stripped));
  if (!strippedCodes.includes("RELATIONS_OMITTED")) {
    problems.push(`omitting relations produced ${strippedCodes.join(",") || "no issues"}, expected RELATIONS_OMITTED`);
  }

  return problems.length === 0
    ? { state: STATE.PASS, detail: `explicit-zero=${explicit.doc.relations.state}/${explicit.doc.relations.relations.length} declared-layer=${omitted.doc.relations.state} omission⇒RELATIONS_OMITTED` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armNegativeArms() {
  const problems = [];
  for (const fixture of ILLEGAL_FIXTURES) {
    const doc = goldenDocument();
    fixture.mutate(doc);
    const result = G.validateGraphDocument(doc);
    const codes = codesOf(result);
    if (result.ok) {
      problems.push(`${fixture.name}: ACCEPTED (expected ${fixture.expect.join("+")})`);
      continue;
    }
    // Every predicted code must appear. Extra codes are tolerated (an illegal document may break
    // more than one rule) but a MISSING prediction is a predicate that did not fire.
    const missing = fixture.expect.filter((code) => !codes.includes(code));
    if (missing.length > 0) {
      problems.push(`${fixture.name}: expected ${missing.join("+")} but got ${codes.join(",")}`);
    }
  }
  return problems.length === 0
    ? { state: STATE.PASS, detail: `illegal fixtures=${ILLEGAL_FIXTURES.length} all refused with the predicted code` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armSelfBite() {
  const problems = [];
  for (const mutation of SELF_BITE_MUTATIONS) {
    const doc = goldenDocument();
    mutation.mutate(doc);
    const codes = codesOf(G.validateGraphDocument(doc));
    const bit = mutation.expect.some((code) => codes.includes(code));
    if (!bit) problems.push(`${mutation.name}: did not bite (expected ${mutation.expect.join("+")}, got ${codes.join(",") || "nothing"})`);
  }
  // And the unmutated golden must stay green, or "it bit" would be meaningless.
  const clean = G.validateGraphDocument(goldenDocument());
  if (!clean.ok) problems.push(`the unmutated golden document is already red: ${codesOf(clean).join(",")}`);

  return problems.length === 0
    ? { state: STATE.PASS, detail: `mutations=${SELF_BITE_MUTATIONS.length} all bit; unmutated golden green` }
    : { state: STATE.FAIL, detail: `negative-control-arm-not-biting: ${problems.join("; ")}` };
}

function armDocConsistency(docPath) {
  let markdown;
  try {
    markdown = fs.readFileSync(docPath, "utf8");
  } catch (err) {
    return { state: STATE.NOT_EVALUATED, detail: `cannot read ${path.relative(REPO_ROOT, docPath)}: ${(err && err.message) || err}` };
  }
  const problems = [];
  const described = G.describeContract();

  // 1. Every enum member must appear in the doc as an inline-code token. A new enum value that the
  //    doc never mentions is a contract change nobody documented.
  const tokens = inlineCodeTokens(markdown);
  const enumGroups = {
    nodeKinds: described.nodeKinds,
    relationKinds: described.relationKinds,
    evidenceTypes: described.evidenceTypes,
    evidenceKinds: described.evidenceKinds,
    datePrecisions: described.datePrecisions,
    timeSources: described.timeSources,
    relationStates: described.relationStates,
    coverageStates: described.coverageStates,
    unknownStates: described.unknownStates,
    verdicts: described.verdicts,
  };
  for (const [group, values] of Object.entries(enumGroups)) {
    for (const value of values) {
      if (!tokens.has(value)) problems.push(`enum ${group}: "${value}" is never mentioned in the doc`);
    }
  }

  // 2. Error codes: BOTH directions (module→doc and doc→module).
  const docCodes = extractDocErrorCodes(markdown);
  if (docCodes === null) {
    problems.push("no `## 错误码` section with a `| \\`CODE\\` |` table");
  } else {
    const docSet = new Set(docCodes);
    for (const code of G.CONTRACT_ERROR_CODES) {
      if (!docSet.has(code)) problems.push(`error code "${code}" is not in the doc table`);
    }
    for (const code of docSet) {
      if (!G.CONTRACT_ERROR_CODES.includes(code)) problems.push(`doc table documents "${code}", which the validator does not emit`);
    }
  }

  // 3. The doc's own fenced samples, run through the REAL validator.
  const samples = extractDocSamples(markdown);
  if (samples.length < 4) problems.push(`expected at least 4 contract-sample blocks, found ${samples.length}`);
  let validated = 0;
  let refused = 0;
  for (const sample of samples) {
    const result = G.parseGraphDocument(sample.json);
    if (sample.kind === "valid") {
      if (!result.ok) problems.push(`doc:${sample.line} valid sample is rejected: ${codesOf(result).join(",")}`);
      else validated += 1;
    } else {
      if (result.ok) {
        problems.push(`doc:${sample.line} illegal sample was ACCEPTED (expected ${sample.expect.join("+")})`);
        continue;
      }
      const codes = codesOf(result);
      const missing = sample.expect.filter((code) => !codes.includes(code));
      if (missing.length > 0) problems.push(`doc:${sample.line} expected ${missing.join("+")} but got ${codes.join(",")}`);
      else refused += 1;
    }
  }

  // 4. The consumer-symbol block must name symbols the module actually exports.
  const symbols = extractConsumerSymbols(markdown);
  if (symbols === null) {
    problems.push("no ```text contract-consumer-symbols block");
  } else if (symbols.length === 0) {
    problems.push("the contract-consumer-symbols block is empty");
  } else {
    for (const symbol of symbols) {
      if (!(symbol in G)) problems.push(`consumer symbol "${symbol}" is not exported by the contract module`);
    }
  }

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `samples ok=${validated} refused=${refused} · enums covered=${Object.values(enumGroups).flat().length} · errorCodes bothDirections=${G.CONTRACT_ERROR_CODES.length} · consumerSymbols=${symbols.length}`,
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armConsumerPec003() {
  const problems = [];

  // (a) What PEC-003 needs must be REACHABLE from this module: the builders + validators +
  //     vocabulary, as runtime values (a type-only export cannot be proved from JS, so the
  //     consumer relies on guards and tables that exist at runtime).
  const runtimeSurface = [
    "GRAPH_CONTRACT_VERSION",
    "GRAPH_NODE_KINDS",
    "GRAPH_RELATION_KINDS",
    "EVIDENCE_TYPES",
    "DATE_PRECISIONS",
    "RELATION_STATES",
    "NODE_ATTR_REQUIREMENTS",
    "EVIDENCE_LOCATOR_SPECS",
    "validateGraphDocument",
    "parseGraphDocument",
    "createGraphDocument",
    "validateGraphNode",
    "validateGraphRelation",
    "validateEvidenceRef",
    "evaluatedZeroRelations",
    "missingRelations",
    "unknownRelations",
    "outOfCoverageRelations",
    "relationAssertionLevel",
    "locatorFor",
    "precisionOfDateLiteral",
    "verdictOf",
  ];
  for (const symbol of runtimeSurface) {
    if (!(symbol in G)) problems.push(`missing runtime export "${symbol}"`);
  }

  // (b) Persistence round-trip: PEC-003 writes a document and reads it back. Serialize → parse →
  //     validate must preserve the graph identity, the node count and the relation reading.
  const original = goldenDocument();
  const roundTrip = G.parseGraphDocument(JSON.stringify(original));
  if (!roundTrip.ok) {
    problems.push(`round-trip rejected the document: ${codesOf(roundTrip).join(",")}`);
  } else {
    const d = roundTrip.document;
    if (d.graphId !== original.graphId) problems.push("round-trip lost graphId");
    if (d.contractVersion !== original.contractVersion) problems.push("round-trip lost contractVersion");
    if (d.nodes.length !== original.nodes.length) problems.push("round-trip lost nodes");
    if (d.relations.state !== original.relations.state) problems.push("round-trip lost relations.state");
    if (d.relations.relations.length !== original.relations.relations.length) problems.push("round-trip lost relations");
    if (JSON.stringify(d.relations.relations[0].evidenceRefs) !== JSON.stringify(original.relations.relations[0].evidenceRefs)) {
      problems.push("round-trip lost the evidence refs");
    }
    // A document built through createGraphDocument must be stamped with the contract version —
    // the consumer never spells the version itself.
    const { contractVersion: _omit, ...input } = original;
    const built = G.createGraphDocument(input);
    if (!built.ok) problems.push(`createGraphDocument rejected the input: ${codesOf(built).join(",")}`);
    else if (built.document.contractVersion !== G.GRAPH_CONTRACT_VERSION) problems.push("createGraphDocument did not stamp contractVersion");
  }

  // (c) No module re-declares the graph fields. This is the enforceable half of "PEC-003's store
  //     only depends on this contract" — it is checkable NOW, before that store exists, and it
  //     keeps biting after it lands.
  const redefinitions = findFieldRedefinitions(REPO_ROOT, ["scripts/analysis/pec-002-graph-contract.mjs"]);
  for (const finding of redefinitions) problems.push(`redefinition: ${finding.file} (${finding.kind}: ${finding.detail})`);

  const storeRel = "packages/quay/src/semantic/graph/graph-store.ts";
  const storeExists = fs.existsSync(path.join(REPO_ROOT, storeRel));
  let storeNote = "graph-store.ts not present yet (PEC-003 todo) — no-redefinition guard covers this arm";
  if (storeExists) {
    const storeCode = stripComments(fs.readFileSync(path.join(REPO_ROOT, storeRel), "utf8"));
    if (!/from\s+["'][^"']*graph-contract\.ts["']/.test(storeCode)) {
      problems.push(`${storeRel} exists but does not import from graph-contract.ts`);
    } else {
      storeNote = `graph-store.ts imports graph-contract.ts`;
    }
  }

  return problems.length === 0
    ? { state: STATE.PASS, detail: `runtimeExports=${runtimeSurface.length} roundTrip=ok redefinitions=0 · ${storeNote}` }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armLiveSample(reportPath, allowMissing) {
  let raw;
  try {
    raw = fs.readFileSync(reportPath, "utf8");
  } catch (err) {
    const detail = `cannot read ${reportPath}: ${(err && err.message) || err}`;
    return allowMissing
      ? { state: STATE.NOT_EVALUATED, detail: `${detail} (excused by --allow-missing-live-sample)`, blocking: false }
      : { state: STATE.NOT_EVALUATED, detail, blocking: true };
  }
  let report;
  try {
    report = JSON.parse(raw);
  } catch (err) {
    return { state: STATE.FAIL, detail: `${reportPath} is not JSON: ${(err && err.message) || err}` };
  }
  const problems = [];

  // The provenance every fixture claims: these are the numbers the fixture was derived from. If the
  // report is re-generated with a different shape, this goes red instead of the fixture silently
  // describing a file that no longer exists.
  const counts = {
    themes: Array.isArray(report.themes) ? report.themes.length : null,
    developments: Array.isArray(report.developments) ? report.developments.length : null,
    taskSemantics: Array.isArray(report.taskSemantics) ? report.taskSemantics.length : null,
    openItems: Array.isArray(report.openItems) ? report.openItems.length : null,
  };
  for (const [key, expected] of Object.entries(REAL.counts)) {
    if (counts[key] !== expected) problems.push(`count ${key}: fixture says ${expected}, report has ${counts[key]}`);
  }

  // THE DEFECT THIS CONTRACT EXISTS FOR: the real report has NO `relations` key. If a future
  // report grows one, the fixture's "declared layer omitted" reading must be revisited.
  const hasRelations = Object.prototype.hasOwnProperty.call(report, "relations");
  if (hasRelations) problems.push("the report now HAS a relations key — the omitted-layer fixture is stale");

  // The real theme/task/evidence values the typed-relations fixture cites must still be in place.
  const theme = Array.isArray(report.themes) ? report.themes[0] : null;
  if (!theme || theme.id !== REAL.themeId) problems.push(`themes[0].id is ${theme && theme.id}, fixture cites ${REAL.themeId}`);
  if (theme && theme.key !== REAL.themeKey) problems.push(`themes[0].key drifted from ${REAL.themeKey}`);
  const development = Array.isArray(report.developments) ? report.developments[0] : null;
  if (!development || development.at !== REAL.devAt) problems.push(`developments[0].at is ${development && development.at}, fixture cites ${REAL.devAt}`);
  const evidence = development && Array.isArray(development.evidence) ? development.evidence[0] : null;
  if (!evidence || evidence.excerptHash !== REAL.evidence.excerptHash) {
    problems.push(`developments[0].evidence[0].excerptHash drifted from the cited real hash`);
  }
  const sem = Array.isArray(report.taskSemantics) ? report.taskSemantics[0] : null;
  if (!sem || sem.timeSource !== "status-event") problems.push(`taskSemantics[0].timeSource is ${sem && sem.timeSource}, fixture assumes "status-event"`);

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `report=${path.basename(path.dirname(reportPath))} themes=${counts.themes} developments=${counts.developments} taskSemantics=${counts.taskSemantics} openItems=${counts.openItems} relationsKey=ABSENT (the omission AC3 is about)`,
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

// ── runner ───────────────────────────────────────────────────────────────────────────────────

function run(options) {
  const docPath = path.resolve(options.docPath ?? path.join(REPO_ROOT, DOC_REL));
  const reportPath = path.resolve(options.plantumlReport ?? DEFAULT_PLANTUML_REPORT);

  const arms = [
    arm("contract-surface", armContractSurface),
    arm("golden-valid", armGoldenValid),
    arm("negative-arms", armNegativeArms),
    arm("self-bite", armSelfBite),
    arm("plantuml-zero-relations", armPlantumlZeroRelations),
    arm("doc-consistency", () => armDocConsistency(docPath)),
    arm("consumer-pec003", armConsumerPec003),
    arm("live-sample", () => armLiveSample(reportPath, options.allowMissingLiveSample === true)),
  ];

  const failing = arms.filter((a) => a.state === STATE.FAIL);
  const notEvaluated = arms.filter((a) => a.state === STATE.NOT_EVALUATED);
  const blockingNotEvaluated = notEvaluated.filter((a) => a.blocking !== false);

  let verdict;
  let exitCode;
  if (failing.length > 0) {
    verdict = "fail";
    exitCode = 1;
  } else if (blockingNotEvaluated.length > 0) {
    verdict = "not-evaluated";
    exitCode = 3;
  } else {
    verdict = "pass";
    exitCode = 0;
  }

  return {
    verdict,
    exitCode,
    arms,
    readings: {
      repoRoot: REPO_ROOT,
      doc: path.relative(REPO_ROOT, docPath),
      contract: CONTRACT_REL,
      plantumlReport: reportPath,
      contractVersion: G.GRAPH_CONTRACT_VERSION,
      nodeKinds: [...G.GRAPH_NODE_KINDS],
      relationKinds: [...G.GRAPH_RELATION_KINDS],
      evidenceTypes: [...G.EVIDENCE_TYPES],
      relationStates: [...G.RELATION_STATES],
      errorCodes: G.CONTRACT_ERROR_CODES.length,
      validFixtures: VALID_FIXTURES.length,
      illegalFixtures: ILLEGAL_FIXTURES.length,
      selfBiteMutations: SELF_BITE_MUTATIONS.length,
      notEvaluated: notEvaluated.map((a) => a.name),
    },
  };
}

function render(result) {
  const lines = [];
  lines.push(`pec-002 graph contract · repo=${result.readings.repoRoot}`);
  lines.push(`  doc=${result.readings.doc}`);
  for (const a of result.arms) {
    const mark = a.state === STATE.PASS ? "pass" : a.state === STATE.FAIL ? "FAIL" : "not-evaluated";
    lines.push(`  [${mark}] ${a.name} — ${a.detail}`);
  }
  lines.push(`verdict: ${result.verdict} (exit ${result.exitCode})`);
  return lines.join("\n");
}

function parseArgs(argv) {
  const options = { check: false, json: false, negativeControl: false, allowMissingLiveSample: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") options.check = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--negative-control") options.negativeControl = true;
    else if (arg === "--allow-missing-live-sample") options.allowMissingLiveSample = true;
    else if (arg === "--doc") options.docPath = argv[++i];
    else if (arg === "--plantuml-report") options.plantumlReport = argv[++i];
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`pec-002-graph-contract: ${(err && err.message) || err}`);
    process.exit(2);
  }
  if (options.help) {
    console.log("usage: pec-002-graph-contract.mjs [--check] [--json] [--negative-control] [--doc <path>] [--plantuml-report <path>] [--allow-missing-live-sample]");
    process.exit(0);
  }

  if (options.negativeControl) {
    // Only the mutations: exit 0 iff every one of them turned the document red with its code.
    const bite = arm("self-bite", armSelfBite);
    console.log(`negative-control: ${bite.state === STATE.PASS ? "PASS" : "FAIL"} — ${bite.detail}`);
    process.exit(bite.state === STATE.PASS ? 0 : 1);
  }

  const result = run(options);
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else console.log(render(result));
  process.exit(result.exitCode);
}

// Only run the CLI when this file IS the entry point: the unit test
// (`plugin/test/pec-graph-contract.test.mjs`) imports the fixtures from here, and an unguarded
// `main()` would call `process.exit` inside the test process.
const invokedDirectly =
  typeof process.argv[1] === "string" && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) main();

export { run, render, main };
