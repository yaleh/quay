// @test-group engine
// quay-state-paths.test.mjs — closes semantic-dedup-scan finding
// `quay-state-path-literals` (runId `semantic-dedup-scan-1796348300198`, dupKind
// `identity-replication`, verdict `real-duplication`, suggestedAction `extract`).
//
// WHAT THIS PINS — the CLASS, not the four call sites. The finding named four private helpers that
// each re-derived one of two `.quay/` carriers, byte-identically, under four different names:
//
//     red-window-triage.ts:156      defaultStateFile(root)  → full-suite-state.json
//     suite-state-trigger.ts:513    statePath(root)         → full-suite-state.json
//     perfile-failure-rate.ts:179   carrierPath(root)       → verification-round.jsonl
//     suite-state-trigger.ts:522    roundsPath(root)        → verification-round.jsonl
//
// The reading that CLOSES the finding is positional: `plugin/scripts` carries ZERO private
// re-derivations of those two carriers, and the one shared home (`quay-state-paths.ts`) is what every
// former carrier now calls. Because a rename (`stateFile` / `roundFile` / anything else) would hide a
// name-keyed check, the predicate is STRUCTURAL: a function body of the form
// `return path[.posix].join(<root>, ".quay", "<carrier>");` with a backreference on the root
// identifier — the NAME of the helper is irrelevant, the derivation is what is counted.
//
// ⛔ WHY THE NEGATIVE HALF IS NOT OPTIONAL (硬规则 2 / 3b): a predicate that only ever reads
// "no private copy here" against sources that already lack one cannot take a false value, so it
// proves nothing about the tree. Both directions are therefore exercised below — the VERBATIM former
// bodies must read as private copies, and the adopted / renamed-argument / unrelated-carrier /
// comment-only spellings must not. The comment-only case is the one that keeps 硬规则 2 honest: the
// canonical module's own header quotes all four former bodies, and a mention is not a hit.
//
// ⛔ SCOPE — deliberately `plugin/scripts` ONLY. `packages/quay/src/**` is an independent shipping
// surface that cannot import across the boundary (same constraint `plugin/test/fs-path.test.mjs`
// documents); its four remaining spellings are a separate surface with its own owner.
// The finding's headline count (201 distinct `.quay/<path>` literals, `.quay/config.yml` ×463) is
// NOT the defect: those are references to a path, not re-implementations of a constant. Only
// re-derivations are counted here (test ④ keeps a downward-only ratchet on the inline residue).

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  QUAY_DIR,
  FULL_SUITE_STATE_REL,
  VERIFICATION_ROUND_REL,
  fullSuiteStatePath,
  verificationRoundPath,
} from "../scripts/quay-state-paths.ts";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(HERE, "..", "scripts");
const CANONICAL = "quay-state-paths.ts";

/** The two carriers whose derivation must have exactly one home. Derived from the canonical module —
 *  ⛔ never re-spelled here, or this test becomes a second copy of the very rule it enforces. */
const CARRIERS = [path.basename(FULL_SUITE_STATE_REL), path.basename(VERIFICATION_ROUND_REL)];

const q = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A function body that RE-DERIVES a carrier: `return path[.posix].join(<root>, ".quay", "<carrier>");`
 *  ⛔ Name-agnostic by construction — nothing here mentions `statePath`/`roundsPath`/`carrierPath`. */
function privateDerivationRe(carrier) {
  return new RegExp(
    String.raw`return\s+path\s*\.\s*(?:posix\s*\.\s*)?(?:join|resolve)\s*\(\s*[A-Za-z_$][\w$]*\s*,\s*` +
      String.raw`(?:["'\`]${q(QUAY_DIR)}["'\`]\s*,\s*)?["'\`]${q(carrier)}["'\`]\s*\)\s*;`,
    "g",
  );
}

/** Comment-blanked source — a mention in prose must never satisfy a positional predicate (硬规则 2). */
const codeOf = (src) => codeOnlyText(src);

function scriptTsFiles() {
  return fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith(".ts"));
}

test("① behavior — the two carriers resolve to exactly the paths the four former helpers produced", () => {
  const root = "/tmp/quay-state-paths-fixture";
  assert.equal(fullSuiteStatePath(root), path.join(root, ".quay", "full-suite-state.json"));
  assert.equal(verificationRoundPath(root), path.join(root, ".quay", "verification-round.jsonl"));
  // The REL constants are rooted (no leading separator) and join onto a root without doubling it.
  assert.equal(FULL_SUITE_STATE_REL, path.join(".quay", "full-suite-state.json"));
  assert.equal(VERIFICATION_ROUND_REL, path.join(".quay", "verification-round.jsonl"));
  assert.ok(!path.isAbsolute(FULL_SUITE_STATE_REL) && !path.isAbsolute(VERIFICATION_ROUND_REL));
});

