// build-plugin-dist.mjs — gap-shipped-ts-files-are-not-bundled-80-raw-typescript-in-the-artifact.
//
// Bundle the plugin's consumer-referenced TypeScript into per-entry ESM `dist/<name>.js`
// files, mirroring Core's own bundling (packages/quay/scripts/build-dist.mjs:
// bundle:true, platform:"node", format:"esm", createRequire banner for yaml's CJS-interop shim).
//
// WHY (human ruling 2026-08-06 17:0xZ): the shipped npm-pack artifact must carry "a small number
// of executable files", not 80 raw .ts that every invocation strips via
// `node --experimental-strip-types` (the consumer's Node must support that flag). Core is already
// bundled (`package/dist/quay.js`) and the vendored runtimes are already bundled
// (`package/plugin/vendor/*/dist/*.js`) — plugin/scripts was the one unbundled island.
//
// WHAT is bundled: every plugin .ts that a shipped invoker references by path or bare name —
// loop tick docs, skills, probes, .sh wrappers, quay-init's explicit mechanism additions,
// Core's mcp-server instrument entry, and the plugin source's OWN spawns (driver-runtime.ts's
// DRIVER_KINDS `driver: "X.ts"` table fields + `path.join(…,"plugin","scripts","X.ts")` helpers +
// `resolveKernelSibling("X.ts")` calls, AND — gap-dist-closure-missing-driver-anchor-js — modules
// resolved as a sibling of a directory VARIABLE, `path.join(<dirExpr>, "X.ts")`, which carries no
// literal path segment for the other scans to key on: see scanPluginSiblingReferences).
// The entry set is DERIVED at build time by scanning the shipped surface for `<name>.ts` basenames
// that match an existing plugin .ts — never a hand-maintained list: when a new tool is referenced
// by a tick doc/skill the next package.sh run bundles it. Libraries (gate-script-base.ts,
// task-schema.ts, touches-parser.ts, …) are therefore bundled too (quay-init's mechanism layout
// still lists them as transitive deps); standalone execution of a library bundle is a no-op, but
// every rewritten reference resolves to a shipped executable.
//
// OUTPUT: <pluginRoot>/scripts/dist/<name>.js and <pluginRoot>/gate-scripts/dist/<name>.js.
// The bundles are ESM and run on a bare Node >=20 with NO --experimental-strip-types.
//
// Invoked by scripts/package.sh (after staging plugin/ into packages/quay/plugin/), and runnable
// standalone:
//   node --experimental-strip-types packages/quay/scripts/build-plugin-dist.mjs [pluginRoot]

import * as esbuild from "esbuild";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildConcurrency, runBoundedBuild, runBoundedOperation } from "./build-memory-scope.mjs";
import { isInvokedAsScript } from "./build-entry-guard.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(__dirname, "..");
const DEFAULT_PLUGIN_ROOT = path.resolve(pkgDir, "..", "..", "plugin");

// ── GOMEMLIMIT is a GC target, NOT a memory ceiling ──
// MEASURED 2026-12-04: a service carrying GOMEMLIMIT=4GiB reached 29,169,076 kB RSS in 24 seconds
// and was OOM-killed (pid 946894; dmesg anon-rss=33134192kB). AC6's clean 136-entry A/B measured a
// 3.52GiB RSS peak under the 4GiB hint; the 1GiB hint reduced that workload's peak to 1.48GiB, but
// neither value is a hard limit. All direct builds now use MemoryMax/MemorySwapMax and all imported
// build APIs share a host lock; this prevents concurrent esbuild services multiplying their peaks.
if (!process.env.GOMEMLIMIT) process.env.GOMEMLIMIT = "1GiB";

// Load-bearing banner (identical rationale to Core's build-dist.mjs): yaml's CJS-interop shim
// performs a dynamic require() that an ESM esbuild bundle cannot satisfy without a real `require`
// in scope. cap-from-gate.ts / read-probe-spec.ts / drivable-workspace-check.ts import yaml, so
// the banner is required for the bundles to boot on bare Node.
export const REQUIRE_BANNER =
  'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);';

// Directories of the shipped surface scanned for `<name>.ts` references. The consumer surface =
// the shipped docs + shell wrappers + quay-init's mechanism lists that actually reference plugin
// tools by path or bare name.
const CONSUMER_DIRS = ["skills", "loop", "probes", "agents", "workflows", "scripts", "gate-scripts"];

// A `<name>.ts` basename that appears in an INVOCATION context — after `node [flags]`, inside
// `gate_delegate_ts "<name>.ts"`, or after a `${SCRIPT_DIR}` / `$(dirname "$0")` path prefix.
// This deliberately EXCLUDES prose mentions and catalogs (capability-catalog.sh documents every
// instrument as `[name.ts]="…"` with no invocation prefix — those are NOT entrypoints).
// The basename is intersected with existing plugin .ts files, so references to experiments/ or
// docs/ .ts are ignored.
const INVOCATION_RE =
  /node\s+(?:--[a-z-]+\s+)*[^"\n]*?([A-Za-z0-9_.-]+\.ts)|gate_delegate_ts\s+"([A-Za-z0-9_.-]+\.ts)"|(?:\$\{SCRIPT_DIR\}|\$SCRIPT_DIR|\$\(dirname "\$0"\))\/[A-Za-z0-9_.-]+\/([A-Za-z0-9_.-]+\.ts)|(?:\$\{SCRIPT_DIR\}|\$SCRIPT_DIR|\$\(dirname "\$0"\))\/([A-Za-z0-9_.-]+\.ts)/g;

// In markdown docs the probes/skills ALSO invoke tools by a PATH-PREFIXED `<name>.ts` reference
// with no reachable `node`-prefix match (e.g. probes/architecture-analysis.md lists
// `plugin/scripts/git-lens-l-d-code-doc-ratio.ts <base> <head>` as a runnable line; the skills run
// them as `node "${CLAUDE_PLUGIN_ROOT}/scripts/X.ts"`, which INVOCATION_RE's first branch cannot
// reach because `[^"\n]*?` excludes the opening quote and the basename must follow immediately).
// Every `.ts` path-prefixed in a shipped .md is a reference that must resolve after the raw .ts are
// removed, so it is an entry regardless of anchor spelling: BOTH spellings are the same reference
// shape, and covering only the repo-relative one is what left `serial-fanin-absorb.ts` and
// `routine-file-gate.ts` (loop-driver / routines) missing from the bundle set — publish's strip
// step then deleted their raw .ts and the skills pointed at files that never shipped. Measured
// 2026-09-15 on the artifact: those two are the dangling refs AC-260 reports once the cwd-relative
// offenders are gone. Fifth instance of "the entry set is blind to a reference SHAPE"
// (gap-dist-closure-missing-driver-anchor-js was the fourth) — the shape, not the filename.
// Deliberately `.md`-only (the caller gates on the extension): a fixture .sh that spells a checker
// path with a shell variable is a hermetic harness, not a shipped invoker.
const MD_PATH_PREFIXED_RE =
  /(?:\$\{CLAUDE_PLUGIN_ROOT\}\/|plugin\/)(scripts|gate-scripts)\/([A-Za-z0-9_.-]+\.ts)/g;

// Core code (packages/quay/src) spawns plugin .ts by relative path and ships inside dist/quay.js —
// cli/driver.ts + plugin-root.ts's KERNEL_RELS anchor reference driver-runtime.ts, mcp-server.ts
// references runtime-usage-inventory.ts, observation.ts references task-status-drift-check.ts,
// serve-send.ts references transcript-delivery-check.ts. These must resolve to a shipped executable
// after the raw .ts are removed, so every Core-referenced plugin .ts is an entry. The set is DERIVED
// by scanning Core's source for the SPAWN form only — `path.join("scripts", "X.ts")` /
// `path.join("plugin", "scripts", "X.ts")` (never a hand-maintained list — the former
// CORE_REFERENCED list silently missed driver-runtime.ts). ⛔ Deliberately NOT the prose/comment
// `plugin/scripts/X.ts` mention: some dev-repo-only scripts (e.g. meta-driver.ts) import Core source
// via `../../packages/quay/src/…` relative paths that resolve ONLY in the repo-root layout and break
// esbuild in the staged packages/quay/plugin/ layout — a comment mention is not a runtime spawn.
const CORE_SRC_DIR = path.resolve(pkgDir, "src");
const CORE_PATH_JOIN_TS_RE = /path\.join\([^)]*"scripts"[^)]*"([A-Za-z0-9_.-]+\.ts)"/g;

// ── the SIBLING-RESOLUTION MANIFEST form (the 7th instance of "the closure scan is blind to a
//    reference SHAPE") ────────────────────────────────────────────────────────────────────────────
// gap-fan-in-installed-layout-sibling-script-resolvability-test-and-reaper-bundling. Core source
// (`fan-in/ff-merge.ts`) spawns plugin scripts as SIBLINGS through
// `siblingScriptArgv(scriptsDir, SIBLING_SCRIPTS.<role>)`: the resolver tries the raw `.ts` first
// and the shipped `dist/<name>.js` second (`siblingScriptCandidates`). Every scan above keys on a
// literal path segment; this shape carries NONE (the name sits in an exported table, and the path
// is built at runtime), so `worktree-process-reaper.ts` was never an entry, its bundle was never
// produced, and — the artifact DELETES the raw plugin `.ts` — it resolved in NEITHER form. Measured
// on the REAL `package.sh` artifact at v0.10.0 (96 dist bundles) and at this task's base commit
// (99): the reaper is NOT-RESOLVABLE in every install layout. It surfaced only as
// `worktree-process-reaper not resolvable` on a failure path, which read as harmless noise. Same
// shape as gap-ff-merge-suite-cert-classifier-unshipped-and-misreported, which fixed the
// classifier's two call sites — the instance it was reported on — and left this sibling of the same
// class (硬规则 5b: fix the class, not the instance).
//
// The entry set is DERIVED from the table's VALUES, ⛔ never from a hand-maintained list here: the
// table is the SINGLE SOURCE the call sites themselves read, so a name added there ships its bundle
// with no edit in this file.
//
// FAIL-CLOSED when a Core module exports the marker but its table does not parse (硬规则 3b):
// returning an empty set would shrink the closure gate's REQUIRED set in lockstep with the entry
// set, so a rename or reformat would silently DROP a bundle and still report OK. A missing Core src
// dir is different — an installed artifact has no `src/` at all, and that is legitimately empty
// (exactly as `scanCoreReferences` treats it).
const CORE_SIBLING_MANIFEST_MARKER = "export const SIBLING_SCRIPTS";
const CORE_SIBLING_MANIFEST_TABLE_RE =
  /export\s+const\s+SIBLING_SCRIPTS\s*=\s*\{([\s\S]*?)\n\}\s*as\s+const\s*;/;
const CORE_SIBLING_MANIFEST_ROW_RE =
  /^[ \t]*[A-Za-z_$][A-Za-z0-9_$]*[ \t]*:[ \t]*"([A-Za-z0-9_.-]+\.ts)"[ \t]*,?[ \t]*$/gm;

// A shipped table/list row that names a bundled entry by its dist path (`dist/<name>.js`), e.g.
// deliver-verify-usage.sh's VERIFY_SET row `"suite-execution-form-counter|js|dist/suite-execution-form-counter.js|…"`.
// Reverse-looked-up to the same-named `.ts` (if it exists) so the entry ships as `dist/<name>.js`.
const DIST_JS_RE = /dist\/([A-Za-z0-9_.-]+)\.js/g;

// ── THE DISCOVERY ENGINE (task gap-discovery-toolchain-depends-on-unshipped-docs-analysis-and-ts-sources-
//    never-works-off-quay-repo) ─────────────────────────────────────────────────────────────────────────
// The three discovery routines resolve their ENGINE out of `<repo|plugin>/docs/analysis/*.mjs` at runtime
// (`resolveEngineModule` / `resolveInstrument`) and the engine in turn needs a few bundled `scripts/dist/
// <name>.js`. `docs/analysis/` was NEVER part of this build, so the three routines could be enabled in any
// host project's `.quay/config.yml` and then fail `engine modules unresolved` every round, in every
// install layout but quay's own checkout.
//
// ⛔ THE ENGINE SET IS DERIVED FROM THE ROUTINES' OWN MANIFESTS, never a hand list here: each routine
// exports `<SOMETHING>_ENGINE_MODULES`, an array of the module filenames it resolves, and the array's
// ELEMENTS are the very string constants the loader uses — so a new engine module reaches the artifact by
// being named in the routine, with no edit in this file (the DRIVER_KINDS / SIBLING_SCRIPTS discipline).
// FAIL-CLOSED when a routine is present but its manifest does not parse (硬规则 3b): an empty set would
// silently ship an artifact whose routines can never resolve, and report OK.
const ENGINE_MANIFEST_SOURCES = [
  "open-semantic-discovery-routine.ts",
  "discovery-method-routine.ts",
  "arch-discovery-routine.ts",
];
const ENGINE_MANIFEST_ARRAY_RE = /export\s+const\s+([A-Za-z0-9_]+ENGINE_MODULES)\s*=\s*\[([\s\S]*?)\]\s*as\s+const\s*;/g;
const ENGINE_STRING_CONST_RE = /export\s+const\s+([A-Za-z0-9_]+)\s*=\s*"([^"]*)"\s*;/g;
/** The engine's own source directory in THIS repo (the build always runs from the repo, where
 *  `packages/quay/scripts/` is three levels below the root) — never under the staged plugin root, which
 *  does not carry `docs/` until this function puts it there. */
