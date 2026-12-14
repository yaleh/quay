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

- [x] 在 `S=2` 下，bash suite lock、TypeScript slot/lane readers 与 resource gate 对有效槽数读取一致；读数包含来源和最终解析值，并由配置变异负控证明这些消费者不会各自读出不同的 S。
- [x] 每 suite lane 预算从当前 host parallelism、amplification 与 S 推导，测试覆盖公式变化；实现及测试不得用字面量 `8` 代替公式结果。
- [x] 有界进程级 canary 在两个独立 worktree 启动恰好两个独立 suite runner，并记录可复核的重叠 live intervals；两 runner 同时运行期间各自持有不同 slot。第三个 runner 等待可用槽，不失败、不越过容量。
- [x] 资源 gate 对配置允许的两套 suite 均准入；注入超预算的第三套时拒绝。测试读取 gate 的实际判定，不只检查配置值或函数调用次数。
- [x] 负控制证明 `S=1` 时只允许一个 runner 持槽且第二个等待；零值与非法配置均按既有安全 fallback 解析，并由 bash、TypeScript、resource gate 的读回验证三者一致。
- [x] canary 结束时无 OOM kill、suite-incomplete 结果或 slot identity mismatch；任一运行器异常退出时测试报告明确失败，而非把缺失读数当通过。
- [x] 如另做生产观察，记录其工作目录/任务身份、两套件实际重叠时间及各自槽位；此观察为可选记录项，不要求吞吐改善，也不构成 done 前置。（本任务未另做生产观察：该观察是可选项；进程级 canary 已给出可重复的重叠证据，生产吞吐实验由用户另行执行。）

## DoD

完成配置有效来源对齐与可重复的进程级两槽 canary；AC 的双槽、第三 runner 排队、资源 gate、S=1 与无效配置负控均有测试证据。复用既有槽实现与资源公式，不增第三槽、不改 worker cap、不削弱资源 gate。相关 typecheck/scoped gates 通过。独立吞吐实验和统计由用户另行执行，不是本任务的完成条件。

## Evidence

实测日期 2026-12-14（任务分支 `task/gap-fanin-suite-two-slot-canary`，改动 3 个既有实现文件 + 1 个既有 gate 调用点 + 1 份 census 基线 + 3 个测试文件）。

