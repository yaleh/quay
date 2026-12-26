// git-blob-parse-cache.ts — THE blob-OID-keyed persistent cache (one implementation, two read faces).
//
// ── WHY THIS MODULE EXISTS ───────────────────────────────────────────────────────────────────────
// A git ref is CONTENT-ADDRESSED: "develop at OID X" always has byte-identical blobs. So the parse
// (or the raw text) of `<ref>:tasks/<id>.md` never has to be derived twice for the same blob OID.
// `plugin/scripts/ready-pool-check.ts` has shipped exactly that cache since
// tasks/gap-ready-pool-check-is-o-pool-size-and-costs-as-much-as-the-whole-suite (`git ls-tree`
// NAMES the OIDs — 28 ms for 2,141 files — and only the OIDs the cache does not carry are read via
// ONE batched `git cat-file --batch`, 5,100 ms for the same files). That task's own AC registered
// `packages/quay-native/src/store.ts`'s read face (`list()` / `queryPage()`) as the UNFIXED sibling
// (硬规则 5b): it re-read every task blob on every query, so `task_list({pageSize:1})` cost
// 3,639 ms on the 3,698-task real store while returning 3,371 bytes (tasks/gap-task-read-authority-
// ref-batch-reread-per-page).
//
// This module is that cache EXTRACTED, not a second one: the plugin layer imports it forward
// (`plugin/scripts/ready-pool-check.ts` → `packages/quay/src/kernel/`), and the product store
// imports it in-package (`packages/quay-native/src/store.ts` → `../../quay/src/kernel/`), the same
// direction `kernel/frontmatter.ts` / `kernel/task-shape-artifacts.ts` already take. `kernel/` may
// import nothing outside `kernel/` except bare specifiers (`node:*`, npm) — pinned by
// `plugin/scripts/import-graph-check.ts`'s conditional fourth rule.
//
// ⛔ WHAT THIS DOES **NOT** CHANGE — the invariant the cache must not break (硬规则 4b,
// tasks/gap-dispatch-reads-stale-main-checkout-task-status): the single-source DISPATCH READ still
// comes from the ref, never from the working-tree disk. The cache holds the derivation of blobs AT
// THE REF; the disk is consulted for exactly the same case as before (an id the ref does not carry).
// Nothing here reads a task status off the disk, and there is no mtime/TTL: the key is git object
// identity, so a ref advance re-reads exactly the blobs that commit changed and nothing else.
//
// ⛔ FAIL-SOFT, ALWAYS: every cache read is a hit or a miss — never a source of truth. An absent,
// truncated, corrupt or version-drifted cache file, a git failure, a non-git root, a ref without
// `tasks/`: each falls back to the pre-fix uncached path, which stays reachable verbatim. A wrong
// cache can therefore only ever cost TIME, never correctness (the only way it could is by returning
// a value for content that is not that content — which content addressing makes structurally
// impossible).
//
// ── FOUR STATES, ⛔ NOT COLLAPSED (硬规则 3/3b) ───────────────────────────────────────────────────
// `blobCacheReading()` reports what the LAST cache read was, as a value — and `absent` /
// `unreadable` / `corrupt` / `version-drift` are distinct from each other and from `hit` /
// `cold-miss` / `disabled` / `non-git-root`. A cache that reported only "miss" would make "there
// was no cache file yet" indistinguishable from "the cache is damaged and is being silently
// rebuilt" — the exact collapse the read face's own four-state contract forbids.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

/** Cache directory name under `<git-common-dir>/`. ⛔ KEEP IT STABLE: renaming it orphans every
 *  existing cache (the ready-pool cache has been living there since 2026-10; a rename would make
 *  the next poll re-read + re-parse the whole store). */
export const BLOB_CACHE_DIR_NAME = "quay-ready-pool-cache";

/** Cache payload version. A file whose `v` is not this value is a MISS (version-drift), never a
 *  partially-believed structure. */
