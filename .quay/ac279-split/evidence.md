# Evidence — gap-suite-goal-driver-monolith-recreated

Worktree: `/home/yale/work/quay-worktrees/gap-suite-goal-driver-monolith-recreated`
Branch: `task/gap-suite-goal-driver-monolith-recreated`
All raw readouts live next to this file under `.quay/ac279-split/` (untracked).

## AC1 — AC-279 criterion, RUN VERBATIM

`AC-279` read from the main checkout's goal store (`createGoalStore(<主检出>/goals).get("AC-279")`),
executed with `runAcceptanceCapture({command: criterion, cwd: <worktree>})` — not a re-written
equivalent predicate.

- `CRITERION_BYTES=1967`
- `CRITERION_SHA256=7fdda7991cc4b56a738f5e1d733a268763cddbf7516f52947ae4f5ce6d0c8bd6`
- split-completed worktree ⇒ `EXIT_CODE=0`
- output: `OK — all 15 originally-offending files have been split/removed from their monolithic form`

Raw: `.quay/ac279-split/ac1-ac2-criterion.txt` (READING 1).

## AC2 — negative control (same criterion, same command)

Temp dir with ONE of the 15 offender paths re-created (`mkdir -p plugin/test` + empty file):

- with `plugin/test/goal-driver.test.mjs` present ⇒ `EXIT_CODE=1`
  `CAUSE=offender-still-monolithic — 1/15 of the real-measured >30s-wall-clock test files still exist unchanged at their original path: plugin/test/goal-driver.test.mjs`
- after `rm` of that file, same dir, same criterion ⇒ `EXIT_CODE=0`

Raw: `.quay/ac279-split/ac1-ac2-criterion.txt` (READINGS 2 and 3).

## AC3 — the 17 case names are preserved exactly, none duplicated

- before set: `17` names (`grep -oP '^test\("\K[^"]+' plugin/test/goal-driver.test.mjs | sort`)
- after set (union of s15..s19): `17` names
- `diff before after` ⇒ empty (`NAMES_IDENTICAL`)
- each of the 17 names occurs exactly once across `plugin/test` + `packages/*/test` (0 count≠1)

Raw: `.quay/ac279-split/before-test-names.txt`, `.quay/ac279-split/after-test-names.txt`.

## AC4 — every new shard's measured wall clock < 30000 ms

Isolated `node --test <file>` wall readings (the development-time substitute the AC allows; the
full-suite `__PERFILE__ duration_ms=` reading is recorded under AC6). `nproc=128`.

| file | duration_ms | wall |
|---|---|---|
| plugin/test/goal-driver-s17.test.mjs | 15613.15 | 15.63 s |
| plugin/test/goal-driver-s19.test.mjs | 12962.17 | 12.98 s |
| plugin/test/goal-driver-s18.test.mjs | 2853.05 | 2.87 s |
| plugin/test/goal-driver-s16.test.mjs | 2129.00 | 2.15 s |
| plugin/test/goal-driver-s15.test.mjs | 639.86 | 0.66 s |

Slowest 5 = all 5 shards; max 15.63 s < 30 s.

## AC5 — registration duty

- `grep -L '^// @test-group' plugin/test/goal-driver-s1[5-9].test.mjs` ⇒ **empty output** (exit 1);
  each of the five carries `// @test-group serial` (inherited lane).
- `bash plugin/scripts/test-file-snapshot.sh --repo-relative check docs/analysis/test-file-baseline.txt`
  ⇒ `test-file-snapshot: OK — baseline intact; 0 addition(s) since baseline`, exit 0
- `bash plugin/scripts/test-framework-policy-check.sh <worktree>` ⇒
  `test-framework-policy-check — 1088 glob file(s), 33 exemption(s)` / `PASS: ...`, exit 0

## AC6 — no regression

- `bash scripts/test.sh --for-task gap-suite-goal-driver-monolith-recreated --allow-thin` ⇒ exit 0,
  `pass 483 / fail 0 / cancelled 0`
- full suite `bash scripts/test.sh` (one real run, `nproc=128`) ⇒ **exit 0**;
  1088 per-file summaries, **every one `ℹ fail 0` and `ℹ cancelled 0`** (no non-zero
  fail/cancelled line exists in the log), summed `12931` tests.
  Carrier: `.quay/ac279-split/full-suite.log` (copy of the run's log) — its last line is
  `FULL_SUITE_EXIT=0`; the authoritative per-file lines are its `__PERFILE__ duration_ms=` rows
  (1109 of them).

AC4's AUTHORITATIVE reading (same full-suite run, not the isolated substitute):

| file | __PERFILE__ duration_ms |
|---|---|
| plugin/test/goal-driver-s17.test.mjs | 12306 |
| plugin/test/goal-driver-s19.test.mjs | 7897 |
| plugin/test/goal-driver-s18.test.mjs | 1681 |
| plugin/test/goal-driver-s16.test.mjs | 1275 |
| plugin/test/goal-driver-s15.test.mjs | 297 |

All five < 30000 ms; `passed=true` on every row.

## AC7 — anti-resurrection gate, two directions

Rule C4 in `plugin/scripts/test-framework-policy-check.ts` (already in `run_static_checks`):
for every `<dir>/<stem>-sNN.test.mjs` in the canonical glob, `<dir>/<stem>.test.mjs` must not be in it.

- invariant source: `canonicalTestFiles(root)` → `parseCanonicalGlobs()` reads `glob=(...)` from
  `scripts/test.sh` (the single source). ⛔ no hand-written offender list.
- `--selftest` ⇒ `test-framework-policy-check --selftest: 25 passed, 0 failed`, exit 0.
  RED cases name the resurrected path; GREEN case passes; a THIRD RED case proves the rule is
  generic (`packages/quay/test/other.test.mjs` next to `other-s01.test.mjs`), not a goal-driver
  special case.
- unit RED (fixture with the monolith next to its shard) ⇒ failure includes
  `AC7: plugin/test/goal-driver.test.mjs is the monolithic base ...`
- real completed worktree ⇒ exit 0 / `PASS` (monolith absent).
- CLI two-direction fixture (`plugin/test/test-framework-policy-check.test.mjs`): building the
  offender path ⇒ exit 1 + `AC7: plugin/test/goal-driver.test.mjs is the monolithic base`;
  removing it ⇒ exit 0 + `PASS`.

## AC8 — live-reference sweep (hard rule 5b)

`grep -rn 'goal-driver\.test\.mjs'` excluding `.git/ .quay/ .claude/ node_modules/` ⇒ **112 hits**,
all in the four permitted classes:

1. `docs/evidence/` historical evidence: 10 hits (4 files)
2. `tasks/` + `goals/` records: 94 hits (goals 1, tasks 93)
3. `plugin/fixtures/` captured transcript fixture: 1 hit
4. this gate's own negative-control fixture: `plugin/scripts/test-framework-policy-check.ts` 2 hits
   (selftest strings) + `plugin/test/test-framework-policy-check.test.mjs` 5 hits

Code comments / live docs: **0**. `goal-driver-s01..s13` now name themselves in both the header
line and the `// Run:` line; the harness derives `repoRoot` from its own `import.meta.url`.

Raw: `.quay/ac279-split/ac8-grep-after.txt`.