const ENGINE_SRC_DIR = path.resolve(__dirname, "..", "..", "..", "docs", "analysis");
/** The runtime data files the engine reads from its OWN directory (not module imports — a resource read).
 *  A closure that ships the `.mjs` and drops these ships an engine whose investigator prompt is missing. */
const ENGINE_DATA_RELS = ["arch-hypothesis-generation-prompts"];
const ENGINE_COPY_DIR_REL = path.join("docs", "analysis");
/** A `./x` / `../x` specifier of ANY (or no) extension — the fail-closed net under STATIC_IMPORT_RE. */
const RELATIVE_SPEC_RE = /(?:\bfrom\s*|\bimport\s*\(\s*)["'](\.\.?\/[^"']*)["']/g;

/** Resolve every `<X>_ENGINE_MODULES` manifest in the three routine sources to concrete `.mjs` filenames.
 *  @param {string} pluginRoot
 *  @returns {{source: string, manifest: string, files: string[]}[]}
 *  @throws {Error} when a routine source is present but no manifest could be parsed out of it.
 */
export function scanDiscoveryEngineManifests(pluginRoot) {
  const found = [];
  const scriptsDir = path.join(pluginRoot, "scripts");
  for (const name of ENGINE_MANIFEST_SOURCES) {
    const abs = path.join(scriptsDir, name);
    if (!fs.existsSync(abs)) continue;
    const text = fs.readFileSync(abs, "utf8");
    const consts = new Map();
    for (const m of text.matchAll(ENGINE_STRING_CONST_RE)) consts.set(m[1], m[2]);
    const manifests = [...text.matchAll(ENGINE_MANIFEST_ARRAY_RE)];
    if (manifests.length === 0) {
      throw new Error(
        `build-plugin-dist: ${name} is present but exports no \`<X>_ENGINE_MODULES\` manifest — refusing ` +
          `to derive an engine closure from nothing (that artifact's discovery routines could never resolve ` +
          `their engine, and the build would still report OK)`
      );
    }
    for (const m of manifests) {
      const files = m[2]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((ref) => {
          if (consts.has(ref)) return consts.get(ref);
          const lit = /^"([^"]*)"$/.exec(ref);
          if (lit) return lit[1];
          throw new Error(
            `build-plugin-dist: ${name}'s ${m[1]} names \`${ref}\`, which is neither a string literal nor ` +
              `an exported string constant in that file — refusing to guess which engine module ships`
          );
        });
      for (const f of files) {
        if (!f.endsWith(".mjs")) {
          throw new Error(
            `build-plugin-dist: ${name}'s ${m[1]} names \`${f}\`, which is not a .mjs — the engine ships ` +
              `VERBATIM into the artifact, where the raw .ts are deleted and a bare Node >=20 has no type ` +
              `stripping; a .ts here can never resolve`
          );
        }
      }
      found.push({ source: name, manifest: m[1], files });
    }
  }
  return found;
}

/** The TRANSITIVE `.mjs` closure of the engine entry files, resolved over the engine directory's own
 *  import graph. Reuses `staticImportClosure`'s regex discipline but keys on `.mjs` specifiers, and
 *  REFUSES a non-`.mjs` relative specifier: the artifact ships the engine verbatim, so a relative `.ts`
 *  import would be a dependency the artifact structurally cannot satisfy.
 *  @param {string} srcDir absolute path of `docs/analysis`
 *  @param {string[]} entries `.mjs` basenames
 *  @returns {string[]} `.mjs` basenames, deterministic order
 *  @throws {Error} when a specifier goes outside the engine directory or is not a `.mjs`
 */
export function discoveryEngineClosure(srcDir, entries) {
  const seen = new Set();
  const order = [];
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    order.push(file);
    const abs = path.join(srcDir, file);
    let text;
    try {
      text = fs.readFileSync(abs, "utf8");
    } catch (e) {
      throw new Error(`build-plugin-dist: engine module ${file} is unreadable (${e.code ?? e.message}) — refusing to ship a partial engine`);
    }
    for (const m of text.matchAll(STATIC_IMPORT_RE)) {
      const spec = m[1];
      if (!spec.startsWith(".")) continue; // a bare specifier is an npm/builtin import — out of scope
      const rel = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
      if (rel.startsWith("..")) {
        throw new Error(
          `build-plugin-dist: engine module ${file} imports \`${spec}\` — OUTSIDE docs/analysis. The engine ` +
            `ships verbatim, so it may only depend on its own directory (+ the bundled ` +
            `\`scripts/dist/<name>.js\` its resolution helpers name); a source-tree-relative import is ` +
            `exactly the layout assumption this build exists to remove`
        );
      }
      if (!rel.endsWith(".mjs")) {
        throw new Error(`build-plugin-dist: engine module ${file} imports \`${spec}\` — not a .mjs (the artifact ships no raw .ts)`);
      }
      walk(rel);
    }
    // STATIC_IMPORT_RE only matches specifiers carrying a `.ts|.mjs|.js` suffix, so a RELATIVE import with
    // any other (or no) extension would be walked past in silence — the closure would ship without the
    // module it names and the failure would surface only in a consumer's round. Refused here instead.
    for (const m of text.matchAll(RELATIVE_SPEC_RE)) {
      if (!m[1].endsWith(".mjs")) {
        throw new Error(`build-plugin-dist: engine module ${file} imports \`${m[1]}\` — a relative specifier that is not a .mjs; the engine ships verbatim and can resolve nothing else`);
      }
    }
  };
  for (const e of entries) walk(e);
  return order;
}

/** The `dist/<name>.js` bundles the engine closure names in its own source — reverse-looked-up to the
 *  same-named plugin `.ts` so the entry set bundles them (the SAME shape the consumer surface scan uses).
 *  @param {string[]} closureRel `.mjs` files relative to the engine dir
 *  @returns {Set<string>} `.ts` basenames
 */
export function scanEngineBundleRefs(srcDir, closureRel) {
  const names = new Set();
  for (const rel of closureRel) {
    const text = fs.readFileSync(path.join(srcDir, rel), "utf8");
    for (const m of text.matchAll(DIST_JS_RE)) names.add(`${m[1]}.js`);
  }
  return names;
}

/** Copy the engine closure (+ its runtime data files) into `<pluginRoot>/docs/analysis/`, so the shipped
 *  routines resolve it off-repo. A no-op for a plugin root that carries none of the three routines (the
 *  synthetic roots the tests build); FAIL-CLOSED when they are present and the engine source is not.
 *  @param {string} pluginRoot
 *  @returns {{files: number, data: number} | null} null = this root does not carry the discovery surface
 */
export function stageDiscoveryEngine(pluginRoot) {
  const manifests = scanDiscoveryEngineManifests(pluginRoot);
  if (manifests.length === 0) return null;
  if (!fs.existsSync(ENGINE_SRC_DIR)) {
    throw new Error(
      `build-plugin-dist: ${manifests.length} discovery routine manifest(s) found in ${pluginRoot}, but the ` +
        `engine source ${ENGINE_SRC_DIR} does not exist — refusing to ship routines whose engine is absent ` +
        `(every round would fail \`engine modules unresolved\`)`
    );
  }
  const closure = discoveryEngineClosure(ENGINE_SRC_DIR, [...new Set(manifests.flatMap((m) => m.files))].sort());
  const destDir = path.join(pluginRoot, ENGINE_COPY_DIR_REL);
  fs.mkdirSync(destDir, { recursive: true });
  for (const rel of closure) fs.copyFileSync(path.join(ENGINE_SRC_DIR, rel), path.join(destDir, rel));
  let data = 0;
  for (const rel of ENGINE_DATA_RELS) {
    const from = path.join(ENGINE_SRC_DIR, rel);
    if (!fs.existsSync(from)) {
      throw new Error(`build-plugin-dist: engine data ${from} is named by the engine but does not exist — refusing to ship an engine whose prompt files are missing`);
    }
    const to = path.join(destDir, rel);
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(from, to, { recursive: true });
    data += walk(to).length;
  }
  return { files: closure.length, data };
}

// Plugin source spawns ITSELF in literal forms that none of the other scans cover — they are
// not in Core source (so scanCoreReferences misses them) and carry no `node ` invocation prefix
// (so INVOCATION_RE misses them). All live in driver-runtime.ts, and a third-party
// `quay driver start --kind X` resolves them by path:
//   1. the DRIVER_KINDS data table's `driver: "X.ts"` field — the spawn target of each driver kind
//      (`quay driver start --kind promotion` → `<root>/plugin/scripts/promotion-driver.ts`), a
//      string-literal data table esbuild never inlines into the caller's bundle;
//   2. a `path.join(…, "plugin", "scripts", "X.ts")` spawn helper (notifyManager → send-to-session.ts,
//      defaultReadyPoolArgv → ready-pool-check.ts) — the PRE-AC-203 form, migrated off in
//      gap-driver-runtime-driver-path-anchored-at-project-root-not-dist;
//   3. a `resolveKernelSibling("X.ts")` call (the AC-203 form — the kernel resolves sibling scripts
//      relative to its OWN install location, not opts.root; notifyManager → send-to-session.ts,
//      defaultReadyPoolArgv → ready-pool-check.ts). Kept alongside form 2 so the scan stays
//      derivation-complete across the migration.
// The scan is SCOPED to driver-runtime.ts — the file the AC-202 criterion itself reads — because the
// broad `"plugin", "scripts", "X.ts"` literal ALSO matches non-spawn readFile text-reads elsewhere
// (axis-generator.ts / precommit-guard.ts / rhythm-consumer-check.ts read runner-static-gate.ts — a
// bash script deliberately named `.ts` so the annotation parsers see it — as TEXT; bundling it as an
// esbuild entry is a syntax error). The criterion is the single judge, and it enumerates
// driver-runtime.ts only. Both forms are DERIVED by regex (never a hand-maintained list).
const PLUGIN_DRIVER_FIELD_RE = /driver:\s*"([A-Za-z0-9_.-]+\.ts)"/g;
const PLUGIN_PATH_JOIN_TS_RE = /"plugin",\s*"scripts",\s*"([A-Za-z0-9_.-]+\.ts)"/g;
const PLUGIN_SIBLING_RESOLVER_RE = /resolveKernelSibling\(\s*"([A-Za-z0-9_.-]+\.ts)"\s*\)/g;

