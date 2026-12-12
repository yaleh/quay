// @test-group product
// domain-layer.test.mjs — the standing guard for the kernel/ ↔ domain/ SPLIT (2026-12-09, task
// gap-routine-architecture-analysis-god-package-kernel-domain-vs-primitives-mix).
//
// WHY THIS FILE EXISTS. The routine `architecture-analysis` flagged `packages/quay/src/kernel/` as
// a god-package TWICE (2026-11-01, 2026-11-04) with no task ever filed: the directory was a pure
// sink, yet it carried two responsibilities — ~2,249 lines of task-lifecycle / control-plane DOMAIN
// modules (task-status-events, task-transition, control-state, control-plane-http,
// touches-annotation, gate-run-options) beside ~818 lines of generic primitives. The fix relocated
// the six domain modules into the sibling `packages/quay/src/domain/` package and left `kernel/`
// primitives-only. A one-time move is not the fix — a move that silently re-merges is. This guard
// makes the split executable:
//
//   P1  the six domain modules live under `packages/quay/src/domain/` and NOT under `kernel/`
//       (enumerated per module; a module drifting back is NAMED, not counted).
//   P2  a `domain/` file imports only `./` (its own directory), `../kernel/*` (the primitives it is
//       built on) or a bare specifier (`node:*`, npm). Anything else makes `domain/` an upward
//       dependency and lets a directory cycle close — the reason the split is cycle-safe today.
//   P3  no `kernel/` file imports `domain/` — the reverse edge. If this ever holds, the two
//       directories form a 2-node SCC and AC-916's directory-cycle guard (`directory-cycle.test.mjs`)
//       goes red for the whole tree; failing HERE names the offending edge at the change that added
//       it instead.
//
// THE THIRD ARM IS THE POINT (硬规则 3b): a scan that parses ZERO domain or kernel imports is
// INSTRUMENT FAILURE (`evaluated:false`), never "0 violations" — the two readings are different
// facts and must not share an output shape.
//
// Position, not keyword: imports are read by `extractImports` (the import-graph-check reader), so a
// path mentioned in a comment or a string literal cannot satisfy or violate a predicate (硬规则 2).
//
// Run: node --test packages/quay/test/domain-layer.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { extractImports } from "../../../plugin/scripts/import-graph-check.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");
const SRC_REL = "packages/quay/src";

/** The six modules the routine's finding moved out of `kernel/` into `domain/`. */
export const DOMAIN_MODULES = [
  "task-status-events.ts",
  "task-transition.ts",
  "control-state.ts",
  "control-plane-http.ts",
  "touches-annotation.ts",
  "gate-run-options.ts",
];

const KERNEL_DIR_REL = "kernel";
const DOMAIN_DIR_REL = "domain";

function listTs(dirAbs) {
  return fs
    .readdirSync(dirAbs, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".ts"))
    .map((e) => e.name)
    .sort();
}

/**
 * Read the two directories under `srcRoot` and decide P2/P3.
 *
 * `evaluated:false` means the surface could not be READ (missing directory, no `.ts` files, or no
 * domain/kernel import resolved at all) — a DISTINCT outcome from `evaluated:true, violations:[]`.
 *
 * @param {string} srcRoot absolute path to the `src/`-shaped directory
 */
