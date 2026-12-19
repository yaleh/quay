---
id: AC-999
title: report-refresh 例程的每轮结局必须即时可见：整轮未结束的情况下，报告载体为何陈旧必须是一个具名读数，而不是『从未跑 / 跑失败 /
  未到点』三者同形
status: draft
kind: criterion
goal: GOAL-920
criterion: node --test plugin/test/report-refresh-immediate-visibility.test.mjs
  && node --test --test-reporter=tap --test-name-pattern='immediate'
  plugin/test/report-refresh-immediate-visibility.test.mjs
expect: A quality-gate-driver round whose report-refresh routine returns is
  asserted to emit a kind:"immediate-fact" row naming that routine at return
  time (before the round record is appended), so the outcome that explains a
  stale report carrier survives an unfinished round.
origin: "AC-991's own failure reason this round — 'report carrier is 1685min
  old, beyond 2x its declared 720min interval' — is currently indistinguishable
  from a routine that never ran, because IMMEDIATE_CARRIER_FACTS in
  plugin/scripts/quality-gate-driver.ts carries only goal-outcome-disposition;
  the sibling instance is exactly what AC-978's failure shows
  (drivers.quality.carrierLastTs=2026-12-19T11:11:44.536Z fresh while its
  round-scoped fact is 1682 min old). The already-filed fix (goalAcTasks:
  gap-ac978-throughput-round-fact-round-end-only-visibility, status ready) is
  scoped to the throughput-ab-refresh name only, so this goal's producer stays
  dark."
---
