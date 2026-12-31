// @test-group product
// domain-history-layering.test.mjs — the standing guard for the FILE-LEVEL layering of
// `packages/quay/src/semantic/domain-history`, i.e. for the one claim a routine disposition rests on.
//
// WHY THIS FILE EXISTS (task gap-routine-architecture-analysis-god-package-semantic-domain-history-354-entities,
// routine `architecture-analysis`, runId `architecture-analysis-1798641514769`): the routine filed
// `semantic/domain-history` as a size-only god-package — 354 entities / 12 files / 14,046 lines at the
// 1.39x reading against the instrument's own 50-entity floor. Its requested action had two arms:
// (a) record a layering declaration for the directory plus a structural test modelled on
// `semantic-graph-layering.test.mjs` (this file), AND (b) either split the `task-*` cluster into
// `semantic/domain-history/task/` with a post-split `archguard_detect_god_packages` re-run, OR record a
// measured justification that supersedes the split.
//
// THE SPLIT ARM WAS MEASURED, NOT ARGUED (硬规则 4 推论四: a story that explains a phenomenon is not a
// tested conclusion). The real tree was copied to a scratch tree, the three `task-*` files moved into
// `semantic/domain-history/task/` (their intra-domain specifiers rewritten), and the SAME instrument was
// run on both trees (`archguard analyze --lang typescript` + `query --package-stats`):
//   as-is : semantic/domain-history        = 298 + 56 = 354 entities / 12 files
//   split : semantic/domain-history        = 298 entities / 9 files
//           semantic/domain-history/task   =  56 entities / 3 files
// Both resulting packages are STILL at/over the same 50-entity floor the finding is measured against, so
// the move trades ONE flagged package for TWO. And the floor is not reachable by relocation at all:
// the per-file entity readings (L1 below, measured with `query --file`) put `contract.ts` ALONE at 60
// entities — a single file already over the floor, so no packing of whole files can get every package
// under 50 without first re-partitioning contract.ts itself (a different, and value-free, operation).
// The task therefore took the second arm: keep one cohesive domain, and record the measurement (see the
// task body's `## 处置（disposition）` + `## Residual Disposition`).
//
// ⛔ THAT DISPOSITION IS ONLY AS GOOD AS THE CLAIM UNDER IT — "the internal chain is a forward DAG
// (base ← primitives ← derive ← surface ← task), so no directory SCC can close and the `task-*` cluster
// is a strict sink (nothing below it imports it)". A claim used to JUSTIFY not fixing something must be
// executable, or it rots exactly like the prose it replaced (硬规则 9: 可见性 ≠ 执行). Nothing else in
// the suite pins it: `directory-cycle.test.mjs` guards DIRECTORY cycles (a file-level layering can rot
// for a long time without ever closing one), and `import-graph-check` only asks whether specifiers
// RESOLVE. The routine itself measured that this directory went from 0 files to 12 in a single day with
// no layering guard at all — that is the incident this file is the answer to.
//
// WHAT IS ASSERTED (by position — 硬规则 2; the reader is `extractImports`, the repo's one statement
// parser, so a path named in a comment, a string or a regex literal is not an edge):
//   L1  every `.ts` file under `semantic/domain-history/` is assigned to exactly one layer, and every
//       file the layer map names still exists. Enumerated in BOTH directions, and the drift is NAMED — a
//       new file added without a decision fails here instead of silently escaping the guard.
//   L2  every intra-domain relative import points to an equal-or-lower layer. An upward edge is the one
//       move that turns the layering story into fiction — and the one that would make the `task-*`
//       cluster no longer a sink.
//   L3  the file-level graph is ACYCLIC (SCCs of size ≥ 2 are named). Same-layer edges are legal
//       (`facts → registry`, `task-analyzer → task-codec`), so acyclicity is a separate fact from the
//       layer order and needs its own reading.
//
// THE THIRD ARM IS THE POINT (硬规则 3b): a scan that resolves ZERO intra-domain edges reports
// `evaluated:false` — never "0 violations". A specifier-extension change that made `extractImports` stop
// matching would otherwise turn this guard permanently green while measuring nothing.
//
// Run: node --test packages/quay/test/domain-history-layering.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractImports } from "../../../plugin/scripts/import-graph-check.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");
const DOMAIN_DIR_REL = "packages/quay/src/semantic/domain-history";

