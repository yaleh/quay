#!/usr/bin/env node
// GOAL-918 / AC-1022 — SYNTHESIS: check the facet-investigation report (read-only).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// T1–T8 each answer ONE facet of the GOAL-918 question; this task's deliverable is the report that
// fuses them (`docs/analysis/goal918-facet-investigation.md`). The report is the artifact a human
// reads to decide what to keep / roll back / adjust / keep observing, so the check is NOT "a file
// with the nine words in it" — it is:
//
//   1. every facet is present AS ITS OWN SECTION (`### <n>. <FACET>` heading, at line start);
//   2. every facet carries the six things a decision needs: a recommendation, its evidence, at
//      least one READING, an `n`, a confidence level, a confounding statement and a priority;
//   3. every reading is a JSON POINTER into that facet's OWN committed artifact, and the value the
//      report quotes EQUALS the value the artifact re-derives — so the report cannot drift from the
//      measurements it claims to summarise, and a facet cannot borrow another facet's artifact;
//   4. the measured negative result is PRESERVED (`-37.62%` and `not-achieved`), the current
//      carrier's CI upper bound is quoted as negative, and the report never re-writes the negative
//      into a success;
//   5. the report says, in its own section AND in the synthesis facet, that implementation needs
//      USER APPROVAL — this task recommends, it does not implement.
//
// ── WHY A POINTER-EQUALITY CHECK AND NOT PROSE REVIEW ──────────────────────────────────────────
// A summary document is the classic place where a reading quietly becomes a different number. Every
// number this report states is therefore written as
//
//     - reading: `<artifact>.json#/a/b/c` = <json literal>
//
// and re-derived here. Prose around the reading is free; the reading itself is mechanical. This is
// the same discipline the eight facet tasks used on their own carriers (hard rule 4 corollary 3: a
// claim that survives with the data removed is an echo, not a measurement).
//
// ── THE NEGATIVE ARM (what `--check` catches) ──────────────────────────────────────────────────
// Red (exit 1) when: a facet section is missing / duplicated / out of order; a required field is
// missing from a facet; a facet has no reading, or cites an artifact that is not its own; a reading
// pointer does not resolve, resolves to a non-scalar, or disagrees with the artifact; `-37.62%` or
// `not-achieved` disappears; the synthesis facet stops quoting the carrier's negative CI upper
// bound; the user-approval statement disappears from either place it is required.
// It CANNOT catch a report that is internally consistent but hollow (a recommendation that follows
// from nothing): the facet artifacts are the defence, which is why each reading must land in that
// facet's OWN artifact rather than in a shared narrative file.
//
// ── EXIT CODES (four-valued, hard rules 3 / 3b) ────────────────────────────────────────────────
//   0  every invariant holds and every quoted reading re-derives
//   1  violation (named, one line each)
//   3  not evaluated — the report is absent/unreadable (an absent report is NOT a pass)
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal918-synthesis.mjs --check [--root <repo>] [--json]
//   node scripts/analysis/goal918-synthesis.mjs --check --report <path>
//       `--report` points the SAME invariants at a copy — this is how the negative arms (delete a
//       facet / rewrite the negative as success / delete the approval line) are run without ever
//       mutating the checked-in report.
//
// ⛔ STRUCTURAL SANDBOX: reads the report and the eight committed artifacts. It writes nothing and
//    changes no production config, threshold, task or driver state.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPORT_REL = "docs/analysis/goal918-facet-investigation.md";

/** The nine facets, in report order. T1–T8 + the synthesis. */
export const FACETS = [
  "OPT-EXPOSURE-AUDIT",
  "FANIN-LONGITUDINAL",
  "READY-SUPPLY-PROFILE",
  "SUITE-RESOURCE-PROFILE",
  "EARLY-GATE-NET-BENEFIT",
  "META-COST-DECOMPOSITION",
  "RESOURCE-GATE-IMPACT",
  "PROMPT-SELECTOR-REALWORLD",
  "SYNTHESIS",
];

