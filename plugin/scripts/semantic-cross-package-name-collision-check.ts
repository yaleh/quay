#!/usr/bin/env node
// @instrument "Which top-level exported name is declared by TWO SIBLING subpackages under
//   packages/quay/src/semantic/ — so one identifier binds to two different contracts depending on
//   which file a reader opened, with no compile error anywhere, because neither package imports the
//   other's copy?"
// plugin/scripts/semantic-cross-package-name-collision-check.ts
// (`.quay/routine-findings.jsonl` finding `cross-package-type-name-collisions-semantic-siblings`,
//  routine `architecture-analysis`, runId `architecture-analysis-1798815247515`; task
//  gap-routine-architecture-analysis-cross-package-type-name-collisions-semantic-sibl.)
//
// ── THE DEFECT THIS MAKES ASKABLE ──────────────────────────────────────────────────────────────
// `semantic/domain-history/` and `semantic/graph/` are SIBLINGS: two public surfaces of one package
// namespace, no barrel above them. Each exported the name `EvidenceRef` for a DIFFERENT contract
// (`{evidenceId, locator: EvidenceLocator, spans, observedAt}` vs `{kind, locator: string,
// excerptHash, …}`). Same for `LineageReplay` and `NormalizedQuery`, and `ValidationResult` was the
// same defect one declaration keyword away (`export type`, not `export interface`).
//
// Nothing failed, and nothing COULD fail: neither package imports the other's copy, so no type
// checker ever sees both in one scope. An `import type { EvidenceRef }` in a future file resolves by
// which package the author happened to open — a wrong binding that compiles, and only surfaces as a
// stranger's contract at runtime. That is why this is a checker and not a comment: a name collision
// between siblings is structurally invisible to the compiler.
//
// ── WHAT IS JUDGED (and what is deliberately NOT) ─────────────────────────────────────────────
// A "subpackage" = a direct subdirectory of `packages/quay/src/semantic/` (today: domain-history,
// graph). A "declaration" = a line beginning at column 0 with
//     export [declare] (interface|type|function|const|class|enum) <Name>
// i.e. a TOP-LEVEL EXPORT of that name (indented members are not top-level; `export type { A } from
// …` re-exports are not declarations and never match — the regex requires the identifier immediately
// after the keyword). The name set covered is the WHOLE exported namespace, not just interfaces: the
// finding named three interfaces, but `ValidationResult` was a fourth collision under `export type`,
// and judging only the keyword the finding happened to name would have left a sibling instance of
// the same defect green (硬规则 5b). ⛔ Non-exported top-level names are NOT judged: they cannot be
// imported, so they cannot bind to the wrong contract.
//
// The same name declared twice WITHIN one subpackage is a different defect (an in-package shadow /
// duplicate) and is reported in `withinSubpackage` as INFORMATION — it never changes the verdict.
//
// ── THE READING IS THREE-VALUED (硬规则 3b) ────────────────────────────────────────────────────
//   pass (exit 0)          — evaluated, and 0 names are declared by ≥2 subpackages.
//   fail (exit 1)          — evaluated, and ≥1 name is (each named with every site).
//   not-evaluated (exit 3) — the scan could not be taken: the semantic directory is missing, it has
//                            fewer than two subpackages (there is no sibling pair TO collide), or it
//                            contains 0 declarations. ⛔ A scanner that read nothing must NOT return
//                            the same value as a scanner that read everything and found nothing.
//
// The pass is additionally NON-VACUOUS: every `--check` run replays the predicate against a
// synthetic two-subpackage sample that MUST produce exactly the expected collision, and reports
// not-evaluated if it does not. A predicate that cannot fire is not evidence of a clean tree
// (硬规则 4) — the canary is what separates "checked, clean" from "checked nothing".
//
// Run:
//   node --experimental-strip-types plugin/scripts/semantic-cross-package-name-collision-check.ts \
//       [--check|--report] [--root <dir>] [--json]
//   --check   the gate form: pass/fail/not-evaluated + the self-canary (exit 0/1/3)
//   --report  (default) same scan, but the canary is not required — for human reading
//   --json    machine-readable single-line verdict

import fs from "node:fs";
import path from "node:path";
import { flagValue, emitVerdict, resolveRoot, isDirectEntrySafe } from "./gate-script-base.ts";
import { repoRoot } from "./repo-root.ts";

/** The subject surface, relative to the workspace root. */
export const SEMANTIC_DIR_REL = path.join("packages", "quay", "src", "semantic");

/**
 * A top-level exported declaration. Anchored at column 0 on purpose: a member inside an interface
 * body is indented, and `export type { A, B } from "./x"` fails the identifier requirement.
 */
const DECL_RE = /^export\s+(?:declare\s+)?(interface|type|function|const|class|enum)\s+([A-Za-z_$][\w$]*)/;

/** The canary's sample pair: identical name, two different contracts, one keyword each. */
export const CANARY_NAME = "CanaryCollision";
export const CANARY_SUBPACKAGE_A = "canary-a";
export const CANARY_SUBPACKAGE_B = "canary-b";

export interface Declaration {
  name: string;
  kind: string;
  /** 1-based line inside `file`. */
  line: number;
  file: string;
  subpackage: string;
}

