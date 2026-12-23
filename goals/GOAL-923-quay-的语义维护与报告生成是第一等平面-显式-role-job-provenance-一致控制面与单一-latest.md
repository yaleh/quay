---
id: GOAL-923
title: Quay 的语义维护与报告生成是第一等平面：显式 role、job provenance、一致控制面与单一 latest 晋升规则
status: achieved
kind: goal
origin: 用户 2026-12-20 创建并激活；2026-12-22 人裁定采纳 AC-1045、退役 AC-1013，并接受 latest 可以 stale。
activatedAt: 2026-12-20T04:50:47.089Z
statusLog:
  - at: 2026-12-23T16:57:59.070Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 命题

Quay 的 task 语义维护（section-level extraction）与全历史报告生成是两个独立的第一等平面：它们各自有明确的 job 身份、role/profile、运行载体、控制面和晋升规则；不再借用 `meta-driver`（meta 复核/探针）或 `task-worker`（任务执行）的身份。Phase 1 只做身份、provenance、控制面与行为一致性，不合并 role、不引入 raw LLM、不新增 driver kind；Phase 2 再基于本阶段基线讨论合并/复用。

## 范围

S1：新增 `llm-default` profile 与 `semantic-extractor` / `report-synthesizer` role；shipped template、`quay init` 输出、所有消费者 workspace 同步；role coverage checker 能看见常量 role。

S2：extraction/report 分别使用新 role；run manifest/journal 记录 `job`/`role`/`declaredModel`/`servedModel`/`transport`；job 由调用方声明，不从 role 名推断。

S3：`quay semantic status` / `quay report status` 为权威控制面；`quay driver status --all` 提供只读投影；absent/not-evaluated/active/completed/failed 五态可区分。

S4：周期与手动 report 路径遵守同一 latest 晋升规则；`latest` 只由完整覆盖、实际 Claude map/reduce、citations 校验通过的 report 持有（依赖 AC-1004，不重复其判据）。

S4b：冷启动保持 operator batch（不新增 anchor kind），补齐 job/role/model/transport provenance 与 status。

S5：现有 workspace 缺失新 role 时 fail-closed；提供 comment-preserving upgrade；不静默回退。

S6：自动化测试零真实模型调用；负臂覆盖缺 role、错 role、deterministic/空报告晋升、旧载体等形态。

## 非目标

不合并 `semantic-extractor` / `report-synthesizer`；不引入 raw LLM / HTTP completion provider；不新增 driver kind；不改任务执行语义（`task-worker` / `fix-worker` 保持原职责）；Phase 1 不改模型（两个新 role 继承现有模型）；不改 GOAL-920 的产品验收。

## 决策（2026-12-22 人裁定）

- 接受 `latest` 可以 stale：`latest` 只由完整覆盖、实际 Claude map/reduce、citations 校验通过的 report 持有；deterministic / partial / failed / cancelled / empty / 未校验的 report **不移动 latest**。freshness 由 `quay report validate` 单独读出，⛔ 不为 stale latest 立 AC/任务。
- 已采纳 **AC-1045**（transport/provenance/错 role）；已退役 **AC-1013**（`supersededBy: ["AC-1024"]`）。
- 四步验证路径：`quay report latest --json`、`quay report validate --json`、`quay report plan --model unassigned --json` 与 `--model v4.1flash --json`、`jq` 读 `run.json` 的 `synthesis`/`latestPromotion`/`namespace`/`provenance`/`transport`，并核对 `report latest --json` 的 `goalStates` 与 `.quay/report-goal-920.json` 的 `runId` 是否同一个。
- 已另立两条任务覆盖：semantic/report namespace 对齐、goal carrier 与 latest 身份对齐。

## 退出条件

1. 两个新 role 在 shipped template、init 输出、所有消费者 carrier 中存在，且 role coverage checker 能取假（删掉任一 role 的模板声明会红）。
2. extraction/report 的 run manifest 能读出 job/role/model/transport；role 不再是 job 的唯一线索。
3. `semantic status` / `report status` 与 `driver status --all` 的只读投影一致；absent/not-evaluated/active/completed/failed 五态可区分。
4. 周期与手动 report 路径遵守同一 latest 晋升规则（AC-1004 为依赖）。
5. 现有 workspace 缺失 role 时 fail-closed，并有可执行的 upgrade 路径。
6. 自动化测试不调用真实模型；负臂覆盖缺 role、错 role、deterministic/空报告晋升等形态。