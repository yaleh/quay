#!/usr/bin/env node
// goal-exit-closure.mjs — 「这个 goal 的退出条件是不是全暗」 THE PARAMETERIZED, READ-ONLY METER.
//
// ── THE QUESTION THIS FILE ANSWERS ───────────────────────────────────────────────────────────────
// An ACTIVE goal with every exit condition still dark is indistinguishable, to any reader, from a
// goal nobody ever started: `goal show` reports `active` either way. This meter reads the store and
// says whether at least ONE of the goal's AC records is (a) in a LIVE status, (b) carries a
// criterion, and (c) has every repo carrier that criterion names present AND non-empty at the
// data root. It never judges whether a carrier's OWN criterion passes — that belongs to the carrier
// and to the goal body.
//
// ── THE DEFECT THIS REPLACES (task gap-goal933-exit-closure-guard-counts-itself) ─────────────────
// The pre-replacement AC-1122 criterion was an inline `node -e` that BUILT ITS OWN ROW SET from
// `goals/*.md` and then filtered `rows` for liveness — including the row of the very AC running it.
// A predicate that puts itself into the measured set can never take the value "nothing is live":
// measured on a fixture where the other five GOAL-933 ACs were all `draft` and no carrier resolved,
// it still printed `{"acs":6,"judgeable":["AC-1122"]}` and exited 0 (硬规则 4: a quantity that is
// structurally unable to be false is not a measurement). Three more defects came with it:
//   W2 boolean-ised status — `status !== "draft"` counted TERMINAL states (`superseded`, `retired`,
//      `needs-human`) as measurable;
//   W3 existence-only + cwd-relative — `fs.existsSync(p)` on a path resolved against the CALLER'S
//      CWD, so a 0-byte stub satisfied it and the verdict followed the shell's cwd rather than the
//      store (`git` took no part; the data root was never derived);
//   W4 read-incompletely-and-report-fine — `^criterion:[ \t]*(.*)$` took the FIRST PHYSICAL LINE of
//      a YAML key that the store folds across many lines (measured the same day: 379 of 442 AC
//      criteria are folded; 303 of them name a different carrier set on line 1 than in the store
//      value), so the carrier arm read a PREFIX for ~69% of records with no "read incompletely"
//      state to report it in (硬规则 3b).
//
// ── WHAT IS DIFFERENT HERE, IN ONE LINE EACH ────────────────────────────────────────────────────
//   · DATA ROOT IS DERIVED FROM GIT, never from the shell's cwd: `git rev-parse --git-common-dir`
//     → its parent. A linked worktree resolves to the SAME canonical store the main checkout owns
//     (that is what "common" means); a cwd with no repo is NOT-EVALUATED (exit 3), never "clean".
//     ⛔ No host path is hardcoded: the root is whatever git says it is on the machine that runs it.
//   · RECORDS ARE PARSED AS YAML FRONTMATTER (the `yaml` package — a store dependency, not a line
//     regex), so a folded `criterion:` is read WHOLE. Verified against the Provider's own value:
//     `quay goal list --json` returns a criterion equal, byte for byte, to what this parse produces,
//     for all 442 AC records (the reading is reproduced by the store-reading arm of the test file).
//   · LIVE IS ENUMERATED, never a boolean complement: `active|achieved` are live; EVERY other
//     status value is named `not-live:<id>:<status>` with the value it actually carried. An
//     unknown future status is therefore NOT live (fail-closed on the reading, and still named).
//   · CARRIERS MUST EXIST AND BE NON-EMPTY at the data root: `absent-carrier:` / `empty-carrier:`.
//   · THE GUARD CANNOT COUNT ITSELF: any record whose criterion invokes THIS meter is excluded from
//     the live set STRUCTURALLY (its id is always reported, never silently dropped). `--exclude`
//     adds further ids. Exclusion can only tighten the verdict — it shrinks the live set, so it can
//     turn a green into a red and never the reverse.
//   · THREE STATES (硬规则 3b), mutually exclusive and never sharing an output word:
//       exit 0  live           → `{"goal":…,"acs":n,"judgeable":[…],"excluded":[…]}`
//       exit 1  UNMET          → every non-excluded record named with the reason it is not live
//       exit 3  NOT-EVALUATED  → a named `code` (no store / no such goal / zero ACs / a record
//                                that could not be read / all records excluded / not a git
//                                checkout). "Could not read the input" ≠ "read it, nothing live".
//
// ── READ-ONLY, BY CONSTRUCTION ─────────────────────────────────────────────────────────────────
// It spawns exactly one external program (`git rev-parse`, a pure query) and writes nothing: no
// carrier is executed, no `status` is flipped, no file is created. `--root` is the ONE injection
// seam fixtures need; it is deliberately a flag rather than an env var so that a run can never
// silently inherit the wrong root.
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal-exit-closure.mjs --goal GOAL-933 --exclude AC-1122
//   node scripts/analysis/goal-exit-closure.mjs --goal GOAL-933 --json
//   node scripts/analysis/goal-exit-closure.mjs --goal GOAL-933 --root <fixture-dir>   # fixtures
// Exit codes: 0 live · 1 UNMET · 2 usage · 3 NOT-EVALUATED.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

