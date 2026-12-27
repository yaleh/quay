// @test-group engine
// gap-routine-semantic-dedup-scan-tail-truncation-pair.test.mjs — semantic-dedup-scan finding
// `tail-truncation-pair` (routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1798371646316`,
// concept_key `semantic-dedup-scan|tail-truncation-pair`, kind `byte-identical-body`, verdict
// `real-duplication`, requested action `extract`) named a seven-line tail-truncation recorder written
// twice — byte-identical apart from its name and `export`:
//     plugin/scripts/open-semantic-discovery-routine.ts:1039  `export function boundedTail(…)`
//     plugin/scripts/report-model-host.ts:454                 `function tail(…)`   (private)
//
// WHAT THIS PINS — the CLASS, not the two call sites (the same shape as its siblings
// `gap-routine-semantic-dedup-scan-requested-model-byte-identical.test.mjs` and
// `gap-routine-semantic-dedup-scan-read-file-join-root-pair.test.mjs`). The reading that CLOSES the
// finding is: `plugin/scripts` carries ZERO private copies of this recorder, and the one shared home
// (`stream-text-lib.ts` → `boundedTail` / `boundedHead`) is what both former carriers now reach.
//
// The predicate is STRUCTURAL and NAME-AGNOSTIC: a bound test (`<something>.length <= <something>`),
// then the UNTRUNCATED arm (`truncated: false`), then a `slice(`, then the TRUNCATED arm
// (`truncated: true`) carrying `chars:`. It keys on nothing about the outer name (`boundedTail`,
// `tail`, `clip`, …), the local's spelling, or the definition form — a rename cannot hide a copy.
//
// ⛔ WHY THE NEGATIVE HALF MATTERS (硬规则 2 / 3b): a predicate that only ever reads "no copy here"
// against a tree that already has none is an echo — it cannot take a false value, so it proves
// nothing. Both directions are exercised on fixtures below: the VERBATIM retired bodies (and a
// re-spelled copy) must read as the recorder, and the four same-looking-but-different truncators
// under plugin/scripts must NOT.
//
// Run: node --test plugin/test/gap-routine-semantic-dedup-scan-tail-truncation-pair.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { boundedHead, boundedTail } from "../scripts/stream-text-lib.ts";
// The two former carriers, imported for their EXPORT FACE only: `open-semantic-discovery-routine.ts`
// keeps publishing the pair (cross-project-dogfood-routine.ts imports it from there), so the identity
// check below is what makes "an extraction, not an export move" a measured fact.
import * as openSemantic from "../scripts/open-semantic-discovery-routine.ts";
import * as reportModelHost from "../scripts/report-model-host.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(__dirname, "..", "scripts");

/** The single home of the recorder — the one file allowed to DEFINE it. */
const DEF_SITE = "stream-text-lib.ts";

/** The carriers the finding named. Both are ALIVE (production scripts), so naming them as bare
 *  basenames here is not the §12f dead-set trap its older siblings had to dodge. */
const FORMER_CARRIERS = ["open-semantic-discovery-routine.ts", "report-model-host.ts"];

// ── the structural, name-agnostic predicate ─────────────────────────────────────────────────────────

/** The recorder's signature: a bound on `.length`, the `truncated: false` arm, a `slice(`, then the
 *  `truncated: true` arm with the `chars:` reading beside it. Order matters — a file that merely
 *  mentions both arms in some other arrangement is not this recorder. */
const RECORDER_SHAPE =
  /\.length\s*<=\s*\w+[\s\S]{0,200}?truncated:\s*false[\s\S]{0,240}?\.slice\([\s\S]{0,240}?truncated:\s*true[\s\S]{0,200}?chars:/;

/** True when `source` carries the recorder (of ANY name / local spelling / definition form). */
function carriesRecorder(source) {
  return RECORDER_SHAPE.test(source);
}

function scriptFiles() {
  // Non-recursive on purpose: the recorder is a source-level function, never a fixture inside
  // `checker-mutation-cases/` or a bundled `dist/` artifact (a bundle would report the extraction as
  // a duplicate by echoing its own input).
  return fs.readdirSync(SCRIPTS_DIR).filter((f) => /\.(ts|mjs|js)$/.test(f));
}

function sourceOf(rel) {
  return fs.readFileSync(path.join(SCRIPTS_DIR, rel), "utf8");
}

/** Every recorder occurrence in a file, keyed by POSITION (硬规则 2): a match that begins inside a
 *  comment does not count, because a comment can name the recorder without being one. */
function recorderHits(name, src) {
  const mask = buildMask(src);
  const hits = [];
  for (const m of src.matchAll(new RegExp(RECORDER_SHAPE.source, "g"))) {
    if (mask[m.index] === 0) hits.push(m.index);
  }
  return hits;
}

/** A minimal comment-only mask: 1 where the byte is inside a `//` or block comment, else 0. Strings
 *  are deliberately NOT masked — the recorder carries no string literal its predicate depends on, and
 *  masking them would only add a second state machine to get wrong. */
function buildMask(src) {
  const mask = new Uint8Array(src.length);
  let i = 0;
  let inLine = false;
  let inBlock = false;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (inLine) {
      mask[i] = 1;
      if (c === "\n") inLine = false;
      i++;
    } else if (inBlock) {
      mask[i] = 1;
      if (c === "*" && n === "/") {
        mask[i + 1] = 1;
        inBlock = false;
        i += 2;
      } else i++;
    } else if (c === "/" && n === "/") {
      inLine = true;
      i++;
    } else if (c === "/" && n === "*") {
      inBlock = true;
      i++;
    } else i++;
  }
  return mask;
}

