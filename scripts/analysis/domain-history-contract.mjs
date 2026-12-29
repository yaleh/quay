#!/usr/bin/env node
// scripts/analysis/domain-history-contract.mjs — AC-1101's criterion
// (GOAL-932 Q1; task gap-domain-history-contract-capabilities).
//
// ── WHAT THIS ANSWERS ────────────────────────────────────────────────────────────────────────────
// 「这份领域历史合同，真的能区分它声称要区分的东西吗？」 — asked of the SHIPPING implementation, not
// of prose. Every arm below imports the shipping modules and RUNS them:
//
//   IMPORT        the three modules import (a deleted/renamed implementation is a NAMED failure,
//                 ⛔ never a green "file absent" or a borrowed old PEC verdict);
//   SURFACE       the required functions exist AND discriminate — a validator that accepted `{}`
//                 would pass any presence check while proving nothing (硬规则 4), so the arm
//                 requires a known-bad document to be refused and a known-good one to be accepted;
//   FIXTURE       every case in plugin/test/fixtures/domain-history-contract.json is evaluated by
//                 the shipping evaluator against its OWN declared expectation (a valid case must be
//                 accepted; an invalid case must be refused with the EXACT code it names);
//   REFUTATION    the three readings an earlier candidate could NOT represent are representable
//                 now and still falsifiable: an attempted-but-refused read (`read-failed` /
//                 `rotation`), a PARTIAL reading that keeps its items (`truncated`), and the real
//                 THSR payload (theme title/summary · relation note · development explanation ·
//                 open-item question/reason/category/status · per-item mechanical|model|proposed
//                 with a byte-checkable raw-reply binding); each positive is paired with the named
//                 refusal its forgery earns;
//   DOCS          both fenced examples in docs/references/domain-history-contract.md are validated
//                 by shipping code, and the capabilities example must EQUAL the current shipping
//                 document field-by-field (so a stale doc example is a red criterion);
//   CAPABILITIES  the shipping probe calls zero models, writes nothing, refuses an unknown kind by
//                 name, and does NOT advertise the domain generator or any collector;
//   NEGATIVE      cross-scope evidence, a stale report hash, an absent→evaluated-zero collapse, a
//                 tampered/foreign/malformed cursor and malformed JSON each produce a NAMED refusal;
//   ANTIROLLBACK  the legacy claims contract (default kind, report schema, snapshot schema, latest
//                 path) is unchanged, and the three domain modules import NOTHING from the report
//                 service, the model host or the plugin layer (dependency direction is a leaf fact).
//
// ── EXIT CODES ─────────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED.   2 = usage error.
//   3 = NOT-EVALUATED (an input this criterion needs is absent, e.g. the fixture file is missing) —
//       nonzero on purpose: 「读不到输入」 must never aggregate to green (硬规则 3b).
//
// ── WHAT IT REFUSES TO DO ──────────────────────────────────────────────────────────────────────
//  · ⛔ It never trusts the fixture's own hashes as evidence: it re-runs the shipping validator.
//  · ⛔ It never reports a count it did not print a sample for (硬规则 2): every arm prints the
//       first codes/values it actually saw.
//  · ⛔ It never writes: the criterion is read-only (no `.quay/reports` write, no artifact mutation).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const FIXTURE = path.join(ROOT, "plugin", "test", "fixtures", "domain-history-contract.json");
const DOC = path.join(ROOT, "docs", "references", "domain-history-contract.md");
const DOMAIN_DIR = path.join(ROOT, "packages", "quay", "src", "semantic", "domain-history");

const WANT_JSON = process.argv.includes("--json");
const ARGS = process.argv.slice(2);
if (ARGS.length > 0 && !ARGS.includes("--check") && !WANT_JSON) {
  console.error("usage: node scripts/analysis/domain-history-contract.mjs --check [--json]");
  process.exit(2);
}
if (!ARGS.includes("--check")) {
  console.error("usage: node scripts/analysis/domain-history-contract.mjs --check [--json]");
  process.exit(2);
}

/** One arm's reading. `state` is an ENUM: pass | fail | not-evaluated (⛔ no boolean). */
const arms = [];
function record(arm, state, detail, extra = {}) {
  arms.push({ arm, state, detail, ...extra });
}
function fail(arm, code, detail) {
  record(arm, "fail", `${code}: ${detail}`, { code });
}
function notEvaluated(arm, code, detail) {
  record(arm, "not-evaluated", `${code}: ${detail}`, { code });
}
function pass(arm, detail, extra = {}) {
  record(arm, "pass", detail, extra);
}

