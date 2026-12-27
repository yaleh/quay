---
id: GOAL-920
title: Quay task semantic extraction and full-history reporting
status: active
kind: goal
origin: 用户 2026-12-16 明确裁定：Quay 专注高质量、高效地维护 task 语义信息、生成完整全历史报告并在 Quay Web UI
  交付；不引入费用、用户、租户或预算管理。
activatedAt: 2026-12-16T08:15:08.094Z
statusLog:
  - at: 2026-12-16T08:15:08.095Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
---
## 命题

Quay 应成为 task 语义 extraction、完整全历史报告生成和报告交付的唯一产品责任方：对所有当前 task 维护可复用的 section-level 语义信息，按冻结的全量 task 快照增量补齐并生成完整报告，通过 CLI、MCP 和 Quay Web UI 提供持久状态、报告产物、引用校验和展示窗口筛选。Cloudpit 只消费稳定接口并负责其产品层渲染，不再复制 Quay 的 task section 规范化、extraction 指纹或报告运行状态。

第二阶段范围（用户 2026-12-17 裁定）：以已实测的 section batching 与 4/8/16 并发数据为起点，提供 workspace 连续冷启动、多 workspace 全局并发协调、recent-first 且防饥饿的 dirty-section 处理，以及 warmup 过程中可读的部分报告。正式 latest 只能由覆盖冻结 snapshot 全部 eligible sections、实际 Claude map/reduce 与 citation 校验成功的完整报告更新。

## 范围

S1：从 Quay 的 SHAPE_SECTIONS 单一真源派生版本化 canonical section contract，建立 taskId × shape × section-slot × occurrence 的语义指纹、内容寻址 extraction 对象和可重建索引，并提供零模型调用的 report plan。S2：接入 Quay 现有 claude launcher 与例程驱动，扫描整个 task store 的所有 dirty section，公平有界地增量维护 extraction；记录失败、延迟、快照和非约束 usage telemetry，不引入费用、用户或预算账本。S3：基于冻结的全量 task 快照复用 extraction，使用 CJK-aware 预检和递归 map-reduce 生成完整历史报告；报告不可变、引用可校验、版本不混用，并通过 report plan/run/status/cancel/show/latest/validate 的 CLI/MCP 面交付。S4：Quay Web UI 读取同一持久状态和报告产物，展示运行进度、完整报告、引用、current/stale 新鲜度及仅影响展示的时间窗口筛选。S5：提供可暂停、可恢复的连续 workspace warmup 与多 workspace coordinator；固定 batch size 10 为初始基线，host-wide concurrency cap 16、per-workspace 动态上限不高于 8，workspace 间公平轮转、workspace 内 recent-first + aging/cursor，缓存和运行载体保持 workspace-local。warmup 可读 provisional/partial report，但不移动正式 latest；完整、真实 Claude map/reduce 的报告通过验证后才发布为 latest。

不在范围内：费用或美元计算、用户/租户归因、用户级预算、签名预算信封、HTTP completion provider、按展示窗口裁剪报告输入、把语义结果写回 task body、在自动化测试中调用真实模型。Usage 只作非约束 telemetry；调用数、并发和 wall 仅作执行保护。

## 退出条件

1. Quay 的 canonical section contract、section-level semantic cache、全量 dirty maintenance、冻结全历史 report run、递归 map-reduce、持久 run 状态和 Web UI 均由对应任务落地，并由 Provider ABI 任务状态与可复核产物关联。
2. report generation 对当前全量 snapshot 只重算 semantic miss，能在 task 变化后保留旧报告并将其标为 stale；不能混用不同 contract/canonicalization/model namespace 的 extraction 生成一份报告。
3. Quay CLI、MCP 和 Web UI 读取同一 run/report 载体；失败、取消、未评估 usage 和 deferred dirty sections 都有独立可读状态，不能用空值伪装成功。
4. 真实 claude 调用只作为开发期性能和质量证据；自动化测试使用合成/脱敏 replay fixtures，机械校验覆盖 citation、sourceHash、snapshot 一致性、删除 tombstone、锁回收和增量命中。
5. 全历史冷启动支持 continuous drain、checkpoint/resume、recent-first 与 anti-starvation；多 workspace 共用有界全局并发且调度公平，任务/缓存/失败相互隔离；warmup preview 显示 snapshot 与覆盖率，不能冒充正式完整报告。
6. 正式 latest 只由 eligible section 完整覆盖且实际 Claude map/reduce 与 citations 均验证通过的 report 更新；partial report、失败 run、未评估项均不能提升 latest。
7. 目标不以费用、用户管理或单一窗口吞吐为验收指标；质量以完整报告覆盖、可追溯引用、版本一致性、可恢复运行判断。「独立语义 rubric 证据」按用户 2026-12-20 裁定暂缓另议（该次裁定只采纳「可恢复运行」一半）：本目标不把它列为退出条件，⛔ 不得据此认为 rubric 证据已经具备；要恢复该维度，须由人另行裁定并由一条独立 AC 承接。