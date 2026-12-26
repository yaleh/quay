// @test-group product
// serve-live-format-hhmm-single-source.test.mjs — the ONE HH:MM / HH:MM:SS wall-clock formatter
// (`packages/quay/src/serve/view/serve-live-format.ts`) and its former copies.
// (routine `semantic-dedup-scan` finding `hhmm-formatter-x3`, task
// gap-routine-semantic-dedup-scan-hhmm-formatter-x3.)
//
// WHY THIS FILE EXISTS. The finding was "three byte-identical hhmm closures in three sibling render
// functions of one file plus inline hhmmss copies". A behavioural test ("hhmm returns 09:05") passed
// BEFORE the fix too — it measures the old arrangement's output, not the change (硬规则 4 推论三).
// So the assertions are structural first, behavioural second, and the structural ones fail if the
// duplication RETURNS in any spelling the probe could group again.
//
//   ① SINGLE DECLARATION — on the probe's own surface (`plugin/**` + `packages/*/src/**`) an `hhmm`
//      declaration exists in EXACTLY two files: the canonical leaf and `serve-dashboard.ts`, whose
//      `sparklineSvg` copy is a DOCUMENTED exception (its source is serialized via
//      `Function.prototype.toString()` into the browser and must stay self-contained — pad.ts:10-13).
//      A re-introduced local closure reds ① no matter how its body is spelled.
//   ② SINGLE HH:MM:SS DECLARATION — exactly one, in the canonical leaf. The former inline copies
//      (serve-tests.ts ×3, serve-git.ts ×1) are template bodies, not declarations; ③ covers those.
//   ③ NO INLINE COPIES — the zero half of the same rule: the template spellings
//      `${pad2(x.getHours())}:${pad2(x.getMinutes())}[:${pad2(x.getSeconds())}]` appear in ZERO
//      production files. The dry-run controls prove the predicates fire on the pre-fix spelling and
//      on the known-true sparkline form (硬规则 2: a zero count means "looked and found none").
//   ④ BEHAVIOR — zero-padding and second resolution on a locally-constructed timestamp (no UTC
//      assumption, no TZ-dependent literal).
//
// ⛔ SCOPE, stated so "not covered" cannot read as "covered": the scan surface is the probe's own —
// `plugin/**` + `packages/*/src/**`, minus node_modules/dist/archive/test/fixtures. This test tree
// and `experiments/**` are outside it and are not judged here.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { hhmm, hhmmss } from "../src/serve/view/serve-live-format.ts";
// Position, not keyword (硬规则 2): predicate hits must be in CODE, never in a comment. The helper is
// length-preserving, so a hit's offset/line stays valid against the original source.
import { codeOnlyText } from "../../../plugin/scripts/source-text-lib.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");

const CANONICAL_REL = "packages/quay/src/serve/view/serve-live-format.ts";
/** The one documented non-declaration: sparklineSvg is Function#toString()-serialized.
 *  gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card moved it (with
 *  the sysCard) out of serve-dashboard.ts into its per-domain module; the exception is unchanged in
 *  kind, only its carrier moved. */
const SERIALIZED_EXCEPTION_REL = "packages/quay/src/serve/view/serve-sys-card.ts";

const SCAN_ROOTS = ["plugin", "packages"];
const SCAN_EXTS = new Set([".ts", ".mjs", ".js"]);
const EXCLUDED_SEGMENTS = new Set(["node_modules", "dist", "archive", "test", "__tests__", "fixtures"]);

function walkProductionSources(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    // `packages/quay/plugin/` is the GITIGNORED npm-pack staging mirror (delivery-standalone-smoke
    // copies the tree in, packs, removes it). A dir that vanished between list and readdir is
    // NOT-EVALUATED, not a violation (硬规则 3b) — skip it and SAY SO. Anywhere else ENOENT throws.
    const slashPath = dir.split(path.sep).join("/");
    if (err.code === "ENOENT" && (slashPath.includes("/packages/quay/plugin/") || slashPath.endsWith("/packages/quay/plugin"))) {
      console.log(`# staging-mirror walk→read race: skipped vanished dir ${slashPath} — NOT judged (hard rule 3b)`);
      return out;
    }
    throw err;
  }
  for (const entry of entries) {
    if (EXCLUDED_SEGMENTS.has(entry.name)) continue;
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkProductionSources(abs, out);
    } else if (entry.isFile()) {
      if (!SCAN_EXTS.has(path.extname(entry.name))) continue;
      if (/\.(test|spec)\.[cm]?[jt]s$/.test(entry.name)) continue;
      out.push(abs);
    }
  }
  return out;
}

