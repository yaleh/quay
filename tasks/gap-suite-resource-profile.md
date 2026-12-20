---
id: gap-suite-resource-profile
title: P1 SUITE-RESOURCE-PROFILE：suite 内分片/跨 suite slot/多级并发的资源画像
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P1
  schema: execution
depends_on:
  - gap-opt-exposure-audit
goal_ac: AC-964
---
## Proposal

AC-964/965 的 suite 读数混在一起：suite 内分片、跨 suite slot、worker/项目/LLM 多级并发没有被拆开；AC-964 的 P50 421.873→323.684s（P95 774.887→689.327s）是小样本，AC-965 的短并发阶段不能推断吞吐。本任务做资源画像与口径复核，不做隔离 A/B、不改配置。

<!-- dedup-ref --> 已有 `gap-suite-parallel-shard-binding`（AC-964）、`gap-fleet-concurrency-resource-scan`（AC-965）、`gap-ac101-lane-concurrency-control-round`、`gap-ac69-suite-slot-full-should-queue-not-wait`、`gap-ci-self-hosted-runner-shares-fleet-host`、`gap-resource-gate-*`；本任务不重复实现分片/并发，只做分层资源读数与样本限制说明。

## Plan

1. 区分 suite 内分片并发、跨 suite slot 并发、worker/项目/LLM 多级并发；读取 `verification-round.jsonl`、`worker-round/outcome`、`quality-round`、suite 日志、PSI/CPU/OOM 载体。
2. 统计 wall time、CPU-seconds、IO PSI、OOM/内存峰值、测试通过/flake/infra abort、完成率；区分共享 host 与项目 cgroup。
3. 复核 AC-964 的 P50/P95 与小样本限制；复核 AC-965 短并发阶段不能推断吞吐的边界。
4. 产出 `docs/analysis/goal918-suite-resource.json`；`scripts/analysis/goal918-suite-resource.mjs --check` 校验分层、单位、n、覆盖、时区、限制说明。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal918-suite-resource.mjs --check` exit 0；JSON 含 suite 内/跨 suite/多级并发分层、wall/CPU-seconds/IO PSI/OOM/内存/通过/flake/infra abort/完成率、n、单位、共享 host vs cgroup。
- [ ] AC-964 的 P50 421.873→323.684s、P95 774.887→689.327s 与小样本限制被逐项复核；AC-965 短并发阶段明确标注「不可推断吞吐」。

## DoD

- [ ] 每个结论都带 n、分母/单位与样本限制；不把 suite 变快直接读成 landed/h 提升。
- [ ] 不做隔离 A/B、不改配置、不发起高负载实验；初步发现仅作待核对假设。

## Touches

- scripts/analysis/goal918-suite-resource.mjs (new)
- docs/analysis/goal918-suite-resource.json (new)
- tasks/gap-suite-resource-profile.md