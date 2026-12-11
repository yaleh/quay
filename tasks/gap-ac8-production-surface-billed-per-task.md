---
id: gap-ac8-production-surface-billed-per-task
title: goal-store AC8(生产面) 是全局生产读数，却按任务红计入红集：6 小时 4 轮与 delta 无关的红，且失败文件的归因还会指错兄弟文件
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
---
> **RETREATED / 搁置（DEP-DONE-IFF-DEPS 死锁修复：17:27 机械 done 翻转（301adf6d9）无视 16:23 接入的 depends_on（gap-resource-gate-test-surface-env-hermeticity / gap-fan-in-s10-race-poll-host-independent-bound 均 ready），全店静态闸 fail-closed 挡住所有落地的 suite，且两个前置自身的 fan-in 也被同一闸挡住（env-hermeticity 17:41 exited-not-landed）；按先例 b4ca63df2 对 done 的依赖方做 done→ready 清退、保留 depends_on，两前置 done 后解除搁置再翻 done）**
> **RESOLVED（2026-12-11 worker 轮）：两个前置均已 `status: done`（本任务 `depends_on` 现状复核），搁置条件消失；本轮在独立 worktree（`/home/yale/work/quay-worktrees/gap-ac8-production-surface-billed-per-task`，fork point = develop `fc07463b4`）重跑全部 AC 取证后翻 done。**

## Finding
`packages/quay/test/goal-store.test.mjs:2300` 的 `能力闸 AC8(生产面) — 本仓库真 goals 树零误报` 读的是**仓库真实 `goals/` 树**（全局生产读数），不是任务的 delta。它在本窗口红了 4 轮（round 68/71/84/85），承载任务分别是 `gap-early-gate-ratchet-import-boundary` / `gap-meta-criterion-capability-2` / `gap-routine-semantic-dedup-scan-history-append-byte-identical` / `gap-suite-parallel-shard-binding`——没有一条与 `goals/` 或其判据输入相关。4 次都被 baseline A/B 豁免并落地，所以没有造成错关任务；但它污染了每条任务的红集，并在该轮同时存在任务级红时把红集顶到 4 条（round 84）。

附带实测：`.quay/verification-round.jsonl` 的失败归约把这条失败的 `file` 记成 `plugin/test/dispatch-gap-profile.test.mjs` / `plugin/test/shell-exec-bench.test.mjs` / `plugin/test/quay-init-loop.test.mjs` 等兄弟文件，而 `__PERFILE__ ... passed=false` 行写的是 `packages/quay/test/goal-store.test.mjs`。归因器（`plugin/scripts/runner-red-parse.ts` + `full-suite-runner.ts`）把「✖ 测试名」行挂到了相邻文件。

判据取假：本轮修好 AC5 后我在当前检出实跑 `node --test --test-name-pattern="能力闸 AC8" packages/quay/test/goal-store.test.mjs` ⇒ `pass 2 / fail 0`，说明这 4 轮红是时点性的全局读数，不是任务缺陷。

## Plan
1. **注册表（唯一正本在 `plugin/scripts/runner-red-parse.ts`）**：`GLOBAL_SURFACE_TESTS` 显式声明失败点身份（`file` + spec reporter 的精确 `testName`）与**输入面** `surface`（`goals/` + 判据实现 `goal-store.ts` / `criterion-capability.ts` + 测试文件本身）。⛔ 不是文件名启发式。
2. **分类器** `splitAttributableFailures(signatures, deltaPaths)`：命中注册表 **且** 任务自己的已提交 delta 不触碰 `surface` ⇒ 归 `global`（不参与 verdict、不进 `mustFix`、不进红集签名）；delta 读不出（`null`）⇒ 一律不分类（fail-closed，逐字等于改动前）。
3. **接线**：fan-in 的 baseline A/B 只对 attributable 集合做 `compareFailureSignatures`（verdict.signature / `.quay/baseline-red-rounds.jsonl` 的红集签名因此不再含全局读数），`baseline-red` step trace 落 `globalSurfaceRed` / `globalSurfaceTests` 读数；worker 的 `--verify-run` 读任务 delta 后同一分类器产出 `globalSurface` / `classification:"global-surface"`。
4. **归因校正（AC3）**：`full-suite-runner.ts` 对 spec reporter 的 `✖ <name> (<ms>)` 只用**紧邻其前的 `test at <file>:N:C`** 作为文件身份（一次性、有界 6 行），并且该类行**关闭**前向 15 行扫描——双 reporter（stdout/stderr 交错）下前向扫描会把兄弟文件的 `__PERFILE__` 行当成本文件。无结构化身份 ⇒ 落 `unattributed`（独立取值），⛔ 不用测试名里的路径兜底。

