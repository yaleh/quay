---
id: gap-quay-semantic-section-contract-cache
title: Quay task section semantic contract and content-addressed extraction cache
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
---
## Proposal

为 GOAL-920 建立 Quay 单一真源的 task section 语义契约与派生缓存。契约必须从 `packages/quay/src/kernel/shape-sections.ts` 的 `SHAPE_SECTIONS` 生成版本化 canonical section 槽位，覆盖 contract/finding/plan/proposal shape、AC/DoD draft 变体、重复 heading 的 occurrence，以及无法识别 shape 的独立状态。缓存只保存派生语义信息，不写回 task body，不引入费用、用户、租户或预算语义。

<!-- dedup-ref --> 相关的已完成 shape 表收敛任务 `gap-shape-section-tables-dual-copy-no-single-source` 只解决现有 task gate 的标题表漂移；本任务新增的是语义 extraction 的稳定身份、对象存储和跨消费者 fixture contract，机制不同，保持独立。

## Plan

实现 section canonicalization、semantic input fingerprint、内容寻址 extraction object/index 读写和版本化 fixture/golden-vector 读取面。cache key 至少绑定 workspace scope、taskId、detectedShape、canonical slot、occurrence、title/context、source hash、canonicalization version、extraction contract、prompt/schema 与 served model；mechanical status/labels/history 不触发 semantic miss。对象原子写入，索引可重建，删除使用 tombstone，旧对象保留给历史 report 引用。

## Acceptance Criteria

- [x] `node --test plugin/test/quay-semantic-section-contract.test.mjs` 以合成 task fixture 覆盖四种 shape、AC/DoD draft 全角与半角变体、重复 heading occurrence、unrecognized-shape 强制 miss，并在正向与负向臂分别给出断言。
- [x] `node --test plugin/test/quay-semantic-fingerprint.test.mjs` 证明只改 status/labels/history 时 semantic miss 为 0；只改一个 AC 字符时恰有 AC section miss；改 title 时该 task 的全部语义 section miss；顶层与 legacy `extra.depends_on` 都不会被静默漏读。
- [x] `node --test plugin/test/quay-semantic-store-replay.test.mjs` 证明 extraction object 内容寻址写入可原子读回，索引删除后可由 objects 重建，task/section 删除写 tombstone，历史 object 仍可被旧 report citation 读取。
- [x] `node --experimental-strip-types packages/quay/bin/quay.ts report plan --root . --json` 在零模型调用下输出 canonicalization/extraction contract 版本、全量 section 数、hit/miss/deferred 数和可重建 cache scope；缺失或无法识别 shape 必须是独立状态。

## DoD

契约、指纹和 store 已由 Quay CLI/MCP 的实际 plan 路径消费；一个真实 workspace 的 task store 能生成可读的 section index 与 content-addressed objects，删除和重建路径均实际运行过，且 replay fixture 使用同一 canonical contract 对拍通过。

## Dark axes（ADR-007）

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelChecked=true violations=0

## Touches

- packages/quay/src/kernel/shape-sections.ts
- packages/quay/src/semantic/section-contract.ts (new)
- packages/quay/src/semantic/semantic-fingerprint.ts (new)
- packages/quay/src/semantic/semantic-store.ts (new)
- packages/quay/src/semantic/report-plan.ts (new)
- packages/quay/src/cli/report.ts (new)
- packages/quay/src/cli/help.ts
- packages/quay/bin/quay.ts
- packages/quay/src/mcp-handlers.ts
- delivery-manifest.json
- .gitignore
- plugin/test/quay-semantic-section-contract.test.mjs (new)
- plugin/test/quay-semantic-fingerprint.test.mjs (new)
- plugin/test/quay-semantic-store-replay.test.mjs (new)
- packages/quay/test/cli.test.mjs
- tasks/gap-quay-semantic-section-contract-cache.md

## Blocker

**2026-12-16T10:00:51.572Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: __PERFILE__ duration_ms=12522 packages/quay/test/cli.test.mjs passed=false end_ms=1797414462920 cpu_ms=26217.422 mem_peak_kb=151948 [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/cli.test.mjs,packages/quay/test/cli.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：44e79b13-403f-49d1-b150-dbb987edeae2