const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

// ── ARM: IMPORT ─────────────────────────────────────────────────────────────────────────────
let contract;
let capabilitiesModule;
let registryModule;
try {
  contract = await load("packages/quay/src/semantic/domain-history/contract.ts");
  capabilitiesModule = await load("packages/quay/src/semantic/domain-history/capabilities.ts");
  registryModule = await load("packages/quay/src/semantic/domain-history/registry.ts");
  pass("IMPORT", "all three domain-history modules imported from the shipping tree");
} catch (err) {
  fail("IMPORT", "IMPLEMENTATION-UNREADABLE", `${(err && err.message) || String(err)} — a missing or unreadable implementation is a named failure, never a zero reading`);
  output();
}

// ── ARM: SURFACE ────────────────────────────────────────────────────────────────────────────
const REQUIRED = [
  ["contract.ts", contract, ["validateDomainReport", "validateCapabilitiesDocument", "validateContractFixture", "evaluateFixtureCase", "issueCursor", "verifyCursor", "sealReportIdentity", "parseDomainReport", "computeReportHash", "describeDomainContract", "locatorRefProblem"]],
  ["capabilities.ts", capabilitiesModule, ["buildCapabilitiesDocument", "renderCapabilitiesText"]],
  ["registry.ts", registryModule, ["createFactSourceRegistry", "registerFactSource", "dispatchFactSource", "validateFactSourceReading", "createAnalyzerRegistry", "registerAnalyzer", "dispatchAnalyzer", "shippingFactSourceRegistry", "shippingAnalyzerRegistry"]],
];
{
  const missing = [];
  for (const [file, mod, names] of REQUIRED) {
    for (const name of names) {
      if (typeof mod?.[name] !== "function") missing.push(`${file}:${name}`);
    }
  }
  if (missing.length > 0) {
    fail("SURFACE", "IMPLEMENTATION-SURFACE-MISSING", `missing callable export(s): ${missing.join(", ")} (${missing.length}/${REQUIRED.reduce((n, r) => n + r[2].length, 0)})`);
  } else {
    // DISCRIMINATION: a validator that accepts everything proves nothing (硬规则 4).
    const garbage = contract.validateDomainReport({});
    const garbageCodes = garbage.ok ? [] : garbage.issues.map((i) => i.code);
    const sealedProbe = contract.validateDomainReport(contract.sealReportIdentity({
      schema: contract.DOMAIN_HISTORY_SCHEMA,
      contractVersion: contract.DOMAIN_HISTORY_CONTRACT_VERSION,
      producerVersion: contract.DOMAIN_HISTORY_PRODUCER_VERSION,
      analysis: { kind: "domain-history", synthesis: "none", modelCalls: 0 },
      selection: { mode: "all-tasks", roots: [], closure: null, resolvedIds: [], exclusions: [], displayWindow: null },
      coverage: [{ source: "task", state: "unimported", authority: "unknown", authorityByField: [], recordCount: null, omitted: null, observedThrough: null, diagnostics: ["probe"] }],
      taskSemantics: { state: "unimported", reason: "probe", items: [], omitted: null },
      themes: { state: "unimported", reason: "probe", items: [], omitted: null },
      relations: { state: "unimported", reason: "probe", items: [], omitted: null },
      developments: { state: "unimported", reason: "probe", items: [], omitted: null },
      openItems: { state: "unimported", reason: "probe", items: [], omitted: null },
      comparison: null,
      identity: {
        workspaceScope: "ws:0000000000000000",
        analysisId: "analysis/probe",
        runId: null,
        reportId: null,
        sourceHash: "0".repeat(64),
        reportHash: null,
        observedThrough: null,
        clocks: {
          event: { basis: "event", precision: "unknown", at: null, interval: null },
          observed: { basis: "observed", precision: "unknown", at: null, interval: null },
          generated: { basis: "generated", precision: "second", at: "2026-12-30T00:00:00Z", interval: null },
        },
      },
    }));
    if (garbage.ok) {
      fail("SURFACE", "VALIDATOR-NOT-DISCRIMINATING", "validateDomainReport accepted `{}` — an accept-everything validator cannot be evidence for any of this criterion's claims");
    } else if (garbageCodes.length === 0) {
      fail("SURFACE", "VALIDATOR-NOT-DISCRIMINATING", "validateDomainReport refused `{}` but emitted NO named issue codes");
    } else if (!sealedProbe.ok) {
      fail("SURFACE", "VALIDATOR-OVERSTRICT", `a minimal well-formed probe was refused: ${sealedProbe.issues.map((i) => i.code).join(",")}`);
    } else {
      pass("SURFACE", `all ${REQUIRED.reduce((n, r) => n + r[2].length, 0)} required exports callable; '{}' refused with ${garbageCodes.length} named code(s), sample: ${garbageCodes.slice(0, 3).join(",")}; a minimal valid probe accepted`);
    }
  }
}

