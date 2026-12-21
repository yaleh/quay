// @test-group engine
// ready-pool-check.test.mjs — the ready-pool maintenance mechanism
// (tasks/gap-promotion-cadence-is-role-volition-not-product-mechanism). Promotion cadence used to
// live in an outer's VOLUNTARY AC-queue (role volition, lost on session/model change); this test
// pins the PRODUCT mechanism: computing the REAL ready pool (excluding not-yet-flipped / fixture /
// PARKED), reporting dispatchable_disjoint (the largest mutually-disjoint pool subset via
// checkTouchesPair) as the CRITERION, and recommending todo→ready promotions in a DEFINED order
// (touch-disjointness FIRST vs the pool + in-flight, then gap-* > DIR-*, then touches-resolve
// first) when pool < floor (= cap × 4, default 20 — dispatch single source).
//
// AC1 floor = cap × 4 (20 at cap 5, configurable) · AC2 dispatchable_disjoint via checkTouchesPair
// AC3 pool-big-but-all-colliding self-report + no-false-report-on-criterion-met · AC4 disjointness
//   ranks before kind, incl. in-flight · AC5 touchesResolve guard kept · AC6 cost asymmetry doc
// AC7 real use · AC8 node:test + @test-group engine
//
// Run: scripts/test.sh plugin/test/ready-pool-check.test.mjs

// SPLIT from ready-pool-check.test.mjs by gap-suite-split-15-over-30s-test-files — shard 22/22 (8 tests). Shared fixtures: ./helpers/ready-pool-check-harness.mjs (single source).

import { test } from "node:test";
import { fileURLToPath } from "node:url";
// The shared comment-mask primitive — used as the POSITIONAL reading for the AC4
// one-implementation pin below (硬规则 2: prose that NAMES a token is not a hit).
import { codeOnlyText } from "../scripts/source-text-lib.ts";
import { analyzeTasks, assert, buildGitHistoryIndex, cacheFixtureBody, execFileSync, fs, loadLandingIndex, loadParsedTaskStoreAtRef, makeGitWorkspace, makeWorkspace, normIndex, normStore, os, path, readTaskStatusAtRef, refTaskIds, rpCachePath, withCacheOff, writeTask } from "./helpers/ready-pool-check-harness.mjs";
// The new judgment is imported DIRECTLY from the script under test (the shared harness above is out
// of this task's ## Touches, so it must not be edited to re-export it).
import {
  judgeUnsatisfiableUnannotatedAc,
  countCompletionCheckboxes,
  isExternalVerificationItem,
  UNSATISFIABLE_AC_DECLARATION_PHRASES,
  UNSATISFIABLE_AC_AFTER_LANDING_PHRASES,
  UNSATISFIABLE_AC_HUMAN_GATE_PHRASES,
  TEMPORAL_BOUND_OPERATORS,
} from "../scripts/ready-pool-check.ts";

test("store cache is CONTENT-KEYED: a task whose blob changed is re-read on the very next call", (t) => {
  const { root, git } = makeGitWorkspace("store-ck", { n: 3 });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ids = refTaskIds(root);

  const before = loadParsedTaskStoreAtRef(root, "HEAD", ids);
  assert.match(before.get("gap-cache-fixture-00000").body, /Fixture gap-cache-fixture-00000/, "fixture precondition");

  // Change ONE task's content and commit it — a new blob object, so a content-keyed cache misses on
  // that entry only. This is the property that makes the cache safe: it cannot serve content for an
  // object it has not seen (there is no mtime/TTL window in which a stale answer is possible).
  writeTask(root, "gap-cache-fixture-00000", { status: "todo", labels: ["gap"], body: "## Proposal\nCHANGED-CONTENT-MARKER a paragraph long enough to clear forty non-whitespace chars.\n" });
  git("add", "-A");
  git("commit", "-qm", "change one task");

  const after = loadParsedTaskStoreAtRef(root, "HEAD", ids);
  assert.match(after.get("gap-cache-fixture-00000").body, /CHANGED-CONTENT-MARKER/, "the changed blob must be re-read, not served stale");
  assert.deepEqual(after.get("gap-cache-fixture-00001").body, before.get("gap-cache-fixture-00001").body, "unchanged blobs stay identical");
});


test("store cache serves the REF, never the working tree (硬规则 4b single-source dispatch read)", (t) => {
  const { root } = makeGitWorkspace("store-ref", { n: 2 });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ids = refTaskIds(root);

  const warm = loadParsedTaskStoreAtRef(root, "HEAD", ids); // prime the cache against the committed ref
  assert.equal(readTaskStatusAtRef(root, "HEAD", "gap-cache-fixture-00000"), "done");

  // Dirty the working tree to a DIFFERENT status WITHOUT committing — the ref is unchanged, the disk
  // now disagrees. A cache that had memoized by anything other than object identity could leak the
  // disk value here; the ref must win on both the cached and the uncached path.
  writeTask(root, "gap-cache-fixture-00000", { status: "ready", labels: ["gap"], body: cacheFixtureBody("gap-cache-fixture-00000", 0) });
  assert.match(fs.readFileSync(path.join(root, "tasks", "gap-cache-fixture-00000.md"), "utf8"), /^status:\s*ready/m, "disk now disagrees with the ref");

  assert.match(loadParsedTaskStoreAtRef(root, "HEAD", ids).get("gap-cache-fixture-00000").frontmatterRaw, /^status:\s*done$/m, "cached read must serve the REF");
  assert.match(withCacheOff(() => loadParsedTaskStoreAtRef(root, "HEAD", ids)).get("gap-cache-fixture-00000").frontmatterRaw, /^status:\s*done$/m, "uncached read must serve the REF too");
  assert.equal(loadParsedTaskStoreAtRef(root, "HEAD", ids).size, warm.size);
});


test("store cache fail-soft: absent, corrupt, version-drifted and kill-switched caches all agree", (t) => {
  const { root } = makeGitWorkspace("store-soft", { n: 12 });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ids = refTaskIds(root);
  const cacheFile = rpCachePath(root, "ready-pool-store-cache.json");
  const baseline = normStore(withCacheOff(() => loadParsedTaskStoreAtRef(root, "HEAD", ids)));

  fs.rmSync(cacheFile, { force: true });
  assert.equal(normStore(loadParsedTaskStoreAtRef(root, "HEAD", ids)), baseline, "absent cache ⇒ identical result");
  fs.writeFileSync(cacheFile, "{ this is not json");
  assert.equal(normStore(loadParsedTaskStoreAtRef(root, "HEAD", ids)), baseline, "corrupt cache ⇒ identical result");
  fs.writeFileSync(cacheFile, JSON.stringify({ v: 999, entries: {} }));
  assert.equal(normStore(loadParsedTaskStoreAtRef(root, "HEAD", ids)), baseline, "version drift ⇒ identical result");
  fs.writeFileSync(cacheFile, JSON.stringify({ v: 1, entries: {} }));
  assert.equal(normStore(loadParsedTaskStoreAtRef(root, "HEAD", ids)), baseline, "empty entry set ⇒ identical result (refetch, never a silent gap)");
  assert.equal(normStore(withCacheOff(() => loadParsedTaskStoreAtRef(root, "HEAD", ids))), baseline, "kill-switch ⇒ identical result");
});


