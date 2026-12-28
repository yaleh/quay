---
id: AC-1090
title: PEC 增量持久化、稳定主题身份与历史快照必须可重放且可增量脏查
status: draft
kind: criterion
goal: GOAL-931
criterion: node scripts/analysis/pec-003-005-graph-history.mjs --check
expect: Persistent graph nodes/relations are written incrementally from
  extraction output with idempotent re-ingest and dirty/retry accounting; theme
  identity survives re-runs and supports explicit merge/split lineage; snapshots
  and time/theme queries replay from stored evidence without reconstructing all
  history; no external graph database is required.
origin: 用户 2026-12-28 Foundation Track 授权：增量持久节点/关系、稳定主题身份与
  merge/split、历史快照与时间语义查询（PEC-003/004/005）；长期 AC 必须可重放、增量/脏查、稳定主题 ID。
timeoutMs: 240000
---