// ── ARM: FIXTURE ────────────────────────────────────────────────────────────────────────────
let fixture = null;
if (!fs.existsSync(FIXTURE)) {
  notEvaluated("FIXTURE", "FIXTURE-ABSENT", `${path.relative(ROOT, FIXTURE)} does not exist — there is no representative sample to evaluate`);
} else {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  } catch (err) {
    fail("FIXTURE", "FIXTURE-UNREADABLE", `not JSON: ${err.message}`);
  }
  if (parsed !== undefined) {
    const bundleCheck = contract.validateContractFixture(parsed);
    if (!bundleCheck.ok) {
      fail("FIXTURE", "FIXTURE-SHAPE-INVALID", bundleCheck.issues.map((i) => `${i.code}@${i.path}`).join("; "));
    } else {
      fixture = bundleCheck.value;
      const names = Object.keys(fixture.cases);
      const evaluated = names.map((name) => ({ name, result: contract.evaluateFixtureCase(fixture, name) }));
      const refused = evaluated.filter((entry) => !entry.result.ok);
      const failing = evaluated.filter((entry) => entry.result.ok && !entry.result.evaluation.pass);
      if (refused.length > 0) {
        fail("FIXTURE", "FIXTURE-EVALUATION-REFUSED", refused.map((e) => `${e.name}: ${e.result.code} — ${e.result.reason}`).join("; "));
      } else if (failing.length > 0) {
        fail(
          "FIXTURE",
          "FIXTURE-CASE-MISMATCH",
          failing.map((e) => `${e.name}: expected ${JSON.stringify(e.result.evaluation.expect)}, saw ${e.result.evaluation.reason}`).join("; "),
        );
      } else {
        const byTarget = { report: 0, capabilities: 0, cursor: 0 };
        for (const entry of evaluated) byTarget[entry.result.evaluation.target] += 1;
        const representative = fixture.cases["representative-lossless-multilabel"];
        const themeCount = representative?.document?.themes?.items?.length ?? 0;
        const themeLabels = representative?.document?.themes?.items?.reduce((n, t) => n + (Array.isArray(t.labels) ? t.labels.length : 0), 0) ?? 0;
        const multilabelTheme = representative?.document?.themes?.items?.filter((t) => t.labels.length > 1).length ?? 0;
        const omitted = contract.evaluateFixtureCase(fixture, "relations-omitted-legacy-plantuml");
        const empty = contract.evaluateFixtureCase(fixture, "relations-explicit-empty");
        if (themeCount !== 16) {
          fail("FIXTURE", "FIXTURE-THEME-COUNT", `the representative report carries ${themeCount} themes, expected 16`);
        } else if (multilabelTheme === 0) {
          fail("FIXTURE", "FIXTURE-NOT-MULTILABEL", "no representative theme carries more than one label — the many-label claim is unexercised");
        } else if (!omitted.ok || !empty.ok) {
          fail("FIXTURE", "FIXTURE-PAIR-MISSING", "the absent/empty relation pair could not be evaluated");
        } else if (omitted.evaluation.documentHash === empty.evaluation.documentHash) {
          fail("FIXTURE", "FIXTURE-PAIR-COLLAPSED", "`relations-omitted-legacy-plantuml` and `relations-explicit-empty` canonicalise to the SAME bytes — the two facts are not distinguishable");
        } else {
          pass(
            "FIXTURE",
            `${names.length} case(s) evaluated by shipping code (report=${byTarget.report}, capabilities=${byTarget.capabilities}, cursor=${byTarget.cursor}); 16 themes / ${themeLabels} labels (${multilabelTheme} multilabel); absent≠empty bytes (${omitted.evaluation.documentHash.slice(0, 8)} vs ${empty.evaluation.documentHash.slice(0, 8)})`,
          );
        }
      }
    }
  }
}

