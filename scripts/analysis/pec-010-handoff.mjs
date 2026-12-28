#!/usr/bin/env node
// pec-010-handoff.mjs — PEC-010: the EXECUTABLE proof that the Quay→ClaudeCodeUI cockpit handoff
// contract (`packages/quay/src/semantic/graph/cockpit-contract.ts`) is real, that it REFUSES the receipts
// it claims to refuse, and that its doc (`docs/references/pec-cockpit-handoff.md`) has not drifted
// from it.
//
// ── WHY A CHECKER AND NOT A DOCUMENT ───────────────────────────────────────────────────────────
// The handoff's load-bearing claim is negative: "Fast Track all-green (tasks done, six gates green,
// a fixture/mock test passing) is NOT evidence that the deployed entrypoint or the submit port is
// wired." A markdown sentence saying that is satisfied by every implementation that never checks
// it — and the 2026-12-28 peer review found exactly that shape in the consumer
// (`evolutionRoute()` had no call site; production submit threw `draft submit port is not wired`;
// CPV1-10 was a fixture harness). So the claims live in three places that re-read each other:
//
//   1. the runtime contract (the only real judge of a receipt),
//   2. the doc — its fenced `cockpit-handoff-facts` block is PARSED and compared to the module,
//      and every contract/refusal/wiring token in the doc must exist in the module,
//   3. the arms below, including a NEGATIVE CONTROL that builds the "everything green, nothing
//      wired" receipt and asserts the checker does not return pass for it.
//
// ── ARMS ──────────────────────────────────────────────────────────────────────────────────────
//   contract-surface          the five required sections exist; every endpoint's symbol is a real
//                             export, every route literal a real code-position literal.
//   contract-refusals         self-bite: 15 mutations of the KNOWN-GOOD contract, each must be
//                             refused with its exact code.
//   receipt-refusals          self-bite: 17 mutations of a pass receipt, each refused exactly; plus
//                             the positive control (a genuinely wired receipt DOES pass) and the
//                             honest non-pass (a receipt with unwired surfaces is VALID, status
//                             not-evaluated).
//   wiring-not-derivable      AC5/DoD4 negative arm: task status / green gates / fixture-mock /
//                             nothing cannot produce `wired:true`; the all-green receipt derives
//                             not-evaluated and a declared `pass` on it is REFUSED.
//   minimal-client            AC4: the Quay-side client reads a real on-disk projection and emits a
//                             receipt — which is NOT pass, because no deployment was probed.
//   dependency-graph          AC3: every PEC dependency edge resolves to a Quay task file (zero
//                             external ids), with the edge list printed (hard rule 2/3).
//   fast-track-independence   DoD3: no task anywhere declares an edge to an id the store does not
//                             hold; the contract states `blockingEdge: none`.
//   doc-consistency           the facts block equals HANDOFF_DOC_FACTS (bidirectional), every
//                             error code / endpoint id / field key / evidence kind appears, and no
//                             unknown code token appears in the doc.
//   no-consumer-product-code  AC2: the repo holds no ClaudeCodeUI product code — position-based:
//                             zero identifier hits for `evolutionRoute`/`draftSubmitPort` once
//                             comments and string literals are stripped, zero claudecodeui import
//                             specifiers, zero cockpit component files.
//
// ── EXIT CODES ────────────────────────────────────────────────────────────────────────────────
//   0 = evaluated & all arms pass · 1 = a claim drifted / a mutation did not bite · 2 = usage.
//   There is intentionally NO not-evaluated arm: every input this checker reads is IN this repo,
//   and the one genuinely external input — whether a ClaudeCodeUI deployment exists — is never
//   read (it is SIMULATED in `wiring-not-derivable`). Claiming "not-evaluated" for a missing
//   external fact we never look at would be a fiction; the honest statement is that the arms are
//   self-contained.
//
// ── CLI ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/pec-010-handoff.mjs            human-readable verdict
//   node scripts/analysis/pec-010-handoff.mjs --check    the same, exit 0/1/2 (the AC arm)
//   node scripts/analysis/pec-010-handoff.mjs --json     one machine-readable document
//   --doc <path> / --root <path>                          override the doc / repo root

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as CC from "../../packages/quay/src/semantic/graph/cockpit-contract.ts";
import * as G from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as P from "../../packages/quay/src/semantic/graph/graph-projection.ts";
import { parseFrontmatterCompletely, frontmatterDependsOnOrNull } from "../../packages/quay/src/task-parsing.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");
export const STATE = Object.freeze({ PASS: "pass", FAIL: "fail" });

const DOC_REL = "docs/references/pec-cockpit-handoff.md";
const CONTRACT_REL = "packages/quay/src/semantic/graph/cockpit-contract.ts";
const PROJECTION_REL = "packages/quay/src/semantic/graph/graph-projection.ts";
const ROUTES_REL = "packages/quay/src/serve/report-routes.ts";
const EMITTED_AT = "2026-12-28T00:00:00.000Z";

// ── SOURCE SCANNING HELPERS (position-based, never keyword-in-prose) ─────────────────────────

/**
 * Remove `//` and block comments, and (optionally) blank out string/template literal BODIES.
 * `dropStrings: false` keeps string contents — needed when the thing being looked for IS a
 * string literal (a route path, an import specifier). `dropStrings: true` is the identifier
 * scan: a symbol that only survives inside a string or comment is not a call site (硬规则 2).
 */
