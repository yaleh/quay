---
id: gap-goal927-cross-arm-product-identity
title: GOAL-927 五臂共同产品身份与逐臂执行身份分层绑定
status: ready
labels:
  - gap
  - defect
  - milestone-candidate
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
depends_on: []
goal_ac: AC-1070
---
**type:** plan

## Proposal

修复 GOAL-927 五臂量具把「共同产品身份」误等同于「每臂执行同一模块/提交」的机制缺陷。历史真实轮次已连续六次给出 `identity-mismatch:source.identity.implementation{Module,Sha256,Commit}`：invariant 实际执行 `packages/quay/src/core/execution-branch-model.ts` @ `1f08bb7387da5af1ae9b69ab59d8885d9ccebb10`，其余四臂入口为 `packages/quay/src/core/branch-model.ts` @ `b21572783e948d7d0ec865e69c6eb8b8aaf82494`；它们可以属于同一被测产品，却被旧跨臂三字段相等规则拒绝。六次读数来自旧轮次任务的 Evidence/Continuation，不冒充本任务已复测。

用户于 2026-12-27 本会话明确授权分层修复：跨臂共同 `productIdentity` 绑定可复算的被测产品源码集合/稳定内容 manifest、Git 对象及其构建对应关系；每臂 `executionIdentity` 独立保留实际 module/export、committed bytes、commit、ancestry，以及运行严格晚于相关实现。不能为了统一把所有 arm 硬锚旧 `branch-model.ts`，也不能删除身份比较换绿。共同 product、matrix、producer/fixtures 仍强比较；缺失/不可读 exit 3 NOT-EVALUATED，已知篡改或不一致 exit 1 具名拒绝。

<!-- dedup-ref --> 机制去重与粒度：只读 ABI 窄查未找到独立在飞的 product/execution 分层修复项，创建前再次 task_get 确认本 id 不存在。parent 提供的 `task-granularity-advice` 对 meter+fixtures 读数为 `evaluated:true, peers:[]`；`gap-goal927-activation-gate-criterion-root` 仅 mention，不是 Touches 重叠。本任务与 `gap-ac1070-five-arm-round-never-declared` 保持 separate：本任务改量具与授权的 AC-1070 expect，旧任务禁止改量具、承担修复后正式同轮六文件刷新并等待本任务；不另建重复 same-round 任务。已 done 的 `gap-goal927-branch-model-acceptance-carrier` 是旧量具实装，不是当前回归修复。顶层 goal_ac=AC-1070 保持 Goal 分支路由；两任务分工明确，不以重复 claim 代替真实验收。

## Plan

