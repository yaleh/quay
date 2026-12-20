// @test-group product
// Stage 1 (exp5-M-CRYST-D1) — shared frontmatter-store-base helper, factored
// out of adr-store.js so document-store.js can reuse the same
// parse/serialize/lock/filename-resolution logic without coupling the two
// object kinds' schemas together. RED-first per ADR-001 (TDD).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parseFrontmatter,
  serializeFrontmatter,
  fileNameForId,
  withFileLock,
  slugify,
  makeAssertSafeId,
  walkCarrierStore,
  getCarrierById,
} from "../src/core/frontmatter-store-base.ts";

// Every tmp dir is removed once at the end of this file (the carrier-array + after() pattern) — a
// mkdtemp fixture without cleanup leaks a /tmp dir per run.
const _tmpDirs = [];
after(() => {
  for (const dir of _tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function tmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frontmatter-store-base-"));
  _tmpDirs.push(dir);
  return dir;
}

test("parseFrontmatter extracts YAML frontmatter + body", () => {
  const raw = "---\nid: X-1\ntitle: hello\n---\n## Body\ncontent\n";
  const { frontmatter, body } = parseFrontmatter(raw);
  assert.equal(frontmatter.id, "X-1");
  assert.equal(frontmatter.title, "hello");
  assert.equal(body, "## Body\ncontent\n");
});

test("parseFrontmatter throws on malformed input (no frontmatter block)", () => {
  assert.throws(() => parseFrontmatter("no frontmatter here"), /missing YAML frontmatter block/);
});

test("serializeFrontmatter round-trips with parseFrontmatter", () => {
  const raw = serializeFrontmatter({ id: "X-1", title: "hello" }, "## Body\ncontent");
  const { frontmatter, body } = parseFrontmatter(raw);
  assert.equal(frontmatter.id, "X-1");
  assert.equal(body, "## Body\ncontent");
});

test("slugify lowercases, replaces non-alnum runs with '-', trims, caps length", () => {
  assert.equal(slugify("Hello, World!"), "hello-world");
  assert.equal(slugify(""), "adr");
  assert.equal(slugify(undefined), "adr");
  assert.equal(slugify("a".repeat(100)).length <= 60, true);
});

test("slugify accepts a custom fallback for the empty-title case", () => {
  assert.equal(slugify("", "doc"), "doc");
});

test("fileNameForId matches exact <id>.md or <id>-<slug>.md, not a longer id (dash delimiter)", () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, "X-001-my-title.md"), "x");
  fs.writeFileSync(path.join(dir, "X-0011-other.md"), "x");
  assert.equal(fileNameForId(dir, "X-001"), "X-001-my-title.md");
  // X-001 must NOT match the X-0011 file (dash-delimited prefix match only).
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".md"));
  const found = files.find((f) => f === "X-001.md" || f.startsWith("X-001-"));
  assert.equal(found, "X-001-my-title.md");
});

test("fileNameForId returns null when no file matches", () => {
  const dir = tmpDir();
  assert.equal(fileNameForId(dir, "X-999"), null);
});

test("fileNameForId scopes its directory listing via the passed-in dir param (no hardcoded path)", () => {
  const dirA = tmpDir();
  const dirB = tmpDir();
  fs.writeFileSync(path.join(dirA, "X-001-a.md"), "x");
  fs.writeFileSync(path.join(dirB, "X-001-b.md"), "x");
  assert.equal(fileNameForId(dirA, "X-001"), "X-001-a.md");
  assert.equal(fileNameForId(dirB, "X-001"), "X-001-b.md");
});

test("withFileLock serializes access via a per-id lockfile inside the passed-in dir", () => {
  const dir = tmpDir();
  let ran = false;
  const result = withFileLock(dir, "X-001", () => {
    ran = true;
    // While inside the lock, the lockfile must exist.
    assert.equal(fs.existsSync(path.join(dir, "X-001.lock")), true);
    return 42;
  });
  assert.equal(ran, true);
  assert.equal(result, 42);
  // Lock released after the callback returns.
  assert.equal(fs.existsSync(path.join(dir, "X-001.lock")), false);
});

