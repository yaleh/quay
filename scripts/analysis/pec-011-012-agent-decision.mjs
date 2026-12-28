// pec-011-012-agent-decision.mjs — the SHARED, segmented checker for the PEC agent-facing track.
//
// ── WHY ONE SCRIPT FOR TWO TASKS ────────────────────────────────────────────────────────────────
// PEC-011 (the context pack an agent receives) and PEC-012 (residual → decision proposal with an
// explicit confirmation) are two halves of ONE hand-off: PEC-012's proposals are built on the same
// residual/claim layer that PEC-011's pack renders, and both name this command in their AC. A
// separate script per task would let the two disagree about what a fixture store looks like. So the
// fixture builders below are shared, each task registers its own SEGMENT, and the runner reports a
// segment that has not landed as `not-evaluated` — never as a pass (硬规则 3b).
//
// ── THE SEGMENTS ────────────────────────────────────────────────────────────────────────────────
//   pec-011  the agent context pack (`packages/quay/src/semantic/graph/agent-context.ts`).
//   pec-012  residual → decision proposal (`packages/quay/src/semantic/decision-proposal.ts`).
//            Registered with `arms: null` by PEC-011 on purpose: the runner then reports
//            `not-evaluated` whether the module is absent or present-but-armless, so the sibling
//            task's AC cannot be satisfied by this script's existence.
//
// ── EXIT CODES (stated, because "not evaluated" must not look like "passed") ───────────────────
//   0  every blocking arm passed
//   1  at least one arm FAILED
//   2  usage
//   3  no arm failed, but at least one blocking arm could not be evaluated (PEC-012 has not landed,
//      or a live sample the arm needs is absent). 3 is NOT a pass: it says the judge could not look.
//
// ── THE pec-011 ARMS (each names the AC/DoD clause it mechanizes) ───────────────────────────────
//   surface              AC2  the pack carries subject / nodes / edges / evidence refs / residuals /
//                             coverage / unknown / generator version, and its closed vocabularies
//                             ARE the contract's (re-derived, never re-typed here).
//   claim-basis          AC2  every claim is `evidenced` (≥1 cited ref re-read), `unverified` (refs
//                             exist, none re-readable) or `proposed` (no refs). A pack that DECLARES
//                             a stronger basis than its own evidence supports is refused.
//   references-reachable DoD1 the cited carriers are re-read by THIS script too (its own file read +
//                             the shared section-span primitive), so a pack that marks something
//                             `reachable` without the text matching is caught. Drift mutation: edit
//                             the cited text ⇒ `reachable` must flip to `unreachable` on both sides.
//   unknown-not-omitted  AC4  absent store / unreadable store / subject not in the store each yield a
//                             distinct coverage state AND a named ledger item; emptying the ledger of
//                             a partial pack is refused.
//   relation-zero        AC4  a store with no relations reports `evaluated` + `count: 0` (an explicit
//                             zero, never an omitted field); a count that disagrees with the edges, or
//                             a non-evaluated state carrying edges, is refused.
//   read-only            AC3  two builds are byte-identical, the store file is byte-identical before
//                             and after, and the module's only subprocess is `git cat-file -e`.
//   doc-consistency      DoD3 the doc's `agent-context-facts` block equals the module's facts, every
//                             error code / unknown aspect / claim basis / scope is named, and no code
//                             token the module does not produce appears in the doc.
//   no-consumer-product-code AC3 the repo holds no ClaudeCodeUI product code — position-based scan
//                             (comments and string bodies stripped), zero import specifiers.
//   live-sample          DoD2 a REAL Quay task slice (and the real plantuml-js report when this host
//                             has it) ingested and read back, with the readings printed.
//   segment-honesty      —    PEC-012 is registered armless and evaluates `not-evaluated`; the
//                             pec-011 segment alone exits 0.
//
// ── CLI ────────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/pec-011-012-agent-decision.mjs --check [--segment pec-011] [--json]

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as A from "../../packages/quay/src/semantic/graph/agent-context.ts";
import * as S from "../../packages/quay/src/semantic/graph/graph-store.ts";
import * as C from "../../packages/quay/src/semantic/graph/claim-residual.ts";
import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
import { parseFrontmatterCompletely } from "../../packages/quay/src/task-parsing.ts";
// `stripSource` is PEC-010's position-based scanner, reused rather than re-written: a second
// comment/string masker is a second opinion about what a "code position" is (硬规则 1/2).
import { stripSource } from "./pec-010-handoff.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");

export const STATE = Object.freeze({ PASS: "pass", FAIL: "fail", NOT_EVALUATED: "not-evaluated" });

const CONTEXT_REL = "packages/quay/src/semantic/graph/agent-context.ts";
const DECISION_REL = "packages/quay/src/semantic/decision-proposal.ts";
const DOC_REL = "docs/references/pec-agent-context.md";
const AT = "2026-12-28T00:00:00.000Z";
const PLANTUML_ROOT = process.env.PLANTUML_JS_ROOT || "/home/yale/work/plantuml-js";
const PLANTUML_RUN_ID = "run-20261227T232252Z-a03121";
const PLANTUML_REPORT = path.join(PLANTUML_ROOT, ".quay", "task-history-reports", PLANTUML_RUN_ID, "report.json");
const REAL_TASK_IDS = ["PEC-002", "PEC-006", "PEC-008", "PEC-010", "PEC-011"];

// ── ARM RESULT HELPERS ─────────────────────────────────────────────────────────────────────────

const pass = (detail, readings) => ({ state: STATE.PASS, detail, ...(readings === undefined ? {} : { readings }) });
const fail = (detail) => ({ state: STATE.FAIL, detail });
const notEvaluated = (detail, blocking = true) => ({ state: STATE.NOT_EVALUATED, detail, blocking });

function codesOf(validation) {
  return validation.issues.map((issue) => issue.code);
}

function refusalDetail(name, validation, expected) {
  const codes = codesOf(validation);
  if (validation.ok) return { state: STATE.FAIL, detail: `${name}: ACCEPTED but must be refused (${expected})` };
  if (!codes.includes(expected)) return { state: STATE.FAIL, detail: `${name}: expected ${expected}, got ${codes.join(",") || "(no codes)"}` };
  return { state: STATE.PASS, detail: `${name} → ${expected}` };
}

// ── FIXTURES (shared with plugin/test/pec-agent-context.test.mjs) ─────────────────────────────

const TEMP_ROOTS = [];

export function tempRootFor(label) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `pec011-${label}-`));
  TEMP_ROOTS.push(root);
  return root;
}

export function cleanupDecisionFixtures() {
  for (const root of TEMP_ROOTS) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* a scratch dir we cannot remove is not a verdict */
    }
  }
  TEMP_ROOTS.length = 0;
}

/** A task file body with the canonical AC section, so both claim-layer adapters have something
 *  real to read. `acLines` become `- [ ] …` items (one claim each). */
export function taskMarkdown(input) {
  const lines = [
    "---",
    `id: ${input.taskId}`,
    `title: ${input.title ?? `fixture ${input.taskId}`}`,
    `status: ${input.status ?? "todo"}`,
    ...(input.goalAc === null ? [] : [`goal_ac: ${input.goalAc ?? "AC-FIXTURE"}`]),
    "---",
    "## Acceptance Criteria",
    "",
    ...(input.acLines ?? ["first criterion", "second criterion"]).map((line) => `- [ ] ${line}`),
    "",
  ];
  return lines.join("\n");
}