1. 开工先取实际 Goal 分支与消费者读数，在旧量具下复现两类合法模块身份被跨臂三字段拒绝，保存原始命令、exit、具名拒绝及两侧真实源身份。历史 ledger、baseline、旧轮次不重写。枚举所有读取 meter/fixtures/producer/产品身份的 live 消费者，特别核对 AC-1065/1068/1072；先记录旧 expect 原文与旧 live 绑定再改。
2. 在 analysis 叶模块 `scripts/analysis/goal927-product-identity.mjs` 建立身份分层，meter/fixtures 复用。明确列枚举被测产品相关模块，稳定排序源码内容 manifest，记录可复核路径、内容摘要、Git blob/commit；产品身份不依赖后续证据/状态提交改变的整个 HEAD 恒等，避免自指过期。列出 source → build → install → report 的身份传递链，逐层实际读取，不能以宿主绝对路径、存在性或标签当身份。
3. `productIdentity` 对五臂共同产品源码集合与构建对应关系强比较；`executionIdentity` 每臂从实际执行入口派生 module/export/committed bytes/commit/ancestry，invariant 新模块与其他入口至少正确区分，提交必须为受测树祖先、run.startedAt 严格晚于相关实现 committer 时刻。不能用产品锚覆盖执行锚，也不能为绿灯删除/迁走产品模块。schema 迁移显式声明，旧 historical baseline 不重写；旧 live 报告因 producer/schema/身份变更过期就真实新跑，禁止重新封印旧报告换身份冒充执行。
4. 保持 `--arm` / `--check` / `--bind` 接口和冻结矩阵 invariant/init/activation/admission/shipped = 14/4/15/3/3；不新增第六臂。逐份校验保留，bind 只读，不复判产品判决。`--self-test` 是允许扩展负控的回归测试，不是逐字冻结以阻止修复的产品矩阵。共同 producer/fixtures/matrix 比较保留，读失败 exit 3 与已知拒绝 exit 1 分态，输出字段、两值和每臂 wall 读数。
5. 用 self-test 与仓库唯一 canonical 入口 `scripts/test.sh --for-task gap-goal927-cross-arm-product-identity --allow-thin` 覆盖 Acceptance Criteria 的非空正负控制。每个负控先证明正臂可通过，再只改该轴，记录首个具名拒绝，防另一早期错误遮蔽。源码到预构建产物 provenance 必须实际核验；CPU-only，不创建任何 GPU runtime，不新增付费模型实验，既有 driver 自身正常执行不由本任务改变。
6. 由执行 worker 经 Goal ABI 修订 AC-1070 的 expect：先把当时完整旧原文与本次人授权记入本任务审计段，再把旧跨臂 implementationModule/Sha256/Commit 固定相等改为共同产品一致+逐臂执行身份真核验。保留 title/goal/criterion 命令/status 和其余收尾要求，不手改 achieved；如旧 exit 2 词汇与既有 AC-1062 已修契约冲突，本次授权只统一未评估=3、已知拒绝=1，语义意图不变。写后 Goal ABI 读回并对照；任务 ABI filer 本轮不执行 goal_write。
7. 在包含实际 Goal 分支/source 与可用预构建供给的隔离环境真实跑新量具，生成 `product-identity-repair.json/.md`，含源身份、实际执行身份、正负臂、逐 arm wall、命令/exit、读者可重算指针；不以纯 synthetic 轮代替。仅对实际受影响的 live 消费者，通过其既有 producer 重生成并复验；不重写历史 baseline、不手写 PASS、不静默留 achieved 而自身判据已红。正式同轮六文件由后续证据任务在修复后新跑，不是本任务提前交付要求。

## Acceptance Criteria

- [ ] AC1｜真实旧红与新正臂均可复现：保存旧 `--bind` 对 invariant=`execution-branch-model.ts@1f08bb…` 与其他入口=`branch-model.ts@b2157…` 的三条具名身份拒绝、源身份、命令和 exit=1；新量具正常生成的同 product、合法异 execution 五臂控制经 `--check`/`--bind` 接纳（exit=0），打印共同 product 和每臂 execution。不能重签旧报告、抄假身份给所有 arm，或把 invariant 实际执行模块隐藏为旧入口；正臂须为真实命令执行而非回显通过。
- [ ] AC2｜非空正负控逐轴成立：`node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test` 与 `scripts/test.sh --for-task gap-goal927-cross-arm-product-identity --allow-thin` exit=0，保留完整输出与实际用例计数；(a) 同产品合法异 module 正臂绿；(b) 一臂换另一产品/源码 manifest 改变且重签 payload 后 exit=1、具名 `identity-mismatch` 并打印两值；(c) 任一 execution module/bytes/commit 与真实 Git 不符 exit=1 具名拒绝；(d) 产品一致但一臂运行早于或恰等于自己的相关实现，或 commit 非祖先，exit=1 具名 ordering/ancestry 拒绝；(e) producer/matrix/fixtures 分别不一致各 exit=1；(f) stale/tamper/missing/duplicate/unknown/手写替代/读失败各独立非绿，缺失/不可读=3、已知篡改不一致=1。每臂记录正臂与单轴变异 exit/首条具名原因，负控不得因其他早期错误遮蔽该轴。
- [ ] AC3｜每臂独立 validate 与真实 provenance 保留：对新生成五份报告逐份 `--check --report <path>` exit=0；列举 source → prebuilt artifact → install/report 的实际可核身份传递，源码 manifest/Git 对象/构建对应关系可重算，不能只验文件存在。`--bind` 前后 `git for-each-ref`、`git status --porcelain` 两对快照逐字节相等（cmp exit=0）。迁移测试显示旧 historical baseline 原字节不变、旧 live 报告过期需新跑且不能重封印换身份假冒新执行；未知/不可读保持独立未评估态。
- [ ] AC4｜授权 expect 修订可审计且不越界：执行 worker 经 Goal ABI 写并读回 AC-1070 expect，逐项证明旧固定跨臂 implementation 三字段相等改为共同 product 一致、逐臂 execution 与真实 Git/入口核验；本任务保留完整旧 expect 原文和人授权记录。AC-1070 title/goal/criterion 命令/status 及其余收尾要求不变，product 一致、ordering/read-only/负控不删除；未评估 exit=3、已知拒绝 exit=1，必要的旧 exit=2 词汇迁移明示。贴 Goal ABI 读回与限定字段 diff，不能手写 achieved 或改五功能 AC 判据/GOAL 退出条件。
- [ ] AC5｜真实 Goal 环境与 live 消费者复验：在实际 Goal 分支/source、可用预构建供给的隔离环境运行新量具，不仅 synthetic，提交身份修正自验证 JSON/MD（source/product/execution identities、正负臂、逐 arm wall、命令/exit、重算指针）。扫描并列出 AC-1065/1068/1072 等实际消费者及是否受影响，受影响 live 绑定必须用既有 producer 重生成并按其真实判据复验；结果不绿则诚实报告/park，不能静默留下 achieved 而自判红、不能手写 PASS。无需提前交付后续正式同轮六文件，不以合 develop/发布作为通过条件。

