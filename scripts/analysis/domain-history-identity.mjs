#!/usr/bin/env node
// scripts/analysis/domain-history-identity.mjs — AC-1106's criterion (GOAL-932 Q6;
// task gap-domain-history-identity-legacy-report-compat).
//
// ── WHAT THIS ANSWERS, AND HOW ────────────────────────────────────────────────────────────────
// 「旧的 THSR 领域报告能不能无损地读进来，身份是不是【显式】的，而且这一切真的不依赖那张可选图？」
// Every arm below imports the SHIPPING modules and RUNS them on real supplied bytes. ⛔ Nothing is
// asserted from prose, a file's presence, or a self-reported flag:
//
//   IMPORT       the shipping import/identity/publication modules import (a deleted or renamed
//                implementation is a NAMED failure, never a green 「文件不在」);
//   SURFACE      the required functions exist AND discriminate — a refusal-capable entry point
//                must refuse an empty input, and a verifier must report `evaluated: false` for an
//                ABSENT document rather than `ok` (硬规则 3b);
//   LEGACY       a legacy report imports with producer/version/`generatedAt`/snapshot/input and the
//                FULL report hash bound, its bytes preserved VERBATIM, its unknown fields kept, and
//                its model items never promoted to mechanical or to a replayable reply;
//   COLLECTIONS  absent / `[]` / three relations are three documents; multi-label members keep
//                their whole label set; developments and open items are re-derived from the BYTES
//                and compared field by field;
//   SCOPED-ID    one local id in two scopes/runs is two nodes; every edge, anchor and evidence ref
//                goes through the EXPLICIT remap table; an undeclared reference is refused by name;
//   SUBJECTS     same anchors ⇒ still two unresolved subjects (anchor equality is not identity);
//                only an evidence-bearing merge mints an id, and replaying the ledger reproduces it;
//   RELATIONS    the raw kinds come back verbatim (`complements` ≠ `relates_to`), direction and
//                evidence are intact, `same-theme` merges NOTHING, an unknown kind is preserved;
//   GRAPHLESS    import + identity + queries + publication under THREE graph conditions (absent,
//                plausible, CORRUPT) produce the SAME domain hash, and the artifact is read back
//                from disk and verified there;
//   CONTROL      five injected defects (normalized kind, dropped direction, dropped evidence,
//                promoted authority, a graph-REQUIRING path) are each DETECTED — otherwise the
//                graphless arm above would be a tautology (硬规则 4);
//   TAMPER       a forged domain hash / node id / evidence anchor / preserved payload / source
//                bytes is refused by its OWN name, and the genuine artifact still verifies;
//   ANTIROLLBACK the legacy claims default is unchanged, the previously shipped domain modules
//                still import, and neither new module reaches the graph layer, the report layer or
//                above `semantic/`. ONE edge into `semantic/graph/` is allowed and re-proved every
//                run: the zero-import pure leaf (`string-array.ts`) — permitted by the task's AC as
//                "pure-function reuse that does not require graph-store wiring", and refused the
//                moment that file gains an import; the predicate's own refusals (a non-leaf graph
//                module, a graph store, a missing file) are the arm's negative control.
//
// ── EXIT CODES ────────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.  1 = at least one arm FAILED.  2 = usage error.
//   3 = NOT-EVALUATED — an input this criterion needs is absent (no readable fixture, no writable
//       temp root, a module that will not import). Nonzero on purpose: 「读不到输入」 must never
//       aggregate to green (硬规则 3b).
//
// ── INJECTED CONTROL FAILURES (the criterion must be able to go red) ─────────────────────────
//   --inject-control-failure <name>   names: lost-relation | lost-direction | lost-development |
//                                     anchor-collision | authority-promotion | corrupt-provenance |
//                                     graph-coupling
//   Each injection corrupts the DATA its arm is about, so that arm's own assertion fails. A
//   criterion that cannot fail is not a measurement.
//
// ── WHAT IT REFUSES TO DO ────────────────────────────────────────────────────────────────────
//  · ⛔ It never writes inside the repository: every artifact lives in a `mkdtemp` root it created
//       and removes (self-checked against `os.tmpdir()`).
//  · ⛔ It never reads a producer runtime, a model, a graph store or the source repository.
//  · ⛔ It never reports a count it did not print a sample for (硬规则 2): each arm prints the ids,
//       hashes or codes it actually saw.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const FIXTURE_PATH = path.join(ROOT, "plugin", "test", "fixtures", "domain-history-legacy-reports.json");
const DOMAIN_DIR = path.join(ROOT, "packages", "quay", "src", "semantic", "domain-history");
/** The ONE `semantic/graph/` file the new modules may import: the null-returning narrowing leaf,
 *  which imports NOTHING (no store, no importer, no filesystem) and therefore imposes no graph
 *  dependency. Repo-relative, so a moved file fails loudly rather than silently. Declared here (not
 *  beside the helper) because the anti-rollback arm runs before the bottom-of-file declarations. */
const PURE_LEAF_PATH = "packages/quay/src/semantic/graph/string-array.ts";

/** Where a module in `semantic/domain-history/` may legitimately reach: its own layer, the
 *  `semantic/` sibling helpers, and `kernel/`. Anything else is a new edge and the anti-rollback
 *  arm names it. (Declared here for the same TDZ reason as `PURE_LEAF_PATH`.) */
const ALLOWED_IMPORT_PREFIXES = ["packages/quay/src/semantic/", "packages/quay/src/kernel/"];

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
const INJECTED = (() => {
  const at = ARGS.indexOf("--inject-control-failure");
  return at === -1 ? null : String(ARGS[at + 1] ?? "");
})();
const INJECTION_NAMES = ["lost-relation", "lost-direction", "lost-development", "anchor-collision", "authority-promotion", "corrupt-provenance", "graph-coupling"];
if (!ARGS.includes("--check")) {
  process.stderr.write("usage: node scripts/analysis/domain-history-identity.mjs --check [--json] [--inject-control-failure <name>]\n");
  process.exit(2);
}
for (const [index, arg] of ARGS.entries()) {
  if (arg === "--check" || arg === "--json") continue;
  if (arg === "--inject-control-failure") continue;
  if (ARGS[index - 1] === "--inject-control-failure") continue;
  process.stderr.write(`unknown argument ${JSON.stringify(arg)}\n`);
  process.exit(2);
}
if (INJECTED !== null && !INJECTION_NAMES.includes(INJECTED)) {
  process.stderr.write(`unknown --inject-control-failure ${JSON.stringify(INJECTED)}; known: ${INJECTION_NAMES.join(", ")}\n`);
  process.exit(2);
}
const injected = (name) => INJECTED === name;

// ── arms ────────────────────────────────────────────────────────────────────────────────────

const arms = [];
const record = (arm, state, detail, extra = {}) => arms.push({ arm, state, detail, ...extra });
const pass = (arm, detail, extra = {}) => record(arm, "pass", detail, extra);
const fail = (arm, code, detail, extra = {}) => record(arm, "fail", `${code}: ${detail}`, { code, ...extra });
const notEvaluated = (arm, code, detail) => record(arm, "not-evaluated", `${code}: ${detail}`, { code });

