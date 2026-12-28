---
id: GOAL-931
title: Interactive Project Evolution Cockpit（Foundation Track：Quay 权威语义图与投影契约）
status: achieved
kind: goal
origin: 用户 2026-12-28 明确授权本轮执行，不是只讨论：在 Quay 侧建立并激活 Foundation Track Goal，与
  ClaudeCodeUI 的 Fast Track Cockpit V1 并行独立推进。
activatedAt: 2026-12-28T06:05:13.985Z
statusLog:
  - at: 2026-12-28T19:00:44.544Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
timeoutMs: 180000
---
## 目的

为「交互式项目演进驾驶舱」建立 Quay 侧的权威事实层：从任务/提交/会话/报告中抽取**可追溯的语义节点与关系**，保留机械事实与模型判断的分界，提供按时间、主题、关系、residual 投影的稳定 API。长期目标是让驾驶舱能回答「项目为什么走到今天、哪些结论只有 done 没有 acceptance、哪些关系其实未知」。

**这不是 UI 重写，也不是替代 ClaudeCodeUI 的 Fast Track。**

## 两条轨道（互不阻塞）

- **Fast Track（ClaudeCodeUI 自主）**：快速可用的 Cockpit V1，按 ClaudeCodeUI 自己的任务/验收推进。
- **Foundation Track（本 Goal，Quay 权威）**：语义图、证据类型、稳定主题身份、历史快照、residual、投影 API、交接契约。
- Fast 不等待 Foundation；Foundation 不重写 Fast 正在开发的 UI。PEC-010..012 在 Quay 只交付契约/接口/回执/可执行 Quay 侧部分，ClaudeCodeUI 侧实现由其在自身 repo 建任务、自行触发和验收。**不伪造跨项目 `depends_on`。**

## V1 边界

V1 不要求：完整历史重建、跨报告稳定主题身份的全量承诺、复杂图数据库、自动创建/激活 Goal。现有报告与 SVG 是基础，不是全部重写对象。真实日期精度、coverage、unknown 状态必须显式，不得由 UI 猜测。

## 长期 AC（按可执行证据判定）

1. 可重放、全历史增量/脏查；
2. 稳定主题 ID 与显式 merge/split 谱系；
3. 关系证据分型：mechanical / model / proposed；
4. 空值、未知、coverage 有独立取值；
5. 正例/反例证据与开放项并存，done ≠ acceptance；
6. 千级任务规模下投影与增量查询可测量；
7. 真实生产集成而非 fixture 自证；
8. 缺失关系不编造，11 条模型 open item 不等于 Quay todo。

## 任务图

PEC-001 边界审计（ready）→ PEC-002 契约 → PEC-003 持久化 → PEC-004 主题身份 / PEC-005 历史查询 / PEC-006 residual → PEC-007 状态评估 → PEC-008 投影 / PEC-009 规模 → PEC-010 交接 → PEC-011 agent 上下文 / PEC-012 决策提案 → PEC-013 多项目浏览器验收。

## 真实验收数据

- **plantuml-js**：8 个 report task、2 个主题、11 条模型 open item、0 条关系——必须可对账。
- **ClaudeCodeUI**：原始需求 → AC 遗漏 → 修复 done → 用户仍不满；必须能沿证据链跳转并显示「done 但未 accepted」。
- **Quay 大项目**：项目选择、时间线/主题/residual 共享选择、时间回退、证据跳转、需确认的 task draft。

验收检查真实浏览器截图与交互，不只检查 SVG 是否存在。

## 执行纪律

- 使用现有 Quay drivers；不新开长时实现会话；manager 不直接替 worker 改业务代码。
- 不停止、不回滚、不改动其它 Goal/Task；保留 GOAL-920 的 display-only `frozenAt` 窗口语义，不重开旧 Goal。
- 未经确认不自动创建/激活 Goal；提案必须显式确认后才落盘。

## 退出条件

AC-1088..AC-1095 全部有真实证据并通过对应 gate；PEC-013 的多项目浏览器验收完成。