test("store cache KEEPS THE UNION: a subset poll must not evict entries a later full poll needs", (t) => {
  // Pruning the cache to the ids the CURRENT call named is only safe when every caller names the whole
  // store. A scoped caller (a subset analysis, an experiment) would otherwise evict everything else and
  // make the next full poll re-read the entire store — the cache would be a net loss for exactly the
  // mixed-workload case it should serve. Pin the union policy by byte-difference, not by timing.
  const { root } = makeGitWorkspace("store-union", { n: 30 });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ids = refTaskIds(root);
  const cacheFile = rpCachePath(root, "ready-pool-store-cache.json");

  loadParsedTaskStoreAtRef(root, "HEAD", ids);                       // full poll — caches all 30
  const afterFull = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
  assert.equal(Object.keys(afterFull.entries).length, 30, "full poll caches every task");

  loadParsedTaskStoreAtRef(root, "HEAD", ids.slice(0, 3));          // subset poll — must not evict
  const afterSubset = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
  assert.equal(Object.keys(afterSubset.entries).length, 30, "a 3-id poll must not evict the other 27 entries");

  // Interleave the two shapes and assert the entry set is STABLE across it — a re-fetch is not
  // observable as a result change, so the entry set is the only honest reading here.
  loadParsedTaskStoreAtRef(root, "HEAD", ids.slice(0, 3));
  loadParsedTaskStoreAtRef(root, "HEAD", ids);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(cacheFile, "utf8")).entries).length, 30, "interleaving subset and full polls must not shrink the cache");
  assert.equal(normStore(loadParsedTaskStoreAtRef(root, "HEAD", ids)), normStore(withCacheOff(() => loadParsedTaskStoreAtRef(root, "HEAD", ids))), "union-policy cache still agrees with the uncached read");
});


test("store cache SIZE CAP: churn is bounded, but never at the cost of the poll's own entries", (t) => {
  // The union policy bounds growth by BYTES, not by entry set — so the eviction path has to be
  // exercised, not assumed.
  const { root } = makeGitWorkspace("store-cap", { n: 30 });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ids = refTaskIds(root);
  const cacheFile = rpCachePath(root, "ready-pool-store-cache.json");
  const entryCount = () => Object.keys(JSON.parse(fs.readFileSync(cacheFile, "utf8")).entries).length;
  const prevCap = process.env.QUAY_READY_POOL_CACHE_MAX_BYTES;
  t.after(() => { if (prevCap === undefined) delete process.env.QUAY_READY_POOL_CACHE_MAX_BYTES; else process.env.QUAY_READY_POOL_CACHE_MAX_BYTES = prevCap; });

  loadParsedTaskStoreAtRef(root, "HEAD", ids);                       // fill uncapped
  const full = entryCount();
  assert.equal(full, 30, "fixture precondition: 30 entries cached");

  // A SUBSET poll makes the other entries evictable. With a cap that fits only a few, the cache must
  // shed them — and must still answer correctly for the ids it was actually asked about.
  process.env.QUAY_READY_POOL_CACHE_MAX_BYTES = "3000";
  const few = ids.slice(0, 3);
  const sub = loadParsedTaskStoreAtRef(root, "HEAD", few);
  assert.equal(sub.size, 3);
  assert.equal(normStore(sub), normStore(withCacheOff(() => loadParsedTaskStoreAtRef(root, "HEAD", few))), "capped cache still agrees with the uncached read for the polled ids");
  const capped = entryCount();
  assert.ok(capped < full, `the cap must actually bound the entry set: ${full} -> ${capped}`);
  for (const id of few) assert.ok(sub.has(id), `the poll's own id ${id} must survive the cap`);

  // The cap is read PER CALL (a module-level const would freeze at import and be untestable).
  delete process.env.QUAY_READY_POOL_CACHE_MAX_BYTES;
  assert.equal(loadParsedTaskStoreAtRef(root, "HEAD", ids).size, 30, "uncapped again: the full poll is served");
});


test("landing history index: the incremental (A..B) merge equals a full rebuild, and the cache round-trips", (t) => {
  const { root, git } = makeGitWorkspace("land", { n: 0 });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "code"), { recursive: true });
  git("commit", "-q", "--allow-empty", "-m", "gap-land-fixture: base");
  for (const [i, subject] of [["a", "gap-land-a: first"], ["b", "gap-land-b: second"], ["c", "gap-land-c: third"]].entries()) {
    fs.writeFileSync(path.join(root, "code", `f${i}.ts`), `// ${subject}\n`);
    git("add", "-A");
    git("commit", "-qm", subject);
  }

  // Prime the cache at an ANCESTOR, then advance — the second load must take the incremental path.
  const atBase = loadLandingIndex(root, "HEAD~3");
  const full = buildGitHistoryIndex(root, { ref: "HEAD" });
  const incremental = loadLandingIndex(root, "HEAD");
  assert.ok(incremental.commits.size > 0, "fixture must produce commits");
  assert.equal(normIndex(incremental), normIndex(full), "incremental (HEAD~3..HEAD) merge must equal a full rebuild");
  assert.notEqual(normIndex(atBase), "", "the ancestor index must be non-empty (otherwise the delta proves nothing)");

  // Warm read: rehydrating the cache must reproduce the same index (paths are rebuilt from byPath —
  // a consumer reading `commits[h].paths` must not silently get an empty set, 硬规则 3b).
  assert.equal(normIndex(loadLandingIndex(root, "HEAD")), normIndex(full), "cache rehydrate must equal the built index");
  for (const [, rec] of incremental.commits) assert.ok(rec.paths instanceof Set, "commits carry a real paths Set");
});


test("landing history index fail-soft: absent / corrupt cache and a rewritten ref all rebuild correctly", (t) => {
  const { root, git } = makeGitWorkspace("land-soft", { n: 0 });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "code"), { recursive: true });
  git("commit", "-q", "--allow-empty", "-m", "gap-land-soft: base");
  fs.writeFileSync(path.join(root, "code", "x.ts"), "// x\n");
  git("add", "-A");
  git("commit", "-qm", "gap-land-soft: x");

  const expected = normIndex(buildGitHistoryIndex(root, { ref: "HEAD" }));
  const cacheFile = rpCachePath(root, "ready-pool-history-cache.json");
  fs.rmSync(cacheFile, { force: true });
  assert.equal(normIndex(loadLandingIndex(root, "HEAD")), expected, "absent cache ⇒ full rebuild");
  fs.writeFileSync(cacheFile, "@@@ not json");
  assert.equal(normIndex(loadLandingIndex(root, "HEAD")), expected, "corrupt cache ⇒ full rebuild");

  // A cache whose recorded tip is NOT an ancestor of the ref (rewrite / unrelated history) must
  // rebuild rather than union a bogus range.
  const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
  fs.writeFileSync(cacheFile, JSON.stringify({ ...cached, refOid: "0".repeat(40) }));
  assert.equal(normIndex(loadLandingIndex(root, "HEAD")), expected, "non-ancestor tip ⇒ full rebuild");
});