/**
 * A workspace with a semantic store plus one or more real-on-disk task files, ingested through the
 * SAME two adapters PEC-006 ships (task node + claim layer). `evidenceRoot` defaults to the same
 * root; a caller can point it elsewhere to exercise the "the carrier is not here" reading.
 */
export function makeWorkspace(label, options = {}) {
  const root = tempRootFor(label);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const created = S.createGraphStore({ root, workspaceScope: `workspace:${label}`, at: AT });
  if (created.state !== "created") throw new Error(`fixture store was not created: ${created.state}`);
  return { root, evidenceRoot: options.evidenceRoot ?? root, store: created.store, taskIds: [] };
}

/** Write a task file under the workspace and ingest BOTH layers (graph node + claim layer). */
export function addTask(ws, input) {
  const rel = `tasks/${input.taskId}.md`;
  const text = input.text ?? taskMarkdown(input);
  fs.writeFileSync(path.join(ws.root, rel), text);
  const nodeSlice = S.sliceFromTaskFile({ text, taskId: input.taskId, filePath: rel });
  const nodeOutcome = S.ingestSlice(ws.store, {
    sourceKey: `task-file:${input.taskId}`,
    sourceFingerprint: S.fingerprintOfText(text),
    slice: nodeSlice,
    at: AT,
  });
  if (nodeOutcome.state !== "applied") throw new Error(`task-node ingest for ${input.taskId} answered ${nodeOutcome.state}: ${nodeOutcome.reason}`);
  const layer = C.sliceFromTaskClaimLayer({ text, taskId: input.taskId, filePath: rel });
  const goalAc = input.goalAc === null ? null : (input.goalAc ?? "AC-FIXTURE");
  const linked = goalAc === null ? layer : C.linkClaimsToGoal(layer, { goalId: goalAc });
  const claimOutcome = S.ingestSlice(ws.store, {
    sourceKey: layer.ledger.sourceKey,
    sourceFingerprint: S.fingerprintOfText(`${text}|claim-layer`),
    slice: linked.slice,
    at: AT,
  });
  if (claimOutcome.state !== "applied") throw new Error(`claim-layer ingest for ${input.taskId} answered ${claimOutcome.state}: ${claimOutcome.reason}`);
  ws.taskIds.push(input.taskId);
  return { text, nodeSlice, claimSlice: linked.slice };
}

/** Add a bare claim node (optionally with hand-written evidence refs) — the shape a model-authored
 *  assertion arrives in when no adapter derived it. */
export function addClaim(ws, input) {
  const outcome = S.ingestSlice(ws.store, {
    sourceKey: `claim:${input.claimId}`,
    sourceFingerprint: S.fingerprintOfText(`claim:${input.claimId}`),
    slice: {
      nodes: [
        {
          id: `claim:${input.claimId}`,
          kind: "claim",
          label: input.text,
          attrs: { claimId: input.claimId, text: input.text },
          evidenceRefs: input.evidenceRefs ?? [],
          temporal: { at: null, datePrecision: "unknown", timeSource: "unknown", reason: "a fixture claim carries no event instant" },
        },
      ],
      relations: [],
      incomplete: [],
    },
    at: AT,
  });
  if (outcome.state !== "applied") throw new Error(`bare claim ingest answered ${outcome.state}: ${outcome.reason}`);
}

/** A theme node plus (optionally) `belongs_to` edges to task nodes, then the store is persisted. */
export function addTheme(ws, input) {
  const nodes = [
    {
      id: `theme:${input.themeId}`,
      kind: "theme",
      label: input.title ?? input.themeId,
      attrs: { key: input.themeId, title: input.title ?? input.themeId, ...(input.taskIds === undefined ? {} : { taskIds: input.taskIds }) },
      evidenceRefs: [],
      temporal: { at: AT, datePrecision: "millisecond", timeSource: "declared", reason: null },
    },
  ];
  const relations = [];
  for (const taskId of input.linkedTaskIds ?? []) {
    relations.push({
      id: `belongs_to:task:${taskId}->theme:${input.themeId}`,
      kind: "belongs_to",
      from: `task:${taskId}`,
      to: `theme:${input.themeId}`,
      evidenceType: "mechanical",
      evidenceRefs: [
        {
          kind: "file",
          path: `tasks/${taskId}.md`,
          excerptHash: S.fingerprintOfText(fs.readFileSync(path.join(ws.root, "tasks", `${taskId}.md`), "utf8")),
          locator: `file:tasks/${taskId}.md`,
        },
      ],
      assertedAt: AT,
      datePrecision: "millisecond",
      note: null,
    });
  }
  const outcome = S.ingestSlice(ws.store, {
    sourceKey: `theme:${input.themeId}`,
    sourceFingerprint: S.fingerprintOfText(`theme:${input.themeId}`),
    slice: { nodes, relations, incomplete: [] },
    at: AT,
  });
  if (outcome.state !== "applied") throw new Error(`theme ingest answered ${outcome.state}: ${outcome.reason}`);
}

export function persist(ws) {
  S.writeGraphStore(ws.root, ws.store, AT);
  return ws.root;
}

/** A workspace with two fixture tasks (each with 2 AC claims), a theme, and a bare claim. */
export function standardWorkspace(label) {
  const ws = makeWorkspace(label);
  addTask(ws, { taskId: "T-ALPHA", acLines: ["alpha one", "alpha two"] });
  addTask(ws, { taskId: "T-BETA", acLines: ["beta one", "beta two"] });
  addTheme(ws, { themeId: "theme-alpha", title: "Alpha theme", linkedTaskIds: ["T-ALPHA"] });
  persist(ws);
  return ws;
}

// ── ARMS: pec-011 ─────────────────────────────────────────────────────────────────────────────

function armSurface() {
  const problems = [];
  const described = A.describeAgentContext();
  if (described.version !== A.AGENT_CONTEXT_SCHEMA_VERSION) problems.push("describeAgentContext().version disagrees with AGENT_CONTEXT_SCHEMA_VERSION");
  for (const key of ["buildAgentContext", "validateAgentContext", "verifyEvidenceRef", "describeAgentContext", "parseAgentContext"]) {
    if (typeof A[key] !== "function") problems.push(`${key} is not exported`);
  }
  // The closed vocabularies are the CONTRACT's, re-derived here rather than re-typed.
  for (const [label, actual, expected] of [
    ["relationStates", described.relationStates, G.RELATION_STATES],
    ["coverageStates", described.coverageStates, G.COVERAGE_STATES],
    ["evidenceKinds", described.evidenceKinds, G.EVIDENCE_KINDS],
  ]) {
    const want = [...expected].sort().join("|");
    const got = [...actual].sort().join("|");
    if (want !== got) problems.push(`${label} drifted from the contract: ${got} != ${want}`);
  }
  if (new Set(A.AGENT_CONTEXT_ERROR_CODES).size !== A.AGENT_CONTEXT_ERROR_CODES.length) problems.push("AGENT_CONTEXT_ERROR_CODES has duplicate members");

  const ws = standardWorkspace("surface");
  const pack = A.buildAgentContext({ root: ws.root, generatedAt: AT });
  for (const key of ["schema", "generatedAt", "generator", "scope", "subject", "themes", "nodes", "edges", "claims", "residuals", "evidence", "relations", "coverage", "unknown", "referenceSummary", "authority"]) {
    if (!Object.prototype.hasOwnProperty.call(pack, key)) problems.push(`pack is missing required key "${key}"`);
  }
  if (pack.generator.versions.context !== A.AGENT_CONTEXT_SCHEMA_VERSION) problems.push("the pack does not record its own generator version");
  if (pack.generator.versions.contract !== G.GRAPH_CONTRACT_VERSION) problems.push("the pack does not record the graph contract version it read");
  const validation = A.validateAgentContext(pack);
  if (!validation.ok) problems.push(`the standard pack does not validate: ${codesOf(validation).join(",")}`);
  // Byte-level JSON round-trip: the pack is data, not a class instance.
  const roundTrip = A.parseAgentContext(JSON.stringify(pack));
  if (!roundTrip.ok || roundTrip.pack === null) problems.push(`JSON round-trip refused: ${codesOf(roundTrip).join(",")}`);
  // A pack from another version is refused.
  if (!codesOf(A.validateAgentContext({ ...structuredClone(pack), schema: "quay-pec-agent-context/v0" })).includes("CONTEXT_SCHEMA_UNSUPPORTED")) {
    problems.push("a pack declaring another schema version was accepted");
  }
  for (const taskId of ws.taskIds) {
    if (!pack.nodes.some((node) => node.id === `task:${taskId}`)) problems.push(`task node task:${taskId} is absent from the pack`);
  }
  return problems.length === 0
    ? pass(
        `schema=${pack.schema} nodes=${pack.coverage.counts.nodes} edges=${pack.coverage.counts.edges} claims=${pack.coverage.counts.claims} themes=${pack.coverage.counts.themes} evidence=${pack.referenceSummary.total} errors=${A.AGENT_CONTEXT_ERROR_CODES.length}`,
        { versions: pack.generator.versions, counts: pack.coverage.counts },
      )
    : fail(problems.join("; "));
}