// ── AC1 — the single source (the ratchet: a re-definition turns this RED) ───────────────────────────

test("AC1 — the recorder is defined exactly twice, both in stream-text-lib.ts (the pair: tail + head)", () => {
  const hitsPerFile = {};
  for (const name of scriptFiles()) hitsPerFile[name] = recorderHits(name, sourceOf(name)).length;
  const declaring = Object.entries(hitsPerFile).filter(([, n]) => n > 0);
  assert.deepEqual(
    declaring.map(([f]) => f).sort(),
    [DEF_SITE],
    `the recorder must have exactly one home; carried elsewhere by: ${
      declaring.map(([f]) => f).filter((f) => f !== DEF_SITE).join(", ") || "none"
    }`,
  );
  // An ENUMERATION, not a boolean (硬规则 3): BOTH halves must still be there. A refactor that leaves
  // only the tail behind would otherwise pass the file-level assertion above.
  assert.equal(hitsPerFile[DEF_SITE], 2, `stream-text-lib.ts must carry BOTH halves (boundedTail + boundedHead); found ${hitsPerFile[DEF_SITE]}`);
});

test("AC1 — the retired definition sites really are gone from the two carriers", () => {
  for (const rel of FORMER_CARRIERS) {
    const src = sourceOf(rel);
    assert.doesNotMatch(
      src,
      /function\s+(boundedTail|boundedHead|tail)\s*\(\s*s\s*:\s*unknown/,
      `${rel} must not declare the recorder any more (finding tail-truncation-pair)`,
    );
    assert.equal(recorderHits(rel, src).length, 0, `${rel} must carry no recorder body at all`);
  }
});

// ── AC2 — the shared recorder is CONSUMED, and the export face did not move ─────────────────────────

test("AC2 — both former carriers IMPORT the shared recorder (an import alone is inert, so the call is checked too)", () => {
  const problems = [];
  for (const rel of FORMER_CARRIERS) {
    const src = sourceOf(rel);
    const importsIt = /import\s*\{[^}]*\bboundedTail\b[^}]*\}\s*from\s*["'][^"']*stream-text-lib\.ts["']/.test(src);
    const callsIt = /\bboundedTail\s*\(/.test(src.replace(/^\s*\/\/.*$/gm, ""));
    if (!importsIt) problems.push(`${rel}: no import from stream-text-lib.ts`);
    if (!callsIt) problems.push(`${rel}: imports but never calls boundedTail`);
  }
  assert.deepEqual(problems, [], problems.join(" | "));
});

test("AC2 — open-semantic-discovery-routine.ts RE-EXPORTS the very same functions (the export face did not move)", () => {
  // `cross-project-dogfood-routine.ts` and this routine's own test import the pair from
  // open-semantic-discovery-routine.ts. A re-DECLARATION there would satisfy that import while putting
  // the copy back, so identity is asserted, not merely presence.
  assert.equal(openSemantic.boundedTail, boundedTail, "the re-export must BE stream-text-lib's function object");
  assert.equal(openSemantic.boundedHead, boundedHead, "…for both halves of the pair");
  assert.equal(typeof reportModelHost.runReportModelHost, "function", "report-model-host still loads with the shared recorder");
});

// ── AC2 — the negative control (both directions, on fixtures) ───────────────────────────────────────