/** The artifact each facet must quote from. A facet citing another facet's artifact is a violation. */
export const FACET_ARTIFACT = {
  "OPT-EXPOSURE-AUDIT": "docs/analysis/goal918-exposure-manifest.json",
  "FANIN-LONGITUDINAL": "docs/analysis/goal918-fanin-longitudinal.json",
  "READY-SUPPLY-PROFILE": "docs/analysis/goal918-ready-supply.json",
  "SUITE-RESOURCE-PROFILE": "docs/analysis/goal918-suite-resource.json",
  "EARLY-GATE-NET-BENEFIT": "docs/analysis/goal918-early-gate.json",
  "META-COST-DECOMPOSITION": "docs/analysis/goal918-meta-cost.json",
  "RESOURCE-GATE-IMPACT": "docs/analysis/goal918-resource-gate.json",
  "PROMPT-SELECTOR-REALWORLD": "docs/analysis/goal918-prompt-selector.json",
  "SYNTHESIS": "docs/analysis/goal918-exposure-manifest.json",
};

/** Fields every facet block must carry (typed: the value is validated below). */
const REQUIRED_FIELDS = ["recommendation", "evidence", "n", "confidence", "confounding", "priority"];
const CONFIDENCE = new Set(["high", "medium", "low", "unknown"]);
const PRIORITY = /^P[0-3]$/;
const APPROVAL_PHRASE = /(实施需用户批准|implementation requires user approval)/;

const ARTIFACT_RE = /^docs\/analysis\/[A-Za-z0-9._-]+\.json$/;
const HEADING_RE = /^###\s+(\d+)\.\s+([A-Z][A-Z0-9-]+)\b(.*)$/;
const FIELD_RE = /^\s*-\s*([a-z_]+)\s*:\s*(.*)$/;
const READING_RE = /^\s*-\s*reading\s*:\s*`([^`]+)`\s*=\s*(.+?)\s*$/;

function repoRootFromScript() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function unescapePointer(seg) {
  return seg.replace(/~1/g, "/").replace(/~0/g, "~");
}

/** Resolve a JSON pointer (`#/a/b/0`) against a parsed artifact. Returns {found, value}. */
function resolvePointer(doc, pointer) {
  if (!pointer.startsWith("#/")) return { found: false, detail: "pointer must start with '#/'" };
  let cur = doc;
  for (const raw of pointer.slice(2).split("/")) {
    const key = unescapePointer(raw);
    if (cur === null || typeof cur !== "object") {
      return { found: false, detail: `'${key}' reached a non-container` };
    }
    if (!Object.prototype.hasOwnProperty.call(cur, key)) {
      return { found: false, detail: `no key '${key}'` };
    }
    cur = cur[key];
  }
  return { found: true, value: cur };
}