function armClaimBasis() {
  const problems = [];
  const lines = [];
  const ws = standardWorkspace("basis");
  // (a) EVIDENCED: derived AC claims cite their own line.
  addClaim(ws, { claimId: "bare", text: "a model statement with no carrier at all" });
  // (b) UNVERIFIED: cites a task file that exists in no workspace root.
  addClaim(ws, {
    claimId: "elsewhere",
    text: "cites a carrier that is not here",
    evidenceRefs: [
      {
        kind: "task-section",
        taskId: "T-ELSEWHERE",
        section: "Acceptance Criteria",
        startLine: 1,
        endLine: 1,
        excerptHash: `sha256:${"0".repeat(64)}`,
        locator: "task:T-ELSEWHERE#Acceptance Criteria@L1-L1",
      },
    ],
  });
  persist(ws);

  const pack = A.buildAgentContext({ root: ws.root, generatedAt: AT });
  const byId = new Map(pack.claims.map((claim) => [claim.id, claim]));
  const evidenced = pack.claims.filter((claim) => claim.basis === "evidenced");
  const proposed = byId.get("claim:bare");
  const unverified = byId.get("claim:elsewhere");
  if (evidenced.length === 0) problems.push("no claim reached `evidenced` — the predicate has no positive sample");
  if (!proposed) problems.push("the bare claim is missing from the pack");
  else if (proposed.basis !== "proposed") problems.push(`a claim with no refs read ${proposed.basis}, must be proposed`);
  else if (proposed.evidenceRefs.length !== 0) problems.push("the proposed claim invented evidence refs");
  if (!unverified) problems.push("the elsewhere claim is missing from the pack");
  else if (unverified.basis !== "unverified") problems.push(`a claim whose only ref is unreachable read ${unverified.basis}, must be unverified (not proposed, not evidenced)`);
  lines.push(`evidenced=${evidenced.length} unverified=${pack.claims.filter((claim) => claim.basis === "unverified").length} proposed=${pack.claims.filter((claim) => claim.basis === "proposed").length}`);

  const validation = A.validateAgentContext(pack);
  if (!validation.ok) problems.push(`the honest pack does not validate: ${codesOf(validation).join(",")}`);

  // MUTATION 1: declare `evidenced` over an unreachable ref.
  const forced = structuredClone(pack);
  const target = forced.claims.find((claim) => claim.id === "claim:elsewhere");
  target.basis = "evidenced";
  const forcedCodes = codesOf(A.validateAgentContext(forced));
  lines.push(`forced evidenced ⇒ ${forcedCodes.join(",") || "(accepted)"}`);
  if (!forcedCodes.includes("CONTEXT_CLAIM_BASIS_MISDECLARED")) problems.push("a claim declaring evidenced over unreachable refs was ACCEPTED");

  // MUTATION 2: declare `proposed` on a claim that HAS refs (the mirror direction).
  const demoted = structuredClone(pack);
  const real = demoted.claims.find((claim) => claim.basis === "evidenced");
  if (real === undefined) problems.push("no evidenced claim to demote — the mirror mutation has no subject");
  else {
    real.basis = "proposed";
    if (!codesOf(A.validateAgentContext(demoted)).includes("CONTEXT_CLAIM_BASIS_MISDECLARED")) problems.push("a claim declaring proposed while carrying reachable refs was ACCEPTED");
  }

  // MUTATION 3: drop the evidence check a claim depends on.
  const dropped = structuredClone(pack);
  const refLocator = dropped.claims.find((claim) => claim.basis === "evidenced")?.evidenceRefs?.[0]?.locator;
  dropped.evidence = dropped.evidence.filter((check) => check.locator !== refLocator);
  dropped.referenceSummary = {
    total: dropped.evidence.length,
    reachable: dropped.evidence.filter((check) => check.state === "reachable").length,
    unreachable: dropped.evidence.filter((check) => check.state === "unreachable").length,
    notEvaluated: dropped.evidence.filter((check) => check.state === "not-evaluated").length,
  };
  const droppedCodes = codesOf(A.validateAgentContext(dropped));
  if (!droppedCodes.includes("CONTEXT_EVIDENCE_CHECK_MISSING")) problems.push("a claim citation with no evidence check was ACCEPTED");

  return problems.length === 0
    ? pass(`${lines.join(" · ")}`, {
        evidenced: evidenced.length,
        unverified: pack.claims.filter((claim) => claim.basis === "unverified").length,
        proposed: pack.claims.filter((claim) => claim.basis === "proposed").length,
      })
    : fail(problems.join("; "));
}

/** THIS script's own re-read, deliberately not calling the module's checker: read the carrier, cut
 *  the cited extract, hash it. Two implementations agreeing is the reading; one implementation
 *  grading itself is not (硬规则 4).
 */
function independentReRead(ref, evidenceRoot) {
  try {
    if (ref.kind === "task-section") {
      const file = path.join(evidenceRoot, "tasks", `${ref.taskId}.md`);
      const text = fs.readFileSync(file, "utf8");
      const parsed = S.parseTaskFileText(text);
      const lines = text.split(/\r?\n/);
      const candidates = [];
      if (Number.isInteger(ref.startLine) && Number.isInteger(ref.endLine) && ref.endLine >= ref.startLine) {
        candidates.push(lines.slice(ref.startLine - 1, ref.endLine).join("\n"));
        if (ref.startLine !== ref.endLine) candidates.push(lines.slice(ref.startLine, ref.endLine).join("\n"));
      }
      const span = S.sectionSpan(parsed.body, ref.section);
      if (span !== null) candidates.push(span.body);
      return candidates.some((candidate) => S.fingerprintOfText(candidate) === ref.excerptHash);
    }
    if (ref.kind === "file") {
      return S.fingerprintOfText(fs.readFileSync(path.join(evidenceRoot, ref.path), "utf8")) === ref.excerptHash;
    }
  } catch {
    return false;
  }
  return null; // this script has no independent re-read for the remaining kinds
}

