---
id: gap-suite-evidence-report
title: "Suite evidence report: one read-only diagnostic surface; runner --help
  must not start a round"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal
Long-session diagnosis currently needs many ad-hoc grep/python/ps calls against .quay/full-suite-state.json, fan-in-suite-*.log (__PERFILE__), suite-load-*.jsonl, fan-in-step-trace.jsonl, cgroup memory.events and the process table. In a measured 3-hour window one session issued 200+ Bash calls and started/observed three full suites in about 11 minutes. Consolidate these readings into one read-only report so one call answers: which round is green/red/not-evaluated, the slowest files, failure attribution, and current build/lock/OOM. Also fix full-suite-runner.ts: on 2026-12-06 a --help invocation was treated as ordinary input and started a round (aborted, but overwrote .quay/full-suite-state.json).

## Plan
- Add read-only plugin/scripts/suite-evidence-report.ts. Default: read <root>/.quay/full-suite-state.json and the latest suite log; print JSON and a human summary.
- Fields: state, source, runId, startedAt/finishedAt/durationMs, planned/terminal file counts, failures (file:line/reason), per-file wall-clock and CPU top-N, current build/lock/OOM readings, and NOT-EVALUATED for every field that cannot be read.
- Reuse existing carriers and parsers: __PERFILE__ comes from measure-suite-reporter.mjs; suite segment/percentiles reuse duration-report.ts helpers/output. Do not create a second statistics definition. If a new parser is unavoidable, put it in one module shared by both readers.
- full-suite-runner.ts: recognize --help/-h, print usage, exit 0, and do not create a worktree, write state, or start a suite. Unknown args fail closed (exit 2) without starting. Negative control: run --help and one unknown flag; assert .quay/full-suite-state.json mtime/content and git worktree list are unchanged.
- Tests: plugin/test/suite-evidence-report.test.mjs (green/red/missing/corrupt states on fixtures) and plugin/test/full-suite-runner-help.test.mjs (spawn --help and an unknown flag; assert no start). Run the report once on the main checkout's real .quay carriers (read-only) and put the output in Evidence.
- Register the new script with the six capability-catalog fields; scripts/test.sh --for-task gap-suite-evidence-report must be green.

## AC
- [x] node --experimental-strip-types plugin/scripts/suite-evidence-report.ts --root <workspace> --json exits 0 on the main checkout's real .quay carriers; JSON contains state/runId/duration/planned+terminal counts/failures/top-N per-file wall+CPU/current build-lock-OOM, and any unreadable sub-reading is NOT-EVALUATED, never 0.
- [x] Missing or corrupt state/log exits 3 with evaluated:false, distinct from green; fixture-only does not count as evidence.
- [x] full-suite-runner.ts --help prints usage and exits 0 without starting a suite, writing state, or creating a worktree; an unknown argument exits 2 without starting. Both negative controls leave state mtime/content and git worktree list unchanged.
- [x] New tests pass; scripts/test.sh --for-task gap-suite-evidence-report passes; capability catalog reports 0 unclassified with the new script declared.
- [ ] The landing commit is reachable from develop, and the Evidence cites the real carrier run made at run time.（待外部）

## DoD
One read-only command gives the latest round's complete diagnostic reading with an explicit three-state NOT-EVALUATED; runner --help and unknown arguments no longer have side effects; tests and the scoped gate pass; the change lands through fan-in.

## Touches
- plugin/scripts/suite-evidence-report.ts
- plugin/scripts/full-suite-runner.ts
- plugin/scripts/duration-report.ts
- plugin/test/suite-evidence-report.test.mjs
- plugin/test/full-suite-runner-help.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-suite-evidence-report.md

## Evidence

**Real-carrier run (made at run time, read-only).** `2026-12-06T20:36:54Z`, script from the landing worktree, root = the main checkout:

```
node --experimental-strip-types plugin/scripts/suite-evidence-report.ts --root /data/home/yale/work/quay --json
# exit 0
```

Verbatim key readings from that JSON:

- `evaluated: true`, `verdict: "green"`, `state: "green"`, `stateReason: "NOT-EVALUATED"`
- `runId: "mfi-gap-routine-semantic-dedup-scan-gate-criterion-driver-twin-1796588696469-b0f5c1"`
- `duration: {"startedAt":"2026-12-06T20:25:24.441Z","finishedAt":"2026-12-06T20:30:18.000Z","durationMs":294034,"elapsedMs":293559}`
- `plannedFiles: 655`, `terminalFiles: 655`, `missingFiles: 0`, `completeness: "complete"` (`completenessSource: "verification-round"`)
- `failures: {"count":0,"main":[],"derived":[],"unattributed":[],"staticCheck":"NOT-EVALUATED","notEvaluatedCheckers":[]}`
- `perFile: {"source":"verification-round","count":655,"passed":655,"failed":0}`; wall dist `{n:655,min:42,median:855,p90:11523,max:69967,mean:3730.552671755725}`; cpu dist `{n:655,min:35.468,median:801.804,p90:7069.126,max:54251.257,mean:2851.4020137404577}` (`cpu.notEvaluatedFiles: 0`)
- wall top-3: `plugin/test/full-suite-runner-cgroup.test.mjs 69967ms`, `plugin/test/driver-cli.test.mjs 58732ms`, `plugin/test/direct-to-develop-bypass-check.test.mjs 47461ms`
- cpu top-3: `packages/quay/test/serve-handlers.test.mjs 54251.257ms`, `packages/quay/test/serve.test.mjs 48354.09ms`, `plugin/test/direct-to-develop-bypass-check.test.mjs 47301.824ms`
- `segments: {"status":"ok","source":"verification-round","staticMs":27880,"serialMs":39856,"lowconcMs":69967,"mainMs":99971,"cpuTimeS":2056.989,"effectiveParallelism":7.334}`
- `current.build.status: "stale"` — `stale=[packages/quay-native/dist/quay-native.js, plugin/vendor/quay/dist/quay.js, plugin/vendor/quay-native/dist/quay-native.js]`, `missing=[]`
- `current.lock: {"status":"ok","held":0,"slots":1}`
- `current.oom: {"status":"ok","source":".../suite-memory-evidence-mfi-gap-routine-...-b0f5c1.json","oomKill":0,"oom":0,"telemetry":"ok","peakBytes":3344388096,"memoryMaxBytes":34359738368}`
- `current.load.last: {"loadavg":32.62,"runq":31,"cpu_stall":0.22,"mem_avail":166731.5,"samples":55}`

**Why the round record and not the suite log — and why no cross-round mixing.** That round had LANDED, and fan-in's `pruneTaskSuiteLogs` (worker-fan-in.ts) deleted `.quay/fan-in-suite-<task>~*.log` minutes after the landing. The report therefore reports `source.suiteLog: {"status":"present","runIdMatch":false,"usedForThisRound":false}` (the newest surviving log belongs to a PREVIOUS round and is deliberately NOT read) and `source.roundRecord: {"status":"present","matched":true,"round":3499}` — per-file + planned/terminal + OOM come from the durable `verification-round.jsonl` record for THIS runId. `plugin/test/suite-evidence-report.test.mjs` pins both the fallback and the "a record for a different runId is never mixed in" negative control.

**Exit 3 / NOT-EVALUATED, real runs (not fixture-only).**

| case | command | result |
|---|---|---|
| missing state carrier | `--root /tmp/<empty-workspace>` | exit 3, `evaluated:false`, `verdict:"NOT-EVALUATED"`, `evaluatedReason:"state carrier missing: .../full-suite-state.json"` |
| corrupt state carrier | real `full-suite-state.json` bytes truncated to 40 | exit 3, `evaluated:false`, `state:"NOT-EVALUATED"`, reason `unparseable state JSON: Unterminated string ...` |
| empty (corrupt) log + the real state | same real state + a 0-byte `full-suite.log` | exit 3, `evaluated:false`, `verdict:"NOT-EVALUATED"`, reason `no suite log and no matching verification-round record ... (log: empty log)` — an undescribable round never exposes a green verdict |