/** The basename of THIS file. A record naming it is running this meter and must not be measured. */
const METER_BASENAME = "goal-exit-closure.mjs";

/** Live == these two, ENUMERATED. Anything else is named with the value it carried (hard rule 3). */
const LIVE_STATUSES = ["active", "achieved"];

/** A carrier path inside a criterion: a token with an extension, kept only when it contains a `/`. */
const CARRIER_RE = /[A-Za-z0-9_.@/-]+\.(?:mjs|cjs|js|ts)/g;

const USAGE = `usage: node scripts/analysis/goal-exit-closure.mjs --goal <GOAL-id> [--exclude <AC-id>]... [--root <dir>] [--json]
  --goal <id>       the goal whose exit conditions are read (required)
  --exclude <id>    an AC id to report but never count as live (repeatable; commas allowed)
  --root <dir>      read the store from this directory instead of the git-derived data root
  --json            emit the structured reading on stdout for ALL three states
exit: 0 live · 1 UNMET · 2 usage · 3 NOT-EVALUATED`;

// ── argument parsing ────────────────────────────────────────────────────────────────────────────
export function parseArgs(argv) {
  const opts = { goal: null, exclude: [], root: null, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // ⛔ Braces are load-bearing here: `else if (a === "--exclude") for (…) if (…)` would make the
    // FOLLOWING `else if` bind to the inner `if` (a dangling else), silently swallowing `--root`,
    // `--json` and `--help` — measured while this file was written (a `--help` run fell through to
    // "no --goal given"). Every branch below therefore keeps an explicit block.
    if (a === "--goal") {
      opts.goal = requireValue(argv, i, "--goal", () => i++);
    } else if (a === "--exclude") {
      for (const id of requireValue(argv, i, "--exclude", () => i++).split(",")) {
        if (id.trim()) opts.exclude.push(id.trim());
      }
    } else if (a === "--root") {
      opts.root = requireValue(argv, i, "--root", () => i++);
    } else if (a === "--json") {
      opts.json = true;
    } else if (a === "--help" || a === "-h") {
      opts.help = true;
    } else {
      process.stderr.write(`unknown argument: ${a}\n${USAGE}\n`);
      process.exit(2);
    }
  }
  return opts;
}

/** The value after `argv[i]`, advancing `i`; a flag or a missing value is a usage error (exit 2). */
function requireValue(argv, i, flag, advance) {
  const v = argv[i + 1];
  if (v === undefined || v.startsWith("--")) {
    process.stderr.write(`${flag} requires a value\n${USAGE}\n`);
    process.exit(2);
  }
  advance();
  return v;
}

// ── data root: DERIVED FROM GIT, never the shell's cwd snapshot ─────────────────────────────────
/**
 * The parent of git's common dir — the checkout that OWNS `goals/`. In a linked worktree
 * `--git-common-dir` points at the main checkout's `.git`, so the meter reads the same canonical
 * store from either checkout (the reading this is built for: a verdict that follows the STORE, not
 * the directory the reader happened to be standing in).
 * Returns `{ ok: true, root }` or `{ ok: false, detail }` — never a guess.
 */
export function deriveDataRoot(cwd = process.cwd()) {
  const absolute = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd,
    encoding: "utf8",
  });
  let commonDir = null;
  if (absolute.status === 0 && absolute.stdout.trim()) {
    commonDir = absolute.stdout.trim();
  } else {
    // Pre-2.31 git has no --path-format; the plain form is relative to cwd.
    const rel = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd, encoding: "utf8" });
    if (rel.status === 0 && rel.stdout.trim()) commonDir = path.resolve(cwd, rel.stdout.trim());
  }
  if (!commonDir) {
    const err = (absolute.stderr || absolute.error?.message || "").trim().split("\n")[0];
    return { ok: false, detail: `cwd ${cwd} is not inside a git checkout (${err || "git rev-parse failed"})` };
  }
  const root = path.basename(commonDir) === ".git" ? path.dirname(commonDir) : commonDir;
  return { ok: true, root };
}

// ── store reading: YAML frontmatter, parsed WHOLE (not the first physical line) ─────────────────
/**
 * Read every `goals/*.md` record under `root`, parsed with a real YAML parser.
 * Returns `{ ok: true, records: [{ file, fm }] }` or `{ ok: false, code, detail }` — a record that
 * cannot be read is NOT-EVALUATED for the whole reading (硬规则 3b: a half-read store must not be
 * reported with the same word as a fully-read one).
 */
