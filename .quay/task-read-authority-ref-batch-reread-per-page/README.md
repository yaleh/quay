# task-read-authority-ref-batch-reread-per-page — evidence

**Task**: `gap-task-read-authority-ref-batch-reread-per-page`
**Store under test**: the REAL workspace store — 3,699 task files, `develop` = `7bcc8b159879aeda330386de39a4b3c8fee22624` (the commit this branch was cut from).
**Host**: local container, Node v24.21.0. All timings are the SAME round on the SAME host; ⛔ no cross-day comparison.

## What changed

`queryPage()` (the `task_list` ABI read) called `readingsForStore()` → `readTaskFilesAtRef()`, which
re-read EVERY task blob at the merge-target ref on EVERY call. A ref is content-addressed, so the
same blob OID never needs a second read. The blob-OID cache that
`plugin/scripts/ready-pool-check.ts` already shipped
(`tasks/gap-ready-pool-check-is-o-pool-size-and-costs-as-much-as-the-whole-suite`) is now the
kernel's single implementation (`packages/quay/src/kernel/git-blob-parse-cache.ts`) and both read
faces import it.

Three layers, and the readings separate them:

| layer | before | after | reading |
|---|---|---|---|
| every task blob read per query | 3,699 blobs, **path-addressed** (`<sha>:tasks/<id>.md`, each specifier costing a tree walk) | 0 blobs | `blobReads` from a PATH-shim counter (see `commands.txt` §2) |
| persistent blob-OID cache | — | hits only; a ref advance re-reads exactly the changed blob | `lastBlobCacheReading()` = `hit` / `cold-miss(read=N)` |
| in-process ref memo (keyed by commit OID) | — | the whole ref read is answered without `ls-tree` | `ls-tree-tasks` spawn count = 0 on the warm path |

## AC → reading map

| AC | reading | where |
|---|---|---|
| AC1 steady-state zero re-read | warm `task_list({pageSize:1})`: **0** blob reads, median **10.0 ms** vs before **3,634.2 ms** (threshold: 3634.2 − 3601.0 + 1.7 = **34.9 ms**); response byte-identical | `after.txt` §1/§2, `before.txt` §1/§3 |
| AC2 ref is the only status source | cold & warm both `done` + `readFrom`/`readFromRef`; ref advance re-reads **read=1**; `QUAY_TASK_READ_CACHE=0` still `done`; response byte-identical to the cached arm | `after.txt` §1/§2 + `store.test.mjs` "read-face cache AC2" |
| AC3 four states not collapsed | `absent-on-merge-target` / `not-evaluated` / `corrupt` / `version-drift` / `unreadable` each its own value; every damaged-cache arm returns the identical result | `store.test.mjs` "read-face cache AC3" (its `t.diagnostic` line is the pasted reading) |
| AC4 ONE cache implementation | ready-pool-check's CODE positions contain 0 `renameSync(` / 0 `mkdirSync(` / 0 `execFileSync("git"` / 0 cache-dir literal; kernel positive control ≥1 each | `plugin/test/ready-pool-check-s22.test.mjs` "AC4 — the blob-OID cache has ONE implementation" |
| AC5 bounded / resettable / clean tree | 39,018,283 B (29,524,692 chars), 3,699 entries, cap 64 MiB; eviction + reset exports + `git status --porcelain` clean | `after.txt` §4 + `store.test.mjs` "read-face cache AC5" |
| AC6 scale invariance | full 3,699 vs 200-task real subset, 20 interleaved `pageSize:1` samples each: full [5.93..10.10] / subset [4.05..8.00] — **ranges overlap**; median gap 1.48 ms < either arm's spread | `after.txt` §3 |

## Limits / residuals (stated, not hidden)

1. **The cold path still pays one `readFileSync` + `JSON.parse` of the cache file** (~56 MB heap for
   the 29.5 M-char payload, `after.txt` §4). That is per PROCESS, not per query: the in-process memo
   (keyed by the commit OID) answers every subsequent query on the same ref. A fresh process pays
   ~200 ms instead of 3.6 s.
2. **The residual size-dependent cost is one `readdirSync` + sort of the task directory**
   (`listIds()`), 0.84 ms median for 3,699 files vs 0.06 ms for 200. It cannot be removed without
   caching the WORKING-TREE listing, which is the write face (a newly filed task must be visible
   immediately) — caching it would trade correctness for ~1 ms.
3. **The cache file is over the ready-pool store cache's 64 MiB cap** (88,077,690 B) — that is the
   pre-existing ready-pool cache, untouched by this task; the new `task-read-cache.json` is 39 MB,
   under the cap. Both sit in `<git-common-dir>/quay-ready-pool-cache/`, so neither dirty the working
   tree.
4. **`updatedAt` is the one field that differs between the main-checkout and worktree arms** — it is
   the task file's mtime, i.e. a property of the CHECKOUT, not of the read face. The byte-identity
   claim for AC1 is therefore made on the SAME workspace (cached vs `QUAY_TASK_READ_CACHE=0`), where
   the responses are `diff`-identical (`after.txt` §2).

## Reproduce

`commands.txt` has the exact commands (probe scripts are inlined there, not checked in — a probe
file would be a stray Touches entry).