function armReferencesReachable() {
  const problems = [];
  const lines = [];
  const ws = standardWorkspace("refs");
  persist(ws);
  const pack = A.buildAgentContext({ root: ws.root, evidenceRoot: ws.evidenceRoot, generatedAt: AT });

  if (pack.referenceSummary.total === 0) return fail("the fixture produced zero cited refs — a zero here would mean nothing (硬规则 2)");
  if (pack.referenceSummary.reachable === 0) problems.push("no cited ref re-read successfully — the reachability predicate has no positive sample");

  // Every compliant ref must survive an INDEPENDENT re-read. (Kinds this script cannot re-read —
  // session-message / report-section / gate-event — are skipped, and the count is printed.)
  let crossChecked = 0;
  let skipped = 0;
  for (const claim of pack.claims) {
    for (const ref of claim.evidenceRefs) {
      const check = pack.evidence.find((entry) => entry.locator === ref.locator);
      if (check === undefined) {
        problems.push(`claim ${claim.id} cites ${ref.locator} with no check row`);
        continue;
      }
      const independent = independentReRead(ref, ws.evidenceRoot);
      if (independent === null) {
        skipped += 1;
        continue;
      }
      crossChecked += 1;
      if (check.state === "reachable" && independent === false) {
        problems.push(`the pack marked ${ref.locator} reachable but this script's own re-read disagrees (${check.detail})`);
      }
      if (check.state === "unreachable" && independent === true) {
        problems.push(`the pack marked ${ref.locator} unreachable but the text still matches on disk`);
      }
    }
  }
  lines.push(`crossChecked=${crossChecked} skipped(kind-without-independent-reader)=${skipped} reachable=${pack.referenceSummary.reachable}`);

  // DRIFT: change the cited text on disk. Both the module and this script must notice.
  const firstClaim = pack.claims.find((claim) => claim.basis === "evidenced" && claim.evidenceRefs.some((ref) => ref.kind === "task-section"));
  if (firstClaim === undefined) {
    problems.push("no task-section-backed claim to drift — the mutation has no subject");
  } else {
    const ref = firstClaim.evidenceRefs.find((entry) => entry.kind === "task-section");
    const file = path.join(ws.root, "tasks", `${ref.taskId}.md`);
    const original = fs.readFileSync(file, "utf8");
    // Change the CITED line itself (an AC line is cited line-exactly), not some unrelated tail —
    // appending to the file would leave a single-line ref genuinely reachable and the "mutation"
    // would prove nothing.
    const fileLines = original.split(/\r?\n/);
    const citedIndex = ref.startLine - 1;
    if (!Number.isInteger(citedIndex) || citedIndex < 0 || citedIndex >= fileLines.length) {
      problems.push(`the cited span ${ref.startLine}-${ref.endLine} is outside the ${fileLines.length}-line fixture`);
    } else {
      fileLines[citedIndex] = `${fileLines[citedIndex]} (edited after the citation was recorded)`;
      fs.writeFileSync(file, fileLines.join("\n"));
      const drifted = A.buildAgentContext({ root: ws.root, evidenceRoot: ws.evidenceRoot, generatedAt: AT });
      const driftedCheck = drifted.evidence.find((entry) => entry.locator === ref.locator);
      const driftedClaim = drifted.claims.find((claim) => claim.id === firstClaim.id);
      lines.push(`drift ⇒ state=${driftedCheck?.state} claimBasis=${driftedClaim?.basis}`);
      if (driftedCheck === undefined || driftedCheck.state !== "unreachable") {
        problems.push(`after the cited text changed, ${ref.locator} read ${driftedCheck?.state} (must be unreachable — a check that cannot go red is not a check)`);
      }
      if (driftedClaim !== undefined && driftedClaim.basis !== "unverified") {
        problems.push(`after drift the claim read ${driftedClaim.basis} (must be unverified: refs exist, none re-readable)`);
      }
      if (independentReRead(ref, ws.evidenceRoot) !== false) problems.push("this script's own re-read still matched after drift — the cross-check is not reading the file");
      fs.writeFileSync(file, original);
      const restored = A.buildAgentContext({ root: ws.root, evidenceRoot: ws.evidenceRoot, generatedAt: AT });
      if (restored.evidence.find((entry) => entry.locator === ref.locator)?.state !== "reachable") {
        problems.push("restoring the text did not restore `reachable` — the check carries state between runs");
      }
    }
  }

  // A ref pointing outside the evidence root is `not-evaluated` (could not look), never `unreachable`.
  const elsewhere = pack.evidence.filter((check) => check.state === "not-evaluated");
  lines.push(`notEvaluatedRefs=${elsewhere.length}`);

  return problems.length === 0 ? pass(lines.join(" · "), { crossChecked, skipped, referenceSummary: pack.referenceSummary }) : fail(problems.join("; "));
}