// ── ARM: REFUTATION — the three readings the FIRST candidate could not represent ───────────
{
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const codesOf = (value) => {
    const result = contract.validateDomainReport(value);
    return result.ok ? [] : result.issues.map((i) => i.code);
  };
  const checks = [];
  const need = (name, ok, detail) => checks.push({ name, ok, detail: ok ? "" : detail });
  const caseOf = (name) => fixture?.cases?.[name]?.document;
  const readFailedDoc = caseOf("coverage-read-failed-and-rotation");
  const truncatedDoc = caseOf("truncated-retains-known-items");
  const payloadDoc = caseOf("representative-thsr-model-payload");
  if (!readFailedDoc || !truncatedDoc || !payloadDoc) {
    notEvaluated("REFUTATION", "REFUTATION-BASE-ABSENT", "one of coverage-read-failed-and-rotation / truncated-retains-known-items / representative-thsr-model-payload is missing from the fixture bundle — the three scenarios cannot be judged");
  } else {
    // ── (1) an attempted read that was refused is representable, and is not a zero ──────────
    need("read-failed + rotation accepted", contract.validateDomainReport(readFailedDoc).ok === true, codesOf(readFailedDoc).join(","));
    const failed = readFailedDoc.coverage.find((entry) => entry.state === "read-failed");
    const rotated = readFailedDoc.coverage.find((entry) => entry.state === "rotation");
    need("the refusal carries no count", Boolean(failed) && failed.recordCount === null, JSON.stringify(failed?.recordCount));
    need("the rotated window is its own state", Boolean(rotated) && rotated.recordCount === null, JSON.stringify(rotated?.state));
    const disguised = clone(readFailedDoc);
    disguised.coverage.find((entry) => entry.state === "read-failed").recordCount = 0;
    const disguisedCodes = codesOf(contract.sealReportIdentity(disguised));
    need("a refusal reporting zero records is refused BY NAME", disguisedCodes.includes("coverage-state-mismatch"), JSON.stringify(disguisedCodes.slice(0, 4)));

    // ── (2) a PARTIAL reading keeps what it read ──────────────────────────────────────────
    need("truncated report accepted", contract.validateDomainReport(truncatedDoc).ok === true, codesOf(truncatedDoc).join(","));
    need("truncated keeps its three themes", truncatedDoc.themes.state === "truncated" && truncatedDoc.themes.items.length === 3, `state=${truncatedDoc.themes.state} items=${truncatedDoc.themes.items.length}`);
    need(
      "truncation states both the retained count and the omission",
      truncatedDoc.themes.omitted === 2 && truncatedDoc.coverage[0].recordCount === 3 && truncatedDoc.coverage[0].omitted === 4,
      `themes.omitted=${truncatedDoc.themes.omitted} coverage=${truncatedDoc.coverage[0].recordCount}/${truncatedDoc.coverage[0].omitted}`,
    );
    const silentTruncation = clone(truncatedDoc);
    silentTruncation.themes = { ...silentTruncation.themes, omitted: null };
    const silentCodes = codesOf(contract.sealReportIdentity(silentTruncation));
    need("a truncation with no omission is refused", silentCodes.includes("truncated-without-omission"), JSON.stringify(silentCodes.slice(0, 4)));

    // ── (3) the real THSR payload, per-item authority and the replay binding ──────────────
    need("THSR payload accepted", contract.validateDomainReport(payloadDoc).ok === true, codesOf(payloadDoc).join(","));
    const theme0 = payloadDoc.themes.items[0];
    const relation0 = payloadDoc.relations.items[0];
    const development0 = payloadDoc.developments.items[0];
    const openItem0 = payloadDoc.openItems.items[0];
    need("theme title + summary preserved under model authority", Boolean(theme0?.title) && Boolean(theme0?.summary) && theme0.evidenceType === "model", JSON.stringify(theme0));
    need(
      "relation keeps its original kind/direction AND its note",
      Boolean(relation0?.note) && relation0.kind === "plantuml.arrow|left-to-right" && relation0.direction === "reverse",
      JSON.stringify({ kind: relation0?.kind, direction: relation0?.direction, note: relation0?.note }),
    );
    need("development keeps its explanation", Boolean(development0?.explanation), JSON.stringify(development0?.explanation));
    need(
      "open item keeps question/reason/category/status",
      [openItem0?.question, openItem0?.reason, openItem0?.category, openItem0?.status].every((v) => typeof v === "string" && v.length > 0),
      JSON.stringify(openItem0),
    );
    const replayBound = [theme0, relation0, openItem0].every((item) =>
      item.evidence.some((ref) => ref.spans.some((span) => span.rawHash === item.provenance.rawReplyHash && typeof span.excerpt === "string" && span.excerpt.length > 0)));
    need("every model item cites its COMPLETE raw reply", replayBound, "a model item's provenance hash is not bound to a cited span carrying the text");
    const roundTrip = contract.parseDomainReport(contract.canonicalDomainReport(payloadDoc));
    need(
      "the payload survives the canonical round trip",
      roundTrip.ok && contract.canonicalDomainReport(roundTrip.value) === contract.canonicalDomainReport(payloadDoc) && roundTrip.value.themes.items[0].title === theme0.title,
      roundTrip.ok ? "the payload changed across the round trip" : JSON.stringify(roundTrip.issues.slice(0, 4)),
    );
    const forgeries = [
      ["an authority outside the vocabulary", (doc) => { doc.themes.items[0].evidenceType = "inferred"; }, "evidence-type-unknown"],
      ["a mechanical item binding a producer reply", (doc) => {
        doc.themes.items[0].evidenceType = "mechanical";
        doc.themes.items[0].provenance = { evidenceType: "mechanical", producerId: null, sourceKind: "attempt", rawReplyHash: doc.themes.items[0].evidence[0].spans[0].rawHash };
      }, "provenance-mismatch"],
      ["a model theme that names nothing", (doc) => { doc.themes.items[0].title = null; doc.themes.items[0].summary = null; }, "theme-payload-missing"],
      ["a model claim whose reply is not cited", (doc) => {
        doc.themes.items[0].evidence = [{
          evidenceId: "ev-hash-only",
          locator: { workspaceScope: doc.identity.workspaceScope, source: "task", ref: "quay-001", selector: null },
          spans: [{ start: 0, end: 4, rawHash: "a".repeat(64), excerpt: null, excerptHash: null }],
          observedAt: { basis: "observed", precision: "second", at: "2026-12-29T00:00:00Z", interval: null },
        }];
      }, "raw-reply-not-cited"],
      ["model payload inside a zero-model report", (doc) => { doc.analysis = { kind: "domain-history", synthesis: "none", modelCalls: 0 }; }, "model-provenance-without-model-calls"],
      ["a dropped payload slot", (doc) => { delete doc.relations.items[0].note; }, "missing-field"],
    ];
    for (const [label, mutate, code] of forgeries) {
      const forged = clone(payloadDoc);
      mutate(forged);
      const codes = codesOf(contract.sealReportIdentity(forged));
      need(`${label} is refused`, codes.includes(code), `${JSON.stringify(code)} missing from ${JSON.stringify(codes.slice(0, 5))}`);
    }
    const failing = checks.filter((check) => !check.ok);
    if (failing.length > 0) {
      fail("REFUTATION", "REFUTATION-SCENARIO-UNREPRESENTABLE", failing.map((f) => `${f.name}: ${f.detail}`).join("; "));
    } else {
      pass(
        "REFUTATION",
        `${checks.length} check(s): read-failed/rotation representable (count stays null), truncated keeps ${truncatedDoc.themes.items.length} items + omitted ${truncatedDoc.themes.omitted}, THSR payload keeps title/summary/note/explanation/question/reason/category/status with ${forgeries.length} named forgeries refused`,
      );
    }
  }
}

