// quay Core: shared frontmatter-store-base helper.
//
// Factored out of adr-store.js so a NEW sibling kind (document-store.js) can
// reuse the same parse/serialize/lockfile/filename-resolution mechanics
// WITHOUT coupling the two kinds' schemas together — each store still owns
// its own frontmatter keys, valid-status set, and view-model shape; only the
// generic "read/write a <id>[-<slug>].md file with a lockfile, safely" plumbing
// lives here. This mirrors adr-store.js's own header comment rationale for
// why ADR/task stores stay separate: shared MECHANICS, independent SCHEMAS.
//
// Every function here takes its target directory as an explicit parameter —
// no hardcoded `adr/`/`docs-managed/` path — so it is safely reusable by any
// number of sibling stores.

import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { reportCommitFailure } from "./store-commit.ts";
import type { CommitOutcome } from "./store-commit.ts";

/**
 * The ONE leading-frontmatter splitter (anchored, non-greedy, closes at the
 * FIRST `\n---` line). Exported because the SAME literal was duplicated in
 * quay-native's task store (`store.ts`), which already reads/writes through
 * this package — so the native store now imports this constant instead of
 * carrying a byte-identical copy (routine finding
 * `strip-leading-frontmatter-pair`, semantic-dedup-scan).
 *
 * Safe to share: the pattern has no `g`/`y` flag, so `.exec()` carries no
 * `lastIndex` state between callers.
 */
export const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

/**
 * Parse a raw file's `---\n<yaml>\n---\n<body>` shape.
 * @param {string} raw
 * @returns {{ frontmatter: object, body: string }}
 */
export function parseFrontmatter(raw) {
  const m = FRONTMATTER_RE.exec(raw);
  if (!m) throw new Error("malformed file: missing YAML frontmatter block");
  return { frontmatter: YAML.parse(m[1]) ?? {}, body: m[2] ?? "" };
}

/**
 * gap-task-write-duplicates-frontmatter: strip a LEADING `---…---` frontmatter
 * block from `body` before re-joining it with the freshly-serialized
 * frontmatter. The same defect the native task store's serialize() had: a body
 * that already carries a frontmatter block (the entire previous file content,
 * or a copy of its own frontmatter) would otherwise produce two frontmatter
 * blocks back-to-back — two `^id:`/`^status:` lines, two contradictory
 * statuses. Mirror of parseFrontmatter(): whatever that parse splits off at the
 * head must never be re-inserted here.
 * @param {string} body
 * @returns {string}
 */
export function stripLeadingFrontmatter(body) {
  const m = FRONTMATTER_RE.exec(body);
  return m ? (m[2] ?? "") : body;
}

/**
 * Serialize frontmatter + body back to the `---\n<yaml>\n---\n<body>` shape.
 * @param {object} frontmatter
 * @param {string} body
 * @returns {string}
 */
export function serializeFrontmatter(frontmatter, body) {
  return `---\n${YAML.stringify(frontmatter).trimEnd()}\n---\n${stripLeadingFrontmatter(body)}`;
}

/**
 * Build the per-kind `assertSafeStatus(status)` guard shared by every sibling
 * store (ADR / document / goal / meta). Those four bodies were identical apart
 * from the kind word and the VALID_* set, so only those two inputs stay
 * per-kind — the check itself lives here. The SCHEMA (which statuses are valid,
 * and the error's kind word) stays independent per kind; only the MECHANICS are
 * shared, matching this module's own header rule.
 *
 * `undefined` is allowed (status is optional on write); any other value must be
 * in `validStatuses` or the guard throws, enumerating the allowed set (hard
 * rule 3: report the actionable list, never a bare boolean).
 * @param {string} kind singular kind word used in the error message (e.g. "ADR")
 * @param {readonly string[]} validStatuses the kind's allowed status set
 * @returns {(status: string | undefined) => void}
 */
export function makeAssertSafeStatus(kind, validStatuses) {
  return function assertSafeStatus(status) {
    if (status !== undefined && !validStatuses.includes(status)) {
      throw new Error(`invalid ${kind} status "${status}" — must be one of ${validStatuses.join(", ")}`);
    }
  };
}