function armUnknownNotOmitted() {
  const problems = [];
  const lines = [];

  // (a) NO STORE: coverage `none`, relations `missing`, ledger names the store, subject not evaluated.
  const emptyRoot = tempRootFor("empty");
  const absent = A.buildAgentContext({ root: emptyRoot, generatedAt: AT });
  lines.push(`absent ⇒ coverage=${absent.coverage.state} relations=${absent.relations.state} subject=${absent.subject.state} unknown=${absent.unknown.length}`);
  if (absent.coverage.state !== "none") problems.push(`an absent store read coverage=${absent.coverage.state}, must be none`);
  if (absent.relations.state !== "missing") problems.push(`an absent store read relations=${absent.relations.state}, must be missing (no relation layer ≠ zero relations)`);
  if (absent.unknown.length === 0) problems.push("an absent store produced an empty unknown ledger");
  if (absent.subject.state === "resolved") problems.push("an absent store resolved a subject");
  if (!A.validateAgentContext(absent).ok) problems.push(`the absent-store pack does not validate: ${codesOf(A.validateAgentContext(absent)).join(",")}`);

  // (b) UNREADABLE STORE: coverage `unknown`, relations `unknown` — not `none`, not `missing`.
  const brokenRoot = tempRootFor("broken");
  fs.mkdirSync(path.join(brokenRoot, ".quay", "semantic-graph"), { recursive: true });
  fs.writeFileSync(S.storeFileFor(brokenRoot), "{ not json");
  const broken = A.buildAgentContext({ root: brokenRoot, generatedAt: AT });
  lines.push(`unreadable ⇒ coverage=${broken.coverage.state} relations=${broken.relations.state}`);
  if (broken.coverage.state !== "unknown") problems.push(`an unreadable store read coverage=${broken.coverage.state}, must be unknown`);
  if (broken.relations.state !== "unknown") problems.push(`an unreadable store read relations=${broken.relations.state}, must be unknown`);
  if (!A.validateAgentContext(broken).ok) problems.push(`the unreadable-store pack does not validate: ${codesOf(A.validateAgentContext(broken)).join(",")}`);

  // (c) SUBJECT NOT IN THE STORE: `unresolved` + `out-of-coverage`, never an empty resolved topic.
  const ws = standardWorkspace("scope");
  for (const [kind, query] of [
    ["theme", { themeId: "no-such-theme" }],
    ["task", { taskId: "NO-SUCH-TASK" }],
  ]) {
    const pack = A.buildAgentContext({ root: ws.root, scope: { kind, ...query }, generatedAt: AT });
    lines.push(`${kind}-missing ⇒ coverage=${pack.coverage.state} subject=${pack.subject.state} relations=${pack.relations.state}`);
    if (pack.subject.state !== "unresolved") problems.push(`a missing ${kind} read subject.state=${pack.subject.state}, must be unresolved`);
    if (pack.coverage.state !== "none") problems.push(`a missing ${kind} read coverage=${pack.coverage.state}, must be none`);
    if (pack.relations.state !== "out-of-coverage") problems.push(`a missing ${kind} read relations=${pack.relations.state}, must be out-of-coverage`);
    if (!pack.unknown.some((item) => item.aspect === "scope")) problems.push(`a missing ${kind} did not record a scope unknown item`);
    if (pack.nodes.length !== 0 || pack.claims.length !== 0) problems.push(`a missing ${kind} fabricated rows`);
    if (!A.validateAgentContext(pack).ok) problems.push(`the missing-${kind} pack does not validate: ${codesOf(A.validateAgentContext(pack)).join(",")}`);
  }

  // (d) A task scope carries that task's AC claims even though the claims hang off the GOAL.
  const taskPack = A.buildAgentContext({ root: ws.root, scope: { kind: "task", taskId: "T-ALPHA" }, generatedAt: AT });
  lines.push(`task-scope claims=${taskPack.claims.length} edges=${taskPack.coverage.counts.edges}`);
  if (taskPack.claims.length === 0) problems.push("a task scope carried none of that task's AC claims");
  if (!taskPack.claims.every((claim) => claim.id.startsWith("claim:T-ALPHA#"))) problems.push("the task scope pulled in another task's claims");

  // (e) MUTATION: empty the ledger of a partial pack.
  const partial = A.buildAgentContext({ root: ws.root, scope: { kind: "task", taskId: "T-ALPHA" }, generatedAt: AT });
  if (partial.coverage.state === "full") problems.push("the task-scope pack read full coverage — the ledger mutation has no partial subject");
  const emptied = structuredClone(partial);
  emptied.unknown = [];
  if (!codesOf(A.validateAgentContext(emptied)).includes("CONTEXT_UNKNOWN_LEDGER_MISSING")) {
    problems.push("a non-full coverage with an empty unknown ledger was ACCEPTED");
  }
  // (f) MUTATION: a boolean in a state position.
  const booleanState = structuredClone(partial);
  booleanState.relations.state = false;
  if (!codesOf(A.validateAgentContext(booleanState)).includes("CONTEXT_BOOLEAN_STATE_NOT_ALLOWED")) {
    problems.push("a boolean relation state was ACCEPTED");
  }
  // (g) MUTATION: remove the ledger entirely.
  const withoutLedger = structuredClone(partial);
  delete withoutLedger.unknown;
  if (!codesOf(A.validateAgentContext(withoutLedger)).includes("CONTEXT_MISSING_FIELD")) {
    problems.push("a pack with no unknown ledger at all was ACCEPTED");
  }

  return problems.length === 0 ? pass(lines.join(" · "), { absent: absent.coverage.state, unreadable: broken.coverage.state }) : fail(problems.join("; "));
}

function armRelationZero() {
  const problems = [];
  const lines = [];
  const ws = makeWorkspace("zero");
  // ONE task, ONE theme linked to it (so one relation), and a second theme with NO relation at all.
  addTask(ws, { taskId: "T-ZERO", acLines: ["zero one"] });
  addTheme(ws, { themeId: "theme-linked", title: "Linked", linkedTaskIds: ["T-ZERO"] });
  addTheme(ws, { themeId: "theme-bare", title: "Bare" });
  persist(ws);

  const linkedPack = A.buildAgentContext({ root: ws.root, scope: { kind: "theme", themeId: "theme-linked" }, generatedAt: AT });
  lines.push(`linked ⇒ relations=${linkedPack.relations.state} count=${linkedPack.relations.count} edges=${linkedPack.edges.length}`);
  if (linkedPack.relations.state !== "evaluated") problems.push(`a readable theme read relations=${linkedPack.relations.state}`);
  if (linkedPack.relations.count !== linkedPack.edges.length) problems.push("an evaluated relation count disagrees with the edges it carries");

  // The bare theme is in the store, its scope resolves, and it genuinely has NO relations.
  const barePack = A.buildAgentContext({ root: ws.root, scope: { kind: "theme", themeId: "theme-bare" }, generatedAt: AT });
  lines.push(`bare ⇒ relations=${barePack.relations.state} count=${JSON.stringify(barePack.relations.count)} edges=${barePack.edges.length} coverage=${barePack.coverage.state}`);
  if (barePack.subject.state !== "resolved") problems.push(`the bare theme did not resolve (${barePack.subject.state}) — the zero reading would be about the wrong thing`);
  if (barePack.relations.state !== "evaluated") problems.push(`a theme with no relations read ${barePack.relations.state}, must be evaluated (judged zero)`);
  if (barePack.relations.count !== 0) problems.push(`a theme with no relations read count=${JSON.stringify(barePack.relations.count)}, must be an explicit 0`);
  if (!A.validateAgentContext(barePack).ok) problems.push(`the zero-relation pack does not validate: ${codesOf(A.validateAgentContext(barePack)).join(",")}`);

  // MUTATIONS: a miscount, and a non-evaluated state carrying edges.
  const miscounted = structuredClone(linkedPack);
  miscounted.relations.count = miscounted.edges.length + 1;
  if (!codesOf(A.validateAgentContext(miscounted)).includes("CONTEXT_RELATION_READING_INVALID")) problems.push("a relation count that disagrees with its edges was ACCEPTED");
  const carrying = structuredClone(linkedPack);
  carrying.relations.state = "missing";
  carrying.relations.count = null;
  carrying.relations.reason = "doctored";
  if (!codesOf(A.validateAgentContext(carrying)).includes("CONTEXT_RELATION_READING_INVALID")) problems.push("a non-evaluated relation state carrying edges was ACCEPTED");
  const omitted = structuredClone(linkedPack);
  delete omitted.relations;
  if (!codesOf(A.validateAgentContext(omitted)).includes("CONTEXT_MISSING_FIELD")) problems.push("a pack with no relations reading at all was ACCEPTED");

  return problems.length === 0 ? pass(lines.join(" · "), { linked: linkedPack.relations, bare: barePack.relations }) : fail(problems.join("; "));
}