// ── the SIBLING-OF-A-DIRECTORY-VARIABLE reference form (4th instance of "the closure scan is blind
//    to a reference SHAPE") ────────────────────────────────────────────────────────────────────────
// gap-dist-closure-missing-driver-anchor-js. Every scan above keys on a LITERAL path segment
// (`"plugin"`, `"scripts"`, `$SCRIPT_DIR`, `dist/<name>.js`, `resolveKernelSibling("…")`). A module
// resolved at runtime as a sibling of a **directory VARIABLE** —
// `path.join(here, "driver-anchor.ts")` / `path.join(mainDir, "driver-anchor.js")` in
// driver-runtime.ts's preferredAnchorKernel() — carries no literal segment at all, so it matched
// none of them: driver-anchor.ts was never an entry, the dist closure never carried
// `dist/driver-anchor.js`, and in ANY installed/packaged layout `quay driver start --kind <任何>`
// died at `spawnAnchor` with "driver-anchor module not found next to driver-runtime" (rc=1). The
// direct量 in that failure is a FILE, which is why no test in the source tree could see it — the
// dev tree resolves the .ts sibling that the artifact had deleted.
//
// The fix is the SHAPE, not the filename (硬規則 5b: the previous three instances — Core spawn refs,
// dist-table rows, driver-runtime's own spawn refs — were each fixed only where the defect surfaced):
// a 2-argument `path.join(<dirExpr>, "<name>.ts")` names a module that must ship as its sibling
// `dist/<name>.js`. Any future `path.join(SOME_DIR, "x.ts")` is captured by the same rule.
//
// ⛔ The DIR EXPRESSION is restricted to a dotted identifier path, optionally with ONE call —
// `here`, `SCRIPT_DIR`, `mainDir`, `resolveKernelScriptsDir()`, `path.dirname(x)` — i.e. a variable
// (or a call) holding a directory. That restriction is what keeps the rule false-positive-free:
// `path.join(root, "plugin", "scripts", "X.ts")` cannot match (the expression must be a single
// identifier-led term, so `"plugin"` — a string literal — is not one, and the `"X.ts"` alternative
// then lands where `"plugin"` sits), so the non-module readFile targets that forced the
// driver-runtime.ts scoping above (`runner-static-gate.ts`, a BASH file deliberately named `.ts`, read
// as TEXT) are not dragged in. Measured over the whole plugin source (scripts/ + gate-scripts/):
// exactly two basenames match — driver-anchor.ts (the defect) and fast-mode-telemetry.ts (already an
// entry). A future match against a non-module file fails LOUDLY at the esbuild step (a .sh parsed as
// TS is a syntax error ⇒ package.sh exits 1), never silently.
//
// The `.js` half is the same shape seen from the INSTALLED side: the artifact probes
// `path.join(here, "X.js")`, so a `.js`-only sibling probe names `X.ts` too (reverse-mapped; ignored
// when no such `.ts` exists — the caller intersects with the plugin tree).
const SIBLING_DIR_EXPR = String.raw`[A-Za-z_$][A-Za-z0-9_$.]*(?:\([^;]*?\))?(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*`;
const PLUGIN_SIBLING_JOIN_TS_RE = new RegExp(
  String.raw`path\.join\(\s*${SIBLING_DIR_EXPR}\s*,\s*"([A-Za-z0-9_.-]+\.ts)"\s*\)`,
  "g"
);
const PLUGIN_SIBLING_JOIN_JS_RE = new RegExp(
  String.raw`path\.join\(\s*${SIBLING_DIR_EXPR}\s*,\s*"([A-Za-z0-9_.-]+\.js)"\s*\)`,
  "g"
);

// ── the RESOLVER-API reference form (8th instance of "the closure scan is blind to a reference
//    SHAPE") ──────────────────────────────────────────────────────────────────────────────────────
// gap-architecture-review-detectors-not-runnable-off-quay-repo. driver-runtime.ts exposes TWO
// helpers that turn a sibling NAME into a runnable script — `resolveKernelSibling("X.ts")` (the
// `.ts`→`scripts/dist/X.js` fallback, AC-203's single入口) and `kernelSiblingArgv("X.ts", extra)`
// (the same resolution, wrapped into a spawnable argv with the right interpreter/flags). They are
// the CORRECT way to spawn a sibling, and every scan above is blind to them: each keys on a LITERAL
// PATH (`"plugin"`/`"scripts"` segments, `dist/<name>.js`, `path.join(<dirExpr>, "X.ts")`), while
// these calls carry a BARE FILENAME and build the path inside the helper.
//
// Measured 2026-10-14 on the official dist-plugin artifact (`gap-quay-architecture-analysis-shipped-
// capability-cleanroom-acceptance`): `quality-gate-driver.ts` spawned its three architecture-review
// detectors as `path.join(resolveKernelScriptsDir(), "<name>.ts")` — a shape no scan covered — so
// `guard-lineage-check.ts` and `deletion-closure-check.ts` were never entries, their bundles were
// never produced, and the strip step deleted their raw `.ts`: both shipped in NO FORM AT ALL. The
// architecture-review routine therefore died at its first detector on every host, in every install
// layout. Two more live siblings of the same class were found by this scan on the same tree
// (`judgment-consumer-check.ts`, `suite-load-sampler.ts` — spawned through `kernelSiblingArgv` /
// `resolveKernelSibling` by shipped drivers and likewise absent from the artifact), which is why the
// repair is the SHAPE and not those three filenames (硬规则 5b).
//
// The caller intersects the result with existing plugin `.ts`, exactly like the other scans.
const PLUGIN_SIBLING_ARGV_RE = /kernelSiblingArgv\(\s*"([A-Za-z0-9_.-]+)\.ts"/g;
const PLUGIN_SIBLING_RESOLVE_CALL_RE = /resolveKernelSibling\(\s*"([A-Za-z0-9_.-]+)\.ts"\s*\)/g;

// quay-init.sh's EXPLICIT mechanism additions (plugin/scripts/quay-init.sh `derive_loop_scripts`
// step (c)) name .ts files by BARE basename with no invocation prefix. These must ship as
// executable bundles so quay-init's lay-down set resolves after the raw .ts are removed. The list
// is a copy of that function's explicit additions — a source-repo mirror, kept in lockstep.
const QUAY_INIT_EXPLICIT = [
  "inner-idle-log.ts",
  "it0-split-or-commit-check.ts",
  "gate-script-base.ts",
  "workflow-event-schema.mjs", // .mjs — not bundled, included for completeness (unused here)
  "task-schema.ts",
  "touches-parser.ts",
  "wiring-coverage-check.ts",
  "l1-delivery-surface-check.ts",
];

/** Walk a dir, return all file paths (recursive). */
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/**
 * Derive the set of plugin `.ts` basenames referenced by Core source (packages/quay/src). Replaces
 * the former hand-maintained `CORE_REFERENCED` list — the mechanical form of "every Core→plugin
 * script spawn ships". Scans Core `.ts` for the SPAWN form only (`path.join("scripts", "X.ts")` /
 * `path.join("plugin", "scripts", "X.ts")` — the resolvePluginScript/resolvePluginScriptExec call
 * sites + KERNEL_RELS); the caller intersects the result with existing plugin `.ts`. Returns empty
 * when Core source is absent (an installed artifact carries dist/quay.js, not src/ — the scan is a
 * SOURCE-repo derivation only).
 * @returns {Set<string>} `.ts` basenames (e.g. "driver-runtime.ts")
 */
export function scanCoreReferences() {
  const basenames = new Set();
  if (!fs.existsSync(CORE_SRC_DIR)) return basenames;
  for (const f of walk(CORE_SRC_DIR)) {
    if (!f.endsWith(".ts")) continue;
    const text = fs.readFileSync(f, "utf8");
    for (const m of text.matchAll(CORE_PATH_JOIN_TS_RE)) if (m[1]) basenames.add(m[1]);
  }
  return basenames;
}

/**
 * Derive the set of plugin `.ts` basenames that driver-runtime.ts references by path — the
 * DRIVER_KINDS `driver: "X.ts"` data-table fields and the `path.join(…, "plugin", "scripts",
 * "X.ts")` spawn helpers (see the regex constants above). The third instance of "the entry set is
 * blind to a reference form": the first two (Core spawn refs, dist/*.js table rows) are already
 * mechanical; this closes the last blind spot by scanning the plugin source itself, NOT Core. The
 * caller intersects the result with existing plugin `.ts` (so a table field naming a dev-only or
 * nonexistent script is ignored). Scanned from the plugin root (raw `.ts` present — the staged copy
 * has them deleted only AFTER the build runs). ⛔ The two PATH forms are scoped to driver-runtime.ts
 * on purpose — the broad `"plugin", "scripts", "X.ts"` literal matches non-spawn readFile reads
 * elsewhere (see the constant comment), and the AC-202 criterion enumerates driver-runtime.ts only.
 *
 * ⚠️ The DRIVER_KINDS `driver: "X.ts"` field is NOT path-shaped: it is a data-table field, so it is
 * scanned over EVERY plugin `.ts` rather than one hard-coded file. Measured 2026-12-07: the only
 * matches of `driver:\s*"X.ts"` in the whole plugin tree are the six rows of that table. The table
 * moved to `plugin/scripts/driver-kinds.ts` when driver-runtime.ts was decomposed
 * (gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines) — had this scan stayed
 * pinned to driver-runtime.ts, the six driver bundles would have silently dropped out of the
 * shipped artifact (they are entry points, not inlined imports).
 * @param {string} pluginRoot
 * @returns {Set<string>} `.ts` basenames (e.g. "promotion-driver.ts", "send-to-session.ts")
 */
export function scanPluginSelfReferences(pluginRoot) {
  const basenames = new Set();
  const driverRuntime = path.join(pluginRoot, "scripts", "driver-runtime.ts");
  if (!fs.existsSync(driverRuntime)) return basenames;
  const text = fs.readFileSync(driverRuntime, "utf8");
  for (const m of text.matchAll(PLUGIN_PATH_JOIN_TS_RE)) if (m[1]) basenames.add(m[1]);
  for (const m of text.matchAll(PLUGIN_SIBLING_RESOLVER_RE)) if (m[1]) basenames.add(m[1]);
  for (const f of walk(path.join(pluginRoot, "scripts"))) {
    if (!f.endsWith(".ts")) continue;
    if (f.split(path.sep).includes("dist")) continue;
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(PLUGIN_DRIVER_FIELD_RE)) if (m[1]) basenames.add(m[1]);
  }
  return basenames;
}

/**
 * Derive the plugin `.ts` basenames referenced as a SIBLING OF A DIRECTORY VARIABLE —
 * `path.join(<dirExpr>, "X.ts")` (and its installed-layout twin `path.join(<dirExpr>, "X.js")`,
 * reverse-mapped to `X.ts`). See the PLUGIN_SIBLING_JOIN_* constants for why this is a SHAPE rule
 * (any directory-variable join, not the `driver-anchor` filename) and why the restricted
 * `<dirExpr>` keeps it false-positive-free.
 *
 * Scanned over the WHOLE plugin source (scripts/ + gate-scripts/, build/fixture dirs skipped) —
 * not just driver-runtime.ts. Unlike the literal `"plugin","scripts","X.ts"` form (which matches
 * non-spawn readFile text-reads elsewhere and is therefore scoped to driver-runtime.ts), this shape
 * has no such collision: measured, it matches exactly driver-anchor.ts + fast-mode-telemetry.ts
 * across the whole surface.
 *
 * It also covers the RESOLVER-API shapes (`kernelSiblingArgv("X.ts", …)` / `resolveKernelSibling(
 * "X.ts")`) — see the PLUGIN_SIBLING_ARGV_RE comment for the measured defect those two closed.
 *
 * The caller intersects the result with existing plugin `.ts` (a `.js`-only probe with no matching
 * `.ts` source, or a name that names nothing, is ignored).
 * @param {string} pluginRoot
 * @returns {Set<string>} `.ts` basenames (e.g. "driver-anchor.ts")
 */
export function scanPluginSiblingReferences(pluginRoot) {
  const basenames = new Set();
  const roots = [path.join(pluginRoot, "scripts"), path.join(pluginRoot, "gate-scripts")];
  for (const root of roots) {
    for (const f of walk(root)) {
      if (!f.endsWith(".ts")) continue;
      const rel = path.relative(root, f);
      // Build output / deps / fixtures / archived copies are not the shipped source surface.
      if (rel.split(path.sep).some((seg) => SURFACE_SKIP_DIRS.has(seg))) continue;
      const text = fs.readFileSync(f, "utf8");
      for (const m of text.matchAll(PLUGIN_SIBLING_JOIN_TS_RE)) if (m[1]) basenames.add(m[1]);
      for (const m of text.matchAll(PLUGIN_SIBLING_JOIN_JS_RE)) {
        if (m[1]) basenames.add(`${m[1].replace(/\.js$/, "")}.ts`);
      }
      for (const m of text.matchAll(PLUGIN_SIBLING_ARGV_RE)) if (m[1]) basenames.add(`${m[1]}.ts`);
      for (const m of text.matchAll(PLUGIN_SIBLING_RESOLVE_CALL_RE)) if (m[1]) basenames.add(`${m[1]}.ts`);
    }
  }
  return basenames;
}

/**
 * Derive the plugin `.ts` basenames Core source resolves as SIBLINGS, from the exported
 * `SIBLING_SCRIPTS` manifest table(s) — see the constants above for why this is a SHAPE rule.
 *
 * The caller intersects the result with existing plugin `.ts` (a name that names nothing is
 * ignored), exactly like the other Core-side scans.
 * @returns {Set<string>} `.ts` basenames (e.g. "worktree-process-reaper.ts")
 * @throws {Error} when a Core module exports the marker but its table does not parse — a
 *   fail-closed refusal, because an empty set is indistinguishable from "no sibling spawns"
 *   (硬规则 3b) and would drop the very bundles this scan exists to ship.
 */