/**
 * Build the per-kind `assertSafeId(id)` guard shared by every sibling store
 * (ADR / document / goal / meta). Those four bodies were identical apart from
 * the kind word, the allowed id shape(s), and the human-readable shape text in
 * the error — so only those three inputs stay per-kind, exactly mirroring
 * `makeAssertSafeStatus` above. The SCHEMA (which ids are legal, and the error's
 * kind word) stays independent per kind; only the MECHANICS are shared.
 *
 * `idRe` is one RegExp or an array of them — a kind may accept more than one
 * shape (the goal store accepts `GOAL-NNN` or `AC-NNN`) — and the id passes when
 * it is a string matching ANY of them. `expected` is appended after "must match"
 * verbatim, so each store's existing error text (which its tests match) stays
 * byte-identical. The id is returned so the guard doubles as a pass-through.
 * @param {string} kind singular kind word used in the error message (e.g. "ADR")
 * @param {RegExp | readonly RegExp[]} idRe allowed id shape(s)
 * @param {string} expected human-readable shape text, e.g. "ADR-NNN (>=3 digits)"
 * @returns {(id: unknown) => string}
 */
export function makeAssertSafeId(kind, idRe, expected) {
  const allowed = Array.isArray(idRe) ? idRe : [idRe];
  return function assertSafeId(id) {
    if (typeof id !== "string" || !allowed.some((re) => re.test(id))) {
      throw new Error(`invalid ${kind} id ${JSON.stringify(id)}: must match ${expected}`);
    }
    return id;
  };
}

/**
 * Lowercase, collapse non-alphanumeric runs to '-', trim leading/trailing '-',
 * cap at 60 chars; falls back to `fallback` (default "adr") when the title is
 * empty/undefined so callers never emit a blank slug segment.
 *
 * gap-frontmatter-slugify-drops-non-ascii: "alphanumeric" is Unicode-aware
 * ([\p{L}\p{N}\p{M}], CJK included) — the old `[^a-z0-9]+` class treated EVERY
 * non-ASCII letter as a separator, so a mostly-Chinese title collapsed to its
 * stray ASCII fragments (a 40-char title became "store-kind"). Only genuinely
 * non-word characters (path separators, control chars, whitespace, punctuation,
 * '.') now collapse to '-'; length stays capped at 60 chars (≤ 240 UTF-8 bytes,
 * safely under the 255-byte filename limit).
 * @param {string} title
 * @param {string} [fallback]
 * @returns {string}
 */
export function slugify(title, fallback = "adr") {
  return (
    String(title || "")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/^-+|-+$/g, "") || fallback
  );
}

/**
 * Resolve the on-disk filename for a logical id within `dir`. Files are
 * `<id>-<slug>.md` but the logical id is `<id>`; matches `<id>.md` exactly or
 * `<id>-` as a prefix (the dash delimiter prevents e.g. `X-001` matching a
 * `X-0011-*.md` file). Returns null when no file matches.
 * @param {string} dir
 * @param {string} id
 * @returns {string|null}
 */
export function fileNameForId(dir, id) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
  return files.find((f) => f === `${id}.md` || f.startsWith(`${id}-`)) ?? null;
}

/** One malformed carrier file: its name and the parser's own message. */
export interface MalformedCarrierEntry {
  file: string;
  error: string;
}

/**
 * Inputs to {@link walkCarrierStore}. Only the per-kind SCHEMA stays with the
 * caller: the filename predicate, the parser (so each kind keeps its own error
 * wording), the view-model projection, and its filter predicates.
 */
export interface CarrierWalkOptions<TViewModel> {
  /** Directory holding the `<id>[-<slug>].md` carriers. */
  dir: string;
  /** Name-level collection predicate — `.md` is added by the walk. */
  filePredicate: (file: string) => boolean;
  /** The kind's own parser. Only a throw from HERE is collected as malformed. */
  parse: (raw: string) => { frontmatter: any; body: string };
  /** Project a parsed carrier into the kind's view model. */
  toViewModel: (frontmatter: any, body: string, updatedAt?: number) => TViewModel;
  /** Per-kind filter predicates; ALL must pass. */
  filters?: Array<(item: TViewModel) => boolean>;
  /** Runs over the FULL parseable list BEFORE filtering (see below). */
  postProcess?: (items: TViewModel[]) => void;
}

