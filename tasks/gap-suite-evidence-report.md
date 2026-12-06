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
- [ ] node --experimental-strip-types plugin/scripts/suite-evidence-report.ts --root <workspace> --json exits 0 on the main checkout's real .quay carriers; JSON contains state/runId/duration/planned+terminal counts/failures/top-N per-file wall+CPU/current build-lock-OOM, and any unreadable sub-reading is NOT-EVALUATED, never 0.
- [ ] Missing or corrupt state/log exits 3 with evaluated:false, distinct from green; fixture-only does not count as evidence.
- [ ] full-suite-runner.ts --help prints usage and exits 0 without starting a suite, writing state, or creating a worktree; an unknown argument exits 2 without starting. Both negative controls leave state mtime/content and git worktree list unchanged.
- [ ] New tests pass; scripts/test.sh --for-task gap-suite-evidence-report passes; capability catalog reports 0 unclassified with the new script declared.
- [ ] The landing commit is reachable from develop, and the Evidence cites the real carrier run made at run time.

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