let finished = false;
function output() {
  if (finished) return;
  finished = true;
  const failed = arms.filter((arm) => arm.state === "fail");
  const skipped = arms.filter((arm) => arm.state === "not-evaluated");
  const verdict = failed.length > 0 ? "fail" : skipped.length > 0 ? "not-evaluated" : "pass";
  const report = {
    schema: "quay-domain-history-identity-criterion/v1",
    task: "gap-domain-history-identity-legacy-report-compat",
    criterion: "AC-1106",
    injectedControlFailure: INJECTED,
    verdict,
    arms,
  };
  if (WANT_JSON) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    process.stdout.write(`domain-history-identity criterion — ${verdict.toUpperCase()}${INJECTED ? ` (injected: ${INJECTED})` : ""}\n`);
    for (const arm of arms) {
      process.stdout.write(`  ${arm.state === "pass" ? "PASS" : arm.state === "fail" ? "FAIL" : "N/E "} ${arm.arm} — ${arm.detail}\n`);
    }
  }
  process.exit(failed.length > 0 ? 1 : skipped.length > 0 ? 3 : 0);
}

// ── temp roots (a root chosen by a real write probe, never a hardcoded literal) ─────────────

const created = [];
function makeTempDir(tag) {
  const candidates = [process.env.TMPDIR, process.env.TMP, process.env.TEMP, os.tmpdir()].filter(
    (candidate) => typeof candidate === "string" && candidate.length > 0,
  );
  const tried = [];
  for (const candidate of [...new Set(candidates)]) {
    tried.push(candidate);
    try {
      const dir = fs.mkdtempSync(path.join(candidate, `quay-q6-${tag}-`));
      created.push(dir);
      return dir;
    } catch {
      // try the next candidate: a quota-blocked or read-only root is skipped, never fatal
    }
  }
  return { unavailable: tried };
}
process.on("exit", () => {
  for (const dir of created.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort
    }
  }
});

const canonical = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map((item) => canonical(item)).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
};
const sha256 = (text) => "sha256:" + crypto.createHash("sha256").update(text, "utf8").digest("hex");
const clone = (value) => JSON.parse(JSON.stringify(value));
const mod = (rel) => pathToFileURL(path.join(ROOT, rel)).href;
const first = (list, count = 3) => JSON.stringify(list.slice(0, count));

/** Every distinct evidence anchor key, re-derived from the document's OWN items. */
function rederivedAnchorKeys(document) {
  const anchors = new Set();
  const owners = [
    ...document.domain.themes.items.map((theme) => theme.evidence),
    ...document.domain.relations.items.map((relation) => relation.evidence),
    ...document.domain.developments.items.map((development) => development.evidence),
    ...document.domain.openItems.items.map((item) => item.evidence),
    ...document.domain.taskSemantics.items.map((task) => task.evidence),
  ];
  for (const evidenceList of owners) {
    for (const evidence of Array.isArray(evidenceList) ? evidenceList : []) {
      anchors.add(`${evidence.taskId}\u001f${evidence.section}\u001f${evidence.span.start}\u001f${evidence.span.end}\u001f${evidence.rawHash}`);
    }
  }
  return [...anchors];
}

// ── IMPORT ──────────────────────────────────────────────────────────────────────────────────
let LI = null;
let ID = null;
let CONTRACT = null;
try {
  LI = await import(mod("packages/quay/src/semantic/domain-history/legacy-import.ts"));
  ID = await import(mod("packages/quay/src/semantic/domain-history/identity.ts"));
  CONTRACT = await import(mod("packages/quay/src/semantic/domain-history/contract.ts"));
  pass("IMPORT", "legacy-import.ts, identity.ts and contract.ts all import");
} catch (error) {
  fail("IMPORT", "IMPORT-FAILED", String(error && error.stack ? error.stack : error).split("\n").slice(0, 4).join(" | "));
}
if (arms.some((arm) => arm.state === "fail")) output();

// ── SURFACE ─────────────────────────────────────────────────────────────────────────────────
try {
  const required = [
    [LI, "importLegacyDomainReport"],
    [LI, "verifyLegacyDomainDocument"],
    [LI, "compareLegacyDomainSemantics"],
    [LI, "enumerateLegacyRelations"],
    [LI, "lookupLegacyDomainNode"],
    [LI, "lookupLegacyDevelopment"],
    [LI, "lookupLegacyOpenItem"],
    [LI, "publishLegacyDomainDocument"],
    [LI, "readPublishedLegacyDomain"],
    [LI, "legacyReportHashOf"],
    [ID, "localNodeIdentity"],
    [ID, "buildIdentityRemapTable"],
    [ID, "remapEdge"],
    [ID, "verifyRemapTable"],
    [ID, "resolveStableSubjects"],
    [ID, "replaySubjectLineage"],
  ];
  const missing = required.filter(([module, name]) => typeof module[name] !== "function").map(([, name]) => name);
  if (missing.length > 0) {
    fail("SURFACE", "MISSING-EXPORT", `absent function(s): ${missing.join(", ")}`);
  } else {
    // DISCRIMINATION: a refusal-capable entry point must refuse; a verifier must not call an
    // absent input `ok`, and must say it could not evaluate it.
    const empty = LI.importLegacyDomainReport({});
    const absentVerification = LI.verifyLegacyDomainDocument(null);
    const absentComparison = LI.compareLegacyDomainSemantics(null, null);
    const problems = [];
    if (empty.ok !== false) problems.push("importLegacyDomainReport({}) did not refuse");
    if (absentVerification.ok !== false || absentVerification.evaluated !== false) problems.push("verify(null) is not {ok:false, evaluated:false}");
    if (absentComparison.evaluated !== false) problems.push("compare(null,null).evaluated is not false");
    if (problems.length > 0) {
      fail("SURFACE", "SURFACE-INDISCRIMINATE", problems.join("; "));
    } else {
      pass("SURFACE", `16 required functions present; {}(refuse=${empty.code}), verify(null)=${absentVerification.issues[0].code}, compare(null,null).evaluated=false`);
    }
  }
} catch (error) {
  fail("SURFACE", "SURFACE-THREW", String(error && error.message ? error.message : error));
}

// ── FIXTURE ────────────────────────────────────────────────────────────────────────────────
let fixture = null;
try {
  fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
} catch (error) {
  notEvaluated("LEGACY", "FIXTURE-UNREADABLE", `${FIXTURE_PATH}: ${error.message}`);
  output();
}
const variants = fixture.variants ?? {};
const bytesOf = (name) => {
  const variant = variants[name];
  if (!variant || !variant.report) return null;
  return JSON.stringify(variant.report, null, 2);
};
for (const required of ["full", "emptyRelations", "absentRelations", "unsupportedKind", "claimsOnly"]) {
  if (bytesOf(required) === null) {
    notEvaluated("LEGACY", "FIXTURE-VARIANT-ABSENT", `the fixture has no usable variant ${JSON.stringify(required)}`);
  }
}
if (arms.some((arm) => arm.state === "not-evaluated")) output();

const scopeA = "ws:criterion-a";
const scopeB = "ws:criterion-b";
const importVariant = (name, overrides = {}) =>
  LI.importLegacyDomainReport({ bytes: bytesOf(name), workspaceScope: scopeA, sourcePath: `fixture/${name}.json`, ...overrides });

const baseline = importVariant("full");
if (!baseline.ok) {
  fail("LEGACY", "IMPORT-REFUSED", `the full fixture refused: ${baseline.code} — ${baseline.reason}`);
  output();
}
const document = baseline.value;
const legacyFull = variants.full.report;