/**
 * The ONE tolerant carrier walk shared by the four Core stores (ADR /
 * document / goal / meta). Each store's `listWithMalformed()` used to carry a
 * byte-for-byte copy of this loop, differing only in the prefix, parser,
 * filter predicates and projection (routine finding
 * `store-listwithmalformed-four-copies`, semantic-dedup-scan):
 *
 *   readdir → name predicate → read → parse-in-try/catch collecting
 *   `{ file, error }` → stat mtime → toViewModel → filter → id-sort.
 *
 * Collect-vs-throw is decided by TYPE of failure, never by convenience:
 *   - `readdirSync` is NOT caught — a missing/unreadable carrier DIRECTORY
 *     throws; a loud failure must never degrade into an empty listing.
 *   - `readFileSync` is NOT caught — an unreadable FILE (EACCES/ENOENT) is a
 *     real read failure and still throws. It is not a parse failure.
 *   - ONLY `parse()` is caught → collected as a malformed entry.
 *
 * `postProcess` runs over the FULL parseable list BEFORE filtering — the goal
 * store derives goal progress/staleness that way (a filter must never change
 * what a rollup reads as — hard rule 3b). Filtering and the id sort run after
 * it, in that order, so every sibling's output ordering is identical.
 *
 * @param {CarrierWalkOptions<TViewModel>} options
 * @returns {{ items: TViewModel[], malformed: MalformedCarrierEntry[] }}
 */
export function walkCarrierStore<TViewModel extends { id?: unknown }>(
  options: CarrierWalkOptions<TViewModel>,
): { items: TViewModel[]; malformed: MalformedCarrierEntry[] } {
  const { dir, filePredicate, parse, toViewModel, filters = [], postProcess } = options;
  const malformed: MalformedCarrierEntry[] = [];
  const items: TViewModel[] = [];
  for (const f of fs.readdirSync(dir)) {
    if (!(f.endsWith(".md") && filePredicate(f))) continue;
    const p = path.join(dir, f);
    const raw = fs.readFileSync(p, "utf8");
    let parsed: { frontmatter: any; body: string } | null = null;
    try {
      parsed = parse(raw);
    } catch (err) {
      malformed.push({ file: f, error: (err as Error).message });
    }
    if (!parsed) continue;
    let updatedAt: number | undefined;
    try {
      updatedAt = fs.statSync(p).mtimeMs;
    } catch {
      /* optional mtime, same as the sibling get() */
    }
    items.push(toViewModel(parsed.frontmatter, parsed.body, updatedAt));
  }
  if (postProcess) postProcess(items);
  return {
    items: items
      .filter((item) => filters.every((matches) => matches(item)))
      .sort((a, b) => String(a.id).localeCompare(String(b.id))),
    malformed,
  };
}

/**
 * Inputs to {@link getCarrierById}. Only the per-kind SCHEMA stays with the
 * caller: the id gate (the store's own, the same one its write path uses), the
 * parser (so each kind keeps its own error wording) and the view-model
 * projection.
 */
export interface CarrierGetOptions<TViewModel> {
  /** Directory holding the `<id>[-<slug>].md` carriers. */
  dir: string;
  /** The store's own id gate — the SAME one its `write` path uses. */
  assertSafeId: (id: string) => void;
  /** The kind's own parser. A throw from HERE propagates (see below). */
  parse: (raw: string) => { frontmatter: any; body: string };
  /** Project a parsed carrier into the kind's view model. */
  toViewModel: (frontmatter: any, body: string, updatedAt?: number) => TViewModel;
}