// ── ARM: DOCS ───────────────────────────────────────────────────────────────────────────────
{
  if (!fs.existsSync(DOC)) {
    notEvaluated("DOCS", "DOC-ABSENT", `${path.relative(ROOT, DOC)} does not exist — the reference the examples are validated from is missing`);
  } else {
    const text = fs.readFileSync(DOC, "utf8");
    const blocks = [...text.matchAll(/```json ([^\n]*)\n([\s\S]*?)```/g)].map((m) => ({ info: m[1].trim(), body: m[2] }));
    const reportBlocks = blocks.filter((b) => b.info === "domain-history-report");
    const capabilityBlocks = blocks.filter((b) => b.info === "domain-history-capabilities");
    if (reportBlocks.length === 0) {
      fail("DOCS", "DOC-EXAMPLE-MISSING", "the reference carries no ```json domain-history-report example — a doc with no validated example cannot drift-check the contract it describes");
    } else if (capabilityBlocks.length === 0) {
      fail("DOCS", "DOC-EXAMPLE-MISSING", "the reference carries no ```json domain-history-capabilities example");
    } else {
      const reportChecks = reportBlocks.map((b) => contract.parseDomainReport(b.body));
      const badReport = reportChecks.findIndex((r) => !r.ok);
      const shipping = capabilitiesModule.buildCapabilitiesDocument();
      if (badReport !== -1) {
        fail("DOCS", "DOC-REPORT-EXAMPLE-INVALID", `example #${badReport + 1}: ${reportChecks[badReport].issues.map((i) => `${i.code}@${i.path}`).join("; ")}`);
      } else if (!shipping.ok) {
        fail("DOCS", "DOC-CAPABILITY-PROBE-FAILED", shipping.reason);
      } else {
        const drift = [];
        capabilityBlocks.forEach((block, index) => {
          const parsed = contract.validateCapabilitiesDocument(JSON.parse(block.body));
          if (!parsed.ok) {
            drift.push(`example #${index + 1}: invalid (${parsed.issues.map((i) => i.code).join(",")})`);
            return;
          }
          if (contract.canonicalJson(parsed.value) !== contract.canonicalJson(shipping.document)) {
            drift.push(`example #${index + 1}: differs from the shipping capability document — the doc example is STALE`);
          }
        });
        if (drift.length > 0) {
          fail("DOCS", "DOC-CAPABILITY-EXAMPLE-STALE", drift.join("; "));
        } else {
          pass("DOCS", `${reportBlocks.length} report example(s) accepted by validateDomainReport; ${capabilityBlocks.length} capability example(s) equal to the shipping document; ${blocks.length} fenced json block(s) scanned`);
        }
      }
    }
  }
}