const rel = (abs) => path.relative(REPO_ROOT, abs).split(path.sep).join("/");

const STAGING_MIRROR_PREFIX = "packages/quay/plugin/";
const vanishedUnderMirror = [];

function readSource(abs) {
  try {
    return fs.readFileSync(abs, "utf8");
  } catch (err) {
    if (err.code !== "ENOENT" || !rel(abs).startsWith(STAGING_MIRROR_PREFIX)) throw err;
    vanishedUnderMirror.push(rel(abs));
    return null;
  }
}

function filesMatching(predicate) {
  const hits = [];
  for (const root of SCAN_ROOTS) {
    for (const abs of walkProductionSources(path.join(REPO_ROOT, root))) {
      const text = readSource(abs);
      // ⛔ code positions only — a doc comment naming the old spelling is not a copy (硬规则 2).
      if (text !== null && predicate(codeOnlyText(text))) hits.push(rel(abs));
    }
  }
  if (vanishedUnderMirror.length > 0) {
    console.log(
      `# staging-mirror walk→read race: skipped ${vanishedUnderMirror.length} vanished path(s) under ${STAGING_MIRROR_PREFIX} — NOT judged (hard rule 3b): ${vanishedUnderMirror.join(", ")}`,
    );
  }
  return hits.sort();
}

/** DECLARATION predicate for `hhmm`. `hhmmss` does NOT match (the next char after `hhmm` must be
 *  `(` or `=`). A re-export / import is deliberately not a declaration. */
function declaresHhmm(text) {
  return /(?:^|\n)\s*(?:export\s+)?(?:function|const|let|var)\s+hhmm\s*[(=]/.test(text);
}

/** DECLARATION predicate for `hhmmss`. */
function declaresHhmmss(text) {
  return /(?:^|\n)\s*(?:export\s+)?(?:function|const|let|var)\s+hhmmss\s*[(=]/.test(text);
}

/** The pre-fix INLINE HH:MM template body: `${pad2(<expr>.getHours())}:${pad2(<expr>.getMinutes())}`. */
const INLINE_HHMM_RE = /\$\{\s*pad2\([^)]*?\.getHours\(\)\)\s*\}\s*:\s*\$\{\s*pad2\([^)]*?\.getMinutes\(\)\)\s*\}/;
/** The pre-fix INLINE HH:MM:SS template body (the tests/git pages' spelling). */
const INLINE_HHMMSS_RE = /\$\{\s*pad2\([^)]*?\.getHours\(\)\)\s*\}\s*:\s*\$\{\s*pad2\([^)]*?\.getMinutes\(\)\)\s*\}\s*:\s*\$\{\s*pad2\([^)]*?\.getSeconds\(\)\)\s*\}/;

test("controls: the declaration + inline predicates fire on the known-true samples (硬规则 2 zero half)", () => {
  // ── declaration controls ──────────────────────────────────────────────────────────────────────
  assert.ok(
    declaresHhmm("export function hhmm(t: number): string {\n  return \"\";\n}"),
    "hhmm predicate must fire on the canonical exported function form",
  );
  assert.ok(
    declaresHhmm("  const hhmm = (t: number): string => `${a}:${b}`;"),
    "hhmm predicate must fire on the const-arrow closure the finding named (indented)",
  );
  assert.ok(
    declaresHhmm("  function hhmm(ms) {\n    return x;\n  }"),
    "hhmm predicate must fire on the untyped inner function (the sparkline exception form)",
  );
  assert.equal(
    declaresHhmm('import { hhmm } from "../view/serve-live-format.ts";'),
    false,
    "an import is not a declaration",
  );
  assert.equal(
    declaresHhmm('export { hhmm } from "./serve-live-format.ts";'),
    false,
    "a re-export is not a declaration",
  );
  assert.equal(
    declaresHhmm("export function hhmmss(t: number): string { return \"\"; }"),
    false,
    "the hhmm predicate must NOT swallow hhmmss",
  );
  assert.ok(
    declaresHhmmss("export function hhmmss(t: number): string {\n  return \"\";\n}"),
    "hhmmss predicate must fire on the canonical form",
  );
  assert.equal(
    declaresHhmmss("const hhmm = (t) => \"\";"),
    false,
    "the hhmmss predicate must not fire on a bare hhmm",
  );

  // ── inline-body controls: the EXACT pre-fix spellings must be caught ─────────────────────────
  const formerHhmmBody = "const hhmm = (t: number): string => {\n  const d = new Date(t);\n  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;\n};";
  assert.ok(INLINE_HHMM_RE.test(formerHhmmBody), "inline HH:MM predicate must fire on the former closure body");
  assert.ok(!INLINE_HHMMSS_RE.test(formerHhmmBody), "the HH:MM:SS predicate must not match an HH:MM body");
  const formerHhmmssBody = "const hhmmss = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;";
  assert.ok(INLINE_HHMMSS_RE.test(formerHhmmssBody), "inline HH:MM:SS predicate must fire on the former spellings");
  assert.ok(INLINE_HHMM_RE.test(formerHhmmssBody), "an HH:MM:SS body contains an HH:MM prefix — both must see it");
  // …and must NOT fire on the canonical leaf's own delegation to pad2 (the legitimate form).
  const canonicalBody = "export function hhmm(t: number): string {\n  const d = new Date(t);\n  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;\n}";
  assert.ok(
    INLINE_HHMM_RE.test(canonicalBody),
    "the canonical body itself matches the BODY predicate — which is why ③ judges FILES OUTSIDE the leaf, not zero hits overall",
  );
});