/**
 * The ONE single-record read shared by the four Core stores (ADR / document /
 * goal / meta). Each store's `get(id)` used to carry a copy of this accessor —
 * assertSafeId → resolve filename → null-on-absent → read → parse → stat mtime
 * → toViewModel (routine finding `store-get-accessor-triplicate`,
 * semantic-dedup-scan). The ADR store differed only in passing its local
 * (kind-worded) `parse` wrapper; the goal store only in a projection that rides
 * its ledger evidence, then annotates staleness AFTER the read.
 *
 * Absent-vs-unreadable is decided by TYPE of failure, never by convenience
 * (hard rule 3b — "not evaluated" must never look like "not found"):
 *   - an id with NO matching carrier file → `null` — the caller's "not found";
 *   - an UNREADABLE file (`readFileSync` EACCES/ENOENT/EISDIR) → throws;
 *   - a MALFORMED carrier (the kind's own `parse` throws) → that error
 *     propagates. A file that exists but cannot be parsed is NOT absent.
 *   - ONLY the optional mtime is best-effort (`undefined` when stat fails) —
 *     the same tolerant shape `walkCarrierStore` rides along.
 *
 * @param {string} id
 * @param {CarrierGetOptions<TViewModel>} options
 * @returns {TViewModel|null}
 */
export function getCarrierById<TViewModel>(
  id: string,
  options: CarrierGetOptions<TViewModel>,
): TViewModel | null {
  const { dir, assertSafeId, parse, toViewModel } = options;
  assertSafeId(id);
  const file = fileNameForId(dir, id);
  if (!file) return null;
  const p = path.join(dir, file);
  const { frontmatter, body } = parse(fs.readFileSync(p, "utf8"));
  let updatedAt: number | undefined;
  try {
    updatedAt = fs.statSync(p).mtimeMs;
  } catch {
    /* optional mtime, same as the sibling walk */
  }
  return toViewModel(frontmatter, body, updatedAt);
}

/** What the spine already read from disk, handed to a kind's `apply` hook. */
export interface CarrierWriteState {
  /** The carrier file that already exists for this id, or null when this write CREATES it. */
  existingFile: string | null;
  /** The status on disk BEFORE this write (undefined when absent/unset) — how the commit ACTION
   *  distinguishes a status flip from a plain field update. */
  prevStatus: string | undefined;
}

/**
 * Inputs to {@link writeCarrier}. Only the per-kind SCHEMA stays with the caller: the id/status
 * gates, the ordered owned frontmatter keys, the `apply` hook that merges this write's fields, the
 * slug fallback, the commit DECLARATION (dir + kind label), and the projection read back out.
 */
export interface CarrierWriteOptions<TViewModel> {
  /** Directory holding the `<id>[-<slug>].md` carriers. */
  dir: string;
  /** Logical id (gated by the kind's own `assertSafeId` before disk is touched). */
  id: string;
  /** The store's own id gate — the SAME one its read path uses. */
  assertSafeId: (id: unknown) => unknown;
  /** The store's own status gate — the SAME one its read path uses. */
  assertSafeStatus: (status: string | undefined) => void;
  /** The status this write requests, if any (gated before the lock is taken). */
  status?: string;
  /** The kind's owned frontmatter keys IN SERIALIZATION ORDER. Any key not listed here is
   *  reserved/unknown and is appended verbatim, after the owned ones. */
  ownedKeys: readonly string[];
  /** Fallback slug segment when the title is empty, e.g. "adr" | "doc" | "meta". */
  slugFallback: string;
  /** The kind's own parser (so each kind keeps its own error wording). Default: parseFrontmatter. */
  parse?: (raw: string) => { frontmatter: any; body: string };
  /** The kind's SCHEMA: merge THIS write's fields onto the loaded frontmatter. The spine has
   *  already set `id`; the hook owns every other key, including the kind's status default. */
  apply: (frontmatter: any, state: CarrierWriteState) => void;
  /** Body for this write; `undefined` keeps the body already on disk. */
  body?: string;
  /** The kind's commit DECLARATION (SPEC §4): write `fileName` for `id` with `action` to the
   *  branch it lands on. Each store passes `commitKindFile(<kind>Dir, fileName, id, action,
   *  <kind>)`, which is where its kind label + propagation strategy live. */
  commit: (fileName: string, action: string) => CommitOutcome;
  /** The store's own name, used ONLY in the stderr line when the commit genuinely fails. */
  storeLabel: string;
  /** The kind's own `get` — the view model returned by a successful write. */
  readBack: () => TViewModel | null;
}