## Definition of Done

实现、测试与可复算证据实际集成到 `goal/GOAL-927`，量具 self-test、相关 canonical scoped 验证通过，并由独立 review 重算共同产品身份与逐臂真实执行身份。读者能分别核对 product manifest/Git 对象/构建关系和每臂 module/export/committed bytes/commit/ancestry/严格运行次序；不以 fixture 绿、命令计划或删除身份比较冒充修复。

冻结五功能 AC 的 criterion 与矩阵 14/4/15/3/3 不变，GOAL-927 退出条件不变；AC-1070 只按用户授权经 Goal ABI 修订 expect，保留旧原文与审计，不手写 achieved。只对实际受影响 live 绑定使用既有 producer 重生成与真复验，历史 baseline 不重写；正式同轮六文件由后续证据任务生成。缺失资源、红或未评估不是 done，不把 pass-external 当全部通过；不合 develop、不 release/deploy。CPU-only 开发验证不创建 GPU runtime、不新增付费模型实验；不改变既有 driver 自身正常执行。

## Touches

- scripts/analysis/goal927-branch-model-acceptance.mjs
- scripts/analysis/goal927-branch-model-fixtures.mjs
- packages/quay/test/goal927-branch-model-meter.test.mjs (new)
- docs/evidence/goal927/round/README.md
- goals/AC-1070-五臂证据矩阵的同轮同身份绑定与-实现先于运行-次序由单一判据判定.md
- docs/evidence/goal927/independent-audit.json (new)
- docs/evidence/goal927/independent-audit.provenance/audit-commands.log (new)
- docs/evidence/goal927/independent-audit.provenance/negative-controls.log (new)
- docs/evidence/goal927/shipped-entry.json (new)
- docs/evidence/goal927/shipped-entry.md (new)
- scripts/analysis/goal927-product-identity.mjs (new)
- packages/quay/test/goal927-product-identity.test.mjs (new)
- docs/evidence/goal927/product-identity-repair.json (new)
- docs/evidence/goal927/product-identity-repair.md (new)
- tasks/gap-goal927-cross-arm-product-identity.md

仅更新修复实际触到的 live 绑定，未受影响的载体不重写，历史 baseline 不重写。新模块位于 scripts/analysis 而非 plugin/scripts 交付核，不新增 plugin/scripts 注册面。

## Human-authorized revision — 2026-12-27

用户本会话明确授权立案本量具修复，与旧 AC-1070 证据任务分工：共同产品身份不等于逐臂执行身份，禁止硬锚旧模块换绿、禁止重签旧报告假新跑。历史一行统一 implementationModule 的诊断仅作为成因线索，不是获准实现。全部验收项未勾；本次仅通过任务 ABI 创建 todo，实际实现、Goal ABI expect 修订、正负控、独立 review 与 Goal 分支落地尚待执行。不启动 worker、不 tick、不改任何 Goal/AC 当前 achieved。
