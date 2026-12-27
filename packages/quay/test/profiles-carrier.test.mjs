// @test-group product
// profiles-carrier.test.mjs — the SEAM pin for
// gap-routine-architecture-analysis-init-ts-profiles-carrier-seam-3543-lines.
//
// THE FINDING THIS ANSWERS (routine `architecture-analysis`, runId
// `architecture-analysis-1797767130334`): `packages/quay/src/init.ts` measured 3543 lines / 55 exports
// on HEAD 01dbb7147 — +578 (+19.5%) over the 2965/50 the 2026-11-02 DIR-133 disposition cut it to.
// Commit ad5902565 (GOAL-923 S5) had landed a SELF-CONTAINED YAML-carrier concern (the shipped
// `.quay/profiles.yml` template + the comment-preserving role-set upgrade) inside the centre, next to
// the three seams `init/` already held. The fix is the same shape as `init/carrier-env.ts`: move the
// concern VERBATIM into `init/profiles-carrier.ts` and keep `init.ts` as a re-export facade.
//
// WHY A TEST AND NOT JUST A MOVE. Two relocations (serve*, observation/) already closed a directory
// SCC and the 2026-11-02 attempt at THIS split was red-ed by a root back-edge. A one-time move is not
// the fix; a move that silently re-merges is. So this file makes the seam executable:
//
//   A1 the moved declarations live in `init/profiles-carrier.ts` (enumerated by NAME — a symbol that
//      drifts back is named, not merely counted);
//   A2 `init.ts` declares NONE of them (position: a line-start `export function|interface <name>`;
//      a comment or string mentioning one is not a declaration, 硬规则 2) and RE-EXPORTS every one of
//      them from the seam, so no consumer changes;
//   A3 the seam does not import `../init.ts` (the root back-edge that closes the `.` ↔ `init`
//      directory cycle `directory-cycle.test.mjs` fails on), and the atomic write it needs lives in
//      the leaf `init/atomic-write.ts` instead of being re-implemented;
//   A4 the centre stays under the 3200-line budget the disposition's AC2 names;
//   A5 the checker is TAKEABLE-FALSE: a moved function pasted back into a centre fixture reds, a
//      comment mentioning it does not, and a seam fixture importing `../init.ts` reds;
//   A6 a seam that cannot be read is INSTRUMENT FAILURE (`evaluated:false`), never "0 violations"
//      (硬规则 3b — the two readings are different facts and must not share an output shape).
//
// Run: node --test packages/quay/test/profiles-carrier.test.mjs
//      scripts/test.sh packages/quay/test/profiles-carrier.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");
const SRC_REL = "packages/quay/src";
const CENTER_REL = `${SRC_REL}/init.ts`;
const SEAM_REL = `${SRC_REL}/init/profiles-carrier.ts`;
const ATOMIC_REL = `${SRC_REL}/init/atomic-write.ts`;

/** The centre's 3200-line budget (the finding's AC2). */
export const CENTER_LINE_BUDGET = 3200;

/**
 * The ten symbols the task moves, with the declaration form each must carry.
 * `pub` = part of the package surface (must be `export`ed by the seam AND re-exported from the
 * centre); the four internals move too but stay private to the seam (the surface is unchanged).
 * ⛔ Enumerated, not counted (硬规则 3): a partial move is reported by name.
 */
export const MOVED_SYMBOLS = [
  { name: "profilesNamePrefix", kind: "function", pub: true },
  { name: "generateProfilesContent", kind: "function", pub: true },
  { name: "deriveProfilesProjectName", kind: "function", pub: true },
  { name: "isPlainMapping", kind: "function", pub: false },
  { name: "profilesUpgradeRefused", kind: "function", pub: false },
  { name: "insertAtEndOfTopLevelMapping", kind: "function", pub: false },
  { name: "renderIndentedMapping", kind: "function", pub: false },
  { name: "upgradeProfilesContent", kind: "function", pub: true },
  { name: "upgradeProfilesCarrier", kind: "function", pub: true },
  { name: "ProfilesUpgradeReading", kind: "interface", pub: true },
];

/**
 * Symbols whose BODY has since moved on to a KERNEL LEAF — a second home for the same question is
 * exactly what `kernel/plain-record.ts` exists to prevent (finding `asrecord-pair`, routine
 * `semantic-dedup-scan`). The seam now IMPORTS the one implementation under its old local name, so the
 * requirement is not dropped — it becomes "the seam reaches the kernel leaf by an import that binds
 * this name", still position-based and still reported BY NAME (`seam-missing:<sym>`).
 * ⛔ Enumerated, not a blanket "imports count as declarations": an ordinary symbol drifting into an
 * import would lose the executable pin this file exists to be.
 */
const ABSORBED_BY_KERNEL = new Map([["isPlainMapping", "packages/quay/src/kernel/plain-record.ts"]]);