/**
 * The ONE carrier write spine shared by the frontmatter-backed Core stores (ADR / document / meta).
 * Each store's `write()` used to carry a ~45-line copy of it, differing ONLY in its schema and kind
 * label (routine finding `store-write-spine-triplicated`, semantic-dedup-scan):
 *
 *   gate id/status → lock → resolve existing file → read+parse → merge owned keys →
 *   order owned-first → write → derive action → commit → report → read back
 *
 * Two properties this extraction exists to hold, beyond the missing copy count:
 *
 *  1. The COMMIT-OUTCOME CHECK is now unconditional. Before, only the meta copy inspected
 *     `commitKindFile`'s four-state result, so an adr or docs commit that genuinely FAILED returned
 *     exactly what a clean write returns — the write on disk, no error, no branch — while the meta
 *     copy said so on stderr. `reportCommitFailure` is called for every kind here, so "failed" can
 *     no longer be silent for one kind while it is loud for a sibling (硬规则 3b).
 *  2. The commit-flood guard stays intact: a write whose bytes are IDENTICAL to HEAD is restored to
 *     HEAD and reports `unchanged` — it is NOT an error and does NOT log (N no-op rounds ⇒ 0
 *     commits, 1 real change ⇒ 1 commit). Repo-less roots are `not-in-git`, also a silent no-op.
 *
 * ⛔ The kind still declares WHERE it commits (`commit`) and WHAT its schema is (`apply`,
 * `ownedKeys`, `slugFallback`) — those are per-kind facts, not mechanics. Everything else is shared.
 *
 * Errors propagate as they do on the read path: an unreadable/malformed EXISTING carrier throws (a
 * file that exists but cannot be parsed is not "absent", so it must never be silently overwritten).
 *
 * @param {CarrierWriteOptions<TViewModel>} options
 * @returns {TViewModel|null} the kind's own projection of the record just written
 */
export function writeCarrier<TViewModel>(
  options: CarrierWriteOptions<TViewModel>,
): TViewModel | null {
  const {
    dir,
    id,
    assertSafeId,
    assertSafeStatus,
    status,
    ownedKeys,
    slugFallback,
    parse = parseFrontmatter,
    apply,
    body,
    commit,
    storeLabel,
    readBack,
  } = options;
  assertSafeId(id);
  assertSafeStatus(status);
  return withFileLock(dir, id, () => {
    const existingFile = fileNameForId(dir, id);
    let frontmatter: Record<string, any> = {};
    let existingBody = "";
    if (existingFile) {
      const parsed = parse(fs.readFileSync(path.join(dir, existingFile), "utf8"));
      frontmatter = { ...parsed.frontmatter };
      existingBody = parsed.body;
    }
    const prevStatus = typeof frontmatter.status === "string" ? frontmatter.status : undefined;
    // The id is part of the SPINE: every kind names its carrier by id. Everything else is schema.
    frontmatter.id = id;
    apply(frontmatter, { existingFile, prevStatus });
    // Order owned keys first for readable files; keep reserved/unknown keys after, verbatim.
    const owned = new Set(ownedKeys);
    const ordered: Record<string, any> = {};
    for (const k of ownedKeys) {
      if (frontmatter[k] !== undefined) ordered[k] = frontmatter[k];
    }
    for (const k of Object.keys(frontmatter)) {
      if (!owned.has(k)) ordered[k] = frontmatter[k];
    }
    const finalBody = body !== undefined ? body : existingBody;
    // Keep the existing filename on edit (no orphan); derive a slug on create.
    const fileName = existingFile ?? `${id}-${slugify(frontmatter.title, slugFallback)}.md`;
    fs.writeFileSync(path.join(dir, fileName), serializeFrontmatter(ordered, finalBody), "utf8");
    // Action semantics (gap-store-commit-action-and-actor AC1): create / status flip / field
    // update are distinguishable in the commit subject — never fixed prose.
    const action = !existingFile
      ? "create"
      : (prevStatus !== undefined && prevStatus !== frontmatter.status
        ? `status ${prevStatus}→${frontmatter.status}`
        : "update");
    reportCommitFailure(commit(fileName, action), storeLabel, id);
    return readBack();
  });
}