export function stripSource(source, { dropStrings = false } = {}) {
  let out = "";
  let index = 0;
  const length = source.length;
  // Frames: `template` = inside a template literal's text; `expr` = inside the `${ … }` of one.
  // Template EXPRESSIONS are code: dropping them wholesale would hide a call site written as
  // `${evolutionRoute(x)}` — a false NEGATIVE in a guard is the dangerous direction (硬规则 3b).
  const stack = [];
  const inCode = () => stack.length === 0 || stack[stack.length - 1].kind === "expr";
  const prevSignificant = () => {
    for (let at = index - 1; at >= 0; at -= 1) {
      const ch = source[at];
      if (!/\s/.test(ch)) return ch;
    }
    return "";
  };
  // A `/` begins a REGEX literal when the previous significant char cannot end an expression.
  // Without this, `//` inside a regex (`/https?:\/\//`) truncates the rest of the line and the
  // scan under-reports — the same silent-shortening defect this helper exists to avoid.
  const slashIsRegex = () => !/[\w$)\]}'"`]/.test(prevSignificant());

  while (index < length) {
    const ch = source[index];
    const next = source[index + 1];

    if (inCode()) {
      if (ch === "/" && next === "/") {
        while (index < length && source[index] !== "\n") index += 1;
        continue;
      }
      if (ch === "/" && next === "*") {
        index += 2;
        while (index < length && !(source[index] === "*" && source[index + 1] === "/")) index += 1;
        index += 2;
        continue;
      }
      if (ch === "/" && slashIsRegex()) {
        out += ch;
        index += 1;
        let inClass = false;
        while (index < length) {
          const inner = source[index];
          if (inner === "\\") {
            if (!dropStrings) out += source[index] + (source[index + 1] ?? "");
            index += 2;
            continue;
          }
          index += 1;
          if (inner === "[") inClass = true;
          else if (inner === "]") inClass = false;
          else if (inner === "/" && !inClass) break;
          else if (inner === "\n") break; // not a regex literal after all; stop at the line end
          if (!dropStrings) out += inner;
        }
        if (!dropStrings) out += "/";
        // consume flags
        while (index < length && /[a-z]/.test(source[index])) {
          if (!dropStrings) out += source[index];
          index += 1;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        const quote = ch;
        out += ch;
        index += 1;
        while (index < length) {
          const inner = source[index];
          if (inner === "\\") {
            if (!dropStrings) out += source[index] + (source[index + 1] ?? "");
            index += 2;
            continue;
          }
          index += 1;
          if (inner === quote) break;
          if (!dropStrings) out += inner;
        }
        if (!dropStrings) out += quote;
        continue;
      }
      if (ch === "`") {
        out += ch;
        index += 1;
        stack.push({ kind: "template" });
        continue;
      }
      const top = stack[stack.length - 1];
      if (top && top.kind === "expr") {
        if (ch === "{") top.depth += 1;
        else if (ch === "}") {
          if (top.depth === 0) {
            stack.pop();
            out += ch;
            index += 1;
            continue;
          }
          top.depth -= 1;
        }
      }
      out += ch;
      index += 1;
      continue;
    }

    // ── template literal TEXT ──
    if (ch === "\\") {
      if (!dropStrings) out += source[index] + (source[index + 1] ?? "");
      index += 2;
      continue;
    }
    if (ch === "`") {
      out += ch;
      index += 1;
      stack.pop();
      continue;
    }
    if (ch === "$" && next === "{") {
      out += "${";
      index += 2;
      stack.push({ kind: "expr", depth: 0 });
      continue;
    }
    if (!dropStrings) out += ch;
    index += 1;
  }
  return out;
}

function readText(relPath, root = REPO_ROOT) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

// ── RECEIPT / CONTRACT FIXTURES ─────────────────────────────────────────────────────────────

const POSITIVE_CONTROL_LOCATOR = "fixture://pec-010/positive-control#call-site";

function callSiteReading(reason) {
  return CC.wiringReading({ kind: "call-site", locator: POSITIVE_CONTROL_LOCATOR, observedWired: true, reason });
}

/** A genuinely-wired receipt — the POSITIVE CONTROL. Its readings are fixture-supplied labels and
 *  make no claim about a real deployment; it exists so the refusals below are not judged against a
 *  validator that refuses everything. */
export function passReceipt() {
  const fieldCoverage = P.PROJECTION_RESPONSE_KEYS.map((field) => ({ field, state: "covered", note: null }));
  return CC.createCockpitReceipt({
    consumer: { repo: "claudecodeui", entrypoint: "fixture://pec-010/positive-control" },
    emittedAt: EMITTED_AT,
    consumedViews: [...P.PROJECTION_VIEWS],
    fieldCoverage,
    deployedEntrypoint: callSiteReading("positive control: a fixture call-site reading, not a real deployment"),
    submitPort: callSiteReading("positive control: a fixture call-site reading, not a real deployment"),
  });
}

/** THE DEFECT SHAPE (DoD 4): every Fast Track signal is green, no deployment was probed. */
export function allGreenNothingWiredReceipt() {
  const fieldCoverage = P.PROJECTION_RESPONSE_KEYS.map((field) => ({ field, state: "covered", note: null }));
  return CC.createCockpitReceipt({
    consumer: { repo: "claudecodeui", entrypoint: "fixture://pec-010/fast-track-all-green" },
    emittedAt: EMITTED_AT,
    consumedViews: [...P.PROJECTION_VIEWS],
    fieldCoverage,
    deployedEntrypoint: CC.wiringReading({ kind: "gate-green", locator: "fixture://six-gates-green" }),
    submitPort: CC.wiringReading({ kind: "fast-track-task-status", locator: "fixture://CPV1-01..10-done" }),
  });
}

function clone(value) {
  return structuredClone(value);
}

function codesOf(validation) {
  return validation.issues.map((issue) => issue.code);
}

function refusalDetail(name, validation, expected) {
  const codes = codesOf(validation);
  if (validation.ok) return { state: STATE.FAIL, detail: `${name}: ACCEPTED but must be refused (${expected})` };
  if (!codes.includes(expected)) {
    return { state: STATE.FAIL, detail: `${name}: expected ${expected}, got ${codes.join(",") || "(no codes)"}` };
  }
  return { state: STATE.PASS, detail: `${name} → ${expected}` };
}

