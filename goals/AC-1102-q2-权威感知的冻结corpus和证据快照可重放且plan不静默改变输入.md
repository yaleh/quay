---
id: AC-1102
title: Q2：权威感知的冻结corpus和证据快照可重放且plan不静默改变输入
status: draft
kind: criterion
goal: GOAL-932
criterion: node scripts/analysis/domain-history-snapshot.mjs --check
expect: Provider对象/依赖闭包/原始证据范围与hash冻结；status的ref权威和body等工作树权威分别记录或显式一致ref模式；plan/run消费同一输入指纹；源变化不静默换corpus；截断/缺失/不支持/空值与跨scope负控可判定；未接入source不能宣称完整。
origin: 本会话用户2026-12-30批准领域分析方案Q2；复用原读取器，不改变通用task读面权威策略。新判据未实现前为draft。
timeoutMs: 180000
---
