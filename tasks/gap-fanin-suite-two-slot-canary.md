---
id: gap-fanin-suite-two-slot-canary
title: 对齐 suite 并发槽有效配置并验证两槽真实重叠 canary
status: ready
labels:
  - gap
  - mechanism
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-fanin-validated-candidate-outside-global-lock
---
## Proposal

在 `gap-fanin-validated-candidate-outside-global-lock` 完成后，让已经批准的最多两槽 suite 能被一致配置并可实际使用。复用现有 suite-slot 实现与资源预算公式；不增加第三槽、不提高 worker cap，也不重复实现 `gap-single-flight-lock-2-slot-concurrent-suites` 已完成的锁/预算机制。

当前现场读数曾为 `QUAY_MAX_CONCURRENT_SUITES=1`，`.git/full-suite.lock.concurrency` 也为 `1`。本任务核对并修正配置与各消费者的有效值来源，而不是把某个历史读取写成新的硬编码。已有两槽任务的 DoD 将真实生产/worktree 两套并发读数留为外部项；本任务提供可重复的进程级 canary，并可选记录生产观察。用户之后单独执行和记录的吞吐实验不属于本任务验收。

## AC

- [ ] 在 `S=2` 下，bash suite lock、TypeScript slot/lane readers 与 resource gate 对有效槽数读取一致；读数包含来源和最终解析值，并由配置变异负控证明这些消费者不会各自读出不同的 S。
- [ ] 每 suite lane 预算从当前 host parallelism、amplification 与 S 推导，测试覆盖公式变化；实现及测试不得用字面量 `8` 代替公式结果。
- [ ] 有界进程级 canary 在两个独立 worktree 启动恰好两个独立 suite runner，并记录可复核的重叠 live intervals；两 runner 同时运行期间各自持有不同 slot。第三个 runner 等待可用槽，不失败、不越过容量。
- [ ] 资源 gate 对配置允许的两套 suite 均准入；注入超预算的第三套时拒绝。测试读取 gate 的实际判定，不只检查配置值或函数调用次数。
- [ ] 负控制证明 `S=1` 时只允许一个 runner 持槽且第二个等待；零值与非法配置均按既有安全 fallback 解析，并由 bash、TypeScript、resource gate 的读回验证三者一致。
- [ ] canary 结束时无 OOM kill、suite-incomplete 结果或 slot identity mismatch；任一运行器异常退出时测试报告明确失败，而非把缺失读数当通过。
- [ ] 如另做生产观察，记录其工作目录/任务身份、两套件实际重叠时间及各自槽位；此观察为可选记录项，不要求吞吐改善，也不构成 done 前置。

## DoD

完成配置有效来源对齐与可重复的进程级两槽 canary；AC 的双槽、第三 runner 排队、资源 gate、S=1 与无效配置负控均有测试证据。复用既有槽实现与资源公式，不增第三槽、不改 worker cap、不削弱资源 gate。相关 typecheck/scoped gates 通过。独立吞吐实验和统计由用户另行执行，不是本任务的完成条件。

## Touches

- scripts/test.sh
- plugin/scripts/suite-slot-lib.sh
- plugin/scripts/suite-lock-slots.ts
- plugin/scripts/resource-gate.sh
- plugin/scripts/runner-static-gate.ts
- plugin/sh-census-baseline.json
- plugin/test/suite-slot-ssot-check.test.mjs
- plugin/test/resource-gate-suite-admission.test.mjs
- plugin/test/suite-two-slot-canary.test.mjs
- tasks/gap-fanin-suite-two-slot-canary.md