export function scanCoreSiblingManifest() {
  const basenames = new Set();
  if (!fs.existsSync(CORE_SRC_DIR)) return basenames;
  for (const f of walk(CORE_SRC_DIR)) {
    if (!f.endsWith(".ts")) continue;
    const text = fs.readFileSync(f, "utf8");
    if (!text.includes(CORE_SIBLING_MANIFEST_MARKER)) continue;
    const table = CORE_SIBLING_MANIFEST_TABLE_RE.exec(text);
    const rows = table ? [...table[1].matchAll(CORE_SIBLING_MANIFEST_ROW_RE)] : [];
    if (!table || rows.length === 0) {
      throw new Error(
        `build-plugin-dist: ${path.relative(CORE_SRC_DIR, f)} exports a SIBLING_SCRIPTS manifest ` +
          `but it could not be parsed — refusing to derive an entry set that silently DROPS the ` +
          `bundles those Core-side sibling spawns need (keep the shape ` +
          `\`export const SIBLING_SCRIPTS = { name: "x.ts", … } as const;\`)`
      );
    }
    for (const m of rows) basenames.add(m[1]);
  }
  return basenames;
}

/**
 * Derive the consumer-referenced entry set for a plugin root.
 * @param {string} pluginRoot
 * @returns {{ scripts: string[], gateScripts: string[] }} relative entry paths
 */