test("② position — plugin/scripts carries ZERO private re-derivations of the two carriers", () => {
  const files = scriptTsFiles();
  // 硬规则 3b: an unreadable/empty tree would make the assertion below vacuous.
  assert.ok(files.length > 100, `scan surface too small (${files.length} files) — the readdir is broken`);

  const carriers = [];
  for (const file of files) {
    if (file === CANONICAL) continue; // the one permitted home
    const code = codeOf(fs.readFileSync(path.join(SCRIPTS_DIR, file), "utf8"));
    for (const carrier of CARRIERS) {
      if (privateDerivationRe(carrier).test(code)) carriers.push(`${file} → ${carrier}`);
    }
  }
  // ENUMERATE, not boolean (硬规则 3): which files still carry a copy is the actionable information.
  assert.deepEqual(
    carriers,
    [],
    `the .quay state-path derivations must live once, in ${CANONICAL}; private copies found:\n  ` +
      carriers.join("\n  ") +
      `\ncall fullSuiteStatePath()/verificationRoundPath() instead of re-spelling the join`,
  );
});

test("③ predicate — fires on the verbatim former bodies, and only on a real derivation", () => {
  // ── Positive: the four bodies as they were before this task deleted them. A predicate that cannot
  //    reproduce the historical defect cannot detect its return.
  const former = [
    ['function defaultStateFile(root) {\n  return path.join(root, ".quay", "full-suite-state.json");\n}', "full-suite-state.json"],
    ['function statePath(root: string): string {\n  return path.join(root, ".quay", "full-suite-state.json");\n}', "full-suite-state.json"],
    ['export function carrierPath(root: string): string {\n  return path.join(root, ".quay", "verification-round.jsonl");\n}', "verification-round.jsonl"],
    ['function roundsPath(root: string): string {\n  return path.join(root, ".quay", "verification-round.jsonl");\n}', "verification-round.jsonl"],
  ];
  for (const [src, carrier] of former) {
    assert.ok(privateDerivationRe(carrier).test(codeOf(src)), `former body must read as a copy:\n${src}`);
  }

  // ── Renamed-argument control: the backreference on <root> must not be tied to the name `root`.
  assert.ok(
    privateDerivationRe("full-suite-state.json").test('return path.join(workspaceRoot, ".quay", "full-suite-state.json");'),
    "a differently-named root identifier must still match",
  );
  // `path.posix.join` spelling (the resource-anomaly-detector form) must match too.
  assert.ok(
    privateDerivationRe("verification-round.jsonl").test('return path.posix.join(root, ".quay", "verification-round.jsonl");'),
    "path.posix.join must match",
  );

  // ── Negative controls: these must NOT read as a private copy.
  const notCopies = [
    ["adopted spelling", "return fullSuiteStatePath(root);"],
    ["adopted spelling (rounds)", "return verificationRoundPath(root);"],
    ["different carrier", 'return path.join(root, ".quay", "resource-anomaly-findings.jsonl");'],
    ["different directory", 'return path.join(root, "elsewhere", "full-suite-state.json");'],
    ["no join", 'const p = "full-suite-state.json";'],
    // 硬规则 2 — a MENTION is not a hit. This is verbatim the canonical module's header quote.
    ["comment mention", '//     function statePath(root) { return path.join(root, ".quay", "full-suite-state.json"); }'],
  ];
  for (const [label, src] of notCopies) {
    assert.equal(
      privateDerivationRe("full-suite-state.json").test(codeOf(src)),
      false,
      `${label} must not read as a private copy: ${src}`,
    );
  }
});

// ── ④ the inline residue: a DOWNWARD-ONLY ratchet ─────────────────────────────────────────────────
// The four helper BODIES are gone, but the same two carriers are still spelled inline at ~30 call
// sites (`path.join(root, ".quay", "verification-round.jsonl")` and friends) in ~20 files. Those are
// USES at their own boundary rather than re-implemented helpers — a distinct, weaker class that this
// task does not migrate (it would touch 20+ files including the 5k-line suite runner). The canonical
// module now exists for them, so the count may only go DOWN; a new inline derivation reds here with
// its location. ⛔ `<=`, not `==`: lowering the baseline is always in order, and an equality
// assertion would red on a legitimate reduction.
const INLINE_DERIVATION_BASELINE = 28;

test("④ ratchet — inline derivations of the two carriers only shrink", () => {
  const sites = [];
  for (const file of scriptTsFiles()) {
    if (file === CANONICAL) continue;
    const code = codeOf(fs.readFileSync(path.join(SCRIPTS_DIR, file), "utf8"));
    const lines = code.split("\n");
    lines.forEach((line, i) => {
      if (!/\bpath\s*\.\s*(?:posix\s*\.\s*)?(?:join|resolve)\s*\(/.test(line)) return;
      for (const carrier of CARRIERS) {
        if (line.includes(`"${carrier}"`) || line.includes(`'${carrier}'`)) {
          sites.push(`${file}:${i + 1} → ${carrier}`);
        }
      }
    });
  }
  // 硬规则 3b: a broken walk would read as "clean" — require a non-empty, plausible reading.
  assert.ok(scriptTsFiles().length > 100, "scan surface too small — the readdir is broken");
  assert.ok(
    sites.length <= INLINE_DERIVATION_BASELINE,
    `inline .quay carrier derivations grew to ${sites.length} (baseline ${INLINE_DERIVATION_BASELINE}). ` +
      `Import fullSuiteStatePath/verificationRoundPath from ${CANONICAL} instead. Sites:\n  ` +
      sites.join("\n  "),
  );
});