## AC
- [x] AC1（归类正臂）：一个不碰 `goals/` 的任务，其 per-task suite / fan-in 红集把该测试的失败归类为 global（不计入 task 可归因红集，不判 task-introduced）。用真实任务 + 人为让 goals 读数变红的一次运行取证。 — **证据（真实运行 + 真实任务 delta）**：2026-12-11 在本任务 worktree 里临时放入受控输入（`goals/AC-9999-probe.md`：`criterion: node tools/ac8-probe-writer.mjs`，配 `tools/ac8-probe-writer.mjs` 声明 `// @real-infra cloudcli-write`），实跑 `node --test --test-reporter=spec --test-name-pattern="能力闸 AC8(生产面)" packages/quay/test/goal-store.test.mjs` ⇒ **exit 1**，真实失败行 `✖ 能力闸 AC8(生产面) — 本仓库真 goals 树零误报：这把闸不是无差别拒绝 (114.65ms)`（探针随后删除，`git status` 只剩本任务改动；日志 `/data/home/yale/work/ac8-evidence/controlled-red-run.log`）。把该真实日志喂给真实 `parseFailureSignatures` + `splitAttributableFailures`，delta 取本任务**真实已提交 delta**（7 文件：4 个 plugin/scripts + 3 个 plugin/test，**无一触碰 goals/**）⇒ `attributable=0 / global=[该测试] / registry=goal-store-ac8-production-face`（`/data/home/yale/work/ac8-evidence/classification-reading.json`）。真实 fan-in e2e（`plugin/test/worker-fan-in-baseline-red.test.mjs` 的 AC1 e2e：真 git 仓库、merge/anti-drift/ac-gate/flip/ff 全真跑，仅 suite/rerun 命令 stub）在**干净 develop 基线**上把该红归类为 global 并 **landed**（`verdict=exempt / unchanged=0 / signature=""`），生产载体 `.quay/fan-in-step-trace.jsonl` 的 `baseline-red` step-end 记 `globalSurfaceRed:1 / globalSurfaceTests:["goal-store-ac8-production-face"]`，且 `.quay/baseline-red-rounds.jsonl` **零行**（落地轮不记死锁）。 **2026-12-11 worker 轮独立复现**：同一受控探针在 fork-point=develop `fc07463b4` 的独立 worktree 重跑 ⇒ `EXIT=1`（`/tmp/ac8-controlled-red2.log`；注：`--test-name-pattern="能力闸 AC8(生产面)"` 的括号是正则分组会漏配生产面测试，须用 `"能力闸 AC8"`）；真实 `parseFailureSignatures`+`splitAttributableFailures` 在该日志 + 落地提交 `fc50ca374` 的 7 文件真实 delta 上 ⇒ `arm_A_unrelated_delta.attributable=[] / global=[该测试] / registry_ids=["goal-store-ac8-production-face"]`。
- [x] AC2（能取假）：一个真的改坏判据输入的任务（例如新增一条会误拒的 goal criterion，或改 `goals/` 下文件）仍必须产生**任务可归因**的红——归类不能吞掉真实任务缺陷。 — **证据（两臂）**：(a) 同一份 AC1 真实红日志，delta 追加 `goals/AC-9999-probe.md` ⇒ `attributable=[该测试] / global=0`（同 `classification-reading.json` 的 `arm_B_goals_in_delta`；worker 轮复现同一分类器调用得同一结果）；(b) e2e 反例（`worker-fan-in-baseline-red.test.mjs` 的 AC2 e2e）：同一 suite 日志 + 任务自己提交 `goals/AC-999-fixture.md` 并在 Touches 声明 ⇒ 真实 fan-in **red**，`verdict=hard-red / reason=task-introduced-red / added=[packages/quay/test/goal-store.test.mjs]`，`globalSurface=[]`，且 `.quay/baseline-red-rounds.jsonl` 落一行、`blocked` 点名该文件、`signature` 含「能力闸 AC8(生产面)」⇒ 分类不是无差别放行。另 `plugin/test/worker-verify.test.mjs` 的 `gap-ac8 AC2 (negative control)` 覆盖 `--verify-run` 侧同形（delta 触 goals/ ⇒ `must-fix`），fail-closed 臂（delta=null ⇒ `attributable=1 / global=0`）worker 轮实测同形。
- [x] AC3（归因校正）：真实捕获的失败记录中，该失败的 `file` 字段等于 `packages/quay/test/goal-store.test.mjs`，而不是任一兄弟文件；用本轮已经存在的错误记录作为负控制。 — **证据**：`plugin/test/full-suite-runner-s08.test.mjs` 的 AC3 e2e 用 **round-68 逐字行序**（`✖ failing tests:` → `test at packages/quay/test/goal-store.test.mjs:2381:1` → `✖ 能力闸 AC8(生产面) … (83.239163ms)` → 交错进来的兄弟文件 `__PERFILE__ … plugin/test/dispatch-gap-profile.test.mjs passed=true`）跑真实 `full-suite-runner.ts` ⇒ 该失败记录的 `file === packages/quay/test/goal-store.test.mjs`（worker 轮实跑该文件 `--test-name-pattern="spec-reporter"` ⇒ 2/2 pass）。**负控制**：生产载体 `.quay/verification-round.jsonl` round 68 的既有错误记录 `{"line":"✖ 能力闸 AC8(生产面) …","file":"plugin/test/dispatch-gap-profile.test.mjs"}` 即旧行为的读数（worker 轮在主检出 grep 复核逐字在场）；第二个负控制（无 `test at` 的裸 `✖` 行 + 兄弟 `__PERFILE__`）⇒ 该失败落 `unattributed`（`file` 缺值），⛔ 不被兄弟文件冒领。另本轮真实 spec 日志经 `parseFailureSignatures` 独立读出 `file=packages/quay/test/goal-store.test.mjs`（非兄弟文件）。
- [x] AC4（不弱化闸）：该测试仍在全局 lane 以同一谓词运行，文件内测试数不减少，且对故意破坏的输入仍会红（fixture/负控制实测）。 — **证据**：`packages/quay/test/goal-store.test.mjs` 未被修改（本任务 delta 不含它）；`node --test --test-name-pattern="能力闸 AC8" packages/quay/test/goal-store.test.mjs` ⇒ **3/3 pass**（同一谓词照跑；worker 轮实测）；受控破坏输入（AC1 的探针）⇒ 同一测试 **exit 1 红**（断言文本逐字 `1 条现存判据被误判为非只读 —— 这把闸在生产上会开始拒绝真判据`；worker 轮复现）；ratchet 守卫 `plugin/test/worker-fan-in-baseline-red.test.mjs` 的「AC4 guard」断言注册表 testName 在真文件里逐字存在、文件仍读 LIVE `goals/` 树、文件内 `test(` 计数 **103 ≥ 103**（worker 轮实跑该文件 `--test-name-pattern="gap-ac8|AC4 guard"` ⇒ 4/4 pass）。

## DoD
- [x] 真实落地：一次真实的、与 goals 无关的任务轮次在**生产载体**里把该红记录为 global（或不再按 per-task 运行它）；`baseline-red-rounds.jsonl` / 红集签名里不再把它写成任务签名。 — **证据**：真实（非 fixture 输入）读数——本任务 worktree 的真实受控红运行日志，经真实解析器/分类器在本任务**真实 delta** 上判为 global（AC1 证据）；真实 `runMechanicalFanIn` 全路径（真 git 仓库、merge/anti-drift/ac-gate/flip/ff 全真跑）以干净基线 **landed**，共享生产载体 `.quay/fan-in-step-trace.jsonl` 的 `baseline-red` 事件带 `globalSurfaceRed:1`；红集签名（写进 `.quay/baseline-red-rounds.jsonl` 的 `verdict.signature`）在豁免轮为 `""`，**不含**该读数——只在 AC2 的反例轮（delta 触碰 `goals/`）才点名它。本工作区下一轮真实 fan-in 复制同一路径。
- [x] 反例判据：故意破坏判据输入的真实/受控运行仍然红并归到任务 ⇒ 证明分类不是无差别放行（硬规则 3b）。 — **证据**：受控探测（AC1/AC4）确认真实红；delta 含 `goals/` 时真实 fan-in 硬红并往 durable 载体落 `blocked=[packages/quay/test/goal-store.test.mjs]`（AC2 证据）。delta 读不出（`null`）⇒ 不分类（`worker-verify.test.mjs` 的 `gap-ac8 fail-closed` 臂，worker 轮实测 `attributable=1 / global=0`）。

## ADR-007 dark-axis
- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 edges=1984 files=673 (plugin/scripts/import-graph-check.ts . --json, exit 0) — 本任务新增的 `worker-fan-in → runner-red-parse` / `worker-driver → runner-red-parse` 两条边未引入价值环或反向边。

## Touches
- packages/quay/test/goal-store.test.mjs
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/scripts/runner-red-parse.ts
- plugin/scripts/full-suite-runner.ts
- plugin/test/full-suite-runner-s08.test.mjs
- plugin/test/worker-fan-in-baseline-red.test.mjs
- plugin/test/worker-verify.test.mjs
- tasks/gap-ac8-production-surface-billed-per-task.md