// ── ARM: CAPABILITIES ───────────────────────────────────────────────────────────────────────
{
  const built = capabilitiesModule.buildCapabilitiesDocument();
  if (!built.ok) {
    fail("CAPABILITIES", "PROBE-REFUSED", `${built.code}: ${built.reason}`);
  } else {
    const document = built.document;
    const domain = document.kinds.find((k) => k.kind === "domain-history");
    const claims = document.kinds.find((k) => k.kind === "report-claims");
    const domainRun = domain?.operations.find((o) => o.operation === "run");
    const domainPublish = domain?.operations.find((o) => o.operation === "publish");
    const implementedSources = document.kinds.flatMap((k) => k.sources).filter((s) => s.state.startsWith("evaluated"));
    const zeroModel = document.sideEffects.modelCalls === "none" && document.sideEffects.runWrites === "none" && document.sideEffects.latestWrites === "none";
    const unknownKind = capabilitiesModule.buildCapabilitiesDocument({ kind: "no-such-kind" });
    const unregistered = capabilitiesModule.buildCapabilitiesDocument({
      kind: "domain-history",
      analyzers: registryModule.createAnalyzerRegistry(),
    });
    const problems = [];
    if (document.defaultKind !== "report-claims") problems.push(`defaultKind=${document.defaultKind} (the legacy claims report must stay the default)`);
    if (!claims || claims.isDefault !== true || claims.state !== "implemented") problems.push("the legacy claims kind is not advertised as the implemented default");
    if (!domain) problems.push("the domain-history kind is not advertised at all");
    if (domainRun?.state !== "unsupported") problems.push(`domain-history run state=${JSON.stringify(domainRun?.state)} (the contract stage has NO generator; advertising it would be the exact defect Q1 exists to prevent)`);
    if (domainPublish?.state !== "unsupported") problems.push(`domain-history publish state=${JSON.stringify(domainPublish?.state)}`);
    if (implementedSources.length !== 0) problems.push(`${implementedSources.length} source row(s) advertised as evaluated (${implementedSources.map((s) => s.source).join(",")}) but no collector ships`);
    if (!zeroModel) problems.push("sideEffects does not declare the zero-model / zero-write contract");
    if (unknownKind.ok) problems.push("an UNKNOWN kind was answered with a document instead of a refusal");
    if (!unregistered.ok && unregistered.code !== "unregistered-kind") problems.push(`a contract kind with an empty analyzer registry produced ${unregistered.code}, expected unregistered-kind`);
    if (unregistered.ok) problems.push("a contract kind with an empty analyzer registry was advertised anyway");
    if (problems.length > 0) {
      fail("CAPABILITIES", "CAPABILITY-OVERCLAIM", problems.join("; "));
    } else {
      pass(
        "CAPABILITIES",
        `default=${document.defaultKind}; domain run/publish=unsupported; ${document.kinds[0].sources.length} source row(s) all non-evaluated; unknown kind refused by ${JSON.stringify(unknownKind.code)}; empty registry refused by ${JSON.stringify(unregistered.code)}`,
      );
    }
  }
}