test("AC2 — the predicate can take BOTH values (硬规则 2 negative control)", () => {
  // MUST read as the recorder: the two retired bodies, a re-spelled copy, and the head half.
  const copies = {
    "the finding's body (report-model-host `tail`, retired)": `
function tail(s: unknown, max: number): { tail: string; truncated: boolean; chars: number } {
  const text = typeof s === "string" ? s : "";
  return text.length <= max
    ? { tail: text, truncated: false, chars: text.length }
    : { tail: text.slice(text.length - max), truncated: true, chars: text.length };
}`,
    "renamed locals and outer name (must NOT hide it)": `
function clipEnd(raw: unknown, limit: number) {
  const t = typeof raw === "string" ? raw : "";
  return t.length <= limit
    ? { tail: t, truncated: false, chars: t.length }
    : { tail: t.slice(t.length - limit), truncated: true, chars: t.length };
}`,
    "the head half (a different end, the same recorder)": `
function boundedHead(s: unknown, max: number) {
  const text = typeof s === "string" ? s : "";
  return text.length <= max
    ? { head: text, truncated: false, chars: text.length }
    : { head: text.slice(0, max), truncated: true, chars: text.length };
}`,
  };
  for (const [label, src] of Object.entries(copies)) {
    assert.equal(carriesRecorder(src), true, `${label} must read as the bounded-stream recorder`);
  }

  // MUST NOT read as the recorder: the neighbouring truncators that return a STRING (no recorded
  // reading) or keep a different record — the same guardrail `argv-record-lib.ts` sets for its four
  // domain dispatchers.
  const neighbours = {
    "quality-gate-driver.ts one-liner (marker appended to a STRING)": `
function oneLine(s: string, max: number): string {
  const oneLine = s.replace(/\\s+/g, " ").trim();
  return oneLine.length > max ? \`\${oneLine.slice(0, max)}…(+\${oneLine.length - max} chars, truncated)\` : oneLine;
}`,
    "codebuddy-probe-lib.ts byte-count clip (a STRING, no chars field)": `
function clip(t: string, max: number): string {
  return t.length <= max ? t : \`\${t.slice(0, max)}… (\${t.length} bytes total)\`;
}`,
    "acceptance-runner.ts head+tail with an ellipsis marker": `
function span(text: string, headKeep: number, tailKeep: number, marker: string): string {
  return \`\${text.slice(0, headKeep)} … \${marker} … \${text.slice(text.length - tailKeep)}\`;
}`,
    "a record WITHOUT the recorded truncation bit (the contract this module exists to keep)": `
function plain(s: unknown, max: number): { text: string; chars: number } {
  const text = typeof s === "string" ? s : "";
  return text.length <= max ? { text, chars: text.length } : { text: text.slice(text.length - max), chars: text.length };
}`,
  };
  for (const [label, src] of Object.entries(neighbours)) {
    assert.equal(carriesRecorder(src), false, `${label} must NOT read as the bounded-stream recorder`);
  }
});

test("AC2 — a COMMENT naming the recorder is not a copy (position, not keyword)", () => {
  const commentOnly = `
// The retired body used to be: text.length <= max ? { tail: text, truncated: false, chars: … }
//                                 : { tail: text.slice(text.length - max), truncated: true, chars: … }
import { boundedTail } from "./stream-text-lib.ts";
export const t = boundedTail("x", 1);
`;
  assert.equal(recorderHits("fixture.ts", commentOnly).length, 0, "a masked comment mention must not count as a definition");
  assert.equal(carriesRecorder(commentOnly.replace(/^\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")), false);
});

// ── AC2 — semantics: the shared recorder is the RETIRED one, measured against a running copy ────────

test("AC2 — boundedTail/boundedHead agree with the RETIRED expressions on every input they accept", () => {
  // The pre-images, verbatim (硬规则 4: the equality is MEASURED against a really-running copy, not
  // asserted by construction).
  const retiredTail = (s, max) => {
    const text = typeof s === "string" ? s : "";
    return text.length <= max
      ? { tail: text, truncated: false, chars: text.length }
      : { tail: text.slice(text.length - max), truncated: true, chars: text.length };
  };
  const retiredHead = (s, max) => {
    const text = typeof s === "string" ? s : "";
    return text.length <= max
      ? { head: text, truncated: false, chars: text.length }
      : { head: text.slice(0, max), truncated: true, chars: text.length };
  };

  const inputs = {
    "empty": "",
    "short": "done\n",
    "exactly at the bound": "abcde",
    "one over the bound": "abcdef",
    "far over the bound": "x".repeat(5_000) + "TAIL",
    "multi-line": "line1\nline2\nline3\n",
    "undefined (a missing stream)": undefined,
    "null": null,
    "a number (not a string)": 42,
    "an object (not a string)": { toString: () => "nope" },
  };
  for (const max of [0, 1, 5, 4_000]) {
    for (const [label, input] of Object.entries(inputs)) {
      assert.deepEqual(boundedTail(input, max), retiredTail(input, max), `boundedTail must agree with the retired tail on ${label} @max=${max}`);
      assert.deepEqual(boundedHead(input, max), retiredHead(input, max), `boundedHead must agree with the retired head on ${label} @max=${max}`);
    }
  }
});

test("AC2 — the three readings a caller depends on: WHICH end, the truncation bit, and chars of the INPUT", () => {
  assert.equal(boundedTail("abcdef", 3).tail, "def", "the tail is the END");
  assert.equal(boundedHead("abcdef", 3).head, "abc", "the head is the START");
  assert.equal(boundedTail("abc", 3).truncated, false, "at the bound nothing was cut — and the reading says so");
  assert.equal(boundedTail("abcd", 3).truncated, true, "one byte over the bound is REPORTED, not inferred from the length");
  assert.equal(boundedTail("abcdef", 3).chars, 6, "chars is the INPUT's length (how much there was), not the span's");
  assert.equal(boundedHead("abcdef", 3).chars, 6, "…the same reading on the head half");
  // ⛔ The end-of-stream edge: max 0 keeps NOTHING but still reports the input's size, so "empty because
  // the stream was empty" and "empty because we asked for zero" stay distinguishable.
  assert.deepEqual(boundedTail("abcdef", 0), { tail: "", truncated: true, chars: 6 });
  assert.deepEqual(boundedHead("abcdef", 0), { head: "", truncated: true, chars: 6 });
});
