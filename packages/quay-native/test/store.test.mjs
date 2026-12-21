// @test-group product
// gap-task-write-accepts-a-title-that-breaks-its-own-frontmatter — write-side
// YAML serialization safety for `task_write` / `task edit` (the Provider ABI
// write surface, per the task's AC6).
//
// The 2026-08-03 board outage: a task title was written UNQUOTED into the YAML
// frontmatter. In YAML a space+`#` starts a comment (`title: The ## Contract`
// truncates the value to "The") and a `: ` starts a nested mapping
// (`title: god-package: gate/ has fanOut=62` makes the parser throw "Nested
// mappings are not allowed"). The write returned success; the file only broke
// hours later, at render time. This suite locks in the fix: the write side is
// responsible for serialization correctness (auto-quote via the YAML library's
// own engine; fail closed on anything that cannot round-trip), never the
// content author.
//
// AC4 — the dangerous charset, DERIVED BY TEST, not hand-listed. Each
// candidate is written through the real store and read back; a round-trip
// failure means it needs quoting. The empirical conclusion (yaml 2.9.0):
//   - Needs quoting (YAML.stringify emits `title: "..."`): any title whose
//     plain form would be misparsed — space+`#` (comment start), `: ` /
//     trailing `:` (mapping start), leading or trailing whitespace, an
//     indicator char at a value-start position (`-` `?` `:` `!` `&` `*` `|`
//     `>` `%` `@` `` ` `` `"` `'` `,` `[` `]` `{` `}` `#`), a value that would
//     coerce under the YAML 1.2 core schema (`123`, `true`, `false`, `null`,
//     `~`, `.inf`, `.nan` — NOT the YAML 1.1 legacy booleans `yes`/`no`/
//     `on`/`off`, which stay plain strings), a multi-line value (block
//     scalar), and non-ASCII runs where the library prefers a quoted form.
//   - Never needs quoting: plain prose letters/digits/ordinary punctuation
//     (`-` inside a word, `.`, `/`, `_`, em-dash inside a word, CJK text when
//     not at a hazardous position) — emitted exactly as written (byte-compat).
// The exact per-character table lives in test/deriveTitleCharset() below; the
// invariant asserted there is that EVERY candidate round-trips byte-identically
// through the store (whatever quoting the serializer chooses), and that the
// hazardous ones are observably quoted on disk.
//
// Run: scripts/test.sh packages/quay-native/test/store.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import YAML from "yaml";
import { createStore } from "../src/store.ts";
// The blob-OID read-face cache and its instrument. The tests below count REAL git spawns through the
// kernel module's own `QUAY_GIT_EXEC_LOG`-shaped instrument — never a wall-clock inference, never a
// monkey-patched `child_process` (tasks/gap-task-read-authority-ref-batch-reread-per-page AC1/AC2).
import {
  lastBlobCacheReading,
  blobCacheGitExecTags,
  resetBlobCacheGitExec,
  resetBlobCacheReadings,
  resetBlobCacheMemo,
  listRefTaskBlobs,
  loadBlobParseCache,
} from "../../quay/src/kernel/git-blob-parse-cache.ts";
// The in-process ref-read memo (keyed by commit OID) — reset so a test can reach the persistent
// cache's failure arms, which a memo hit would correctly hide.
import { resetTaskReadFilesMemo } from "../../quay/src/kernel/task-read-authority.ts";

// The carrier READER is the kernel's single classifier (v1 / v0 / corrupt) — the same one every
// consumer uses, so a test that read the JSONL by hand could agree with itself while disagreeing
// with production (gap-task-status-events-contract-v1-all-driver-writers).
import { readTaskStatusEventCarrier } from "../../quay/src/domain/task-transition.ts";
// The `depends_on` precedence rule is the kernel's single definition (re-exported by task-parsing.ts,
// the same module the store imports). Using it here — rather than a hand-rolled YAML read — is what
// makes the "view-model array === the rule's array" assertion a comparison against the REAL reader
// instead of against a second implementation that could agree with the view-model while disagreeing
// with production (task gap-abi-task-view-model-omits-depends-on).
import { frontmatterDependsOn } from "../../quay/src/task-parsing.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

// --- helpers ---------------------------------------------------------------

/** Fresh disposable store; destroyed by the caller via cleanup() or after(). */
function makeStore() {
  const tasksDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-store-title-test-"));
  const store = createStore(tasksDir);
  return { store, tasksDir };
}

/** Read back a task file's frontmatter block text + parsed YAML. */
function readFrontmatter(tasksDir, id) {
  const raw = fs.readFileSync(path.join(tasksDir, `${id}.md`), "utf8");
  const m = FRONTMATTER_RE.exec(raw);
  if (!m) throw new Error(`no frontmatter block in ${id}.md`);
  return { raw, fmText: m[1], parsed: YAML.parse(m[1]) };
}