/**
 * The measured layering, keyed by path RELATIVE to `semantic/domain-history/`. This is a RATCHET on the
 * structure, not a decoration: `listDomainFiles` walks the live tree and L1 fails naming any `.ts` file
 * this map does not assign, so adding a module to the domain forces the author to say which layer it
 * belongs to (and L2 then decides whether that claim is true).
 *
 * The ranking was READ OFF the import graph, not imposed on it — each file sits one rank above the
 * highest-ranked file it imports (plus contract.ts, which imports nothing inside the directory):
 *   base       contract.ts ...................................... (the type surface; floor 0)
 *   primitives registry / identity / analyzer / facts ........... (only base below them)
 *   derive     snapshot / query / legacy-import ................. (built ON the primitives)
 *   surface    capabilities / task-prompts / collection-service ... (readings assembled from derive)
 *   task       task-codec / task-analyzer ....................... (the separable sub-domain, a strict sink)
 *
 * `collection-service.ts` (task gap-domain-history-q8-offline-readiness) is the ONE factful generation
 * service. It imports `facts` (primitives), `snapshot` (derive) and `analyzer` (primitives) and is
 * imported by nobody inside the directory (`report/` calls it), so `surface` is its measured rank.
 */
export const LAYERS = {
  base: ["contract.ts"],
  primitives: ["registry.ts", "identity.ts", "analyzer.ts", "facts.ts"],
  derive: ["snapshot.ts", "query.ts", "legacy-import.ts"],
  surface: ["capabilities.ts", "task-prompts.ts", "collection-service.ts", "reference-catalog.ts", "fact-evidence.ts"],
  // `fact-evidence.ts` (task gap-domain-history-compact-fact-citations) is the ONE home for fact
  // citations: the `EvidenceRef` builder, its byte re-derivation, and the declared task-association
  // reader. MEASURED at `surface`, not declared for convenience: it reads the corpus shape
  // (`CorpusFact`/`TaskCorpus`) from `task-prompts.ts`, so surface is the lowest rank its own edges
  // allow. It imports no `task-*` file and `task-codec.ts`/`task-analyzer.ts`/`compact-answer.ts`
  // import it DOWNWARD, so the `task-*` cluster stays a sink.
  // `reference-catalog.ts` (task gap-domain-history-compact-answer-contract) binds the frozen
  // short-reference table a v5 prompt prints. It is MEASURED at `surface`, not declared there for
  // convenience: it reads the corpus SHAPE (`CorpusTask`/`CorpusSection`/`CorpusFact`/`TaskCorpus`)
  // from `task-prompts.ts`, so the surface rank is the lowest one its own edges allow. It imports no
  // `task-*` file, so it stays OUTSIDE the sink — which keeps the `task-*` cluster a sink.
  task: ["task-codec.ts", "task-analyzer.ts", "compact-answer.ts", "refusal-repair.ts"],
  // `compact-answer.ts` is the v5 prompt + translator: it imports the SHIPPING judge
  // (`task-codec.ts`) by design — the whole guarantee is that a compact reply is translated and then
  // judged by the one decoder that already owns every truth condition. Same-layer edge, no cycle
  // (nothing under `task-*` imports it back), so its measured rank is `task`.
  // `refusal-repair.ts` (task gap-domain-history-corrective-retry-on-refusal) is the one bounded
  // corrective retry's CONTENT: the refusal-family table and the deterministic note bytes. MEASURED
  // at `task`, not declared there for convenience — it reads the catalog SHAPE (`ReferenceCatalog`
  // from `reference-catalog.ts`, surface) and the refusal vocabulary (`analyzer.ts`, primitives), so
  // `task` is the lowest rank its own edges allow; it is imported by `task-analyzer.ts` (same layer)
  // and, at runtime, by `report/run-store/model-shards.ts` (report → semantic, the allowed
  // direction), so it stays OUTSIDE the sink's upstream and closes no cycle.
};

/** Layer order: base is the sink everything may depend on; task is the surface nothing below may. */
const RANK = { base: 0, primitives: 1, derive: 2, surface: 3, task: 4 };

/** Every `.ts` file under `dirAbs`, as posix paths relative to `dirAbs`, sorted. */
export function listDomainFiles(dirAbs, prefix = "") {
  if (!fs.existsSync(dirAbs)) return [];
  return fs
    .readdirSync(dirAbs, { withFileTypes: true })
    .flatMap((e) => {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) return listDomainFiles(path.join(dirAbs, e.name), rel);
      return e.isFile() && e.name.endsWith(".ts") ? [rel] : [];
    })
    .sort();
}