**Tests / gate / catalog / anti-drift.**
- `node --test plugin/test/suite-evidence-report.test.mjs plugin/test/full-suite-runner-help.test.mjs` ⇒ 21/21 pass.
- `bash scripts/test.sh --for-task gap-suite-evidence-report --allow-thin` ⇒ exit 0 (30 tests in the scoped run, 0 fail; static-check tier green).
- `bash plugin/scripts/capability-catalog.sh` ⇒ `summary: 420 scripts | 420 declared | 0 unclassified | 413 ship`.
- `anti-drift-touches-check.ts --task gap-suite-evidence-report --merge-target develop` ⇒ `ANTI-DRIFT OK: 5 actual file(s), all within declared Touches (7 glob(s))`.
- runner negative control (spawned against a temp `--root`): `--help` ⇒ exit 0 + usage; unknown arg ⇒ exit 2 + `unknown argument '...'`; state content AND mtime byte-identical, `git worktree list --porcelain` byte-identical, no `full-suite.log` created (the 2026-12-06 accident shape).

**AC5 landing clause is external.** A per-task worker does not write develop; the fan-in performs the merge after this session exits. The Evidence above is the run-time real-carrier reading AC5's second clause requires.

**Round 2026-12-07 — the suite red was a STATIC CHECK, not a runner defect; fixed.** The prior exited-not-landed covered `step=suite: incomplete suite (1092/1092 files)` and pointed at full-suite-runner.ts. The true cause read from the fan-in suite log (`fan-in-suite-gap-suite-evidence-report~wk-prod-anchor~1796589881051-c954fc.log`) is `STATIC_CHECK_FAILED: rhythm-consumer-check exit=1` — zero tests ever ran. `rhythm-consumer-check` 判据1 classified this script as non-按需 because its CADENCE declaration was written `按需（…annotation…）`, while the checker requires the exact token `按需` (`plugin/scripts/rhythm-consumer-check.ts:368`); a non-按需 mechanism with no call site is RED. Fix (inside this task's own Touches): CADENCE ⇒ exact `按需`; the "非每 tick / 只读诊断面不是心跳" rationale moved into the CONSUMER row, so no information is lost. Re-verified this round in the worktree:
- `rhythm-consumer-check --check --root <worktree>` ⇒ exit 0 (判据1 243 judged / 0 violations; 判据2 170 judged / 0 violations; 判据3 5 / 0).
- `scripts/test.sh --for-task gap-suite-evidence-report --allow-thin` ⇒ exit 0, 30 tests / 0 fail, after `git merge develop` (clean, no conflicts) and rebuilding the four gitignored dist bundles (`PREBUILT_DIST_STALE` from develop's newer `packages/quay/src/kernel/proc-identity.ts`).
- Real-carrier report re-run ⇒ exit 0, `verdict: "green"`, runId `mfi-gap-routine-semantic-dedup-scan-read-file-null-fallback-five-1796591870398-c5dc2c`, planned 1014 / terminal 1014 / missing 0 / failures 0.
- `capability-catalog.sh` ⇒ 420 declared / 0 unclassified; `anti-drift-touches-check.ts` ⇒ 6 actual file(s), all within Touches (7 glob(s)).

## ADR-007 dark-axis

- L_D import-graph (this landing branch): files=646 edges=1865 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 (evaluated=true)

## Blocker

**2026-12-06T20:50:15.030Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (1092/1092 files) — recovery exhausted at floor concurrency 16 — no declared rung produced a complete verdict (16); needs a code/config fix, see plugin/scripts/full-suite-runner.ts
- run_id：wk-prod-anchor
- session_id：29d9afb7-4881-482f-a7e0-006cc2c5c803

**2026-12-07 — 已定位并修复；⛔ 不是 full-suite-runner 缺陷。** 真实原因是静态检查 fail-closed（`STATIC_CHECK_FAILED: rhythm-consumer-check exit=1`，0 tests 开跑），不是 runner 的 suite 编排问题。`suite-evidence-report.ts` 的 CADENCE 写成 `按需（…）`，而 `rhythm-consumer-check.ts:368` 只认精确 `按需` ⇒ 被判为非按需且无 call site ⇒ RED。已改为精确 token（理由移入 CONSUMER 行）；worktree 内 `rhythm-consumer-check --check` exit 0，`scripts/test.sh --for-task gap-suite-evidence-report --allow-thin` exit 0。