export function deriveEntries(pluginRoot) {
  const scriptsDir = path.join(pluginRoot, "scripts");
  const gateDir = path.join(pluginRoot, "gate-scripts");

  // Existing plugin .ts files, keyed by basename → relative path.
  const existing = new Map();
  for (const f of [...walk(scriptsDir), ...walk(gateDir)]) {
    if (f.endsWith(".ts")) existing.set(path.basename(f), path.relative(pluginRoot, f));
  }
  if (existing.size === 0) return { scripts: [], gateScripts: [] };

  const referenced = new Set();
  for (const dir of CONSUMER_DIRS) {
    for (const f of walk(path.join(pluginRoot, dir))) {
      if (f.endsWith(".ts") || f.endsWith(".mjs") || /\/test\//.test(f)) continue;
      const text = fs.readFileSync(f, "utf8");
      for (const m of text.matchAll(INVOCATION_RE)) {
        const basename = m[1] ?? m[2] ?? m[3] ?? m[4];
        const rel = existing.get(basename);
        if (rel) referenced.add(rel);
      }
      if (f.endsWith(".md")) {
        for (const m of text.matchAll(MD_PATH_PREFIXED_RE)) {
          const rel = existing.get(m[2]);
          if (rel) referenced.add(rel);
        }
      }
      // Table/list rows that name a bundled entry by `dist/<name>.js` (e.g.
      // deliver-verify-usage.sh's VERIFY_SET) → reverse-lookup the same-named .ts so it ships.
      for (const m of text.matchAll(DIST_JS_RE)) {
        const rel = existing.get(`${m[1]}.ts`);
        if (rel) referenced.add(rel);
      }
    }
  }
  for (const core of scanCoreReferences()) {
    const rel = existing.get(core);
    if (rel) referenced.add(rel);
  }
  for (const self of scanPluginSelfReferences(pluginRoot)) {
    const rel = existing.get(self);
    if (rel) referenced.add(rel);
  }
  for (const sibling of scanPluginSiblingReferences(pluginRoot)) {
    const rel = existing.get(sibling);
    if (rel) referenced.add(rel);
  }
  // Core-side sibling spawns (`siblingScriptArgv(scriptsDir, SIBLING_SCRIPTS.<role>)`) — see the
  // SIBLING-RESOLUTION MANIFEST constants. Throws (fail-closed) when the table cannot be parsed.
  for (const sibling of scanCoreSiblingManifest()) {
    const rel = existing.get(sibling);
    if (rel) referenced.add(rel);
  }
  for (const explicit of QUAY_INIT_EXPLICIT) {
    const rel = existing.get(explicit);
    if (rel) referenced.add(rel);
  }
  // The discovery engine's own bundled deps — the `scripts/dist/<name>.js` its resolution helpers name
  // (see scanDiscoveryEngineManifests / scanEngineBundleRefs). Derived from the routines' manifests, so
  // the engine can never name a bundle this build does not ship.
  const manifests = scanDiscoveryEngineManifests(pluginRoot);
  if (manifests.length > 0) {
    if (!fs.existsSync(ENGINE_SRC_DIR)) {
      throw new Error(`build-plugin-dist: ${manifests.length} discovery routine manifest(s) found but ${ENGINE_SRC_DIR} is missing — the engine's bundled deps cannot be derived`);
    }
    const closure = discoveryEngineClosure(ENGINE_SRC_DIR, [...new Set(manifests.flatMap((m) => m.files))].sort());
    for (const bundle of scanEngineBundleRefs(ENGINE_SRC_DIR, closure)) {
      const rel = existing.get(bundle.replace(/\.js$/, ".ts"));
      if (rel) referenced.add(rel);
    }
  }

  const scripts = [...referenced].filter((r) => r.startsWith("scripts"));
  const gateScripts = [...referenced].filter((r) => r.startsWith("gate-scripts"));
  return { scripts, gateScripts };
}

/**
 * esbuild plugin that re-points meta-driver.ts's repo-root-relative Core-source imports at the real
 * Core source dir. meta-driver.ts imports `../../packages/quay/src/goal-store.ts` + meta-store.ts —
 * a relative path that resolves ONLY in the repo-root layout (plugin/scripts/ → ../../packages/…).
 * In the STAGED packages/quay/plugin/ layout that same literal resolves to
 * packages/quay/plugin/packages/quay/src/… (nonexistent) and esbuild fails. AC-202 forces
 * meta-driver.ts into the entry set (a DRIVER_KINDS table row), so the bundle step must make that
 * import resolve. The target is always packages/quay/src/<basename> regardless of the importer's
 * depth, so map by basename — a general fallback, not a per-script list.
 *
 * gap-ac205-session-delivery-channel-transcript-confirmed: the SAME onResolve also covers
 * send-to-session.ts's DYNAMIC import — `await import("../../packages/quay/src/serve/io/serve-send.ts")`
 * (send-to-session.ts:53). onResolve fires for dynamic imports too, the filter
 * `/packages\/quay\/src\/[A-Za-z0-9_./-]+\.(?:ts|mjs)$/` matches the raw specifier's trailing
 * `packages/quay/src/serve/io/serve-send.ts`, and esbuild then INLINES it (bundle:true). The shipped
 * dist/send-to-session.js is therefore self-contained: the `packages/quay/src` tokens that remain
 * in the bundle are esbuild's __esm/__commonJS lazy-init registry keys + source-boundary comments
 * (shared by 15 of ~76 bundles), NOT runtime dev-tree imports — a bare-Node run of the installed
 * bundle reaches the socket-write stage, never the `共享投递模块不可用` exit-4 path.
 *
 * gap-resolve-kernel-src-module-strip-types-node-modules: the filter is extended to SUBDIRECTORY
 * Core-src modules (`gate/gate-event-store.ts`, `fan-in/ff-merge.ts` — worker-driver.ts's two dynamic
 * imports). The old `[A-Za-z0-9_.-]+` char class excludes `/`, so a `packages/quay/src/fan-in/ff-merge.ts`
 * specifier did NOT match and esbuild could not re-point/inline it — the shipped dist/worker-driver.js
 * then carried a runtime `import()` of a `.ts` under node_modules, which Node ≥23.7 refuses
 * (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING). Now `[A-Za-z0-9_./-]+` matches the subdir and the
 * mapping re-points by FULL relative path (not basename), preserving the single-segment behavior
 * (serve-send.ts / goal-store.ts / meta-store.ts map identically to before).
 */
function coreSrcAliasPlugin() {
  return {
    name: "core-src-alias",
    setup(build) {
      // The filter also covers `.mjs` Core-src modules (gap-ac253-session-primitives-shared-layer-
      // adoption): plugin/scripts/*.ts import the shared session primitives at
      // `../../packages/quay/src/primitives/<name>.mjs`, and the SAME repo-root-relative-path
      // problem applies — in the STAGED `packages/quay/plugin/` layout that literal resolves to
      // `packages/quay/plugin/packages/quay/src/primitives/…` (nonexistent) and esbuild fails with
      // "Could not resolve". The mapping below is by the `packages/quay/src/` suffix, so the
      // extension only decides whether the resolver claims the specifier.
      build.onResolve({ filter: /packages\/quay\/src\/[A-Za-z0-9_./-]+\.(?:ts|mjs)$/ }, (args) => {
        const idx = args.path.indexOf("packages/quay/src/");
        const rel = idx >= 0 ? args.path.slice(idx + "packages/quay/src/".length) : args.path.split("/").pop();
        return { path: path.join(pkgDir, "src", rel) };
      });
    },
  };
}

/**
 * How many `bundleEntries` builds may be in flight at once.
 *
 * WHY THIS IS NOT A SERIAL LOOP (tasks/gap-shipped-set-test-exceeds-55s-budget-sequential-bundling):
 * the entry count grows with the shipped surface (115 entries on 2026-10-13) and EACH `build()` call
 * carries a per-call cost that is a property of the BUILD TREE'S FILESYSTEM, not of the entry's size
 * — measured 2026-10-13 on this host, ten bundles of a one-line `export const x = 1;`:
 *   in /tmp (ext4, /dev/vda2, ~180k entries in the tmp root)   116 ms each
 *   in /data (xfs, /dev/vdb)                                    14 ms each
 * The published artifact's own assembly happens in a throwaway tree under the RESOLVED tmp root, so
 * every real publish paid the slow side of that: 115 × ~127 ms ≈ 15 s PER PUBLISH. HISTORICAL, not
 * present tense: `plugin/test/shipped-set.test.mjs` USED to assemble three times through this loop
 * ⇒ ~44 s of its 55 s AC-334 budget was the same unmodified source re-bundled here; that in-test
 * build path was retired on 2026-12-06 (automated test paths stopped running builds) and the present
 * criterion never calls this loop.
 *
 * ⛔ A host-read, never a literal (CLAUDE.md 硬规则 4 推论二): a hardcoded width is a host-dependent
 * constant that silently becomes a real, wrong limit on a different machine. The pool is
 * I/O-bound — the per-call cost above is file-system latency, not CPU — so width tracks the host's
 * parallelism and is capped only by the amount of work. MEASURED peak RSS is FLAT across width
 * (113 MB at width 1, 112 MB at width 115 on the 126-entry tree): a wide pool costs no more memory
 * than a serial loop, so there is nothing to trade off here.
 */
function entryBundleWidth(entryCount) {
  const host = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
  return Math.max(1, Math.min(entryCount, host));
}

/**
 * Bundle a set of entry .ts files into sibling `dist/<name>.js` files.
 *
 * The bundles are independent by construction (each `build()` carries its own single `entryPoints`
 * and its own `outfile`, and never reads another's output), so the pool below changes only WHEN the
 * builds run, never what they produce — the returned `outfiles` keep the input order (see the
 * `concurrency` param for the width, and the task's AC4 for the byte-identity evidence).
 *
 * @param {string} pluginRoot
 * @param {string[]} entries relative paths under pluginRoot (e.g. "scripts/foo.ts")
 * @param {{concurrency?: number, nodePaths?: string[]}} [opts] `concurrency` pins the pool width
 *   (default: host-derived, see entryBundleWidth); `nodePaths` adds package roots for staged trees
 *   whose importers are outside the repository.
 * @returns {Promise<string[]>} the written outfiles, in `entries` order, entries whose source is
 *   absent omitted (the pre-existing contract).
 */
export async function bundleEntriesUnlocked(pluginRoot, entries, opts = {}) {
  const jobs = [];
  for (const rel of entries) {
    const entryAbs = path.resolve(pluginRoot, rel);
    if (!fs.existsSync(entryAbs)) continue;
    const outfile = path.join(path.dirname(entryAbs), "dist", path.basename(rel).replace(/\.ts$/, ".js"));
    // Create the output dirs BEFORE the pool starts: two concurrent workers must never race the same
    // mkdir, and the serial loop's "dir exists by the time build() runs" invariant is preserved.
    fs.mkdirSync(path.dirname(outfile), { recursive: true });
    jobs.push({ entryAbs, outfile });
  }
  const outfiles = new Array(jobs.length);
  // One esbuild service retained across 152 heterogeneous entries accumulated >20GiB RSS in the
  // packaged-closure test. The 4GiB cgroup is the hard ceiling; recycle after bounded batches, with
  // parallelism derived from the hard budget (2 GiB per simultaneous entry). Tests may pin both
  // concurrency and recycleEvery for deterministic arms.
  const recycleEvery = opts.recycleService ? 1 : (opts.recycleEvery ?? (opts.concurrency === undefined ? 16 : 0));
  const requested = opts.concurrency ?? (recycleEvery > 0 ? buildConcurrency() : entryBundleWidth(jobs.length));
  const width = Math.max(1, Math.min(requested, jobs.length));
  const batchSize = recycleEvery > 0 ? recycleEvery : Math.max(1, jobs.length);
  for (let batchStart = 0; batchStart < jobs.length; batchStart += batchSize) {
    const batchEnd = Math.min(jobs.length, batchStart + batchSize);
    let cursor = batchStart;
    await Promise.all(
      Array.from({ length: Math.min(width, batchEnd - batchStart) }, async () => {
        while (true) {
          const i = cursor++;
          if (i >= batchEnd) return;
          const { entryAbs, outfile } = jobs[i];
          await esbuild.build({
            entryPoints: [entryAbs],
            bundle: true,
            platform: "node",
            format: "esm",
            outfile,
            loader: { ".json": "json" },
            banner: { js: REQUIRE_BANNER },
            nodePaths: opts.nodePaths,
            plugins: [coreSrcAliasPlugin()],
            logLevel: "silent",
          });
          outfiles[i] = outfile;
        }
      }),
    );
    if (recycleEvery > 0) esbuild.stop();
  }
  return outfiles;
}

export async function bundleEntries(pluginRoot, entries, opts = {}) {
  if (process.env.QUAY_BUILD_SCOPE_CHILD === "1") return bundleEntriesUnlocked(pluginRoot, entries, opts);
  const rootDir = path.resolve(pkgDir, "../.."), absolutePluginRoot = path.resolve(pluginRoot);
  const bounded = runBoundedOperation({
    modulePath: fileURLToPath(import.meta.url),
    exportName: "bundleEntriesUnlocked",
    args: [absolutePluginRoot, entries, opts],
    rootDir,
  });
  if (bounded.exitCode !== 0) throw new Error(`hard-bounded plugin bundle failed (exit=${bounded.exitCode})`);
  return bounded.result;
}

/**
 * Assert the tarball carries a `dist/<name>.js` for every required bundle name.
 * @param {Iterable<string>} required bundle names WITHOUT `.js` (e.g. "driver-runtime")
 * @param {string[]} tarballEntries `tar tzf` output lines (e.g. "package/plugin/scripts/dist/x.js")
 * @returns {string[]} missing bundle names (empty = reference closure holds)
 */
export function closureMissing(required, tarballEntries) {
  const missing = [];
  const present = (name) =>
    tarballEntries.some(
      (e) => e.endsWith(`/scripts/dist/${name}.js`) || e.endsWith(`/gate-scripts/dist/${name}.js`)
    );
  for (const name of required) if (!present(name)) missing.push(name);
  return missing;
}

/**
 * The reference-closure gate: every plugin script in the DERIVED entry set must be present in the
 * tarball as its `dist/<name>.js` bundle. `deriveEntries` re-derives the SAME set the build used
 * (invocation/md refs + the `dist/<name>.js` table-row reverse-lookup + Core source spawn refs +
 * quay-init's explicit list), intersected with the SOURCE plugin's existing `.ts` — so prose/example
 * `dist/foo.js` mentions (which name no real plugin script) are not part of the closure. Returns
 * `missing` non-empty when a derived bundle was not packed; that is the fail-able form that catches
 * the driver-runtime.ts / suite-execution-form-counter.ts gaps at factory time (a missing bundle =
 * exit 1 in package.sh, not a silent "installed but broken"). ⛔ The assertion lands on the TARBALL
 * LISTING (crossing both the staging copy and `npm pack`), and the entry set is derived from the
 * SOURCE plugin root (raw `.ts` still present — the staged copy has them deleted).
 */
export function verifyDistClosure(pluginRoot, tarballEntries) {
  const { scripts, gateScripts } = deriveEntries(pluginRoot);
  const required = new Set();
  for (const rel of [...scripts, ...gateScripts]) {
    required.add(path.basename(rel).replace(/\.ts$/, ""));
  }
  const missing = closureMissing(required, tarballEntries);
  return { required: [...required].sort(), missing };
}

// ── the MARKETPLACE channel's closure reading: the artifact is a DIRECTORY, not a pack listing ────
// AC-263: the same reference closure was asserted on the npm-tarball channel (package.sh →
// `--verify-closure` above) and NOWHERE on the marketplace channel — `plugin/scripts/publish-dist-
// branch.sh` assembles the orphan-branch tree (rsync → bundle → strip raw .ts → rewrite → commit →
// push) with no equivalent check (grep for `closure` in that script: 0 hits before this task), while
// orchestration/SPEC-plugin-lifecycle-single-bundle-2026-09-02.md:139 declares marketplace the
// PRIMARY publish channel. So the guarded channel was the secondary one and the main one was
// unchecked: a bundle the shipped carriers reference could be absent from the published branch, and
// the only symptom would be a consumer-side failure — structurally invisible to this repo's tests,
// which is exactly the class the tarball gate exists to close.
//
// Same predicate (every required `dist/<name>.js` must be present), different READING: the tarball
// verifier eats `npm pack` listing text; here the tree on disk IS the artifact, so the present-set is
// a directory walk and the required-set gains a second, artifact-side half (below).
const PUBLISH_TREE_BUNDLE_REF_RE = /(?:scripts|gate-scripts)\/dist\/([A-Za-z0-9_.-]+)\.js/g;

/**
 * Bundle names referenced by the assembled tree's OWN carrier files (the `CONSUMER_DIRS` surface the
 * rewriter owns; `.md`/`.sh`/`.js`). This is the half a source-side derivation cannot express: it
 * reads what the ARTIFACT says, so a rewrite that emitted `<anchor>/scripts/dist/<name>.js` for a
 * bundle the build never produced registers as "referenced but not landed" instead of staying
 * invisible.
 *
 * ⛔ `knownNames` (the source root's existing `.ts` basenames) filters the result, for the reason the
 * tarball-side docstring gives for its own intersection: a `dist/<name>.js` mentioned in PROSE names
 * no real plugin script and is not part of the closure. MEASURED on the real publish tree
 * 2026-09-15: without the filter this scan reports `X.js` — `plugin/scripts/quay-init.sh`'s four
 * comments spelling the rewritten form as `${SCRIPT_DIR}/dist/X.js` (no `X.ts` exists) — i.e. the
 * unfiltered predicate fails the primary publish channel on a doc placeholder. With it, every name
 * that survives is one the build necessarily bundles, so a surviving name CAN only be missing when
 * the tree genuinely lost a bundle.
 *
 * `runner-static-gate.ts` — the raw-shipped registry, never a bundle entry — is unaffected: the
 * rewriter leaves its `.ts` reference alone (see rewritePluginPaths' bundleExists guard), so it never
 * appears here in `dist/*.js` form.
 *
 * Fixture trees (`scripts/checker-mutation-cases/*.sh`) BUILD their own throwaway `plugin/scripts/…`
 * layout, so a path inside them names the fixture's fake root, not this artifact — the same
 * exclusion rewriteInvokers makes, for the same reason.
 *
 * `vendor/` is deliberately outside the scanned surface: those are separate pre-bundled packages
 * (`vendor/quay/dist/quay.js`), not carriers of this plugin's `dist/` references.
 *
 * @param {string} publishRoot the assembled tree about to be committed to the orphan branch
 * @param {Set<string>|undefined} [knownNames] when given, only these bundle names count (see above)
 * @returns {Set<string>} bundle names (without `.js`)
 */
export function scanPublishTreeReferences(publishRoot, knownNames) {
  const names = new Set();
  const isFixture = (f) => f.includes(`${path.sep}checker-mutation-cases${path.sep}`);
  for (const dir of CONSUMER_DIRS) {
    for (const f of walk(path.join(publishRoot, dir))) {
      if (!/\.(md|sh|js)$/.test(f)) continue;
      if (isFixture(f)) continue;
      for (const m of fs.readFileSync(f, "utf8").matchAll(PUBLISH_TREE_BUNDLE_REF_RE)) {
        if (knownNames && !knownNames.has(m[1])) continue;
        names.add(m[1]);
      }
    }
  }
  return names;
}

/**
 * The reference-closure gate for the marketplace / dist-plugin channel, read off the assembled
 * DIRECTORY. The required set is the union of
 *   ① the SAME derivation the tarball gate uses (`deriveEntries`), when the SOURCE plugin root is
 *      given — the rewritten tree no longer carries raw `.ts`, so that derivation must run against a
 *      root that still has them; and
 *   ② everything the artifact's own carriers reference (scanPublishTreeReferences; names with no
 *      backing `.ts` in the source root are prose, not closure — see that function).
 * The present set is the directory listing, fed through the SAME `closureMissing` predicate as the
 * tarball path (one closure rule, two readings — never a second copy of it).
 *
 * A non-empty `missing` MUST abort the publish: a gate that prints a warning and continues cannot be
 * red, and a check that cannot be red is a false assurance rather than a measurement (硬规则 3b) —
 * the caller (publish-dist-branch.sh) therefore guards the invocation and exits non-zero.
 *
 * @param {string} publishRoot the assembled tree about to be committed to the orphan branch
 * @param {string} [sourcePluginRoot] SOURCE plugin root (raw `.ts` still present); omit to require
 *   only the artifact-side reference set.
 * @returns {{required: string[], missing: string[]}}
 */
export function verifyDistClosureDir(publishRoot, sourcePluginRoot) {
  const required = new Set();
  // The source root's own `.ts` basenames. Two uses: the prose filter for the artifact-side scan
  // (an artifact reference counts only when a real plugin script backs the name) and — via
  // deriveEntries — the same required set the tarball gate computes.
  const knownNames = new Set();
  if (sourcePluginRoot) {
    const { scripts, gateScripts } = deriveEntries(sourcePluginRoot);
    for (const rel of [...scripts, ...gateScripts]) {
      required.add(path.basename(rel).replace(/\.ts$/, ""));
    }
    for (const kind of ["scripts", "gate-scripts"]) {
      for (const f of walk(path.join(sourcePluginRoot, kind))) {
        if (f.endsWith(".ts")) knownNames.add(path.basename(f).replace(/\.ts$/, ""));
      }
    }
  }
  for (const name of scanPublishTreeReferences(publishRoot, sourcePluginRoot ? knownNames : undefined)) {
    required.add(name);
  }
  const listing = [];
  for (const kind of ["scripts", "gate-scripts"]) {
    for (const f of walk(path.join(publishRoot, kind, "dist"))) {
      if (f.endsWith(".js")) listing.push(f);
    }
  }
  const missing = closureMissing(required, listing);
  return { required: [...required].sort(), missing };
}

// ── the plugin-root anchor: every shipped reference must resolve in a CONSUMING project ──────────
// A plugin-level marketplace source (`{"source":"github","repo":"…","ref":"dist-plugin"}`) supports
// no `path` parameter (publish-dist-branch.sh:106-107), so the orphan branch's ROOT *is* the plugin.
// The dev tree's repo-relative `plugin/scripts/X.ts` therefore names `<plugin>/plugin/scripts/X.ts`
// in a consuming project — a path that never exists there. `${CLAUDE_PLUGIN_ROOT}` is the anchor
// Claude Code expands for plugin-borne content, and the spelling the shipped sources already use
// (plugin/skills/routines/SKILL.md:16, asserted by plugin/test/plugin-packaging.test.mjs:333).
// The rewrite rules below used to swap only the EXTENSION and keep whatever prefix they found, so
// the artifact shipped 260 references of the unresolvable form (AC-260, measured 2026-09-15).
const ROOT_ANCHOR = "${CLAUDE_PLUGIN_ROOT}";

/**
 * The `.js`-carrier spelling: a reference to the WORKFLOW'S OWN `PLUGIN_ROOT` binding — a real JS
 * const the workflow defines (from `args.pluginRoot`, validated at its entry) — never the
 * `${CLAUDE_PLUGIN_ROOT}` shell text.
 *
 * WHY (gap-workflow-js-carriers-emit-literal-plugin-root-env-ref-that-is-unset-in-plain-sessions).
 * gap-dist-rewrite-injects-live-interpolation-into-workflow-js fixed the LOAD failure by folding
 * the anchor into the inert text `${"$"}{CLAUDE_PLUGIN_ROOT}`. That loads, but the string it
 * evaluates to is still the literal `${CLAUDE_PLUGIN_ROOT}` — and that string is handed to an
 * agent's SHELL, where the variable has no value: it is expanded only in SKILL.md text, hooks and
 * MCP config, NOT in a plain session's Bash (measured 2026-10-06: `${CLAUDE_PLUGIN_ROOT:-UNSET}`
 * ⇒ UNSET in both the session and its subagents). So every emitted command silently degraded to
 * `/scripts/dist/…` and failed only at run time — the same shape as "file not found" (硬规则 3b).
 * Also fixed by the same change: 0.14.0's LIVE interpolation loaded to `ReferenceError:
 * CLAUDE_PLUGIN_ROOT is not defined` and no agent ever started.
 *
 * The `.js` carriers therefore no longer carry the anchor at ALL. The build rewrites their
 * plugin-script references to `${PLUGIN_ROOT}/<kind>/dist/<name>.js` and expects the carrier to
 * define `PLUGIN_ROOT` (a validated absolute path) itself. `.md`/`.sh` carriers keep the
 * `${CLAUDE_PLUGIN_ROOT}` anchor — the shell/Skill text expansion there is real.
 */
export const JS_PLUGIN_ROOT_BINDING = "${PLUGIN_ROOT}";

/**
 * The source line every `.js` carrier uses for its dev-tree default (`<worktree>/plugin`, so the
 * dev tree — where the workflow runs straight out of the repo — resolves without an explicit arg).
 * The build BLANKS it for the shipped artifact: a consuming project has no `<worktree>/plugin`, so
 * a missing `args.pluginRoot` must surface as the stable `plugin-root-not-provided` error rather
 * than a silently-wrong path. Keyed on the constant NAME (not the expression) so the carrier may
 * change what its dev default is without the build losing the ability to remove it.
 */
const DEV_PLUGIN_ROOT_DEFAULT_RE = /(const DEV_PLUGIN_ROOT_DEFAULT = )`[^`]*`/g;

/** An anchor a JS engine would EVALUATE. `\${…}` is deliberately excluded: it is inert, and the
 *  legacy escape stays readable to a `grep`-shaped reader that only knows the escaped form. */
const ACTIVE_ROOT_ANCHOR_RE = /(?<!\\)\$\{CLAUDE_PLUGIN_ROOT\}/;

/**
 * Rewrite every plugin-script reference in `text` to the plugin-root-anchored bundled form.
 *
 * Four input shapes, one root cause (the rewriter did not know the anchor existed):
 *   ⓪ `${PLUGIN_ROOT}/{scripts,gate-scripts}/X.ts` — the `.js`-carrier BINDING form (see
 *      JS_PLUGIN_ROOT_BINDING). The child is still the dev-tree `.ts`, so only the extension/child
 *      changes; the reference stays a live JS interpolation of the carrier's own binding.
 *   ① `plugin/{scripts,gate-scripts}/X.ts` — the dev tree's repo-relative form. Here `plugin/` is
 *      the ANCHOR MARKER, not a path segment to preserve; an optional repo-root expression in front
 *      of it (`${worktree}/plugin/…`, `<root>/plugin/…`) means "that root's plugin subtree", so it
 *      is replaced by the anchor too. Keeping the prefix is what produced the doubled, unresolvable
 *      `<anchor>/plugin/…`, and keeping `plugin/` is what produced `<plugin>/plugin/…`.
 *   ② `${CLAUDE_PLUGIN_ROOT}/{scripts,gate-scripts}/X.ts` — already anchored, but the CHILD is
 *      stale: publish-dist-branch.sh:133 deletes every raw plugin .ts the bundler inlined into
 *      dist/*.js, so the reference points at a file the artifact does not carry (11 refs across 5
 *      SKILL.md, measured 2026-09-15 — invisible to a cwd-relative-prefix predicate alone, 硬规则 5b).
 *   ③ a reference that already carries the bundled extension (authored, or emitted by an earlier
 *      pass) — same prefix problem, no bundling decision to make.
 * ⓪–② become `<anchor>/<kind>/dist/<name>.js` where `<anchor>` is the `anchor` argument.
 *
 * A script that is NOT bundled keeps its `.ts` reference. `runner-static-gate.ts` is the
 * static-check REGISTRY — a bash library shipped verbatim, never a bundler entry (see
 * publish-dist-branch.sh:130) — so `dist/runner-static-gate.js` names a file the build never
 * produces. The predicate is injected rather than assumed: rewriting a raw-shipped script to a
 * bundle path is exactly the referenced-not-landed defect this function exists to remove.
 *
 * @param {string} text
 * @param {(kind: "scripts"|"gate-scripts", name: string) => boolean} bundleExists
 *   Whether the staged plugin root carries `dist/<name>.js` for that directory. Defaults to
 *   "every script is bundled" — the dev-tree SOURCE assumption the pure callers (unit tests)
 *   hold; the production caller (rewriteInvokers) always passes the real filesystem predicate.
 * @param {string} [anchor] the root reference to emit. `.md`/`.sh` keep the default
 *   `${CLAUDE_PLUGIN_ROOT}` (real shell/Skill text expansion); `.js` carriers pass
 *   JS_PLUGIN_ROOT_BINDING so the emitted reference is the carrier's own JS const.
 */
export function rewritePluginPaths(text, bundleExists = () => true, anchor = ROOT_ANCHOR) {
  const bundled = (kind, name) =>
    bundleExists(kind, name) ? `${anchor}/${kind}/dist/${name}.js` : null;
  // ⓪ the `.js`-carrier binding form — keep the binding, fix the child.
  text = text.replace(
    /\$\{PLUGIN_ROOT\}\/(scripts|gate-scripts)\/([A-Za-z0-9_.-]+)\.ts/g,
    (m, kind, name) => bundled(kind, name) ?? m
  );
  // ② the anchor is already right — only the child is stale.
  text = text.replace(
    /\$\{CLAUDE_PLUGIN_ROOT\}\/(scripts|gate-scripts)\/([A-Za-z0-9_.-]+)\.ts/g,
    (m, kind, name) => bundled(kind, name) ?? m
  );
  // ① dev-tree repo-relative form, with any repo-root expression in front of it. `<>` are in the
  //    prefix class for the `<root>/plugin/…` spelling the cold-start table uses; every other
  //    boundary (whitespace, backtick, quote, paren, CJK punctuation) simply ends the prefix, which
  //    is empty for the bare `plugin/…` token.
  text = text.replace(
    /[A-Za-z0-9_${}<>./-]*?plugin\/(scripts|gate-scripts)\/([A-Za-z0-9_.-]+)\.ts/g,
    (m, kind, name) => bundled(kind, name) ?? m
  );
  // ③ already-bundled reference carrying the dev-tree prefix.
  text = text.replace(
    /[A-Za-z0-9_${}<>./-]*?plugin\/(scripts|gate-scripts)\/dist\/([A-Za-z0-9_.-]+)\.js/g,
    `${anchor}/$1/dist/$2.js`
  );
  return text;
}

/** Drop `--experimental-strip-types` where the target is now a bundled `dist/*.js`. Guarded on the
 *  bundled path form on purpose: a script that kept its `.ts` (the raw-shipped registry) still
 *  NEEDS the flag, so a blanket strip would break exactly the reference the guard preserved.
 *  Both anchors are accepted: `.md`/`.sh` carry the env-var anchor, `.js` carriers the binding. */