test("① hhmm is declared in exactly the canonical leaf + the documented Function#toString exception", () => {
  const hits = filesMatching(declaresHhmm);
  assert.deepEqual(
    hits,
    [SERIALIZED_EXCEPTION_REL, CANONICAL_REL].sort(),
    `hhmm declarations must be exactly the canonical leaf + the serialized sparkline exception; got: ${hits.join(", ")}`,
  );
  // The exception is not a silent hole: it must still carry its self-containment rationale.
  const dash = fs.readFileSync(path.join(REPO_ROOT, SERIALIZED_EXCEPTION_REL), "utf8");
  assert.match(
    dash,
    /Function\.prototype\.toString\(\)/,
    "the exception is only legitimate while sparklineSvg is Function#toString()-serialized",
  );
});

test("② hhmmss is declared ONLY in the canonical leaf", () => {
  assert.deepEqual(filesMatching(declaresHhmmss), [CANONICAL_REL], "hhmmss must have exactly one declaration site");
});

test("③ no inline HH:MM / HH:MM:SS template bodies survive outside the canonical leaf", () => {
  const inlineHhmm = filesMatching((text) => INLINE_HHMM_RE.test(text)).filter((f) => f !== CANONICAL_REL);
  const inlineHhmmss = filesMatching((text) => INLINE_HHMMSS_RE.test(text)).filter((f) => f !== CANONICAL_REL);
  assert.deepEqual(inlineHhmm, [], `inline HH:MM bodies must be gone; still in: ${inlineHhmm.join(", ")}`);
  assert.deepEqual(inlineHhmmss, [], `inline HH:MM:SS bodies must be gone; still in: ${inlineHhmmss.join(", ")}`);

  // The sparkline's `+`-concatenated HH:MM (the serialized exception) is the ONE allowed spelling —
  // assert it is still recognisably confined to that file, so a NEW `+`-form copy elsewhere is caught.
  const concatHhmm = filesMatching((text) => /pad2\([^)]*\.getHours\(\)\)\s*\+\s*":"\s*\+\s*pad2\([^)]*\.getMinutes\(\)\)/.test(text));
  assert.deepEqual(concatHhmm, [SERIALIZED_EXCEPTION_REL], `the concatenated HH:MM form belongs only to the serialized exception; got: ${concatHhmm.join(", ")}`);
});

test("④ behavior: hhmm / hhmmss zero-pad hour, minute and second on a local timestamp", () => {
  // Constructed in LOCAL time, so the expected string holds in every timezone.
  const t = new Date(2020, 0, 2, 9, 5, 7).getTime();
  assert.equal(hhmm(t), "09:05", "hhmm pads a single-digit hour and minute");
  assert.equal(hhmmss(t), "09:05:07", "hhmmss adds the padded second");
  const afternoon = new Date(2020, 0, 2, 23, 59, 0).getTime();
  assert.equal(hhmm(afternoon), "23:59", "hhmm is 24-hour, not 12-hour");
  assert.equal(hhmmss(afternoon), "23:59:00", "hhmmss keeps the zero second");
});
