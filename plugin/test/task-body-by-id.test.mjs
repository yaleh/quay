// @test-group engine
// task-body-by-id.test.mjs — the drift guard for the ONE {id} → {id, body} task-store reader
// (task gap-routine-semantic-dedup-scan-readtasks-duplicate).
//
// WHY THIS FILE EXISTS: the routine `semantic-dedup-scan` filed the SAME duplication four times
// (2026-10-04, 2026-10-10, 2026-10-13, 2026-11-06 — all `real-duplication`, all `suggestedAction:
// extract`): `plugin/scripts/inner-wakeup-heartbeat-check.ts` and `plugin/scripts/ready-pool-check.ts`
// each carried a local `readTasks(ids)` closure reading `<tasksDir>/<id>.md` into `{id, body}` and
// skipping vanished ids with the same comment. The first three filings left both copies in place, so
// the scan found them again. The fix is structural: ONE definition at
// `plugin/scripts/task-body-by-id.ts`, imported by both consumers.
//
// Two halves, deliberately independent:
//   ① BEHAVIOUR — the extracted contract the two consumers rely on (input order preserved; a vanished
//      id skipped, never thrown; raw body, unparsed; empty input ⇒ a MEASURED empty result).
//   ② STRUCTURE — the single-definition assertion. A re-introduced local copy fails here even when its
//      body is byte-identical to the canonical one today, which is what makes the reduction stick
//      under the next edit rather than under the next scan.
//
// ⛔ The THIRD `readTasks` (`long-term-guarantee-goal-backed-check.ts`) is NOT part of this guard: it
// is a bulk projection over the whole tasks dir producing `DeliveryCriticalTaskLike[]`, not an
// id-set reader — the routine finding says so verbatim. Only the two id-set readers are asserted.
//
// Run: scripts/test.sh plugin/test/task-body-by-id.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readTaskBodiesById } from "../scripts/task-body-by-id.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

/** A throwaway `<tmp>/tasks` store seeded with the given id → text map. */
function makeStore(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "task-body-by-id-"));
  const tasksDir = path.join(root, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  for (const [id, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(tasksDir, `${id}.md`), text);
  }
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return tasksDir;
}

const BODY_A = "---\nid: gap-a\nstatus: ready\n---\n## AC\n- [ ] a\n";
const BODY_B = "---\nid: gap-b\nstatus: todo\n---\n## AC\n- [ ] b\n";

// ── ① BEHAVIOUR ──────────────────────────────────────────────────────────────────────────────

test("reads every present id, preserving INPUT order and the RAW file text (frontmatter included)", (t) => {
  const tasksDir = makeStore(t, { "gap-a": BODY_A, "gap-b": BODY_B });
  // Input order is B, A — the result must follow the caller's order, never a directory sort.
  assert.deepEqual(readTaskBodiesById(tasksDir, ["gap-b", "gap-a"]), [
    { id: "gap-b", body: BODY_B },
    { id: "gap-a", body: BODY_A },
  ]);
  // RAW, not parsed: the frontmatter block is still part of `body` (consumers run their own
  // projections — parseTask / touches extraction — over it).
  const [first] = readTaskBodiesById(tasksDir, ["gap-a"]);
  assert.equal(first.body, BODY_A, "body is the file text verbatim");
  assert.ok(first.body.startsWith("---\n"), "the frontmatter delimiter is not stripped");
});

test("a VANISHED id is skipped, not thrown — the set comes from caller bookkeeping, not the store", (t) => {
  const tasksDir = makeStore(t, { "gap-a": BODY_A });
  // `gap-gone` has no file: a closed-but-live task deleted behind the caller, or a worktree slug that
  // never resolved to a task id. The caller keeps the id; the reader drops it. This is the exact
  // advisory skip both original closures documented.
  assert.deepEqual(readTaskBodiesById(tasksDir, ["gap-gone", "gap-a", "gap-also-gone"]), [{ id: "gap-a", body: BODY_A }]);
});