export function readGoalStore(root) {
  const goalsDir = path.join(root, "goals");
  let files;
  try {
    files = fs.readdirSync(goalsDir).filter((f) => f.endsWith(".md")).sort();
  } catch (e) {
    return {
      ok: false,
      code: "no-store",
      detail: `${goalsDir} is unreadable (${e.code || e.message}) — there is no store at this root`,
    };
  }
  const records = [];
  for (const file of files) {
    let text;
    try {
      text = fs.readFileSync(path.join(goalsDir, file), "utf8");
    } catch (e) {
      return { ok: false, code: "unreadable-record", detail: `${file} could not be read (${e.code || e.message})` };
    }
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    // Not every file under `goals/` must be a record (notes live there too); a file with no
    // frontmatter carries no frontmatter keys, so it cannot be one of THIS goal's ACs.
    if (!m) continue;
    let fm;
    try {
      fm = parseYaml(m[1]);
    } catch (e) {
      return {
        ok: false,
        code: "unreadable-record",
        detail: `${file} frontmatter is not parseable YAML (${String(e.message).split("\n")[0]})`,
      };
    }
    if (!fm || typeof fm !== "object") continue;
    records.push({ file, fm });
  }
  return { ok: true, records };
}

// ── predicates ─────────────────────────────────────────────────────────────────────────────────
/** Every distinct `.mjs|.cjs|.js|.ts` token in `criterion` that contains a `/` (a repo path). */
export function carriersNamed(criterion) {
  if (typeof criterion !== "string") return [];
  return [...new Set(criterion.match(CARRIER_RE) || [])].filter((p) => p.includes("/"));
}

/**
 * Judge ONE record. Returns `{ id, status, excluded, reasons: [token…], unreadable }` where the
 * tokens are the observable facts — `not-live:<id>:<status>`, `no-criterion:<id>`,
 * `absent-carrier:<id>:<path>`, `empty-carrier:<id>:<path>` — each carrying the value it read,
 * never a bare boolean (硬规则 3: enumerate, don't boolean).
 */
export function judgeRecord(fm, root, excludeSet) {
  const id = typeof fm.id === "string" && fm.id.trim() ? fm.id.trim() : null;
  const status = typeof fm.status === "string" ? fm.status.trim() : "";
  const criterion = fm.criterion;
  const reasons = [];
  const selfNaming = typeof criterion === "string" && criterion.includes(METER_BASENAME);
  const excluded = Boolean(id && (excludeSet.has(id) || selfNaming));
  if (!status) {
    // A record whose status cannot be read can be called neither live NOR not-live.
    return { id, status, excluded, reasons, unreadable: `${id || "(no id)"}: status missing` };
  }
  if (!LIVE_STATUSES.includes(status)) reasons.push(`not-live:${id}:${status}`);
  if (typeof criterion !== "string" || criterion.trim() === "") {
    // No criterion ⇒ no exit condition to measure. Counting it live is the vacuous green W4 left
    // behind (a record that names nothing must not be indistinguishable from one that named
    // carriers which all resolved).
    reasons.push(`no-criterion:${id}`);
  } else {
    for (const rel of carriersNamed(criterion)) {
      const abs = path.resolve(root, rel);
      let size = -1;
      try {
        size = fs.statSync(abs).size;
      } catch {
        reasons.push(`absent-carrier:${id}:${rel}`);
        continue;
      }
      if (size === 0) reasons.push(`empty-carrier:${id}:${rel}`);
    }
  }
  return { id, status, excluded, reasons, unreadable: null };
}

// ── the reading ────────────────────────────────────────────────────────────────────────────────
/**
 * Compute the verdict. Pure: no printing, no exit — the CLI wrapper below renders it and the tests
 * call THIS, so the judgement and its rendering can take false values independently.
 * Returns `{ state: "live"|"unmet"|"not-evaluated", code?, detail?, goal, acs, judgeable, excluded, rows }`.
 */
