---
id: AC-1109
title: Q9：发布安装产物独立提供领域报告能力且旧claims兼容与依赖方向得到验证
status: draft
kind: criterion
goal: GOAL-932
criterion: node scripts/analysis/domain-history-release.mjs --check
expect: 实际独立build/release证据绑定版本/commit/产物digest；干净安装的headless新能力探测及plan/run-replay/status/show/query/evidence/validate可用，无源码路径或Cloudpit服务/profile回退；旧claims默认与latest兼容；source/built/release/installed/deployed分开，不能只以源码merge宣称发布；不在测试/fan-in内嵌build。
origin: 本会话用户2026-12-30批准Q9发布验证；Cloudpit消费M7验其实际resolver安装物，Quay自身不依赖Cloudpit产品验收。
timeoutMs: 240000
---