/** Does the written frontmatter quote the `title` scalar? (proves auto-quote) */
function titleIsQuoted(fmText) {
  const line = /^title:\s*(.*)$/m.exec(fmText);
  if (!line) return false;
  const v = line[1];
  return (v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"));
}

/** Round-trip one title through the REAL store: write → parse → read back. */
function roundTrip(store, tasksDir, title, id = "RT") {
  store.write(id, { title, status: "todo" });
  const { fmText, parsed } = readFrontmatter(tasksDir, id);
  const got = store.get(id);
  return {
    ok: parsed.title === title && got !== null && got.title === title,
    parsedTitle: parsed?.title,
    quoted: titleIsQuoted(fmText),
    fmText,
  };
}

/**
 * AC4 helper — derive which characters actually force quoting by writing each
 * candidate through the real store. A candidate round-trips iff the parsed
 * title equals the written title byte-for-byte. Returns { needsQuoting: Set }.
 */
function deriveTitleCharset() {
  const needsQuoting = new Set();
  const singleChars = [];
  for (let c = 32; c < 127; c++) singleChars.push(String.fromCharCode(c));
  const candidates = [
    ...singleChars.map((ch) => `a${ch}b`), // char in prose context
    "#", " #", "  #", " #a", "a #", "##", "###", " # ",
    ":", ": ", " :", "a: b", "a: b: c", "a:b", "http://x", "C:\\x",
    "- ", "-", "- item", "? ", "?x", "* ", "*x", "&a", "!x", "|", ">", "%x",
    "@x", "`x", '"', "'", "a\"b", "a'b", "{", "}", "[", "]", ",", ", ",
    "null", "~", "true", "false", "yes", "no", "on", "off",
    "123", "-123", "1.5", "0x1F", "1e3", ".inf", ".nan", "01",
    "  lead", "trail  ", "\ttab", "a\nb", "a\n---\nb", "a\n...\nb",
    "🎉", "héllo wörld", "日本語", "a🎉b", "— em", "a—b", "\u00a0x",
  ];
  const { store, tasksDir } = makeStore();
  try {
    for (const c of candidates) {
      const r = roundTrip(store, tasksDir, c);
      if (!r.ok) needsQuoting.add(JSON.stringify(c));
    }
    return needsQuoting;
  } finally {
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
}

// --- AC1 / AC2 — hazardous titles round-trip byte-identically ---------------

test("AC1: title with space-hash (##) round-trips byte-identically", () => {
  const { store, tasksDir } = makeStore();
  try {
    const title = "The ## Contract";
    const r = roundTrip(store, tasksDir, title);
    assert.equal(r.ok, true, `title ${JSON.stringify(title)} must round-trip; parsed=${JSON.stringify(r.parsedTitle)}`);
    assert.equal(r.quoted, true, `hazardous " #" title must be QUOTED on disk:\n${r.fmText}`);
    assert.ok(fs.existsSync(path.join(tasksDir, "RT.md")), "task file exists");
  } finally {
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
});

test("AC2: title with colon-space (': ') round-trips byte-identically", () => {
  const { store, tasksDir } = makeStore();
  try {
    const title = "god-package: gate/ has fanOut=62";
    const r = roundTrip(store, tasksDir, title);
    assert.equal(r.ok, true, `title ${JSON.stringify(title)} must round-trip; parsed=${JSON.stringify(r.parsedTitle)}`);
    assert.equal(r.quoted, true, `hazardous ": " title must be QUOTED on disk:\n${r.fmText}`);
  } finally {
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
});

// --- AC3 — NEGATIVE CONTROL: without the serialization fix, AC1/AC2 fail ----

test("AC3: negative control — bypassing the serializer breaks the same titles", () => {
  // What the PRE-FIX write path produced: the title interpolated unquoted.
  const naiveHash = "id: NEG\ntitle: The ## Contract\nstatus: todo\n";
  const naiveColon = "id: NEG\ntitle: god-package: gate/ has fanOut=62\nstatus: todo\n";

  // ` #` after a space starts a comment → title truncates to "The".
  let parsedHash = null;
  let hashParseThrew = false;
  try { parsedHash = YAML.parse(naiveHash); } catch { hashParseThrew = true; }
  const hashTruncated = !hashParseThrew && parsedHash?.title !== "The ## Contract";

  // `: ` starts a nested mapping → the parser throws.
  let colonParseThrew = false;
  try { YAML.parse(naiveColon); } catch { colonParseThrew = true; }

  // At least one direction MUST fail with the fix removed (AC3).
  assert.ok(
    hashTruncated || colonParseThrew,
    `negative control: naive unquoted write must NOT round-trip. ` +
      `hash title parsed=${JSON.stringify(parsedHash?.title)}, colon parse threw=${colonParseThrew}`
  );
  // Document the concrete failure modes for the task body.
  assert.notEqual(parsedHash?.title, "The ## Contract", `naive " #" title truncates (got ${JSON.stringify(parsedHash?.title)})`);
  assert.equal(colonParseThrew, true, `naive ": " title makes YAML.parse throw`);
});

// --- AC4 — charset derived by test (write → parse → read back) -------------

test("AC4: every candidate title round-trips; derived charset documented", () => {
  const needsQuoting = deriveTitleCharset();
  // Derivation invariant: EVERY candidate must round-trip byte-identically
  // through the store (the serializer's job is to make that true). A round-trip
  // failure here is a REAL bug, not a skip.
  assert.deepEqual([...needsQuoting], [], `charset derivation found non-round-tripping titles: ${[...needsQuoting].join(", ")}`);

  // Cross-check on the empirically-derived "must quote" families: space-hash,
  // colon-space, and numeric-coercion titles are observably quoted on disk.
  // `yes`/`no` are NOT in the family — YAML 1.2 (the `yaml` package's default
  // core schema) treats them as plain strings, so they round-trip unquoted.
  const { store, tasksDir } = makeStore();
  try {
    for (const hazardous of ["The ## Contract", "god-package: gate/ has fanOut=62", "123", "a: b"]) {
      const r = roundTrip(store, tasksDir, hazardous);
      assert.equal(r.ok, true, `${JSON.stringify(hazardous)} must round-trip`);
      assert.equal(r.quoted, true, `${JSON.stringify(hazardous)} must be quoted on disk`);
    }
    // YAML 1.2 booleans-by-name: round-trip but may stay plain (NOT quoting).
    for (const plainish of ["yes", "no", "plain title"]) {
      const r = roundTrip(store, tasksDir, plainish);
      assert.equal(r.ok, true, `${JSON.stringify(plainish)} must round-trip`);
    }
    // Byte-compat: a plain title is written exactly as before (unquoted).
    const plain = roundTrip(store, tasksDir, "plain title");
    assert.equal(plain.quoted, false, `plain title must stay UNQUOTED (byte-compat):\n${plain.fmText}`);
    assert.ok(plain.fmText.includes("title: plain title"), "plain title emitted as `title: plain title`");
  } finally {
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
});

// --- AC4 NEGATIVE CONTROL — deterministic stale-read reproduction -----------

test("AC4 negative control: same-(mtimeMs,size) cache key must NOT serve a stale title after a same-size rewrite", () => {
  // gap-native-store-title-roundtrip-nondeterministic-failures.
  //
  // The store's get() parse cache is keyed by (mtimeMs, size) — a heuristic,
  // not a content identity. Two writes to the SAME id with the SAME byte size
  // that land in the same mtime tick collide on that key (e.g. `title: aaa`
  // → `title: bbb`). Before the store invalidated the cache on write, the
  // second get() returned the PREVIOUS title — the read-after-write staleness
  // that made AC4's charset derivation fail on a RANDOM plain-letter candidate
  // on every run (the candidates in the `a<ch>b` family are all same-size, so
  // whichever consecutive pair shared an mtime tick lost its round-trip).
  //
  // This control FORCES the collision deterministically by patching
  // fs.statSync to return ONE fixed (mtimeMs, size) for the RT.md file, instead
  // of relying on filesystem write timing. It is RED on the pre-fix store
  // (get() serves the stale "aaa") and GREEN on the fixed store (write()
  // invalidates the cache → the trailing get() re-reads fresh "bbb").
  const { store, tasksDir } = makeStore();
  const originalStatSync = fs.statSync;
  const FIXED_MTIME = 1_600_000_000_000; // arbitrary but fixed — same every stat
  const FIXED_SIZE = 42;                 // arbitrary but fixed — same every stat
  try {
    fs.statSync = (p) =>
      String(p).endsWith("RT.md")
        ? { mtimeMs: FIXED_MTIME, size: FIXED_SIZE }
        : originalStatSync(p);
    // Prime the cache with a first title under the colliding key.
    const first = roundTrip(store, tasksDir, "aaa");
    assert.equal(first.ok, true, `prime write must round-trip (stale-read control setup)`);
    // Rewrite the SAME id with a SAME-size title ("bbb" is also 3 bytes, so the
    // file size is byte-for-byte identical; the patched statSync keeps mtimeMs
    // identical too). The (mtimeMs,size) cache key therefore COLLIDES with the
    // primed entry — a get() that trusts the key would return "aaa".
    store.write("RT", { title: "bbb", status: "todo" });
    const { parsed } = readFrontmatter(tasksDir, "RT"); // fresh disk read
    assert.equal(parsed.title, "bbb", `on-disk title must be the new one`);
    const got = store.get("RT"); // the store's (possibly cached) view
    assert.equal(got?.title, "bbb",
      `stale-read control: a same-(mtimeMs,size) rewrite must serve the NEW title from the store. ` +
      `store view returned ${JSON.stringify(got?.title)} — if "aaa", the store served a stale ` +
      `parse-cache entry (read-after-write staleness) and the write-side cache invalidation is ` +
      `missing.`);
  } finally {
    fs.statSync = originalStatSync;
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
});

// --- AC5 — full-store regression (real parser scan, 0 failures) ------------

test("AC5: real-store scan — 0 parse failures; hazardous titles read back unchanged", () => {
  const tasksDir = path.join(REPO_ROOT, "tasks");
  assert.ok(fs.existsSync(tasksDir), `repo tasks dir exists at ${tasksDir}`);
  const files = fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md"));
  assert.ok(files.length > 0, `found task files to scan (${files.length})`);

  const store = createStore(tasksDir);
  let parseFailures = 0;
  let truncated = 0;
  let hazardousCount = 0;
  let missingTitle = 0;
  const parseFailureExamples = [];
  const truncationExamples = [];
  const missingTitleExamples = [];

  for (const f of files) {
    const id = f.slice(0, -3);
    const raw = fs.readFileSync(path.join(tasksDir, f), "utf8");
    const m = FRONTMATTER_RE.exec(raw);
    if (!m) { parseFailures++; parseFailureExamples.push(`${f}: no frontmatter block`); continue; }
    let parsed;
    try {
      parsed = YAML.parse(m[1]);
    } catch (e) {
      parseFailures++;
      parseFailureExamples.push(`${f}: ${e.message}`);
      continue;
    }
    if (typeof parsed?.title !== "string" || parsed.title.length === 0) {
      missingTitle++;
      missingTitleExamples.push(f);
      continue;
    }
    // Raw title value (one level of quoting stripped) — used to detect
    // truncation: if the writer intended a ` #` / `: ` in the title, the
    // parsed title must still contain it (a comment/mapping start would have
    // truncated it away).
    const rawLine = /^title:\s*(.*)$/m.exec(m[1]);
    const rawValue = rawLine ? rawLine[1] : "";
    const unquotedRaw =
      rawValue.startsWith('"') && rawValue.endsWith('"')
        ? rawValue.slice(1, -1)
        : rawValue.startsWith("'") && rawValue.endsWith("'")
          ? rawValue.slice(1, -1)
          : rawValue;
    const isHazardous = unquotedRaw.includes(" #") || unquotedRaw.includes(": ");
    if (isHazardous) {
      hazardousCount++;
      const stillHasHash = !unquotedRaw.includes(" #") || parsed.title.includes("#");
      const stillHasColon = !unquotedRaw.includes(": ") || parsed.title.includes(": ");
      if (!stillHasHash || !stillHasColon) {
        truncated++;
        truncationExamples.push(`${f}: raw=${JSON.stringify(unquotedRaw)} parsed=${JSON.stringify(parsed.title)}`);
      }
    }
    // Store and raw parse must agree on the title.
    const t = store.get(id);
    if (t && t.title !== parsed.title) {
      truncated++;
      truncationExamples.push(`${f}: store=${JSON.stringify(t.title)} raw-parse=${JSON.stringify(parsed.title)}`);
    }
  }

  // Primary: 0 parse failures across the whole store (the board must not 500).
  assert.equal(parseFailures, 0,
    `real-parser scan found ${parseFailures} unparseable task(s): ${parseFailureExamples.join("; ")}`);
  // No hazardous title is truncated / disagreeing with the store view.
  assert.equal(truncated, 0, `${truncated} hazardous title(s) truncated or inconsistent: ${truncationExamples.join("; ")}`);
  // Title-less files are PRE-EXISTING store state, not a defect of the write
  // side, and this task's scope explicitly forbids rewriting existing task
  // files ("不做：不改已有任务文件"). Report them; do not fail the scan.
  // (Baseline at 2026-08-04: the 4 gap-* files listed in missingTitleExamples.)
  console.log(`AC5: scanned ${files.length} files, ${hazardousCount} hazardous titles, ` +
    `${parseFailures} parse failures, ${truncated} truncations, ${missingTitle} title-less (pre-existing)`);
  if (missingTitle > 0) {
    console.log(`AC5: title-less files (pre-existing, not this task's scope): ${missingTitleExamples.join(", ")}`);
  }
});

// ── gap-task-write-duplicates-frontmatter: a body that already carries a frontmatter block ──────

test("AC4: body containing a full frontmatter block does not produce a second one", () => {
  // ⛔ rename the destructured dir (not `tasksDir`): the AC5 test above declares a simple
  // `const tasksDir = path.join(REPO_ROOT, "tasks")` live-data dir, and test-isolation-check's
  // R7 resolves a later `fs.rmSync(<var>)` back to that SAME-named live dir — a name-collision
  // false positive. A unique name has no simple declaration, so the write resolves to null (safe).
  const { store, tasksDir: dblTasksDir } = makeStore();
  try {
    // The corruption the task diagnosed: a caller passes the ENTIRE previous
    // file content (frontmatter included) as `body`. Pre-fix serialize() would
    // emit `---\n<new fm>\n---\n---\n<old fm>\n---\n…` — two `^id:`/`^status:`
    // lines and two contradictory statuses for a grep-based board.
    const staleBodyFrontmatter =
      "---\n" +
      "id: DBL\n" +
      "status: ready\n" +
      "labels:\n  - stale\n" +
      "parent: null\n" +
      "children: []\n" +
      "---\n";
    const body = `${staleBodyFrontmatter}## Proposal\n\nbody survived the strip, stale frontmatter did not\n`;

    const written = store.write("DBL", { title: "dup frontmatter", status: "done", body });
    assert.ok(written, "write returns the task view model");

    const raw = fs.readFileSync(path.join(dblTasksDir, "DBL.md"), "utf8");
    const idCount = (raw.match(/^id: /gm) || []).length;
    const statusCount = (raw.match(/^status: /gm) || []).length;
    assert.equal(idCount, 1, `exactly one ^id: line; got ${idCount}\n${raw}`);
    assert.equal(statusCount, 1, `exactly one ^status: line; got ${statusCount}\n${raw}`);

    // The written status must be the one the caller supplied, not the stale
    // value carried inside the body's own frontmatter block.
    const got = store.get("DBL");
    assert.equal(got?.status, "done", "status is the written value, not the body's stale 'ready'");
    assert.ok(got.body.includes("body survived the strip"), "real body content is preserved");
    assert.ok(!raw.includes("status: ready"), "the stale body frontmatter's status was stripped, not re-inserted");
  } finally {
    fs.rmSync(dblTasksDir, { recursive: true, force: true });
  }
});

// ── gap-abi-missing-commit-delete-dependson-primitives: commit-after-write + task_delete ─────────

function git(root, ...args) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

/** A disposable store whose tasksDir lives inside a real git repo (so commit-after-write has a
 *  target). The default branch is renamed to `branch` ("develop") — the ref the dispatch spine reads. */
function makeGitStore({ branch = "develop" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quay-store-commit-test-"));
  execFileSync("git", ["init", "-q", root]);
  execFileSync("git", ["-C", root, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", root, "config", "user.name", "Test"]);
  fs.writeFileSync(path.join(root, "README.md"), "fixture\n", "utf8");
  execFileSync("git", ["-C", root, "add", "README.md"]);
  execFileSync("git", ["-C", root, "commit", "-q", "--no-verify", "-m", "initial"]);
  execFileSync("git", ["-C", root, "branch", "-M", branch]);
  const tasksDir = path.join(root, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  const store = createStore(tasksDir);
  return { store, tasksDir, root };
}

test("AC1 (commit-after-write): store.write commits tasks/<id>.md to git", () => {
  const { store, root } = makeGitStore();
  try {
    assert.equal(git(root, "log", "-1", "--format=%H", "--", "tasks/RT.md"), "", "no prior commit for RT.md");
    store.write("RT", { title: "commit test", status: "todo" });
    const after = git(root, "log", "-1", "--format=%H", "--", "tasks/RT.md");
    assert.match(after, /^[0-9a-f]{40}$/, `a NEW commit for tasks/RT.md exists (got "${after}")`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC2 (branch-aware): store.write in a task/<id> branch does NOT advance develop", () => {
  const { store, root } = makeGitStore({ branch: "develop" });
  try {
    const developBefore = git(root, "rev-parse", "develop");
    execFileSync("git", ["-C", root, "checkout", "-q", "-b", "task/scratch"]);
    store.write("RT", { title: "worktree write", status: "todo" });
    assert.equal(git(root, "rev-parse", "develop"), developBefore, "develop unchanged after a task-worktree write");
    assert.notEqual(git(root, "rev-parse", "task/scratch"), developBefore, "the task branch advanced");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC3 (task_delete): store.delete removes the file and commits the deletion", () => {
  const { store, root } = makeGitStore();
  try {
    store.write("SCRATCH", { title: "to delete", status: "todo" });
    assert.ok(fs.existsSync(path.join(root, "tasks", "SCRATCH.md")), "scratch file exists before delete");
    const res = store.delete("SCRATCH");
    assert.equal(res.ok, true, "delete succeeds");
    assert.equal(res.committed, true, "deletion committed");
    assert.ok(!fs.existsSync(path.join(root, "tasks", "SCRATCH.md")), "file absent from disk after delete");
    assert.equal(store.get("SCRATCH"), null, "store.get returns null after delete");
    let absentFromHead = false;
    try { execFileSync("git", ["-C", root, "show", "HEAD:tasks/SCRATCH.md"], { stdio: "ignore" }); }
    catch { absentFromHead = true; }
    assert.ok(absentFromHead, "SCRATCH.md absent from HEAD after the delete commit");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC4 (task_delete fail-closed): store.delete of a non-existent id reports ok:false", () => {
  const { store, root } = makeGitStore();
  try {
    const res = store.delete("NOPE");
    assert.equal(res.ok, false, "delete of a missing id is not ok");
    assert.equal(res.reason, "missing", "reason is 'missing' (distinguishable, not silent)");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── gap-store-commit-propagation-field-aware: field-level propagation judgment ──────────────────
// A write whose change set is ONLY the self-only fields (AC/DoD checkbox toggles, ## Evidence
// content, extra.goal / goal_ac) must NOT ff to develop even on a non-task/* branch — the task's
// own fan-in carries it to develop with the worktree branch (SPEC-store-commit-unification §5).
// A mixed write (AC toggle + status flip) keeps the current ff-to-develop behavior.

test("AC5 (field-aware): pure AC-checkbox write on a non-task/* branch does NOT advance develop", () => {
  const { store, root } = makeGitStore({ branch: "develop" });
  try {
    store.write("RT", { title: "field-aware", status: "todo", body: "## Acceptance Criteria\n\n- [ ] do a thing\n" });
    const developBefore = git(root, "rev-parse", "develop");
    execFileSync("git", ["-C", root, "checkout", "-q", "-b", "author"]);
    // pure AC toggle: only the checkbox flips, no other field changes.
    store.write("RT", { body: "## Acceptance Criteria\n\n- [x] do a thing\n" });
    assert.equal(git(root, "rev-parse", "develop"), developBefore, "develop unchanged after a pure-AC write on a non-task branch");
    assert.notEqual(git(root, "rev-parse", "author"), developBefore, "the author branch advanced (the tick is on its own branch)");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC6 (field-aware negative control): mixed write (AC toggle + status flip) DOES advance develop", () => {
  const { store, root } = makeGitStore({ branch: "develop" });
  try {
    store.write("RT", { title: "field-aware", status: "todo", body: "## Acceptance Criteria\n\n- [ ] do a thing\n" });
    const developBefore = git(root, "rev-parse", "develop");
    execFileSync("git", ["-C", root, "checkout", "-q", "-b", "author"]);
    // mixed write: status lifecycle flip + AC toggle together ⇒ must-propagate (the field-level
    // judgment must NOT widen its net to swallow a status flip).
    store.write("RT", { status: "ready", body: "## Acceptance Criteria\n\n- [x] do a thing\n" });
    assert.notEqual(git(root, "rev-parse", "develop"), developBefore, "develop advanced after a mixed write (status flip + AC toggle)");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC7 (field-aware): ## Evidence append on a non-task/* branch does NOT advance develop", () => {
  const { store, root } = makeGitStore({ branch: "develop" });
  try {
    store.write("RT", { title: "field-aware", status: "todo", body: "## Acceptance Criteria\n\n- [x] do a thing\n" });
    const developBefore = git(root, "rev-parse", "develop");
    execFileSync("git", ["-C", root, "checkout", "-q", "-b", "author"]);
    store.write("RT", { body: "## Acceptance Criteria\n\n- [x] do a thing\n\n## Evidence\n\nran the suite, green\n" });
    assert.equal(git(root, "rev-parse", "develop"), developBefore, "develop unchanged after an Evidence-only append on a non-task branch");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── GOAL-011 AC-220 (gap-store-commit-propagation-log): durable audit trail ─────────────────────
// commitTaskWrite must log its OWN propagation decision to .quay/store-commit-propagation.jsonl —
// the direct production carrier AC-220's new criterion reads, replacing the confounded "ff-red
// rate vs 7-day baseline" proxy (too many unrelated causes mixed in).

test("AC8 (propagation log): self-only write logs changeKind=self-only propagated=false", () => {
  const { store, root } = makeGitStore({ branch: "develop" });
  try {
    store.write("RT", { title: "field-aware", status: "todo", body: "## Acceptance Criteria\n\n- [ ] do a thing\n" });
    execFileSync("git", ["-C", root, "checkout", "-q", "-b", "author"]);
    store.write("RT", { body: "## Acceptance Criteria\n\n- [x] do a thing\n" });
    const logPath = path.join(root, ".quay", "store-commit-propagation.jsonl");
    assert.ok(fs.existsSync(logPath), "propagation log file created");
    const records = fs.readFileSync(logPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const last = records.at(-1);
    assert.equal(last.id, "RT");
    assert.equal(last.changeKind, "self-only");
    assert.equal(last.propagated, false, "self-only write must log propagated:false — the exact invariant AC-220 checks in production");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC9 (propagation log negative control): mixed write logs changeKind=must-propagate propagated=true", () => {
  const { store, root } = makeGitStore({ branch: "develop" });
  try {
    store.write("RT", { title: "field-aware", status: "todo", body: "## Acceptance Criteria\n\n- [ ] do a thing\n" });
    execFileSync("git", ["-C", root, "checkout", "-q", "-b", "author"]);
    store.write("RT", { status: "ready", body: "## Acceptance Criteria\n\n- [x] do a thing\n" });
    const logPath = path.join(root, ".quay", "store-commit-propagation.jsonl");
    const records = fs.readFileSync(logPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const last = records.at(-1);
    assert.equal(last.changeKind, "must-propagate");
    assert.equal(last.propagated, true, "mixed write must log propagated:true — negative control, ⛔ the log itself must not fabricate a uniform false");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── gap-task-status-events-abi-writes-and-creation: the Provider-ABI status-event record ─────────
// The store is the single choke point for every ABI task write, so it is where the v1 status event
// for `task create` / `task edit --status` / MCP `task_write` / the CLI lifecycle verbs must be
// emitted. These tests pin the choke point itself; the surface-by-surface wiring is pinned by
// packages/quay/test/task-status-events-abi.test.mjs.
//
// The distinction that matters most here is TRANSITION vs WRITE: a body-only edit, a label write, a
// `--status` that names the status the task already has, and a REFUSED CAS all write something (or
// nothing) without changing a status — emitting for any of them would make the carrier a write log
// instead of a transition log, and every consumer would have to re-derive "did anything change".

/** The v1 records on the carrier rooted at `root` (the store's git root). */
function statusEvents(root) {
  return readTaskStatusEventCarrier(root).lines.filter((l) => l.klass === "v1").map((l) => l.record);
}

test("AC(a) create: exactly ONE `create` event, from:null, with evidence resolving to the creating commit", () => {
  const { store, root } = makeGitStore();
  try {
    store.write("EV1", { title: "event", status: "todo", body: "## Proposal\n\nx\n", actorKind: "cli" }, { create: true });
    const events = statusEvents(root);
    assert.equal(events.length, 1, `a creation must emit exactly one event; got ${events.length}`);
    const e = events[0];
    assert.equal(e.schema, "task-status-event/v1");
    assert.equal(e.from, null, "a creation has NO prior status — `from:null`, not an empty string");
    assert.equal(e.to, "todo");
    assert.equal(e.kind, "create");
    assert.deepEqual(e.actor.kind, "cli");
    // evidence: the commit carries THIS write (the file it names already reads `status: todo`).
    assert.match(String(e.evidence.commit), /^[0-9a-f]{40}$/);
    const content = execFileSync("git", ["-C", root, "show", `${e.evidence.commit}:tasks/EV1.md`], { encoding: "utf8" });
    assert.match(content, /^status: todo$/m, "evidence.commit must resolve to a commit whose tasks/EV1.md IS this write");
    assert.equal(
      e.evidence.statusBlobSha,
      execFileSync("git", ["-C", root, "rev-parse", `${e.evidence.commit}:tasks/EV1.md`], { encoding: "utf8" }).trim(),
      "evidence.statusBlobSha must be the git blob hash of the exact content written",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC(b) CAS write: one event on the flip; a REFUSED CAS emits ZERO (a refusal is not a transition)", () => {
  const { store, root } = makeGitStore();
  try {
    store.write("EV2", { title: "event", status: "todo" }, { create: true });
    assert.equal(statusEvents(root).length, 1, "precondition: the creation emitted its own event");

    store.write("EV2", { status: "ready", expectedStatus: "todo" });
    const after = statusEvents(root);
    assert.equal(after.length, 2, "the CAS write must emit exactly one further event");
    assert.deepEqual([after[1].from, after[1].to, after[1].kind], ["todo", "ready", "promote"]);
    assert.equal(after[1].evidence.commit, execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim());

    assert.throws(() => store.write("EV2", { status: "done", expectedStatus: "todo" }), /CAS conflict/);
    assert.equal(statusEvents(root).length, 2, "a refused CAS wrote nothing, so it must emit nothing");
    assert.equal(store.get("EV2").status, "ready", "precondition held: the refused write did not land either");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC(d) a body-only (and a same-status) write emits ZERO — a write is not a transition", () => {
  const { store, root } = makeGitStore();
  try {
    store.write("EV3", { title: "event", status: "todo" }, { create: true });
    store.write("EV3", { body: "## Plan\n\nprose\n" });
    assert.equal(statusEvents(root).length, 1, "a body-only edit changed no status and must emit nothing");
    store.write("EV3", { status: "todo" });
    assert.equal(statusEvents(root).length, 1, "`--status todo` on a task already todo changed no status and must emit nothing");
    store.write("EV3", { status: "needs-human", labels: ["gap"] });
    assert.equal(statusEvents(root).length, 2, "…while a real flip in the same call DOES emit (the control for the two above)");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC(e) cause: correlationId is carried when given and ABSENT (not empty) when not; sessionId comes from the env", () => {
  const { store, root } = makeGitStore();
  const prevSession = process.env.CLAUDE_CODE_SESSION_ID;
  try {
    delete process.env.CLAUDE_CODE_SESSION_ID;
    store.write("EV4", { title: "event", status: "todo" }, { create: true });
    assert.equal("cause" in statusEvents(root)[0], false, "no correlation id and no session ⇒ NO cause key at all");

    store.write("EV4", { status: "ready", correlationId: "op-42" });
    assert.deepEqual(statusEvents(root)[1].cause, { correlationId: "op-42" });

    process.env.CLAUDE_CODE_SESSION_ID = "sess-abc";
    store.write("EV4", { status: "needs-human" });
    assert.deepEqual(
      statusEvents(root)[2].cause,
      { sessionId: "sess-abc" },
      "the session env is read (inherited from the front door's shell) and paired with the caller's correlation id, never replacing it",
    );
  } finally {
    if (prevSession === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = prevSession;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("actor.kind: the class the front door declares is recorded; an undeclared class is `unknown`, never guessed", () => {
  const { store, root } = makeGitStore();
  try {
    store.write("EV5", { title: "event", status: "todo", actorKind: "mcp" }, { create: true });
    store.write("EV5", { status: "ready" });
    const events = statusEvents(root);
    assert.equal(events[0].actor.kind, "mcp", "the declared class (the Core MCP server stamps `mcp`) is recorded as-is");
    assert.equal(events[1].actor.kind, "unknown", "an undeclared class is `unknown` — a real answer, not a guess from the file path");
    // actor.id is the identity the commit subject carries, so event and commit join on one string.
    const subject = execFileSync("git", ["-C", root, "log", "-1", "--format=%s"], { encoding: "utf8" }).trim();
    assert.match(subject, new RegExp(` by ${events[1].actor.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("scope: a store OUTSIDE any git work tree emits nothing (the carrier lives at the workspace root)", () => {
  const { store, tasksDir } = makeStore();
  try {
    store.write("EV6", { title: "event", status: "todo" }, { create: true });
    assert.equal(
      fs.existsSync(path.join(path.dirname(tasksDir), ".quay", "task-status-events.jsonl")),
      false,
      "a repo-less store must not append to a carrier at `<tasksDir>/../.quay` — that is the system temp dir for a bare mkdtemp store",
    );
    assert.equal(store.get("EV6").status, "todo", "…and the status write itself is unaffected (the event is observation, not a gate)");
  } finally {
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
});

// ── gap-abi-task-view-model-omits-depends-on: `depends_on` must be READABLE through the ABI ──────
// The edge was WRITE-ONLY: `task_write` accepted `depends_on` (a first-class inputSchema field) and
// the file carried it top-level, but `toViewModel()` projected no such field — so `task_get` /
// `task_list` / `quay-native task get|list --json` could not audit a relation they had just written.
// The fix is a PROJECTION (the write path is untouched); these tests pin all three states of it.

/** Write a task file by hand so the YAML form under test is the literal text (not what the
 *  serializer happens to emit): `dependsOnYaml` is spliced verbatim, `extraYaml` too. */
function writeRawTask(tasksDir, id, { dependsOnYaml = null, extraYaml = null } = {}) {
  const lines = [`id: ${id}`, `title: fixture ${id}`, "status: todo", "labels: []", "parent: null", "children: []"];
  if (dependsOnYaml !== null) lines.push(dependsOnYaml);
  lines.push(extraYaml === null ? "extra: {}" : extraYaml);
  fs.writeFileSync(path.join(tasksDir, `${id}.md`), `---\n${lines.join("\n")}\n---\n## Proposal\nfixture body\n`);
}

test("AC1: toViewModel projects depends_on — block and flow frontmatter read the SAME array", () => {
  const { store, tasksDir } = makeStore();
  try {
    writeRawTask(tasksDir, "DEP-FLOW", { dependsOnYaml: 'depends_on: ["DEP-A", "DEP-B"]' });
    writeRawTask(tasksDir, "DEP-BLOCK", { dependsOnYaml: "depends_on:\n  - DEP-A\n  - DEP-B" });
    const flow = store.get("DEP-FLOW");
    const block = store.get("DEP-BLOCK");
    assert.deepEqual(flow?.depends_on, ["DEP-A", "DEP-B"], "flow form `[a, b]` projects as the id array");
    assert.deepEqual(block?.depends_on, ["DEP-A", "DEP-B"], "block form `- a` projects as the SAME id array");
    assert.deepEqual(flow?.depends_on, block?.depends_on, "the two YAML spellings are indistinguishable on the read face");
    // The view-model array is the kernel rule's array (same function object the store imports) — not a
    // second parse that could drift from `readDependsOn`/`parseTask`.
    assert.deepEqual(
      flow?.depends_on,
      frontmatterDependsOn(YAML.parse(readFrontmatter(tasksDir, "DEP-FLOW").fmText)),
      "view-model depends_on === the single parser's reading of the same file",
    );
  } finally {
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
});

test("AC2: get() AND list() both carry depends_on; a written edge round-trips through the real write path", () => {
  const { store, tasksDir } = makeStore();
  try {
    store.write("DEP-PREREQ", { title: "prereq", status: "todo" }, { create: true });
    store.write("DEP-TARGET", { title: "target", status: "todo", depends_on: ["DEP-PREREQ"] }, { create: true });
    const got = store.get("DEP-TARGET");
    assert.deepEqual(got?.depends_on, ["DEP-PREREQ"], "task_get's view-model exposes the edge task_write recorded");
    const listed = store.list().find((t) => t.id === "DEP-TARGET");
    assert.deepEqual(listed?.depends_on, ["DEP-PREREQ"], "task_list's view-model exposes the SAME edge");
    // The reading equals the file's own reading (the AC's `=== readDependsOn` form, at store level).
    const onDisk = frontmatterDependsOn(YAML.parse(readFrontmatter(tasksDir, "DEP-TARGET").fmText));
    assert.deepEqual(got?.depends_on, onDisk, "ABI array === the same parser's array from `tasks/<id>.md`");
    // The file really carries the top-level field (not nested under extra), and a second identical
    // write is byte-stable — the WRITE path was not touched by adding the projection.
    const firstWrite = fs.readFileSync(path.join(tasksDir, "DEP-TARGET.md"), "utf8");
    assert.match(firstWrite, /^depends_on:\n(?:  - DEP-PREREQ\n)/m, "the edge lands TOP-LEVEL in the file");
    assert.doesNotMatch(firstWrite, /^[ \t]+depends_on:/m, "…and not nested under extra (every depends_on: line is top-level)");
    store.write("DEP-TARGET", { title: "target", status: "todo", depends_on: ["DEP-PREREQ"] });
    assert.equal(
      fs.readFileSync(path.join(tasksDir, "DEP-TARGET.md"), "utf8"),
      firstWrite,
      "the same write is byte-identical (serialization/commit path unchanged)",
    );
  } finally {
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
});

test("AC3 negative controls: absent ⇒ null (never a fabricated edge); explicit [] ≠ null; legacy extra ⇒ same value", () => {
  const { store, tasksDir } = makeStore();
  try {
    writeRawTask(tasksDir, "DEP-NONE");
    writeRawTask(tasksDir, "DEP-EMPTY", { dependsOnYaml: "depends_on: []" });
    writeRawTask(tasksDir, "DEP-LEGACY", { extraYaml: "extra:\n  schema: v1\n  depends_on:\n    - DEP-A\n    - DEP-B" });
    writeRawTask(tasksDir, "DEP-BOTH", {
      dependsOnYaml: "depends_on:\n  - DEP-TOP",
      extraYaml: "extra:\n  schema: v1\n  depends_on:\n    - DEP-NESTED",
    });
    writeRawTask(tasksDir, "DEP-STRING-SCALAR", { dependsOnYaml: "depends_on: DEP-SCALAR" });
    writeRawTask(tasksDir, "DEP-TOPLEVEL", { dependsOnYaml: "depends_on:\n  - DEP-A\n  - DEP-B" });

    assert.equal(store.get("DEP-NONE")?.depends_on, null, "no field ⇒ null (缺值 = 未查), NOT [] and NOT a fabricated id");
    assert.deepEqual(store.get("DEP-EMPTY")?.depends_on, [], "an explicitly written empty edge reads back as [] — distinguishable from null");
    assert.deepEqual(store.get("DEP-LEGACY")?.depends_on, ["DEP-A", "DEP-B"], "legacy `extra.depends_on` reads the SAME array as the top-level form");
    assert.deepEqual(
      store.get("DEP-LEGACY")?.depends_on,
      store.get("DEP-TOPLEVEL")?.depends_on,
      "legacy and top-level spellings cannot diverge (single provenance rule)",
    );
    assert.deepEqual(store.get("DEP-BOTH")?.depends_on, ["DEP-TOP"], "top level wins when both are present (canonical home)");
    assert.equal(store.get("DEP-STRING-SCALAR")?.depends_on, null, "a non-array scalar is not invented into an edge");
  } finally {
    fs.rmSync(tasksDir, { recursive: true, force: true });
  }
});

// ── gap-task-check-gates-blind-to-dependency-readiness (2026-12-14) ──────────────────────────────
// BOTH product gates (`task check` on a todo task = author->ready, on a ready task = execute->done)
// must read the `depends_on` relation edge through the SAME `judgeDeps` the promotion gate uses.
//
// The measured split this pins (claudecodeui, 2026-12-14): `quay task check <id>` said
// "PASS — eligible to move to ready" (exit 0) for a task whose prerequisite was still `ready`,
// while `ready-pool-check --targeted <same id> --json` reported
// `depsReady:false, blockingDeps:["…"]`. Two judges, one state, opposite verdicts.
//
// The red→green regression is by gate:
//   AC1  positive control — a satisfied prerequisite changes nothing (still PASS, same reason);
//   AC2  author->ready — a non-done prerequisite FAILS and names it (never "eligible to move to ready");
//   AC3  execute->done — same, for a checkbox-complete task (it used to rely on it0's static rule);
//   AC4  single source — the kernel object the store imports IS the plugin layer's object;
//   AC5  缺值口径 — absent and `[]` never block; a dangling/unreadable prerequisite DOES (fail-closed).

const { judgeDeps: kernelJudgeDeps, judgeDepStatus: kernelJudgeDepStatus } = await import(
  "../../quay/src/kernel/frontmatter.ts"
);
const { judgeDeps: pluginJudgeDeps, judgeDepStatus: pluginJudgeDepStatus } = await import(
  "../../../plugin/scripts/driver-filters.ts"
);

const gateSubstantive = (label) =>
  `${label} — real, substantive prose describing the ${label.toLowerCase()} in enough detail to exceed the minimum content threshold for this section, well past forty characters.`;

/** A finding-shape body that PASSES every non-dependency clause of both gates: four artifacts, one
 *  AC checkbox (checked for the execute->done arm), a DoD checkbox, and the self-touch `## Touches`
 *  entry. `self-touch-missing-c8` must never be the reason a dependency assertion sees — otherwise
 *  the test would pass for the wrong gate (硬规则 2: judge by the reason, not by `ok` alone). */
function gateBody(id, { checked = false } = {}) {
  const box = checked ? "x" : " ";
  return (
    `## Finding\n${gateSubstantive("Finding")}\n` +
    `## AC\n- [${box}] an acceptance criterion long enough to clear the forty-character minimum-content floor for this section\n` +
    `## DoD\n- [${box}] a definition-of-done item long enough to clear the forty-character minimum-content floor for this section\n` +
    `## Touches\n- tasks/${id}.md\n`
  );
}

function depStore() {
  const tasksDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-gate-deps-"));
  return { store: createStore(tasksDir), tasksDir, cleanup: () => fs.rmSync(tasksDir, { recursive: true, force: true }) };
}

test("deps AC1 (positive control): a DONE prerequisite still passes author->ready with the same reason", () => {
  const { store, cleanup } = depStore();
  try {
    store.write("DEP-OK-PREREQ", { title: "prereq", status: "done" });
    store.write("DEP-OK-TARGET", {
      title: "target",
      status: "todo",
      depends_on: ["DEP-OK-PREREQ"],
      body: gateBody("DEP-OK-TARGET"),
    });
    const r = store.check("DEP-OK-TARGET");
    assert.equal(r.gate, "author->ready");
    assert.equal(r.ok, true, `a satisfied edge must not change the verdict; got ${JSON.stringify(r)}`);
    assert.match(String(r.reason), /eligible to move to ready/);
    assert.equal(r.depsReady, true);
    assert.deepEqual(r.blockingDeps, []);
    assert.deepEqual(r.doneDeps, ["DEP-OK-PREREQ"], "the satisfied prerequisite is readable as such (not merely absent)");
  } finally {
    cleanup();
  }
});

test("deps AC2 (negative control): a LIVE prerequisite FAILS author->ready and is NAMED — never 'eligible'", () => {
  const { store, cleanup } = depStore();
  try {
    store.write("DEP-BLOCK-PREREQ", { title: "prereq", status: "todo" });
    store.write("DEP-BLOCK-TARGET", {
      title: "target",
      status: "todo",
      depends_on: ["DEP-BLOCK-PREREQ"],
      body: gateBody("DEP-BLOCK-TARGET"),
    });
    const r = store.check("DEP-BLOCK-TARGET");
    assert.equal(r.gate, "author->ready");
    assert.equal(r.ok, false, `a blocking edge must fail the gate; got ${JSON.stringify(r)}`);
    assert.equal(r.depsReady, false);
    assert.deepEqual(r.blockingDeps, ["DEP-BLOCK-PREREQ"], "the blocking prerequisite is listed by id");
    assert.match(String(r.reason), /DEP-BLOCK-PREREQ \(status: todo\)/, "the reason names the prerequisite AND its status");
    assert.doesNotMatch(String(r.reason), /eligible to move to ready/, "⛔ the pool-rejected green verdict must not be printable");
    assert.doesNotMatch(String(r.reason), /self-touch-missing-c8/, "the failure is the DEPENDENCY clause, not self-touch");
  } finally {
    cleanup();
  }
});

test("deps AC2 (three values preserved): a SUPERSEDED prerequisite does NOT block — and is reported in its own set", () => {
  const { store, cleanup } = depStore();
  try {
    store.write("DEP-RETIRED", { title: "retired", status: "superseded" });
    store.write("DEP-RETIRED-DEPENDENT", {
      title: "dependent",
      status: "todo",
      depends_on: ["DEP-RETIRED"],
      body: gateBody("DEP-RETIRED-DEPENDENT"),
    });
    const r = store.check("DEP-RETIRED-DEPENDENT");
    assert.equal(r.ok, true, `a retired prerequisite is terminal, not blocking; got ${JSON.stringify(r)}`);
    assert.equal(r.depsReady, true);
    assert.deepEqual(r.blockingDeps, []);
    assert.deepEqual(r.supersededDeps, ["DEP-RETIRED"], "retired is its OWN set — ⛔ not merged into doneDeps");
    assert.deepEqual(r.doneDeps, [], "a retired prerequisite is ⛔ not counted as done");
  } finally {
    cleanup();
  }
});

test("deps AC3: execute->done FAILS a checkbox-complete task whose LIVE prerequisite is not done", () => {
  const { store, cleanup } = depStore();
  try {
    store.write("DEP-DONE-PREREQ", { title: "prereq", status: "todo" });
    store.write("DEP-DONE-TARGET", {
      title: "target",
      status: "ready",
      depends_on: ["DEP-DONE-PREREQ"],
      body: gateBody("DEP-DONE-TARGET", { checked: true }),
    });
    const r = store.check("DEP-DONE-TARGET");
    assert.equal(r.gate, "execute->done");
    assert.equal(r.ok, false, `a blocking edge must fail the done gate; got ${JSON.stringify(r)}`);
    assert.deepEqual(r.blockingDeps, ["DEP-DONE-PREREQ"]);
    assert.match(String(r.reason), /DEP-DONE-PREREQ \(status: todo\)/);
    assert.doesNotMatch(String(r.reason), /eligible to move to done/, "the static it0 rule is no longer the ONLY guard");
    // …and the same task with a satisfied prerequisite is green (the clause is not a blanket refusal).
    store.write("DEP-DONE-PREREQ", { title: "prereq", status: "done" });
    const green = store.check("DEP-DONE-TARGET");
    assert.equal(green.ok, true, `satisfied edge ⇒ eligible; got ${JSON.stringify(green)}`);
    assert.match(String(green.reason), /eligible to move to done/);
    assert.equal(green.depsReady, true);
  } finally {
    cleanup();
  }
});

test("deps AC5: absent / explicit [] never block; a DANGLING prerequisite fails closed (never counted as done)", () => {
  const { store, cleanup } = depStore();
  try {
    store.write("DEP-NULL-ARM", { title: "no edge", status: "todo", body: gateBody("DEP-NULL-ARM") });
    const nullArm = store.check("DEP-NULL-ARM");
    assert.equal(store.get("DEP-NULL-ARM")?.depends_on, null, "the fixture really has no `depends_on` key (缺值, not [])");
    assert.equal(nullArm.ok, true, `absent edge must not block; got ${JSON.stringify(nullArm)}`);
    assert.equal(nullArm.depsReady, true);
    assert.deepEqual(nullArm.blockingDeps, []);

    store.write("DEP-EMPTY-ARM", { title: "empty edge", status: "todo", depends_on: [], body: gateBody("DEP-EMPTY-ARM") });
    const emptyArm = store.check("DEP-EMPTY-ARM");
    assert.deepEqual(store.get("DEP-EMPTY-ARM")?.depends_on, [], "the fixture is an EXPLICIT empty edge");
    assert.equal(emptyArm.ok, true, `explicit [] must not block; got ${JSON.stringify(emptyArm)}`);
    assert.equal(emptyArm.depsReady, true);

    store.write("DEP-DANGLING", {
      title: "dangling edge",
      status: "todo",
      depends_on: ["DEP-THAT-DOES-NOT-EXIST"],
      body: gateBody("DEP-DANGLING"),
    });
    const dangling = store.check("DEP-DANGLING");
    assert.equal(dangling.ok, false, `an unreadable prerequisite is fail-closed; got ${JSON.stringify(dangling)}`);
    assert.deepEqual(dangling.blockingDeps, ["DEP-THAT-DOES-NOT-EXIST"]);
    assert.match(String(dangling.reason), /DEP-THAT-DOES-NOT-EXIST \(status: missing\)/, "a missing prerequisite is not disguised as done");
  } finally {
    cleanup();
  }
});

test("deps AC4: the store and the plugin layer call the SAME function objects (single source, not equal bodies)", () => {
  assert.equal(pluginJudgeDeps, kernelJudgeDeps, "driver-filters re-exports the kernel judge — ready-pool-check and task_check share one object");
  assert.equal(pluginJudgeDepStatus, kernelJudgeDepStatus, "the status→verdict leaf is one object too");
  // Behavioral anchor for the shared object (the identity above is the structural claim).
  assert.deepEqual(
    kernelJudgeDeps(["a", "b", "c"], (d) => ({ a: "done", b: "superseded", c: "ready" })[d] ?? null),
    { ready: false, doneDeps: ["a"], supersededDeps: ["b"], blockingDeps: ["c"] },
  );
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// READ-FACE BLOB CACHE (tasks/gap-task-read-authority-ref-batch-reread-per-page)
//
// THE DEFECT THESE PIN: `queryPage()` (the `task_list` ABI read) re-read every task blob at the
// merge-target ref on EVERY call — 3,639 ms on the 3,698-task real store to return 3,371 bytes.
// The fix is the blob-OID cache the ready-pool checker already had, extracted to the kernel
// (`packages/quay/src/kernel/git-blob-parse-cache.ts`) and shared by both read faces.
//
// ⛔ WHAT MUST NOT CHANGE — the invariant the cache must not break (硬规则 4b): the status still
// comes from the REF, never from the working tree. Every assertion below is paired with a
// kill-switched (`QUAY_TASK_READ_CACHE=0`) twin that must agree byte-for-byte, so "the cache is what
// changed" is separable from "the code changed".
// ═════════════════════════════════════════════════════════════════════════════════════════════════

/** A REAL git workspace with a diverged `author` (disk) / `develop` (merge target) topology: the
 *  disk says every task is `ready`, `develop` says `done` — so a read that leaks the disk value is
 *  observable, not inferred. `developOnly` ids exist ONLY on develop (absent-on-disk is a different
 *  state); `authorOnly` ids exist only on the disk (absent-on-merge-target). */
function makeRefCacheWorkspace(tag, { ids = ["RC-1", "RC-2", "RC-3"], developOnly = [], authorOnly = [], mergeTarget = "develop" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `quay-store-refcache-${tag}-`));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const loop = mergeTarget === null ? [] : ["loop:", `  merge_target: ${mergeTarget}`];
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", '    tasks_dir: "./tasks"', ...loop, ""].join("\n"),
    "utf8",
  );
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q");
  git("config", "user.email", "store-refcache@example.invalid");
  git("config", "user.name", "store-refcache");
  git("-c", "core.hooksPath=/dev/null", "symbolic-ref", "HEAD", "refs/heads/author");
  const write = (id, status) => fs.writeFileSync(path.join(root, "tasks", `${id}.md`), refCacheBody(id, status), "utf8");
  for (const id of [...ids, ...authorOnly]) write(id, "ready");
  git("add", "-A");
  git("commit", "-qm", "author: every task ready");
  git("checkout", "-q", "-b", "develop");
  for (const id of [...ids, ...developOnly]) write(id, "done");
  // `authorOnly` ids are NEWLY FILED on the doc branch — they must not exist on the merge target,
  // which is the whole point of the `absent-on-merge-target` state.
  for (const id of authorOnly) git("rm", "-q", `tasks/${id}.md`);
  git("add", "-A");
  git("commit", "-qm", "develop: every task done");
  git("checkout", "-q", "author");
  const store = createStore(path.join(root, "tasks"));
  return {
    root,
    tasksDir: path.join(root, "tasks"),
    git,
    store,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
    cacheFile: path.join(root, ".git", "quay-ready-pool-cache", "task-read-cache.json"),
    statuses: (page = { page: 1, pageSize: 100 }) =>
      Object.fromEntries(store.queryPage({}, page).tasks.map((t) => [t.id, t.status])),
  };
}

function refCacheBody(id, status) {
  return `---\nid: ${id}\ntitle: ${id}\nstatus: ${status}\nlabels:\n  - gap\nparent: null\nchildren: []\n---\n## Proposal\n\n${id} — a body long enough to parse (more than forty non-whitespace chars).\n`;
}

/** Count REAL task blobs read (`git cat-file --batch` input lines) around `fn` — the same
 *  PATH-shim instrument `plugin/test/ready-pool-check-s22.test.mjs` uses, so both read faces are
 *  measured by the SAME reading (a wall clock would move with host load; this cannot). */
function countTaskBlobReads(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-store-blobreads-"));
  const log = path.join(dir, "reads.log");
  fs.writeFileSync(log, "");
  const realGit = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const shim = path.join(dir, "git");
  fs.writeFileSync(
    shim,
    [
      "#!/bin/sh",
      'case " $* " in',
      '  *" cat-file --batch "*)',
      `    _t=${JSON.stringify(dir)}/stdin.$$`,
      '    cat > "$_t"',
      `    wc -l < "$_t" | tr -d ' ' >> ${JSON.stringify(log)}`,
      `    exec ${JSON.stringify(realGit)} "$@" < "$_t"`,
      "    ;;",
      "esac",
      `exec ${JSON.stringify(realGit)} "$@"`,
      "",
    ].join("\n"),
  );
  fs.chmodSync(shim, 0o755);
  const prevPath = process.env.PATH;
  process.env.PATH = `${dir}:${prevPath}`;
  try {
    fn();
  } finally {
    process.env.PATH = prevPath;
  }
  const txt = fs.readFileSync(log, "utf8").trim();
  fs.rmSync(dir, { recursive: true, force: true });
  return txt ? txt.split("\n").reduce((s, x) => s + Number(x), 0) : 0;
}

test("read-face cache AC1: a WARM queryPage reads ZERO task blobs and returns byte-identical content", (t) => {
  const w = makeRefCacheWorkspace("ac1", { ids: Array.from({ length: 6 }, (_, i) => `RC-${i}`) });
  t.after(w.cleanup);
  resetBlobCacheReadings();
  resetBlobCacheGitExec();

  const cold = w.store.queryPage({}, { page: 1, pageSize: 2 });
  assert.ok(fs.existsSync(w.cacheFile), "the cold call must WRITE the cache (otherwise there is nothing to be warm)");
  const coldReading = lastBlobCacheReading();
  assert.equal(coldReading.state, "cold-miss", `cold read is a miss: ${JSON.stringify(coldReading)}`);
  assert.equal(coldReading.entries, 6, "every task the ref carries is cached");

  resetBlobCacheGitExec();
  const warm = w.store.queryPage({}, { page: 1, pageSize: 2 });
  assert.equal(blobCacheGitExecTags()["cat-file-blobs"] ?? 0, 0, "steady state must spawn NO cat-file (the whole-store blob read is gone)");
  assert.equal(blobCacheGitExecTags()["ls-tree-tasks"] ?? 0, 0, "the unchanged ref is answered by the sha-keyed in-process memo — not even ls-tree runs");
  assert.equal(lastBlobCacheReading().state, "hit", `warm read is a hit: ${JSON.stringify(lastBlobCacheReading())}`);
  assert.equal(JSON.stringify(warm), JSON.stringify(cold), "the cache must not change ONE response byte");

  // 5 consecutive warm reads: the count is 0 on every one, not just the first (the AC's steady state).
  const samples = [];
  for (let i = 0; i < 5; i += 1) {
    resetBlobCacheGitExec();
    const s = performance.now();
    w.store.queryPage({}, { page: 1, pageSize: 1 });
    samples.push(Number((performance.now() - s).toFixed(1)));
    assert.equal(blobCacheGitExecTags()["cat-file-blobs"] ?? 0, 0, `sample ${i}: warm read spawned cat-file`);
  }
  t.diagnostic(`AC1 warm pageSize:1 samples (ms, 6-task fixture): ${samples.join(", ")}; cache bytes=${fs.statSync(w.cacheFile).size}`);

  // THE NEGATIVE CONTROL: with the kill-switch on, the whole-store blob read is back — so the zero
  // above is the cache's doing and not a predicate that cannot take the false value.
  const prev = process.env.QUAY_TASK_READ_CACHE;
  process.env.QUAY_TASK_READ_CACHE = "0";
  try {
    const reads = countTaskBlobReads(() => w.store.queryPage({}, { page: 1, pageSize: 2 }));
    assert.equal(reads, 6, "kill-switch ⇒ the pre-fix path reads every task blob (the zero above is real)");
    assert.equal(lastBlobCacheReading().state, "disabled", "the kill-switch says so in its own state");
  } finally {
    if (prev === undefined) delete process.env.QUAY_TASK_READ_CACHE;
    else process.env.QUAY_TASK_READ_CACHE = prev;
  }
});

test("read-face cache AC2: ref stays the ONLY status source; a ref advance re-reads ONLY the changed blob", (t) => {
  const w = makeRefCacheWorkspace("ac2", { ids: ["RC-A", "RC-B", "RC-C"], authorOnly: ["RC-AUTHOR-ONLY"] });
  t.after(w.cleanup);

  // Precondition: the two carriers really disagree.
  assert.match(fs.readFileSync(path.join(w.tasksDir, "RC-A.md"), "utf8"), /^status:\s*ready$/m, "disk says ready");
  assert.match(w.git("show", "develop:tasks/RC-A.md"), /^status:\s*done$/m, "develop says done");

  // COLD and WARM both serve the REF, and both carry the provenance of the carrier they read.
  for (const [label, fn] of [
    ["cold", () => w.store.get("RC-A")],
    ["warm", () => { w.store.get("RC-B"); return w.store.get("RC-A"); }],
  ]) {
    const read = fn();
    assert.equal(read.status, "done", `${label}: the ref wins over the disk's ready`);
    assert.equal(read.readFrom, "merge-target:develop", `${label}: the reading names its carrier`);
    assert.equal(read.readFromRef.ref, "develop");
    assert.equal(read.readFromRef.sha, w.git("rev-parse", "develop").trim(), `${label}: the marker pins the exact commit`);
  }

  // An id on disk but NOT at the ref is `absent-on-merge-target` — never the disk's ready/todo —
  // and the cache does not launder it into `present` on the warm path.
  w.store.queryPage({}, { page: 1, pageSize: 100 }); // prime
  const absent = w.store.get("RC-AUTHOR-ONLY");
  assert.equal(absent.readFrom, "absent-on-merge-target");
  assert.equal(absent.status, null, "absent is its own value, not a guessed status");

  // Advance the ref, changing EXACTLY ONE task. Only that blob may be re-read, and the new status
  // must be visible on the very next call (no TTL, no mtime window).
  w.git("checkout", "-q", "develop");
  fs.writeFileSync(path.join(w.tasksDir, "RC-B.md"), refCacheBody("RC-B", "ready"), "utf8");
  w.git("add", "-A");
  w.git("commit", "-qm", "develop: RC-B is ready again");
  // Leave the working tree on `develop` for the read below? No — the ref must be the source even
  // when the disk disagrees, so go back to `author`, whose RC-B is still `ready` on disk.
  w.git("checkout", "-q", "author");

  resetBlobCacheReadings();
  resetBlobCacheGitExec();
  const reads = countTaskBlobReads(() => w.store.queryPage({}, { page: 1, pageSize: 100 }));
  assert.equal(reads, 1, "a ref advance re-reads EXACTLY the changed blob (content-addressed, not ref-tip-addressed)");
  assert.equal(lastBlobCacheReading().detail, "read=1", `the cache reports the same count: ${JSON.stringify(lastBlobCacheReading())}`);
  // The memo is keyed by the COMMIT OID, not by a TTL: an advanced ref must re-list the tree, so a
  // memo hit can never be "the same content" for a different tree.
  assert.equal(blobCacheGitExecTags()["ls-tree-tasks"] ?? 0, 1, "an advanced ref re-lists the tree (the memo is sha-keyed, not time-keyed)");
  assert.equal(w.statuses()["RC-B"], "ready", "the new ref status is immediately visible");
  assert.equal(w.statuses()["RC-A"], "done", "unchanged tasks are unchanged");

  // Negative control: the kill-switch still serves the REF (correctness is not the cache's).
  const prev = process.env.QUAY_TASK_READ_CACHE;
  process.env.QUAY_TASK_READ_CACHE = "0";
  try {
    const read = w.store.get("RC-A");
    assert.equal(read.status, "done", "kill-switch: the ref is still the source");
    assert.equal(read.readFrom, "merge-target:develop");
  } finally {
    if (prev === undefined) delete process.env.QUAY_TASK_READ_CACHE;
    else process.env.QUAY_TASK_READ_CACHE = prev;
  }
});

test("read-face cache AC3: absent / not-evaluated / corrupt / version-drift are DISTINCT and never collapsed", (t) => {
  const w = makeRefCacheWorkspace("ac3", { ids: ["RC-1", "RC-2"], authorOnly: ["RC-NEW"] });
  t.after(w.cleanup);
  const baseline = JSON.stringify(w.store.queryPage({}, { page: 1, pageSize: 100 }));

  // `absent` — an id the ref does not carry — is NOT the same value as `not-evaluated`.
  w.store.queryPage({}, { page: 1, pageSize: 100 });
  assert.equal(w.store.get("RC-NEW").readFrom, "absent-on-merge-target");

  // `not-evaluated` — a declared-but-unresolvable ref — is its own value, and the DISK status never
  // leaks into it (硬规则 3b). The cache is never consulted for this (there is no content to key on).
  const w2 = makeRefCacheWorkspace("ac3-unresolvable", { ids: ["RC-1"], mergeTarget: "no-such-line" });
  t.after(w2.cleanup);
  const notEvaluated = w2.store.get("RC-1");
  assert.equal(notEvaluated.readFrom, "not-evaluated");
  assert.equal(notEvaluated.status, null);
  assert.equal(notEvaluated.readFromRef.reason, "ref-unresolvable:no-such-line");
  assert.ok(!/"status":"ready"/.test(JSON.stringify(notEvaluated)), "the disk status appears nowhere in the reading");

  // A cache that EXISTS but cannot be trusted falls back to the uncached path — and says which
  // failure it was (a single "miss" would make first-run, damage and version drift identical).
  const states = [];
  const arms = [
    ["corrupt", "{ this is not json"],
    ["version-drift", JSON.stringify({ v: 999, entries: {} })],
  ];
  for (const [label, text] of arms) {
    fs.writeFileSync(w.cacheFile, text);
    resetTaskReadFilesMemo(); // a fresh process would re-read the file; the memo (correctly) would not
    resetBlobCacheReadings();
    assert.equal(JSON.stringify(w.store.queryPage({}, { page: 1, pageSize: 100 })), baseline, `${label}: fail-soft ⇒ identical result`);
    states.push([label, lastBlobCacheReading().state]);
  }
  // "Unreadable" must be its own state too — a directory at the cache path makes readFileSync throw
  // EISDIR (chmod 000 is not an option: the suite may run as root, where it does not block).
  fs.rmSync(w.cacheFile, { force: true });
  fs.mkdirSync(w.cacheFile);
  resetTaskReadFilesMemo();
  resetBlobCacheReadings();
  assert.equal(JSON.stringify(w.store.queryPage({}, { page: 1, pageSize: 100 })), baseline, "unreadable: fail-soft ⇒ identical result");
  states.push(["unreadable", lastBlobCacheReading().state]);
  fs.rmSync(w.cacheFile, { recursive: true, force: true });

  // A MISSING cache is the first run — a state of its own, and it must POPULATE rather than bypass.
  resetTaskReadFilesMemo();
  resetBlobCacheReadings();
  w.store.queryPage({}, { page: 1, pageSize: 100 });
  states.push(["absent", lastBlobCacheReading().state]);
  assert.ok(fs.existsSync(w.cacheFile), "an absent cache is written, not bypassed");

  const seen = states.map(([, s]) => s);
  assert.equal(new Set(seen).size, seen.length, `every failure state is DISTINCT: ${JSON.stringify(states)}`);
  assert.ok(!seen.includes("hit"), `no failure state is reported as a hit: ${JSON.stringify(states)}`);
  t.diagnostic(`AC3 cache readings: ${states.map(([k, v]) => `${k}=${v}`).join(", ")} · absent-task=${w.store.get("RC-NEW").readFrom} · not-evaluated=${notEvaluated.readFrom}`);
});

test("read-face cache AC5: bounded by BYTES, resettable, and it never dirties the working tree", (t) => {
  const w = makeRefCacheWorkspace("ac5", { ids: Array.from({ length: 12 }, (_, i) => `RC-${i}`) });
  t.after(w.cleanup);
  const entryCount = () => Object.keys(JSON.parse(fs.readFileSync(w.cacheFile, "utf8")).entries).length;

  w.store.queryPage({}, { page: 1, pageSize: 100 }); // fill uncapped
  assert.equal(entryCount(), 12, "fixture precondition: 12 entries cached");
  const fullBytes = fs.statSync(w.cacheFile).size;

  // The cap is read PER CALL (a module-level const would freeze at import and be untestable).
  const prevCap = process.env.QUAY_TASK_READ_CACHE_MAX_BYTES;
  process.env.QUAY_TASK_READ_CACHE_MAX_BYTES = "1200";
  try {
    // The STORE read face always names the whole ref, so its own poll makes every entry
    // un-droppable: the documented trade is "a slightly fat cache beats a poll that cannot answer".
    // Pin BOTH halves — the answer is never truncated, and the file stays over the cap rather than
    // evicting an entry the poll needed.
    assert.equal(w.store.queryPage({}, { page: 1, pageSize: 100 }).total, 12, "over cap: the poll still answers in full");
    assert.ok(fs.statSync(w.cacheFile).size > 1200, "over cap: the file is left fat on purpose (never evict a polled entry)");

    // A SUBSET poll (the ready-pool checker's shape) makes the other entries evictable, and then
    // the cap must actually shed them — while keeping every id the poll asked for.
    const blobs = listRefTaskBlobs(w.root, "tasks", w.git("rev-parse", "develop").trim());
    assert.ok(blobs && blobs.size === 12, "fixture precondition: the ref names 12 blobs");
    const subsetIds = ["RC-0", "RC-1"];
    loadBlobParseCache(
      {
        gitRoot: w.root,
        relTasksDir: "tasks",
        ref: w.git("rev-parse", "develop").trim(),
        ids: subsetIds,
        cacheFileName: "task-read-cache.json",
        version: 1,
        enabled: true,
        maxBytes: 1200,
        parse: (text) => text,
      },
      blobs,
    );
    const capped = JSON.parse(fs.readFileSync(w.cacheFile, "utf8")).entries;
    assert.ok(Object.keys(capped).length < 12, `the cap must bound the entry set: 12 -> ${Object.keys(capped).length}`);
    for (const id of subsetIds) {
      assert.ok(Object.hasOwn(capped, blobs.get(id)), `polled id ${id} (blob ${blobs.get(id)}) must survive the cap`);
    }
  } finally {
    if (prevCap === undefined) delete process.env.QUAY_TASK_READ_CACHE_MAX_BYTES;
    else process.env.QUAY_TASK_READ_CACHE_MAX_BYTES = prevCap;
  }
  // Uncapped again: the full poll is served and re-populates every entry (the cache is monotone —
  // a capped poll only ever costs a later re-read, never a missing answer). The memo is reset first
  // so the assertion is about the FILE, not about the in-process answer.
  assert.equal(w.store.queryPage({}, { page: 1, pageSize: 100 }).total, 12);
  resetTaskReadFilesMemo();
  assert.equal(w.store.queryPage({}, { page: 1, pageSize: 100 }).total, 12);
  assert.equal(entryCount(), 12, "uncapped: the full poll re-populates every entry");

  // The cache lives in the GIT COMMON DIR — never `.quay/`, never the working tree — so
  // `git status --porcelain` gains nothing. (`.quay-parse-cache.json` is the store's PRE-EXISTING
  // carrier and is gitignored by the repo; it is not this cache's doing.)
  const commonDir = w.git("rev-parse", "--git-common-dir").trim();
  assert.ok(w.cacheFile.startsWith(path.resolve(w.root, commonDir)), `cache is under the git common dir: ${w.cacheFile}`);
  assert.ok(!w.cacheFile.includes(`${path.sep}.quay${path.sep}`), "cache is NOT in .quay/");
  const porcelain = w.git("status", "--porcelain");
  assert.ok(!porcelain.includes("quay-ready-pool-cache"), `the cache must not appear in git status: ${porcelain}`);

  // The test-only reset exports exist and actually clear their memo (a reset that does nothing is
  // indistinguishable from one that works, so prove the memo is repopulated afterwards).
  resetBlobCacheMemo();
  resetTaskReadFilesMemo();
  resetBlobCacheReadings();
  resetBlobCacheGitExec();
  assert.equal(lastBlobCacheReading(), null, "readings reset");
  assert.deepEqual(blobCacheGitExecTags(), {}, "spawn counters reset");
  w.store.queryPage({}, { page: 1, pageSize: 1 });
  assert.ok(lastBlobCacheReading() !== null, "the memo really was dropped (the next call re-resolves the cache dir and re-reads)");

  t.diagnostic(`AC5 cache file bytes (12 tasks)=${fullBytes} · heap_used_mb=${(process.memoryUsage().heapUsed / 1048576).toFixed(1)}`);
});