export function scanLayering(srcRoot) {
  const out = {
    evaluated: false,
    /** @type {string|undefined} */
    reason: undefined,
    domainFiles: 0,
    kernelFiles: 0,
    domainImportEdges: 0,
    /** @type {Array<{predicate: string, detail: string}>} */
    violations: [],
  };
  const domainAbs = path.join(srcRoot, DOMAIN_DIR_REL);
  const kernelAbs = path.join(srcRoot, KERNEL_DIR_REL);
  for (const [dir, label] of [
    [domainAbs, DOMAIN_DIR_REL],
    [kernelAbs, KERNEL_DIR_REL],
  ]) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      out.reason = `${label}/ is missing under ${srcRoot} — nothing was read, so nothing was verified`;
      return out;
    }
  }

  const domainFiles = listTs(domainAbs);
  const kernelFiles = listTs(kernelAbs);
  out.domainFiles = domainFiles.length;
  out.kernelFiles = kernelFiles.length;
  if (domainFiles.length === 0 || kernelFiles.length === 0) {
    out.reason = `one of the scan directories has no .ts files (domain=${domainFiles.length}, kernel=${kernelFiles.length}) — nothing was verified`;
    return out;
  }

  // ── P2 — a domain file imports only ./ , ../kernel/ , or a bare specifier ─────────────────────
  for (const name of domainFiles) {
    const src = fs.readFileSync(path.join(domainAbs, name), "utf8");
    for (const imp of extractImports(src)) {
      if (!imp.spec.startsWith(".")) continue; // bare specifier (node:*, npm): allowed
      const target = path.posix.normalize(path.posix.join(DOMAIN_DIR_REL, imp.spec));
      out.domainImportEdges++;
      const allowed = target.startsWith(`${DOMAIN_DIR_REL}/`) || target.startsWith(`${KERNEL_DIR_REL}/`);
      if (!allowed) {
        out.violations.push({
          predicate: "P2",
          detail: `${DOMAIN_DIR_REL}/${name}:${imp.line} imports "${imp.spec}" → ${target} — a domain file may import only domain/, kernel/ or a bare specifier (anything else can close a directory cycle)`,
        });
      }
    }
  }

  // ── P3 — no kernel file imports domain/ (the reverse edge) ───────────────────────────────────
  for (const name of kernelFiles) {
    const src = fs.readFileSync(path.join(kernelAbs, name), "utf8");
    for (const imp of extractImports(src)) {
      if (!imp.spec.startsWith(".")) continue;
      const target = path.posix.normalize(path.posix.join(KERNEL_DIR_REL, imp.spec));
      if (target.startsWith(`${DOMAIN_DIR_REL}/`)) {
        out.violations.push({
          predicate: "P3",
          detail: `${KERNEL_DIR_REL}/${name}:${imp.line} imports "${imp.spec}" → ${target} — kernel/ must stay a primitives-only sink (a kernel → domain edge makes the two directories a 2-node SCC)`,
        });
      }
    }
  }

  if (out.domainImportEdges === 0) {
    out.reason = "the scan resolved ZERO domain/ relative-import edges — instrument failure, not '0 violations'";
    out.violations = [];
    return out;
  }

  out.evaluated = true;
  return out;
}

/** Build a throwaway `<root>/packages/quay/src/...` fixture from `{ relPath: content }`. */
function makeFixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "domain-layer-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return root;
}

// ── arm 1: the REAL tree ────────────────────────────────────────────────────────────────────────

test("arm 1 — the six domain modules live under domain/ and NOT under kernel/", () => {
  const domainAbs = path.join(REPO_ROOT, SRC_REL, DOMAIN_DIR_REL);
  const kernelAbs = path.join(REPO_ROOT, SRC_REL, KERNEL_DIR_REL);
  const domainFiles = listTs(domainAbs);
  const kernelFiles = listTs(kernelAbs);

  // Enumerated, both directions: a module must be PRESENT in domain/ and ABSENT from kernel/.
  const drifted = DOMAIN_MODULES.filter((m) => !domainFiles.includes(m) || kernelFiles.includes(m));
  assert.deepEqual(
    drifted,
    [],
    `module(s) not in their post-split home (want domain/ only): ${JSON.stringify(
      drifted.map((m) => ({ module: m, inDomain: domainFiles.includes(m), inKernel: kernelFiles.includes(m) })),
    )}`,
  );
  // The negative half: `kernel/` still HAS primitives (else the split silently emptied it and this
  // guard would pass over a tree with no kernel at all).
  assert.ok(kernelFiles.length > 0, "kernel/ must still hold the generic primitives");
});

