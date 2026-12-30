#!/usr/bin/env node
// scripts/stamp-domain-history-capabilities-example.mjs — derive the doc's capabilities example
// from the SHIPPING probe instead of hand-copying it.
// (GOAL-932 / AC-1101; task gap-domain-history-capabilities-example-generated.)
//
// ── WHY THIS FILE EXISTS ───────────────────────────────────────────────────────────────────────
// `docs/references/domain-history-contract.md` carries a ```json domain-history-capabilities example
// that is a SECOND, HAND-WRITTEN COPY of `buildCapabilitiesDocument()`'s output. Measured
// 2026-12-30: commit `ba6de29ce` (docs re-anchor) is green, `7be52a09e` (AC-1107 added the
// `query` / `evidence` operations) is red 3h19m later — the doc was not edited in between, the
// SOURCE moved and left the copy behind. The previous task (`gap-meta-doc-capability-example-stale`,
// done) fixed the copy, not the DUPLICATION (硬规则 5b), so the same drift came back within hours.
//
// This tool removes the copy: the example becomes a PROJECTION of the probe. `--write` regenerates
// it from `buildCapabilitiesDocument()`; `--check` (the default) is the differential reading that
// plugin/test/domain-history-capabilities-example-sync.test.mjs runs inside `scripts/test.sh`, so
// "capabilities changed but the doc was not re-stamped" is red at COMMIT time rather than hours
// later when the AC-1101 criterion finally runs.
//
// ── THE PROPERTIES THAT MAKE THIS A DERIVATION AND NOT A SECOND TABLE ─────────────────────────
//  1 SOURCE, NOT LITERAL. The body comes from `buildCapabilitiesDocument()` (the shipping probe,
//    which itself reads the analyzer/fact-source registries). ⛔ There is no JSON literal, no
//    `.json` copy of the document and no hand-maintained table in this file. The injection seam
//    below exists so a test can prove the tool FOLLOWS the source: register one extra operation and
//    the drift list must name it (硬规则 4 推论三 — a judgement that only agrees with today's bytes
//    is an echo, not a measurement).
//  2 THE BLOCK IS ENUMERATED, NOT ASSUMED. The locator predicate is the SAME one the AC-1101
//    criterion's DOCS arm uses (`b.info === "domain-history-capabilities"`). 0 blocks and >1
//    blocks are both NAMED refusals — ⛔ never "replace the first one found", which would turn
//    「读不懂输入」 into 「修好了」 (硬规则 3b).
//  3 THREE-STATE. 「file missing」 / 「block missing or ambiguous」 / 「the probe itself refused」
//    cannot be collapsed into the same value as 「in sync」: they exit 3 (NOT-EVALUATED) with a
//    named code, while a real field-level difference exits 1. A green exit is only ever produced
//    by an actual canonical equality read.
//  4 WRITE TOUCHES ONLY THE BLOCK BODY. `--write` replaces the bytes between the opening fence and
//    the closing fence and leaves every other byte of the document alone (AC6: one hunk, inside the
//    fence). A document already in sync is not rewritten at all.
//
// ── EXIT CODES ────────────────────────────────────────────────────────────────────────────────
//   0 = in sync (`--check`) / stamped and verified in sync (`--write`)
//   1 = a named DIFFERENCE: stale (with the field-level drift list), unparseable body, a body the
//       shipping validator refuses, or a write that did not converge. NOT-DONE, and fixable here.
//   2 = usage error
//   3 = NOT-EVALUATED: the doc is absent, carries 0 or >1 capability blocks, or the probe itself
//       refused. 「读不到输入」 is never green (硬规则 3b).
//
// ── WHAT IT REFUSES TO DO ────────────────────────────────────────────────────────────────────
//  · ⛔ It never creates the document (a missing reference is a human's decision, not a stamp).
//  · ⛔ It never edits `scripts/analysis/domain-history-contract.mjs` — that file's DOCS arm is
//       this tool's JUDGE, and a contestant does not grade its own paper.
//  · ⛔ It never writes anywhere but the `--doc` path given (tests point it at a temp copy).
//
// Usage:
//   node scripts/stamp-domain-history-capabilities-example.mjs [--check|--write]
//        [--doc <path>] [--analyzers-module <path>]
//
//   --doc <path>              the document to read/write (default: docs/references/domain-history-contract.md)
//   --analyzers-module <path> FIXTURE INJECTION SEAM: dynamic-import <path> and use what it exports
//                             as the analyzer registry for `buildCapabilitiesDocument({analyzers})`.
//                             Default export = a factory returning an AnalyzerRegistry; a plain
//                             registry object is also accepted. Tests only.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The fence info string that marks the capability example. The SAME predicate the AC-1101
 *  criterion's DOCS arm uses — two locators that could disagree would be a third drift. */