export const BLOB_CACHE_VERSION = 1;

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// GIT SPAWN INSTRUMENT
//
// Every git spawn this module makes goes through `blobCacheGitExec()`, which — when
// `QUAY_GIT_EXEC_LOG` names a file — appends ONE JSON line per spawn `{tag, argv}`. That log is the
// counting fixture's instrument (`plugin/test/ready-pool-check-git-exec-count.test.mjs`,
// `plugin/test/ready-pool-check-s22.test.mjs`'s `countGitBlobReads`), never a wall-clock inference
// and never a monkey-patched `child_process`.
//
// ⛔ DECLARED MIRROR of `plugin/scripts/checker-cost.ts`'s `gitExec` (same env var, same line shape,
// same "a failed log write must not change the run"): the kernel cannot import `plugin/**` (that is
// a reverse edge, forbidden by the kernel boundary rule), so the six-line instrument is duplicated
// here on purpose rather than reached across the layer. Change one and change the other.
// ⛔ Unset `QUAY_GIT_EXEC_LOG` ⇒ one string compare per spawn, no I/O, no behaviour change.
// ═════════════════════════════════════════════════════════════════════════════════════════════════
let _spawnCount = 0;
const _spawnTags = new Map<string, number>();

/** Run one git subprocess through the accounting instrument (the only sanctioned spawn here). */
export function blobCacheGitExec(
  tag: string,
  args: string[],
  opts: { input?: string; encoding?: BufferEncoding; maxBuffer?: number; timeout?: number; stdio?: unknown } = {},
): Buffer | string {
  _spawnCount += 1;
  _spawnTags.set(tag, (_spawnTags.get(tag) ?? 0) + 1);
  const logFile = process.env.QUAY_GIT_EXEC_LOG;
  if (logFile) {
    try {
      fs.appendFileSync(logFile, `${JSON.stringify({ tag, argv: args })}\n`);
    } catch {
      /* the log is an instrument; a failed write must not change the run */
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- execFileSync's overloads do not
  // narrow on a spread options object; the call sites type their own results.
  return execFileSync("git", args, opts as any);
}

/** How many git processes this module spawned in this process (per-tag breakdown). */
export function blobCacheGitExecTags(): Record<string, number> {
  return Object.fromEntries(_spawnTags);
}

/** Reset the in-process spawn counters (tests; a CLI process starts at zero anyway). */
export function resetBlobCacheGitExec(): void {
  _spawnCount = 0;
  _spawnTags.clear();
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// CACHE LOCATION
//
// The cache lives in the repo's GIT DIR (`<git-common-dir>/quay-ready-pool-cache/`), not in `.quay/`.
// Two reasons, both load-bearing:
//   1. It keeps the WORKING TREE CLEAN. `.quay/` files are gitignored ONE BY ONE, so a new carrier
//      there shows up as an untracked `?? .quay/` until someone edits .gitignore — which is a real
//      behaviour change for every consumer that reads `git status --porcelain`.
//   2. It is the right home semantically: the cache is keyed by GIT OBJECT IDENTITY, which lives in
//      that same git dir. Worktrees share the common dir, so a worktree cache-hits on the entries
//      the main checkout parsed (the object store is shared) — which is what object-addressed
//      caching means.
// Non-git root (or no common dir) ⇒ null ⇒ every caller takes the uncached path.
// ═════════════════════════════════════════════════════════════════════════════════════════════════
const _gitCacheDirs = new Map<string, string | null>();

/** `<git-common-dir>/quay-ready-pool-cache` for `root`, or null when `root` is not a git work tree.
 *  Memoized — at most one `rev-parse` per process per root. */
export function blobCacheDir(root: string): string | null {
  if (_gitCacheDirs.has(root)) return _gitCacheDirs.get(root) ?? null;
  let dir: string | null = null;
  try {
    const out = (
      blobCacheGitExec("common-dir", ["-C", root, "rev-parse", "--git-common-dir"], {
        encoding: "utf8",
        timeout: 30_000,
        stdio: ["ignore", "pipe", "ignore"],
      }) as string
    ).trim();
    if (out) {
      dir = path.join(path.resolve(root, out), BLOB_CACHE_DIR_NAME);
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch {
    dir = null;
  }
  _gitCacheDirs.set(root, dir);
  return dir;
}

/** Cache file path under the git dir, or null when the root is not a git work tree (uncached). */
export function blobCacheFile(root: string, name: string): string | null {
  const dir = blobCacheDir(root);
  return dir ? path.join(dir, name) : null;
}

/** Drop the memoized cache-dir map (tests: a fixture may reuse a path after `rm -rf`). */
export function resetBlobCacheMemo(): void {
  _gitCacheDirs.clear();
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// CACHE READ / WRITE — and the READING that makes a miss distinguishable from damage
// ═════════════════════════════════════════════════════════════════════════════════════════════════

/** What the last cache read was. ⛔ Every value is a DISTINCT outcome (硬规则 3b). */
export type BlobCacheState =
  | "hit" // every requested OID was already cached
  | "cold-miss" // at least one requested OID had to be read from git
  | "disabled" // the caller's kill-switch is off ⇒ uncached path, by design
  | "non-git-root" // no git common dir ⇒ there is nowhere to put a cache
  | "absent" // no cache file yet (first run)
  | "unreadable" // the file exists but the read failed (permissions, IO)
  | "corrupt" // the file is not JSON / not the expected shape
  | "version-drift"; // the file is a different payload version

export interface BlobCacheReading {
  state: BlobCacheState;
  file: string | null;
  /** Entries the file carried (0 when there was no readable file). */
  entries: number;
  /** Human-readable detail for the non-`hit` states (never a value the caller can mistake for data). */
  detail: string | null;
}

let _lastReading: BlobCacheReading | null = null;

/** The reading of the MOST RECENT cache operation in this process, or null when none ran yet. */
export function lastBlobCacheReading(): BlobCacheReading | null {
  return _lastReading;
}

/** Reset the last-reading diagnostic (tests; nothing else depends on it). */
export function resetBlobCacheReadings(): void {
  _lastReading = null;
}

/** Record a hit served WITHOUT touching the cache file — a caller that memoizes the ref read in
 *  process (keyed by commit OID) still has to report what the read was, or "no file read" would be
 *  the only distinguishable state and a memoized poll would be indistinguishable from a cold one
 *  (硬规则 3b). */
export function noteBlobCacheInProcessHit(entries: number): void {
  noteReading("hit", null, entries, "in-process-memo");
}

function noteReading(state: BlobCacheState, file: string | null, entries = 0, detail: string | null = null): void {
  _lastReading = { state, file, entries, detail };
}

/** One VERSIONED-JSON cache-file read, with the failure modes KEPT APART, GENERIC over the payload
 *  shape. ⛔ It deliberately does NOT require `entries`: `<git-common-dir>/quay-ready-pool-cache/`
 *  holds three payloads side by side, and only ONE of them (the blob cache) is keyed by blob OID.
 *  `ready-pool-check.ts`'s backoff state (`{v,key,streak,at,report}`) and history index
 *  (`{v,refOid,commits,byPath}`) are versioned JSON too — requiring `entries` here read them as
 *  `corrupt` (a real regression: every tick became a full derivation, `backoff.mode` never
 *  `cache-hit`; `plugin/test/ready-pool-check-git-exec-count.test.mjs` AC2/AC3/AC5 went red).
 *  The entries-shape requirement lives in `readBlobCacheJson` (below), where it belongs.
 *  缺值 = 未查 (硬规则 6): anything doubtful is a miss, never a partially-believed structure. */
export function readVersionedCacheJson(file: string, version: number): {
  value: { v: number; sig?: string; entries?: Record<string, unknown>; _bytes?: number } | null;
  state: BlobCacheState;
  detail: string | null;
} {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return { value: null, state: code === "ENOENT" ? "absent" : "unreadable", detail: code ?? "read-failed" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { value: null, state: "corrupt", detail: "not-json" };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { value: null, state: "corrupt", detail: "not-an-object" };
  }
  const record = parsed as { v?: unknown };
  if (record.v !== version) {
    return { value: null, state: "version-drift", detail: `want=${version} got=${String(record.v)}` };
  }
  // The ON-DISK size, for the self-healing cap check (never re-serialized to measure).
  return {
    value: { ...(parsed as { v: number; sig?: string; entries?: Record<string, unknown> }), _bytes: Buffer.byteLength(text, "utf8") },
    state: "hit",
    detail: null,
  };
}

/** The BLOB-cache reader: `readVersionedCacheJson` PLUS the payload-shape check only this cache can
 *  make (its entries are keyed by blob OID, so `entries` must be an object). A file that carries a
 *  version but no entries is `corrupt` HERE — ⛔ not in the generic reader, which the backoff/history
 *  payloads also use. */
export function readBlobCacheJson(file: string, version: number): {
  value: { v: number; sig?: string; entries?: Record<string, unknown>; _bytes?: number } | null;
  state: BlobCacheState;
  detail: string | null;
} {
  const reading = readVersionedCacheJson(file, version);
  if (reading.value === null) return reading;
  const entries = reading.value.entries;
  if (!entries || typeof entries !== "object") {
    return { value: null, state: "corrupt", detail: "entries-not-an-object" };
  }
  return reading;
}

/** Write a cache file atomically (tmp + rename) so a concurrent reader never sees a half-written
 *  file; every failure is swallowed — losing the cache costs time, never correctness.
 *
 *  ⛔ This is the RAW-TEXT variant (the caller serializes, because the size cap is measured on the
 *  encoded bytes). `write-json-atomic.ts writeJsonAtomic` pretty-prints and would double the file
 *  for no benefit — the same reason `init/atomic-write.ts writeFileAtomic` is a separate text
 *  writer rather than an absorbed copy. */
export function writeBlobCacheJsonSerialized(file: string, text: string): void {
  try {
    const dir = path.dirname(file);
    // Created only when missing (never `recursive` blindly: a recursive mkdir under a /proc-style
    // path hangs), and a failure here just means no cache, never a wrong answer.
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch {
    /* fail-soft: the uncached path is always available */
  }
}

/** As `writeBlobCacheJsonSerialized`, for a value the caller did not need to size. */
export function writeBlobCacheJson(file: string, value: unknown): void {
  writeBlobCacheJsonSerialized(file, JSON.stringify(value));
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// GIT READS — the CHEAP half (name the content) and the EXPENSIVE half (read it), both batched
// ═════════════════════════════════════════════════════════════════════════════════════════════════

/** `{ id -> blobOid }` for `*.md` directly under `relTasksDir` at `ref`, in ONE `git ls-tree -r`.
 *  This is the CHEAP half of the ref read: it NAMES the content without reading a single blob,
 *  which is what lets the cache be keyed by blob OID instead of by ref tip — so a ref advance only
 *  invalidates the blobs that commit actually changed.
 *
 *  `-z` (NUL-separated) is load-bearing: the default newline-separated form C-quotes non-ASCII
 *  paths, and this repository's `tasks/` carries many (hard rule 5b's path-predicate family).
 *  Returns null on any git failure (the caller falls back to the uncached batched read). */
export function listRefTaskBlobs(gitRoot: string, relTasksDir: string, ref: string): Map<string, string> | null {
  let out: string;
  try {
    out = (
      blobCacheGitExec(
        "ls-tree-tasks",
        ["-C", gitRoot, "-c", "core.quotepath=false", "ls-tree", "-r", "-z", "--full-tree", ref, "--", relTasksDir === "" ? "." : relTasksDir],
        { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 30_000, stdio: ["ignore", "pipe", "ignore"] },
      ) as string
    );
  } catch {
    return null;
  }
  const prefix = relTasksDir === "" ? "" : `${relTasksDir}/`;
  const blobs = new Map<string, string>();
  for (const entry of out.split("\0")) {
    if (entry === "") continue;
    // `<mode> SP <type> SP <object> TAB <path>`
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const meta = entry.slice(0, tab).split(" ");
    if (meta[1] !== "blob") continue;
    const filePath = entry.slice(tab + 1);
    if (!filePath.startsWith(prefix)) continue;
    const rest = filePath.slice(prefix.length);
    // Direct children only: a nested `tasks/x/y.md` is not a task id.
    if (rest.includes("/") || !rest.endsWith(".md")) continue;
    const id = rest.slice(0, -".md".length);
    if (id === "") continue;
    blobs.set(id, meta[2]);
  }
  return blobs;
}

const SEP = Buffer.from("\n", "utf8");

/**
 * Read `git cat-file --batch`'s multi-object output. Each entry is
 *   `<oid> <type> <size>\n<content>\n`      — object exists
 *   `<name> missing\n`                       — object/path does not exist
 * Returns `<input name> → content | null` (null = missing). Sliced by BYTES (size is a byte count,
 * so UTF-8 content cannot use character offsets).
 */
export function parseCatFileBatch(buf: Buffer, names: readonly string[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  let pos = 0;
  for (const name of names) {
    const nl = buf.indexOf(SEP, pos);
    if (nl < 0) {
      out.set(name, null);
      break;
    }
    const header = buf.subarray(pos, nl).toString("utf8");
    if (header.endsWith(" missing")) {
      out.set(name, null);
      pos = nl + 1;
      continue;
    }
    const parts = header.split(" ");
    const size = Number.parseInt(parts[parts.length - 1] ?? "", 10);
    if (!Number.isFinite(size) || size < 0) {
      out.set(name, null);
      pos = nl + 1;
      continue;
    }
    const start = nl + 1;
    out.set(name, buf.subarray(start, start + size).toString("utf8"));
    pos = start + size + 1; // skip the trailing newline after the object body
  }
  return out;
}

/** Read blobs BY OID in ONE `git cat-file --batch` process. OIDs (not `<ref>:<path>` specifiers)
 *  are the input because the cache already named the content — resolving the path again would pay
 *  for a tree walk the caller has done. Returns null on git failure; a missing OID maps to null
 *  (a concurrent gc/prune), which the caller treats as "not at the ref". */
export function readBlobsByOid(gitRoot: string, oids: readonly string[]): Map<string, string | null> | null {
  if (oids.length === 0) return new Map();
  let buf: Buffer;
  try {
    buf = blobCacheGitExec("cat-file-blobs", ["-C", gitRoot, "cat-file", "--batch"], {
      input: `${oids.join("\n")}\n`,
      maxBuffer: 64 * 1024 * 1024,
      timeout: 60_000,
      stdio: ["pipe", "pipe", "ignore"],
    }) as Buffer;
  } catch {
    return null;
  }
  return parseCatFileBatch(buf, oids);
}

/** `git rev-parse --verify <ref>^{commit}` → OID, or null. */
export function resolveCommitOid(gitRoot: string, ref: string): string | null {
  try {
    const out = (
      blobCacheGitExec("resolve-oid", ["-C", gitRoot, "rev-parse", "--verify", "-q", `${ref}^{commit}`], {
        encoding: "utf8",
        timeout: 30_000,
        stdio: ["ignore", "pipe", "ignore"],
      }) as string
    ).trim();
    return out || null;
  } catch {
    return null;
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// THE CACHE ITSELF
// ═════════════════════════════════════════════════════════════════════════════════════════════════

/** Order-independent signature of a key SET (not its values), so a readdir-ordering change is not
 *  mistaken for a content change (and so an unchanged poll can skip the write entirely).
 *  EXPORTED because it is the ONE implementation: `plugin/scripts/ready-pool-check.ts` imports it
 *  for its backoff change key + entry-set cache instead of carrying a second copy. */
export function keySetSignature(keys: readonly string[]): string {
  const sorted = [...keys].sort();
  let h = 0;
  for (const k of sorted) for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) | 0;
  return `${sorted.length}:${h}`;
}

export interface BlobParseCacheOptions<V> {
  /** The git work-tree root the blobs are read from. */
  gitRoot: string;
  /** `tasks` (POSIX, relative to `gitRoot`); `""` when the store IS the root. */
  relTasksDir: string;
  /** The ref (or OID) whose blobs are being read. */
  ref: string;
  /** `"all"` = every task id the ref carries (the store read face); an array = a SUBSET poll. */
  ids: "all" | readonly string[];
  /** Cache file name under `<git-common-dir>/quay-ready-pool-cache/`. */
  cacheFileName: string;
  /** Payload version (a mismatch is a miss, never a partially-believed structure). */
  version: number;
  /** Caller's kill-switch (the negative control's seam). */
  enabled: boolean;
  /** Byte cap for the cache file (per call, so a test can drive it small). */
  maxBytes: number;
  /** Derive the cached value from one blob's text. Called ONLY on a miss. */
  parse: (text: string) => V;
  /** Optional de-aliasing: two ids whose files are byte-identical share one blob OID and therefore
   *  one parsed object. Callers that hand the value to code which STAMPS fields onto it (the
   *  ready-pool analysis does) must pass `structuredClone` here so the last id cannot win. */
  clone?: (value: V) => V;
}

/** PARSE-CACHED task-store read at a git ref. Returns a Map over the ids PRESENT at the ref
 *  (absent ids stay absent, so the caller's working-tree fallback is unchanged).
 *
 *  Content key = the blob OID. Two polls against an unchanged ref share every entry; a ref that
 *  moved by one task re-reads and re-parses exactly one file. The cache file is pruned to the OIDs
 *  this poll actually referenced and rewritten only when that key set changed (so the steady state
 *  is a pure read — one `ls-tree` + one JSON.parse).
 *
 *  `blobs` is the CALLER'S `listRefTaskBlobs()` result: the failure fold differs per caller (the
 *  store read face must report `not-evaluated`, the ready-pool analysis falls back to its uncached
 *  batched read), so this function never decides what a git failure means. */
export function loadBlobParseCache<V>(opts: BlobParseCacheOptions<V>, blobs: Map<string, string>): Map<string, V> {
  const { gitRoot, ref, cacheFileName, version, enabled, maxBytes, parse, clone } = opts;
  const uncached = (state: BlobCacheState, detail: string | null): Map<string, V> => {
    const out = new Map<string, V>();
    const oids = [...blobs.values()];
    const texts = readBlobsByOid(gitRoot, oids) ?? new Map<string, string | null>();
    for (const [id, oid] of blobs) {
      const text = texts.get(oid);
      // A null here is a concurrent gc/prune — "not at the ref", exactly like an absent id.
      if (typeof text === "string") out.set(id, parse(text));
    }
    noteReading(state, null, out.size, detail);
    return out;
  };
  if (!enabled) return uncached("disabled", "kill-switch");

  const file = blobCacheFile(gitRoot, cacheFileName);
  if (!file) return uncached("non-git-root", gitRoot);
  const prev = readBlobCacheJson(file, version);
  // `absent` is the FIRST RUN — an empty cache that must be POPULATED, not a reason to bypass the
  // cache (bypassing it here would mean the file is never written and every call stays cold). Only
  // a cache that EXISTS but cannot be trusted falls back to the uncached path.
  if (prev.value === null && prev.state !== "absent") return uncached(prev.state, prev.detail);
  const cached = prev.value ?? { v: version, entries: {}, _bytes: 0 };
  const prevEntries = (cached.entries ?? {}) as Record<string, V>;

  const wanted = opts.ids === "all" ? [...blobs.keys()] : opts.ids;
  const out = new Map<string, V>();
  const keep: Record<string, V> = {}; // oid -> value (what gets written back)
  const oidOf = new Map<string, string>(); // id -> oid, for the ids the ref carries
  const missing = new Set<string>(); // OIDs whose blob content is not in the cache yet
  for (const id of wanted) {
    const oid = blobs.get(id);
    if (!oid) continue; // not at the ref ⇒ caller falls back to the working tree
    oidOf.set(id, oid);
    // `Object.hasOwn`, not truthiness: a cached value may legitimately be falsy.
    if (Object.hasOwn(prevEntries, oid)) {
      out.set(id, prevEntries[oid]);
      keep[oid] = prevEntries[oid];
    } else {
      missing.add(oid);
    }
  }

  if (missing.size > 0) {
    const texts = readBlobsByOid(gitRoot, [...missing]) ?? new Map<string, string | null>();
    for (const [id, oid] of oidOf) {
      if (!missing.has(oid)) continue;
      const text = texts.get(oid);
      if (typeof text !== "string") continue;
      const parsed = parse(text);
      out.set(id, parsed);
      keep[oid] = parsed;
    }
  }

  // De-alias shared blobs (see `clone` above).
  if (clone) {
    const firstHolder = new Map<string, string>();
    for (const id of [...out.keys()]) {
      const oid = oidOf.get(id) as string;
      if (firstHolder.has(oid)) out.set(id, clone(out.get(id) as V));
      else firstHolder.set(oid, id);
    }
  }

  // KEEP THE UNION, not just this poll's ids. Pruning to this poll's ids is only equivalent when the
  // caller always names the whole store — a caller that names a SUBSET (a scoped analysis, a test)
  // would then evict the other entries and force the next full poll to re-read them all.
  const union: Record<string, V> = { ...prevEntries, ...keep };
  const entries = Object.keys(union);
  const overCap = (cached._bytes ?? 0) > maxBytes;
  if (missing.size > 0 || keySetSignature(entries) !== cached.sig || (overCap && entries.length > Object.keys(keep).length)) {
    const payload: { v: number; sig: string; entries: Record<string, V> } = { v: version, sig: keySetSignature(entries), entries: union };
    // SIZE CAP: over the cap, drop the entries this poll did NOT use (oldest insertion first — JSON
    // preserves insertion order for string keys). Never drops an entry this poll asked for: a poll
    // whose own set exceeds the cap leaves the file over the cap, which is the correct trade (a
    // slightly fat cache beats a poll that cannot answer). Dropped in CHUNKS sized from the measured
    // average entry — deleting one entry per re-stringify would be O(n²) on a multi-MB file.
    let serialized = JSON.stringify(payload);
    if (serialized.length > maxBytes) {
      const dropped = Object.keys(union).filter((oid) => !Object.hasOwn(keep, oid));
      let taken = 0;
      while (serialized.length > maxBytes && taken < dropped.length) {
        const avg = Math.max(1, Math.ceil(serialized.length / Math.max(1, Object.keys(union).length)));
        const need = Math.ceil((serialized.length - maxBytes) / avg);
        const chunk = Math.max(1, Math.min(need, dropped.length - taken));
        for (let i = 0; i < chunk; i++) delete union[dropped[taken++]];
        serialized = JSON.stringify({ v: version, sig: payload.sig, entries: union });
      }
      payload.sig = keySetSignature(Object.keys(union));
      serialized = JSON.stringify({ v: version, sig: payload.sig, entries: union });
    }
    writeBlobCacheJsonSerialized(file, serialized);
  }
  noteReading(missing.size > 0 ? "cold-miss" : "hit", file, out.size, missing.size > 0 ? `read=${missing.size}` : null);
  return out;
}