function stripTypesFlagForBundles(text) {
  text = text.replace(
    /node --no-warnings --experimental-strip-types (\$\{(?:CLAUDE_)?PLUGIN_ROOT\}\/(?:scripts|gate-scripts)\/dist\/)/g,
    "node --no-warnings $1"
  );
  return text.replace(
    /node --experimental-strip-types (\$\{(?:CLAUDE_)?PLUGIN_ROOT\}\/(?:scripts|gate-scripts)\/dist\/)/g,
    "node $1"
  );
}

/** Rewrite a markdown doc's plugin .ts references to the bundled, plugin-root-anchored entrypoints. */
export function rewriteMarkdown(text, bundleExists) {
  return stripTypesFlagForBundles(rewritePluginPaths(text, bundleExists));
}

/**
 * Fold every anchor a JS engine would EVALUATE (or the legacy `${"$"}{…}` inert spelling) onto the
 * carrier's own `${PLUGIN_ROOT}` binding. Leaving either in a `.js` carrier re-creates the
 * `/scripts/dist/…` degradation this change removes.
 *
 * An already-escaped `\${CLAUDE_PLUGIN_ROOT}` is left alone: it is inert in an untagged template,
 * and re-escaping it would be pointless churn.
 */
export function bindPluginRootInJsCarrier(text) {
  return text
    .replace(/(?<!\\)\$\{CLAUDE_PLUGIN_ROOT\}/g, () => JS_PLUGIN_ROOT_BINDING)
    .replace(/\$\{"\$"\}\{CLAUDE_PLUGIN_ROOT\}/g, () => JS_PLUGIN_ROOT_BINDING);
}

/**
 * Rewrite a shipped workflow `.js`: same path rules as `.md`, but the anchor is the carrier's own
 * `PLUGIN_ROOT` BINDING (JS_PLUGIN_ROOT_BINDING), and the dev-tree default is blanked so a shipped
 * carrier without `args.pluginRoot` fails closed at its own entry instead of resolving a wrong path.
 */
export function rewriteJs(text, bundleExists) {
  const pathRewritten = rewritePluginPaths(text, bundleExists, JS_PLUGIN_ROOT_BINDING);
  const bound = bindPluginRootInJsCarrier(stripTypesFlagForBundles(pathRewritten));
  return bound.replace(DEV_PLUGIN_ROOT_DEFAULT_RE, "$1''");
}

/**
 * Rewrite a shell file's plugin .ts delegation references to the bundled dist entrypoints.
 * @param {string} text
 * @param {boolean} isQuayInit apply quay-init.sh's derivation/mechanism-specific fixes
 * @param {(kind: "scripts"|"gate-scripts", name: string) => boolean} [bundleExists] see rewritePluginPaths
 */
export function rewriteShell(text, isQuayInit = false, bundleExists) {
  // node "$(dirname "$0")/X.ts" → node "$(dirname "$0")/dist/X.js"
  text = text.replace(/node "\$\(dirname "\$0"\)\/([A-Za-z0-9_.-]+)\.ts"/g, 'node "$(dirname "$0")/dist/$1.js"');
  // exec node --experimental-strip-types "$SCRIPT_DIR/X.ts"
  text = text.replace(
    /exec node --experimental-strip-types "\$SCRIPT_DIR\/([A-Za-z0-9_.-]+)\.ts"/g,
    'exec node "$SCRIPT_DIR/dist/$1.js"'
  );
  // node --no-warnings --experimental-strip-types "$SCRIPT_DIR/X.ts"
  text = text.replace(
    /node --no-warnings --experimental-strip-types "\$SCRIPT_DIR\/([A-Za-z0-9_.-]+)\.ts"/g,
    'node --no-warnings "$SCRIPT_DIR/dist/$1.js"'
  );
  // gate_delegate_ts "X.ts" → gate_delegate_ts "dist/X.js"
  text = text.replace(/gate_delegate_ts "([A-Za-z0-9_.-]+)\.ts"/g, 'gate_delegate_ts "dist/$1.js"');
  // ${SCRIPT_DIR}/X.ts and $SCRIPT_DIR/X.ts → dist/X.js (generic, incl. comments)
  text = text.replace(/(\$\{SCRIPT_DIR\}|\$SCRIPT_DIR)\/([A-Za-z0-9_.-]+)\.ts/g, "$1/dist/$2.js");
  // $PLUGIN_ROOT/scripts/X.ts → $PLUGIN_ROOT/scripts/dist/X.js (quay-init code refs)
  text = text.replace(/(\$PLUGIN_ROOT\/scripts)\/([A-Za-z0-9_.-]+)\.ts/g, "$1/dist/$2.js");
  // every remaining plugin/{scripts,gate-scripts}/… reference (comments, prose refs, and bare-path
  // invocations) → the plugin-root-anchored bundled form. This is the .sh half of the same defect
  // AC-260 counts on the .md/.js side: leaving it as `plugin/scripts/dist/X.js` resolves to
  // <plugin>/plugin/scripts/… in a consuming project.
  text = rewritePluginPaths(text, bundleExists);
  text = stripTypesFlagForBundles(text);
  // node --no-warnings --experimental-strip-types "<var>" → node --no-warnings "<var>" (var now a .js bundle)
  text = text.replace(/node --no-warnings --experimental-strip-types "\$([A-Za-z0-9_]+)"/g, 'node --no-warnings "$$$1"');
  if (isQuayInit) {
    // derivation regex (a): the token after plugin/scripts/ may now be a dist/<name>.js path
    text = text.replace(/plugin\/scripts\/\[a-zA-Z0-9\._-\]\+/g, "plugin/scripts/[a-zA-Z0-9._/-]+");
    // verify_referenced_landed refs regex: same dist/ allowance for the plugin/scripts branch
    text = text.replace(
      /\(plugin\/scripts\|orchestration\|docs\/analysis\)\/\[a-zA-Z0-9\._-\]\+/g,
      "(plugin/scripts/[a-zA-Z0-9._/-]+|orchestration/[a-zA-Z0-9._-]+|docs/analysis/[a-zA-Z0-9._-]+)"
    );
    // bare-name .ts in the explicit mechanism additions + comments → dist/<name>.js
    text = text.replace(/(^|\s)([A-Za-z0-9_.-]+)\.ts(?=\s|$)/g, "$1dist/$2.js");
  }
  return text;
}

