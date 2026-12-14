---
id: gap-fanin-validated-candidate-outside-global-lock
title: 全局 fan-in 锁外验证 develop-target candidate，再锁内 CAS 快进同一已验证树
status: ready
labels:
  - gap
  - mechanism
parent: null
children: []
extra:
  schema: execution
---
## Proposal

将 develop-target mechanical fan-in 的耗时验证（包括全量 suite）移出全局 `.git/fan-in.lock`，但保持落地正确性：从显式记录的 develop SHA 建立隔离 candidate，在锁外对该 candidate 执行当前全部 pre-landing 检查；验证通过后才取全局锁，在锁内原子确认 develop 仍等于记录 SHA，并且只 fast-forward 到已经验证的 candidate。不得以缩短锁时间为由省略或弱化现有检查。

发生 develop 前进时，旧 candidate 必须作废，不得落地；从新 develop tip 建新 candidate，重跑所有受影响的验证（含 full suite），然后重试。最终落地树必须与通过检查的树完全相同。显式解决任务 done/status 翻转若属于落地树一部分所造成的验证顺序循环，不得假定 status-only delta 不影响 tree identity。

已存在的 `gap-fan-in-workflow-lock-and-S1` 与 watchdog 任务处理 workflow 锁定范围/存活语义；本任务是不同方案，目标为锁外验证加锁内 CAS 快进，保留冲突、anti-drift、AC/DoD、develop ref 保护及 ff race 语义。

## AC

- [x] 正向 fast-path 的确定性测试证明：candidate 从显式记录的 develop SHA 构建，全部 pre-landing checks 针对该 candidate 执行，锁内 CAS 成功时 develop 的 ff 目标 SHA 与已验证 candidate SHA 完全相等；目标分支最终树逐项匹配该验证树。
- [x] 并发 develop 前进负控制证明：候选验证后推进 develop 会使旧 candidate 的 CAS 拒绝落地并标记失效；系统必须从新 tip 重建 candidate、重跑全部受影响/全量验证后才可重试，旧验证结果不能复用为通过。
- [x] 并发的无关 candidate 不会被误认作当前 candidate 或覆盖；只有匹配记录 base SHA、candidate SHA 与验证记录的 candidate 可进入 CAS 快进。
- [x] 验证失败或中止时不改 develop，并保留可诊断的 candidate/分支/worktree 以支持安全重试；验证成功后的锁内失败也不得静默清理唯一重试证据。
- [x] 回归验证证明 merge conflict、anti-drift、AC/DoD gate、develop ref protection 与既有 ff race 保护均未弱化；失败注入时各自仍拒绝不合格落地。
- [x] 单测使用确定性并发 seam 与 fake suite；不得在单元测试中启动 production full-suite。

## DoD

实现采用隔离 candidate 与锁内 compare-and-swap 更新；所有 pre-landing gate 在锁外针对精确 candidate 运行，锁内只做 ref 一致性校验及已验证对象的原子快进。AC 覆盖的正向、并发推进、无关 candidate、失败重试和既有保护回归均有可运行测试，相关 typecheck/scoped gates 通过。用户之后单独执行并记录的吞吐实验与统计不属于本任务的完成条件。

L_G archguard: cycles=0, maxScc=1
  （`archguard_detect_cycles`，package 粒度，`evaluated:true`；本次新增的
   `packages/quay/src/fan-in/validated-candidate.ts` 与 `ff-merge.ts` 同包，只增加一条**包内**
   import 边 ⇒ package 级依赖图不变，故该读数对本次改动成立。）

## Touches

- packages/quay/src/fan-in/validated-candidate.ts
- packages/quay/src/fan-in/ff-merge.ts
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/fan-in-ff-protocol-check.ts
- plugin/test/fan-in-validated-candidate.test.mjs
- plugin/test/fan-in-driver-mechanical-orchestration.test.mjs
- plugin/test/worker-driver-fan-in-s06.test.mjs
- plugin/test/worker-driver-fan-in-s07.test.mjs
- plugin/test/fan-in-ff-protocol-check.test.mjs
- docs/carrier-registry.json
- .gitignore
- tasks/gap-fanin-validated-candidate-outside-global-lock.md