/** Numeric equality with the tolerance the sibling instruments use; strict for everything else. */
function sameReading(a, b) {
  if (typeof a === "number" && typeof b === "number") {
    return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Split the report into facet blocks. Heading-anchored: a prose mention is not a facet (hard rule 2). */
function parseFacets(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(HEADING_RE);
    if (m) {
      current = { number: Number(m[1]), facet: m[2], startLine: i + 1, lines: [] };
      blocks.push(current);
      continue;
    }
    if (current) current.lines.push({ text: lines[i], line: i + 1 });
  }
  return blocks;
}

/** Pull the labelled `- field: value` lines out of one block. */
function blockFields(block) {
  const fields = new Map();
  for (const { text, line } of block.lines) {
    const m = text.match(FIELD_RE);
    if (!m) continue;
    const key = m[1];
    if (!fields.has(key)) fields.set(key, []);
    fields.get(key).push({ value: m[2].trim(), line });
  }
  return fields;
}

/** Parse and resolve the `- reading:` lines of one block against the artifacts. */
function checkReadings(block, root, violations) {
  for (const { text, line } of block.lines) {
    const m = text.match(READING_RE);
    if (!m) continue;
    const ref = m[1].trim();
    const literal = m[2].trim();
    const hashAt = ref.indexOf("#");
    if (hashAt <= 0) {
      violations.push(`${block.facet}:${line} reading '${ref}' is not '<artifact>#<pointer>'`);
      continue;
    }
    const raw = ref.slice(0, hashAt);
    const pointer = ref.slice(hashAt);
    // A bare file name is shorthand for docs/analysis/<name>; anything else must be repo-relative.
    const rel = raw.startsWith("docs/analysis/") ? raw : `docs/analysis/${raw}`;
    if (!ARTIFACT_RE.test(rel)) {
      violations.push(`${block.facet}:${line} reading artifact '${raw}' is not a docs/analysis/*.json path`);
      continue;
    }
    let expected;
    try {
      expected = JSON.parse(literal);
    } catch {
      violations.push(`${block.facet}:${line} reading value '${literal}' is not a JSON literal`);
      continue;
    }
    const abs = path.join(root, rel);
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(abs, "utf8"));
    } catch (e) {
      violations.push(`${block.facet}:${line} NOT-EVALUATED artifact ${rel} unreadable: ${e.message}`);
      continue;
    }
    const r = resolvePointer(doc, pointer);
    if (!r.found) {
      violations.push(`${block.facet}:${line} reading pointer ${pointer} does not resolve: ${r.detail}`);
      continue;
    }
    if (r.value !== null && typeof r.value === "object") {
      violations.push(`${block.facet}:${line} reading ${pointer} resolves to a non-scalar (${Array.isArray(r.value) ? "array" : "object"}); quote a scalar`);
      continue;
    }
    if (!sameReading(r.value, expected)) {
      violations.push(`${block.facet}:${line} reading ${rel}${pointer} = ${JSON.stringify(r.value)} but the report says ${JSON.stringify(expected)}`);
      continue;
    }
    block.readings.push({ rel, pointer, value: r.value });
  }
}

function checkApprovalSection(text, violations) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+实施授权/.test(l));
  if (start < 0) {
    violations.push("report has no '## 实施授权' section (the approval statement is required at top level)");
    return;
  }
  let body = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) break;
    body.push(lines[i]);
  }
  if (!APPROVAL_PHRASE.test(body.join("\n"))) {
    violations.push("'## 实施授权' does not state that implementation requires user approval");
  }
}

function checkNegative(text, synthesis, violations) {
  if (!text.includes("-37.62%")) {
    violations.push("report no longer preserves the recorded point estimate -37.62%");
  }
  if (!text.includes("not-achieved")) {
    violations.push("report no longer preserves the verdict 'not-achieved'");
  }
  const neg = blockFields(synthesis).get("negative");
  if (!neg) {
    violations.push("SYNTHESIS has no '- negative:' line carrying the preserved negative reading");
  } else if (!(neg[0].value.includes("-37.62%") && neg[0].value.includes("not-achieved"))) {
    violations.push("SYNTHESIS '- negative:' line does not carry both -37.62% and not-achieved");
  }
  const ci = synthesis.readings.find(
    (r) => r.rel === "docs/analysis/goal918-exposure-manifest.json" && r.pointer === "#/headlineReading/recordedValues/relativeCiHigh",
  );
  if (!ci) {
    violations.push("SYNTHESIS does not quote the carrier's relativeCiHigh (the negative CI upper bound)");
  } else if (!(typeof ci.value === "number" && ci.value < 0)) {
    violations.push(`SYNTHESIS quotes relativeCiHigh = ${JSON.stringify(ci.value)}; a non-negative upper bound would be a different result`);
  }
}