// ── deterministic read counter: a `git` PATH shim that records how many task blobs each arm reads ──
// The mechanism under test is "the cached arm BYPASSES the store read" (the store is content-addressed
// by blob OID — see ready-pool-check.ts's PERSISTENT CONTENT-KEYED CACHES). The honest, load-independent
// reading of that is the NUMBER OF TASK BLOBS READ, not a wall-clock ratio: the ratio is a derived
// quantity that drifts with host load (the four observed full-suite readings — 0.76/0.87/0.76/0.78 —
// all sat just over a 0.75 threshold while the same file passed in isolation every time). A blob-read
// count is deterministic: the same code path reads the same number of blobs regardless of host load.
//
// The instrument interposes at the ONE seam the module itself uses — it shells out to `git`. A
// temporary `git` placed first on PATH delegates to the real binary, but for the batched content read
// (`cat-file --batch`, whose requested ids arrive on stdin) it counts the requested lines first. ⛔ No
// product logic is touched (the same interposition the AC's "counting stub" points at, at the git edge
// rather than the fs edge — the ref read is a git subprocess, not an fs read).
const REAL_GIT = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();

/** Run `fn` with a counting `git` first on PATH; return the number of task blobs the arm requested
 *  through `git cat-file --batch` (the store-content read). Non-batch git calls pass straight through. */
function countGitBlobReads(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rpc-reads-"));
  const log = path.join(dir, "reads.log");
  fs.writeFileSync(log, "");
  const shim = path.join(dir, "git");
  fs.writeFileSync(shim, [
    "#!/bin/sh",
    'case " $* " in',
    '  *" cat-file --batch "*)',
    `    _t=${JSON.stringify(dir)}/stdin.$$`,
    '    cat > "$_t"',
    `    wc -l < "$_t" | tr -d ' ' >> ${JSON.stringify(log)}`,
    `    exec ${JSON.stringify(REAL_GIT)} "$@" < "$_t"`,
    "    ;;",
    "esac",
    `exec ${JSON.stringify(REAL_GIT)} "$@"`,
    "",
  ].join("\n"));
  fs.chmodSync(shim, 0o755);
  const prevPath = process.env.PATH;
  process.env.PATH = `${dir}:${prevPath}`;
  try { fn(); } finally { process.env.PATH = prevPath; }
  const txt = fs.readFileSync(log, "utf8").trim();
  fs.rmSync(dir, { recursive: true, force: true });
  return txt ? txt.split("\n").reduce((s, x) => s + Number(x), 0) : 0;
}