- **AC1 — 同一 S、带来源**：`suite_slot_resolution`（bash）与 `suiteLockSlotResolution()`（TS）输出 `S=<n> source=<seam|file|knob|default> base=<path>`；`resource-gate.sh` 在 text 与 JSON 两种输出里打印同一读数（`suite_slots` 对象）。配置变异负控（`plugin/test/suite-slot-ssot-check.test.mjs` AC1）：file=2 + 陈旧 knob=1 ⇒ 两个 canonical 均为 `S=2 source=file`；file=1 + knob=2 ⇒ `S=1 source=file`；无 file + knob=2 ⇒ `source=knob`；两者皆无 ⇒ `S=1 source=default`；seam=3 压过 file=2 ⇒ `source=seam`。gate 端同一基线下读回 `S=2 source=file`（`plugin/test/resource-gate-suite-admission.test.mjs` AC1）。**顺带修正的真实分歧**：`.concurrency`=`0` + knob=`2` 时 bash 落到 knob(=2)、TS 旧实现把 0 clamp 成 1 ⇒ 跨 canonical 分歧；现两侧都按「0 = 该来源未回答」继续下探，一致读 2。
- **AC2 — lane 预算公式**：`defaultTestConcurrency()` / `defaultPhaseConcurrencyDirect()` 在 6 组 (nproc, oversub, S) 上与 `max(1, floor(nproc×oversub/S))` / `max(1, floor(nproc/(S×2)))` 逐组相等（16×1/2、20×1/2、16×2/2、16×1/4、8×1/2、2×1/4），期望值在测试内由公式算出、无字面量；按位置断言两个函数体读 `hostParallelism()` + `concurrentSuiteSlots()` 且不含 `return <数字>;`。
- **AC3 — 进程级两槽 canary**（`plugin/test/suite-two-slot-canary.test.mjs`）：两个 `git worktree add --detach --no-checkout` 的独立 worktree，runner 从各自 worktree 内 `source` 当前 canonical、取真实 flock 槽、跑一个 `node --test` 子件并持槽。实测：`r1 slot=0 acquired=…206402 released=…207937`、`r2 slot=1 acquired=…206404 released=…207940`（重叠 ≈1533ms，父进程采样 `peak_held=[0,1]`），`r3 waited=true acquired=…207940`（恰在 r2 释放后接上，退出码 0）。两 worktree 的 `suite_slot_base` 解析到同一 git-common-dir 基。
- **AC4 — gate 准入判定**：S=2 下 0 held ⇒ GO(exit 0)、1 held ⇒ GO、2 held ⇒ WAIT(exit≠0) 且 `classification=suite-slots-exhausted`；不带 `--suite-admission` 时同一状态仍是 host-capacity GO（准入是可选项，不污染默认判定）。own-slot 排除：调用者继承持 `.0`、外部持 `.1` ⇒ `held=1 own=1` ⇒ GO（test.sh 取槽后调 gate 的同形路径，保住 ac69 的「槽满排队而非拒绝」）。
- **AC5 — 负控制**：S=1 arm 实测 `r1 slot=0 [209521,210456]`、`r2 slot=0 [210455,211390] waited=true`（同一槽接续，peak_held=[0]）；`.concurrency` ∈ {`0`,`abc`,`-2`,空} 时 bash、TS、gate 三者一致读 `S=1 source=default`（0 不再就地 clamp）。
- **AC6 — 读不懂不冒充合格**：每个 runner 断言 `exit code=0` 且 `signal=null`（OOM/SIGKILL 会在此显形）、`suite_end.status=complete`（incomplete ⇒ 显式失败）、父进程采样落在其 live interval 内且槽号一致（slot identity），整臂有 20s 硬上界（超时即失败并 SIGKILL）。事件文件缺失/行不可解析 ⇒ 直接把原始日志带进失败消息。
- **AC7**：未另做生产观察（可选记录项）。
- **AC4/AC5 生产链补正（2026-12-14，两次 fan-in exited-not-landed 的确定因）**：driver 持槽链实测为 slot-holder bash（`exec {fd}>` + `flock`，然后 `exec`）→ node `full-suite-runner.ts`（fd 在此）→ bash `scripts/test.sh`（node 的 spawn 关掉全部非 stdio fd）→ bash `resource-gate.sh`。`suite_slot_own_fds` 旧实现只走 self + 1 个祖先，于是在 gate 侧看不见调用者自己那槽 ⇒ S=1 时读成 `held=1 own=0 free=0 verdict=WAIT`（日志 `.quay/fan-in-suite-gap-fanin-suite-two-slot-canary~wk-prod-anchor~1797240763663-74d9c6.log` 第 28/32 行），suite 一次也没起（planned=1160 terminal=0）。修复：`suite_slot_own_fds` 走完整祖先链（PPid 到 pid 1；深度由进程树本身界定，无魔数）。同一链 A/B：旧实现 `held=1 own=0 free=0 WAIT`（exit 1）／新实现 `held=0 own=1 free=0 GO`；同链但槽由无关进程持有 ⇒ `held=1 own=0 free=0 WAIT`；空 base ⇒ `held=0 own=0 free=1 GO`。回归臂 `plugin/test/resource-gate-suite-admission.test.mjs` AC4c 双向实测（旧实现该臂红、新实现绿）。此前 AC4 的「test.sh 取槽后调 gate」只覆盖 fd 能继承的直连包装（无 node 中间层），不是生产链，故此处是补正而非重复。

## ADR-007 暗轴记录

该轴仍暗,理由:本次只给既有单一槽定义点加读数/准入（无新模块、无新 TS import 边；shell 侧新增的是 resource-gate.sh → suite-slot-lib.sh 的 source），L_D/L_G 的依赖形状未变，暗轴不因本任务而未评估。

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

## Blocker

**2026-12-14T10:09:32.775Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 67 sites > baseline 66 — fix the new one (process.exitCode), do NOT raise the baseline: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/stdout-pipe-exit-guard.test.mjs,plugin/test/stdout-pipe-exit-guard.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：b7b11355-68cb-4e05-b995-c2af23badc92