function checkReport(text, root) {
  const violations = [];
  const blocks = parseFacets(text);
  const seen = new Map();
  for (const b of blocks) b.readings = [];
  for (const b of blocks) {
    if (!FACETS.includes(b.facet)) continue;
    if (seen.has(b.facet)) {
      violations.push(`facet ${b.facet} appears twice (lines ${seen.get(b.facet)} and ${b.startLine})`);
      continue;
    }
    seen.set(b.facet, b.startLine);
  }
  const missing = FACETS.filter((f) => !seen.has(f));
  if (missing.length) violations.push(`missing facet section(s): ${missing.join(", ")}`);

  const ordered = blocks.filter((b) => FACETS.includes(b.facet));
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i].number !== i + 1) {
      violations.push(`facet ${ordered[i].facet} is numbered ${ordered[i].number}, expected ${i + 1} (facet order is part of the report contract)`);
    }
    if (i > 0 && FACETS.indexOf(ordered[i].facet) <= FACETS.indexOf(ordered[i - 1].facet)) {
      violations.push(`facet ${ordered[i].facet} is out of order (after ${ordered[i - 1].facet})`);
    }
  }

  for (const block of ordered) {
    const fields = blockFields(block);
    for (const name of REQUIRED_FIELDS) {
      if (!fields.has(name)) violations.push(`${block.facet} is missing '- ${name}:'`);
    }
    if (fields.has("confidence")) {
      const v = fields.get("confidence")[0].value;
      const word = v.split(/[\s（(]/)[0].toLowerCase();
      if (!CONFIDENCE.has(word)) {
        violations.push(`${block.facet} confidence '${v}' is not one of high/medium/low/unknown`);
      }
    }
    if (fields.has("priority")) {
      const v = fields.get("priority")[0].value;
      if (!PRIORITY.test(v)) violations.push(`${block.facet} priority '${v}' is not P0..P3`);
    }
    checkReadings(block, root, violations);
    if (!block.readings.length) {
      violations.push(`${block.facet} has no resolvable '- reading:' line`);
    }
    const own = FACET_ARTIFACT[block.facet];
    if (own && !block.readings.some((r) => r.rel === own)) {
      violations.push(`${block.facet} quotes no reading from its own artifact ${own}`);
    }
  }

  const synthesis = ordered.find((b) => b.facet === "SYNTHESIS");
  if (synthesis) {
    checkNegative(text, synthesis, violations);
    const approval = blockFields(synthesis).get("approval");
    if (!approval) {
      violations.push("SYNTHESIS has no '- approval:' line");
    } else if (!APPROVAL_PHRASE.test(approval[0].value)) {
      violations.push("SYNTHESIS '- approval:' line does not state that implementation requires user approval");
    }
  }
  checkApprovalSection(text, violations);
  return violations;
}

function flagValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  if (v === undefined || v.startsWith("--")) return undefined;
  return v;
}

function main(argv) {
  const mode = argv.includes("--check") ? "check" : null;
  if (!mode) {
    console.error("usage: goal918-synthesis.mjs --check [--root <repo>] [--report <path>] [--json]");
    return 1;
  }
  const root = flagValue(argv, "--root") ?? repoRootFromScript();
  const reportPath = flagValue(argv, "--report") ?? path.join(root, REPORT_REL);
  const json = argv.includes("--json");

  let text;
  try {
    text = fs.readFileSync(reportPath, "utf8");
  } catch (e) {
    const msg = `NOT-EVALUATED: ${reportPath} unreadable — ${e.message} (an absent report is not a pass)`;
    if (json) console.log(JSON.stringify({ ok: false, evaluated: false, report: reportPath, reason: msg }));
    else console.error(msg);
    return 3;
  }

  const violations = checkReport(text, root);
  if (json) {
    console.log(JSON.stringify({ ok: violations.length === 0, evaluated: true, report: reportPath, facets: FACETS.length, violations }, null, 1));
  } else if (violations.length) {
    for (const v of violations) console.error(`VIOLATION: ${v}`);
  } else {
    console.log(JSON.stringify({ report: reportPath, facets: FACETS.length, negativePreserved: true, implementationRequiresApproval: true }));
  }
  return violations.length ? 1 : 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`NOT-EVALUATED: ${e && e.stack ? e.stack : e}`);
    process.exit(3);
  }
}