function armReadOnly() {
  const problems = [];
  const ws = standardWorkspace("readonly");
  const storeFile = S.storeFileFor(ws.root);
  const before = fs.readFileSync(storeFile, "utf8");
  const first = A.buildAgentContext({ root: ws.root, generatedAt: AT });
  const second = A.buildAgentContext({ root: ws.root, generatedAt: AT });
  const after = fs.readFileSync(storeFile, "utf8");
  if (before !== after) problems.push("building a pack changed the store file on disk");
  if (JSON.stringify(first) !== JSON.stringify(second)) problems.push("two builds over the same store produced different packs (a clock or an ordering leak)");
  const taskFiles = ws.taskIds.map((taskId) => fs.readFileSync(path.join(ws.root, "tasks", `${taskId}.md`), "utf8"));
  A.buildAgentContext({ root: ws.root, generatedAt: AT });
  ws.taskIds.forEach((taskId, index) => {
    if (fs.readFileSync(path.join(ws.root, "tasks", `${taskId}.md`), "utf8") !== taskFiles[index]) problems.push(`building a pack changed tasks/${taskId}.md`);
  });

  // Position-based source scan (comments stripped): no write API, no task/goal mutation verb.
  const source = fs.readFileSync(path.join(REPO_ROOT, CONTEXT_REL), "utf8");
  const code = stripSource(source, { dropStrings: true });
  // String bodies are KEPT here: the only permitted subprocess is a `git` probe, and `"git"` is a
  // string literal — dropping string bodies would make the probe invisible and the guard vacuous.
  const withStrings = stripSource(source);
  const writeApis = ["writeFileSync", "writeFile", "appendFileSync", "appendFile", "mkdirSync", "rmSync", "unlinkSync", "createWriteStream", "renameSync", "copyFileSync", "truncateSync"];
  for (const api of writeApis) {
    if (new RegExp(`\\b${api}\\s*\\(`).test(code)) problems.push(`the module calls ${api} — a context pack writes nothing`);
  }
  for (const verb of ["task_write", "goal_write", "lifecycle_complete", "task_check"]) {
    if (new RegExp(`\\b${verb}\\b`).test(code)) problems.push(`the module references the mutating verb ${verb}`);
  }
  const spawns = [...withStrings.matchAll(/\bspawnSync\s*\(\s*"([^"]+)"/g)].map((match) => match[1]);
  if (spawns.length === 0) problems.push("no subprocess was found — the git probe should be the only one");
  for (const binary of spawns) if (binary !== "git") problems.push(`the module spawns ${binary}; the only permitted subprocess is a read-only git probe`);
  if (spawns.length > 1) problems.push(`the module spawns ${spawns.length} subprocesses; exactly one git cat-file probe is permitted`);
  const gitCalls = [...withStrings.matchAll(/spawnSync\s*\(\s*"git"\s*,\s*\[([^\]]*)\]/g)].map((match) => match[1]);
  if (gitCalls.length !== 1) problems.push(`expected exactly one git probe, found ${gitCalls.length}`);
  else {
    const args = gitCalls[0];
    for (const required of ['"cat-file"', '"-e"', '"-C"']) {
      if (!args.includes(required)) problems.push(`the git probe is missing ${required} (args: ${args.replace(/\s+/g, " ").trim()})`);
    }
  }

  if (!first.authority || first.authority.writes.length !== 0) problems.push("the pack declares write authority");
  const stuffed = structuredClone(first);
  stuffed.authority.mutatesTasks = true;
  if (!codesOf(A.validateAgentContext(stuffed)).includes("CONTEXT_AUTHORITY_NOT_READ_ONLY")) problems.push("a pack declaring mutatesTasks:true was ACCEPTED");

  return problems.length === 0
    ? pass(`store bytes stable, two builds byte-identical, task files untouched, one git probe, writes=[]`, { bytes: before.length })
    : fail(problems.join("; "));
}

function parseFactsBlock(markdown, name) {
  const match = markdown.match(new RegExp("```text " + name + "\\r?\\n([\\s\\S]*?)```"));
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

export { parseFactsBlock };

function armDocConsistency() {
  let markdown;
  try {
    markdown = fs.readFileSync(path.join(REPO_ROOT, DOC_REL), "utf8");
  } catch (err) {
    return fail(`cannot read ${DOC_REL}: ${(err && err.message) || err}`);
  }
  const problems = [];
  const facts = parseFactsBlock(markdown, "agent-context-facts");
  if (!facts) problems.push(`the doc has no parseable \`agent-context-facts\` block`);
  else {
    for (const [key, expected] of Object.entries(A.AGENT_CONTEXT_DOC_FACTS)) {
      if (!Object.prototype.hasOwnProperty.call(facts, key)) problems.push(`fact "${key}" is missing from the doc`);
      else if (facts[key] !== expected) problems.push(`fact "${key}": doc says ${JSON.stringify(facts[key])}, module says ${JSON.stringify(expected)}`);
    }
    for (const key of Object.keys(facts)) {
      if (!Object.prototype.hasOwnProperty.call(A.AGENT_CONTEXT_DOC_FACTS, key)) problems.push(`fact "${key}" exists in the doc but not in AGENT_CONTEXT_DOC_FACTS`);
    }
  }

  const required = [
    ...A.AGENT_CONTEXT_ERROR_CODES,
    ...A.CONTEXT_UNKNOWN_ASPECTS,
    ...A.CONTEXT_CLAIM_BASES,
    ...A.CONTEXT_SCOPES,
    ...A.CONTEXT_SUBJECT_STATES,
    ...A.EVIDENCE_REF_STATES,
    ...A.AGENT_CONTEXT_CONSUMER.taskCreation,
  ];
  const missing = required.filter((token) => !markdown.includes(token));
  if (missing.length > 0) problems.push(`the doc does not name: ${missing.slice(0, 8).join(" | ")}${missing.length > 8 ? ` (+${missing.length - 8} more)` : ""}`);

  const exported = new Set(Object.keys(A));
  const documented = new Set(markdown.match(/\b(?:AGENT_CONTEXT|CONTEXT)_[A-Z0-9_]+\b/g) ?? []);
  const unknown = [...documented].filter((token) => !A.AGENT_CONTEXT_ERROR_CODES.includes(token) && !exported.has(token) && !A.CONTEXT_UNKNOWN_ASPECTS.includes(token));
  if (unknown.length > 0) problems.push(`the doc names tokens the module does not produce: ${unknown.join(",")}`);

  return problems.length === 0
    ? pass(`facts=${Object.keys(A.AGENT_CONTEXT_DOC_FACTS).length} namedTokens=${required.length} errorCodes=${A.AGENT_CONTEXT_ERROR_CODES.length} docTokens=${documented.size}`, { docFacts: facts })
    : fail(problems.join("; "));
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

function armNoConsumerProductCode() {
  const problems = [];
  const files = walkCodeFiles(REPO_ROOT);
  if (files.length === 0) return fail("the code walk found 0 files — a zero count here would mean nothing");
  const identifiers = ["evolutionRoute", "draftSubmitPort", "CockpitPanel", "THSR"];
  const hits = [];
  const imports = [];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const code = stripSource(source, { dropStrings: true });
    for (const identifier of identifiers) {
      if (new RegExp(`\\b${identifier}\\b`).test(code)) hits.push(`${path.relative(REPO_ROOT, file)}:${identifier}`);
    }
    if (/(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'][^"']*claudecodeui[^"']*["']/.test(stripSource(source))) {
      imports.push(path.relative(REPO_ROOT, file));
    }
  }
  if (hits.length > 0) problems.push(`ClaudeCodeUI product identifiers in Quay code: ${hits.join(",")}`);
  if (imports.length > 0) problems.push(`imports of the consumer's package: ${imports.join(",")}`);

  // Dry run (硬规则 2): the identifier predicate must bite on a known-true sample, and must not
  // manufacture a false negative inside a template expression.
  const sample = `const a = ${identifiers[0]}(x);`;
  if (!stripSource(sample, { dropStrings: true }).includes(identifiers[0])) problems.push("the identifier scan cannot see a real call site");

  const doc = fs.readFileSync(path.join(REPO_ROOT, DOC_REL), "utf8");
  for (const statement of [A.AGENT_CONTEXT_CONSUMER.taskCreation, A.AGENT_CONTEXT_CONSUMER.trigger, A.AGENT_CONTEXT_CONSUMER.acceptanceResponsibility]) {
    if (!doc.includes(statement)) problems.push(`the doc does not carry the external ownership statement: ${statement.slice(0, 60)}…`);
  }
  return problems.length === 0
    ? pass(`codeFiles=${files.length} productIdentifiers=0 consumerImports=0 · ownership statements present`)
    : fail(problems.join("; "));
}

function armLiveSample() {
  const problems = [];
  const readings = {};
  const ws = makeWorkspace("live");
  let ingested = 0;
  for (const taskId of REAL_TASK_IDS) {
    const file = path.join(REPO_ROOT, "tasks", `${taskId}.md`);
    if (!fs.existsSync(file)) continue;
    // The task files live in the REPO; the pack's evidence root is the repo, the store is scratch.
    addTask(ws, { taskId, text: fs.readFileSync(file, "utf8"), goalAc: null });
    addTaskGoals(ws, taskId, fs.readFileSync(file, "utf8"));
    ingested += 1;
  }
  if (ingested === 0) return notEvaluated("no real Quay task file is present in this checkout — there is no real slice to read", true);
  persist(ws);
  const pack = A.buildAgentContext({ root: ws.root, evidenceRoot: REPO_ROOT, generatedAt: AT });
  readings.quaySlice = {
    tasks: ws.taskIds,
    coverage: pack.coverage.state,
    nodes: pack.coverage.counts.nodes,
    edges: pack.coverage.counts.edges,
    claims: pack.coverage.counts.claims,
    bases: pack.claims.reduce((acc, claim) => ({ ...acc, [claim.basis]: (acc[claim.basis] ?? 0) + 1 }), {}),
    referenceSummary: pack.referenceSummary,
    relations: pack.relations,
    unknownSample: pack.unknown.slice(0, 3).map((item) => `${item.aspect}:${item.item}`),
  };
  if (pack.claims.length === 0) problems.push("the real task slice produced no claims");
  if (pack.referenceSummary.reachable === 0) problems.push("no real evidence ref re-read successfully");
  if (!A.validateAgentContext(pack).ok) problems.push(`the real-slice pack does not validate: ${codesOf(A.validateAgentContext(pack)).join(",")}`);
  if (pack.coverage.state !== "full") problems.push(`the real Quay slice read coverage=${pack.coverage.state} (all its carriers are in this repo)`);
  if (pack.claims.some((claim) => claim.basis !== "evidenced")) problems.push("a real task-file claim was not evidenced — its own AC line is its carrier");

  // The real plantuml-js report, when this host has it: the only real carrier with claim-layer
  // residuals. Absent ⇒ recorded, not a failure (the Quay slice above is the blocking sample).
  if (fs.existsSync(PLANTUML_REPORT)) {
    try {
      const reportRoot = tempRootFor("report");
      const created = S.createGraphStore({ root: reportRoot, workspaceScope: "workspace:pec011-report", at: AT });
      const report = JSON.parse(fs.readFileSync(PLANTUML_REPORT, "utf8"));
      const layer = C.sliceFromReportClaimLayer({ report, reportRunId: PLANTUML_RUN_ID });
      const outcome = S.ingestSlice(created.store, { sourceKey: layer.ledger.sourceKey, sourceFingerprint: S.fingerprintOfText(JSON.stringify(report)), slice: layer.slice, at: AT });
      if (outcome.state !== "applied") throw new Error(`report ingest answered ${outcome.state}: ${outcome.reason}`);
      S.writeGraphStore(reportRoot, created.store, AT);
      const reportPack = A.buildAgentContext({ root: reportRoot, evidenceRoot: PLANTUML_ROOT, generatedAt: AT });
      readings.plantumlSlice = {
        report: PLANTUML_REPORT,
        claims: reportPack.coverage.counts.claims,
        residuals: reportPack.coverage.counts.residuals,
        residualStates: reportPack.residuals.reduce((acc, residual) => ({ ...acc, [residual.closure]: (acc[residual.closure] ?? 0) + 1 }), {}),
        coverage: reportPack.coverage.state,
        referenceSummary: reportPack.referenceSummary,
      };
      if (reportPack.residuals.length === 0) problems.push("the real report produced no residual");
      if (!A.validateAgentContext(reportPack).ok) problems.push(`the report pack does not validate: ${codesOf(A.validateAgentContext(reportPack)).join(",")}`);
    } catch (err) {
      problems.push(`the real report exists but could not be read: ${(err && err.message) || err}`);
    }
  } else {
    readings.plantumlSlice = { report: PLANTUML_REPORT, state: "not-present-on-this-host" };
  }

  const plantuml = readings.plantumlSlice.state
    ? readings.plantumlSlice.state
    : `coverage=${readings.plantumlSlice.coverage} claims=${readings.plantumlSlice.claims} residuals=${readings.plantumlSlice.residuals} refs=${JSON.stringify(readings.plantumlSlice.referenceSummary)}`;
  return problems.length === 0
    ? pass(
        `quay-slice tasks=${readings.quaySlice.tasks.length} nodes=${readings.quaySlice.nodes} edges=${readings.quaySlice.edges} claims=${readings.quaySlice.claims} bases=${JSON.stringify(readings.quaySlice.bases)} refs=${JSON.stringify(readings.quaySlice.referenceSummary)} · plantuml ${plantuml}`,
        readings,
      )
    : fail(problems.join("; "));
}

/** Ingest the claim layer with its goal link, reading goal_ac off the real frontmatter. */
function addTaskGoals(ws, taskId, text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return;
  const frontmatter = parseFrontmatterCompletely(match[1]);
  const goalAc = typeof frontmatter.goal_ac === "string" ? frontmatter.goal_ac : null;
  if (goalAc === null) return;
  // The task-node + claim-layer ingests already happened in `addTask`; here the goal is already a
  // node, so `linkClaimsToGoal` only needs to assert the supports edges. Re-ingest the linked slice
  // under its own source key so the edges land without rewriting the claim rows.
  const layer = C.sliceFromTaskClaimLayer({ text, taskId, filePath: `tasks/${taskId}.md` });
  const linked = C.linkClaimsToGoal(layer, { goalId: goalAc });
  const outcome = S.ingestSlice(ws.store, {
    sourceKey: `${layer.ledger.sourceKey}#goal-link`,
    sourceFingerprint: S.fingerprintOfText(`${text}|goal-link|${goalAc}`),
    slice: { nodes: [], relations: linked.slice.relations, incomplete: [] },
    at: AT,
  });
  if (outcome.state !== "applied") throw new Error(`goal-link ingest for ${taskId} answered ${outcome.state}: ${outcome.reason}`);
}

function armSegmentHonesty() {
  const problems = [];
  const pec011 = SEGMENTS.find((segment) => segment.id === "pec-011");
  const pec012 = SEGMENTS.find((segment) => segment.id === "pec-012");
  if (!pec011) problems.push("the pec-011 segment is not registered");
  if (!pec012) problems.push("the pec-012 segment is not registered");
  if (pec012 && pec012.arms !== null) problems.push("PEC-012 registered arms from PEC-011's change — its AC must be earned by its own implementation");
  if (pec012) {
    const evaluated = evaluateSegment(pec012);
    const states = evaluated.arms.map((arm) => arm.state);
    if (states.includes(STATE.PASS)) problems.push("the unlanded pec-012 segment reported a PASS");
    if (!states.includes(STATE.NOT_EVALUATED)) problems.push("the unlanded pec-012 segment did not report not-evaluated");
    if (fs.existsSync(path.join(REPO_ROOT, DECISION_REL))) problems.push(`${DECISION_REL} exists while this segment is registered armless — it must register its arms`);
  }
  // The runner's exit mapping, exercised on synthetic results (NOT by re-running this segment —
  // a self-invocation here would recurse).
  const pasOnly = summarize([{ segment: "s", task: "S", arms: [{ name: "s:ok", state: STATE.PASS, detail: "d" }] }]);
  const notEvaluatedOnly = summarize([{ segment: "s", task: "S", arms: [{ name: "s:ne", state: STATE.NOT_EVALUATED, blocking: true, detail: "d" }] }]);
  const failed = summarize([{ segment: "s", task: "S", arms: [{ name: "s:no", state: STATE.FAIL, detail: "d" }] }]);
  if (pasOnly.exitCode !== 0) problems.push(`the runner mapped all-pass to exit ${pasOnly.exitCode} (expected 0)`);
  if (notEvaluatedOnly.exitCode !== 3) problems.push(`the runner mapped blocking not-evaluated to exit ${notEvaluatedOnly.exitCode} (expected 3 — not a pass)`);
  if (failed.exitCode !== 1) problems.push(`the runner mapped a failure to exit ${failed.exitCode} (expected 1)`);
  return problems.length === 0
    ? pass(`registered=${SEGMENTS.length} · pec-012 armless ⇒ not-evaluated · exit map pass=0 / n-eval=3 / fail=1`)
    : fail(problems.join("; "));
}

// ── SEGMENTS ──────────────────────────────────────────────────────────────────────────────────

export const SEGMENTS = [
  {
    id: "pec-011",
    task: "PEC-011",
    module: CONTEXT_REL,
    arms: () => [
      ["surface", armSurface],
      ["claim-basis", armClaimBasis],
      ["references-reachable", armReferencesReachable],
      ["unknown-not-omitted", armUnknownNotOmitted],
      ["relation-zero", armRelationZero],
      ["read-only", armReadOnly],
      ["doc-consistency", armDocConsistency],
      ["no-consumer-product-code", armNoConsumerProductCode],
      ["live-sample", armLiveSample],
      ["segment-honesty", armSegmentHonesty],
    ],
  },
  {
    id: "pec-012",
    task: "PEC-012",
    module: DECISION_REL,
    // Deliberately armless: PEC-012 registers its arms when it lands. The runner reports this
    // segment `not-evaluated` in both cases (module absent, or module present but armless).
    arms: null,
  },
];

function evaluateSegment(segment) {
  const modulePath = path.join(REPO_ROOT, segment.module);
  const moduleExists = fs.existsSync(modulePath);
  if (segment.arms === null) {
    return {
      segment: segment.id,
      task: segment.task,
      arms: [
        {
          name: `${segment.id}:segment`,
          state: STATE.NOT_EVALUATED,
          blocking: true,
          detail: moduleExists
            ? `${segment.module} exists but ${segment.task} has not registered its arms in this script — register them here (this segment's extension point)`
            : `${segment.module} not landed yet (${segment.task} is not done) — nothing to evaluate`,
        },
      ],
    };
  }
  if (!moduleExists) {
    return {
      segment: segment.id,
      task: segment.task,
      arms: [{ name: `${segment.id}:segment`, state: STATE.FAIL, detail: `${segment.module} is missing but ${segment.task} registers arms against it` }],
    };
  }
  const arms = segment.arms().map(([name, fn]) => {
    try {
      return { name: `${segment.id}:${name}`, ...fn() };
    } catch (err) {
      return { name: `${segment.id}:${name}`, state: STATE.FAIL, detail: `arm crashed: ${(err && err.stack) || err}` };
    }
  });
  return { segment: segment.id, task: segment.task, arms };
}

export function run(segmentIds = []) {
  const selected = segmentIds.length === 0 ? SEGMENTS : SEGMENTS.filter((segment) => segmentIds.includes(segment.id));
  return selected.map((segment) => evaluateSegment(segment));
}

export function summarize(results) {
  const arms = results.flatMap((result) => result.arms);
  const failed = arms.filter((arm) => arm.state === STATE.FAIL);
  const notEvaluated = arms.filter((arm) => arm.state === STATE.NOT_EVALUATED);
  const blockingNotEvaluated = notEvaluated.filter((arm) => arm.blocking !== false);
  const passed = arms.filter((arm) => arm.state === STATE.PASS);
  let exitCode = 0;
  let verdict = "pass";
  if (failed.length > 0) {
    exitCode = 1;
    verdict = "fail";
  } else if (blockingNotEvaluated.length > 0) {
    exitCode = 3;
    verdict = "not-evaluated";
  }
  return { verdict, exitCode, arms, passed, failed, notEvaluated, blockingNotEvaluated, results };
}

export function render(summary) {
  const lines = [`pec-011/012 agent-facing track · repo=${REPO_ROOT}`];
  for (const result of summary.results) {
    lines.push(`  segment ${result.segment} (${result.task})`);
    for (const arm of result.arms) {
      const mark = arm.state === STATE.PASS ? "pass" : arm.state === STATE.FAIL ? "FAIL" : "n/eval";
      lines.push(`    [${mark}] ${arm.name} — ${arm.detail}`);
    }
  }
  lines.push(`summary: arms=${summary.arms.length} pass=${summary.passed.length} fail=${summary.failed.length} not-evaluated=${summary.notEvaluated.length} (blocking=${summary.blockingNotEvaluated.length})`);
  lines.push(`verdict: ${summary.verdict} (exit ${summary.exitCode})`);
  return lines.join("\n");
}

function parseArgs(argv) {
  const options = { check: false, json: false, help: false, segment: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") options.check = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--segment") options.segment = argv[(i += 1)] ?? null;
    else if (arg.startsWith("--segment=")) options.segment = arg.slice("--segment=".length);
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

export function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`pec-011-012-agent-decision: ${(err && err.message) || err}\n`);
    return 2;
  }
  if (options.help) {
    process.stdout.write("usage: pec-011-012-agent-decision.mjs --check [--segment pec-011] [--json]\n");
    return 0;
  }
  if (!options.check && !options.json) {
    process.stderr.write("nothing to do — pass --check (and optionally --segment <id>)\n");
    return 2;
  }
  if (options.segment !== null && !SEGMENTS.some((segment) => segment.id === options.segment)) {
    process.stderr.write(`unknown segment ${JSON.stringify(options.segment)} — known: ${SEGMENTS.map((segment) => segment.id).join(", ")}\n`);
    return 2;
  }
  try {
    const summary = summarize(run(options.segment === null ? [] : [options.segment]));
    if (options.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            verdict: summary.verdict,
            exitCode: summary.exitCode,
            segments: summary.results.map((result) => ({
              segment: result.segment,
              task: result.task,
              arms: result.arms.map((arm) => ({ name: arm.name, state: arm.state, detail: arm.detail, ...(arm.readings === undefined ? {} : { readings: arm.readings }) })),
            })),
            counts: { arms: summary.arms.length, pass: summary.passed.length, fail: summary.failed.length, notEvaluated: summary.notEvaluated.length },
          },
          null,
          2,
        )}\n`,
      );
    } else {
      process.stdout.write(`${render(summary)}\n`);
    }
    return summary.exitCode;
  } finally {
    cleanupDecisionFixtures();
  }
}

const invokedDirectly =
  typeof process.argv[1] === "string" && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) process.exit(main());