const STALE_LOCK_MS = 5000;
const LOCK_TIMEOUT_MS = 3000;

/**
 * The lockfiles THIS process currently holds (absolute paths). Tracked so a signal handler can
 * release them — a SIGKILL (or a crash) cannot run `withFileLock`'s `finally`, and the leftover
 * `<dir>/<id>.lock` then blocks the mechanical fan-in's ff forever (it is an untracked file in the
 * main checkout, and `cleanTreeCheck` refuses on it).
 *
 * (tasks/gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks —
 * measured on four host projects: a driver-side SIGKILL inside `withFileLock` orphans the lock.)
 */
const heldLockPaths = new Set<string>();

/** Remove every lockfile this process holds and forget them. Best-effort (a lock already gone is not
 *  an error). Exported so the CLI entry can call it from a signal handler. */
export function releaseHeldLocks() {
  for (const lockPath of heldLockPaths) {
    try {
      fs.rmSync(lockPath, { force: true });
    } catch {
      /* best effort — a lock already removed is not an error */
    }
  }
  heldLockPaths.clear();
}

/**
 * Install a signal handler that releases this process's held lock(s) then exits. ⛔ Call this ONLY
 * from a CLI ENTRY point (a short-lived child a driver may SIGTERM), NOT from the shared base's
 * module scope: installing it in a long-lived process (the MCP server, the web UI) would replace
 * that process's own SIGTERM shutdown with an immediate lock-release + exit.
 *
 * (tasks/gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks):
 * the goal driver's earlier hard-coded SIGKILL pre-empted the child's own deadline; with SIGTERM
 * preferred, a child that is NOT blocked in a synchronous spawn gets to release its lock here.
 *  A child that IS blocked (the common case — it is running the criterion) defers the handler; the
 *  driver's SIGTERM→grace→SIGKILL then fires, and the DRIVER removes the lock by pid (see
 *  goal-driver.ts). This handler is the non-blocked half of that pair, not the guarantee.
 * @param {"SIGTERM" | "SIGINT"} [signal]
 */
export function installLockReleaseOnSignal(signal = "SIGTERM") {
  process.on(signal, () => {
    releaseHeldLocks();
    process.exit(signal === "SIGINT" ? 130 : 143);
  });
}

/**
 * Run `fn` while holding an exclusive per-id lockfile inside `dir`
 * (`<dir>/<id>.lock`), recovering a stale lock (older than STALE_LOCK_MS) and
 * always releasing the lock afterward, even if `fn` throws.
 * @param {string} dir
 * @param {string} id
 * @param {() => any} fn
 * @returns {any}
 */
export function withFileLock(dir, id, fn) {
  const lockPath = path.join(dir, `${id}.lock`);
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  for (;;) {
    try {
      const fd = fs.openSync(lockPath, "wx");
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
          fs.rmSync(lockPath, { force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() > deadline) throw new Error(`timed out acquiring lock for ${id} in ${dir}`);
    }
  }
  heldLockPaths.add(lockPath);
  try {
    return fn();
  } finally {
    heldLockPaths.delete(lockPath);
    fs.rmSync(lockPath, { force: true });
  }
}

/** Read the pid recorded in a lockfile, or null when the file is absent/unreadable/holds no number.
 *  The pid is what makes "remove the lock THIS driver child orphaned" a safe operation: a lock now
 *  held by a DIFFERENT (live) process must never be removed. Exported for the driver-side cleanup. */
export function readLockPid(lockPath) {
  try {
    const n = Number(fs.readFileSync(lockPath, "utf8").trim());
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}
