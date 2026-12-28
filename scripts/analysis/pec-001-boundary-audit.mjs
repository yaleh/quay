#!/usr/bin/env node
// pec-001-boundary-audit.mjs — PEC-001: the EXECUTABLE boundary audit between Quay and
// ClaudeCodeUI for semantic extraction / full-history reporting / task-history visuals.
//
// ── WHAT THIS FILE ANSWERS, AND WHY IT IS A CHECKER AND NOT A DOCUMENT ─────────────────────────
// The audit's value is entirely in its CLAIMS BEING RE-READABLE. A prose matrix that nothing
// re-reads rots the day after it is written (ADR-004: prose gets paraphrased away). So the audit
// lives in `docs/analysis/pec-001-boundary-audit.json` as CLAIMS, and this file re-reads the REAL
// production carriers of BOTH repositories and compares:
//
//   · every `sources[]` entry is re-read from disk. For `yaml-frontmatter` readers the claimed
//     fields (`status`, `id`, …) are compared to what the file actually says TODAY; for
//     `source-symbol` readers each named symbol must occur in the file's CODE (comments are
//     stripped first — 硬规则 2: a mention in a comment is not a hit).
//   · every `ownership[]` / `capabilities[]` claim names a carrier that must exist and, when it
//     names a `contains`, that text must be in the carrier's code.
//   · the `frozenAt` section is not trusted: this checker DERIVES it from
//     `serve/report-ui.ts` (`timeBasis: "report.frozenAt"` + `perItemTimestamps: false` in code)
//     and from `report-map-reduce.ts` (no time-typed property on ReportTaskRow / ReportSectionRow /
//     ReportItem), then compares those derivations against the JSON's claims.
//   · THSR-001..011 completeness is checked in BOTH directions: every id the JSON claims must be
//     re-readable, AND every `tasks/THSR-*.md` on disk must be claimed. A new THSR task appearing
//     therefore turns this audit `fail` (stale audit), rather than silently staying green.
//
// ── THE FOUR-STATE DISCIPLINE (硬规则 3 / 3b) ──────────────────────────────────────────────────
// Per-arm state is `pass` | `fail` | `not-evaluated`. A repository root that cannot be read, or a
// source file that cannot be opened, is `not-evaluated` (exit 3) — NEVER a pass, and never rendered
// as "does not exist" (硬规则 5: a search that could not run is not a search that found nothing).
// Overall: any fail ⇒ 1; else any not-evaluated ⇒ 3; else 0.
//
// ── CARRIERS, NOT PATHS (gap-meta-resolvesourcepath, 2026-12-28) ────────────────────────────────
// A declared `path` is still tried FIRST and exactly. Only when that path is gone is the carrier
// looked up by its BASENAME, and it is accepted only when EXACTLY ONE file in that repository
// carries it: zero matches stay `fail` (a carrier that exists nowhere must still be falsifiable),
// two or more stay `fail` (ambiguous ≠ resolved), and a listing that could not finish is
// `not-evaluated` — never a pass and never "absent" (硬规则 5).
// Why widen at all: these arms claim a CARRIER — a file's identity, not its location — and most of
// the pinned carriers live in the ClaudeCodeUI checkout, which Quay does not own. A pure
// existsSync pin let a rename over there refute a Quay goal AC (AC-1088 arm
// `divergences[1].verdict = "fail"` at 2026-12-28T07:42:17Z, file moved to
// `src/modules/quay/task-history/`). Every non-exact resolution is therefore REPORTED
// (`relocated=<n>` + a reading line naming both paths) instead of being silently absorbed.
//
// ── WHY A GREEN FROM THIS FILE IS NOT VACUOUS (硬规则 4 推论三 / 硬规则 2 的"零计数"半边) ───────
// `--check` also runs `self-bite`: eight in-memory MUTATIONS of the audit (flip a THSR status,
// drop a THSR source, invert the frozenAt claim, move Fast Track UI ownership to quay, point a
// capability or a source at a carrier that exists nowhere, shrink mustNotRebuild below the floor,
// erase a source's doesNotCover) must EACH turn the audit red. If a mutation does not bite, the
// corresponding predicate is decoration and the whole run fails with
// `negative-control-arm-not-biting`. That is the dry-run of each predicate against a known-bad
// sample, performed on every green.
//
// ── CLI ────────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/pec-001-boundary-audit.mjs            human-readable verdict + readings
//   node scripts/analysis/pec-001-boundary-audit.mjs --check    the same, exit 0/1/3 (the AC arm)
//   node scripts/analysis/pec-001-boundary-audit.mjs --json     one machine-readable document
//   node scripts/analysis/pec-001-boundary-audit.mjs --negative-control
//                                                               only run the mutations; exit 0 iff
//                                                               every one of them turns it red
//   --audit <path>   override the audit document (default docs/analysis/pec-001-boundary-audit.json)
//   --ccui-root <p>  override the ClaudeCodeUI checkout (default $CLAUDECODEUI_ROOT or the
//                    audit's `repositories[]` entry) — for a host without that checkout the
//                    ccui sources report NOT-EVALUATED, never absent
//
// Exit codes: 0 = evaluated & all arms pass; 1 = a claim drifted / a carrier is missing;
//             3 = NOT-EVALUATED (a repository root or an audit document could not be read).

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const DEFAULT_AUDIT = "docs/analysis/pec-001-boundary-audit.json";

const STATE = Object.freeze({ PASS: "pass", FAIL: "fail", NOT_EVALUATED: "not-evaluated" });
const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".sh"]);

