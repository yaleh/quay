// @test-group product
// semantic-graph-layering.test.mjs — the standing guard for the FILE-LEVEL layering of
// `packages/quay/src/semantic/graph`, i.e. for the one claim a routine disposition rests on.
//
// WHY THIS FILE EXISTS (task gap-routine-architecture-analysis-god-package-semantic-graph-253-entities,
// routine `architecture-analysis`, runId `architecture-analysis-1798555092851`): the routine filed
// `semantic/graph` as a size-only god-package — 253 entities / 9 files / 12,013 lines at the 5.06x
// reading (254 / 10 / 12,043 after the sibling `string-array.ts` landing). Its requested action had
// two arms: split the directory along the MEASURED import layering (base: graph-contract + graph-store;
// derive: claim-residual / history-query / theme-identity / status-assessment; top: agent-context /
// graph-projection / cockpit-contract / decision-proposal), OR record a measured justification for
// leaving it as one cohesive domain.
//
// THE SPLIT ARM WAS MEASURED, NOT ARGUED (硬规则 4 推论四: a story that explains a phenomenon is not a
// tested conclusion). The real tree was rearranged into `base/ derive/ top/` in a scratch copy and
// analyzed with the same instrument (`archguard analyze` + `query --package-stats`): the result was
// base=77, derive=105, top=104 entities — ALL THREE still at/over the same 50-entity floor the finding
// is measured against. The proposed split therefore trades ONE flagged package for THREE, and the
// dispositions that could get every package under 50 are packings of at most two files per directory,
// which satisfy the counter without changing a single import edge. So the task took the second arm:
// keep one cohesive domain, and record the measurement (see the task body's `## 处置（disposition）`
// + `## Residual Disposition`).
//
// ⛔ THAT DISPOSITION IS ONLY AS GOOD AS THE CLAIM UNDER IT — "the internal chain is a forward DAG,
// so no directory SCC can close and no responsibility is upward-dependent". A claim used to JUSTIFY
// not fixing something must be executable, or it rots exactly like the prose it replaced (硬规则 9:
// 可见性 ≠ 执行). Nothing else in the suite pins it: `directory-cycle.test.mjs` guards DIRECTORY
// cycles (a file-level base←derive←top layering can rot for a long time without ever closing one),
// and `import-graph-check` only asks whether specifiers RESOLVE.
//
// WHAT IS ASSERTED (by position — 硬规则 2; the reader is `extractImports`, the repo's one statement
// parser, so a path named in a comment, a string or a regex literal is not an edge):
//   L1  every `.ts` file under `semantic/graph/` is assigned to exactly one layer, and every file the
//       layer map names still exists. Enumerated in BOTH directions, and the drift is NAMED — a new
//       file added without a decision fails here instead of silently escaping the guard.
//   L2  every intra-graph relative import points to an equal-or-lower layer (base ← derive ← top).
//       An upward edge is the one move that turns the layering story into fiction.
//   L3  the file-level graph is ACYCLIC (SCCs of size ≥ 2 are named). Same-layer edges are legal
//       (cockpit-contract → graph-projection, decision-proposal → agent-context), so acyclicity is a
//       separate fact from the layer order and needs its own reading.
//
// THE THIRD ARM IS THE POINT (硬规则 3b): a scan that resolves ZERO intra-graph edges reports
// `evaluated:false` — never "0 violations". A specifier-extension change that made `extractImports`
// stop matching would otherwise turn this guard permanently green while measuring nothing.
//
// Run: node --test packages/quay/test/semantic-graph-layering.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractImports } from "../../../plugin/scripts/import-graph-check.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");
const GRAPH_DIR_REL = "packages/quay/src/semantic/graph";

/**
 * The measured layering, keyed by path RELATIVE to `semantic/graph/`. This is a RATCHET on the
 * structure, not a decoration: `listGraphFiles` walks the live tree and L1 fails naming any `.ts`
 * file this map does not assign, so adding a module to the domain forces the author to say which
 * layer it belongs to (and L2 then decides whether that claim is true).
 */
export const LAYERS = {
  base: ["contract/graph-contract.ts", "graph-store.ts", "string-array.ts"],
  derive: ["claim-residual.ts", "history-query.ts", "theme-identity.ts", "status-assessment.ts"],
  top: ["agent-context.ts", "graph-projection.ts", "cockpit-contract.ts", "decision-proposal.ts"],
};

/** Layer order: base is the sink everything may depend on; top is the surface nothing may. */
const RANK = { base: 0, derive: 1, top: 2 };