/** Does `text` reach `name` through a line-start `import { … } from "<kernel leaf>"`? */
function importsNameFromKernel(text, name, kernelRepoRel) {
  const spec = path.posix.relative(path.posix.dirname(SEAM_REL), kernelRepoRel);
  const want = spec.startsWith(".") ? spec : `./${spec}`;
  const escaped = want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const m of text.matchAll(new RegExp(`^[ \\t]*import\\s*\\{([^}]*)\\}\\s*from\\s*["']${escaped}["']`, "gm"))) {
    const bound = m[1]
      .split(",")
      .map((entry) => entry.trim())
      .some((entry) => new RegExp(`(?:^|\\bas\\s+)${name}$`).test(entry));
    if (bound) return true;
  }
  return false;
}

/** Line-start declaration of `sym` — `export`ed exactly when the symbol is public. Position, never a substring hit. */
function declares(text, sym) {
  const prefix = sym.pub ? `^export ${sym.kind}` : `^(?:export )?${sym.kind}`;
  return new RegExp(`${prefix} ${sym.name}\\b`, "m").test(text);
}

/** Identifiers of the ONE `export { … } from "./init/profiles-carrier.ts"` façade block. */
function facadeSymbols(centerText) {
  const m = /^export \{([^}]*)\} from "\.\/init\/profiles-carrier\.ts";/m.exec(centerText);
  if (!m) return null;
  return m[1]
    .split(",")
    .map((s) => s.trim().replace(/^type /, ""))
    .filter((s) => s.length > 0);
}

/** Line-start import/export statements of `text`, as `{ spec }` records (position, not keyword). */
function lineStartSpecs(text) {
  const specs = [];
  for (const m of text.matchAll(/^[ \t]*(?:import|export)\b[^;\n]*?(?:from[ \t]+)?["']([^"']+)["']/gm)) {
    specs.push(m[1]);
  }
  // Brace forms whose specifier sits on a later line.
  for (const m of text.matchAll(/^[ \t]*(?:import|export)\b[\s\S]*?\} from ["']([^"']+)["'];/gm)) {
    if (!specs.includes(m[1])) specs.push(m[1]);
  }
  return specs.map((spec) => ({ spec }));
}

/**
 * Judge the seam over an ARBITRARY (center, seam) pair — the takeable-false surface.
 *
 * Returns `{ evaluated, centerLines, seamLines, violations: string[] }`. `evaluated:false` means the
 * seam could not be read at all — a distinct value, never folded into `violations: []` (硬规则 3b).
 */
export function auditSeam(centerText, seamText) {
  const out = {
    evaluated: false,
    centerLines: centerText === "" ? 0 : centerText.split("\n").length,
    seamLines: seamText === "" ? 0 : seamText.split("\n").length,
    violations: [],
  };
  if (seamText.trim() === "" || centerText.trim() === "") return out;

  for (const sym of MOVED_SYMBOLS) {
    const kernelHome = ABSORBED_BY_KERNEL.get(sym.name);
    if (kernelHome !== undefined) {
      // The body lives in the kernel leaf. Its absence there is INSTRUMENT FAILURE (a kernel leaf that
      // vanished must not read as "clean"), and the seam must still reach it by name.
      if (!fs.existsSync(path.join(REPO_ROOT, kernelHome))) out.violations.push(`kernel-leaf-missing:${kernelHome}`);
      else if (!importsNameFromKernel(seamText, sym.name, kernelHome)) out.violations.push(`seam-missing:${sym.name}`);
    } else if (!declares(seamText, sym)) {
      out.violations.push(`seam-missing:${sym.name}`);
    }
    if (declares(centerText, sym)) out.violations.push(`center-declares:${sym.name}`);
  }

  const facade = facadeSymbols(centerText);
  if (facade === null) {
    out.violations.push("center-missing-facade:export {…} from \"./init/profiles-carrier.ts\"");
  } else {
    for (const sym of MOVED_SYMBOLS) {
      if (sym.pub && !facade.includes(sym.name)) out.violations.push(`facade-missing:${sym.name}`);
      if (!sym.pub && facade.includes(sym.name)) out.violations.push(`facade-leaks-internal:${sym.name}`);
    }
  }

  if (lineStartSpecs(seamText).some((s) => s.spec === "../init.ts")) out.violations.push("seam-imports-center:../init.ts");
  if (/^export function writeFileAtomic\b/m.test(centerText)) out.violations.push("center-declares:writeFileAtomic");
  if (/^export function writeFileAtomic\b/m.test(seamText)) out.violations.push("seam-declares:writeFileAtomic");
  if (!lineStartSpecs(seamText).some((s) => s.spec === "./atomic-write.ts")) out.violations.push("seam-missing-atomic-write-import");

  out.evaluated = true;
  return out;
}