/** Strongly connected components of size ≥ 2 (Tarjan, iterative) — the file-level cycles. */
function findFileCycles(nodes, edges) {
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];
  let counter = 0;

  for (const start of nodes) {
    if (index.has(start)) continue;
    // Iterative Tarjan: each frame is [node, iterator over its successors].
    const frames = [[start, [...(edges.get(start) ?? [])]]];
    index.set(start, counter);
    low.set(start, counter);
    counter += 1;
    stack.push(start);
    onStack.add(start);
    while (frames.length) {
      const frame = frames[frames.length - 1];
      const [node, succ] = frame;
      if (succ.length) {
        const next = succ.shift();
        if (!index.has(next)) {
          index.set(next, counter);
          low.set(next, counter);
          counter += 1;
          stack.push(next);
          onStack.add(next);
          frames.push([next, [...(edges.get(next) ?? [])]]);
        } else if (onStack.has(next)) {
          low.set(node, Math.min(low.get(node), index.get(next)));
        }
        continue;
      }
      frames.pop();
      if (frames.length) {
        const parent = frames[frames.length - 1][0];
        low.set(parent, Math.min(low.get(parent), low.get(node)));
      }
      if (low.get(node) === index.get(node)) {
        const scc = [];
        let member;
        do {
          member = stack.pop();
          onStack.delete(member);
          scc.push(member);
        } while (member !== node);
        if (scc.length >= 2) cycles.push(scc.sort());
      }
    }
  }
  return cycles;
}

/**
 * Read `domainDirAbs` and decide L1/L2/L3.
 *
 * `evaluated:false` means the scan could not READ the surface (missing directory, no `.ts` files, or
 * zero intra-domain relative-import edges resolved) — a DISTINCT outcome from
 * `evaluated:true, violations:[]` (硬规则 3b: 「读不懂」不得与「合格」同形).
 *
 * @param {string} domainDirAbs absolute path to a `semantic/domain-history`-shaped directory
 */
export function scanDomainHistoryLayering(domainDirAbs) {
  const layerOf = new Map();
  for (const [layer, names] of Object.entries(LAYERS)) {
    for (const name of names) layerOf.set(name, layer);
  }
  const out = {
    evaluated: false,
    /** @type {string|undefined} */
    reason: undefined,
    fileCount: 0,
    intraDomainEdges: 0,
    /** Same-layer edges — legal for L2, but they are what keeps the L3 cycle reading non-vacuous. */
    sameLayerEdges: 0,
    /** @type {string[]} files on disk with no layer assigned (L1) */
    unclassified: [],
    /** @type {string[]} files named by the layer map but absent from disk (L1) */
    missing: [],
    /** @type {Array<{predicate: string, detail: string}>} */
    violations: [],
    /** @type {string[][]} */
    cycles: [],
  };

  if (!fs.existsSync(domainDirAbs) || !fs.statSync(domainDirAbs).isDirectory()) {
    out.reason = `${DOMAIN_DIR_REL} is missing — nothing was read, so nothing was verified`;
    return out;
  }
  const files = listDomainFiles(domainDirAbs);
  out.fileCount = files.length;
  if (files.length === 0) {
    out.reason = `${DOMAIN_DIR_REL} holds no .ts files — nothing was verified`;
    return out;
  }
  out.unclassified = files.filter((f) => !layerOf.has(f));
  out.missing = [...layerOf.keys()].filter((f) => !files.includes(f)).sort();

  // ── L2 + L3 — every intra-domain relative import, by position ─────────────────────────────────
  const edges = new Map();
  const known = new Set(files);
  for (const rel of files) {
    let src;
    try {
      src = fs.readFileSync(path.join(domainDirAbs, rel), "utf8");
    } catch (err) {
      out.reason = `${rel} could not be read (${err?.message ?? err}) — the scan is incomplete`;
      return out;
    }
    for (const imp of extractImports(src)) {
      if (!imp.spec.startsWith(".")) continue; // bare specifier (node:*, npm) or in-repo absolute
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), imp.spec));
      if (!known.has(target)) continue; // outside semantic/domain-history (kernel/, report/, graph/)
      out.intraDomainEdges += 1;
      edges.set(rel, (edges.get(rel) ?? new Set()).add(target));
      const from = layerOf.get(rel);
      const to = layerOf.get(target);
      if (!from || !to) continue; // already reported by L1
      if (RANK[to] > RANK[from]) {
        out.violations.push({
          predicate: "L2",
          detail: `${rel}:${imp.line} imports "${imp.spec}" → ${target} — ${from} depends on ${to}, an UPWARD edge; the layering is base ← primitives ← derive ← surface ← task and nothing may point back up (this is the claim the "one cohesive domain" disposition rests on, and the one that keeps the task-* cluster a sink)`,
        });
      } else if (RANK[to] === RANK[from]) {
        out.sameLayerEdges += 1;
      }
    }
  }
  out.cycles = findFileCycles(
    files,
    new Map([...edges].map(([k, v]) => [k, [...v]])),
  );

  // ── L1 — the two directional enumerations (independent of whether any edge resolved) ──────────
  for (const f of out.unclassified) {
    out.violations.push({
      predicate: "L1",
      detail: `${f} is not assigned to a layer — every .ts file under ${DOMAIN_DIR_REL} must be declared in LAYERS (base/primitives/derive/surface/task), or the layering guard silently stops covering it`,
    });
  }
  for (const f of out.missing) {
    out.violations.push({
      predicate: "L1",
      detail: `${f} is named by LAYERS but does not exist — the layer map is stale (rename/move without updating it makes the guard measure a tree that is gone)`,
    });
  }

  if (out.intraDomainEdges === 0) {
    out.reason =
      "the scan resolved ZERO intra-domain relative-import edges — instrument failure, not '0 violations'";
    return out;
  }

  for (const scc of out.cycles) {
    out.violations.push({
      predicate: "L3",
      detail: `file-level cycle: ${scc.join(" ↔ ")} — the domain is no longer a forward DAG, so the "no SCC can close" basis of the disposition is gone`,
    });
  }

  out.evaluated = true;
  return out;
}

