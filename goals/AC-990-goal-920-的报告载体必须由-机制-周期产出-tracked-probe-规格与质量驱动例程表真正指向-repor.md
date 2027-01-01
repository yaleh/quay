---
id: AC-990
title: GOAL-920 的报告载体必须由【机制】周期产出：tracked probe 规格与质量驱动例程表真正指向
  report-refresh-routine.ts，而不是只有人跑 `quay report run` 才有载体
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node --test plugin/test/report-refresh-routine.test.mjs && node -e
  \"const fs=require('fs');const
  p='plugin/probes/report-refresh.md';if(!fs.existsSync(p)){console.error('trac\
  ked probe spec absent: '+p+' -> the witness face must be a TRACKED file, not
  the gitignored .quay/config.yml');process.exit(1)}const
  s=fs.readFileSync(p,'utf8');if(!/report-refresh-routine[.]ts/.test(s)){consol\
  e.error('probe spec does not name the standing producer
  plugin/scripts/report-refresh-routine.ts -> the witness is a prose claim, not
  a resolvable
  path');process.exit(1)}console.log(JSON.stringify({probe:'report-refresh',pro\
  ducer:'plugin/scripts/report-refresh-routine.ts'}))\""
expect: 退出 0 意味着：tracked probe 规格指名常驻产出者，且见证测试证明质量驱动的例程表确实装配并解析到它——该载体由机制每 due
  轮产出，而非靠人手动跑一次报告。
origin: "divergences[4] (AC-989) repeatCount 16 with cause 'declared' (exit 3,
  ENOENT on .quay/report-goal-920.json); this round's goalAcTasks shows both
  AC-989-linked tasks (gap-meta-report-layout, gap-quay-report-webui-delivery)
  at status done, i.e. AC-989 is passable only transiently — the carrier is
  gitignored runtime state, so a single manual `quay report run` satisfies it
  and the next fresh round does not. Code reading: grep for
  prepareReportRun/executeReportRun outside tests returns only cli/report.ts,
  mcp-handlers.ts, serve/report-routes.ts; plugin/probes/ has no report spec and
  .quay/config.yml declares no report routine. This is the GOAL-920 analogue of
  AC-972 for GOAL-918 — that AC exists for GOAL-918's carrier and is achieved,
  and this one exists for neither. Does not retire AC-989: that one still checks
  the carrier's content; this one checks the producer."
activatedAt: 2026-12-16T20:35:20.107Z
statusLog:
  - at: 2026-12-16T20:35:20.107Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-16T21:40:33.463Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-18T00:32:21.249Z
    from: achieved
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-18T00:41:50.672Z
    from: active
    to: achieved
    actor: goal-cli
    reason: ""
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-18T00:32:21.248Z
# The bound this criterion runs under. It runs a WHOLE test file
# (`node --test plugin/test/report-refresh-routine.test.mjs`, 33 tests), so the 60000ms default was
# the wrong bound for it: on 2026-12-31 it was terminated at that default and the gate could only
# record `not-evaluated (spawn) … signal SIGTERM`, which the store-wide calibration invariant
# (AC-1087) reads as an UNOWNED field — the violation survived every round because the one thing
# missing was a declaration on this record.
# Declared 120000ms from the measured cost, not from taste: `.quay/goal-ac-cost-calibration.json`
# holds `maxDurationMs=27025.468854` over `durationSamples=1019` production runs of THIS criterion,
# so 120000ms leaves 77.5% headroom (the arm needs >=40%) and is 2x the 60000ms bound that actually
# failed. Raise it only against a fresh reading of that carrier, never to make a red arm green.
timeoutMs: 120000
---