// The dirs rewriteInvokers owns. Named at module scope so the AC3 guard below scans EXACTLY the
// carriers the rewriter writes — a guard over a different set would be a second, driftable copy of
// this list (硬规则 5b: the defect is a family, not the one site that reported it).
const INVOKER_MD_DIRS = ["skills", "loop", "probes", "agents", "workflows"];
const INVOKER_SH_DIRS = ["scripts", "gate-scripts"];

// Hermetic FIXTURE trees are not invokers. `scripts/checker-mutation-cases/*.sh` BUILD their own
// throwaway `<workdir>/plugin/scripts/…` layout, so a `plugin/` prefix *inside them* means "the
// fixture's fake repo root" — not this repo. Rewriting them re-points the fixture at the installed
// plugin and corrupts what it constructs (the old extension rules already re-targeted the very
// files they write: `cat > plugin/scripts/X.ts` became `…/dist/X.js`). They reference nothing the
// artifact ships, so leaving them byte-identical to the source is both correct and the safe
// default; AC-260's carrier scan reaches them (硬规则 5b) and finds no `dist/*.js` reference in
// the untouched form.
const isFixture = (f) => f.includes(`${path.sep}checker-mutation-cases${path.sep}`);

/**
 * Every `.js` carrier under the invoker dirs, paired with any ACTIVE `${CLAUDE_PLUGIN_ROOT}` it
 * carries. Returns the scan count alongside the violations so "clean" and "nothing scanned" stay
 * distinguishable values rather than collapsing into one pass-shaped output (硬规则 3b).
 *
 * @returns {{scanned: number, violations: Array<{file: string, line: number, text: string}>}}
 */
export function scanJsCarrierAnchors(pluginRoot) {
  const violations = [];
  let scanned = 0;
  for (const dir of INVOKER_MD_DIRS) {
    const abs = path.join(pluginRoot, dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of walk(abs)) {
      if (!f.endsWith(".js")) continue;
      if (isFixture(f)) continue;
      scanned++;
      const text = fs.readFileSync(f, "utf8");
      text.split("\n").forEach((line, i) => {
        if (ACTIVE_ROOT_ANCHOR_RE.test(line)) violations.push({ file: f, line: i + 1, text: line.trim() });
      });
    }
  }
  return { scanned, violations };
}

/**
 * AC3 guard: no shipped `.js` carrier may hold an anchor a JS engine would EVALUATE.
 *
 * Fail-closed on BOTH outcomes, and they are different errors on purpose:
 *   - `scanned === 0` is NOT-EVALUATED, not "clean" — a predicate that reads "found nothing" as
 *     "passed" is the same shape as one that never ran (硬规则 3b). Nothing in the pipeline was
 *     looking at `.js` evaluation at all, which is why the anchor could be injected there unnoticed.
 *   - any violation is the defect itself: the file loads to a `ReferenceError` in the Workflow
 *     sandbox and no agent starts.
 *
 * @returns {number} how many `.js` carriers were actually inspected (for the caller to report).
 */
export function assertJsCarrierAnchorsInert(pluginRoot) {
  const { scanned, violations } = scanJsCarrierAnchors(pluginRoot);
  if (scanned === 0) {
    throw new Error(
      `js-carrier anchor gate NOT-EVALUATED: no .js carrier found under ${INVOKER_MD_DIRS.join("/")} in ${pluginRoot} — ` +
        `"nothing scanned" must not read as "nothing to fix" (硬规则 3b)`
    );
  }
  if (violations.length) {
    const head = violations.slice(0, 8).map((v) => `  ${path.relative(pluginRoot, v.file)}:${v.line}  ${v.text.slice(0, 120)}`);
    throw new Error(
      `js-carrier anchor gate FAILED: ${violations.length} \${CLAUDE_PLUGIN_ROOT} occurrence(s) in ${scanned} scanned .js carrier(s) — ` +
        `0.14.0 evaluated these as template substitutions and threw ReferenceError at load; 0.15.0+ folded them to inert text that ` +
        `an agent's shell expands to the EMPTY string (no CLAUDE_PLUGIN_ROOT in a plain session) ⇒ /scripts/dist/… at run time. ` +
        `Rewriters must emit the JS_PLUGIN_ROOT_BINDING form:\n${head.join("\n")}`
    );
  }
  return scanned;
}

/** Rewrite a staged plugin copy's invokers (markdown docs + shell wrappers) to the dist bundles. */
export function rewriteInvokers(pluginRoot) {
  const mdDirs = INVOKER_MD_DIRS;
  const shDirs = INVOKER_SH_DIRS;
  // Whether the staged root really carries a bundle — the build+strip ran before this, so a `.ts`
  // that survived is one the bundler never inlined (runner-static-gate.ts) and keeps its raw form.
  const bundleExists = (kind, name) => fs.existsSync(path.join(pluginRoot, kind, "dist", `${name}.js`));
  let filesTouched = 0;
  for (const dir of mdDirs) {
    for (const f of walk(path.join(pluginRoot, dir))) {
      // gap-delivery-laydown-dist-closure-gap: the shipped workflow FILES (plugin/workflows/*.js)
      // are invokers too — they reference plugin/scripts/X.ts in their string literals (e.g.
      // fan-in-execute.js runs `node --experimental-strip-types plugin/scripts/X.ts`). Without this
      // rewrite the packaged artifact's workflows point at raw .ts that package.sh DELETED, so the
      // installed `.claude/workflows/*.js` fail AND verify_referenced_landed's refs scan (which
      // covers workflows/*.js) names them referenced-not-landed.
      // ⛔ The `.js` half must go through rewriteJs, NOT rewriteMarkdown: the path/node rules are
      // safe on .js, but the ANCHOR they emit is not — `${…}` is a substitution to a JS engine
      // (gap-dist-rewrite-injects-live-interpolation-into-workflow-js). The extension picks the rule.
      if (!f.endsWith(".md") && !f.endsWith(".js")) continue;
      if (isFixture(f)) continue;
      const text = fs.readFileSync(f, "utf8");
      const out = f.endsWith(".js") ? rewriteJs(text, bundleExists) : rewriteMarkdown(text, bundleExists);
      if (out !== text) {
        fs.writeFileSync(f, out);
        filesTouched++;
      }
    }
  }
  for (const dir of shDirs) {
    for (const f of walk(path.join(pluginRoot, dir))) {
      if (!f.endsWith(".sh")) continue;
      if (isFixture(f)) continue;
      const isQuayInit = path.basename(f) === "quay-init.sh";
      const text = fs.readFileSync(f, "utf8");
      const out = rewriteShell(text, isQuayInit, bundleExists);
      if (out !== text) {
        fs.writeFileSync(f, out);
        filesTouched++;
      }
    }
  }
  // AC3 belt-and-braces: the rewrite above is what CREATES the `.js` anchors, so it is also the
  // last place that can refuse to hand a poisoned tree to the caller. Violations only — the
  // NOT-EVALUATED (zero-carrier) refusal belongs to assertJsCarrierAnchorsInert, which the publish
  // path calls on a root that always ships workflows/ (a synthetic tree with no carrier dir is a
  // legitimate caller of this function, not a silently-empty guard).
  const { violations } = scanJsCarrierAnchors(pluginRoot);
  if (violations.length) {
    const head = violations.slice(0, 8).map((v) => `  ${path.relative(pluginRoot, v.file)}:${v.line}  ${v.text.slice(0, 120)}`);
    throw new Error(
      `js-carrier anchor gate FAILED after rewrite: ${violations.length} active \${CLAUDE_PLUGIN_ROOT} occurrence(s) ` +
        `survived in the .js carriers (they would be evaluated as JS template substitutions):\n${head.join("\n")}`
    );
  }
  console.log(`build-plugin-dist: rewrote ${filesTouched} staged invokers to reference dist bundles`);
  return filesTouched;
}

// ── inlined entry-guard hijack: the hazard this bundler must not ship ──────────────────────────────
// gap-drivers-yml-interval-not-honored-for-routine-kinds. A module's "am I the process entry?" guard
// written as FILE identity (`realpath(argv[1]) === import.meta.url`, `fileURLToPath(import.meta.url)
// === process.argv[1]`, `` import.meta.url === `file://${process.argv[1]}` ``, …) is correct in the
// SOURCE layout but becomes TRUE FOR EVERY INLINED MODULE of a bundle — they all share the bundle's
// `import.meta.url`. esbuild emits imports BEFORE their importers, so the first such inlined guard
// wins and the bundle runs the WRONG tool's main.
//
// Measured 2026-09-13 on the shipped dist: `plugin/scripts/dist/{goal-driver,quality-gate-driver,
// meta-driver}.js` all executed `pool-quality-judge`'s main (an inlined library carrying a bare
// `isDirectEntry(import.meta)`), printing the pool judge's JSON and exiting 0 in <1s. The supervisor
// therefore respawned each routine driver every `--restart-delay` (5s) instead of letting its
// resident loop pace at `drivers.yml <kind>.interval_ms` — the declared interval had no effect on
// the observed cadence. The declared value was read correctly the whole time; the process that
// reads it never ran.
//
// The SAFE form is name identity: the guard compares the executed file's basename to a literal
// (`isDirectEntry(import.meta, undefined, "<name>")` or an explicit `basename(...) === "<name>"`
// clause), which holds for the entry alone in BOTH layouts. This scan is the gate that keeps the
// class from recurring: nothing that still hijacks can be packaged.
const GUARD_IDENTITY_RE = /import\.meta\.url|__filename/;
const GUARD_ARGV_RE = /process\.argv|__filename/;
const GUARD_SAFE_RE = /basename\(/; // + a literal comparison, checked below

/** Every top-level `if (<cond>)` condition in a module's SOURCE (top-level = column 0, balanced args). */
export function topLevelIfConditions(text) {
  const out = [];
  const re = /^if\s*\(/gm;
  let m;
  while ((m = re.exec(text)) !== null) {
    const start = text.indexOf("(", m.index);
    let depth = 0;
    let i = start;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === "(") depth++;
      else if (c === ")") {
        depth--;
        if (depth === 0) break;
      }
    }
    out.push(text.slice(start + 1, i));
  }
  return out;
}

/** Argument count of the FIRST `isDirectEntry(...)` call in a condition text; null when absent.
 *  A call with fewer than 3 arguments omits `expectedBase` — the file-identity fallback that made the
 *  guard true for every inlined module (the spelling is not visible in the condition text, which is
 *  exactly why the arity has to be measured rather than pattern-matched). */
function isDirectEntryArity(cond) {
  const m = /isDirectEntry\s*\(/.exec(cond);
  if (!m) return null;
  let depth = 0;
  let commas = 0;
  for (let j = cond.indexOf("(", m.index); j < cond.length; j++) {
    const c = cond[j];
    if (c === "(") depth++;
    else if (c === ")") { depth--; if (depth === 0) break; }
    else if (c === "," && depth === 1) commas++;
  }
  return commas + 1;
}

/**
 * Does this module import the SHARED `isDirectEntry` from gate-script-base? The arity rule binds the
 * shared helper only: a module that DEFINES its own isDirectEntry decides its own semantics, so
 * flagging a local definition by arity alone would be a false positive. The carve-out stays for that
 * future case — as of 2026-10-24 the corpus has none: the two real local definitions
 * (workflow-event-schema.mjs and precommit-guard.ts) were extracted into the shared helper (finding
 * `misc-isdirectentry`, routine `semantic-dedup-scan`).
 */
export function importsSharedEntryHelper(text) {
  return /import\s*\{[^}]*\bisDirectEntry\b[^}]*\}\s*from\s*["'][^"']*gate-script-base\.ts["']/.test(text);
}

