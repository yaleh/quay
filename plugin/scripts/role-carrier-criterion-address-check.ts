// role-carrier-criterion-address-check.ts — every ROLE-CARRIER goal criterion must bind the
// template's LIVE HOME (the facade re-export), not a path literal to where the template used to be.
//
// THE DEFECT IT PREVENTS (gap-ac1024-role-carrier-criterion-address-binding, AC-1024).
// AC-1013 read the template's OLD home as a string literal (`packages/quay/src/init.ts`); the seam
// extraction `69c3bb1e9` moved the template into `packages/quay/src/init/profiles-carrier.ts` and the
// criterion instantly turned red — `UNMET: role carrier/init generator missing
// packages/quay/src/init.ts:report-synthesizer` — while the capability was intact. AC-1024 replaced
// that path literal with the BEHAVIOR of `generateProfilesContent`, but the replacement still only
// lives in ONE criterion string: the next time the template moves, nothing standing says "that
// criterion's ADDRESS has gone stale" and AC-1013 just recurs. This checker is that standing
// reading, derived from the facade so no second home is pinned here.
//
// PREDICATE (positional, 硬规则 2). It reads the EXECUTABLE BLOCK of every `<root>/goals/*.md`
// record — the frontmatter `criterion` field — and never `origin`/`expect` prose (a document that
// TALKS about the template is not a criterion step). A criterion is ROLE-CARRIER by position when
// its block imports `generateProfilesContent` OR names BOTH role strings; on those blocks two
// judgments are made:
//   (a) ADDRESS BINDING — the import specifier a role-carrier criterion uses for
//       `generateProfilesContent` must resolve to the SAME module the facade re-exports that symbol
//       from. The live home is DERIVED from the facade alone (one place), so a re-anchored facade
//       reds an un-re-anchored criterion: `criterion address stale: <AC> imports <A> but the facade
//       re-exports <B>`.
//   (b) PATH LITERAL — a role-carrier criterion that reads `packages/quay/src/init.ts` as a path
//       literal (readFileSync / includes / grep …) WITHOUT going through the accessor is a stale
//       address by construction. A SUPERSEDED criterion is exempted EXPLICITLY and NAMED (AC-1013 is
//       the exemption, ⛔ not a silent skip — retiring/amending AC-1013 is a human decision).
//
// THREE VALUES, NEVER TWO (硬规则 3b). `goals/` unreadable, the facade unreadable, or the symbol's
// re-export target underivable ⇒ exit 2 NOT-EVALUATED, carrying its own CAUSE — never exit 0 with an
// empty violation list, which is at once indistinguishable from "everything is fine".
//
// Usage:
//   node --no-warnings --experimental-strip-types role-carrier-criterion-address-check.ts
//        [--root <dir>] [--json]
// Exit codes: 0 = evaluated, no violation; 1 = >=1 violation; 2 = usage error or NOT-EVALUATED.

import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { helpExit, isDirectEntry } from "./gate-script-base.ts";
import { notEvaluatedReport, type EmptiedCountsPolicy } from "./not-evaluated-report.ts";

const USAGE = `role-carrier-criterion-address-check — role-carrier goal criteria bind the template's LIVE HOME.

Usage:
  node --no-warnings --experimental-strip-types role-carrier-criterion-address-check.ts [--root <dir>] [--json]

Reads every <root>/goals/*.md record's CRITERION block (⛔ never origin/expect prose) and judges
role-carrier criteria by POSITION (imports the accessor, or names both role strings):
  (a) address binding — the accessor's import specifier must resolve to the module the
      packages/quay/src/init.ts facade re-exports it from (derived from the facade, one place);
  (b) path literal — reading packages/quay/src/init.ts by literal path without the accessor is a
      stale address. A criterion SUPERSEDED by another record is exempted and NAMED.

Exit codes:
  0  evaluated, no violation
  1  >=1 violation (named, with its record)
  2  usage error, or NOT-EVALUATED (goals/ or the facade unreadable, re-export target underivable)
`;