// ── source text helpers ───────────────────────────────────────────────────────────────────────

/**
 * Remove `//` and `/* *\/` comments from code while respecting string/template literals.
 *
 * 硬规则 2: this audit must judge by POSITION (real code), not by keyword. Every one of the
 * `frozenAt` facts would otherwise match its own explanatory comment — `report-ui.ts:29` says
 * `timeBasis: "report.frozenAt"` in prose and `:96` says it in code; only the second is evidence.
 * Comments are replaced by spaces (newlines preserved) so line numbers stay usable in a report.
 */
export function stripComments(text) {
  let out = "";
  let i = 0;
  const n = text.length;
  let quote = null; // ' | " | `
  while (i < n) {
    const ch = text[i];
    const next = text[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < n && text[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) {
        out += text[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < n) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/** Top-level `key: value` pairs of a markdown YAML frontmatter block. Indented lines are ignored
 *  (they belong to nested structures). Returns `null` when the file carries no frontmatter. */
export function parseFrontmatter(text) {
  if (!text.startsWith("---")) return null;
  const end = text.indexOf("\n---", 3);
  if (end < 0) return null;
  const block = text.slice(3, end).split("\n");
  const fields = {};
  for (const line of block) {
    if (!line || /^\s/.test(line)) continue;
    const match = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    fields[match[1]] = value;
  }
  return fields;
}

function readText(absPath) {
  try {
    return { ok: true, text: fs.readFileSync(absPath, "utf8") };
  } catch (error) {
    return { ok: false, reason: `unreadable: ${error.message}` };
  }
}

/** The text a `contains` probe searches: code files are comment-stripped, markdown is raw. */
function probeText(absPath, text) {
  return CODE_EXTENSIONS.has(path.extname(absPath)) ? stripComments(text) : text;
}

// ── repository resolution ────────────────────────────────────────────────────────────────────

function resolveRepos(audit, options) {
  const env = options.env ?? process.env;
  const roots = new Map();
  for (const repo of audit.repositories ?? []) {
    if (repo.resolve === "repo-root-of-this-script") {
      roots.set(repo.id, { ok: true, root: options.repoRoot ?? REPO_ROOT });
      continue;
    }
    const override =
      (repo.id === "claudecodeui" && options.ccuiRoot) ||
      (repo.rootEnv ? env[repo.rootEnv] : undefined) ||
      repo.root;
    if (!override) {
      roots.set(repo.id, { ok: false, reason: `no root for repo '${repo.id}'` });
      continue;
    }
    const root = path.isAbsolute(override) ? override : path.resolve(options.repoRoot ?? REPO_ROOT, override);
    if (!fs.existsSync(root)) {
      roots.set(repo.id, { ok: false, reason: `repository root not found: ${root}` });
      continue;
    }
    roots.set(repo.id, { ok: true, root });
  }
  return roots;
}

/** Directories the bounded fallback walk refuses to descend into. The walk only runs when git is
 *  unavailable or the root is not a checkout, so these are cost guards, not policy: they hold build
 *  output and vendored dependencies, and a claim about a carrier in there is a claim about an
 *  artefact, not a source file. */
const WALK_PRUNE = new Set([".git", "node_modules", "dist", "build", "coverage", ".next", ".cache", ".turbo", "out", "target"]);
const WALK_FILE_CAP = 250_000;
/** One file listing per repository root, shared by every arm (and every self-bite mutation) of a
 *  run: the tree does not change while the audit is being taken. */
const FILE_LIST_CACHE = new Map();

function listRepoFiles(root) {
  const cached = FILE_LIST_CACHE.get(root);
  if (cached) return cached;
  const listing = listRepoFilesUncached(root);
  FILE_LIST_CACHE.set(root, listing);
  return listing;
}

/**
 * Every file under `root`, relative and `/`-separated — or `ok:false` when the listing could not be
 * completed. An incomplete listing must NOT be read as "the file is not there" (硬规则 5): the
 * caller turns `ok:false` into `not-evaluated`.
 *
 * `git ls-files -co --exclude-standard` (tracked + untracked-but-not-ignored) is preferred: it is
 * exact, respects `.gitignore`, and costs milliseconds on a 9k-file checkout. The bounded walk is
 * the fallback for a root that is not a git checkout.
 */
function listRepoFilesUncached(root) {
  const git = spawnSync("git", ["-C", root, "ls-files", "-z", "-co", "--exclude-standard"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (!git.error && git.status === 0 && typeof git.stdout === "string") {
    return { ok: true, via: "git-ls-files", files: git.stdout.split("\0").filter(Boolean) };
  }
  const files = [];
  const unreadable = [];
  const stack = [""];
  while (stack.length > 0) {
    const rel = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(rel ? path.resolve(root, rel) : root, { withFileTypes: true });
    } catch (error) {
      unreadable.push(`${rel || "."}: ${error.code ?? error.message}`);
      continue;
    }
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!WALK_PRUNE.has(entry.name)) stack.push(childRel);
      } else if (entry.isFile()) {
        if (files.length >= WALK_FILE_CAP) {
          return { ok: false, reason: `the fallback walk hit its ${WALK_FILE_CAP}-file cap before it finished` };
        }
        files.push(childRel);
      }
    }
  }
  if (unreadable.length > 0) {
    return { ok: false, reason: `${unreadable.length} director(ies) could not be read: ${unreadable.slice(0, 3).join("; ")}` };
  }
  return { ok: true, via: "walk", files };
}

/** Report — never absorb — a carrier that was located by basename instead of at its declared path.
 *  A silent fallback would make drift invisible, which is the failure this whole document exists
 *  to prevent; so it lands in the arm's readings and in its `relocated` count. */
function noteRelocation(a, subject, resolved) {
  if (!resolved?.ok || resolved.resolvedVia !== "basename") return;
  a.counts.relocated = (a.counts.relocated ?? 0) + 1;
  a.readings.push(
    `${subject}: declared path ${JSON.stringify(resolved.declaredPath)} no longer exists in the checkout; resolved to ${JSON.stringify(resolved.actualPath)} by unique basename (the claim names a carrier, not a path)`,
  );
}

/**
 * Resolve a declared carrier to a real file. Contract (see the header): exact path first; then a
 * unique basename; zero matches `fail`, ≥2 matches `fail`, an unfinished listing `not-evaluated`.
 */
function resolveSourcePath(source, roots) {
  const repo = roots.get(source.repo);
  if (!repo || !repo.ok) {
    return { ok: false, state: STATE.NOT_EVALUATED, reason: repo?.reason ?? `unknown repo '${source.repo}'` };
  }
  const absPath = path.resolve(repo.root, source.path);
  if (fs.existsSync(absPath)) {
    return { ok: true, absPath, resolvedVia: "exact", declaredPath: source.path };
  }
  const wanted = path.basename(source.path);
  const listing = listRepoFiles(repo.root);
  if (!listing.ok) {
    return {
      ok: false,
      state: STATE.NOT_EVALUATED,
      reason: `source file missing at its declared path (${source.repo}:${source.path}) and the repository-wide search could not complete: ${listing.reason}`,
    };
  }
  const matches = [...new Set(listing.files.filter((file) => path.basename(file) === wanted))].filter((file) =>
    fs.existsSync(path.resolve(repo.root, file)),
  );
  if (matches.length === 0) {
    return {
      ok: false,
      state: STATE.FAIL,
      reason: `source file missing: ${source.repo}:${source.path} (the declared path is gone and no file named '${wanted}' exists among the ${listing.files.length} files listed via ${listing.via})`,
    };
  }
  if (matches.length > 1) {
    const shown = matches.slice(0, 5).join(", ");
    return {
      ok: false,
      state: STATE.FAIL,
      reason: `source file missing: ${source.repo}:${source.path} (the declared path is gone and '${wanted}' is ambiguous — ${matches.length} candidates: ${shown}${matches.length > 5 ? ", …" : ""})`,
    };
  }
  return {
    ok: true,
    absPath: path.resolve(repo.root, matches[0]),
    resolvedVia: "basename",
    declaredPath: source.path,
    actualPath: matches[0],
  };
}

// ── the audit itself ────────────────────────────────────────────────────────────────────────

function newArm(name) {
  return { arm: name, state: STATE.PASS, details: [], readings: [], counts: {} };
}

function fail(arm, detail) {
  arm.state = STATE.FAIL;
  arm.details.push(detail);
}

function notEvaluated(arm, detail) {
  if (arm.state !== STATE.FAIL) arm.state = STATE.NOT_EVALUATED;
  arm.details.push(detail);
}

const REQUIRED_TOP_LEVEL = [
  "auditVersion",
  "sources",
  "ownership",
  "capabilities",
  "reuse",
  "gaps",
  "costs",
  "risks",
  "mustNotRebuild",
  "timeCoordinates",
  "pecBoundaries",
];

const REQUIRED_MUST_NOT_REBUILD = [
  { key: "goal-920-report-window", match: /070|GOAL-920/i, patterns: [/GOAL-920|frozenAt/i, /display-only|展示窗口/i] },
  { key: "cls-thsr-path", match: /THSR|task-history/i, patterns: [/THSR|task-history/i] },
  { key: "svg-capability", match: /SVG/i, patterns: [/SVG/i] },
];

const REQUIRED_PEC_TASKS = [
  "PEC-002", "PEC-003", "PEC-004", "PEC-005", "PEC-006", "PEC-007",
  "PEC-008", "PEC-009", "PEC-010", "PEC-011", "PEC-012", "PEC-013",
];

const DECISIONS = new Set(["build-in-quay", "contract-only", "claudecodeui-owned"]);

/**
 * Run every arm over ONE audit document.
 *
 * The document is an argument (not a module-global) precisely so `--negative-control` can run the
 * SAME arms over mutated copies: an arm that cannot tell a mutated document from the real one is
 * not measuring anything.
 */
export function runAudit(audit, options = {}) {
  const arms = {};
  const arm = (name) => {
    arms[name] = arms[name] ?? newArm(name);
    return arms[name];
  };
  const roots = resolveRepos(audit, options);

  // ── schema ──────────────────────────────────────────────────────────────────────────────
  {
    const a = arm("schema");
    for (const key of REQUIRED_TOP_LEVEL) {
      const value = audit[key];
      if (value === undefined || value === null) fail(a, `missing top-level key '${key}'`);
      else if (Array.isArray(value) && value.length === 0) fail(a, `top-level key '${key}' is empty`);
      else if (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0) {
        fail(a, `top-level key '${key}' is empty`);
      }
    }
    if (typeof audit.auditVersion !== "string" || !audit.auditVersion.trim()) {
      fail(a, "auditVersion must be a non-blank string");
    }
    const ids = new Set();
    for (const source of audit.sources ?? []) {
      if (!source.id) fail(a, "a sources[] entry has no id");
      else if (ids.has(source.id)) fail(a, `duplicate source id '${source.id}'`);
      else ids.add(source.id);
      if (!source.repo || !source.path) fail(a, `source '${source.id}' lacks repo/path`);
    }
    a.counts.sources = (audit.sources ?? []).length;
  }

  // ── coverage declared (both halves: covers AND doesNotCover) ────────────────────────────
  {
    const a = arm("coverage-declared");
    for (const source of audit.sources ?? []) {
      const coverage = source.coverage ?? {};
      if (!Array.isArray(coverage.covers) || coverage.covers.length === 0) {
        fail(a, `source '${source.id}' declares no coverage.covers`);
      }
      if (!Array.isArray(coverage.doesNotCover) || coverage.doesNotCover.length === 0) {
        fail(a, `source '${source.id}' declares no coverage.doesNotCover (a source that only says what it covers hides its blind spot, 硬规则 5)`);
      }
    }
    if (typeof audit.coverageRule !== "string" || !audit.coverageRule.trim()) {
      fail(a, "the audit must state its coverageRule");
    }
  }

  // ── sources re-read: frontmatter claims ─────────────────────────────────────────────────
  {
    const a = arm("sources-frontmatter");
    let compared = 0;
    for (const source of audit.sources ?? []) {
      if (source.reader !== "yaml-frontmatter") continue;
      const resolved = resolveSourcePath(source, roots);
      if (!resolved.ok) {
        if (resolved.state === STATE.NOT_EVALUATED) notEvaluated(a, `source '${source.id}': ${resolved.reason}`);
        else fail(a, `source '${source.id}': ${resolved.reason}`);
        continue;
      }
      noteRelocation(a, `source '${source.id}'`, resolved);
      const read = readText(resolved.absPath);
      if (!read.ok) {
        fail(a, `source '${source.id}': ${read.reason}`);
        continue;
      }
      const fields = parseFrontmatter(read.text);
      if (!fields) {
        fail(a, `source '${source.id}' claims yaml-frontmatter but carries none`);
        continue;
      }
      compared += 1;
      for (const [key, claimed] of Object.entries(source.fields ?? {})) {
        const actual = fields[key];
        if (actual === undefined) {
          fail(a, `source '${source.id}' claims ${key}=${JSON.stringify(claimed)} but the file has no '${key}'`);
        } else if (actual !== String(claimed)) {
          fail(a, `source '${source.id}' DRIFT: claims ${key}=${JSON.stringify(claimed)}, file says ${JSON.stringify(actual)}`);
        }
      }
    }
    a.counts.frontmatterCompared = compared;
  }

  // ── sources re-read: code symbols (comment-stripped) ────────────────────────────────────
  {
    const a = arm("sources-source-symbol");
    let probes = 0;
    for (const source of audit.sources ?? []) {
      if (source.reader !== "source-symbol") continue;
      const resolved = resolveSourcePath(source, roots);
      if (!resolved.ok) {
        if (resolved.state === STATE.NOT_EVALUATED) notEvaluated(a, `source '${source.id}': ${resolved.reason}`);
        else fail(a, `source '${source.id}': ${resolved.reason}`);
        continue;
      }
      const read = readText(resolved.absPath);
      if (!read.ok) {
        fail(a, `source '${source.id}': ${read.reason}`);
        continue;
      }
      noteRelocation(a, `source '${source.id}'`, resolved);
      const code = probeText(resolved.absPath, read.text);
      const symbols = source.symbols ?? [];
      if (symbols.length === 0) fail(a, `source '${source.id}' declares no symbols to probe`);
      for (const symbol of symbols) {
        probes += 1;
        if (!code.includes(symbol)) {
          fail(a, `source '${source.id}': symbol ${JSON.stringify(symbol)} is not in the CODE of ${resolved.actualPath ?? source.path} (comment mentions do not count)`);
        }
      }
    }
    a.counts.symbolProbes = probes;
  }

  // ── THSR completeness, BOTH directions ──────────────────────────────────────────────────
  {
    const a = arm("thsr-completeness");
    const ccui = roots.get("claudecodeui");
    const claimed = new Set(
      (audit.sources ?? []).filter((s) => s.kind === "task" && /^THSR-\d+$/.test(s.id)).map((s) => s.id),
    );
    for (let i = 1; i <= 11; i += 1) {
      const id = `THSR-${String(i).padStart(3, "0")}`;
      if (!claimed.has(id)) fail(a, `THSR coverage incomplete: '${id}' is not in sources[] (逐项状态 is required by AC2)`);
    }
    if (!ccui || !ccui.ok) {
      notEvaluated(a, `cannot enumerate ClaudeCodeUI tasks: ${ccui?.reason ?? "no root"}`);
    } else {
      const tasksDir = path.resolve(ccui.root, "tasks");
      let onDisk = [];
      try {
        onDisk = fs
          .readdirSync(tasksDir)
          .filter((name) => /^THSR-\d+.*\.md$/.test(name))
          .map((name) => {
            const fields = parseFrontmatter(fs.readFileSync(path.join(tasksDir, name), "utf8")) ?? {};
            return fields.id ?? name.replace(/\.md$/, "");
          });
      } catch (error) {
        notEvaluated(a, `cannot enumerate ${tasksDir}: ${error.message}`);
      }
      if (onDisk.length > 0) {
        for (const id of onDisk) {
          if (!claimed.has(id)) {
            fail(a, `THSR coverage STALE: '${id}' exists in ClaudeCodeUI but the audit does not claim it — re-read it and update the audit`);
          }
        }
        a.counts.thsrOnDisk = onDisk.length;
      }
    }
    a.counts.thsrClaimed = claimed.size;
  }

  // ── ownership matrix ────────────────────────────────────────────────────────────────────
  {
    const a = arm("ownership");
    const owners = new Set(["quay", "claudecodeui", "shared-contract", "per-repository"]);
    for (const claim of audit.ownership ?? []) {
      if (!claim.object) fail(a, "an ownership entry has no object");
      if (!owners.has(claim.owner)) fail(a, `ownership '${claim.object}' has unknown owner '${claim.owner}'`);
      const evidence = claim.evidence ?? [];
      if (evidence.length === 0) {
        fail(a, `ownership '${claim.object}' has no evidence (an unsourced ownership claim is an opinion)`);
        continue;
      }
      for (const item of evidence) {
        const resolved = resolveSourcePath({ repo: item.repo, path: item.path }, roots);
        if (!resolved.ok) {
          if (resolved.state === STATE.NOT_EVALUATED) {
            notEvaluated(a, `ownership '${claim.object}': ${resolved.reason}`);
          } else {
            fail(a, `ownership '${claim.object}': ${resolved.reason}`);
          }
          continue;
        }
        noteRelocation(a, `ownership '${claim.object}' evidence ${item.repo}`, resolved);
        if (!item.contains) continue;
        const read = readText(resolved.absPath);
        if (!read.ok) {
          fail(a, `ownership '${claim.object}': ${read.reason}`);
          continue;
        }
        const code = probeText(resolved.absPath, read.text);
        if (!code.includes(item.contains)) {
          fail(a, `ownership '${claim.object}': evidence ${item.repo}:${resolved.actualPath ?? item.path} does not contain ${JSON.stringify(item.contains)} in its code`);
        }
      }
    }
    a.counts.claims = (audit.ownership ?? []).length;
  }

  // ── capabilities ────────────────────────────────────────────────────────────────────────
  {
    const a = arm("capabilities");
    for (const capability of audit.capabilities ?? []) {
      if (!capability.id) fail(a, "a capabilities[] entry has no id");
      if (!["quay", "claudecodeui"].includes(capability.owner)) {
        fail(a, `capability '${capability.id}' has unknown owner '${capability.owner}'`);
      }
      const resolved = resolveSourcePath({ repo: capability.owner, path: capability.carrier }, roots);
      if (!resolved.ok) {
        if (resolved.state === STATE.NOT_EVALUATED) notEvaluated(a, `capability '${capability.id}': ${resolved.reason}`);
        else fail(a, `capability '${capability.id}': ${resolved.reason}`);
        continue;
      }
      const probe = capability.probe ?? {};
      if (probe.kind === "presence") {
        noteRelocation(a, `capability '${capability.id}'`, resolved);
        continue;
      }
      if (probe.kind !== "symbol") {
        fail(a, `capability '${capability.id}' has unknown probe kind '${probe.kind}'`);
        continue;
      }
      const read = readText(resolved.absPath);
      if (!read.ok) {
        fail(a, `capability '${capability.id}': ${read.reason}`);
        continue;
      }
      noteRelocation(a, `capability '${capability.id}'`, resolved);
      const code = probeText(resolved.absPath, read.text);
      if (!code.includes(probe.symbol)) {
        fail(a, `capability '${capability.id}': symbol ${JSON.stringify(probe.symbol)} is not in the CODE of ${resolved.actualPath ?? capability.carrier}`);
      }
    }
    a.counts.capabilities = (audit.capabilities ?? []).length;
  }

  // ── the frozenAt derivation (AC3) ──────────────────────────────────────────────────────
  {
    const a = arm("time-coordinates");
    const claim = audit.timeCoordinates ?? {};
    const frozen = claim.frozenAt ?? {};

    const uiResolved = resolveSourcePath({ repo: "quay", path: "packages/quay/src/serve/report-ui.ts" }, roots);
    const rowsResolved = resolveSourcePath({ repo: "quay", path: "packages/quay/src/report/report-map-reduce.ts" }, roots);

    if (!uiResolved.ok || !rowsResolved.ok) {
      notEvaluated(a, "cannot derive the frozenAt facts: a quay source is unreadable");
    } else {
      const uiRead = readText(uiResolved.absPath);
      const rowsRead = readText(rowsResolved.absPath);
      if (!uiRead.ok || !rowsRead.ok) {
        notEvaluated(a, "cannot derive the frozenAt facts: a quay source is unreadable");
      } else {
        const uiCode = stripComments(uiRead.text);
        const rowsCode = stripComments(rowsRead.text);

        const derivedBasis = uiCode.includes('timeBasis: "report.frozenAt"');
        const derivedNoPerItem = uiCode.includes("perItemTimestamps: false");
        if (!derivedBasis) {
          fail(a, 'derived: serve/report-ui.ts no longer declares `timeBasis: "report.frozenAt"` in code — the display-window claim must be re-derived');
        }
        if (!derivedNoPerItem) {
          fail(a, 'derived: serve/report-ui.ts no longer declares `perItemTimestamps: false` in code — the display-window claim must be re-derived');
        }

        // No time-typed property on the report rows. A property line is `<name>?: <type>` inside one
        // of the three interfaces. `at`/`date`/`time`/`timestamp`/`createdAt`/`updatedAt`/`ts` are
        // the names a timeline would need.
        const timeProp = /^\s*(at|date|time|timestamp|createdAt|updatedAt|occurredAt|observedAt|ts)\??\s*:/im;
        for (const iface of ["ReportTaskRow", "ReportSectionRow", "ReportItem"]) {
          const start = rowsCode.indexOf(`interface ${iface} {`);
          if (start < 0) {
            fail(a, `derived: interface ${iface} not found in report-map-reduce.ts — the no-timeline claim cannot be evaluated`);
            continue;
          }
          const body = rowsCode.slice(start, rowsCode.indexOf("\n}", start));
          if (timeProp.test(body)) {
            fail(a, `derived: interface ${iface} now carries a time-typed property — the v1 report DOES have per-item time and the frozenAt claim is stale`);
          }
        }

        if (frozen.declaredBasis !== "report.frozenAt") {
          fail(a, `claim says declaredBasis=${JSON.stringify(frozen.declaredBasis)} but the code declares "report.frozenAt"`);
        }
        if (frozen.displayOnly !== true) {
          fail(a, "claim must assert `frozenAt.displayOnly: true` — the window filters a generated report and never touches the report file, snapshot, cache or plan");
        }
        if (claim.perItemTimestampsInReportSchema !== false || frozen.perItemTimeline !== false) {
          fail(a, "claim must assert BOTH `perItemTimestampsInReportSchema: false` and `frozenAt.perItemTimeline: false`, consistent with the derived absence of time properties");
        }
        if (claim.fastTrackUiOwner !== "claudecodeui") {
          fail(a, "claim must assert `fastTrackUiOwner: \"claudecodeui\"` (AC3: Fast Track UI ownership lives in ClaudeCodeUI)");
        }
        if (typeof claim.fastTrackUiStatement !== "string" || !claim.fastTrackUiStatement.trim()) {
          fail(a, "the Fast Track UI ownership must be stated in words, not only as an enum");
        }
        a.counts.derivedBasis = derivedBasis;
        a.counts.derivedPerItemTimestampsFalse = derivedNoPerItem;
      }
    }
  }

  // ── mustNotRebuild ─────────────────────────────────────────────────────────────────────
  {
    const a = arm("must-not-rebuild");
    const entries = audit.mustNotRebuild ?? [];
    if (entries.length < 3) {
      fail(a, `mustNotRebuild must carry at least 3 entries (AC4), found ${entries.length}`);
    }
    for (const required of REQUIRED_MUST_NOT_REBUILD) {
      const hit = entries.find(
        (entry) =>
          required.patterns.every((pattern) =>
            [entry.object, entry.why, entry.existingCarrier, entry.pecAlternative]
              .filter((v) => typeof v === "string")
              .some((v) => pattern.test(v)),
          ),
      );
      if (!hit) fail(a, `mustNotRebuild is missing the required object '${required.key}'`);
    }
    for (const entry of entries) {
      if (!entry.object || !entry.why) fail(a, "a mustNotRebuild entry lacks object/why");
      if (!entry.pecAlternative) fail(a, `mustNotRebuild '${entry.object}' names no pecAlternative (a ban without a substitute becomes a wall)`);
      const resolved = resolveSourcePath({ repo: entry.carrierRepo ?? "quay", path: entry.existingCarrier }, roots);
      if (resolved.ok) {
        noteRelocation(a, `mustNotRebuild '${entry.object}'`, resolved);
        continue;
      }
      // The THSR entry's carrier lives in the other repository.
      const alt = resolveSourcePath({ repo: "claudecodeui", path: entry.existingCarrier }, roots);
      if (alt.ok) {
        noteRelocation(a, `mustNotRebuild '${entry.object}'`, alt);
        continue;
      }
      const unevaluated = [resolved, alt].find((attempt) => attempt.state === STATE.NOT_EVALUATED);
      if (unevaluated) {
        notEvaluated(a, `mustNotRebuild '${entry.object}': ${unevaluated.reason}`);
      } else {
        fail(
          a,
          `mustNotRebuild '${entry.object}': existingCarrier '${entry.existingCarrier}' exists in neither repository — quay: ${resolved.reason}; claudecodeui: ${alt.reason}`,
        );
      }
    }
    a.counts.entries = entries.length;
  }

  // ── the four matrices + PEC boundaries ──────────────────────────────────────────────────
  {
    const a = arm("matrices");
    const gaps = audit.gaps ?? [];
    for (const gap of gaps) {
      if (!gap.id || !gap.statement) fail(a, "a gaps[] entry lacks id/statement");
      if (!Array.isArray(gap.affectsTasks) || gap.affectsTasks.length === 0) {
        fail(a, `gap '${gap.id}' names no affectsTasks (a gap nobody's plan meets is a note)`);
      }
    }
    const rows = audit.costs?.rows ?? [];
    if (rows.length === 0) fail(a, "costs.rows is empty");
    if (audit.costs?.measurement !== "structural-only") {
      fail(a, "costs.measurement must be 'structural-only': this audit asserts no effort/wall-clock numbers (硬规则 4)");
    }
    for (const row of rows) {
      if (!row.reuseInstead || !row.costIfRebuilt) fail(a, `cost row '${row.id}' must state reuseInstead AND costIfRebuilt`);
      if (!Array.isArray(row.affectsTasks) || row.affectsTasks.length === 0) fail(a, `cost row '${row.id}' names no affectsTasks`);
    }
    for (const risk of audit.risks ?? []) {
      if (!risk.id || !risk.statement || !risk.mitigation) fail(a, `risk '${risk.id ?? "?"}' lacks statement/mitigation`);
      if (!Array.isArray(risk.affectsTasks) || risk.affectsTasks.length === 0) fail(a, `risk '${risk.id}' names no affectsTasks`);
    }
    for (const row of audit.reuse ?? []) {
      if (!row.pecTask || !row.decision) fail(a, "a reuse[] row lacks pecTask/decision");
      if (!DECISIONS.has(row.decision)) fail(a, `reuse '${row.pecTask}' has unknown decision '${row.decision}'`);
      if (!Array.isArray(row.reuse) || row.reuse.length === 0) fail(a, `reuse '${row.pecTask}' reuses nothing`);
    }
    a.counts.gaps = gaps.length;
    a.counts.costRows = rows.length;
    a.counts.risks = (audit.risks ?? []).length;
    a.counts.reuseRows = (audit.reuse ?? []).length;
  }

  {
    const a = arm("pec-boundaries");
    const covered = new Map((audit.pecBoundaries ?? []).map((row) => [row.task, row]));
    for (const task of REQUIRED_PEC_TASKS) {
      const row = covered.get(task);
      if (!row) {
        fail(a, `pecBoundaries does not cover '${task}'`);
        continue;
      }
      if (!DECISIONS.has(row.decision)) fail(a, `pecBoundaries '${task}' has unknown decision '${row.decision}'`);
      if (!Array.isArray(row.mustNot) || row.mustNot.length === 0) fail(a, `pecBoundaries '${task}' names no mustNot`);
    }
    a.counts.covered = covered.size;
  }

  // ── self-bite: every predicate above must be able to turn red ──────────────────────────
  //
  // ⛔ JUDGED PER TARGETED ARM, NOT ON THE GLOBAL VERDICT. A global-verdict test was the first
  // shape of this arm and it lied in the one direction that matters (硬规则 3b): on a host without
  // the ClaudeCodeUI checkout, `thsr-status-flip` cannot bite because that source is
  // `not-evaluated` — and the arm reported that as 「the predicate is decoration」, i.e. it read
  // "I could not run the experiment" as "the experiment failed". The honest rule:
  //   · the targeted arm is `not-evaluated` in the BASE run ⇒ this mutation is `not-evaluated`
  //     too (we cannot tell whether it bites), which keeps the document's verdict off `pass`;
  //   · otherwise the mutation MUST turn THAT ARM red, else the predicate is decoration.
  // The global verdict is deliberately not used: one arm's red must not launder another's silence.
  {
    const a = arm("self-bite");
    if (options.skipSelfBite) {
      notEvaluated(a, "self-bite skipped by the caller — a green from this document is unverified");
    } else {
      for (const mutation of MUTATIONS) {
        const baseArm = arms[mutation.targets];
        if (!baseArm) {
          fail(a, `mutation '${mutation.id}' targets unknown arm '${mutation.targets}'`);
          continue;
        }
        if (baseArm.state === STATE.NOT_EVALUATED) {
          notEvaluated(
            a,
            `mutation '${mutation.id}': arm '${mutation.targets}' is not-evaluated in this run, so whether it bites cannot be established`,
          );
          continue;
        }
        const mutated = structuredClone(audit);
        const applied = mutation.apply(mutated);
        if (!applied) {
          fail(a, `mutation '${mutation.id}' could not be applied (its target moved) — re-anchor the mutation`);
          continue;
        }
        const outcome = runAudit(mutated, { ...options, skipSelfBite: true });
        const mutatedArm = outcome.arms.find((entry) => entry.arm === mutation.targets);
        if (!mutatedArm || mutatedArm.state !== STATE.FAIL) {
          fail(
            a,
            `mutation '${mutation.id}' did NOT turn arm '${mutation.targets}' red (state=${mutatedArm?.state ?? "missing"}) — that predicate is decoration`,
          );
        }
      }
      a.counts.mutations = MUTATIONS.length;
    }
  }

  // ── verdict ────────────────────────────────────────────────────────────────────────────
  const list = Object.values(arms);
  const failed = list.filter((entry) => entry.state === STATE.FAIL);
  const unevaluated = list.filter((entry) => entry.state === STATE.NOT_EVALUATED);
  const verdict = failed.length > 0 ? STATE.FAIL : unevaluated.length > 0 ? STATE.NOT_EVALUATED : STATE.PASS;
  const exitCode = verdict === STATE.PASS ? 0 : verdict === STATE.FAIL ? 1 : 3;
  return { verdict, exitCode, arms: list, repositories: Object.fromEntries(roots) };
}

// ── the mutations that must bite ───────────────────────────────────────────────────────────

export const MUTATIONS = [
  {
    id: "thsr-status-flip",
    targets: "sources-frontmatter",
    apply(audit) {
      const source = (audit.sources ?? []).find((entry) => entry.id === "THSR-003");
      if (!source || !source.fields || source.fields.status === undefined) return false;
      source.fields.status = source.fields.status === "todo" ? "done" : "todo";
      return true;
    },
  },
  {
    id: "thsr-source-dropped",
    targets: "thsr-completeness",
    apply(audit) {
      const before = (audit.sources ?? []).length;
      audit.sources = (audit.sources ?? []).filter((entry) => entry.id !== "THSR-011");
      return audit.sources.length === before - 1;
    },
  },
  {
    id: "frozenat-display-only-inverted",
    targets: "time-coordinates",
    apply(audit) {
      if (!audit.timeCoordinates?.frozenAt) return false;
      audit.timeCoordinates.frozenAt.displayOnly = !audit.timeCoordinates.frozenAt.displayOnly;
      return true;
    },
  },
  {
    id: "fast-track-owner-moved",
    targets: "time-coordinates",
    apply(audit) {
      if (!audit.timeCoordinates) return false;
      audit.timeCoordinates.fastTrackUiOwner = "quay";
      return true;
    },
  },
  {
    id: "capability-carrier-missing",
    targets: "capabilities",
    apply(audit) {
      if (!audit.capabilities?.[0]) return false;
      audit.capabilities[0].carrier = "packages/quay/src/this/carrier/does/not/exist.ts";
      return true;
    },
  },
  {
    id: "source-relocated-to-nowhere",
    targets: "sources-source-symbol",
    apply(audit) {
      const source = (audit.sources ?? []).find((entry) => entry.reader === "source-symbol");
      if (!source?.path) return false;
      // The widened resolution must survive a MOVE, not launder an ABSENT carrier: a unique
      // basename that exists in no repository has to stay `fail`. Without this mutation the
      // basename fallback could be rewritten to "anything resolves" and every other arm would
      // keep reporting green.
      source.path = `${path.posix.dirname(source.path)}/__pec_absent_carrier__/absent-carrier-probe.tsx`;
      return true;
    },
  },
  {
    id: "must-not-rebuild-shrunk",
    targets: "must-not-rebuild",
    apply(audit) {
      if (!Array.isArray(audit.mustNotRebuild) || audit.mustNotRebuild.length === 0) return false;
      audit.mustNotRebuild = [audit.mustNotRebuild[0]];
      return true;
    },
  },
  {
    id: "coverage-blind-spot-erased",
    targets: "coverage-declared",
    apply(audit) {
      const source = (audit.sources ?? [])[0];
      if (!source || !source.coverage) return false;
      source.coverage.doesNotCover = [];
      return true;
    },
  },
];

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const options = { mode: "summary", auditPath: DEFAULT_AUDIT, ccuiRoot: null, env: process.env };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") options.mode = "check";
    else if (arg === "--json") options.mode = "json";
    else if (arg === "--negative-control") options.mode = "negative-control";
    else if (arg === "--audit") options.auditPath = argv[++i];
    else if (arg === "--ccui-root") options.ccuiRoot = argv[++i];
    else if (arg === "--help" || arg === "-h") options.mode = "help";
    else {
      options.mode = "usage-error";
      options.unknown = arg;
    }
  }
  return options;
}