// ── ARMS ────────────────────────────────────────────────────────────────────────────────────

function armContractSurface() {
  const doc = CC.describeCockpitHandoff();
  const problems = [];
  const validation = CC.validateHandoffContract(doc);
  if (!validation.ok) problems.push(`self-validation refused: ${codesOf(validation).join(",")}`);

  if (doc.endpoints.length === 0) problems.push("endpoints is empty — a handoff with no callable is not a handoff");
  for (const endpoint of doc.endpoints) {
    if (endpoint.kind === "api-function") {
      if (typeof P[endpoint.target] !== "function") problems.push(`${endpoint.id}: ${endpoint.target} is not an exported function of graph-projection.ts`);
      const expectedVersion = endpoint.id === "api.projectIncremental" ? CC.HANDOFF_INCREMENTAL_SCHEMA : CC.HANDOFF_PROJECTION_SCHEMA;
      if (endpoint.version !== expectedVersion) problems.push(`${endpoint.id}: version ${endpoint.version} != ${expectedVersion}`);
    } else if (endpoint.kind === "http-route") {
      const routePath = endpoint.target.replace(/^GET\s+/, "");
      const code = stripSource(readText(ROUTES_REL));
      if (!code.includes(`"${routePath}"`)) problems.push(`${endpoint.id}: route literal "${routePath}" is not a code position in ${ROUTES_REL}`);
    } else if (endpoint.kind === "cli-command") {
      const code = stripSource(readText(endpoint.module));
      for (const flag of ["--root", "--view"]) {
        if (!code.includes(`"${flag}"`)) problems.push(`${endpoint.id}: CLI flag ${flag} is not a code position in ${endpoint.module}`);
      }
    }
  }

  const drift = CC.fieldSemanticsDrift();
  if (drift.missing.length > 0) problems.push(`projection keys undocumented: ${drift.missing.join(",")}`);
  if (drift.extra.length > 0) problems.push(`documented keys the projection does not produce: ${drift.extra.join(",")}`);
  if (doc.fields.length !== P.PROJECTION_RESPONSE_KEYS.length) {
    problems.push(`fields=${doc.fields.length} but PROJECTION_RESPONSE_KEYS=${P.PROJECTION_RESPONSE_KEYS.length}`);
  }
  if (doc.refusals.length !== P.PROJECTION_REFUSAL_CODES.length) problems.push(`refusals=${doc.refusals.length} but PROJECTION_REFUSAL_CODES=${P.PROJECTION_REFUSAL_CODES.length}`);
  if (doc.compatibility.policies.length !== CC.COMPATIBILITY_POLICIES.length) problems.push("compatibility policies incomplete");
  if (doc.consumer.blockingEdge !== "none") problems.push(`blockingEdge is ${JSON.stringify(doc.consumer.blockingEdge)}, must be "none"`);

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `version=${doc.contractVersion} endpoints=${doc.endpoints.length} fields=${doc.fields.length} refusals=${doc.refusals.length} receiptKeys=${CC.RECEIPT_REQUIRED_KEYS.length} policies=${doc.compatibility.policies.length}`,
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armContractRefusals() {
  const good = CC.describeCockpitHandoff();
  const positive = CC.validateHandoffContract(clone(good));
  if (!positive.ok) return { state: STATE.FAIL, detail: `the known-good contract does not validate: ${codesOf(positive).join(",")}` };

  const mutations = [
    ["contract-version", (doc) => { doc.contractVersion = "quay-pec-cockpit-handoff/v0"; }, "HANDOFF_VERSION_UNSUPPORTED"],
    ["endpoints-omitted", (doc) => { delete doc.endpoints; }, "HANDOFF_MISSING_SECTION"],
    ["endpoints-not-array", (doc) => { doc.endpoints = "nope"; }, "HANDOFF_SECTION_WRONG_TYPE"],
    ["endpoint-kind-unknown", (doc) => { doc.endpoints[0].kind = "rpc"; }, "HANDOFF_ENDPOINT_UNKNOWN_KIND"],
    ["endpoint-target-empty", (doc) => { doc.endpoints[0].target = ""; }, "HANDOFF_ENDPOINT_INCOMPLETE"],
    ["endpoint-duplicate-id", (doc) => { doc.endpoints.push({ ...doc.endpoints[0] }); }, "HANDOFF_ENDPOINT_DUPLICATE_ID"],
    ["producer-not-quay", (doc) => { doc.producer = { ...doc.producer, repo: "someone-else" }; }, "HANDOFF_PRODUCER_INVALID"],
    ["ownership-drift", (doc) => { doc.consumer = { ...doc.consumer, trigger: "Quay decides when ClaudeCodeUI may start" }; }, "HANDOFF_CONSUMER_OWNERSHIP_DRIFT"],
    ["field-dropped", (doc) => { doc.fields = doc.fields.slice(1); }, "HANDOFF_FIELD_SEMANTICS_DRIFT"],
    ["field-invented", (doc) => { doc.fields = [...doc.fields, { key: "inventedField", role: "reading", meaning: "x", consumerRule: "y" }]; }, "HANDOFF_FIELD_UNKNOWN"],
    ["state-vocabulary-drift", (doc) => { doc.states = { ...doc.states, projection: ["ok"] }; }, "HANDOFF_STATE_VOCABULARY_DRIFT"],
    ["refusal-vocabulary-drift", (doc) => { doc.refusals = doc.refusals.slice(1); }, "HANDOFF_REFUSAL_VOCABULARY_DRIFT"],
    ["compatibility-dropped", (doc) => { doc.compatibility = { ...doc.compatibility, policies: doc.compatibility.policies.slice(1) }; }, "HANDOFF_COMPATIBILITY_INCOMPLETE"],
    ["receipt-schema-unknown", (doc) => { doc.receiptSchema = { ...doc.receiptSchema, receiptSchema: "quay-pec-cockpit-receipt/v9" }; }, "HANDOFF_RECEIPT_SCHEMA_UNKNOWN"],
    ["wiring-rules-widened", (doc) => { doc.wiringRules = { ...doc.wiringRules, admissibleEvidenceKinds: [...CC.WIRING_EVIDENCE_KINDS] }; }, "HANDOFF_WIRING_RULES_INCOMPLETE"],
  ];

  const failures = [];
  const lines = [];
  for (const [name, mutate, expected] of mutations) {
    const doc = clone(good);
    mutate(doc);
    const result = refusalDetail(name, CC.validateHandoffContract(doc), expected);
    lines.push(result.detail);
    if (result.state === STATE.FAIL) failures.push(result.detail);
  }

  // Serialization: a round-trip validates; a non-JSON / non-object input refuses with its own code.
  const roundTrip = CC.parseHandoffContract(JSON.stringify(good));
  if (!roundTrip.ok || !roundTrip.document) {
    failures.push(`round-trip parse refused: ${codesOf(roundTrip).join(",")}`);
  } else if (roundTrip.document.contractVersion !== good.contractVersion) {
    failures.push("round-trip changed contractVersion");
  }
  const notJson = CC.parseHandoffContract("{oops");
  if (!codesOf(notJson).includes("HANDOFF_NOT_JSON")) failures.push(`unparseable JSON → ${codesOf(notJson).join(",") || "(accepted)"}`);
  const notObject = CC.validateHandoffContract(42);
  if (!codesOf(notObject).includes("HANDOFF_NOT_OBJECT")) failures.push(`number input → ${codesOf(notObject).join(",") || "(accepted)"}`);

  return failures.length === 0
    ? {
        state: STATE.PASS,
        detail: `${mutations.length} contract mutations bit + round-trip ok + JSON/object refusals`,
        readings: { contractMutations: mutations.length, contractMutationLines: lines },
      }
    : { state: STATE.FAIL, detail: failures.join("; ") };
}

function armReceiptRefusals() {
  const good = passReceipt();
  const positive = CC.validateCockpitReceipt(good);
  if (!positive.ok) return { state: STATE.FAIL, detail: `the positive control does not validate: ${codesOf(positive).join(",")}` };
  if (positive.derivedStatus !== "pass") return { state: STATE.FAIL, detail: `the positive control derives ${positive.derivedStatus}, not pass` };

  const mutations = [
    ["receipt-schema", (r) => { r.receiptSchema = "quay-pec-cockpit-receipt/v9"; }, "RECEIPT_SCHEMA_UNSUPPORTED"],
    ["contract-version", (r) => { r.contractVersion = "quay-pec-cockpit-handoff/v0"; }, "RECEIPT_CONTRACT_VERSION_UNSUPPORTED"],
    ["projection-version", (r) => { r.projectionSchema = "quay-pec-graph-projection/v0"; }, "RECEIPT_PROJECTION_VERSION_UNSUPPORTED"],
    ["timestamp", (r) => { r.emittedAt = "2026-12-28"; }, "RECEIPT_TIMESTAMP_INVALID"],
    ["consumer", (r) => { r.consumer = {}; }, "RECEIPT_CONSUMER_INVALID"],
    ["view-unknown", (r) => { r.consumedViews = ["cockpit"]; }, "RECEIPT_VIEW_UNKNOWN"],
    ["views-empty", (r) => { r.consumedViews = []; }, "RECEIPT_VIEWS_EMPTY"],
    ["field-unknown", (r) => { r.fieldCoverage = [{ field: "vibes", state: "covered", note: null }]; }, "RECEIPT_FIELD_UNKNOWN"],
    ["field-state-unknown", (r) => { r.fieldCoverage = r.fieldCoverage.map((e, i) => (i === 0 ? { ...e, state: "probably" } : e)); }, "RECEIPT_FIELD_STATE_UNKNOWN"],
    ["wiring-state-unknown", (r) => { r.deployedEntrypoint = { ...r.deployedEntrypoint, state: "green" }; }, "RECEIPT_WIRING_STATE_UNKNOWN"],
    ["wiring-evidence-unknown", (r) => { r.deployedEntrypoint = { ...r.deployedEntrypoint, evidenceKind: "vibes" }; }, "RECEIPT_WIRING_EVIDENCE_UNKNOWN"],
    ["wiring-evidence-gate-green", (r) => { r.deployedEntrypoint = { ...r.deployedEntrypoint, evidenceKind: "gate-green" }; }, "RECEIPT_WIRING_EVIDENCE_NOT_ADMISSIBLE"],
    ["wiring-no-locator", (r) => { r.deployedEntrypoint = { ...r.deployedEntrypoint, evidenceLocator: "" }; }, "RECEIPT_WIRING_EVIDENCE_NOT_ADMISSIBLE"],
    ["wiring-contradiction", (r) => { r.deployedEntrypoint = { ...r.deployedEntrypoint, state: "unwired" }; }, "RECEIPT_WIRING_CONTRADICTION"],
    ["status-unknown", (r) => { r.status = "approved"; }, "RECEIPT_STATUS_UNKNOWN"],
    ["status-underdeclared", (r) => { r.status = "not-evaluated"; }, "RECEIPT_STATUS_MISDECLARED"],
    ["status-overdeclared", (r) => { r.submitPort = CC.wiringReading({ kind: "none" }); }, "RECEIPT_STATUS_MISDECLARED"],
  ];

  const failures = [];
  const lines = [];
  for (const [name, mutate, expected] of mutations) {
    const receipt = clone(good);
    mutate(receipt);
    const result = refusalDetail(name, CC.validateCockpitReceipt(receipt), expected);
    lines.push(result.detail);
    if (result.state === STATE.FAIL) failures.push(result.detail);
  }

  // The honest non-pass is VALID: an unwired receipt is not a malformed one.
  const unwired = clone(good);
  unwired.deployedEntrypoint = CC.wiringReading({ kind: "none" });
  unwired.status = CC.deriveReceiptStatus(unwired);
  const unwiredValidation = CC.validateCockpitReceipt(unwired);
  if (!unwiredValidation.ok) failures.push(`an honestly not-evaluated receipt was refused: ${codesOf(unwiredValidation).join(",")}`);
  if (unwired.status !== "not-evaluated") failures.push(`an unwired receipt derived ${unwired.status}, must be not-evaluated`);

  return failures.length === 0
    ? {
        state: STATE.PASS,
        detail: `${mutations.length} receipt mutations bit + positive control pass + honest not-evaluated accepted`,
        readings: { receiptMutations: mutations.length, receiptMutationLines: lines },
      }
    : { state: STATE.FAIL, detail: failures.join("; ") };
}

function armWiringNotDerivable() {
  const problems = [];
  const lines = [];

  // 1. Every non-evidence kind is FORCED to not-evaluated/wired:false even when the caller claims
  //    `observedWired: true` and supplies a locator — the forcing is the mechanism.
  for (const kind of CC.WIRING_RULES.nonEvidenceKinds) {
    const reading = CC.wiringReading({ kind, locator: `fixture://${kind}`, observedWired: true });
    lines.push(`${kind} ⇒ state=${reading.state} wired=${reading.wired}`);
    if (reading.wired !== false) problems.push(`${kind} produced wired:true`);
    if (reading.state !== "not-evaluated") problems.push(`${kind} produced state=${reading.state}, must be not-evaluated`);
  }

  // 2. An admissible kind without a locator or without a boolean reading is not a reading either.
  const noLocator = CC.wiringReading({ kind: "call-site", observedWired: true });
  if (noLocator.wired !== false || noLocator.state !== "not-evaluated") problems.push("a call-site with no locator was accepted as wiring");
  const noReading = CC.wiringReading({ kind: "runtime-probe", locator: "fixture://probe" });
  if (noReading.wired !== false || noReading.state !== "not-evaluated") problems.push("a probe that produced no boolean was accepted as wiring");

  // 3. THE NEGATIVE ARM (DoD 4): Fast Track all green, nothing wired. The receipt must derive
  //    not-evaluated, and DECLARING pass on it must be refused.
  const green = allGreenNothingWiredReceipt();
  lines.push(`all-green receipt ⇒ status=${green.status} (declared by createCockpitReceipt)`);
  if (green.status === "pass") problems.push("the all-green/nothing-wired receipt derived PASS");
  const greenValidation = CC.validateCockpitReceipt(green);
  if (!greenValidation.ok) problems.push(`the honestly not-evaluated all-green receipt was refused: ${codesOf(greenValidation).join(",")}`);
  if (greenValidation.derivedStatus === "pass") problems.push("validateCockpitReceipt derived pass for the all-green receipt");
  const declared = { ...clone(green), status: "pass" };
  const declaredCodes = codesOf(CC.validateCockpitReceipt(declared));
  lines.push(`declared pass on the all-green receipt ⇒ ${declaredCodes.join(",") || "(accepted)"}`);
  if (!declaredCodes.includes("RECEIPT_STATUS_MISDECLARED")) problems.push("a declared pass on the all-green receipt was ACCEPTED");

  return problems.length === 0
    ? { state: STATE.PASS, detail: lines.join(" · "), readings: { nonEvidenceKinds: [...CC.WIRING_RULES.nonEvidenceKinds], allGreenStatus: green.status } }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armMinimalClient() {
  const problems = [];
  const tempRoots = [];
  const tempRoot = (label) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `pec010-${label}-`));
    tempRoots.push(root);
    return root;
  };
  try {
    // (a) a root with NO store: the client reads the projection's refusal-to-look honestly.
    const emptyRoot = tempRoot("empty");
    const empty = CC.runMinimalCockpitClient({ root: emptyRoot, emittedAt: EMITTED_AT });
    if (empty.projection.state !== "not-evaluated") problems.push(`empty root: projection state ${empty.projection.state}, expected not-evaluated`);
    if (empty.receipt.status === "pass") problems.push("empty root: the receipt derived PASS");
    if (empty.receipt.deployedEntrypoint.wired !== false || empty.receipt.submitPort.wired !== false) problems.push("empty root: a wiring surface reported wired");
    if (!empty.validation.ok) problems.push(`empty root: the client's own receipt does not validate: ${codesOf(empty.validation).join(",")}`);

    // (b) a REAL on-disk store: the client actually reads the projection — and STILL cannot pass,
    //     because reading a projection is not a deployment.
    const storeRoot = tempRoot("store");
    const created = G.createGraphStore({ root: storeRoot, workspaceScope: "workspace:pec-010-client", at: EMITTED_AT });
    if (created.state !== "created") {
      problems.push(`could not create the fixture store: ${created.state}`);
    } else {
      G.writeGraphStore(storeRoot, created.store, EMITTED_AT);
      const live = CC.runMinimalCockpitClient({ root: storeRoot, emittedAt: EMITTED_AT });
      if (live.projection.state !== "ok") problems.push(`fixture store: projection state ${live.projection.state}, expected ok`);
      if (live.receipt.consumedViews.length !== 1 || live.receipt.consumedViews[0] !== "timeline") problems.push("fixture store: consumedViews is not [timeline]");
      if (live.receipt.status !== "not-evaluated") problems.push(`fixture store: receipt status ${live.receipt.status}, expected not-evaluated (no deployment was probed)`);
      if (!live.validation.ok) problems.push(`fixture store: receipt does not validate: ${codesOf(live.validation).join(",")}`);
      const notCovered = live.receipt.fieldCoverage.filter((entry) => entry.state !== "covered");
      if (notCovered.length !== 0) problems.push(`fixture store: ${notCovered.length} projection keys were not read on an ok answer`);
      const again = CC.runMinimalCockpitClient({ root: storeRoot, emittedAt: EMITTED_AT });
      if (JSON.stringify(again.receipt) !== JSON.stringify(live.receipt)) problems.push("two identical client runs produced different receipts (a clock or ordering leaked in)");

      // (c) the client's own projection must be REFUSED when the receipt claims pass without wiring.
      const forced = { ...clone(live.receipt), status: "pass" };
      if (!codesOf(CC.validateCockpitReceipt(forced)).includes("RECEIPT_STATUS_MISDECLARED")) {
        problems.push("a forced pass on the client's own receipt was ACCEPTED");
      }

      return problems.length === 0
        ? {
            state: STATE.PASS,
            detail: `empty-root projection=${empty.projection.state} receipt=${empty.receipt.status} · store-root projection=${live.projection.state} rows=${live.projection.rows.length} receipt=${live.receipt.status} wired=false/false determinism=ok`,
            readings: { emptyRootState: empty.projection.state, storeRootState: live.projection.state, clientReceiptStatus: live.receipt.status },
          }
        : { state: STATE.FAIL, detail: problems.join("; ") };
    }
    return problems.length === 0
      ? { state: STATE.PASS, detail: `empty-root projection=${empty.projection.state} receipt=${empty.receipt.status}` }
      : { state: STATE.FAIL, detail: problems.join("; ") };
  } finally {
    for (const root of tempRoots) {
      try {
        fs.rmSync(root, { recursive: true, force: true });
      } catch {
        /* a scratch dir we cannot remove is not a verdict */
      }
    }
  }
}