export const FENCE_INFO = "domain-history-capabilities";
export const DEFAULT_DOC_REL = path.join("docs", "references", "domain-history-contract.md");
const CAPABILITIES_MODULE_REL = path.join("packages", "quay", "src", "semantic", "domain-history", "capabilities.ts");

/** Same fence grammar as the criterion: ```json <info>\n<body>``` */
const FENCE_RE = /```json ([^\n]*)\n([\s\S]*?)```/g;

export function repoRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

/**
 * Locate the capability example blocks. Returns EVERY block whose info string is
 * `domain-history-capabilities`, with byte offsets for the BODY (so `--write` can replace exactly
 * those bytes). The count is the caller's to judge — this function never picks one.
 */
export function findCapabilityBlocks(text) {
  const blocks = [];
  for (const match of text.matchAll(FENCE_RE)) {
    const info = match[1].trim();
    if (info !== FENCE_INFO) continue;
    // match[0] = "```json <info>\n" + body + "```"
    const bodyStart = match.index + match[0].length - 3 - match[2].length;
    blocks.push({ index: blocks.length, info, body: match[2], bodyStart, bodyEnd: bodyStart + match[2].length });
  }
  return blocks;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The marker `--write` leaves in a place where the doc is thinner than the shipping document. */
export const ABSENT = Symbol("absent");

/**
 * FIELD-LEVEL drift between the doc value and the shipping value.
 *
 * A leaf comparison at every path, so the reading names `kinds[1].operations[5].operation` and both
 * sides instead of 「不一样」 — 「不一样」 cannot be acted on, and it cannot be refuted either.
 */
export function diffDocuments(docValue, shippingValue) {
  const drift = [];
  walk(docValue === undefined ? ABSENT : docValue, shippingValue === undefined ? ABSENT : shippingValue, "", drift);
  return drift;
}

function walk(docValue, shippingValue, at, drift) {
  const docPresent = docValue !== ABSENT;
  const shippingPresent = shippingValue !== ABSENT;
  const kindOf = (value) => (isPlainObject(value) ? "object" : Array.isArray(value) ? "array" : "scalar");
  if (docPresent && shippingPresent && kindOf(docValue) !== kindOf(shippingValue)) {
    // A SHAPE difference is reported where it happens: descending an object against a scalar would
    // manufacture a dozen leaf rows for one disagreement.
    drift.push({ path: at || "<root>", doc: docValue, shipping: shippingValue });
    return;
  }
  // A path that exists on ONE side only is still descended when that side is a container: the
  // reading a caller can act on is the LEAF (`kinds[1].operations[5].operation`), not 「this whole
  // object is extra」 (硬规则 2 — name the field, and print the value it actually saw).
  const container = docPresent || shippingPresent ? (docPresent ? docValue : shippingValue) : undefined;
  if (isPlainObject(container)) {
    const keys = [...new Set([...Object.keys(docPresent ? docValue : {}), ...Object.keys(shippingPresent ? shippingValue : {})])];
    for (const key of keys) {
      walk(docPresent && docValue[key] !== undefined ? docValue[key] : ABSENT, shippingPresent && shippingValue[key] !== undefined ? shippingValue[key] : ABSENT, at ? `${at}.${key}` : key, drift);
    }
    return;
  }
  if (Array.isArray(container)) {
    const docArray = docPresent && Array.isArray(docValue) ? docValue : [];
    const shippingArray = shippingPresent && Array.isArray(shippingValue) ? shippingValue : [];
    const length = Math.max(docArray.length, shippingArray.length);
    for (let i = 0; i < length; i++) {
      walk(i < docArray.length ? docArray[i] : ABSENT, i < shippingArray.length ? shippingArray[i] : ABSENT, `${at}[${i}]`, drift);
    }
    return;
  }
  if (!docPresent || !shippingPresent) {
    // A scalar (or a whole container the OTHER side cannot be descended into) present on one side.
    drift.push({ path: at || "<root>", doc: docValue, shipping: shippingValue });
    return;
  }
  if (docValue !== shippingValue) drift.push({ path: at || "<root>", doc: docValue, shipping: shippingValue });
}

/** Render one side of a drift row: JSON, with an explicit marker for an ABSENT field. */
export function renderDriftSide(value) {
  return value === ABSENT ? "<absent>" : JSON.stringify(value);
}

/** The canonical serialization `--write` installs: the shipping document, pretty-printed with a
 *  trailing newline so the closing fence keeps its own line. */
export function serializeDocument(document) {
  return JSON.stringify(document, null, 2) + "\n";
}

/**
 * The whole judgement, as a pure function of (doc bytes, shipping document).
 *
 * `status` is the enum the CLI maps to exit codes — ⛔ never a boolean, so "in sync" can never be
 * read out of a refusal (硬规则 3).
 */
export function stampCapabilitiesExample({ docPath, document, write = false }) {
  if (typeof document !== "object" || document === null) {
    return { status: "probe-refused", code: "CAPABILITY-DOCUMENT-MISSING", detail: "no shipping capability document was supplied to compare against", drift: [], blockCount: 0, changed: false };
  }
  if (!fs.existsSync(docPath)) {
    return { status: "doc-absent", code: "DOC-ABSENT", detail: `${docPath} does not exist — ⛔ this tool never creates the reference`, drift: [], blockCount: 0, changed: false };
  }
  const text = fs.readFileSync(docPath, "utf8");
  const blocks = findCapabilityBlocks(text);
  if (blocks.length === 0) {
    return { status: "block-absent", code: "DOC-CAPABILITY-BLOCK-ABSENT", detail: `${docPath} carries no \`\`\`json ${FENCE_INFO} block — there is no projection to read, and 0 is not 「in sync」`, drift: [], blockCount: 0, changed: false };
  }
  if (blocks.length > 1) {
    return {
      status: "block-ambiguous",
      code: "DOC-CAPABILITY-BLOCK-AMBIGUOUS",
      detail: `${docPath} carries ${blocks.length} \`\`\`json ${FENCE_INFO} blocks (body offsets ${blocks.map((b) => b.bodyStart).join(", ")}) — ⛔ refusing to pick one; one generated list is the point`,
      drift: [],
      blockCount: blocks.length,
      changed: false,
    };
  }
  const block = blocks[0];
  const canonicalShipping = canonicalOf(document);
  let parsed;
  try {
    parsed = JSON.parse(block.body);
  } catch (err) {
    if (!write) {
      return { status: "unparseable", code: "DOC-CAPABILITY-BLOCK-UNPARSEABLE", detail: `${docPath}: block body@${block.bodyStart} is not JSON (${err.message}) — run --write to regenerate it`, drift: [], blockCount: 1, changed: false };
    }
    parsed = undefined;
  }
  if (parsed !== undefined && canonicalOf(parsed) === canonicalShipping) {
    return { status: "in-sync", code: "DOC-CAPABILITY-EXAMPLE-IN-SYNC", detail: `${docPath}: block body@${block.bodyStart} is canonically equal to buildCapabilitiesDocument()`, drift: [], blockCount: 1, changed: false };
  }
  const drift = parsed === undefined ? [] : diffDocuments(parsed, document);
  if (!write) {
    return {
      status: "stale",
      code: "DOC-CAPABILITY-EXAMPLE-STALE",
      detail: drift.length > 0
        ? `${docPath}: block body@${block.bodyStart} differs from buildCapabilitiesDocument() in ${drift.length} field(s) — run --write`
        : `${docPath}: block body@${block.bodyStart} is not canonically equal to buildCapabilitiesDocument() — run --write`,
      drift,
      blockCount: 1,
      changed: false,
    };
  }
  const next = text.slice(0, block.bodyStart) + serializeDocument(document) + text.slice(block.bodyEnd);
  fs.writeFileSync(docPath, next);
  // Convergence is measured, not assumed: re-read what landed and grade it with the SAME check.
  const reread = stampCapabilitiesExample({ docPath, document, write: false });
  if (reread.status !== "in-sync") {
    return { status: "write-not-convergent", code: "WRITE-NOT-CONVERGENT", detail: `after --write, the block still reads ${reread.code}: ${reread.detail}`, drift: reread.drift, blockCount: 1, changed: true };
  }
  return { status: "written", code: "DOC-CAPABILITY-EXAMPLE-STAMPED", detail: `${docPath}: block body@${block.bodyStart} regenerated from buildCapabilitiesDocument() (${drift.length} field(s) corrected)`, drift, blockCount: 1, changed: true };
}

function canonicalOf(value) {
  return stableStringify(value);
}

/** Key-sorted stringify — the same canonical form the contract's `canonicalJson` uses, re-implemented
 *  here because this script must run before any TS loader is guaranteed (plain `node`, no flags). */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

/** Map the status enum onto the process exit code. */
export function exitCodeFor(status) {
  if (status === "in-sync" || status === "written") return 0;
  if (status === "stale" || status === "unparseable" || status === "write-not-convergent") return 1;
  return 3;
}

async function loadShipment(analyzersModule) {
  const capabilitiesUrl = pathToFileURL(path.join(repoRoot(), CAPABILITIES_MODULE_REL)).href;
  const module = await import(capabilitiesUrl);
  const options = {};
  if (analyzersModule) {
    const injected = await import(pathToFileURL(path.resolve(analyzersModule)).href);
    const exported = injected.default ?? injected.analyzers ?? injected.registry;
    const registry = typeof exported === "function" ? await exported() : exported;
    if (!registry || typeof registry !== "object" || !(registry.analyzers instanceof Map)) {
      return { ok: false, code: "ANALYZERS-MODULE-UNUSABLE", detail: `${analyzersModule} must export a factory (default) or a registry with a Map \`analyzers\`` };
    }
    options.analyzers = registry;
  }
  return { ok: true, result: module.buildCapabilitiesDocument(options) };
}

function printReading(result, docPath, write) {
  const action = write ? "write" : "check";
  console.log(`stamp-domain-history-capabilities-example: action=${action} doc=${docPath}`);
  if (result.status === "in-sync" || result.status === "written") {
    console.log(`PASS          ${result.code}  ${result.detail}`);
    return;
  }
  if (result.status === "stale" || result.status === "unparseable" || result.status === "write-not-convergent") {
    console.log(`FAIL          ${result.code}  ${result.detail}`);
    for (const row of result.drift) {
      console.log(`DRIFT         ${row.path}  doc=${renderDriftSide(row.doc)}  shipping=${renderDriftSide(row.shipping)}`);
    }
    return;
  }
  console.log(`NOT-EVALUATED ${result.code}  ${result.detail}`);
}

async function main(argv) {
  let write = false;
  let docPath;
  let analyzersModule;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--write") write = true;
    else if (arg === "--check") write = false;
    else if (arg === "--doc") {
      docPath = argv[++i];
      if (!docPath) return usage("--doc needs a path");
    } else if (arg === "--analyzers-module") {
      analyzersModule = argv[++i];
      if (!analyzersModule) return usage("--analyzers-module needs a path");
    } else if (arg === "--help" || arg === "-h") {
      console.log("usage: node scripts/stamp-domain-history-capabilities-example.mjs [--check|--write] [--doc <path>] [--analyzers-module <path>]");
      return 0;
    } else return usage(`unknown argument ${arg}`);
  }
  const resolvedDoc = path.resolve(docPath ?? path.join(repoRoot(), DEFAULT_DOC_REL));

  const shipment = await loadShipment(analyzersModule);
  if (!shipment.ok) {
    console.log(`stamp-domain-history-capabilities-example: action=${write ? "write" : "check"} doc=${resolvedDoc}`);
    console.log(`NOT-EVALUATED ${shipment.code}  ${shipment.detail}`);
    return 3;
  }
  if (!shipment.result.ok) {
    console.log(`stamp-domain-history-capabilities-example: action=${write ? "write" : "check"} doc=${resolvedDoc}`);
    console.log(`NOT-EVALUATED CAPABILITY-PROBE-REFUSED  the shipping probe refused with ${shipment.result.code}: ${shipment.result.reason}`);
    return 3;
  }

  const reading = stampCapabilitiesExample({ docPath: resolvedDoc, document: shipment.result.document, write });
  printReading(reading, resolvedDoc, write);
  return exitCodeFor(reading.status);
}

function usage(message) {
  console.error(`stamp-domain-history-capabilities-example: ${message}`);
  console.error("usage: node scripts/stamp-domain-history-capabilities-example.mjs [--check|--write] [--doc <path>] [--analyzers-module <path>]");
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