function printHuman(report, options) {
  const lines = [];
  lines.push(`pec-001 boundary audit — ${options.auditPath}`);
  for (const [id, repo] of Object.entries(report.repositories)) {
    lines.push(`  repo ${id}: ${repo.ok ? repo.root : `NOT-EVALUATED (${repo.reason})`}`);
  }
  for (const arm of report.arms) {
    const counts = Object.entries(arm.counts)
      .map(([key, value]) => `${key}=${value}`)
      .join(" ");
    lines.push(`  [${arm.state}] ${arm.arm}${counts ? `  (${counts})` : ""}`);
    for (const detail of arm.details) lines.push(`      - ${detail}`);
    for (const reading of arm.readings ?? []) lines.push(`      · ${reading}`);
  }
  lines.push(`verdict: ${report.verdict} (exit ${report.exitCode})`);
  return lines.join("\n");
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.mode === "help") {
    process.stdout.write(
      "usage: node scripts/analysis/pec-001-boundary-audit.mjs [--check|--json|--negative-control] [--audit <path>] [--ccui-root <path>]\n",
    );
    return 0;
  }
  if (options.mode === "usage-error") {
    process.stderr.write(`pec-001-boundary-audit: unknown argument '${options.unknown}'\n`);
    return 2;
  }

  const absAudit = path.isAbsolute(options.auditPath)
    ? options.auditPath
    : path.resolve(REPO_ROOT, options.auditPath);
  let audit;
  try {
    audit = JSON.parse(fs.readFileSync(absAudit, "utf8"));
  } catch (error) {
    process.stderr.write(`pec-001-boundary-audit: cannot read ${absAudit}: ${error.message}\n`);
    return 3;
  }

  // ⛔ `--negative-control` must RUN the self-bite arm — it is the only thing that mode reports.
  // (An earlier revision skipped it here and then read the skipped arm's details, which made the
  // mode report `FAIL … is decoration` for a document whose mutations all bit. The mode was
  // measuring its own skip. Fixed in-session; the arm's own state is the only thing read below.)
  const report = runAudit(audit, {
    repoRoot: REPO_ROOT,
    ccuiRoot: options.ccuiRoot ?? undefined,
    env: options.env,
  });

  if (options.mode === "json") {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return report.exitCode;
  }

  if (options.mode === "negative-control") {
    const arm = report.arms.find((entry) => entry.arm === "self-bite");
    const lines = ["pec-001 boundary audit — negative control (every mutation MUST turn the audit red)"];
    for (const detail of arm?.details ?? []) lines.push(`  - ${detail}`);
    const bit = arm?.state === STATE.PASS;
    lines.push(
      bit
        ? `negative-control: PASS — all ${arm.counts.mutations} mutation(s) bit`
        : "negative-control: FAIL — at least one predicate is decoration",
    );
    process.stdout.write(`${lines.join("\n")}\n`);
    // The negative control only asks "do the predicates bite", so its own exit code ignores a
    // base-document fail; it still refuses to call a not-evaluated run a pass.
    if (bit) return 0;
    return report.verdict === STATE.NOT_EVALUATED ? 3 : 1;
  }

  process.stdout.write(`${printHuman(report, options)}\n`);
  return report.exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exit(main());
}