test("arm 1b — the real tree satisfies P2 and P3 (domain/ sits on kernel/, never the reverse)", () => {
  const r = scanLayering(path.join(REPO_ROOT, SRC_REL));
  assert.equal(r.evaluated, true, `instrument could not read the real tree: ${r.reason ?? ""}`);
  assert.ok(r.domainImportEdges > 0, "real tree must produce domain/ import edges, else the guard measures nothing");
  assert.deepEqual(
    r.violations,
    [],
    `kernel/domain layering violated in the real tree:\n${r.violations.map((v) => `  ${v.predicate}: ${v.detail}`).join("\n")}`,
  );
});

// ── arm 2: the guard can go red ────────────────────────────────────────────────────────────────

test("arm 2 — a domain file importing an UPWARD directory is reported (P2 takes false)", (t) => {
  const root = makeFixture(t, {
    [`${SRC_REL}/domain/ok.ts`]: 'import { one } from "./one.ts";\nexport const ok = one;\n',
    [`${SRC_REL}/domain/one.ts`]: 'import { k } from "../kernel/k.ts";\nexport const one = k;\n',
    [`${SRC_REL}/domain/bad.ts`]: 'import { g } from "../gate/g.ts";\nexport const bad = g;\n',
    [`${SRC_REL}/kernel/k.ts`]: "export const k = 1;\n",
    [`${SRC_REL}/gate/g.ts`]: "export const g = 1;\n",
  });
  const r = scanLayering(path.join(root, SRC_REL));
  assert.equal(r.evaluated, true);
  assert.deepEqual(
    r.violations.map((v) => v.predicate),
    ["P2"],
    `expected exactly the P2 violation; got ${JSON.stringify(r.violations)}`,
  );
  assert.match(r.violations[0].detail, /domain\/bad\.ts:1 .*\.\.\/gate\/g\.ts/);
});

test("arm 2b — a kernel file importing domain/ is reported (P3 takes false)", (t) => {
  const root = makeFixture(t, {
    // One LEGAL domain → kernel edge so the instrument evaluates (arm 3 owns the zero-edge case);
    // the violation is the reverse direction on the same pair.
    [`${SRC_REL}/domain/d.ts`]: 'import { k } from "../kernel/k.ts";\nexport const d = k;\n',
    [`${SRC_REL}/domain/b.ts`]: "export const b = 1;\n",
    [`${SRC_REL}/kernel/k.ts`]: 'import { b } from "../domain/b.ts";\nexport const k = b;\n',
  });
  const r = scanLayering(path.join(root, SRC_REL));
  assert.equal(r.evaluated, true);
  assert.deepEqual(
    r.violations.map((v) => v.predicate),
    ["P3"],
    `expected exactly the P3 violation; got ${JSON.stringify(r.violations)}`,
  );
  assert.match(r.violations[0].detail, /kernel\/k\.ts:1 .*\.\.\/domain\/b\.ts/);
});

// ── arm 3: instrument failure has its OWN output shape ─────────────────────────────────────────

test("arm 3 — a scan surface with no domain/ or kernel/ import edges is INSTRUMENT FAILURE, never '0 violations'", (t) => {
  // (a) missing kernel/ entirely.
  const rootA = makeFixture(t, {
    [`${SRC_REL}/domain/d.ts`]: "export const d = 1;\n",
  });
  const a = scanLayering(path.join(rootA, SRC_REL));
  assert.equal(a.evaluated, false);
  assert.match(a.reason ?? "", /kernel\/ is missing/);
  assert.deepEqual(a.violations, []);

  // (b) both directories present, but no domain/ relative-import edge parses at all.
  const rootB = makeFixture(t, {
    [`${SRC_REL}/domain/d.ts`]: "export const d = 1;\n",
    [`${SRC_REL}/kernel/k.ts`]: "export const k = 1;\n",
  });
  const b = scanLayering(path.join(rootB, SRC_REL));
  assert.equal(b.evaluated, false);
  assert.match(b.reason ?? "", /ZERO domain\/ relative-import edges/);
});