export interface CollisionSite {
  subpackage: string;
  file: string;
  line: number;
  kind: string;
}

export interface Collision {
  name: string;
  /** One entry per subpackage that declares it (≥2 by definition). */
  sites: CollisionSite[];
}

export interface ScanReading {
  /** false ⇒ the reading could not be taken; `reason` names why. Never conflate with "0 found". */
  evaluated: boolean;
  reason: string | null;
  subpackages: string[];
  filesScanned: number;
  declarationsScanned: number;
  collisions: Collision[];
  /** Same name twice inside ONE subpackage — information only, never a verdict. */
  withinSubpackage: Array<{ name: string; subpackage: string; sites: CollisionSite[] }>;
}

/** Re-export so the canary and the tests share ONE predicate (never a second, drifting copy). */
export { DECL_RE };

/** Top-level exported declarations in ONE source text. Pure — no fs — so it can be replayed. */
export function declarationsOf(source: string, file: string, subpackage: string): Declaration[] {
  const out: Declaration[] = [];
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = DECL_RE.exec(lines[i]);
    if (!m) continue;
    out.push({ name: m[2], kind: m[1], line: i + 1, file, subpackage });
  }
  return out;
}

/**
 * Fold a flat declaration list into the two readings the verdict needs. Pure.
 * `collisions` = names declared by ≥2 DISTINCT subpackages; `withinSubpackage` = names declared
 * twice by ONE subpackage (a different defect, reported not judged).
 */
export function classify(decls: readonly Declaration[]): {
  collisions: Collision[];
  withinSubpackage: Array<{ name: string; subpackage: string; sites: CollisionSite[] }>;
} {
  const byName = new Map<string, Declaration[]>();
  for (const d of decls) {
    const arr = byName.get(d.name);
    if (arr) arr.push(d);
    else byName.set(d.name, [d]);
  }
  const collisions: Collision[] = [];
  const withinSubpackage: Array<{ name: string; subpackage: string; sites: CollisionSite[] }> = [];
  for (const [name, sites] of [...byName.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const byPkg = new Map<string, Declaration[]>();
    for (const s of sites) {
      const arr = byPkg.get(s.subpackage);
      if (arr) arr.push(s);
      else byPkg.set(s.subpackage, [s]);
    }
    if (byPkg.size >= 2) {
      collisions.push({
        name,
        sites: sites
          .map((s) => ({ subpackage: s.subpackage, file: s.file, line: s.line, kind: s.kind }))
          .sort((a, b) => a.subpackage.localeCompare(b.subpackage) || a.line - b.line),
      });
    }
    for (const [pkg, pkgSites] of byPkg) {
      if (pkgSites.length >= 2) {
        withinSubpackage.push({
          name,
          subpackage: pkg,
          sites: pkgSites.map((s) => ({ subpackage: s.subpackage, file: s.file, line: s.line, kind: s.kind })),
        });
      }
    }
  }
  return { collisions, withinSubpackage };
}

/** All `.ts` files under a directory, recursively (sorted for a stable reading). */
function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile() && ent.name.endsWith(".ts")) out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

/**
 * The reading for a workspace root. `evaluated:false` carries a NAMED reason — the three shapes of
 * "could not be taken" are kept apart so a caller can tell a missing subject from an empty one.
 */