// ── ARM: NEGATIVE CONTROLS (in memory, on the shipping code) ───────────────────────────────
{
  const sample = fixture?.cases?.["representative-lossless-multilabel"]?.document;
  if (!sample) {
    notEvaluated("NEGATIVE", "NEGATIVE-BASE-ABSENT", "no representative report is available to mutate");
  } else {
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const codesOf = (value) => {
      const result = contract.validateDomainReport(value);
      return result.ok ? [] : result.issues.map((i) => i.code);
    };
    const checks = [];
    const expectCode = (name, value, code) => {
      const codes = codesOf(value);
      checks.push({ name, ok: codes.includes(code), detail: codes.includes(code) ? "" : `expected ${code}; saw ${JSON.stringify(codes.slice(0, 4))}` });
    };

    const crossScope = clone(sample);
    crossScope.themes.items[0].evidence[0].locator.workspaceScope = "ws:deadbeefdeadbeef";
    expectCode("cross-scope evidence", contract.sealReportIdentity(crossScope), "evidence-scope-mismatch");

    const staleHash = clone(sample);
    staleHash.relations.items[0].kind = "edited-without-reseal";
    expectCode("stale report hash", staleHash, "report-hash-mismatch");

    const collapsed = clone(sample);
    collapsed.relations = { state: "evaluated-zero", reason: "never collected", items: [], omitted: null };
    expectCode("absent→evaluated-zero collapse", contract.sealReportIdentity(collapsed), "collection-state-mismatch");

    const malformed = contract.parseDomainReport("{ not json");
    checks.push({ name: "malformed JSON", ok: !malformed.ok && malformed.issues.some((i) => i.code === "parse-error"), detail: malformed.ok ? "malformed JSON was accepted" : "" });

    const good = contract.issueCursor(sample, { querySnapshot: "query/n", position: "offset:0" });
    const cursorState = (cursor, querySnapshot = "query/n") => {
      const verified = contract.verifyCursor(sample, cursor);
      if (verified.state !== "ok") return verified.state;
      return contract.verifyCursorQuery(verified.cursor, querySnapshot).state;
    };
    const cursorOk = cursorState(good);
    const cursorCross = cursorState({ ...good, workspaceScope: "ws:deadbeefdeadbeef" });
    const cursorForeign = cursorState({ ...good, reportHash: "f".repeat(64) });
    const cursorForeignAnalysis = cursorState({ ...good, analysisId: "analysis/other" });
    const cursorForeignQuery = cursorState(good, "query/other");
    const cursorMalformed = cursorState({ workspaceScope: "ws:0f1e2d3c4b5a6978" });
    const cursorExpected = { ok: cursorOk, cross: cursorCross, foreign: cursorForeign, analysis: cursorForeignAnalysis, query: cursorForeignQuery, malformed: cursorMalformed };
    const cursorProblems = [];
    if (cursorOk !== "ok") cursorProblems.push(`a cursor issued from the report read ${cursorOk}`);
    if (cursorCross !== "cross-scope") cursorProblems.push(`cross-scope read ${cursorCross}`);
    if (cursorForeign !== "foreign-report") cursorProblems.push(`foreign report hash read ${cursorForeign}`);
    if (cursorForeignAnalysis !== "foreign-analysis") cursorProblems.push(`foreign analysis read ${cursorForeignAnalysis}`);
    if (cursorForeignQuery !== "foreign-query") cursorProblems.push(`foreign query read ${cursorForeignQuery}`);
    if (cursorMalformed !== "malformed") cursorProblems.push(`malformed cursor read ${cursorMalformed}`);
    if (cursorProblems.length > 0) checks.push({ name: "cursor binding", ok: false, detail: cursorProblems.join("; ") });
    else checks.push({ name: "cursor binding", ok: true, detail: Object.values(cursorExpected).join("/") });

    const failing = checks.filter((check) => !check.ok);
    if (failing.length > 0) {
      fail("NEGATIVE", "NEGATIVE-CONTROL-MISSED", failing.map((f) => `${f.name}: ${f.detail}`).join("; "));
    } else {
      pass("NEGATIVE", `${checks.length} control(s) produced their named refusal (${checks.map((c) => c.name).join(", ")}); cursor outcomes ${cursorOk}/${cursorCross}/${cursorForeign}/${cursorForeignAnalysis}/${cursorForeignQuery}/${cursorMalformed}`);
    }
  }
}