/** The public surface whose re-export is the live home of the template. Repo-relative, posix. */
export const FACADE_REL = "packages/quay/src/init.ts";
/** The directory a facade-relative specifier resolves against. */
export const FACADE_DIR_REL = "packages/quay/src";
/** The ONE accessor symbol a role-carrier criterion must import (never grep the carrier). */
export const ACCESSOR_SYMBOL = "generateProfilesContent";
/** The two batch-job role strings that identify a role-carrier criterion by position. */
export const ROLE_NAMES = ["semantic-extractor", "report-synthesizer"] as const;
/** The template's OLD home — reading it as a path literal is the defect AC-1024 replaces. */
export const INIT_ENTRY_LITERAL = "packages/quay/src/init.ts";

/** `packages/quay/src/init.ts` bounded so `.../init.ts.bak` and `.../init/profiles-carrier.ts` do not
 *  match: the token is the whole path, not a prefix of a longer one. */
const INIT_ENTRY_LITERAL_RE = /packages\/quay\/src\/init\.ts(?![A-Za-z0-9_.-])/;

export interface GoalRecord {
  id: string;
  file: string;
  criterion: string;
  supersedes: string[];
}

export interface UnreadableRecord {
  file: string;
  reason: string;
}

export interface ScanResult {
  records: GoalRecord[];
  unreadable: UnreadableRecord[];
}

export interface Violation {
  id: string;
  file: string;
  kind: "address-stale" | "path-literal";
  detail: string;
}

export interface Exemption {
  id: string;
  file: string;
  kind: "address-stale" | "path-literal";
  supersededBy: string[];
  detail: string;
}

export interface RoleCarrierReading {
  id: string;
  file: string;
  /** The import specifier(s) the block uses for the accessor symbol, as written. */
  accessorSpecifiers: string[];
  /** TRUE ⇔ the block reads the old home as a path literal. */
  readsInitEntryLiteral: boolean;
}

export interface Report {
  evaluated: boolean;
  /** Set exactly when `evaluated:false`. The canonical bone key is `reason` (not-evaluated-report.ts);
   *  the old `cause` spelling is drift — see notEvaluated() below. */
  reason?: string;
  /** Declared null-vs-zero policy (not-evaluated-report.ts); present exactly when `evaluated:false`. */
  countsPolicy?: EmptiedCountsPolicy;
  root: string;
  goalsDir: string;
  facade: string;
  /** The facade's re-export specifier for the accessor (as written), when derivable. */
  liveHomeSpecifier: string | null;
  /** Its repo-relative resolved form. */
  liveHome: string | null;
  criteriaRead: number;
  roleCarrier: RoleCarrierReading[];
  violations: Violation[];
  exempt: Exemption[];
}