/** Every `.ts` file under `dirAbs`, as posix paths relative to `dirAbs`, sorted. */
export function listGraphFiles(dirAbs, prefix = "") {
  if (!fs.existsSync(dirAbs)) return [];
  return fs
    .readdirSync(dirAbs, { withFileTypes: true })
    .flatMap((e) => {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) return listGraphFiles(path.join(dirAbs, e.name), rel);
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
 * Read `graphDirAbs` and decide L1/L2/L3.
 *
 * `evaluated:false` means the scan could not READ the surface (missing directory, no `.ts` files, or
 * zero intra-graph relative-import edges resolved) — a DISTINCT outcome from
 * `evaluated:true, violations:[]` (硬规则 3b: 「读不懂」不得与「合格」同形).
 *
 * @param {string} graphDirAbs absolute path to a `semantic/graph`-shaped directory
 */
export function scanGraphLayering(graphDirAbs) {
  const layerOf = new Map();
  for (const [layer, names] of Object.entries(LAYERS)) {
    for (const name of names) layerOf.set(name, layer);
  }
  const out = {
    evaluated: false,
    /** @type {string|undefined} */
    reason: undefined,
    fileCount: 0,
    intraGraphEdges: 0,
    /** @type {string[]} files on disk with no layer assigned (L1) */
    unclassified: [],
    /** @type {string[]} files named by the layer map but absent from disk (L1) */
    missing: [],
    /** @type {Array<{predicate: string, detail: string}>} */
    violations: [],
    /** @type {string[][]} */
    cycles: [],
  };

  if (!fs.existsSync(graphDirAbs) || !fs.statSync(graphDirAbs).isDirectory()) {
    out.reason = `${GRAPH_DIR_REL} is missing — nothing was read, so nothing was verified`;
    return out;
  }
  const files = listGraphFiles(graphDirAbs);
  out.fileCount = files.length;
  if (files.length === 0) {
    out.reason = `${GRAPH_DIR_REL} holds no .ts files — nothing was verified`;
    return out;
  }
  out.unclassified = files.filter((f) => !layerOf.has(f));
  out.missing = [...layerOf.keys()].filter((f) => !files.includes(f)).sort();

  // ── L2 + L3 — every intra-graph relative import, by position ──────────────────────────────────
  const edges = new Map();
  const known = new Set(files);
  for (const rel of files) {
    let src;
    try {
      src = fs.readFileSync(path.join(graphDirAbs, rel), "utf8");
    } catch (err) {
      out.reason = `${rel} could not be read (${err?.message ?? err}) — the scan is incomplete`;
      return out;
    }
    for (const imp of extractImports(src)) {
      if (!imp.spec.startsWith(".")) continue; // bare specifier (node:*, npm) or in-repo absolute
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), imp.spec));
      if (!known.has(target)) continue; // outside semantic/graph (kernel/, semantic-fingerprint.ts)
      out.intraGraphEdges += 1;
      edges.set(rel, (edges.get(rel) ?? new Set()).add(target));
      const from = layerOf.get(rel);
      const to = layerOf.get(target);
      if (!from || !to) continue; // already reported by L1
      if (RANK[to] > RANK[from]) {
        out.violations.push({
          predicate: "L2",
          detail: `${rel}:${imp.line} imports "${imp.spec}" → ${target} — ${from} depends on ${to}, an UPWARD edge; the layering is base ← derive ← top and nothing may point back up (this is the claim the "one cohesive domain" disposition rests on)`,
        });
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
      detail: `${f} is not assigned to a layer — every .ts file under ${GRAPH_DIR_REL} must be declared in LAYERS (base/derive/top), or the layering guard silently stops covering it`,
    });
  }
  for (const f of out.missing) {
    out.violations.push({
      predicate: "L1",
      detail: `${f} is named by LAYERS but does not exist — the layer map is stale (rename/move without updating it makes the guard measure a tree that is gone)`,
    });
  }

  if (out.intraGraphEdges === 0) {
    out.reason =
      "the scan resolved ZERO intra-graph relative-import edges — instrument failure, not '0 violations'";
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

/** Build a throwaway `<root>/packages/quay/src/semantic/graph/...` fixture from `{ relPath: content }`. */
function makeFixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-graph-layering-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const graphDir = path.join(root, GRAPH_DIR_REL);
  fs.mkdirSync(graphDir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(graphDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return graphDir;
}

const REAL_GRAPH_DIR = path.join(REPO_ROOT, GRAPH_DIR_REL);

// ── arm 1: the REAL tree ───────────────────────────────────────────────────────────────────────

test("arm 1 — every .ts under semantic/graph is in the layer map, and every mapped file exists", () => {
  const files = listGraphFiles(REAL_GRAPH_DIR);
  const mapped = Object.values(LAYERS).flat();
  assert.ok(files.length > 0, `${GRAPH_DIR_REL} must exist and hold the domain modules`);
  assert.deepEqual(
    files.filter((f) => !mapped.includes(f)),
    [],
    "unclassified module(s): assign each to a layer in LAYERS (base/derive/top) — an unlisted file is silently outside this guard",
  );
  assert.deepEqual(
    mapped.filter((f) => !files.includes(f)).sort(),
    [],
    "stale LAYERS entry: the file no longer exists (rename/move must update the layer map)",
  );
});

test("arm 2 — the real tree satisfies L2 (base ← derive ← top) and L3 (no file cycle)", () => {
  const r = scanGraphLayering(REAL_GRAPH_DIR);
  assert.equal(r.evaluated, true, `instrument could not read the real tree: ${r.reason ?? ""}`);
  assert.ok(
    r.intraGraphEdges > 0,
    "the real tree must produce intra-graph import edges, else this guard measures nothing",
  );
  assert.deepEqual(
    r.violations.filter((v) => v.predicate !== "L3"),
    [],
    `semantic/graph layering violated in the real tree:\n${r.violations
      .filter((v) => v.predicate !== "L3")
      .map((v) => `  ${v.predicate}: ${v.detail}`)
      .join("\n")}`,
  );
  assert.deepEqual(
    r.cycles,
    [],
    `file-level cycle(s) in semantic/graph: ${JSON.stringify(r.cycles)}`,
  );
});

// ── arm 2: the guard can go red (takeable-false) ───────────────────────────────────────────────
//
// The fixtures are deliberately shaped like legal code: the BASE file only imports upward, which no
// type checker would reject, so nothing but this guard reports it.

test("arm 2b — a BASE file importing a TOP file is reported as an upward edge (L2 takes false)", (t) => {
  const graphDir = makeFixture(t, {
    "contract/graph-contract.ts": "export const kind = 'base';\n",
    "graph-store.ts": 'import { kind } from "./contract/graph-contract.ts";\nexport const store = kind;\n',
    "decision-proposal.ts": "export const decide = 1;\n",
    "graph-projection.ts": 'import { decide } from "./decision-proposal.ts";\nexport const project = decide;\n',
    // the violation: a base-layer module reaching up into the top layer
    "string-array.ts":
      'import { project } from "./graph-projection.ts";\nexport const asStringArray = project;\n',
    "claim-residual.ts": 'import { store } from "./graph-store.ts";\nexport const residual = store;\n',
    "history-query.ts": 'import { store } from "./graph-store.ts";\nexport const history = store;\n',
    "theme-identity.ts": 'import { store } from "./graph-store.ts";\nexport const theme = store;\n',
    "status-assessment.ts": 'import { residual } from "./claim-residual.ts";\nexport const status = residual;\n',
    "agent-context.ts": 'import { theme } from "./theme-identity.ts";\nexport const ctx = theme;\n',
    "cockpit-contract.ts": 'import { project } from "./graph-projection.ts";\nexport const cockpit = project;\n',
  });
  const r = scanGraphLayering(graphDir);
  assert.equal(r.evaluated, true);
  const l2 = r.violations.filter((v) => v.predicate === "L2");
  assert.equal(l2.length, 1, `expected exactly the injected upward edge, got ${JSON.stringify(r.violations)}`);
  assert.match(l2[0].detail, /string-array\.ts:\d+/);
  assert.match(l2[0].detail, /base depends on top/);
});

test("arm 2c — a DERIVE file importing a TOP file is reported (L2 is per adjacent layer too)", (t) => {
  const graphDir = makeFixture(t, {
    "contract/graph-contract.ts": "export const kind = 'base';\n",
    "graph-store.ts": 'import { kind } from "./contract/graph-contract.ts";\nexport const store = kind;\n',
    "string-array.ts": "export const asStringArray = (x) => [x];\n",
    "decision-proposal.ts": "export const decide = 1;\n",
    "agent-context.ts": "export const ctx = 1;\n",
    "cockpit-contract.ts": "export const cockpit = 1;\n",
    "graph-projection.ts": 'import { store } from "./graph-store.ts";\nexport const project = store;\n',
    "claim-residual.ts": 'import { store } from "./graph-store.ts";\nexport const residual = store;\n',
    // the violation: a derive-layer module reaching up into the top layer
    "theme-identity.ts": 'import { decide } from "./decision-proposal.ts";\nexport const theme = decide;\n',
    "history-query.ts": 'import { store } from "./graph-store.ts";\nexport const history = store;\n',
    "status-assessment.ts": 'import { residual } from "./claim-residual.ts";\nexport const status = residual;\n',
  });
  const r = scanGraphLayering(graphDir);
  assert.equal(r.evaluated, true);
  const l2 = r.violations.filter((v) => v.predicate === "L2");
  assert.equal(l2.length, 1, `expected exactly the injected upward edge, got ${JSON.stringify(r.violations)}`);
  assert.match(l2[0].detail, /theme-identity\.ts:\d+/);
  assert.match(l2[0].detail, /derive depends on top/);
});

test("arm 2d — a same-layer 2-cycle is reported as L3 even though the layer order still holds", (t) => {
  const graphDir = makeFixture(t, {
    "contract/graph-contract.ts": "export const kind = 'base';\n",
    "graph-store.ts": 'import { kind } from "./contract/graph-contract.ts";\nexport const store = kind;\n',
    "string-array.ts": "export const asStringArray = (x) => [x];\n",
    "claim-residual.ts": 'import { store } from "./graph-store.ts";\nexport const residual = store;\n',
    "history-query.ts": 'import { store } from "./graph-store.ts";\nexport const history = store;\n',
    "theme-identity.ts": 'import { store } from "./graph-store.ts";\nexport const theme = store;\n',
    "status-assessment.ts": 'import { residual } from "./claim-residual.ts";\nexport const status = residual;\n',
    "agent-context.ts": 'import { theme } from "./theme-identity.ts";\nexport const ctx = theme;\n',
    // the violation: two TOP modules importing each other — legal for the layer order, illegal for the DAG
    "graph-projection.ts": 'import { cockpit } from "./cockpit-contract.ts";\nexport const project = cockpit;\n',
    "cockpit-contract.ts": 'import { project } from "./graph-projection.ts";\nexport const cockpit = project;\n',
    "decision-proposal.ts": 'import { ctx } from "./agent-context.ts";\nexport const decide = ctx;\n',
  });
  const r = scanGraphLayering(graphDir);
  assert.equal(r.evaluated, true);
  assert.deepEqual(r.violations.filter((v) => v.predicate === "L2"), [], "layer order itself is legal here");
  assert.equal(r.cycles.length, 1, `expected one file-level cycle, got ${JSON.stringify(r.cycles)}`);
  assert.deepEqual(r.cycles[0], ["cockpit-contract.ts", "graph-projection.ts"]);
  assert.match(r.violations.filter((v) => v.predicate === "L3")[0].detail, /cockpit-contract\.ts ↔ graph-projection\.ts/);
});

test("arm 2e — an unclassified file (and a stale LAYERS entry) are NAMED, not skipped", (t) => {
  const graphDir = makeFixture(t, {
    "graph-store.ts": 'import { kind } from "./contract/graph-contract.ts";\nexport const store = kind;\n',
    "contract/graph-contract.ts": "export const kind = 'base';\n",
    "brand-new-module.ts": "export const novel = 1;\n",
  });
  const r = scanGraphLayering(graphDir);
  assert.equal(r.evaluated, true, "one intra-graph edge resolved, so the scan ran");
  assert.deepEqual(r.unclassified, ["brand-new-module.ts"]);
  assert.ok(
    r.missing.includes("string-array.ts"),
    `stale LAYERS entries must be named (got ${JSON.stringify(r.missing)})`,
  );
  assert.match(r.violations.map((v) => v.detail).join("\n"), /brand-new-module\.ts is not assigned to a layer/);
});

// ── arm 3: instrument failure is its own outcome ───────────────────────────────────────────────

test("arm 3 — a .ts surface whose imports resolve to ZERO intra-graph edges is instrument failure", (t) => {
  // Every file exists, but nothing imports anything inside the directory: this is the exact shape a
  // broken specifier parser leaves behind, and it must NOT read as "0 violations".
  const graphDir = makeFixture(t, {
    "graph-store.ts": "export const store = 1;\n",
    "contract/graph-contract.ts": "export const kind = 'base';\n",
    "string-array.ts": "export const asStringArray = (x) => [x];\n",
    "claim-residual.ts": "export const residual = 1;\n",
    "history-query.ts": "export const history = 1;\n",
    "theme-identity.ts": "export const theme = 1;\n",
    "status-assessment.ts": "export const status = 1;\n",
    "agent-context.ts": "export const ctx = 1;\n",
    "graph-projection.ts": "export const project = 1;\n",
    "cockpit-contract.ts": "export const cockpit = 1;\n",
    "decision-proposal.ts": "export const decide = 1;\n",
  });
  const r = scanGraphLayering(graphDir);
  assert.equal(r.evaluated, false);
  assert.match(r.reason, /ZERO intra-graph relative-import edges/);
  assert.deepEqual(r.violations, [], "an unread surface must not borrow the violation path either");
});

test("arm 3b — a missing directory is NOT-EVALUATED, never a pass", () => {
  const r = scanGraphLayering(path.join(os.tmpdir(), "semantic-graph-layering-does-not-exist"));
  assert.equal(r.evaluated, false);
  assert.match(r.reason, /is missing/);
});