export function readExitClosure({ goal, exclude = [], root } = {}) {
  const base = { goal: goal ?? null, acs: 0, judgeable: [], excluded: [], rows: [] };
  if (!goal) {
    return { ...base, state: "not-evaluated", code: "no-goal-argument", detail: "--goal <GOAL-id> is required" };
  }

  const resolved = root ? { ok: true, root: path.resolve(root) } : deriveDataRoot();
  if (!resolved.ok) return { ...base, state: "not-evaluated", code: "not-a-git-checkout", detail: resolved.detail };
  const dataRoot = resolved.root;

  const store = readGoalStore(dataRoot);
  if (!store.ok) {
    return { ...base, state: "not-evaluated", code: store.code, detail: `${store.detail} (data root: ${dataRoot})` };
  }

  const goalRecord = store.records.find((r) => r.fm.id === goal);
  if (!goalRecord) {
    return {
      ...base,
      state: "not-evaluated",
      code: "no-such-goal",
      detail: `no record under ${path.join(dataRoot, "goals")} carries id: ${goal}`,
    };
  }
  // An AC record is one whose `goal:` names this goal (the store's own link, ⛔ not the filename).
  const acRecords = store.records.filter((r) => r.fm.goal === goal && r.fm.kind !== "goal" && r.fm.id !== goal);
  if (acRecords.length === 0) {
    return {
      ...base,
      state: "not-evaluated",
      code: "no-ac-for-goal",
      detail: `${goal} has zero AC records, so it has no exit condition to read`,
    };
  }

  const excludeSet = new Set(exclude);
  const rows = [];
  for (const { fm } of acRecords) {
    if (fm.id === undefined) {
      return {
        ...base,
        rows,
        state: "not-evaluated",
        code: "unreadable-record",
        detail: `${goal}: an AC record naming this goal carries no id`,
      };
    }
    rows.push(judgeRecord(fm, dataRoot, excludeSet));
  }
  const unreadable = rows.find((r) => r.unreadable);
  if (unreadable) {
    return { ...base, rows, state: "not-evaluated", code: "unreadable-record", detail: unreadable.unreadable };
  }

  const known = new Set(rows.map((r) => r.id));
  const unknown = [...excludeSet].filter((id) => !known.has(id));
  if (unknown.length) {
    // A typo in --exclude must not silently leave the real guard AC inside the measured set.
    return {
      ...base,
      rows,
      state: "not-evaluated",
      code: "unknown-exclude",
      detail: `--exclude names ${unknown.join(",")} but no AC record of ${goal} carries that id (records: ${[...known].sort().join(",")})`,
    };
  }

  rows.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const excluded = rows.filter((r) => r.excluded).map((r) => r.id);
  const candidates = rows.filter((r) => !r.excluded);
  const judgeable = candidates.filter((r) => r.reasons.length === 0).map((r) => r.id);
  const shaped = { ...base, acs: rows.length, judgeable, excluded, rows, dataRoot };

  if (candidates.length === 0) {
    return {
      ...shaped,
      state: "not-evaluated",
      code: "all-excluded",
      detail: `every AC record of ${goal} is excluded (${excluded.join(",")}), so nothing is left to judge`,
    };
  }
  if (judgeable.length === 0) {
    return {
      ...shaped,
      state: "unmet",
      code: "no-live-exit-condition",
      detail: candidates
        .map((r) => `${r.id}[${r.status || "(none)"}${r.reasons.length ? " " + r.reasons.join(" ") : ""}]`)
        .join(" | "),
    };
  }
  return { ...shaped, state: "live" };
}

// ── rendering ─────────────────────────────────────────────────────────────────────────────────
function render(result, json) {
  const { state, goal, acs, judgeable, excluded, rows, code, detail, dataRoot } = result;
  if (json) {
    process.stdout.write(
      JSON.stringify({
        goal,
        verdict: state,
        code: code ?? null,
        dataRoot: dataRoot ?? null,
        acs,
        judgeable,
        excluded,
        detail: detail ?? null,
        rows: rows.map((r) => ({ id: r.id, status: r.status, excluded: r.excluded, reasons: r.reasons })),
      }) + "\n",
    );
  }
  if (state === "live") {
    if (!json) process.stdout.write(JSON.stringify({ goal, acs, judgeable, excluded }) + "\n");
    process.exit(0);
  }
  if (state === "unmet") {
    process.stderr.write(
      `UNMET: ${goal} has no live exit condition — all ${acs} AC record(s) are excluded, carry no criterion, sit in a non-live status, or name a carrier that does not resolve non-empty at ${dataRoot}: ${detail}\n`,
    );
    process.exit(1);
  }
  process.stderr.write(`NOT-EVALUATED: ${code}: ${detail}\n`);
  process.exit(3);
}

// ── entry ─────────────────────────────────────────────────────────────────────────────────────
function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(USAGE + "\n");
    process.exit(0);
  }
  render(readExitClosure({ goal: opts.goal, exclude: opts.exclude, root: opts.root }), opts.json);
}

// Only run when executed, so the tests can import the pure parts without side effects. Compared on
// REAL paths: `/home/...` and `/data/home/...` name the same file here (symlinked home), and a
// string compare would silently skip `main()` under one of the two spellings.
function invokedDirectly() {
  const arg = process.argv[1];
  if (!arg) return false;
  const self = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(path.resolve(arg)) === fs.realpathSync(self);
  } catch {
    return path.resolve(arg) === self;
  }
}

if (invokedDirectly()) main();