// ── ARM: ANTI-ROLLBACK + DEPENDENCY DIRECTION ──────────────────────────────────────────────
{
  const problems = [];
  if (contract.DEFAULT_ANALYSIS_KIND !== "report-claims") problems.push(`DEFAULT_ANALYSIS_KIND=${contract.DEFAULT_ANALYSIS_KIND}`);
  if (contract.ANALYSIS_KINDS[0] !== "report-claims") problems.push(`ANALYSIS_KINDS[0]=${contract.ANALYSIS_KINDS[0]}`);
  const runStore = await load("packages/quay/src/report/report-run-store.ts");
  const snapshot = await load("packages/quay/src/report/report-snapshot.ts");
  const layout = await load("packages/quay/src/report/run-store/layout.ts");
  if (runStore.REPORT_DOC_SCHEMA !== "quay-report/v1") problems.push(`REPORT_DOC_SCHEMA=${runStore.REPORT_DOC_SCHEMA}`);
  if (snapshot.REPORT_SNAPSHOT_SCHEMA !== "quay-report-snapshot/v1") problems.push(`REPORT_SNAPSHOT_SCHEMA=${snapshot.REPORT_SNAPSHOT_SCHEMA}`);
  if (layout.REPORT_LAYOUT.latestFile !== path.join(".quay", "reports", "latest.json")) problems.push(`latestFile=${layout.REPORT_LAYOUT.latestFile}`);

  // Positional import check: only `import … from "…"` declarations (comment text cannot hit it).
  const files = fs.readdirSync(DOMAIN_DIR).filter((f) => f.endsWith(".ts"));
  const forbidden = [/report\/report-service/, /report\/report-model-call/, /report-model-host/, /^plugin\//, /\.\.\/\.\.\/\.\.\/plugin/];
  const importsSeen = [];
  for (const file of files) {
    const source = fs.readFileSync(path.join(DOMAIN_DIR, file), "utf8");
    const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const match of stripped.matchAll(/^\s*import\s+(?:type\s+)?[^;]*?from\s+"([^"]+)"/gm)) {
      const spec = match[1];
      importsSeen.push(`${file}→${spec}`);
      if (forbidden.some((re) => re.test(spec))) problems.push(`${file} imports ${spec} (forbidden direction: the domain contract must not reach the report service, the model host or the plugin layer)`);
    }
  }
  // The CONTRACT cohort's three modules must still be present. ⛔ The count is NOT pinned: the Q2/Q3
  // cohort adds collectors beside them by design (this task's own snapshot.ts is the first), and an
  // exact-count assertion would make the cohort's planned growth read as this contract's regression.
  // A DELETED contract module is still caught (by name), and the dependency-direction scan above
  // covers every module in the directory, including the newcomers.
  const requiredModules = ["capabilities.ts", "contract.ts", "registry.ts"];
  const absentModules = requiredModules.filter((file) => !files.includes(file));
  if (absentModules.length > 0) problems.push(`contract module(s) missing from ${path.relative(ROOT, DOMAIN_DIR)}: ${absentModules.join(",")} (present: ${files.join(",")})`);
  if (problems.length > 0) {
    fail("ANTIROLLBACK", "LEGACY-OR-DIRECTION-BROKEN", problems.join("; "));
  } else {
    pass(
      "ANTIROLLBACK",
      `legacy claims default/schema/snapshot/latest unchanged; the 3 contract module(s) present among ${files.length} domain module(s) with ${importsSeen.length} import declaration(s), none reaching the report service, the model host or the plugin layer`,
    );
  }
}

// ── aggregate ──────────────────────────────────────────────────────────────────────────────
function output() {
  const failed = arms.filter((a) => a.state === "fail");
  const notEvaluatedArms = arms.filter((a) => a.state === "not-evaluated");
  const exitCode = failed.length > 0 ? 1 : notEvaluatedArms.length > 0 ? 3 : 0;
  if (WANT_JSON) {
    process.stdout.write(JSON.stringify({
      command: "domain-history-contract --check",
      contractVersion: contract?.DOMAIN_HISTORY_CONTRACT_VERSION ?? null,
      evaluated: failed.length === 0 && notEvaluatedArms.length === 0,
      arms,
      summary: { pass: arms.filter((a) => a.state === "pass").length, fail: failed.length, notEvaluated: notEvaluatedArms.length },
      exitCode,
    }, null, 2) + "\n");
    process.exit(exitCode);
  }
  for (const arm of arms) {
    const label = arm.state === "pass" ? "PASS" : arm.state === "fail" ? "FAIL" : "NOT-EVALUATED";
    process.stdout.write(`${label.padEnd(13)} ${arm.arm.padEnd(13)} ${arm.detail}\n`);
  }
  process.stdout.write(
    `\ndomain-history contract: ${arms.filter((a) => a.state === "pass").length} pass · ${failed.length} fail · ${notEvaluatedArms.length} not-evaluated (exit ${exitCode})\n`,
  );
  process.exit(exitCode);
}

output();