test("AC5 regression: on an N=2000 store the cached call BYPASSES the store read and the bypass arm reads the whole store", (t) => {
  // N ≥ 2,000 — the AC's floor. Mostly `done` (the production store's shape: 2,141 tasks, ~20 ready),
  // so the measurement is the STORE read, not the todo-candidate scan.
  const N = 2000;
  const { root } = makeGitWorkspace("scale", {
    n: N,
    statusFor: (i) => (i % 200 === 0 ? "ready" : i % 50 === 0 ? "todo" : "done"),
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tasksDir = path.join(root, "tasks");
  const run = () => { const t0 = Date.now(); const r = analyzeTasks({ tasksDir, root, taskReadRef: "HEAD" }); return { ms: Date.now() - t0, r }; };

  // The first call is COLD and both asserts the fixture and populates the cache — it is deliberately
  // not one of the measured runs (a cold call is the thing the cache exists to avoid paying for).
  const fixtureStarted = performance.now();
  assert.equal(run().r.scanned, N, `fixture precondition: ${N} tasks scanned`);
  const fixtureMs = performance.now() - fixtureStarted;

  // Two INTERLEAVED arms per iteration, so JIT state and page cache are shared — the comparison is
  // "the same work with the cache vs without", not "this commit vs that commit". Each arm also reports
  // its task-blob read count (the deterministic reading the assertion below uses).
  const cachedMs = [];
  const uncachedMs = [];
  let cachedReads = 0;
  let uncachedReads = 0;
  const cachedShimMs = [];
  const uncachedShimMs = [];
  for (let i = 0; i < 2; i++) {
    let ms = 0;
    const shimStarted = performance.now();
    cachedReads += countGitBlobReads(() => { ms = run().ms; });
    cachedShimMs.push(Math.max(0, performance.now() - shimStarted - ms));
    cachedMs.push(ms);
    ms = 0;
    const uncachedShimStarted = performance.now();
    uncachedReads += countGitBlobReads(() => withCacheOff(() => { ms = run().ms; }));
    uncachedShimMs.push(Math.max(0, performance.now() - uncachedShimStarted - ms));
    uncachedMs.push(ms);
  }
  const tCached = Math.min(...cachedMs);
  const tUncached = Math.min(...uncachedMs);
  const ratio = tCached / tUncached;

  // Report BOTH readings on the PASSING path too — a green run whose numbers nobody can see is the
  // "structure without a reading" shape this repo keeps re-learning (硬规则 3b). The wall-clock ratio
  // stays a DIAGNOSTIC only: it drifts with host load, which is exactly why it is no longer asserted.
  t.diagnostic(`AC5 N=${N}: fixture+warmup=${fixtureMs.toFixed(1)}ms; cached=${tCached}ms uncached=${tUncached}ms ratio=${ratio.toFixed(2)}; shim=${cachedShimMs.map((x) => x.toFixed(1)).join(",")}/${uncachedShimMs.map((x) => x.toFixed(1)).join(",")}ms · task-blob reads cached=${cachedReads} uncached=${uncachedReads} (pre-fix: the kill-switch was a no-op so BOTH arms read the whole store)`);

  // DETERMINISTIC assertion: the cached arm is served from the content-addressed cache, so it reads
  // (near-)nothing; the bypass arm (kill-switch on) must read the whole store, one task file per id.
  // Pre-fix this is RED: the kill-switch was a no-op there, so `cachedReads === uncachedReads === 0`
  // (both arms hit the warm cache) and the second assertion fails.
  const msg = `task-blob reads on an N=${N} store: cached=${cachedReads} uncached=${uncachedReads} (pre-fix: both arms read N)`;
  assert.ok(cachedReads * 10 < N, `cached analyzeTasks must bypass the store read — ${msg}`);
  assert.ok(uncachedReads >= N, `the bypass arm must read the whole store — ${msg}`);
});

// ── executor-unsatisfiable AC, unannotated (gap-executor-unsatisfiable-ac-unannotated-burns-rounds) ──
// An AC whose OWN text declares that the executor structurally cannot satisfy it ("only a human
// writes this line", "after it is merged into develop", "measure again after landing") but which
// carries NO `（待外部）` annotation. The fail-closed default of the AC-completion gate (unannotated
// ⇒ 待本任务) is CORRECT and unchanged; the defect was on the authoring side, so such a task entered
// `ready`, a worker finished everything else, and every round ended「AC 未全勾」with the whole round
// discarded (生产读数 38 轮 / 其中 10 轮 6 个任务属于此族). The new todo→ready check intercepts it
// BEFORE a worker round is burned, naming the offending item.
//
// The five fixtures below are the production samples VERBATIM (three human-gate + two after-landing).

const VERBATIM_UNSAT_AC_SAMPLES = [
  // 人工关卡 / 只能由人写入 — the three verbatim samples from the production readings
  "AC9 人评审门：ADR 的评审裁定已由人给出…这条 AC 不得由执行者代写",
  "AC7 人工关卡——冒烟验收已由人确认：grep -q '^冒烟验收：通过' …该行只能由人 yale 写入，执行者不得代写",
  "人工关卡——忙时输入基准已由人确认…该行只能由人 yale 写入",
  // 落地后才能满足 — the two verbatim samples of the second family
  "AC6 真实落地（合入 develop 并推送 yaleh 之后）：触发 Desktop Release…",
  "落地后实测复查：sqlite3 … 里 agent 档不再增长",
];

/** A minimal contract-shape todo body whose `## Acceptance Criteria` items are supplied verbatim.
 *  `touched` injects the self-touch (`tasks/<id>.md` in `## Touches`) the promotion gate's C8 needs. */
function unsatAcBody(id, acItems, { proposalExtra = "", acExtra = [] } = {}) {
  return [
    "**type:** execution",
    "## Proposal",
    "A real proposal paragraph that is definitely more than forty non-whitespace chars.",
    ...(proposalExtra ? [proposalExtra] : []),
    "## Contract",
    "measure   ready_pool = `node plugin/scripts/ready-pool-check.ts` stdout 的 pool 字段",
    "band      ready_pool = ≥3",
    "invoke    `node plugin/scripts/ready-pool-check.ts`",
    "control   pool<3 有合格候选 ⇒ 推荐；否则不推荐",
    "resume    分两次提交",
    "## Touches",
    `- tasks/${id}.md`,
    "## Acceptance Criteria",
    ...acItems.map((it) => `- [ ] ${it}`),
    ...acExtra,
    "## Definition of Done",
    "standard DoD — the five clauses; meta-enforcer fixture-pinned, definitely long enough content.",
  ].join("\n");
}

test("unsatisfiable-AC judge: the 5 verbatim production samples are HIT unannotated, CLEARED by （待外部） at the item's first-line end (AC1)", () => {
  // Pin the closed enum lives in ONE place and covers the four declared families.
  assert.ok(Array.isArray(UNSATISFIABLE_AC_DECLARATION_PHRASES) && UNSATISFIABLE_AC_DECLARATION_PHRASES.length > 0, "the declaration phrase enum is a non-empty array (single source)");

  const body = unsatAcBody("gap-unsat-ac", VERBATIM_UNSAT_AC_SAMPLES);
  const v = judgeUnsatisfiableUnannotatedAc(body);
  assert.equal(v.evaluated, true, "an AC section IS present ⇒ evaluated");
  assert.equal(v.status, "hit", "unannotated executor-unsatisfiable items ⇒ hit");
  assert.equal(v.hits.length, VERBATIM_UNSAT_AC_SAMPLES.length, `every verbatim sample must be named, got ${JSON.stringify(v.hits)}`);
  for (const s of VERBATIM_UNSAT_AC_SAMPLES) {
    assert.ok(v.hits.includes(s), `hits must name the offending item VERBATIM: ${s}`);
  }

  // The SAME items with `（待外部）` appended at the item's first-line end ⇒ no longer blocked.
  const annotated = unsatAcBody("gap-unsat-ac", VERBATIM_UNSAT_AC_SAMPLES.map((s) => `${s}（待外部）`));
  const va = judgeUnsatisfiableUnannotatedAc(annotated);
  assert.equal(va.evaluated, true);
  assert.equal(va.status, "clean", "the （待外部） annotation clears the item");
  assert.deepEqual(va.hits, [], "no item is named once annotated");
});

test("unsatisfiable-AC gate: an unannotated sample blocks todo→ready and NAMES the item; its annotated twin is promoted-eligible (AC1)", (t) => {
  const root = makeWorkspace("unsat-ac");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-unsat-ac", { status: "todo", labels: ["gap"], body: unsatAcBody("gap-unsat-ac", [VERBATIM_UNSAT_AC_SAMPLES[1]]) });
  writeTask(root, "gap-unsat-ac-ok", { status: "todo", labels: ["gap"], body: unsatAcBody("gap-unsat-ac-ok", [`${VERBATIM_UNSAT_AC_SAMPLES[1]}（待外部）`]) });

  const r = analyzeTasks({ tasksDir: path.join(root, "tasks"), root });
  const blocked = r.candidates.find((c) => c.id === "gap-unsat-ac");
  const ok = r.candidates.find((c) => c.id === "gap-unsat-ac-ok");

  assert.equal(blocked.eligible, false, "an unannotated executor-unsatisfiable AC must NOT be promotion-eligible");
  assert.equal(blocked.unsatisfiableUnannotatedAc.status, "hit");
  assert.ok(blocked.unsatisfiableUnannotatedAc.hits.includes(VERBATIM_UNSAT_AC_SAMPLES[1]), "the --json candidate NAMES the offending item verbatim");
  const intercepted = r.intercepted.find((i) => i.id === "gap-unsat-ac");
  assert.ok(intercepted && intercepted.reason === "unsatisfiable-ac-unannotated", "the blocked promotion is a TRACEABLE decision (intercepted), not a silent skip");
  assert.ok(intercepted.hits.includes(VERBATIM_UNSAT_AC_SAMPLES[1]), "the intercepted entry carries the item text too");

  assert.equal(ok.eligible, true, "the SAME item annotated （待外部） is promotion-eligible (the check is not a blanket block)");
  assert.equal(ok.unsatisfiableUnannotatedAc.status, "clean");
});

test("unsatisfiable-AC negative control: a plain executable AC is NOT hit — the check must not block every unchecked item (AC2)", (t) => {
  const PLAIN = "node scripts/asr-second-adapter-check.mjs 退出 0";
  const v = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-plain-ac", [PLAIN]));
  assert.equal(v.evaluated, true);
  assert.deepEqual(v.hits, [], "an ordinary executable AC carries no declaration ⇒ no hit");

  const root = makeWorkspace("unsat-ac-plain");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeTask(root, "gap-plain-ac", { status: "todo", labels: ["gap"], body: unsatAcBody("gap-plain-ac", [PLAIN]) });
  const r = analyzeTasks({ tasksDir: path.join(root, "tasks"), root });
  const c = r.candidates.find((x) => x.id === "gap-plain-ac");
  assert.equal(c.eligible, true, "the plain-AC task stays promotion-eligible (negative control)");
  assert.equal(r.intercepted.some((i) => i.id === "gap-plain-ac" && i.reason === "unsatisfiable-ac-unannotated"), false);
});

test("unsatisfiable-AC position judgment: a declaration in ## Proposal prose or inside a code fence is NOT an AC item hit (AC3)", () => {
  // (a) the phrase in the Proposal paragraph only; the AC item itself is plain.
  const inProposal = judgeUnsatisfiableUnannotatedAc(
    unsatAcBody("gap-pos", ["node scripts/asr-second-adapter-check.mjs 退出 0"], {
      proposalExtra: "Note: the line 该行只能由人 yale 写入 is a QUOTE of another task's AC, not this one's.",
    }),
  );
  assert.deepEqual(inProposal.hits, [], "a declaration in ## Proposal prose must not be read as an AC item hit");

  // (b) the phrase inside a FENCED code block that lives INSIDE the AC section, with a plain item
  //     outside it — a quoted sample is not the AC's own text.
  const fenced = judgeUnsatisfiableUnannotatedAc(
    unsatAcBody("gap-fence", ["node scripts/asr-second-adapter-check.mjs 退出 0"], {
      acExtra: ["", "```text", "AC7 人工关卡——该行只能由人 yale 写入，执行者不得代写", "```"],
    }),
  );
  assert.deepEqual(fenced.hits, [], "a declaration inside a fenced block must not be read as an AC item hit");

  // control: the SAME phrase as an actual (unfenced) AC item IS a hit — so (a)/(b) prove position,
  // not a broken matcher.
  const real = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-real", ["AC7 人工关卡——该行只能由人 yale 写入，执行者不得代写"]));
  assert.equal(real.hits.length, 1, "the same phrase as a real AC item is a hit (the position tests above are not vacuous)");
});

// ── gap-meta-declaresunsatisfiablebyexecutor ────────────────────────────────────────────────────────
// The AFTER-LANDING phrases (`落地后` / `合入 develop`) are DECLARATIONS only in a declarative clause.
// Two false-positive families had blocked legitimately satisfiable tasks:
//   ① an EVIDENCE INSTRUCTION — "paste the baseline and the post-landing green output":
//      `贴出立案基线（exit 2）与落地后绿灯两份输出` (tasks/gap-semantic-admission-contract-module.md AC1).
//      This task (carrying GOAL-911 AC-919) was judged `hit` ⇒ never dispatchable ⇒ promotion-driver
//      flipped it to needs-human; AC-919's verdict read `fail` for 18 rounds.
//   ② a HYPOTHETICAL/fallback clause — `若 peer 落地后仍命中 ⇒ 本任务执行 fallback` (the earlier
//      tasks/gap-ac355-… instance). It was worked around by an author-side rewrite, so the JUDGE stayed
//      wrong and misfired again ⇒ fix the judge, do not re-write around it.
// The positive direction is pinned too: real declarations (and the corpus form where an evidence verb
// comes AFTER the phrase) must stay HIT — a judge that only ever returns "clean" is not a fix.
const META_UNSAT_EVIDENCE_CLAUSE =
  "AC1 正向：跑判据 ⇒ exit 0。贴出立案基线（exit 2）与落地后绿灯两份输出，以及 git rev-parse HEAD。";
const META_UNSAT_HYPOTHETICAL =
  "re-anchor 生效且不再钉路径：`grep -nE 'acceptance-runner\\.ts' goals/AC-355-*.md` 零命中；若 peer 落地后仍命中 ⇒ 本任务执行 fallback 并按同一判据复验。";
const META_UNSAT_REAL_DECLARATIONS = [
  "AC6 落地后实测复查：sqlite3 里 agent 档不再增长",
  "AC9 人评审门：该行只能由人 yale 写入",
  // evidence verb AFTER the phrase ⇒ still a declaration (the phrase qualifies the item itself)
  "AC5（生产读数）落地后时间窗内一次真实 fan-in 的 suite 日志中该文件不出现在 `passed=false` 行（贴路径 + 时间戳 + 计数 0）",
  // corpus form: the phrase follows a `：` but no evidence verb/conditional precedes it in its clause
  "AC1（能取假，生产载体）：实现落地后，`.quay/verification-round.jsonl` 中该记录的条数 ≥ 3",
];

test("unsatisfiable-AC judge: 落地后 inside an EVIDENCE INSTRUCTION or a HYPOTHETICAL clause is NOT a declaration (gap-meta-declaresunsatisfiablebyexecutor)", () => {
  // The closed enums are still a single source, split by the two families they actually describe.
  assert.ok(UNSATISFIABLE_AC_HUMAN_GATE_PHRASES.length > 0 && UNSATISFIABLE_AC_AFTER_LANDING_PHRASES.length > 0, "both declaration families are non-empty");
  for (const p of [...UNSATISFIABLE_AC_HUMAN_GATE_PHRASES, ...UNSATISFIABLE_AC_AFTER_LANDING_PHRASES]) {
    assert.ok(UNSATISFIABLE_AC_DECLARATION_PHRASES.includes(p), `the public union carries ${p}`);
  }

  // ① evidence instruction ⇒ CLEAN (this was the production misfire: status "hit" before the fix)
  const ev = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-meta-unsat-ev", [META_UNSAT_EVIDENCE_CLAUSE]));
  assert.equal(ev.evaluated, true);
  assert.equal(ev.status, "clean", `an evidence-instruction clause must NOT block promotion, got ${JSON.stringify(ev)}`);
  assert.deepEqual(ev.hits, []);

  // ② hypothetical/fallback clause ⇒ CLEAN (the AC-355 family)
  const hy = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-meta-unsat-hy", [META_UNSAT_HYPOTHETICAL]));
  assert.equal(hy.status, "clean", `a hypothetical clause must NOT block promotion, got ${JSON.stringify(hy)}`);
  assert.deepEqual(hy.hits, []);

  // ③ real declarations ⇒ still HIT, verbatim — the fix must not become a blanket "clean".
  const real = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-meta-unsat-real", META_UNSAT_REAL_DECLARATIONS));
  assert.equal(real.status, "hit", `real declarations must stay hit, got ${JSON.stringify(real)}`);
  for (const item of META_UNSAT_REAL_DECLARATIONS) {
    assert.ok(real.hits.includes(item), `hits must still name ${item} verbatim`);
  }

  // ④ mixed body: the clean item does not mask the real declarations (enumerate, never boolean).
  const mixed = judgeUnsatisfiableUnannotatedAc(
    unsatAcBody("gap-meta-unsat-mixed", [META_UNSAT_EVIDENCE_CLAUSE, ...META_UNSAT_REAL_DECLARATIONS]),
  );
  assert.equal(mixed.status, "hit");
  assert.equal(mixed.hits.length, META_UNSAT_REAL_DECLARATIONS.length, `only the ${META_UNSAT_REAL_DECLARATIONS.length} real declarations are named, got ${JSON.stringify(mixed.hits)}`);
  assert.equal(mixed.hits.includes(META_UNSAT_EVIDENCE_CLAUSE), false, "the evidence-instruction item is not named");
});

// ── gap-cross-project-dogfood-quay-self-usage-c1-5ibcgo ─────────────────────────────────────────────
// A TEMPORAL BOUND is not a declaration: `续期到新日期（晚于落地时刻、不晚于落地后 30 天）` asks the
// executor to pick a date INSIDE a window. It does not say the item is only satisfiable after landing,
// yet the unannotated item was judged `hit` and the task was parked needs-human on 3 consecutive
// rounds (the recorded reason in `.quay/needs-human-parking-recheck.json`). Verbatim production text.
const DEADLINE_BOUND_SAMPLE =
  "AC4（机制落点）只改 MANIFEST `adjudicated[]`：把 7 条 `reviewAfter` 续期到新日期（晚于落地时刻、不晚于落地后 30 天）；`catch-up-develop.reason` 的证据句换成 AC3① 的 goal-ref 读数；`suite-recovery-exhausted.reason` 写明 `steps.length === 0`（:3859）与 `certifiedRun === null`（blocked 的 \"no declared rung produced a complete verdict\"）是两条不同分支。**不改 Shape B 判定逻辑、不改四个 `conditionCmd`、不加永久豁免开关、不新增机制。** 贴 `git diff`。";

test("unsatisfiable-AC judge: 落地后 as the OPERAND of a temporal bound (deadline) is NOT a declaration (gap-cross-project-dogfood-quay-self-usage-c1-5ibcgo)", () => {
  // The closed enum is exported from ONE place and carries the comparison operators.
  assert.ok(Array.isArray(TEMPORAL_BOUND_OPERATORS) && TEMPORAL_BOUND_OPERATORS.includes("不晚于"), "the bound-operator enum is exported (single source)");

  // ① the verbatim production sample ⇒ CLEAN (it was `hit` before the fix).
  const deadline = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-deadline-bound", [DEADLINE_BOUND_SAMPLE]));
  assert.equal(deadline.evaluated, true, "the body IS evaluated (a distinct value from not-evaluated)");
  assert.equal(deadline.status, "clean", `a deadline-bound item must NOT block promotion, got ${JSON.stringify(deadline.hits)}`);
  assert.deepEqual(deadline.hits, []);

  // ② ADJACENCY negative control on the SAME operator: an unrelated `晚于` earlier in the clause does
  //    NOT clear a real post-landing declaration (the operator must GOVERN the phrase).
  const META_UNSAT_UNRELATED_BOUND =
    "AC6 基线 commit 晚于本任务起始提交，落地后实测复查：sqlite3 里 agent 档不再增长";
  const unrelated = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-deadline-ctrl", [META_UNSAT_UNRELATED_BOUND]));
  assert.equal(unrelated.status, "hit", `an unrelated 晚于 must not clear a real declaration, got ${JSON.stringify(unrelated.hits)}`);
  assert.deepEqual(unrelated.hits, [META_UNSAT_UNRELATED_BOUND], "the real declaration is named verbatim");

  // ③ the corpus real declarations stay HIT — the fix must not become a blanket "clean".
  const real = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-deadline-real", META_UNSAT_REAL_DECLARATIONS));
  assert.equal(real.status, "hit", `real declarations must stay hit, got ${JSON.stringify(real)}`);
  assert.equal(real.hits.length, META_UNSAT_REAL_DECLARATIONS.length, "every real declaration is still named");

  // ④ mixed body: the deadline item does not mask the real declarations (enumerate, never boolean).
  const mixed = judgeUnsatisfiableUnannotatedAc(
    unsatAcBody("gap-deadline-mixed", [DEADLINE_BOUND_SAMPLE, ...META_UNSAT_REAL_DECLARATIONS]),
  );
  assert.equal(mixed.status, "hit");
  assert.equal(mixed.hits.length, META_UNSAT_REAL_DECLARATIONS.length, `only the ${META_UNSAT_REAL_DECLARATIONS.length} real declarations are named, got ${JSON.stringify(mixed.hits)}`);
  assert.equal(mixed.hits.includes(DEADLINE_BOUND_SAMPLE), false, "the deadline-bound item is not named");
});

// ── gap-unsatisfiable-ac-judge-attributive-modifier-false-positive ──────────────────────────────────
// FOURTH false-positive form of the same one-sided judge: an ATTRIBUTIVE noun phrase —
// `A1 落地后的脚本` = "the script that exists after A1 landed". A1 is ANOTHER task that ALREADY
// landed, so the item does not say THIS task's executor must wait for a landing. The modifier `的`
// sits to the phrase's RIGHT, so the three left-context arms (evidence verb / conditional marker /
// temporal bound) cannot see it; the fourth arm reads it. Verbatim production sample = this task's
// own AC4, replayed through the same judge.
const ATTRIBUTIVE_AC4_SAMPLE =
  "AC4 声明仍可测：对 A1 落地后的脚本本体跑同一 grep ⇒ 0 命中（两半合起来证明「声明描述机制」与「载体确实不再抄值」同时成立；贴两条读数）。";
// AC2's true-positive control: the SAME vocabulary in a DECLARATIVE position must stay HIT.
const ATTRIBUTIVE_CONTROL_TRUE_POSITIVE = "落地后实测复查：sqlite3 里 agent 档不再增长";

test("unsatisfiable-AC judge: an ATTRIBUTIVE `X 落地后的 Y` is NOT a declaration, and a declarative occurrence is still HIT (gap-unsatisfiable-ac-judge-attributive-modifier-false-positive AC1/AC2)", () => {
  // ① the verbatim production sample ⇒ CLEAN (pre-fix reading was `hit`, naming this item).
  const attributive = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-attributive", [ATTRIBUTIVE_AC4_SAMPLE]));
  assert.equal(attributive.evaluated, true, "the body IS evaluated (a distinct value from not-evaluated)");
  assert.equal(attributive.status, "clean", `an attributive modifier must NOT block promotion, got ${JSON.stringify(attributive.hits)}`);
  assert.deepEqual(attributive.hits, []);

  // ② NEGATIVE CONTROL — remove ONLY the `的`: the same sentence is a declaration again. Without this
  //    arm the assertions above would also pass on a judge that returned a constant `clean`.
  const stripped = ATTRIBUTIVE_AC4_SAMPLE.replace("落地后的脚本", "落地后脚本");
  const hit = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-attributive-ctrl", [stripped]));
  assert.equal(hit.status, "hit", `removing the modifier must restore the hit, got ${JSON.stringify(hit)}`);
  assert.deepEqual(hit.hits, [stripped], "the declaration is named verbatim");

  // ③ ADJACENCY (the SAME judgment the temporal-bound arm makes): a comma, then an unrelated `的`
  //    later in the clause, is NOT attributive — `落地后，…的轮次` stays HIT.
  const NOT_ADJACENT = "实现落地后，`.quay/verification-round.jsonl` 中落地提交时刻之后的轮次里该字段存在";
  const notAdjacent = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-attributive-adj", [NOT_ADJACENT]));
  assert.equal(notAdjacent.status, "hit", `a NON-adjacent 的 must not clear a declaration, got ${JSON.stringify(notAdjacent.hits)}`);

  // ④ markdown emphasis may sit between the phrase and the modifier (`落地后**的**`); an emphasized
  //    NOUN (`落地后**第一次**生产…`) is not a modifier ⇒ still a declaration.
  const emphasized = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-attributive-em", ["对 A1 落地后**的**脚本跑同一 grep"]));
  assert.equal(emphasized.status, "clean", "emphasis between the phrase and 的 does not hide the modifier");
  const emphasizedNoun = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-attributive-em2", ["落地后**第一次**生产事件，其 reason 里带 `tail=`"]));
  assert.equal(emphasizedNoun.status, "hit", "an emphasized NOUN after the phrase is not a modifier ⇒ still a declaration");

  // ⑤ AC2 true-positive sample: the same vocabulary in a declarative position stays HIT.
  const truePositive = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-attributive-tp", [ATTRIBUTIVE_CONTROL_TRUE_POSITIVE]));
  assert.equal(truePositive.status, "hit", `the true-positive sample must stay hit, got ${JSON.stringify(truePositive)}`);
  assert.deepEqual(truePositive.hits, [ATTRIBUTIVE_CONTROL_TRUE_POSITIVE]);

  // ⑥ per-OCCURRENCE judgment: one attributive occurrence must NOT disarm a SECOND, genuinely
  //    declarative occurrence in the same item (enumerate, never boolean). The first clause here was
  //    a hit before this fix; the second one is a real after-landing declaration.
  const MIXED_OCCURRENCE = "该 run 由落地后的 `push: develop` 触发。落地后由 `gh run list` 复核。";
  const mixedOcc = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-attributive-mix", [MIXED_OCCURRENCE]));
  assert.equal(mixedOcc.status, "hit", `a second declarative occurrence keeps the item HIT, got ${JSON.stringify(mixedOcc)}`);
  assert.deepEqual(mixedOcc.hits, [MIXED_OCCURRENCE]);
});

test("unsatisfiable-AC third state: a body with no recognizable AC/DoD section is NOT-EVALUATED, never 'clean' (AC4)", () => {
  const noSections = [
    "**type:** execution",
    "## Proposal",
    "A real proposal paragraph that is definitely more than forty non-whitespace chars.",
    "## Contract",
    "measure   ready_pool = `node plugin/scripts/ready-pool-check.ts` stdout 的 pool 字段",
    "band      ready_pool = ≥3",
    "invoke    `node plugin/scripts/ready-pool-check.ts`",
    "control   pool<3 有合格候选 ⇒ 推荐；否则不推荐",
    "resume    分两次提交",
  ].join("\n");
  const v = judgeUnsatisfiableUnannotatedAc(noSections);
  assert.equal(v.evaluated, false, "no AC/DoD section ⇒ not evaluated");
  assert.equal(v.status, "not-evaluated");
  assert.notEqual(v.status, "clean", "未评估 must NOT share the '合格' value (硬规则③b)");
  assert.notEqual(v.status, "hit");
  assert.equal(v.reason, "no-ac-or-dod-section");

  // The contrast: a body WITH a clean AC section reports the distinct 'clean' value.
  const clean = judgeUnsatisfiableUnannotatedAc(unsatAcBody("gap-clean", ["node scripts/asr-second-adapter-check.mjs 退出 0"]));
  assert.equal(clean.evaluated, true);
  assert.equal(clean.status, "clean");
  assert.notEqual(clean.status, v.status, "the two states are distinguishable");
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// MULTI-LINE ITEMS — gap-unchecked-item-multiline-annotation
//
// THE DEFECT: `uncheckedItems()` matched ONE PHYSICAL LINE per checkbox
// (`/^\s*-\s+\[[^xX]\]\s+(.+)$/gm`), so a multi-line item (the checkbox line + indented
// continuation lines) was truncated at its first line. `（待外部）` is a POSITION judgment — the
// annotation must sit at the item's END — so an annotation stranded on a continuation line was
// invisible and a genuinely external item read as `（待本任务）`. Production reading 2026-12-13:
// two real tasks (creation commits c266bcad8 / 9450c2775) were parked needs-human by the
// promotion judge with `hits` naming exactly their truncated first lines.
//
// THE FIX (single point, NOT one patch per judge): the item now spans its whole list entry — the
// checkbox line plus every following line until the next checkbox line, a heading, a blank line or
// the section end. Both consumers inherit it: `judgeUnsatisfiableUnannotatedAc` (this file) and
// `isLandedCodeComplete` (slot-refill, whose arms live in slot-refill-s17).
// ⛔ The position contract itself is NOT widened: the annotation must still end the ITEM.
// ═══════════════════════════════════════════════════════════════════════════════════════════════

const ML = String.fromCharCode(10); // ⛔ never build fixtures from a literal `- [ ]` inside a JS template

/** The two REAL pre-fix items, at their production shape: the annotation is on the LAST physical
 *  line while the FIRST line is what the old regex returned. (The embedded unpark `node -e` command
 *  is elided as `…`; the real bodies are replayed verbatim through the same judge in the task's
 *  §Verification.) */
const REAL_PRE_FIX_ITEM_C266 = [
  "- [ ] （待外部）合入 develop 后，下一次 anchor 自刷新/接管产生的 adopted-orphan 记录，`failure_reason`",
  "      里出现 `step=`。可复跑的 unpark 检查（期望 `withStep:true`）：",
  "      `node -e \"…adopted_after_exit===true…\"`。（待外部）",
].join(ML);
const REAL_PRE_FIX_ITEM_9450 = [
  "- [ ] 落地后**第一次**生产 `baseline-side signatures unevaluable` 事件，其 reason 里带 `exit=` 与",
  "      `tail:`。可复跑的 unpark 检查（期望 `tail:true`）：",
  "      `node -e \"…o.verdict==='not-evaluated'…\"`。（待外部）",
].join(ML);

/** A finding-shape body carrying a RAW `## AC` block (so a fixture can hold real multi-line items). */
function rawAcBody(acLines) {
  return [
    "**type:** execution",
    "## Proposal",
    "A real proposal paragraph that is definitely more than forty non-whitespace chars.",
    "## Contract",
    "measure   ready_pool = `node plugin/scripts/ready-pool-check.ts` stdout 的 pool 字段",
    "band      ready_pool = ≥3",
    "invoke    `node plugin/scripts/ready-pool-check.ts`",
    "control   pool<3 有合格候选 ⇒ 推荐；否则不推荐",
    "resume    分两次提交",
    "## Touches",
    "- tasks/gap-multiline-fixture.md",
    "## AC",
    ...acLines,
    "## Definition of Done",
    "- [x] standard DoD — the five clauses; meta-enforcer fixture-pinned, definitely long enough.",
  ].join(ML);
}

test("MULTI-LINE item (AC1) — the FULL item is read, and total/checked/unchecked are byte-identical to the per-line counter", () => {
  const body = rawAcBody([
    "- [ ] AC1 多行 item：首行",
    "      续行一",
    "      续行二（待外部）",
    "- [ ] AC2 单行 item",
    "- [x] AC3 已勾 item",
    "      已勾 item 的续行",
  ]);
  const cb = countCompletionCheckboxes(body);
  // COUNTS ARE A DIFFERENT PATH (kernel countAcCheckboxes) — the fix must not move them.
  assert.equal(cb.sectionFound, true, "the AC/DoD section pair is readable");
  assert.equal(cb.total, 4, `total is the checkbox-line count (3 AC + 1 DoD), unchanged by the item SPAN (got ${cb.total})`);
  assert.equal(cb.checked, 2, `checked (AC3 + the DoD box) ${cb.checked}`);
  assert.equal(cb.unchecked, 2, `unchecked ${cb.unchecked}`);
  // The ITEM TEXT is what changed: the whole entry, continuation lines included.
  const acItems = cb.uncheckedItems;
  assert.equal(acItems.length, 2, `one item per UNCHECKED checkbox line, got ${JSON.stringify(acItems)}`);
  assert.equal(acItems[0], ["AC1 多行 item：首行", "续行一", "续行二（待外部）"].join(ML), `the full multi-line item is carried: ${JSON.stringify(acItems[0])}`);
  assert.equal(acItems[1], "AC2 单行 item", "a single-line item is unchanged");
  assert.equal(isExternalVerificationItem(acItems[0]), true, "the annotation at the LAST line's end is at the ITEM's end ⇒ external");
  assert.equal(isExternalVerificationItem(acItems[1]), false, "the unannotated sibling stays 待本任务 (the fix does not make everything external)");
});

test("MULTI-LINE item (AC2) — the two REAL pre-fix bodies replay CLEAN (the annotation on the last line is now read)", () => {
  for (const [name, item] of [["c266bcad8", REAL_PRE_FIX_ITEM_C266], ["9450c2775", REAL_PRE_FIX_ITEM_9450]]) {
    const v = judgeUnsatisfiableUnannotatedAc(rawAcBody([item]));
    assert.equal(v.evaluated, true, `${name}: the AC section IS readable`);
    assert.equal(v.status, "clean", `${name}: the multi-line external item is no longer a hit — got ${JSON.stringify(v)}`);
    assert.deepEqual(v.hits, [], `${name}: no offending item is named`);

    // NEGATIVE CONTROL (⛔ DoD: 判据本身能取假) — the SAME body truncated at the first line is the
    // pre-fix reading: `hit`, naming the truncated text. Without this arm a judge that returned a
    // constant `clean` would pass the assertions above.
    const firstLineOnly = rawAcBody([item.split(ML)[0]]);
    const old = judgeUnsatisfiableUnannotatedAc(firstLineOnly);
    assert.equal(old.status, "hit", `${name}: the first-line-only body (the old reading) MUST still be a hit — got ${JSON.stringify(old)}`);
    assert.equal(old.hits.length, 1, `${name}: exactly one offending item`);
  }
});

test("MULTI-LINE item (AC3) — position contract NOT widened: end-of-item external, no annotation hit, MIDDLE-line annotation hit", () => {
  // (a) annotation at the END of the item's last line ⇒ external.
  const atEnd = rawAcBody([
    "- [ ] AC9 多行 item，注解在末尾：",
    "      这一行只能由人 yale 写入，执行者不得代写。",
    "      （待外部）",
  ]);
  const a = countCompletionCheckboxes(atEnd).uncheckedItems;
  assert.equal(a.length, 1, `one item, got ${JSON.stringify(a)}`);
  assert.equal(isExternalVerificationItem(a[0]), true, "annotation ends the ITEM ⇒ external");
  assert.equal(judgeUnsatisfiableUnannotatedAc(atEnd).status, "clean", "and the judge agrees (clean)");

  // (b) NO annotation anywhere, first line declares after-landing work ⇒ hit (fail-closed).
  const noAnnotation = rawAcBody([
    "- [ ] 落地后第一次生产事件，其 reason 里带 `tail=`",
    "      这一行只能由人 yale 写入，执行者不得代写。",
    "      复核输出见下方。",
  ]);
  const b = judgeUnsatisfiableUnannotatedAc(noAnnotation);
  assert.equal(b.status, "hit", `an unannotated multi-line item stays fail-closed — got ${JSON.stringify(b)}`);
  assert.equal(b.hits.length, 1, "one hit, naming the WHOLE item (not just its first line)");

  // (c) annotation at the end of a MIDDLE continuation line ⇒ still hit: the item continues after it,
  //     so it does not terminate the item. This is the arm that keeps the position contract from
  //     being widened into "（待外部） anywhere in a multi-line item".
  const inMiddle = rawAcBody([
    "- [ ] AC9 多行 item，注解在中间续行（待外部）",
    "      这一行只能由人 yale 写入，执行者不得代写。",
    "      复核输出见下方。",
  ]);
  const c = countCompletionCheckboxes(inMiddle).uncheckedItems;
  assert.equal(isExternalVerificationItem(c[0]), false, "an annotation on a MIDDLE line does not end the item ⇒ not external");
  assert.equal(judgeUnsatisfiableUnannotatedAc(inMiddle).status, "hit", "and the judge still reports it (position contract not widened)");
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════
// AC4 (tasks/gap-task-read-authority-ref-batch-reread-per-page): ONE cache implementation, shared
// with the task store's read face — pinned POSITIONALLY, not by keyword (硬规则 2).
//
// The blob-OID cache used to be built here: cache-dir resolution, atomic JSON write, `ls-tree` OID
// listing, batched `cat-file`. The task store's `queryPage()` re-derived the same blobs on every
// query, because that implementation was not reachable from `packages/**`. It now lives ONCE in
// `packages/quay/src/kernel/git-blob-parse-cache.ts`; this file delegates.
//
// The predicate blanks COMMENT positions (the shared `codeOnlyText` primitive) so the prose above —
// which names every token — cannot make the reading fire. Its POSITIVE control (the kernel source
// must still contain the tokens) is what makes the zeros a measurement rather than an always-zero
// instrument (硬规则 4).
// ═════════════════════════════════════════════════════════════════════════════════════════════════
test("AC4 — the blob-OID cache has ONE implementation: this file delegates, the kernel owns the primitives", () => {
  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const here = codeOnlyText(fs.readFileSync(path.join(HERE, "..", "scripts", "ready-pool-check.ts"), "utf8"));
  const kernelRel = path.join("packages", "quay", "src", "kernel", "git-blob-parse-cache.ts");
  const kernel = codeOnlyText(fs.readFileSync(path.join(HERE, "..", "..", kernelRel), "utf8"));

  const readings = (code) => ({
    // The atomic-write idiom.
    renameSync: (code.match(/renameSync\s*\(/g) ?? []).length,
    // A cache-directory creation.
    mkdirSync: (code.match(/mkdirSync\s*\(/g) ?? []).length,
    // A raw git spawn — every spawn in the shared cache goes through the kernel's instrument.
    rawGitSpawn: (code.match(/execFileSync\s*\(\s*["']git["']/g) ?? []).length,
    // The cache dir NAME is one decision, not two (a second literal is a second implementation that
    // happens to agree today).
    cacheDirLiteral: (code.match(/quay-ready-pool-cache/g) ?? []).length,
  });

  // POSITIVE CONTROL: the kernel really does contain the tokens the zeros below are counting. If it
  // did not, every zero would be an instrument failure wearing the shape of a pass (硬规则 4).
  const k = readings(kernel);
  assert.ok(k.renameSync >= 1, `positive control: the kernel must contain the atomic-write idiom; got ${JSON.stringify(k)}`);
  assert.ok(k.mkdirSync >= 1, `positive control: the kernel must create the cache dir; got ${JSON.stringify(k)}`);
  assert.ok(k.rawGitSpawn >= 1, `positive control: the kernel must own the git spawns; got ${JSON.stringify(k)}`);
  assert.ok(k.cacheDirLiteral >= 1, `positive control: the kernel must name the cache dir; got ${JSON.stringify(k)}`);

  // NEGATIVE: none of it survives in this file's CODE positions.
  const h = readings(here);
  assert.equal(h.renameSync, 0, `ready-pool-check must not re-implement the atomic write; got ${JSON.stringify(h)}`);
  assert.equal(h.mkdirSync, 0, `ready-pool-check must not create its own cache dir; got ${JSON.stringify(h)}`);
  assert.equal(h.rawGitSpawn, 0, `ready-pool-check must not spawn git for the cache; got ${JSON.stringify(h)}`);
  assert.equal(h.cacheDirLiteral, 0, `the cache dir name is the kernel's; got ${JSON.stringify(h)}`);

  // The delegation is to the SAME module the store's read face imports (identity, not resemblance).
  assert.equal(typeof loadParsedTaskStoreAtRef, "function");
});