test("withFileLock releases the lock even if the callback throws", () => {
  const dir = tmpDir();
  assert.throws(() => withFileLock(dir, "X-001", () => { throw new Error("boom"); }), /boom/);
  assert.equal(fs.existsSync(path.join(dir, "X-001.lock")), false);
});

test("withFileLock recovers a stale lock (older than the stale threshold)", () => {
  const dir = tmpDir();
  const lockPath = path.join(dir, "X-001.lock");
  fs.writeFileSync(lockPath, "99999");
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(lockPath, past, past);
  const result = withFileLock(dir, "X-001", () => 7);
  assert.equal(result, 7);
});

// gap-routine-semantic-dedup-scan-assert-safe-id-quad: the four sibling stores
// (adr/document/goal/meta) each carried a near-identical `assertSafeId` local,
// differing only in kind word + id shape + the "must match …" tail. The check now
// lives here, mirroring makeAssertSafeStatus; these tests pin the MECHANICS the
// stores rely on (and the exact message the stores' own tests match on).

test("makeAssertSafeId accepts an id matching a single shape and returns it", () => {
  const assertSafeId = makeAssertSafeId("ADR", /^ADR-\d{3,}$/, "ADR-NNN (>=3 digits)");
  assert.equal(assertSafeId("ADR-001"), "ADR-001");
  assert.equal(assertSafeId("ADR-12345"), "ADR-12345");
});

test("makeAssertSafeId accepts an id matching ANY of several shapes", () => {
  const assertSafeId = makeAssertSafeId("goal", [/^GOAL-\d{3,}$/, /^AC-\d{3,}$/], "GOAL-NNN or AC-NNN (>=3 digits)");
  assert.equal(assertSafeId("GOAL-001"), "GOAL-001");
  assert.equal(assertSafeId("AC-292"), "AC-292");
});

test("makeAssertSafeId rejects a wrong shape / wrong kind / too-few digits, enumerating the kind + shape", () => {
  const assertSafeId = makeAssertSafeId("document", /^DOC-\d{3,}$/, "DOC-NNN (>=3 digits)");
  // wrong kind, too few digits, and a path-traversal attempt are all rejected —
  // regex must be anchored (the traversal string must not sneak through).
  for (const bad of ["ADR-001", "DOC-1", "../../etc/x", ""]) {
    assert.throws(() => assertSafeId(bad), /invalid document id .*must match DOC-NNN \(>=3 digits\)/);
  }
});

test("makeAssertSafeId rejects a non-string id (null/undefined/number/object), not just a bad shape", () => {
  const assertSafeId = makeAssertSafeId("meta", /^META-\d{3,}$/, "META-NNN (>=3 digits)");
  for (const bad of [null, undefined, 42, {}, ["META-001"]]) {
    assert.throws(() => assertSafeId(bad), /invalid meta id .*must match META-NNN \(>=3 digits\)/);
  }
});

test("makeAssertSafeId keeps each store's kind word distinct in the message (no shared hardcoded kind)", () => {
  const adr = makeAssertSafeId("ADR", /^ADR-\d{3,}$/, "ADR-NNN (>=3 digits)");
  const goal = makeAssertSafeId("goal", [/^GOAL-\d{3,}$/, /^AC-\d{3,}$/], "GOAL-NNN or AC-NNN (>=3 digits)");
  assert.throws(() => adr("nope"), /^Error: invalid ADR id "nope": must match ADR-NNN \(>=3 digits\)$/);
  assert.throws(() => goal("nope"), /^Error: invalid goal id "nope": must match GOAL-NNN or AC-NNN \(>=3 digits\)$/);
});