/**
 * The ACTIVE (hijacking) entry guards a module carries: top-level `if` conditions that resolve "am I
 * the entry?" from FILE identity. Two spellings, BOTH measured on the real tree (2026-09-13):
 *   1. an explicit file-identity comparison (`import.meta.url` / `__filename` vs `process.argv[1]`);
 *   2. `isDirectEntry(import.meta)` with fewer than 3 arguments — its URL fallback lives INSIDE the
 *      helper, so the hazard is invisible in the call text and only the arity reveals it.
 * A condition that ALSO compares a basename to a literal is inert under bundling (belt-and-braces
 * form several checkers already use), and the 3-argument named form is inert by construction.
 * @param {string} file absolute path
 * @returns {{condition: string}[]}
 */
export function activeFileIdentityGuards(file) {
  const text = fs.readFileSync(file, "utf8");
  const usesSharedHelper = importsSharedEntryHelper(text);
  const active = [];
  for (const cond of topLevelIfConditions(text)) {
    const explicitFileIdentity =
      GUARD_IDENTITY_RE.test(cond) && GUARD_ARGV_RE.test(cond) &&
      !(GUARD_SAFE_RE.test(cond) && /===\s*["'][^"']*["']/.test(cond));
    const unNamedHelper = usesSharedHelper && isDirectEntryArity(cond) !== null && isDirectEntryArity(cond) < 3;
    if (!explicitFileIdentity && !unNamedHelper) continue;
    active.push({ condition: cond.replace(/\s+/g, " ").trim().slice(0, 120) });
  }
  return active;
}

const STATIC_IMPORT_RE = /(?:from|import)\s*\(?\s*["']([^"']+\.(?:ts|mjs|js))["']/g;

/** Resolve a static import specifier to a real file (relative, or Core `packages/quay/src/…`). */
function resolveStaticImport(spec, importer) {
  const pkgSrc = path.resolve(pkgDir, "src");
  const cands = [path.resolve(path.dirname(importer), spec)];
  const idx = spec.indexOf("packages/quay/src/");
  if (idx >= 0) cands.push(path.join(pkgSrc, spec.slice(idx + "packages/quay/src/".length)));
  return cands.find((c) => fs.existsSync(c)) ?? null;
}

/** Depth-first STATIC import closure of an entry (dynamic `import("…")` included by the same regex —
 *  conservative: a lazily-initialised inlined module still runs its top-level body on first access). */
export function staticImportClosure(entryAbs) {
  const seen = new Set();
  const order = [];
  const walk = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    order.push(f);
    for (const m of fs.readFileSync(f, "utf8").matchAll(STATIC_IMPORT_RE)) {
      const r = resolveStaticImport(m[1], f);
      if (r) walk(r);
    }
  };
  walk(entryAbs);
  return order;
}

/**
 * The hijack gate: entries whose bundle would run an INLINED module's main instead of their own.
 * @param {string} pluginRoot
 * @returns {{entry: string, module: string, condition: string}[]} empty = the shipped surface is safe
 */
export function findEntryGuardHijacks(pluginRoot = DEFAULT_PLUGIN_ROOT) {
  const { scripts, gateScripts } = deriveEntries(pluginRoot);
  const hijacks = [];
  for (const rel of [...scripts, ...gateScripts]) {
    const entry = path.resolve(pluginRoot, rel);
    if (!fs.existsSync(entry)) continue;
    for (const mod of staticImportClosure(entry)) {
      if (mod === entry) continue;
      for (const g of activeFileIdentityGuards(mod)) {
        hijacks.push({ entry: rel, module: path.relative(pluginRoot, mod), condition: g.condition });
      }
    }
  }
  return hijacks;
}

/** Directories under plugin/scripts that are NOT shipped source: build output, deps, fixtures that
 *  deliberately embed the anti-pattern (checker-mutation-cases), and vendored copies. */
const SURFACE_SKIP_DIRS = new Set(["dist", "node_modules", "test", "tests", "vendor", "archive", "checker-mutation-cases"]);
const SURFACE_SKIP_FILES = /\.test\./;

/**
 * The DEAD entry guards of the shipped scripts surface: any module that imports the SHARED helper and
 * calls it with fewer than 3 arguments. `expectedBase` became REQUIRED on 2026-09-13
 * (gap-drivers-yml-interval-not-honored-for-routine-kinds), so such a call can never be true: the
 * module's top-level main() never runs and the process exits 0 with NO output.
 *
 * This is the STANDALONE sibling of the inlined hijack above, and the more dangerous of the two: the
 * hijack at least makes a bundle run SOME main; an unnamed guard in a module that is never bundled
 * makes it run NO main at all, and a silent no-op is indistinguishable from a pass at every surface
 * (硬規則 3b). Measured 2026-09-13: `plugin/scripts/enum-surface-parity-check.ts` still carried the
 * bare form after the migration sweep — the checker was dead in the static gate while its own row
 * read green, and only its mutation case noticed (STAYED-GREEN).
 *
 * `findEntryGuardHijacks` structurally cannot see this: it walks each bundle entry's import closure,
 * and a standalone checker is not in any bundle's closure. Hence a whole-surface scan.
 * @param {string} pluginRoot
 * @returns {{module: string, condition: string}[]} empty = every guard on the shared helper is named
 */
export function findUnnamedEntryGuards(pluginRoot = DEFAULT_PLUGIN_ROOT) {
  const scriptsDir = path.join(pluginRoot, "scripts");
  const dead = [];
  // A MISSING directory is legitimately empty (synthetic roots in the tests have no scripts/ at all).
  // Any OTHER read failure means modules went unexamined — that is reported as NOT-EVALUATED, never
  // returned as an empty list, because an empty list is exactly what "every guard is named" looks
  // like: swallowing the error would trade a crash (fail-closed) for a silent pass (硬規則 3b).
  const unreadable = (target, e) => {
    if (e.code === "ENOENT" && target === scriptsDir) return; // no scripts/ at all — nothing to scan
    dead.push({ module: path.relative(pluginRoot, target), condition: `UNREADABLE (${e.code ?? "error"}) — NOT-EVALUATED` });
  };
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      unreadable(dir, e);
      return;
    }
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SURFACE_SKIP_DIRS.has(e.name)) walk(abs);
        continue;
      }
      if (!/\.(?:ts|mjs|js)$/.test(e.name) || SURFACE_SKIP_FILES.test(e.name)) continue;
      let text;
      try {
        text = fs.readFileSync(abs, "utf8"); // a dangling symlink lands here — report, never skip
      } catch (e) {
        unreadable(abs, e);
        continue;
      }
      if (!importsSharedEntryHelper(text)) continue;
      for (const cond of topLevelIfConditions(text)) {
        const arity = isDirectEntryArity(cond);
        if (arity === null || arity >= 3) continue;
        dead.push({ module: path.relative(pluginRoot, abs), condition: cond.replace(/\s+/g, " ").trim().slice(0, 120) });
      }
    }
  };
  walk(scriptsDir);
  return dead;
}

/** Build the plugin dist bundles for a plugin root. Returns the entry count. */
export async function buildPluginDist(pluginRoot = DEFAULT_PLUGIN_ROOT) {
  const { scripts, gateScripts } = deriveEntries(pluginRoot);
  const all = [...scripts, ...gateScripts];
  // FAIL-CLOSED before any bundling: a single active inlined guard silently redirects a bundle's
  // main to the wrong tool (see findEntryGuardHijacks) — that must never reach an artifact.
  const hijacks = findEntryGuardHijacks(pluginRoot);
  if (hijacks.length) {
    console.error(`build-plugin-dist: ${hijacks.length} inlined entry-guard hijack(s) — these modules ` +
      `would run their main() in a bundle that inlines them (use isDirectEntry(import.meta, undefined, "<name>") ` +
      `or add a basename()=== literal clause):`);
    for (const h of hijacks) console.error(`  ${h.entry}  <-  ${h.module}  ::  ${h.condition}`);
    throw new Error("inlined entry-guard hijack: refusing to build a bundle that runs the wrong main");
  }
  // Same fail-closed posture for the standalone sibling: an unnamed guard is dead code, and a dead
  // checker/gate reports exactly like a passing one.
  const unnamed = findUnnamedEntryGuards(pluginRoot);
  if (unnamed.length) {
    console.error(`build-plugin-dist: ${unnamed.length} unnamed entry guard(s) — expectedBase is REQUIRED, ` +
      `so these top-level blocks are DEAD (main() never runs; the process exits 0 with no output):`);
    for (const u of unnamed) console.error(`  ${u.module}  ::  ${u.condition}`);
    throw new Error('unnamed entry guard: refusing to build a surface whose guards can never fire ' +
      '(use isDirectEntry(import.meta, undefined, "<name>"))');
  }
  const built = await bundleEntries(pluginRoot, all);
  console.log(
    `build-plugin-dist: ${built.length} bundled entrypoints → ${path.join(pluginRoot, "scripts", "dist")} (+ gate-scripts/dist)`
  );
  // The discovery engine ships VERBATIM (it is pure `.mjs` by construction — discoveryEngineClosure
  // refuses anything else): the routines resolve it from `<pluginRoot>/docs/analysis/` at runtime, so
  // without this the three discovery routines are shipped but can never resolve off quay's own checkout.
  const engine = stageDiscoveryEngine(pluginRoot);
  if (engine !== null) {
    console.log(
      `build-plugin-dist: discovery engine staged → ${path.join(pluginRoot, ENGINE_COPY_DIR_REL)} ` +
        `(${engine.files} .mjs + ${engine.data} data file(s), verbatim)`
    );
  }
  return built.length;
}

// Run as a script. ⛔ Not `path.resolve(argv[1]) === fileURLToPath(import.meta.url)` — that is FALSE
// under any symlinked path component and the entry then exits 0 having done nothing (build-entry-guard.mjs).
const invokedAsScript = isInvokedAsScript(process.argv[1], import.meta.url);
if (invokedAsScript) {
  const args = process.argv.slice(2);
  const rewrite = args.includes("--rewrite");
  const verifyClosure = args.includes("--verify-closure");
  const verifyClosureDir = args.includes("--verify-closure-dir");
  const positional = args.filter((a) => !a.startsWith("--"));
  const pluginRoot = positional[0] ? path.resolve(positional[0]) : DEFAULT_PLUGIN_ROOT;
  if (!rewrite && !verifyClosure && !verifyClosureDir) {
    const boundedStatus = runBoundedBuild({ scriptPath: fileURLToPath(import.meta.url), args, rootDir: path.resolve(pkgDir, "../..") });
    if (boundedStatus !== null) process.exit(boundedStatus);
  }
  (async () => {
    if (rewrite) {
      await rewriteInvokers(pluginRoot);
      // The staged plugin ALWAYS ships workflows/, so zero scanned carriers here means the guard,
      // not the tree, is broken — refuse rather than report a clean publish (硬规则 3b).
      const scanned = assertJsCarrierAnchorsInert(pluginRoot);
      console.log(`build-plugin-dist: js-carrier anchor gate OK — ${scanned} .js carrier(s) inert`);
    } else if (verifyClosure) {
      const tarball = positional[1];
      if (!tarball) {
        console.error("build-plugin-dist --verify-closure requires <sourcePluginRoot> <tarball>");
        process.exit(2);
      }
      const listing = execFileSync("tar", ["tzf", path.resolve(tarball)], { encoding: "utf8" })
        .split("\n")
        .filter(Boolean);
      const { required, missing } = verifyDistClosure(pluginRoot, listing);
      if (missing.length) {
        console.error(
          `dist-closure gate FAILED: ${missing.length} referenced dist bundle(s) missing from ${path.resolve(tarball)}:`
        );
        for (const name of missing) console.error(`  - ${name}.js`);
        process.exit(1);
      }
      console.log(
        `dist-closure gate OK: ${required.length} referenced dist bundles all present in ${path.basename(path.resolve(tarball))}`
      );
    } else if (verifyClosureDir) {
      // AC-263: the marketplace channel's reading of the SAME closure rule. `pluginRoot` here is the
      // assembled publish tree (directory form); the optional second positional is the SOURCE plugin
      // root, whose raw `.ts` the derivation needs (the staged tree's were stripped).
      const sourcePluginRoot = positional[1] ? path.resolve(positional[1]) : undefined;
      const { required, missing } = verifyDistClosureDir(pluginRoot, sourcePluginRoot);
      if (missing.length) {
        console.error(
          `dist-closure gate FAILED: ${missing.length} referenced dist bundle(s) absent from the publish tree ${pluginRoot}:`
        );
        for (const name of missing) console.error(`  - ${name}.js`);
        process.exit(1);
      }
      console.log(
        `dist-closure gate OK (directory): ${required.length} referenced dist bundles all present in ${pluginRoot}`
      );
    } else {
      await buildPluginDist(pluginRoot);
    }
  })().catch((err) => {
    console.error("build-plugin-dist failed:", err);
    process.exit(1);
  });
}