export function scanCollisions(root: string): ScanReading {
  const semanticDir = path.join(root, SEMANTIC_DIR_REL);
  const base: ScanReading = {
    evaluated: false,
    reason: null,
    subpackages: [],
    filesScanned: 0,
    declarationsScanned: 0,
    collisions: [],
    withinSubpackage: [],
  };

  let subpackages: string[];
  try {
    subpackages = fs
      .readdirSync(semanticDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch (e) {
    return { ...base, reason: `semantic-directory-unreadable: ${semanticDir} (${(e as Error).message})` };
  }
  if (subpackages.length < 2) {
    return {
      ...base,
      subpackages,
      reason: `fewer-than-two-subpackages: ${semanticDir} has ${subpackages.length} subdirector${subpackages.length === 1 ? "y" : "ies"} — there is no sibling pair to collide`,
    };
  }

  const decls: Declaration[] = [];
  let filesScanned = 0;
  for (const pkg of subpackages) {
    let files: string[];
    try {
      files = listTsFiles(path.join(semanticDir, pkg));
    } catch (e) {
      return {
        ...base,
        subpackages,
        filesScanned,
        reason: `subpackage-unreadable: ${path.join(semanticDir, pkg)} (${(e as Error).message})`,
      };
    }
    for (const file of files) {
      let text: string;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch (e) {
        return {
          ...base,
          subpackages,
          filesScanned,
          reason: `source-unreadable: ${file} (${(e as Error).message})`,
        };
      }
      filesScanned++;
      decls.push(...declarationsOf(text, path.relative(root, file), pkg));
    }
  }

  const { collisions, withinSubpackage } = classify(decls);
  const reading: ScanReading = {
    evaluated: true,
    reason: null,
    subpackages,
    filesScanned,
    declarationsScanned: decls.length,
    collisions,
    withinSubpackage,
  };
  if (decls.length === 0) {
    // Reading everything and finding no declaration at all is an INSTRUMENT failure, not a clean
    // tree: it is what a moved directory / changed file extension looks like (硬规则 3b).
    return {
      ...reading,
      evaluated: false,
      reason: `zero-declarations: scanned ${filesScanned} .ts file(s) under ${subpackages.length} subpackage(s) and matched 0 top-level exports — the scanner read nothing to judge, so 'no collision' would be an assumption`,
    };
  }
  return reading;
}

/**
 * The known-true control (硬规则 2/4): the SAME predicate, on a sample that MUST collide. Returns
 * `{ ok, detail }` — `ok:false` means the instrument cannot fire, so a real "0 collisions" reading
 * from it is worthless and the caller must report not-evaluated instead of pass.
 */
export function canary(): { ok: boolean; detail: string } {
  const decls = [
    ...declarationsOf(
      `export interface ${CANARY_NAME} {\n  a: string;\n}\n`,
      `${CANARY_SUBPACKAGE_A}/sample.ts`,
      CANARY_SUBPACKAGE_A,
    ),
    ...declarationsOf(
      `export type ${CANARY_NAME} =\n  | { ok: true; b: number };\n`,
      `${CANARY_SUBPACKAGE_B}/sample.ts`,
      CANARY_SUBPACKAGE_B,
    ),
  ];
  const { collisions } = classify(decls);
  const hit = collisions.length === 1 && collisions[0].name === CANARY_NAME && collisions[0].sites.length === 2;
  return {
    ok: hit,
    detail: hit
      ? `predicate fires: '${CANARY_NAME}' reported once across ${CANARY_SUBPACKAGE_A}+${CANARY_SUBPACKAGE_B}`
      : `predicate did NOT fire on the known-true sample (got ${JSON.stringify(collisions)}) — a clean reading from this scanner would be vacuous`,
  };
}

export function formatReading(reading: ScanReading): string[] {
  const lines: string[] = [];
  if (!reading.evaluated) {
    lines.push(`NOT-EVALUATED: ${reading.reason}`);
    return lines;
  }
  lines.push(`surface: ${SEMANTIC_DIR_REL}/ (${reading.subpackages.length} subpackages: ${reading.subpackages.join(", ")})`);
  lines.push(`scanned: ${reading.filesScanned} file(s), ${reading.declarationsScanned} top-level export(s)`);
  if (reading.collisions.length === 0) {
    lines.push("colliding names: 0");
  } else {
    lines.push(`colliding names: ${reading.collisions.length}`);
    for (const c of reading.collisions) {
      lines.push(`  ${c.name}`);
      for (const s of c.sites) lines.push(`    ${s.subpackage}: ${s.file}:${s.line} (export ${s.kind})`);
    }
  }
  if (reading.withinSubpackage.length > 0) {
    lines.push(`within-subpackage repeats (informational, not judged): ${reading.withinSubpackage.length}`);
    for (const w of reading.withinSubpackage) {
      lines.push(`  ${w.name} in ${w.subpackage} ×${w.sites.length} (${w.sites.map((s) => `${s.file}:${s.line}`).join(", ")})`);
    }
  }
  return lines;
}

export function main(argv: readonly string[]): number {
  const json = argv.includes("--json");
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(
      "usage: semantic-cross-package-name-collision-check.ts [--check|--report] [--root <dir>] [--json]\n",
    );
    return 0;
  }
  const checkMode = argv.includes("--check");
  const root = resolveRoot(flagValue(argv, "--root") ?? undefined, repoRoot());
  const reading = scanCollisions(root);

  if (!json) for (const line of formatReading(reading)) process.stdout.write(`${line}\n`);

  if (!reading.evaluated) {
    return emitVerdict(
      { status: "not-evaluated", message: `collision check not evaluated — ${reading.reason}`, detail: { ...reading } },
      { json },
    );
  }

  if (checkMode) {
    const c = canary();
    if (!c.ok) {
      return emitVerdict(
        {
          status: "not-evaluated",
          message: `collision check not evaluated — self-canary failed: ${c.detail}`,
          detail: { ...reading, canary: c.detail },
        },
        { json },
      );
    }
  }

  if (reading.collisions.length > 0) {
    const names = reading.collisions.map((c) => c.name).join(", ");
    return emitVerdict(
      {
        status: "fail",
        message: `${reading.collisions.length} name(s) declared by two sibling semantic subpackages: ${names} — the same identifier binds to two different contracts depending on which package a reader opened (a rename on one side names its owner; a comment does not)`,
        detail: { ...reading },
      },
      { json },
    );
  }

  return emitVerdict(
    {
      status: "pass",
      message: `0 top-level exported names are declared by two sibling subpackages under ${SEMANTIC_DIR_REL}/ (${reading.filesScanned} file(s), ${reading.declarationsScanned} export(s) across ${reading.subpackages.join("+")})`,
      detail: { ...reading },
    },
    { json },
  );
}

if (isDirectEntrySafe("semantic-cross-package-name-collision-check")) {
  process.exit(main(process.argv.slice(2)));
}