/** Every top-level `import … from "<spec>"` clause and its specifier, in source order. */
function staticImports(text: string): { clause: string; spec: string }[] {
  const out: { clause: string; spec: string }[] = [];
  const re = /import\s+([\s\S]*?)\s+from\s*(["'])([^"']+)\2/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) out.push({ clause: m[1], spec: m[3] });
  return out;
}

/** TRUE ⇔ this record's criterion is ROLE-CARRIER by position: it imports the accessor, or it names
 *  BOTH role strings (union — a criterion can name the roles without a structured import). */
export function isRoleCarrierCriterion(criterion: unknown): boolean {
  if (typeof criterion !== "string" || criterion.length === 0) return false;
  if (accessorImportSpecifiers(criterion).length > 0) return true;
  return ROLE_NAMES.every((r) => criterion.includes(r));
}

/** The import specifiers a criterion block uses for `generateProfilesContent`. Only IMPORT positions
 *  are read (⛔ a bare call through a variable is not an address binding to judge here). */
export function accessorImportSpecifiers(criterion: string): string[] {
  const specs: string[] = [];
  for (const { clause, spec } of staticImports(criterion)) {
    if (new RegExp(`\\b${ACCESSOR_SYMBOL}\\b`).test(clause)) specs.push(spec);
  }
  if (specs.length > 0) return specs;
  // Dynamic `await import("<spec>")` used to pull the accessor: the symbol appears in the block and
  // exactly this import position supplies the module — judged only when the symbol is also present.
  if (new RegExp(`\\b${ACCESSOR_SYMBOL}\\b`).test(criterion)) {
    const dyn = /import\s*\(\s*(["'])([^"']+)\1\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = dyn.exec(criterion)) !== null) specs.push(m[2]);
  }
  return specs;
}

/** TRUE ⇔ the criterion block reads the template's old home by path literal (rather than importing
 *  the accessor). Positional: only the bounded path token counts. */
export function readsInitEntryLiteral(criterion: unknown): boolean {
  return typeof criterion === "string" && INIT_ENTRY_LITERAL_RE.test(criterion);
}

/** Resolve a specifier written inside a criterion (the criterion runs with cwd = repo root) to a
 *  repo-relative posix path. Non-relative specifiers are returned unchanged (they name a package,
 *  not a file address). */
export function resolveCriterionSpecifier(spec: string): string {
  if (spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("/")) {
    return path.posix.normalize(spec.replace(/^\/+/, ""));
  }
  return spec;
}

/** Render a repo-relative path the way the facade writes its own specifiers (`./init/x.ts`), so the
 *  two addresses in a stale-address message are directly comparable. */
export function facadeRelative(repoRel: string): string {
  const prefix = `${FACADE_DIR_REL}/`;
  return repoRel.startsWith(prefix) ? `./${repoRel.slice(prefix.length)}` : repoRel;
}

/** The specifier the facade RE-EXPORTS the accessor from, or null when it cannot be derived.
 *  `null` is the NOT-EVALUATED input — it must never be read as "the criterion is fine". */
export function readFacadeAccessorTarget(facadeText: string): string | null {
  const reexport = /export\s*(?:type\s+)?\{([\s\S]*?)\}\s*from\s*(["'])([^"']+)\2/g;
  for (const m of reexec(reexport, facadeText)) {
    if (new RegExp(`\\b${ACCESSOR_SYMBOL}\\b`).test(m[1])) return m[3];
  }
  // The facade may DECLARE the accessor itself (no seam) — then the facade is the live home.
  if (new RegExp(`export\\s+(?:async\\s+)?function\\s+${ACCESSOR_SYMBOL}\\b`).test(facadeText)) {
    return "./init.ts";
  }
  return null;
}

/** `re.exec` in a loop without the `lastIndex` footgun (each call owns a fresh wanted match). */
function* reexec(re: RegExp, text: string): Generator<RegExpExecArray> {
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) yield m;
}

/** Every goal record under `<root>/goals`. Frontmatter that cannot be read is REPORTED, never
 *  silently skipped (硬规则 3b: "could not read this record" must not look like "this record is
 *  clean"). */
export function scanGoalDir(goalDir: string): ScanResult {
  const records: GoalRecord[] = [];
  const unreadable: UnreadableRecord[] = [];
  for (const name of fs.readdirSync(goalDir).sort()) {
    if (!name.endsWith(".md")) continue;
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(goalDir, name), "utf8");
    } catch (e) {
      unreadable.push({ file: name, reason: `unreadable: ${(e as Error).message}` });
      continue;
    }
    const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw);
    if (!fm) {
      unreadable.push({ file: name, reason: "no YAML frontmatter — cannot evaluate" });
      continue;
    }
    let doc: unknown;
    try {
      doc = parseYaml(fm[1]);
    } catch (e) {
      unreadable.push({ file: name, reason: `frontmatter unparsable: ${(e as Error).message}` });
      continue;
    }
    if (doc === null || typeof doc !== "object") {
      unreadable.push({ file: name, reason: "frontmatter is not a mapping" });
      continue;
    }
    const rec = doc as { id?: unknown; criterion?: unknown; supersedes?: unknown };
    const criterion = typeof rec.criterion === "string" ? rec.criterion : "";
    const supersedes = Array.isArray(rec.supersedes)
      ? rec.supersedes.filter((x): x is string => typeof x === "string")
      : typeof rec.supersedes === "string"
        ? [rec.supersedes]
        : [];
    records.push({
      id: String(rec.id ?? name.replace(/\.md$/, "")),
      file: name,
      criterion,
      supersedes,
    });
  }
  return { records, unreadable };
}

/** A NOT-EVALUATED report: its own value, carrying a cause, ⛔ never an empty pass (硬规则 3b).
 *
 *  ⚠️ DRIFT FIXED (task gap-routine-semantic-dedup-scan-not-evaluated-envelope-nine): this report used
 *  to carry the cause under `cause:` while the six sibling reports carry it under `reason:` — so a
 *  reader keyed on the canonical key read `undefined` here and the NOT-EVALUATED state silently
 *  degraded into "no reason given". The key is now the shared bone from not-evaluated-report.ts, and
 *  the "NOT-EVALUATED:" prefix moved out of the value (the envelope's `evaluated:false` already says
 *  it; the prefix stays only in the stderr line that has no envelope to carry it). */
function notEvaluated(root: string, goalsDir: string, reason: string): Report {
  // "zero" policy, DECLARED: `goals/` was never read, so no criterion was read — 0 here means "the
  // carrier was not judged", which `evaluated:false` + `reason` keep from reading as "nothing stale".
  return notEvaluatedReport(reason, "zero", {
    root,
    goalsDir,
    facade: path.join(root, FACADE_REL),
    liveHomeSpecifier: null,
    liveHome: null,
    criteriaRead: 0,
    roleCarrier: [],
    violations: [],
    exempt: [],
  });
}

/** The whole judgment. `--root` is the workspace root that owns `goals/` and `packages/`. */
export function evaluate(root: string): Report {
  const goalsDir = path.join(root, "goals");
  let stat: fs.Stats;
  try {
    stat = fs.statSync(goalsDir);
  } catch {
    return notEvaluated(root, goalsDir, `goals-dir-absent — ${goalsDir} is not readable, so "no role-carrier criterion is stale" cannot be evaluated here`);
  }
  if (!stat.isDirectory()) {
    return notEvaluated(root, goalsDir, `goals-dir-absent — ${goalsDir} is not a directory`);
  }

  let scanned: ScanResult;
  try {
    scanned = scanGoalDir(goalsDir);
  } catch (e) {
    return notEvaluated(root, goalsDir, `goals-dir-unreadable — ${(e as Error).message}`);
  }
  if (scanned.unreadable.length > 0) {
    const named = scanned.unreadable.map((u) => `${u.file} (${u.reason})`).join("; ");
    return notEvaluated(root, goalsDir, `record-unreadable — ${named}`);
  }

  const facadePath = path.join(root, FACADE_REL);
  let facadeText: string;
  try {
    facadeText = fs.readFileSync(facadePath, "utf8");
  } catch (e) {
    return notEvaluated(root, goalsDir, `facade-unreadable — ${facadePath}: ${(e as Error).message}`);
  }
  const liveHomeSpecifier = readFacadeAccessorTarget(facadeText);
  if (liveHomeSpecifier === null) {
    // The binding is UNDERIVABLE, not "the criterion is clean": a facade that no longer re-exports
    // (or declares) the accessor is exactly the move this checker exists to notice.
    return notEvaluated(
      root,
      goalsDir,
      `facade-accessor-target-underivable — ${FACADE_REL} no longer re-exports/declares ${ACCESSOR_SYMBOL}, so the live home cannot be derived`,
    );
  }
  const liveHome = path.posix.normalize(path.posix.join(FACADE_DIR_REL, liveHomeSpecifier));

  // Supersede relations: an id named in ANY record's `supersedes` is exempt from the judgment (the
  // retirement/amendment of a superseded criterion is a HUMAN decision — this checker only names it).
  const supersededBy = new Map<string, string[]>();
  for (const r of scanned.records) {
    for (const target of r.supersedes) {
      const list = supersededBy.get(target) ?? [];
      if (!list.includes(r.id)) list.push(r.id);
      supersededBy.set(target, list);
    }
  }

  const roleCarrier: RoleCarrierReading[] = [];
  const violations: Violation[] = [];
  const exempt: Exemption[] = [];

  for (const record of scanned.records) {
    if (!isRoleCarrierCriterion(record.criterion)) continue;
    const accessorSpecifiers = accessorImportSpecifiers(record.criterion);
    const readsLiteral = readsInitEntryLiteral(record.criterion);
    roleCarrier.push({
      id: record.id,
      file: record.file,
      accessorSpecifiers,
      readsInitEntryLiteral: readsLiteral,
    });

    const candidates: Violation[] = [];
    // (b) path literal to the old home, without the accessor.
    if (readsLiteral && accessorSpecifiers.length === 0) {
      candidates.push({
        id: record.id,
        file: record.file,
        kind: "path-literal",
        detail: `${record.id} reads ${INIT_ENTRY_LITERAL} as a path literal instead of importing ${ACCESSOR_SYMBOL} from the facade`,
      });
    }
    // (a) address binding: every accessor import must resolve to the facade's live home.
    for (const spec of accessorSpecifiers) {
      const resolved = resolveCriterionSpecifier(spec);
      if (resolved === liveHome) continue;
      candidates.push({
        id: record.id,
        file: record.file,
        kind: "address-stale",
        detail: `criterion address stale: ${record.id} imports ${facadeRelative(resolved)} but the facade re-exports ${facadeRelative(liveHome)}`,
      });
    }

    const by = supersededBy.get(record.id) ?? [];
    for (const c of candidates) {
      if (by.length > 0) exempt.push({ ...c, supersededBy: by, detail: `${c.detail} (superseded by ${by.join(", ")})` });
      else violations.push(c);
    }
  }

  const sortKey = (a: { id: string; kind: string }) => `${a.id}\u0000${a.kind}`;
  violations.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  exempt.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  roleCarrier.sort((a, b) => a.id.localeCompare(b.id));

  return {
    evaluated: true,
    root,
    goalsDir,
    facade: facadePath,
    liveHomeSpecifier,
    liveHome,
    criteriaRead: scanned.records.length,
    roleCarrier,
    violations,
    exempt,
  };
}

function main(argv: readonly string[]): number {
  // The `-check.ts` help contract, evaluated BEFORE any work: usage + exit 0, no side effect.
  if (argv.includes("--help") || argv.includes("-h")) helpExit(USAGE);

  let root = process.cwd();
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--root") {
      const v = argv[i + 1];
      if (!v) {
        process.stderr.write("role-carrier-criterion-address-check: --root requires a directory\n");
        return 2;
      }
      root = path.resolve(v);
      i++;
    } else {
      process.stderr.write(`role-carrier-criterion-address-check: unknown argument ${arg}\n`);
      return 2;
    }
  }

  const report = evaluate(root);

  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (!report.evaluated) {
    // The envelope's key is the canonical `reason` (see notEvaluated above) — ⛔ not `cause`.
    process.stderr.write(`role-carrier-criterion-address-check: NOT-EVALUATED: ${report.reason}\n`);
  } else if (report.violations.length === 0) {
    const exemptNote = report.exempt.length
      ? `; ${report.exempt.length} exempt: ${report.exempt.map((e) => e.id).join(", ")}`
      : "";
    process.stdout.write(
      `role-carrier-criterion-address-check: evaluated ${report.criteriaRead} goal record(s), ${report.roleCarrier.length} role-carrier criterion(s); 0 violation(s)${exemptNote}\n`,
    );
  } else {
    process.stderr.write(
      `role-carrier-criterion-address-check: ${report.violations.length} role-carrier criterion violation(s) — the template's live home is ${report.liveHome} (derived from ${FACADE_REL}):\n`,
    );
    for (const v of report.violations) process.stderr.write(`  ${v.detail}  (${v.file})\n`);
  }

  if (!report.evaluated) return 2;
  return report.violations.length === 0 ? 0 : 1;
}

if (isDirectEntry(import.meta, undefined, "role-carrier-criterion-address-check")) {
  process.exit(main(process.argv.slice(2)));
}
