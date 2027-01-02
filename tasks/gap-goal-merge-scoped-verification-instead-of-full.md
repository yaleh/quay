---
id: gap-goal-merge-scoped-verification-instead-of-full
title: 先测量再决定：定向（scoped/桶）验证能否替代 goal-merge 的全量 suite（含只能被全量检出的红的负控制）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**问题（吞吐上限）**：每次落地都要一次全量 suite（今天实测 1,243,343 / 1,254,569 / 1,277,983 ms ≈ 21 分钟），且**任务路径同样跑全量**（`resolveMechanicalSuiteCommand` → full-suite-runner）。所以「一次落地 = 21 分钟」是当前设计的吞吐天花板，换谁持锁都一样。可选方向是用 `--for-task` / buckets 的**定向验证**替代全量。

**⛔ 但这是降级，必须先测量再决定**，不能先改后验：
- 今天有现成的反例形状：`RATCHET 2`（两个模块行数越线）是**结构约束**，定向选择器按改动文件选桶时未必选得到；
- 同一天还有 `AC1/AC3` 这种读**活载体数据**的测试，定向面更容易漏。

**拟做**：先产出「同一棵树上 scoped 红集 vs full 红集」的差集读数，再用一条**已知只能被全量检出**的红做负控制，最后给出 keep-full / switch 的明确结论与允许 switch 的最小覆盖口径。若结论是 switch，才落地实现，并要求**合并后用 full 异步复验**兜底。

<!-- dedup-ref -->
与其他四条不同机制：锁形状（本条不改锁）、重试成因、记录冲突、gate 口径都不覆盖「用定向验证替代全量」。判定 **separate**；因都改 `plugin/scripts/worker-fan-in.ts`，调度器会串行，可接受。

## Acceptance Criteria

- [ ] 同一棵树（同一 `HEAD`）上分别跑 scoped 定向验证与全量 suite，给出 `scopedExit` / `fullExit` 与两份失败清单的**差集**（读数：差集非空时必须逐条点名，⛔ 不允许只给一个「一致/不一致」）
- [ ] 负控制：至少一条红**只能被全量检出**且被点名（今天 `RATCHET 2` 是现成样例：模块行数越线）——读数里必须出现该条
- [ ] 给出明确结论 `keep-full` 或 `switch`，并附「允许 switch 所需的最小覆盖口径」（可核：口径写成可执行判据，而非形容词）
- [ ] 若结论为 `switch`，则必须在一次真实 goal-merge 上落地，并随后有 full 异步复验的读数（读数：两次 exit code 与时间序）

## Definition of Done

结论（含差集读数与负控制结果）写进本任务体；若结论是 `switch`，则必须有一次真实 goal-merge 用定向验证落地、且 full 异步复验通过；若结论是 `keep-full`，则必须写明全量不可替代的具体读数组（点名至少 2 条只能被全量检出的红）。

## Touches

- plugin/scripts/worker-fan-in.ts
- packages/quay/src/goal-merge.ts
- scripts/test.sh
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-scoped-verification-instead-of-full.md