/**
 * Build a throwaway `<root>/packages/quay/src/semantic/domain-history/...` fixture. Every file named in
 * `LAYERS` is created as an import-free module first, then `overrides` replaces the ones a given test
 * cares about — so every fixture satisfies L1 and each arm's expected violation count is exact (a file
 * with no imports is a legal layer-table entry; only edges decide L2/L3).
 */
function makeFixture(t, overrides) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "domain-history-layering-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const domainDir = path.join(root, DOMAIN_DIR_REL);
  const files = {};
  for (const names of Object.values(LAYERS)) {
    for (const name of names) files[name] = `export const ${name.replace(/[^a-zA-Z]/g, "_")} = 1;\n`;
  }
  Object.assign(files, overrides);
  fs.mkdirSync(domainDir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(domainDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return domainDir;
}

const REAL_DOMAIN_DIR = path.join(REPO_ROOT, DOMAIN_DIR_REL);

// ── arm 1: the REAL tree ───────────────────────────────────────────────────────────────────────

test("arm 1 — every .ts under semantic/domain-history is in the layer map, and every mapped file exists", () => {
  const files = listDomainFiles(REAL_DOMAIN_DIR);
  const mapped = Object.values(LAYERS).flat();
  assert.ok(files.length > 0, `${DOMAIN_DIR_REL} must exist and hold the domain modules`);
  assert.deepEqual(
    files.filter((f) => !mapped.includes(f)),
    [],
    "unclassified module(s): assign each to a layer in LAYERS (base/primitives/derive/surface/task) — an unlisted file is silently outside this guard",
  );
  assert.deepEqual(
    mapped.filter((f) => !files.includes(f)).sort(),
    [],
    "stale LAYERS entry: the file no longer exists (rename/move must update the layer map)",
  );
});

test("arm 2 — the real tree satisfies L2 (base ← primitives ← derive ← surface ← task) and L3 (no file cycle)", () => {
  const r = scanDomainHistoryLayering(REAL_DOMAIN_DIR);
  assert.equal(r.evaluated, true, `instrument could not read the real tree: ${r.reason ?? ""}`);
  assert.ok(
    r.intraDomainEdges > 0,
    "the real tree must produce intra-domain import edges, else this guard measures nothing",
  );
  assert.deepEqual(
    r.violations.filter((v) => v.predicate !== "L3"),
    [],
    `semantic/domain-history layering violated in the real tree:\n${r.violations
      .filter((v) => v.predicate !== "L3")
      .map((v) => `  ${v.predicate}: ${v.detail}`)
      .join("\n")}`,
  );
  assert.deepEqual(
    r.cycles,
    [],
    `file-level cycle(s) in semantic/domain-history: ${JSON.stringify(r.cycles)}`,
  );
});

// ── arm 2: the guard can go red (takeable-false) ───────────────────────────────────────────────
//
// The fixtures are deliberately shaped like legal code: the triggers below are all moves no type checker
// would reject (a base module may reference an exported symbol from any file in the directory), so
// nothing but this guard reports them.

test("arm 2b — a BASE file importing a TASK file is reported as an upward edge (L2 takes false)", (t) => {
  const domainDir = makeFixture(t, {
    "contract.ts": 'import { task_analyzer_ts } from "./task-analyzer.ts";\nexport const kind = task_analyzer_ts;\n',
  });
  const r = scanDomainHistoryLayering(domainDir);
  assert.equal(r.evaluated, true);
  const l2 = r.violations.filter((v) => v.predicate === "L2");
  assert.equal(l2.length, 1, `expected exactly the injected upward edge, got ${JSON.stringify(r.violations)}`);
  assert.match(l2[0].detail, /contract\.ts:\d+/);
  assert.match(l2[0].detail, /base depends on task/);
});

test("arm 2c — a DERIVE file importing a SURFACE file is reported (L2 is per adjacent layer too)", (t) => {
  const domainDir = makeFixture(t, {
    "snapshot.ts": 'import { capabilities_ts } from "./capabilities.ts";\nexport const snap = capabilities_ts;\n',
  });
  const r = scanDomainHistoryLayering(domainDir);
  assert.equal(r.evaluated, true);
  const l2 = r.violations.filter((v) => v.predicate === "L2");
  assert.equal(l2.length, 1, `expected exactly the injected upward edge, got ${JSON.stringify(r.violations)}`);
  assert.match(l2[0].detail, /snapshot\.ts:\d+/);
  assert.match(l2[0].detail, /derive depends on surface/);
});

test("arm 2d — a same-layer 2-cycle is reported as L3 even though the layer order still holds", (t) => {
  const domainDir = makeFixture(t, {
    "task-codec.ts": 'import { task_analyzer_ts } from "./task-analyzer.ts";\nexport const codec = task_analyzer_ts;\n',
    "task-analyzer.ts": 'import { task_codec_ts } from "./task-codec.ts";\nexport const analyzer = task_codec_ts;\n',
  });
  const r = scanDomainHistoryLayering(domainDir);
  assert.equal(r.evaluated, true);
  assert.deepEqual(r.violations.filter((v) => v.predicate === "L2"), [], "layer order itself is legal here");
  assert.equal(r.cycles.length, 1, `expected one file-level cycle, got ${JSON.stringify(r.cycles)}`);
  assert.deepEqual(r.cycles[0], ["task-analyzer.ts", "task-codec.ts"]);
  assert.match(
    r.violations.filter((v) => v.predicate === "L3")[0].detail,
    /task-analyzer\.ts ↔ task-codec\.ts/,
  );
});

test("arm 2e — an unclassified file (and a stale LAYERS entry) are NAMED, not skipped", (t) => {
  const domainDir = makeFixture(t, {
    "registry.ts": 'import { kind } from "./contract.ts";\nexport const store = kind;\n',
    "contract.ts": "export const kind = 'base';\n",
    "brand-new-module.ts": "export const novel = 1;\n",
  });
  fs.rmSync(path.join(domainDir, "capabilities.ts"));
  const r = scanDomainHistoryLayering(domainDir);
  assert.equal(r.evaluated, true, "one intra-domain edge resolved, so the scan ran");
  assert.deepEqual(r.unclassified, ["brand-new-module.ts"]);
  assert.deepEqual(r.missing, ["capabilities.ts"], "stale LAYERS entries must be named");
  assert.match(r.violations.map((v) => v.detail).join("\n"), /brand-new-module\.ts is not assigned to a layer/);
});

// ── arm 3: instrument failure is its own outcome ───────────────────────────────────────────────

test("arm 3 — a .ts surface whose imports resolve to ZERO intra-domain edges is instrument failure", (t) => {
  // Every file exists, but nothing imports anything inside the directory: this is the exact shape a
  // broken specifier parser leaves behind, and it must NOT read as "0 violations".
  const domainDir = makeFixture(t, {});
  const r = scanDomainHistoryLayering(domainDir);
  assert.equal(r.evaluated, false);
  assert.match(r.reason, /ZERO intra-domain relative-import edges/);
  assert.deepEqual(r.violations, [], "an unread surface must not borrow the violation path either");
});

test("arm 3b — a missing directory is NOT-EVALUATED, never a pass", () => {
  const r = scanDomainHistoryLayering(path.join(os.tmpdir(), "domain-history-layering-does-not-exist"));
  assert.equal(r.evaluated, false);
  assert.match(r.reason, /is missing/);
});