function read(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

// ── A1/A2/A3: the real tree carries the seam, the centre is a façade ─────────────────────────────

test("A1/A2/A3 — the real tree: ten symbols in init/profiles-carrier.ts, none declared in init.ts, all re-exported", () => {
  const center = read(CENTER_REL);
  const seam = read(SEAM_REL);
  const r = auditSeam(center, seam);
  assert.equal(r.evaluated, true, "the seam could not be read — instrument failure, not a clean tree");
  assert.deepEqual(r.violations, [], `seam violations:\n  ${r.violations.join("\n  ")}`);

  // A3 — the seam's atomic write is the leaf, and the leaf is the ONE implementation.
  const atomic = read(ATOMIC_REL);
  assert.match(atomic, /^export function writeFileAtomic\b/m, "init/atomic-write.ts no longer exports the atomic write");
  assert.match(
    fs.readFileSync(path.join(REPO_ROOT, CENTER_REL), "utf8"),
    /^import \{ writeFileAtomic \} from "\.\/init\/atomic-write\.ts";/m,
    "init.ts must IMPORT the atomic write from the leaf (a local copy is the re-merge this seam prevents)",
  );
});

test("A2 — the public surface is unchanged: every moved symbol still resolves from init.ts", async () => {
  const mod = await import(new URL("../src/init.ts", import.meta.url).href);
  const missing = MOVED_SYMBOLS.filter(({ name, kind, pub }) => pub && kind === "function" && typeof mod[name] !== "function").map((s) => s.name);
  assert.deepEqual(missing, [], `symbols no longer exported by init.ts: ${JSON.stringify(missing)}`);
  assert.equal(mod.profilesNamePrefix("my project"), "my-project", "the re-exported function is the real implementation");
  assert.equal(
    typeof mod.upgradeProfilesContent("profiles: {}\nroles: {}\n").state,
    "string",
    "upgradeProfilesContent is callable through the façade",
  );
});

test("A4 — init.ts stays under the 3200-line budget the disposition's AC2 names", () => {
  const center = read(CENTER_REL);
  const lines = center.split("\n").length;
  assert.ok(lines < CENTER_LINE_BUDGET, `init.ts is ${lines} lines — over the ${CENTER_LINE_BUDGET}-line budget`);
});

// ── A5: the checker can go RED (the negative control the task asks for) ──────────────────────────

test("A5 — pasting ONE moved function back into the centre REDS and NAMES it (the AC4 negative control)", () => {
  const center = read(CENTER_REL);
  const seam = read(SEAM_REL);
  const moved = seam.slice(seam.indexOf("/**\n * The project-name prefix carried by an EXISTING carrier"));
  assert.ok(moved.length > 0, "cannot locate the deriveProfilesProjectName block in the seam");
  const pastedBack = `${center}\n${moved}`;
  const r = auditSeam(pastedBack, seam);
  assert.equal(r.evaluated, true);
  assert.ok(
    r.violations.includes("center-declares:deriveProfilesProjectName"),
    `expected center-declares:deriveProfilesProjectName; got ${JSON.stringify(r.violations)}`,
  );
});

test("A5b — a COMMENT or STRING mentioning a moved declaration is not a declaration (position, 硬规则 2)", () => {
  const center = read(CENTER_REL);
  const seam = read(SEAM_REL);
  const mentioned = `${center}\n// export function upgradeProfilesContent(raw) {}\nconst doc = "export function upgradeProfilesCarrier(root) {}";\n`;
  const r = auditSeam(mentioned, seam);
  assert.equal(r.evaluated, true);
  assert.deepEqual(r.violations, [], `comment/string mentions must not count as declarations: ${JSON.stringify(r.violations)}`);
});

test("A5c — a seam fixture importing ../init.ts REDS (the root back-edge that red-ed the 2026-11-02 attempt)", () => {
  const center = read(CENTER_REL);
  const seam = read(SEAM_REL);
  const backEdge = `${seam}\nimport { classifyConfig } from "../init.ts";\n`;
  const r = auditSeam(center, backEdge);
  assert.equal(r.evaluated, true);
  assert.ok(r.violations.includes("seam-imports-center:../init.ts"), `expected the back-edge violation; got ${JSON.stringify(r.violations)}`);
});

test("A5d — dropping ONE symbol from the façade REDS and NAMES it", () => {
  const seam = read(SEAM_REL);
  const center = read(CENTER_REL);
  const withoutOne = center.replace(/\n  profilesNamePrefix,/, "\n");
  assert.notEqual(withoutOne, center, "the façade line `  profilesNamePrefix,` was not found — the fixture is stale");
  const r = auditSeam(withoutOne, seam);
  assert.equal(r.evaluated, true);
  assert.ok(r.violations.includes("facade-missing:profilesNamePrefix"), `expected facade-missing; got ${JSON.stringify(r.violations)}`);
});

// ── A6: "read nothing" ≠ "0 violations" ──────────────────────────────────────────────────────────

test("A6 — an EMPTY seam is instrument failure (evaluated:false), not a clean result", () => {
  const center = read(CENTER_REL);
  const r = auditSeam(center, "");
  assert.equal(r.evaluated, false, "a seam that reads nothing must not claim to have been verified");
  assert.deepEqual(r.violations, [], "the empty list is not the verdict — evaluated:false is");
});