test("an EMPTY id list and an ABSENT tasks dir both yield a measured empty result", (t) => {
  const tasksDir = makeStore(t, { "gap-a": BODY_A });
  assert.deepEqual(readTaskBodiesById(tasksDir, []), [], "no ids asked for ⇒ nothing read");
  // A tasks dir that does not exist is "every id vanished" — same advisory policy, not an error.
  assert.deepEqual(readTaskBodiesById(path.join(tasksDir, "does-not-exist"), ["gap-a"]), []);
});

// ── ② STRUCTURE — the single-definition assertion ─────────────────────────────────────────────

const SURFACES = [path.join(REPO_ROOT, "plugin", "scripts"), ...productSrcDirs()];
const CANONICAL = path.join("plugin", "scripts", "task-body-by-id.ts");
const CONSUMERS = [
  path.join("plugin", "scripts", "inner-wakeup-heartbeat-check.ts"),
  path.join("plugin", "scripts", "ready-pool-check.ts"),
];
/** The comment line that was byte-identical in BOTH deleted closures — a stable fingerprint of the
 *  reader body that is independent of variable naming, so it survives a rename of the function. */
const VANISHED_ID_MARKER = "a vanished id is not a failure";
/** The definition, keyed on the EXPORT name (the other half of the same assertion). */
const DEFINITION_MARKER = "export function readTaskBodiesById(";

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name === "node_modules" || e.name === "dist" || e.name === "vendor" || e.name === "archive") continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, out);
    else if (/\.(ts|mjs|js)$/.test(e.name)) out.push(abs);
  }
  return out;
}

/** The product code surface the routine probe scans: `packages/<pkg>/src`. */
function productSrcDirs() {
  const packagesDir = path.join(REPO_ROOT, "packages");
  return fs
    .readdirSync(packagesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(packagesDir, e.name, "src"))
    .filter((d) => fs.existsSync(d));
}

/** ONE pass over the two code surfaces (the same ones the routine probe scans), collecting both
 *  needles. A single read per file — the guard runs inside the full suite, so it must not be an
 *  O(surface) × needles walk. Returns repo-relative paths per needle. */
function scanSurfaces(needles) {
  const hits = Object.fromEntries(needles.map((n) => [n, []]));
  for (const surface of SURFACES) {
    for (const file of walk(surface, [])) {
      const src = fs.readFileSync(file, "utf8");
      for (const n of needles) if (src.includes(n)) hits[n].push(path.relative(REPO_ROOT, file));
    }
  }
  for (const n of needles) hits[n].sort();
  return hits;
}

test("the reader body exists in EXACTLY one file — the canonical module (negative: a re-introduced copy fails)", () => {
  // 判据: the vanished-id skip marker AND the export definition, counted by position across the two
  // surfaces. The old twin declared both twice; the reduction leaves one. Naming-independent on the
  // marker half, so renaming the function locally cannot sneak a copy back in.
  const hits = scanSurfaces([VANISHED_ID_MARKER, DEFINITION_MARKER]);
  assert.deepEqual(hits[VANISHED_ID_MARKER], [CANONICAL], "the {id}→{id,body} reader dereferences one source only");
  assert.deepEqual(hits[DEFINITION_MARKER], [CANONICAL], "exactly one definition of the canonical reader");
});

test("both consumers IMPORT the canonical reader and declare no local copy", () => {
  for (const rel of CONSUMERS) {
    const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    assert.match(src, /import\s*\{[^}]*\breadTaskBodiesById\b[^}]*\}\s*from\s*"\.\/task-body-by-id\.ts"/, `${rel} must import the canonical reader`);
    assert.doesNotMatch(src, /const\s+readTasks\s*=/, `${rel} must not re-declare the id-set reader`);
    assert.ok(!src.includes(VANISHED_ID_MARKER), `${rel} must not carry the reader body`);
  }
});