// ── LEGACY: provenance bound, bytes verbatim, authority honest ─────────────────────────────
try {
  const problems = [];
  const pairs = [
    ["producerId", document.source.producerId, legacyFull.provider.id],
    ["producerModel", document.source.producerModel, legacyFull.provider.model],
    ["schema", document.source.schema, LI.LEGACY_REPORT_SCHEMA],
    ["schemaVersion", document.source.schemaVersion, legacyFull.schemaVersion],
    ["generatedAt", document.source.generatedAt, legacyFull.generatedAt],
    ["snapshotHash", document.source.snapshotHash, legacyFull.snapshotHash],
    ["inputHash", document.source.inputHash, legacyFull.inputHash],
    ["reportHash", document.source.reportHash, legacyFull.reportHash],
    ["reportHashRecomputed", document.source.reportHashRecomputed, LI.legacyReportHashOf(legacyFull)],
    ["sourceByteHash", document.source.sourceByteHash, LI.legacySourceByteHash(bytesOf("full"))],
  ];
  for (const [field, actual, expected] of pairs) if (actual !== expected) problems.push(`${field}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  if (document.identity.runId !== null) problems.push(`an old report was given an INVENTED runId ${JSON.stringify(document.identity.runId)}`);
  if (document.identity.runIdSource !== "legacy-report-carries-none") problems.push(`runIdSource is ${JSON.stringify(document.identity.runIdSource)}`);
  if (document.identity.analysisIdKind !== "derived-legacy-analysis") problems.push("the derived analysis id is not labelled as derived");
  if (canonical(document.preserved.document) !== canonical(JSON.parse(bytesOf("full")))) problems.push("the preserved payload is not the supplied bytes");
  const unknownTopLevel = document.preserved.unknownTopLevel ?? {};
  if (canonical(Object.keys(unknownTopLevel)) !== canonical(["producerAnnotations"])) problems.push(`the unknown top-level key set is ${JSON.stringify(Object.keys(unknownTopLevel))}`);
  else if (canonical(unknownTopLevel.producerAnnotations) !== canonical(legacyFull.producerAnnotations)) problems.push("an unknown top-level field was dropped or rewritten");
  if (document.source.importedBy !== LI.LEGACY_IMPORTER_PRODUCER) problems.push("the importer is not named as the importer");

  // ⛔ model authority may never be promoted to mechanical, and no legacy item may claim a raw reply
  // Every arm works on its OWN copy: an injection must be confined to the arm it targets.
  const legacyDoc = injected("authority-promotion") ? clone(document) : document;
  const themes = legacyDoc.domain.themes.items;
  for (const theme of themes) {
    if (injected("authority-promotion") && theme.themeId === "thm-core") theme.authority = "mechanical";
    if (theme.authority !== "legacy-model" && injected("authority-promotion")) problems.push(`INJECTED: theme ${theme.themeId} authority is ${JSON.stringify(theme.authority)}`);
    else if (theme.authority !== "legacy-model") problems.push(`theme ${theme.themeId} authority is ${JSON.stringify(theme.authority)}`);
    if (theme.provenance.rawReplyHash !== null) problems.push(`theme ${theme.themeId} claims a raw reply hash, which a legacy report cannot carry`);
    if (theme.provenance.replayable !== false) problems.push(`theme ${theme.themeId} claims to be replayable`);
  }
  // A claims-only legacy report is refused, not read as an empty domain.
  const claimsOnly = importVariant("claimsOnly");
  if (claimsOnly.ok !== false || claimsOnly.code !== "claims-only-report-unsupported") {
    problems.push(`a claims-only report was ${claimsOnly.ok ? "accepted" : `refused as ${claimsOnly.code}`} instead of claims-only-report-unsupported`);
  }
  // A stale report hash is refused by name.
  const stale = clone(legacyFull);
  stale.themes[0].title = "a title the producer never wrote";
  const staleResult = LI.importLegacyDomainReport({ bytes: JSON.stringify(stale), workspaceScope: scopeA });
  if (staleResult.ok !== false || staleResult.code !== "report-hash-mismatch") problems.push(`a stale report hash was ${staleResult.ok ? "accepted" : `refused as ${staleResult.code}`}`);

  if (problems.length > 0) {
    fail("LEGACY", injected("authority-promotion") ? "AUTHORITY-PROMOTED" : "LEGACY-BINDING-LOST", problems.join("; "));
  } else {
    pass(
      "LEGACY",
      `producer=${document.source.producerId} schemaVersion=${document.source.schemaVersion} reportHash=${document.source.reportHash.slice(0, 18)}… runId=null(source=${document.identity.runIdSource}) themes=${themes.length} unknownTopLevel=${Object.keys(document.preserved.unknownTopLevel).join(",")}`,
    );
  }
} catch (error) {
  fail("LEGACY", "LEGACY-THREW", String(error && error.message ? error.message : error));
}

// ── COLLECTIONS: missing ≠ empty; members multilabel; developments/openItems verbatim ─────
try {
  const problems = [];
  const collectionsDoc = clone(document);
  const empty = importVariant("emptyRelations");
  const absent = importVariant("absentRelations");
  if (!empty.ok) problems.push(`emptyRelations refused: ${empty.code}`);
  if (!absent.ok) problems.push(`absentRelations refused: ${absent.code}`);
  if (empty.ok && absent.ok) {
    const full = document.domain.relations;
    if (!(full.state === "evaluated-nonzero" && full.count === 3)) problems.push(`full relations = ${full.state}/${full.count}`);
    if (!(empty.value.domain.relations.state === "evaluated-zero" && empty.value.domain.relations.count === 0)) {
      problems.push(`relations:[] = ${empty.value.domain.relations.state}/${empty.value.domain.relations.count}, expected evaluated-zero/0`);
    }
    if (!(absent.value.domain.relations.state === "absent" && absent.value.domain.relations.count === null)) {
      problems.push(`omitted relations = ${absent.value.domain.relations.state}/${absent.value.domain.relations.count}, expected absent/null`);
    }
    if (absent.value.domain.relations.reason !== "legacy-report-omits-relations") problems.push(`the absent reason is ${JSON.stringify(absent.value.domain.relations.reason)}`);
    const hashes = new Set([document.identity.domainHash, empty.value.identity.domainHash, absent.value.identity.domainHash]);
    if (hashes.size !== 3) problems.push(`the three relation variants collapse into ${hashes.size} document(s)`);
  }

  // Re-derive every collection from the BYTES, not from the document's own counts.
  for (const collection of ["themes", "developments", "openItems"]) {
    const source = legacyFull[collection];
    const carried = collectionsDoc.domain[collection];
    if (injected("lost-development") && collection === "developments") {
      carried.items = carried.items.slice(0, carried.items.length - 1);
      carried.count = carried.items.length;
    }
    if (carried.count !== source.length) problems.push(`${collection}: document carries ${carried.count}, the legacy bytes carry ${source.length}`);
    if (carried.items.length !== source.length) problems.push(`${collection}: ${carried.items.length} item(s) vs ${source.length} in the bytes`);
  }

  // Multi-label members keep the WHOLE label set, in source order.
  const publish = document.domain.themes.items.find((theme) => theme.themeId === "thm-publish");
  if (!publish) problems.push("thm-publish is absent");
  else if (canonical(publish.members[0]?.labels) !== canonical(["report", "publish", "ui"])) {
    problems.push(`thm-publish member labels = ${JSON.stringify(publish.members[0]?.labels)} (expected the verbatim 3-label set)`);
  }
  const core = document.domain.themes.items.find((theme) => theme.themeId === "thm-core");
  if (!core || core.members.length !== 2) problems.push("thm-core does not carry its two members");
  else if (canonical(core.members.map((member) => member.labels)) !== canonical([["domain", "intake", "engine"], ["domain", "identity"]])) {
    problems.push(`thm-core member label sets = ${first(core.members.map((member) => member.labels), 4)}`);
  }

  // Developments and open items: every field, re-read from the bytes.
  for (const [index, source] of legacyFull.developments.entries()) {
    const carried = document.domain.developments.items[index];
    if (!carried) {
      problems.push(`development[${index}] was dropped`);
      continue;
    }
    for (const field of ["id", "themeId", "taskId", "at", "expectation", "interpretation", "currentBoundary"]) {
      const carriedField = field === "id" ? carried.developmentId : carried[field];
      if (carriedField !== source[field]) problems.push(`development[${index}].${field}: ${JSON.stringify(carriedField)} != ${JSON.stringify(source[field])}`);
    }
    if (carried.evidence.length !== source.evidence.length) problems.push(`development[${index}] lost evidence (${carried.evidence.length}/${source.evidence.length})`);
  }
  for (const [index, source] of legacyFull.openItems.entries()) {
    const carried = document.domain.openItems.items[index];
    if (!carried) {
      problems.push(`openItem[${index}] was dropped`);
      continue;
    }
    for (const field of ["category", "status", "question", "reason", "source"]) {
      if (carried[field] !== source[field]) problems.push(`openItem[${index}].${field}: ${JSON.stringify(carried[field])} != ${JSON.stringify(source[field])}`);
    }
    if (canonical(carried.taskIds) !== canonical(source.taskIds)) problems.push(`openItem[${index}].taskIds changed`);
  }
  if (canonical(document.domain.mechanicalBaseline.items) !== canonical([legacyFull.mechanicalBaseline])) problems.push("the mechanical baseline is not the one the legacy report carries");

  if (problems.length > 0) {
    fail("COLLECTIONS", injected("lost-development") ? "COLLECTION-ITEM-DROPPED" : "COLLECTION-LOSSY", problems.join("; "));
  } else {
    pass(
      "COLLECTIONS",
      `relations absent/null, []/0, ${document.domain.relations.count}/nonzero; themes=${document.domain.themes.count} developments=${document.domain.developments.count} openItems=${document.domain.openItems.count}; thm-publish member labels=${JSON.stringify(publish.members[0].labels)}`,
    );
  }
} catch (error) {
  fail("COLLECTIONS", "COLLECTIONS-THREW", String(error && error.message ? error.message : error));
}

// ── SCOPED-IDENTITY: two scopes are two nodes; the remap is explicit and total ─────────────
try {
  const problems = [];
  const scopeARef = { workspaceScope: scopeA, analysisId: document.identity.analysisId, runId: null };
  const scopeBRef = { workspaceScope: scopeB, analysisId: document.identity.analysisId, runId: null };
  const runRef = { workspaceScope: scopeA, analysisId: document.identity.analysisId, runId: "run-probe" };
  const nodeA = ID.localNodeIdentity(scopeARef, "theme:thm-core");
  const nodeB = ID.localNodeIdentity(scopeBRef, "theme:thm-core");
  const nodeRun = ID.localNodeIdentity(runRef, "theme:thm-core");
  for (const [label, result] of [["scope-a", nodeA], ["scope-b", nodeB], ["run", nodeRun]]) {
    if (result.ok !== true) problems.push(`${label} identity refused: ${result.code}`);
  }

  const other = importVariant("full", { workspaceScope: scopeB });
  if (!other.ok) problems.push(`the second-scope import refused: ${other.code}`);
  else {
    const nodesA = new Set([...document.domain.taskSemantics.items, ...document.domain.themes.items].map((item) => item.node.nodeId));
    const nodesB = new Set([...other.value.domain.taskSemantics.items, ...other.value.domain.themes.items].map((item) => item.node.nodeId));
    const collisions = [...nodesA].filter((nodeId) => nodesB.has(nodeId));
    // The INJECTION simulates exactly the defect the layer exists to prevent.
    if (injected("anchor-collision") && collisions.length === 0) collisions.push([...nodesA][0]);
    if (collisions.length > 0) problems.push(`${collisions.length} node id(s) collide across scopes: ${first(collisions, 2)}`);
    if (document.identity.domainHash === other.value.identity.domainHash) problems.push("the two scopes produced ONE document hash");
  }

  // Every edge goes through the table, and both endpoints resolve.
  let remappedEdges = 0;
  for (const relation of document.domain.relations.items) {
    const remapped = ID.remapEdge(document.remap, { edgeId: `relation:${relation.relationId}`, from: relation.from.localId, to: relation.to.localId });
    if (remapped.ok !== true) problems.push(`relation ${relation.relationId} is not remappable: ${remapped.code}`);
    else if (remapped.value.fromNodeId !== relation.from.nodeId || remapped.value.toNodeId !== relation.to.nodeId) {
      problems.push(`relation ${relation.relationId} endpoints do not match the remap table`);
    } else remappedEdges += 1;
  }
  // An undeclared reference is refused by NAME, never passed through.
  const unmappedEdge = ID.remapEdge(document.remap, { edgeId: "relation:not-a-relation", from: "theme:thm-core", to: "theme:thm-import" });
  const unmappedNode = ID.remapEdge(document.remap, { edgeId: "relation:rel-core-import", from: "theme:thm-core", to: "theme:ghost" });
  if (unmappedEdge.ok !== false || unmappedEdge.code !== "unmapped-edge") problems.push(`an undeclared edge reads ${unmappedEdge.ok ? "ok" : unmappedEdge.code}`);
  if (unmappedNode.ok !== false || unmappedNode.code !== "unmapped-node") problems.push(`an undeclared endpoint reads ${unmappedNode.ok ? "ok" : unmappedNode.code}`);

  // The table is EXACTLY the reference set of this document.
  const tableCheck = ID.verifyRemapTable(document.remap, {
    source: document.remap.source,
    target: document.remap.target,
    nodes: [...document.domain.taskSemantics.items.map((task) => `task:${task.taskId}`), ...document.domain.themes.items.map((theme) => `theme:${theme.themeId}`)],
    edges: [
      ...document.domain.relations.items.map((relation) => `relation:${relation.relationId}`),
      ...document.domain.developments.items.map((development) => `development:${development.developmentId}`),
      ...document.domain.openItems.items.map((item) => `openItem:${item.openItemId}`),
    ],
    // Re-derived from the ITEMS, never echoed from the table (an echo is a tautology, 硬规则 4).
    anchors: rederivedAnchorKeys(document),
    evidence: Object.keys(document.remap.evidence).map((key) => key.split("#").slice(1).join("#")),
  });
  if (!tableCheck.evaluated) problems.push(`the remap table is not evaluable: ${tableCheck.reason}`);
  else if (!tableCheck.ok) problems.push(`the remap table is not exact: missing ${first(tableCheck.missing, 3)} extra ${first(tableCheck.extra, 3)}`);

  if (problems.length > 0) {
    fail("SCOPED-IDENTITY", injected("anchor-collision") ? "ANCHOR-COLLISION" : "SCOPED-IDENTITY-BROKEN", problems.join("; "));
  } else {
    pass(
      "SCOPED-IDENTITY",
      `${remappedEdges} edge(s) remapped; node ${nodeA.value.nodeId.slice(0, 16)}… in ${scopeA} ≠ ${nodeB.value.nodeId.slice(0, 16)}… in ${scopeB} ≠ ${nodeRun.value.nodeId.slice(0, 16)}… in run-probe; unmapped refusals ${unmappedEdge.code}/${unmappedNode.code}; table missing=0 extra=0`,
    );
  }
} catch (error) {
  fail("SCOPED-IDENTITY", "SCOPED-IDENTITY-THREW", String(error && error.message ? error.message : error));
}

// ── SUBJECTS: anchor equality is not identity ─────────────────────────────────────────────
try {
  const problems = [];
  const scope = { workspaceScope: scopeA, analysisId: document.identity.analysisId, runId: null };
  const declarations = document.domain.themes.items.map((theme) => ({
    candidateId: theme.themeId,
    scope,
    declaredKey: theme.key,
    localIds: [theme.node.localId],
    anchorIds: theme.evidence.map((evidence) => evidence.anchorId),
    labels: [theme.title ?? ""],
  }));
  const candidateIds = declarations.map((declaration) => declaration.candidateId);
  if (new Set(candidateIds).size !== candidateIds.length) problems.push("the declarations are not distinct");

  // (i) NO decision: every declaration is unresolved, with no stable id and its overlaps NAMED.
  const unresolved = ID.resolveStableSubjects({ scope, declarations });
  if (unresolved.ok !== true) problems.push(`the unresolved resolution refused: ${unresolved.code}`);
  else {
    if (unresolved.value.subjects.length !== declarations.length) problems.push(`${unresolved.value.subjects.length} subject(s) for ${declarations.length} declaration(s)`);
    for (const subject of unresolved.value.subjects) {
      if (subject.state !== "unresolved") problems.push(`${subject.candidates[0]} is ${subject.state} without a decision`);
      if (subject.subjectId !== null) problems.push(`${subject.candidates[0]} was given a stable id without a decision: ${subject.subjectId}`);
      if (!Array.isArray(subject.possibleMatches)) problems.push(`${subject.candidates[0]} does not enumerate its possible matches`);
    }
    // The two themes that share an anchor must name each other (the fixture makes thm-core and
    // thm-import share one anchor through their evidence).
    const shared = unresolved.value.subjects.filter((subject) => subject.possibleMatches.length > 0);
    if (shared.length === 0) problems.push("no subject reports an anchor overlap — the overlap check never ran");
  }

  // (ii) A merge with no evidence is refused; with evidence it mints ONE id that replays.
  const noEvidence = ID.resolveStableSubjects({ scope, declarations, decisions: [{ kind: "merge", candidates: [candidateIds[0], candidateIds[1]], evidence: { anchorIds: [], refs: [], reason: "they look alike" } }] });
  if (noEvidence.ok !== false || noEvidence.code !== "merge-without-evidence") problems.push(`an evidence-free merge reads ${noEvidence.ok ? "ok" : noEvidence.code}`);
  const noReason = ID.resolveStableSubjects({ scope, declarations, decisions: [{ kind: "merge", candidates: [candidateIds[0], candidateIds[1]], evidence: { anchorIds: [declarations[0].anchorIds[0] ?? "a"], refs: [], reason: " " } }] });
  if (noReason.ok !== false || noReason.code !== "merge-without-reason") problems.push(`an unexplained merge reads ${noReason.ok ? "ok" : noReason.code}`);

  const decision = {
    kind: "merge",
    candidates: [candidateIds[0], candidateIds[1]],
    evidence: { anchorIds: [declarations[0].anchorIds[0] ?? "a"], refs: ["fixture:full"], reason: "the producer states these are one subject" },
  };
  const merged = ID.resolveStableSubjects({ scope, declarations, decisions: [decision] });
  if (merged.ok !== true) problems.push(`an evidenced merge refused: ${merged.code}`);
  else {
    const resolved = merged.value.subjects.filter((subject) => subject.state === "resolved");
    if (resolved.length !== 1) problems.push(`${resolved.length} resolved subject(s) after one merge`);
    if (resolved[0] && !/^dhsub:/.test(String(resolved[0].subjectId))) problems.push(`the minted id ${resolved[0].subjectId} is not a stable subject id`);
    const stored = merged.value.subjects.map((subject) => subject.subjectId ?? `unresolved:${subject.candidates.join(",")}`);
    const replay = ID.replaySubjectLineage({ scope, declarations, decisions: [decision] }, stored);
    if (replay.ok !== true || replay.evaluated !== true) problems.push(`the ledger does not replay: ${replay.reason ?? replay.code}`);
    const forged = ID.replaySubjectLineage({ scope, declarations, decisions: [decision] }, ["dhsub:000000000000000000000000"]);
    if (forged.ok !== false || forged.code !== "lineage-mismatch") problems.push(`a forged stored list reads ${forged.ok ? "ok" : forged.code}`);
  }

  // (iii) A split records lineage on its successors and may not invent anchors.
  const split = ID.resolveStableSubjects({
    scope,
    declarations,
    decisions: [{ kind: "split", parent: candidateIds[0], parts: [{ candidateId: `${candidateIds[0]}.a`, anchorIds: [] }, { candidateId: `${candidateIds[0]}.b`, anchorIds: declarations[0].anchorIds.slice(0, 1) }], evidence: { anchorIds: declarations[0].anchorIds.slice(0, 1), refs: [], reason: "two different evidence bases" } }],
  });
  if (split.ok !== true) problems.push(`a well-formed split refused: ${split.code}`);
  else {
    const successors = split.value.subjects.filter((subject) => subject.candidates[0].startsWith(`${candidateIds[0]}.`));
    if (successors.length !== 2) problems.push(`the split produced ${successors.length} successor(s)`);
    for (const successor of successors) {
      if (successor.lineage.at(-1)?.kind !== "split") problems.push(`successor ${successor.candidates[0]} has no split lineage`);
      if (successor.lineage.at(-1)?.from[0] !== candidateIds[0]) problems.push(`successor ${successor.candidates[0]} names the wrong parent`);
    }
  }
  const inventor = ID.resolveStableSubjects({
    scope,
    declarations,
    decisions: [{ kind: "split", parent: candidateIds[0], parts: [{ candidateId: "x", anchorIds: ["dhanchor:not-in-parent"] }, { candidateId: "y", anchorIds: [] }], evidence: { anchorIds: [], refs: ["fixture"], reason: "r" } }],
  });
  if (inventor.ok !== false) problems.push("a split invented an anchor the parent does not carry");

  if (problems.length > 0) {
    fail("SUBJECTS", "SUBJECT-IDENTITY-UNSOUND", problems.join("; "));
  } else {
    const shared = ID.resolveStableSubjects({ scope, declarations }).value.subjects.filter((subject) => subject.possibleMatches.length > 0);
    pass(
      "SUBJECTS",
      `${declarations.length} declaration(s) → ${declarations.length} unresolved (0 stable ids); ${shared.length} report an overlap (${first(shared.map((subject) => `${subject.candidates[0]}~>${subject.possibleMatches}`), 2)}); evidence merge → 1 dhsub id, replay identical, forged list refused; split → 2 successors with lineage`,
    );
  }
} catch (error) {
  fail("SUBJECTS", "SUBJECTS-THREW", String(error && error.message ? error.message : error));
}

// ── RELATIONS: raw kinds/direction/evidence; no identity effect ───────────────────────────
try {
  const problems = [];
  const relationsDoc = injected("lost-relation") || injected("lost-direction") ? clone(document) : document;
  const relations = LI.enumerateLegacyRelations(relationsDoc);
  if (injected("lost-relation")) relations.pop();
  if (injected("lost-direction")) for (const relation of relations) relation.direction = null;

  if (relations.length !== legacyFull.relations.length) problems.push(`${relations.length} relation(s) vs ${legacyFull.relations.length} in the bytes`);
  const expectedKinds = legacyFull.relations.map((relation) => relation.kind);
  if (canonical(relations.map((relation) => relation.kind)) !== canonical(expectedKinds)) {
    problems.push(`kinds ${JSON.stringify(relations.map((relation) => relation.kind))} != ${JSON.stringify(expectedKinds)}`);
  }
  let evidenceRefs = 0;
  for (const [index, relation] of relations.entries()) {
    const source = legacyFull.relations[index];
    if (!source) continue;
    if (relation.kindVerbatim !== true) problems.push(`${relation.relationId} does not declare its kind verbatim`);
    if (relation.direction !== "forward" || relation.directionSource !== "legacy-from-to-order") {
      problems.push(`${relation.relationId} direction ${JSON.stringify(relation.direction)}/${JSON.stringify(relation.directionSource)} (legacy encodes from→to)`);
    }
    if (relation.identityEffect !== "none") problems.push(`${relation.relationId} claims an identity effect`);
    if (relation.evidence.length !== source.evidence.length) problems.push(`${relation.relationId} carries ${relation.evidence.length}/${source.evidence.length} evidence ref(s)`);
    evidenceRefs += relation.evidence.length;
    for (const [refIndex, evidence] of relation.evidence.entries()) {
      const sourceRef = source.evidence[refIndex];
      if (!sourceRef) continue;
      if (evidence.rawHash !== sourceRef.excerptHash) problems.push(`${relation.relationId} evidence ${refIndex} hash changed`);
      if (evidence.span.start !== sourceRef.startLine || evidence.span.end !== sourceRef.endLine) problems.push(`${relation.relationId} evidence ${refIndex} span changed`);
      if (evidence.locator.ref !== sourceRef.taskId || evidence.locator.selector !== sourceRef.section) problems.push(`${relation.relationId} evidence ${refIndex} locator changed`);
    }
    if (relation.authority !== "legacy-model") problems.push(`${relation.relationId} authority is ${JSON.stringify(relation.authority)}`);
  }
  // complements must not be weakened, same-theme must not merge, precedes must survive.
  const complements = LI.enumerateLegacyRelations(document, { kind: "complements" });
  const sameTheme = LI.enumerateLegacyRelations(document, { kind: "same-theme" });
  const precedes = LI.enumerateLegacyRelations(document, { kind: "precedes" });
  if (complements.length !== 1 || complements[0].kind !== "complements") problems.push(`complements reads as ${complements.map((relation) => relation.kind).join(",") || "absent"}`);
  if (sameTheme.length !== 1) problems.push(`${sameTheme.length} same-theme relation(s)`);
  if (precedes.length !== 1) problems.push(`${precedes.length} precedes relation(s)`);
  for (const relation of sameTheme) {
    if (relation.from.nodeId === relation.to.nodeId) problems.push(`same-theme collapsed ${relation.from.localId} and ${relation.to.localId} into one node`);
  }
  // An unsupported kind is preserved, not dropped or renamed.
  const unsupported = importVariant("unsupportedKind");
  let orthogonal = [];
  if (!unsupported.ok) problems.push(`the unsupportedKind fixture refused: ${unsupported.code}`);
  else {
    orthogonal = LI.enumerateLegacyRelations(unsupported.value, { kind: "orthogonal" });
    if (orthogonal.length !== 1) problems.push(`an unsupported relation kind was ${orthogonal.length === 0 ? "dropped" : "duplicated"}`);
    else if (orthogonal[0].mapping.state !== "unsupported-vocabulary") problems.push(`the unsupported kind maps as ${orthogonal[0].mapping.state}`);
    if (!unsupported.value.diagnostics.some((line) => line.startsWith("unsupported-relation-kind:"))) problems.push("no diagnostic names the unsupported vocabulary");
  }
  // The DOMAIN lookup resolves a theme node without any graph traversal.
  const looked = LI.lookupLegacyDomainNode(document, { kind: "theme", id: "thm-core" });
  if (!looked) problems.push("lookupLegacyDomainNode(theme:thm-core) returned nothing");
  else if (looked.node.nodeId !== sameTheme[0]?.from.nodeId) problems.push("the looked-up node is not the relation's endpoint");

  if (problems.length > 0) {
    fail("RELATIONS", injected("lost-relation") ? "RELATION-LOST" : injected("lost-direction") ? "RELATION-DIRECTION-LOST" : "RELATION-WEAKENED", problems.join("; "));
  } else {
    pass(
      "RELATIONS",
      `kinds=${JSON.stringify(relations.map((relation) => relation.kind))} direction=forward/legacy-from-to-order evidence refs=${evidenceRefs} identityEffect=none; same-theme endpoints distinct; unsupported kind preserved (${orthogonal[0]?.mapping.state})`,
    );
  }
} catch (error) {
  fail("RELATIONS", "RELATIONS-THREW", String(error && error.message ? error.message : error));
}

// ── GRAPHLESS: three graph conditions, one domain hash ────────────────────────────────────
try {
  const problems = [];
  const root = makeTempDir("graphless");
  if (root && root.unavailable) {
    notEvaluated("GRAPHLESS", "TMP-UNAVAILABLE", `no writable temp root among ${JSON.stringify(root.unavailable)}`);
  } else {
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    const bytes = bytesOf("full");
    const graphDir = path.join(root, ".quay", "semantic-graph");
    // The INJECTION wires the import to the graph store — the exact coupling this arm forbids.
    const importHere = () => {
      if (injected("graph-coupling")) {
        JSON.parse(fs.readFileSync(path.join(graphDir, "graph-store.json"), "utf8")); // ⛔ graph-coupled
      }
      const result = LI.importLegacyDomainReport({ bytes, workspaceScope: "ws:criterion-graphless", sourcePath: "fixture/full.json" });
      if (!result.ok) throw new Error(`graphless import refused: ${result.code}`);
      return result.value;
    };

    if (fs.existsSync(graphDir)) problems.push("the harness left a graph directory behind before the first control");
    const absentGraph = importHere();
    if (fs.existsSync(graphDir)) problems.push("the import CREATED a graph directory");

    fs.mkdirSync(graphDir, { recursive: true });
    fs.writeFileSync(path.join(graphDir, "graph-store.json"), JSON.stringify({ schema: "pec-semantic-graph/v1", nodes: [] }));
    const plausibleGraph = importHere();

    fs.rmSync(graphDir, { recursive: true, force: true });
    fs.writeFileSync(graphDir, "corrupt: this file is where the graph DIRECTORY should be");
    const corruptGraph = importHere();

    const hashes = new Set([absentGraph.identity.domainHash, plausibleGraph.identity.domainHash, corruptGraph.identity.domainHash]);
    if (hashes.size !== 1) problems.push(`the domain hash changed across graph conditions: ${[...hashes].map((hash) => hash.slice(0, 18)).join(", ")}`);
    const comparison = LI.compareLegacyDomainSemantics(absentGraph, corruptGraph);
    if (comparison.evaluated !== true || comparison.ok !== true) problems.push(`absent-vs-corrupt comparison differs: ${first(comparison.differences.map((difference) => difference.code), 3)}`);

    // Publication + read-back FROM DISK, under the corrupt-graph condition.
    const published = LI.publishLegacyDomainDocument({ root, document: absentGraph, sourceBytes: bytes });
    if (!published.ok) problems.push(`publication refused: ${published.code}`);
    else {
      const readBack = LI.readPublishedLegacyDomain({ root });
      if (!readBack.ok) problems.push(`read-back refused: ${readBack.code}`);
      else if (readBack.value.document.identity.domainHash !== absentGraph.identity.domainHash) problems.push("the read-back document is not the published one");
      else if (!fs.existsSync(published.value.documentPath)) problems.push("the published artifact is not on disk");
    }
    if (fs.statSync(graphDir).isDirectory()) problems.push("publication turned the corrupt graph file into a directory");

    if (problems.length > 0) {
      fail("GRAPHLESS", injected("graph-coupling") ? "GRAPH-REQUIRED" : "GRAPHLESS-BROKEN", problems.join("; "));
    } else {
      pass(
        "GRAPHLESS",
        `domain hash ${absentGraph.identity.domainHash.slice(0, 22)}… identical under absent / plausible / corrupt graph; published ${path.basename(published.value.documentPath)} verified from disk; no graph directory created`,
      );
    }
  }
} catch (error) {
  fail("GRAPHLESS", injected("graph-coupling") ? "GRAPH-REQUIRED" : "GRAPHLESS-THREW", String(error && error.message ? error.message : error));
}

// ── CONTROL: the detectors bite (otherwise the arms above are tautologies) ────────────────
const rehash = (value) => {
  const copy = clone(value);
  delete copy.identity.domainHash;
  delete copy.identity.documentId;
  const hash = sha256(canonical(copy));
  copy.identity.domainHash = hash;
  copy.identity.documentId = "legacy-domain:" + hash.slice("sha256:".length, "sha256:".length + 16);
  return copy;
};
try {
  const problems = [];
  const detections = [];
  const cases = [
    ["relation-kind-changed", setPath(clone(document), "domain.relations.items.0.kind", "relates_to")],
    ["relation-direction-dropped", setPath(clone(document), "domain.relations.items.0.direction", null)],
    ["relation-evidence-missing", setPath(clone(document), "domain.relations.items.1.evidence", [])],
    ["theme-member-labels-changed", setPath(clone(document), "domain.themes.items.2.members.0.labels", ["report"])],
    ["authority-promoted", setPath(clone(document), "domain.themes.items.0.authority", "mechanical")],
  ];
  for (const [expected, forged] of cases) {
    const comparison = LI.compareLegacyDomainSemantics(document, rehash(forged));
    const codes = comparison.differences.map((difference) => difference.code);
    detections.push(`${expected}←${codes.join("|")}`);
    if (!codes.includes(expected)) problems.push(`${expected} was NOT detected (codes: ${first(codes, 3)})`);
    if (comparison.ok !== false) problems.push(`${expected} compared EQUAL`);
  }
  // A graph-REQUIRING path must fail where the shipping path does not: the control that makes
  // the GRAPHLESS arm a measurement instead of an assertion.
  const root = makeTempDir("control");
  if (root && root.unavailable) {
    notEvaluated("CONTROL", "TMP-UNAVAILABLE", "no writable temp root for the graph-coupled control");
  } else {
    let coupled = null;
    try {
      JSON.parse(fs.readFileSync(path.join(root, ".quay", "semantic-graph", "graph-store.json"), "utf8"));
      coupled = "did-not-fail";
    } catch (error) {
      coupled = error && error.code ? error.code : "threw";
    }
    if (coupled === "did-not-fail") problems.push("the graph-coupled control did not fail without a graph");
    const shipping = LI.importLegacyDomainReport({ bytes: bytesOf("full"), workspaceScope: scopeA, sourcePath: "fixture/full.json" });
    if (shipping.ok !== true) problems.push(`the shipping path failed where the control did: ${shipping.code}`);
    if (problems.length === 0) {
      pass("CONTROL", `5 forged documents each detected by name (${detections.join(", ")}); graph-coupled control failed graphless (${coupled}) while the shipping path passed`);
    } else {
      fail("CONTROL", "CONTROL-DOES-NOT-BITE", problems.join("; "));
    }
  }
} catch (error) {
  fail("CONTROL", "CONTROL-THREW", String(error && error.message ? error.message : error));
}

// ── TAMPER ────────────────────────────────────────────────────────────────────────────────
try {
  const problems = [];
  const genuine = LI.verifyLegacyDomainDocument(document, { sourceBytes: bytesOf("full") });
  if (genuine.ok !== true || genuine.evaluated !== true) problems.push(`the genuine document failed verification: ${first(genuine.issues.map((issue) => issue.code), 2)}`);

  const forgeries = [];
  const hashForged = setPath(clone(document), "identity.domainHash", "sha256:" + "0".repeat(64));
  forgeries.push(["domain-hash-mismatch", hashForged]);

  const nodeForged = rehash(setPath(clone(document), "domain.themes.items.0.node.nodeId", "dhnode:" + "0".repeat(24)));
  forgeries.push(["node-id-mismatch", nodeForged]);

  const anchorForged = rehash(setPath(clone(document), "domain.relations.items.0.evidence.0.anchorId", "dhanchor:" + "0".repeat(24)));
  forgeries.push(["evidence-anchor-changed", anchorForged]);

  // The payload forgery is RE-HASHED: the domain hash is consistent with the tampered bytes, so
  // only the reportHash re-derivation over the preserved payload can name it.
  const payloadForged = rehash(setPath(clone(document), "preserved.document.themes.0.title", "rewritten after the fact"));
  if (injected("corrupt-provenance")) {
    payloadForged.source.reportHash = LI.legacyReportHashOf(payloadForged.preserved.document);
    payloadForged.source.reportHashRecomputed = payloadForged.source.reportHash;
  }
  forgeries.push(["legacy-payload-mutated", payloadForged]);

  const promotionForged = rehash(setPath(clone(document), "domain.relations.items.0.authority", "mechanical"));
  forgeries.push(["authority-promotion", promotionForged]);

  const detected = [];
  for (const [expected, forged] of forgeries) {
    const verification = LI.verifyLegacyDomainDocument(forged);
    const codes = verification.issues.map((issue) => issue.code);
    detected.push(`${expected}←${codes[0] ?? "none"}`);
    if (verification.ok !== false) problems.push(`${expected} was ACCEPTED`);
    if (!codes.includes(expected)) problems.push(`${expected} was not named (got ${codes[0] ?? "none"})`);
  }
  const byteForged = LI.verifyLegacyDomainDocument(document, { sourceBytes: bytesOf("emptyRelations") });
  if (byteForged.ok !== false || !byteForged.issues.map((issue) => issue.code).includes("source-byte-hash-mismatch")) {
    problems.push(`other bytes read as ${byteForged.ok ? "ok" : byteForged.issues[0]?.code}`);
  }
  detected.push(`source-byte-hash-mismatch←${byteForged.issues[0]?.code}`);

  if (problems.length > 0) {
    fail("TAMPER", injected("corrupt-provenance") ? "TAMPER-UNDETECTED" : "TAMPER-CHECK-BROKEN", problems.join("; "));
  } else {
    pass("TAMPER", `genuine verifies; 6 forgeries each refused by name: ${detected.join(", ")}`);
  }
} catch (error) {
  fail("TAMPER", "TAMPER-THREW", String(error && error.message ? error.message : error));
}

// ── ANTIROLLBACK + layering ───────────────────────────────────────────────────────────────
try {
  const problems = [];
  if (CONTRACT.DEFAULT_ANALYSIS_KIND !== "report-claims") problems.push(`the default analysis kind moved to ${JSON.stringify(CONTRACT.DEFAULT_ANALYSIS_KIND)}`);
  if (canonical([...CONTRACT.ANALYSIS_KINDS]) !== canonical(["report-claims", "domain-history"])) problems.push(`ANALYSIS_KINDS = ${JSON.stringify([...CONTRACT.ANALYSIS_KINDS])}`);
  for (const module of ["contract.ts", "snapshot.ts", "facts.ts", "capabilities.ts", "task-analyzer.ts"]) {
    try {
      await import(mod(`packages/quay/src/semantic/domain-history/${module}`));
    } catch (error) {
      problems.push(`the previously shipped ${module} no longer imports: ${error.message}`);
    }
  }

  const importEdges = {};
  const pureLeafEdges = [];
  for (const file of ["identity.ts", "legacy-import.ts"]) {
    const source = fs.readFileSync(path.join(DOMAIN_DIR, file), "utf8");
    const specifiers = [...source.matchAll(/^\s*(?:import|export)[\s\S]*?from\s+"([^"]+)"/gm)].map((match) => match[1]);
    importEdges[file] = specifiers;
    if (specifiers.length === 0) problems.push(`${file}: the import scan found nothing (the instrument is broken)`);
    for (const specifier of specifiers) {
      // ⛔ Judge the TARGET, not the spelling (硬规则 2): every rule below reads the resolved
      // repo-relative path. Keying on the literal text `semantic/graph/` matched NOTHING, because a
      // module in this directory reaches the leaf as `../graph/string-array.ts` — `R.specifier`
      // alone never contains `semantic/`, so the graph rule could not fire (found by the empty
      // allowance in this arm's own reading; the rule was green and blind, 硬规则 3b).
      const resolvedRel = resolveSpecifier(file, specifier);
      if (resolvedRel !== null && resolvedRel.startsWith("packages/quay/src/semantic/graph/")) {
        // ── THE ONE PERMITTED EDGE INTO `semantic/graph/`: a ZERO-IMPORT PURE LEAF ────────────
        // The task's AC allows "pure identity-library reuse ... only as pure-function reuse that
        // does not require graph-store wiring". That is narrower than the directory: what is
        // forbidden is reaching a graph STORE/IMPORTER, and the allowance is CONDITIONAL on the
        // target still importing NOTHING — re-read here, every run. If the leaf ever gains an
        // import it is no longer a pure function, the allowance collapses and this arm goes red
        // (⛔ a fixed allowlist alone would keep blessing it silently — 硬规则 3b).
        const verdict = pureLeafVerdict(file, specifier);
        if (verdict.allowed) pureLeafEdges.push(verdict.resolved);
        else problems.push(`${file} reaches the graph layer via ${specifier}: ${verdict.reason}`);
      }
      const target = resolvedRel ?? specifier;
      if (/graph-store|graph-contract|theme-identity/.test(target)) problems.push(`${file} reaches a graph module via ${specifier} → ${target}`);
      if (resolvedRel !== null && /(^|\/)report\//.test(resolvedRel)) problems.push(`${file} reaches the report layer via ${specifier} → ${resolvedRel}`);
      if (resolvedRel !== null && !ALLOWED_IMPORT_PREFIXES.some((prefix) => resolvedRel.startsWith(prefix))) {
        problems.push(`${file} reaches an unexpected layer via ${specifier} → ${resolvedRel}`);
      }
    }
  }
  // ── NEGATIVE CONTROL for the allowance above (硬规则 4: an exemption with no demonstrated
  // refusal is indistinguishable from no check at all). The SAME predicate, run on specifiers that
  // must NOT be allowed: the non-leaf graph module this repo already has (`agent-context.ts` imports
  // the leaf), a graph-store-style name, and a specifier that resolves to nothing. If any of these
  // came back `allowed`, the allowance would be a blanket permit and this arm would be green for
  // the wrong reason.
  for (const [fileName, specifier, why] of [
    ["legacy-import.ts", "../graph/agent-context.ts", "a graph module that is not a leaf"],
    ["legacy-import.ts", "../graph/graph-store.ts", "the graph store"],
    ["legacy-import.ts", "../graph/no-such-leaf.ts", "a specifier that resolves to nothing"],
  ]) {
    if (pureLeafVerdict(fileName, specifier).allowed) problems.push(`the pure-leaf allowance accepted ${specifier} (${why}) — it is a blanket permit`);
  }
  const identitySource = fs.readFileSync(path.join(DOMAIN_DIR, "identity.ts"), "utf8").replace(/\/\/[^\n]*/g, "");
  if (/\brequire\(|from\s+"node:|from\s+"fs"/.test(identitySource)) problems.push("identity.ts touches the filesystem/runtime — it must be a pure function layer");

  if (problems.length > 0) {
    fail("ANTIROLLBACK", "ANTIROLLBACK-BROKEN", problems.join("; "));
  } else {
    pass(
      "ANTIROLLBACK",
      `DEFAULT_ANALYSIS_KIND=${CONTRACT.DEFAULT_ANALYSIS_KIND} ANALYSIS_KINDS=${JSON.stringify([...CONTRACT.ANALYSIS_KINDS])}; 5 prior domain modules import; identity.ts edges=${JSON.stringify(importEdges["identity.ts"])} legacy-import.ts edges=${JSON.stringify(importEdges["legacy-import.ts"].filter((specifier) => !specifier.startsWith("./identity")))}; pure-leaf allowance=${JSON.stringify(pureLeafEdges)} (negative control: agent-context/graph-store/missing-leaf all refused)`,
    );
  }
} catch (error) {
  fail("ANTIROLLBACK", "ANTIROLLBACK-THREW", String(error && error.message ? error.message : error));
}

output();

// ── local helpers that need the module scope above ────────────────────────────────────────

/** The repo-relative path a RELATIVE import specifier written in `file` resolves to, or `null` for a
 *  bare/`node:` specifier (which names no file in this tree). Resolved — not pattern-matched — so
 *  the layer rules judge the file the import ACTUALLY reaches (硬规则 2). */
function resolveSpecifier(file, specifier) {
  if (!specifier.startsWith(".")) return null;
  const resolved = path.resolve(DOMAIN_DIR, file, "..", specifier);
  return path.relative(ROOT, resolved).split(path.sep).join("/");
}

/** Is `specifier` (as written in `file`, a module inside `DOMAIN_DIR`) an allowed pure-leaf edge?
 *  Allowed ⇔ it resolves to `PURE_LEAF_PATH`, that file exists, and it carries NO import edge and
 *  no `require(`. Every other outcome is a refusal WITH A REASON — never a bare boolean that reads
 *  the same when the check could not run (硬规则 3b). */
function pureLeafVerdict(file, specifier) {
  const relResolved = resolveSpecifier(file, specifier) ?? specifier;
  if (relResolved !== PURE_LEAF_PATH) return { allowed: false, resolved: relResolved, reason: `→ ${relResolved} is not the pure leaf` };
  const resolved = path.join(ROOT, relResolved);
  if (!fs.existsSync(resolved)) return { allowed: false, resolved: relResolved, reason: "the pure leaf does not exist" };
  const leafSource = fs
    .readFileSync(resolved, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  const leafEdges = [...leafSource.matchAll(/\bfrom\s+"([^"]+)"|^\s*import\s+"([^"]+)"/gm)].map((match) => match[1] ?? match[2]);
  if (leafEdges.length > 0) return { allowed: false, resolved: relResolved, reason: `the pure-leaf allowance collapsed: it now imports ${JSON.stringify(leafEdges)}` };
  if (/\brequire\s*\(/.test(leafSource)) return { allowed: false, resolved: relResolved, reason: "the pure-leaf allowance collapsed: it now calls require()" };
  return { allowed: true, resolved: relResolved, reason: "zero-import leaf" };
}

function setPath(target, dotted, value) {
  const parts = dotted.split(".");
  let cursor = target;
  for (const part of parts.slice(0, -1)) cursor = cursor[Number.isInteger(Number(part)) && /^\d+$/.test(part) ? Number(part) : part];
  const last = parts[parts.length - 1];
  cursor[/^\d+$/.test(last) ? Number(last) : last] = value;
  return target;
}