// gap-routine-semantic-dedup-scan-store-listwithmalformed-four-copies: the four
// Core stores (adr/document/goal/meta) each carried a byte-identical tolerant
// walk. It now lives once in `walkCarrierStore`; these tests pin the MECHANICS
// all four depend on, so a store cannot quietly re-inline its own copy again.

function seedCarrier(dir, name, raw) {
  fs.writeFileSync(path.join(dir, name), raw);
}

test("walkCarrierStore returns parseable items + one {file,error} per unparseable carrier", () => {
  const dir = tmpDir();
  seedCarrier(dir, "X-001-a.md", "---\nid: X-001\ntitle: one\n---\nbody\n");
  seedCarrier(dir, "X-002-b.md", "---\nid: X-002\ntitle: two\n---\nbody\n");
  seedCarrier(dir, "X-003-bad.md", "no frontmatter here\n");
  const { items, malformed } = walkCarrierStore({
    dir,
    filePredicate: (f) => f.startsWith("X-"),
    parse: parseFrontmatter,
    toViewModel: (frontmatter, body, updatedAt) => ({ id: frontmatter.id, title: frontmatter.title, body, updatedAt }),
  });
  assert.deepEqual(items.map((i) => i.id), ["X-001", "X-002"], "both parseable carriers are returned");
  assert.deepEqual(malformed, [{ file: "X-003-bad.md", error: "malformed file: missing YAML frontmatter block" }]);
  assert.equal(typeof items[0].updatedAt, "number", "stat mtime rides along");
});

test("walkCarrierStore ignores files outside the name predicate (no .md / other prefix)", () => {
  const dir = tmpDir();
  seedCarrier(dir, "X-001-a.md", "---\nid: X-001\n---\nbody\n");
  seedCarrier(dir, "Y-001-other.md", "---\nid: Y-001\n---\nbody\n");
  seedCarrier(dir, "X-002-notes.txt", "not a carrier\n");
  const { items, malformed } = walkCarrierStore({
    dir,
    filePredicate: (f) => f.startsWith("X-"),
    parse: parseFrontmatter,
    toViewModel: (frontmatter) => ({ id: frontmatter.id }),
  });
  assert.deepEqual(items.map((i) => i.id), ["X-001"]);
  assert.deepEqual(malformed, [], "non-carrier files are not even read");
});

test("walkCarrierStore keeps a missing carrier DIRECTORY loud (readdirSync is not caught)", () => {
  const missing = path.join(os.tmpdir(), `frontmatter-store-base-missing-${process.pid}-${Date.now()}`);
  assert.throws(
    () =>
      walkCarrierStore({
        dir: missing,
        filePredicate: () => true,
        parse: parseFrontmatter,
        toViewModel: () => ({}),
      }),
    /ENOENT/,
  );
});

test("walkCarrierStore keeps an unreadable FILE loud (readFileSync is not caught)", () => {
  const dir = tmpDir();
  // A DIRECTORY whose name matches the predicate: readdirSync lists it, readFileSync throws EISDIR.
  fs.mkdirSync(path.join(dir, "X-001-dir.md"));
  assert.throws(
    () =>
      walkCarrierStore({
        dir,
        filePredicate: (f) => f.startsWith("X-"),
        parse: parseFrontmatter,
        toViewModel: () => ({}),
      }),
    /EISDIR|EACCES/,
  );
});

test("walkCarrierStore applies postProcess over the FULL list, then filters, then id-sorts", () => {
  const dir = tmpDir();
  seedCarrier(dir, "X-002-b.md", "---\nid: X-002\nstatus: done\n---\nbody\n");
  seedCarrier(dir, "X-001-a.md", "---\nid: X-001\nstatus: todo\n---\nbody\n");
  let seenByPostProcess = [];
  const { items } = walkCarrierStore({
    dir,
    filePredicate: (f) => f.startsWith("X-"),
    parse: parseFrontmatter,
    toViewModel: (frontmatter) => ({ id: frontmatter.id, status: frontmatter.status }),
    filters: [(item) => item.status === "todo"],
    postProcess: (all) => {
      seenByPostProcess = all.map((i) => i.id).sort();
    },
  });
  assert.deepEqual(seenByPostProcess, ["X-001", "X-002"], "postProcess sees the full pre-filter list");
  assert.deepEqual(items.map((i) => i.id), ["X-001"], "filters apply AFTER postProcess");
});