/** Read every task file's frontmatter + depends_on edge. ONE parser (kernel/frontmatter). */
export function readTaskGraph(root = REPO_ROOT) {
  const tasksDir = path.join(root, "tasks");
  const entries = fs.readdirSync(tasksDir).filter((name) => name.endsWith(".md"));
  const tasks = new Map();
  for (const name of entries) {
    const raw = fs.readFileSync(path.join(tasksDir, name), "utf8");
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!match) {
      tasks.set(name.replace(/\.md$/, ""), { id: name.replace(/\.md$/, ""), frontmatter: {}, dependsOn: [], parseable: false });
      continue;
    }
    const frontmatter = parseFrontmatterCompletely(match[1]);
    const id = typeof frontmatter.id === "string" && frontmatter.id.length > 0 ? frontmatter.id : name.replace(/\.md$/, "");
    tasks.set(id, {
      id,
      file: name,
      frontmatter,
      dependsOn: frontmatterDependsOnOrNull(frontmatter) ?? [],
      dependsOnDeclared: frontmatterDependsOnOrNull(frontmatter) !== null,
      extra: frontmatter.extra && typeof frontmatter.extra === "object" ? frontmatter.extra : {},
      parseable: true,
    });
  }
  return tasks;
}

function armDependencyGraph(root) {
  const tasks = readTaskGraph(root);
  const pecTasks = [...tasks.values()].filter((task) => task.id.startsWith("PEC-"));
  const problems = [];

  // The zero-count dry run (硬规则 2): the predicate must find a KNOWN-TRUE sample.
  const self = tasks.get("PEC-010");
  if (!self) return { state: STATE.FAIL, detail: "PEC-010 is not in the task store — the scanner cannot be trusted" };
  if (!self.dependsOnDeclared || self.dependsOn.length === 0) {
    return { state: STATE.FAIL, detail: "PEC-010 declares no depends_on — the internal-edge predicate has no positive sample" };
  }
  const edges = [];
  for (const task of pecTasks) {
    for (const dep of task.dependsOn) {
      edges.push(`${task.id}->${dep}`);
      if (!tasks.has(dep)) problems.push(`${task.id} depends on ${dep}, which is NOT a task in this store (external / fabricated edge)`);
    }
  }
  // Metadata is not an edge (AC3): the consumer's ownership fields must never appear as deps.
  for (const [key, value] of Object.entries(self.extra ?? {})) {
    if (["handoffTo", "externalTaskOwnership"].includes(key) && self.dependsOn.includes(String(value))) {
      problems.push(`PEC-010 declares external ownership "${key}: ${value}" as a depends_on edge`);
    }
  }
  const externalShaped = edges.filter((edge) => /->(CPV1-|THSR-|GOAL-0)/.test(edge));
  if (externalShaped.length > 0) problems.push(`external-shaped edges declared: ${externalShaped.join(",")}`);

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `pecTasks=${pecTasks.length} edges=${edges.length} external=0 · ${edges.join(" ")}`,
        readings: { pecTasks: pecTasks.length, pecEdges: edges, pec010DependsOn: self.dependsOn },
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

function armFastTrackIndependence(root) {
  const tasks = readTaskGraph(root);
  const problems = [];
  const unresolved = [];
  let edgeCount = 0;
  for (const task of tasks.values()) {
    for (const dep of task.dependsOn) {
      edgeCount += 1;
      if (!tasks.has(dep)) unresolved.push(`${task.id}->${dep}`);
    }
  }
  // Dry-run half: the WHICH-edge predicate must find the known-true PEC-010→PEC-008 edge.
  const self = tasks.get("PEC-010");
  if (!self || !self.dependsOn.includes("PEC-008")) problems.push("the known-true edge PEC-010->PEC-008 was not found (scanner broken)");
  if (unresolved.length > 0) problems.push(`task store holds ${unresolved.length} edge(s) to ids it does not contain (a cross-project blocking edge): ${unresolved.join(",")}`);

  const doc = CC.describeCockpitHandoff();
  if (doc.independence.crossProjectDependencyEdges.length !== 0) problems.push("the contract declares cross-project dependency edges");
  if (doc.independence.statement.length === 0) problems.push("the contract states no independence claim");
  if (doc.consumer.blockingEdge !== "none") problems.push(`consumer.blockingEdge=${JSON.stringify(doc.consumer.blockingEdge)}`);

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `tasksScanned=${tasks.size} edges=${edgeCount} unresolved=0 blockingEdge=none`,
        readings: { tasksScanned: tasks.size, edges: edgeCount, unresolved: unresolved.length },
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

/** Parse the doc's `cockpit-handoff-facts` fenced block: `key=value` per line. */
export function parseFactsBlock(markdown) {
  const match = markdown.match(/```text cockpit-handoff-facts\r?\n([\s\S]*?)```/);
  if (!match) return null;
  const facts = {};
  for (const line of match[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const at = trimmed.indexOf("=");
    if (at <= 0) return null;
    facts[trimmed.slice(0, at)] = trimmed.slice(at + 1);
  }
  return facts;
}

function armDocConsistency(docPath) {
  let markdown;
  try {
    markdown = fs.readFileSync(docPath, "utf8");
  } catch (err) {
    return { state: STATE.FAIL, detail: `cannot read ${docPath}: ${(err && err.message) || err}` };
  }
  const problems = [];
  const facts = parseFactsBlock(markdown);
  if (!facts) {
    problems.push("the doc has no parseable `cockpit-handoff-facts` block");
  } else {
    for (const [key, expected] of Object.entries(CC.HANDOFF_DOC_FACTS)) {
      if (!Object.prototype.hasOwnProperty.call(facts, key)) problems.push(`fact "${key}" is missing from the doc`);
      else if (facts[key] !== expected) problems.push(`fact "${key}": doc says ${JSON.stringify(facts[key])}, module says ${JSON.stringify(expected)}`);
    }
    for (const key of Object.keys(facts)) {
      if (!Object.prototype.hasOwnProperty.call(CC.HANDOFF_DOC_FACTS, key)) problems.push(`fact "${key}" exists in the doc but not in HANDOFF_DOC_FACTS`);
    }
  }

  const required = [
    ...CC.HANDOFF_ENDPOINTS.map((endpoint) => endpoint.id),
    ...CC.HANDOFF_ENDPOINTS.map((endpoint) => endpoint.target),
    ...P.PROJECTION_RESPONSE_KEYS,
    ...P.PROJECTION_REFUSAL_CODES,
    ...CC.WIRING_EVIDENCE_KINDS,
    ...CC.RECEIPT_REQUIRED_KEYS,
    ...CC.COMPATIBILITY_POLICIES,
    ...CC.HANDOFF_ERROR_CODES,
    CC.HANDOFF_EXTERNAL_OWNERSHIP.taskCreation,
    CC.HANDOFF_EXTERNAL_OWNERSHIP.trigger,
    CC.HANDOFF_EXTERNAL_OWNERSHIP.acceptanceResponsibility,
  ];
  const missing = required.filter((token) => !markdown.includes(token));
  if (missing.length > 0) problems.push(`the doc does not name: ${missing.slice(0, 8).join(" | ")}${missing.length > 8 ? ` (+${missing.length - 8} more)` : ""}`);

  // Reverse direction: a code token the module does not produce is a documented fiction. Real
  // exported SYMBOL names (HANDOFF_FIELD_SEMANTICS, RECEIPT_SCHEMA, …) are not codes and are
  // excluded by identity — a typo'd code is neither an error code nor an export, so it is caught.
  const exportedSymbols = new Set(Object.keys(CC));
  const documentedCodes = new Set(markdown.match(/\b(?:HANDOFF|RECEIPT)_[A-Z0-9_]+\b/g) ?? []);
  const unknownCodes = [...documentedCodes].filter(
    (code) => !CC.HANDOFF_ERROR_CODES.includes(code) && !exportedSymbols.has(code),
  );
  if (unknownCodes.length > 0) problems.push(`the doc names codes the module does not produce: ${unknownCodes.join(",")}`);

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `facts=${Object.keys(CC.HANDOFF_DOC_FACTS).length} namedTokens=${required.length} errorCodes=${CC.HANDOFF_ERROR_CODES.length} docCodes=${documentedCodes.size}`,
        readings: { docFacts: facts },
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

const CODE_EXTENSIONS = new Set([".ts", ".js", ".mjs", ".cjs"]);
const SCAN_DIRS = ["packages", "plugin", "scripts"];
const SKIP_DIRS = new Set(["node_modules", "dist", "dist-sea", "vendor", ".git", ".quay", "tmp"]);

function walkCodeFiles(root) {
  const out = [];
  const visit = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        visit(path.join(dir, entry.name));
      } else if (entry.isFile() && CODE_EXTENSIONS.has(path.extname(entry.name))) {
        out.push(path.join(dir, entry.name));
      }
    }
  };
  for (const dir of SCAN_DIRS) visit(path.join(root, dir));
  return out;
}

function armNoConsumerProductCode(root = REPO_ROOT) {
  const problems = [];
  const files = walkCodeFiles(root);
  if (files.length === 0) return { state: STATE.FAIL, detail: "the code walk found 0 files — a zero count here would mean nothing" };

  const forbiddenIdentifiers = ["evolutionRoute", "draftSubmitPort", "draftSubmitPortImpl"];
  const identifierHits = [];
  const importHits = [];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const identifiers = stripSource(source, { dropStrings: true });
    for (const identifier of forbiddenIdentifiers) {
      if (new RegExp(`\\b${identifier}\\b`).test(identifiers)) identifierHits.push(`${path.relative(root, file)}:${identifier}`);
    }
    const withStrings = stripSource(source);
    if (/(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'][^"']*claudecodeui[^"']*["']/.test(withStrings)) {
      importHits.push(path.relative(root, file));
    }
  }
  if (identifierHits.length > 0) problems.push(`ClaudeCodeUI product identifiers in Quay code: ${identifierHits.join(",")}`);
  if (importHits.length > 0) problems.push(`imports of the consumer's package: ${importHits.join(",")}`);

  // A cockpit component file would itself be the product code (regardless of its contents).
  const productFiles = files.filter((file) => /(^|[\\/])cockpit[^\\/]*\.(tsx|jsx|vue|svelte)$/i.test(file));
  if (productFiles.length > 0) problems.push(`cockpit product components present: ${productFiles.map((file) => path.relative(root, file)).join(",")}`);

  // Dry-run half (硬规则 2): the identifier predicate must bite on a KNOWN-TRUE sample, and the
  // scanner must not manufacture false NEGATIVES (the dangerous direction for a guard). The samples
  // are ASSEMBLED so this file contains no bare code-position occurrence of the identifiers it
  // scans for — otherwise the scanner reports itself, which is exactly how that was found.
  const ident = forbiddenIdentifiers[0];
  const inComment = `// ${ident}(x)\nconst a = 1;`;
  const inString = `const a = "${ident}(x)";`;
  const inTemplateExpr = "const a = `x${" + `${ident}(x)` + "}`;";
  const afterRegex = "const r = /https?:\\/\\//; " + `${ident}(y);`;
  if (stripSource(inComment, { dropStrings: true }).includes(ident)) problems.push("a comment mention survived the identifier scan (false positive)");
  if (stripSource(inString, { dropStrings: true }).includes(ident)) problems.push("a string literal survived the identifier scan (would be a false positive)");
  if (!stripSource(inTemplateExpr, { dropStrings: true }).includes(ident)) problems.push("a template EXPRESSION was dropped (false negative)");
  if (!stripSource(afterRegex, { dropStrings: true }).includes(ident)) problems.push("a regex literal hid the rest of its line (false negative)");

  return problems.length === 0
    ? {
        state: STATE.PASS,
        detail: `codeFiles=${files.length} productIdentifiers=0 consumerImports=0 cockpitComponents=0`,
        readings: { codeFiles: files.length },
      }
    : { state: STATE.FAIL, detail: problems.join("; ") };
}

// ── RUNNER ───────────────────────────────────────────────────────────────────────────────────

function arm(name, fn) {
  try {
    return { name, ...fn() };
  } catch (err) {
    return { name, state: STATE.FAIL, detail: `arm crashed: ${(err && err.stack) || err}` };
  }
}

export function run(options = {}) {
  const root = path.resolve(options.root ?? REPO_ROOT);
  const docPath = path.resolve(options.docPath ?? path.join(root, DOC_REL));
  const arms = [
    arm("contract-surface", () => armContractSurface()),
    arm("contract-refusals", () => armContractRefusals()),
    arm("receipt-refusals", () => armReceiptRefusals()),
    arm("wiring-not-derivable", () => armWiringNotDerivable()),
    arm("minimal-client", () => armMinimalClient()),
    arm("dependency-graph", () => armDependencyGraph(root)),
    arm("fast-track-independence", () => armFastTrackIndependence(root)),
    arm("doc-consistency", () => armDocConsistency(docPath)),
    arm("no-consumer-product-code", () => armNoConsumerProductCode(root)),
  ];
  const failing = arms.filter((a) => a.state === STATE.FAIL);
  return {
    verdict: failing.length === 0 ? "pass" : "fail",
    exitCode: failing.length === 0 ? 0 : 1,
    arms,
    readings: {
      repoRoot: root,
      doc: path.relative(root, docPath),
      contract: CONTRACT_REL,
      contractVersion: CC.COCKPIT_HANDOFF_CONTRACT_VERSION,
      receiptSchema: CC.COCKPIT_RECEIPT_SCHEMA_VERSION,
      projectionSchema: CC.HANDOFF_PROJECTION_SCHEMA,
      endpoints: CC.HANDOFF_ENDPOINTS.length,
      fields: CC.HANDOFF_FIELD_SEMANTICS.length,
      refusals: P.PROJECTION_REFUSAL_CODES.length,
      receiptKeys: CC.RECEIPT_REQUIRED_KEYS.length,
      errorCodes: CC.HANDOFF_ERROR_CODES.length,
      wiringEvidenceKinds: [...CC.WIRING_EVIDENCE_KINDS],
      admissibleEvidenceKinds: [...CC.ADMISSIBLE_WIRING_EVIDENCE_KINDS],
    },
  };
}

export function render(result) {
  const lines = [];
  lines.push(`pec-010 cockpit handoff · repo=${result.readings.repoRoot}`);
  lines.push(`  doc=${result.readings.doc}`);
  for (const a of result.arms) {
    const mark = a.state === STATE.PASS ? "pass" : "FAIL";
    lines.push(`  [${mark}] ${a.name} — ${a.detail}`);
  }
  lines.push(`verdict: ${result.verdict} (exit ${result.exitCode})`);
  return lines.join("\n");
}

function parseArgs(argv) {
  const options = { check: false, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") options.check = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--doc") options.docPath = argv[++i];
    else if (arg === "--root") options.root = argv[++i];
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    console.error(`pec-010-handoff: ${(err && err.message) || err}`);
    process.exit(2);
  }
  if (options.help) {
    console.log("usage: pec-010-handoff.mjs [--check] [--json] [--doc <path>] [--root <path>]");
    process.exit(0);
  }
  const result = run(options);
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else console.log(render(result));
  process.exit(result.exitCode);
}

const invokedDirectly =
  typeof process.argv[1] === "string" && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) main();

export { arm, parseArgs, main };