test("walkCarrierStore sorts by id (not readdir order)", () => {
  const dir = tmpDir();
  seedCarrier(dir, "X-010-j.md", "---\nid: X-010\n---\nbody\n");
  seedCarrier(dir, "X-002-b.md", "---\nid: X-002\n---\nbody\n");
  seedCarrier(dir, "X-001-a.md", "---\nid: X-001\n---\nbody\n");
  const { items } = walkCarrierStore({
    dir,
    filePredicate: (f) => f.startsWith("X-"),
    parse: parseFrontmatter,
    toViewModel: (frontmatter) => ({ id: frontmatter.id }),
  });
  assert.deepEqual(items.map((i) => i.id), ["X-001", "X-002", "X-010"]);
});

// gap-routine-semantic-dedup-scan-store-get-accessor-triplicate: the four Core
// stores' single-record `get(id)` accessor now lives once in `getCarrierById`.
// These pin the mechanics all four depend on, plus the ONE difference from the
// tolerant walk: an unparseable/unreadable carrier is NOT "absent".

function getOptions(dir) {
  return {
    dir,
    assertSafeId: makeAssertSafeId("X", /^X-\d{3,}$/, "X-NNN (>=3 digits)"),
    parse: parseFrontmatter,
    toViewModel: (frontmatter, body, updatedAt) => ({
      id: frontmatter.id,
      title: frontmatter.title,
      body,
      updatedAt,
    }),
  };
}

test("getCarrierById returns the caller's projection + the stat mtime", () => {
  const dir = tmpDir();
  seedCarrier(dir, "X-001-a.md", "---\nid: X-001\ntitle: one\n---\n## Body\n");
  const vm = getCarrierById("X-001", getOptions(dir));
  assert.deepEqual([vm.id, vm.title, vm.body], ["X-001", "one", "## Body\n"]);
  assert.equal(typeof vm.updatedAt, "number", "stat mtime rides along");
});

test("getCarrierById returns null for an absent id (absent is not an error)", () => {
  const dir = tmpDir();
  seedCarrier(dir, "X-002-b.md", "---\nid: X-002\n---\nbody\n");
  assert.equal(getCarrierById("X-001", getOptions(dir)), null);
});

test("getCarrierById resolves the <id>-<slug>.md prefix but never a longer id", () => {
  const dir = tmpDir();
  seedCarrier(dir, "X-001-a.md", "---\nid: X-001\n---\nbody\n");
  seedCarrier(dir, "X-0011-longer.md", "---\nid: X-0011\n---\nbody\n");
  assert.equal(getCarrierById("X-001", getOptions(dir)).id, "X-001");
});

test("getCarrierById runs the store's OWN id gate before touching disk", () => {
  const missing = path.join(os.tmpdir(), `frontmatter-store-base-missing-${process.pid}-${Date.now()}`);
  assert.throws(
    () => getCarrierById("nope", getOptions(missing)),
    /^Error: invalid X id "nope": must match X-NNN \(>=3 digits\)$/,
  );
});

test("getCarrierById propagates a malformed carrier's parse error (exists ≠ absent)", () => {
  const dir = tmpDir();
  seedCarrier(dir, "X-001-bad.md", "no frontmatter here\n");
  assert.throws(
    () => getCarrierById("X-001", getOptions(dir)),
    /missing YAML frontmatter block/,
  );
});

test("getCarrierById keeps an unreadable FILE loud (only the optional mtime is best-effort)", () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, "X-001-dir.md")); // readdirSync lists it; readFileSync throws EISDIR
  assert.throws(() => getCarrierById("X-001", getOptions(dir)), /EISDIR|EACCES/);
});
