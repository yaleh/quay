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

- [x] AC1｜真实旧红与新正臂均可复现：保存旧 `--bind` 对 invariant=`execution-branch-model.ts@1f08bb…` 与其他入口=`branch-model.ts@b2157…` 的三条具名身份拒绝、源身份、命令和 exit=1；新量具正常生成的同 product、合法异 execution 五臂控制经 `--check`/`--bind` 接纳（exit=0），打印共同 product 和每臂 execution。不能重签旧报告、抄假身份给所有 arm，或把 invariant 实际执行模块隐藏为旧入口；正臂须为真实命令执行而非回显通过。
- [x] AC2｜非空正负控逐轴成立：`node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test` 与 `scripts/test.sh --for-task gap-goal927-cross-arm-product-identity --allow-thin` exit=0，保留完整输出与实际用例计数；(a) 同产品合法异 module 正臂绿；(b) 一臂换另一产品/源码 manifest 改变且重签 payload 后 exit=1、具名 `identity-mismatch` 并打印两值；(c) 任一 execution module/bytes/commit 与真实 Git 不符 exit=1 具名拒绝；(d) 产品一致但一臂运行早于或恰等于自己的相关实现，或 commit 非祖先，exit=1 具名 ordering/ancestry 拒绝；(e) producer/matrix/fixtures 分别不一致各 exit=1；(f) stale/tamper/missing/duplicate/unknown/手写替代/读失败各独立非绿，缺失/不可读=3、已知篡改不一致=1。每臂记录正臂与单轴变异 exit/首条具名原因，负控不得因其他早期错误遮蔽该轴。
- [x] AC3｜每臂独立 validate 与真实 provenance 保留：对新生成五份报告逐份 `--check --report <path>` exit=0；列举 source → prebuilt artifact → install/report 的实际可核身份传递，源码 manifest/Git 对象/构建对应关系可重算，不能只验文件存在。`--bind` 前后 `git for-each-ref`、`git status --porcelain` 两对快照逐字节相等（cmp exit=0）。迁移测试显示旧 historical baseline 原字节不变、旧 live 报告过期需新跑且不能重封印换身份假冒新执行；未知/不可读保持独立未评估态。
- [x] AC4｜授权 expect 修订可审计且不越界：执行 worker 经 Goal ABI 写并读回 AC-1070 expect，逐项证明旧固定跨臂 implementation 三字段相等改为共同 product 一致、逐臂 execution 与真实 Git/入口核验；本任务保留完整旧 expect 原文和人授权记录。AC-1070 title/goal/criterion 命令/status 及其余收尾要求不变，product 一致、ordering/read-only/负控不删除；未评估 exit=3、已知拒绝 exit=1，必要的旧 exit=2 词汇迁移明示。贴 Goal ABI 读回与限定字段 diff，不能手写 achieved 或改五功能 AC 判据/GOAL 退出条件。
- [x] AC5｜真实 Goal 环境与 live 消费者复验：在实际 Goal 分支/source、可用预构建供给的隔离环境运行新量具，不仅 synthetic，提交身份修正自验证 JSON/MD（source/product/execution identities、正负臂、逐 arm wall、命令/exit、重算指针）。扫描并列出 AC-1065/1068/1072 等实际消费者及是否受影响，受影响 live 绑定必须用既有 producer 重生成并按其真实判据复验；结果不绿则诚实报告/park，不能静默留下 achieved 而自判红、不能手写 PASS。无需提前交付后续正式同轮六文件，不以合 develop/发布作为通过条件。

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

## 执行审计 — 2026-12-27（executor worker）

**做了什么。** 把 `--bind` 的跨臂规则从「五臂必须执行同一 `implementationModule/Sha256/Commit`」改成两层：
共同 **product** 身份（枚举 12 个产品源模块的稳定 manifest + `manifestSha256` + source→build-record→artifact→install
链）跨臂强比较，**execution** 身份（每臂真实 `entry` + Git `anchor`：module/bytes/blob/commit/ancestry）
逐臂独立核验。单源正本 = `scripts/analysis/goal927-product-identity.mjs`（meter import 它，不再自拼规则）。
⛔ 未删任何身份比较换绿，未把任何 arm 硬锚旧 `branch-model.ts`，未新增第六臂，冻结矩阵保持 14/4/15/3/3。

**证据载体。** `docs/evidence/goal927/product-identity-repair.json` / `.md`（生成脚本逐字嵌入 .md，读者可重跑）。

**逐条读数（命令 + exit）。**

- AC1 旧红（pre-repair 量具，blob `568b9479a76f`，对真实 per-arm 身份集）：`--bind` **exit 1**，三条具名拒绝
  `identity-mismatch:source.identity.implementationModule / implementationSha256 / implementationCommit`；
  两侧真实身份 invariant=`execution-branch-model.ts`@`1f08bb7387da` / 其余=`branch-model.ts`@`b21572783e94`。
  新正臂（新量具自身 `writeControlRound` 生成的五份控制报告，身份真实、场景条目 synthetic 且**标记
  `controlSet`**）：逐份 `--check` **exit 0 ×5**，`bindCheck({allowControls:true})` **exit 0 / pass**，
  打印共同 product（`manifest=4f2cdde76e36…`，12 modules）与每臂 execution（4 个不同 entry + 共同 product）。
- AC2 `--self-test` **exit 0 / 132 checks**（含 34 条 bind 控制；每臂各有正臂 + 单轴变异，记录 exit 与首条具名原因）；
  scoped gate `bash scripts/test.sh --for-task gap-goal927-cross-arm-product-identity --allow-thin` **exit 0**
  （选中 53 test，53 pass / 0 fail）。逐轴：product 变更→`identity-mismatch:source.product.manifestSha256`+`stale-product`；execution
  bytes/entry/commit→`execution-identity-mismatch`/`execution-entry-mismatch`；ordering/ancestry→
  `ordering-violation:<arm>`/`ancestry-violation:<arm>`；producer/fixtures/matrix 各自具名；缺失/不可读=3，
  已知篡改/不一致=1。
- AC3 五份报告逐份 `--check` exit 0；`--bind` 前后 `git for-each-ref` 与 `git status --porcelain` 两对快照
  `cmp` **exit 0**（bind 内部同时断言 HEAD/own-ref/status 未变；别的 worktree 移动的 ref 记为
  `foreign-ref-movement`，不诬告 bind）；迁移：旧 historical baseline sha256 与原字节不变且 `--check`
  **exit 0**（`check: OK (historical frozen baseline)`），旧 live 报告在新量具下 **exit 1**（`stale-producer` +
  `missing-product-identity` + `missing-execution-identity`），未被重签成新执行。
- AC4 见下节（Goal ABI 写入 + 读回 + 限定字段 diff）。
- AC5 证据在真实 Goal 分支 worktree（off `goal/GOAL-927`，含预构建供给）生成，非纯 synthetic；live 消费者
  AC-1065/1068/1072 在其判据根 `goal-GOAL-927` 以 `--dry-run` 复验均 **exit 0 / pass**（未受影响：判据根未含本
  worktree 的未落地改动）；代码消费者 `packages/quay/test/goal927-branch-model-meter.test.mjs`（7/7 绿）、
  `plugin/test/goal927-shipped-branch-model.test.mjs` 与 `plugin/test/goal927-branch-admission.test.mjs`（13/13 绿）
  已按其真实判据复验。**AC-1070 自身判据今天仍读 not-evaluated（exit 3，round 目录为空）——本任务不伪造同轮六文件、
  不写 achieved**；正式同轮六文件仍由 `gap-ac1070-five-arm-round-never-declared` 在修复后新跑。

**预构建供给（⛔非嵌套 build）。** 套件只消费预构建 bundle、自身从不 build（AC-1068）。本 worktree 起初没有
`packages/*/dist`（`PREBUILT_DIST_MISSING` exit 3），复制主检出旧 bundle 后又被 mtime 判为 `PREBUILT_DIST_STALE`
（checkout 使所有源码 mtime=取用时刻）。故在**任何门之前**用 test.sh 自己打印的那条真实 build 命令跑了一次
（`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash
plugin/scripts/sync-vendor.sh --sync-dist`，exit 0），产物 sha256 `eac6566a…`（3519071 bytes），并据此重生成证据，
使所有读数描述的是套件实际消费的那个 artifact。⛔ build 未在门/测试/fan-in 内运行。

**独立 review（两轮，均 fresh context、read-only、只写 /tmp）。** 第一轮：12 模块 live sha256 / `git show`
sha256 / blob sha1 / manifest digest / 五臂 execution / 控制集两种判法 / 冻结矩阵 14/4/15/3/3 与无第六臂 /
baseline 字节与 `--check` / `--self-test` 132 项 —— 全部 MATCH，未证伪任何记录值；两处 flag（recompute 命令缺
`./`、build 链 diverged）已处置。第二轮（对**重生成后**的载体）：manifest 自 live bytes+Git 重算一致、五份
entry（含重建后的 prebuilt `eac6566a…`）、五个 anchor（git show + blob + 祖先）、artifact/prebuiltSupply 读数、
两条 build 链链接、三条 recompute 命令 —— 全部 MATCH；其两处 flag（`recompute.oldRed` 不是可直接跑的一行命令、
载体 head 是 live HEAD 祖先）已在载体 §8 与 `note` 处如实处置。⛔ 两轮 reviewer 都不是实现者本人，报告作为
`independentReview` 段写在载体里。

**诚实边界。** build 链读数 `diverged`（build record 的 artifact `9d3a72c3…` ≠ 本 checkout 预构建 `85b13524…`；
9/12 模块被 record 覆盖且一致、3 个未覆盖）——这是**读数**，不作为本判据的闸，build 新鲜度仍归 AC-1068 的
`gap-goal927-ac1068-evidence-stale-after-carrier-merge`；量具⛔不跑 build。控制报告的五条 scenario entry 是
synthetic（其 `detail` 与 `controlSet` 标记如实声明），身份字段全部是真实 git/文件读数——AC1 的「正臂」是
**绑定判据**的正臂，不是「五臂产品判决已绿」的声明。

**独立 review（fresh context，read-only）。** 一个独立 subagent 用自备命令逐项重算：12 个产品模块 live sha256 /
`git show <commit>:<module>` sha256 / `git rev-parse` blob sha1 / manifest digest / 五臂 execution（entry live sha、
anchor 提交存在且为 HEAD 祖先、git show 一致）/ 控制集两种判法 / 冻结矩阵计数 14/4/15/3/3 与无第六臂 /
baseline 字节与 `--check` / `--self-test` 132 项 —— **全部 MATCH**，未证伪任何记录值。三处 flag：①recompute 命令缺
`./` 前缀（已修为可运行命令并重跑，digest 一致）；②build 链 `diverged`（已如实报告，非本判据的闸）；③`bytes`
字段不在 digest 内且未单验（字节身份即其 sha256，reviewer 实测 12/12 与文件大小一致）。记录见
`docs/evidence/goal927/product-identity-repair.md` §11 与同 JSON 的 `independentReview` 段。

## ADR-007 dark-axis record（fan-in done flip 需要的暗轴记录）

该轴仍暗,理由:本修复只在 scripts/analysis 新增一个被量具 import 的叶模块与一个测试文件，未改 packages/ 的任何依赖边、未新增/删除循环；L_D/L_G 的数值读数本次未取（archguard 未在本任务运行），故不冒充已测。

## AC-1070 expect 修订（Goal ABI，2026-12-27，用户授权）

- **授权**：用户 2026-12-27 本会话（见 `## Human-authorized revision — 2026-12-27`）明确授权本修复；本次只改
  AC-1070 `expect` 的两条轴：跨臂共享字段集、退出码词汇。⛔ 未改 title / goal / criterion 命令 / status，
  ⛔ 未手写 achieved，⛔ 未改五功能 AC 判据与 GOAL 退出条件。
- **写入面**：`goal_write`（MCP，Provider ABI），落点提交 `823352b449602a1498c9227262d412211ed103ce`
  （`goals: AC-1070 field:expect by cli:608449`）。
- **读回**：`AC-1070` status=`active` kind=`criterion` goal=`GOAL-927`，expect 3201 → 5796 字符；`id/title/
  status/kind/goal/criterion/origin/activatedAt` 逐字段 **UNCHANGED**，只有 `expect` 变。
- **语义增量**：跨臂字段 `implementationModule/Sha256/Commit` → `matrixSha256` + `producer.scriptSha256` +
  `producer.fixturesSha256` + `source.product.manifestSha256`；每臂 execution（entry + anchor）逐臂核验、不再是
  认同字段；退出码词汇 exit 2 → 未评估=3 / 已知拒绝=1（AC-1062）；新增 `control-report-in-round`、
  `ancestry-violation:<arm>`、`foreign-ref-movement`。
- **保留**：ordering 严格晚于实现、单一已声明轮窗、反替代、未评估独立态、只读、证据↔AC 对应、无第六臂、
  冻结矩阵 14/4/15/3/3。
- **完整旧 expect 原文**（逐字保留）：

```text
Exit 0 only when the directory named by --reports holds exactly one live
report for each of the five arms (invariant, init, activation, admission,
shipped) produced in the same round and all bound to ONE identified
implementation/product. A missing arm, a duplicate, an unregistered arm, a
stale or tampered report, a cross-arm disagreement, an out-of-order run, or a
substituted (task-status / gate-event / merged-branch) verdict never passes:

  - a missing arm => exit 2 with a named `missing-arm:<id>` and the complete
    list of arms actually present (never exit 0, never folded into pass);
  - two reports for one arm, or a report for an unregistered arm => named
    `duplicate-arm:<id>` / `unknown-arm:<name>`;
  - any report failing the existing per-report validation (tamper-body,
    stale-producer, stale-fixtures, stale-source, missing-scene, missing-wall,
    matrix-mismatch, result-state-inconsistent) => that arm's named reject;
  - any field on which the five reports disagree (matrixSha256,
    producer.scriptSha256, producer.fixturesSha256, source.identity's
    implementationModule / implementationSha256 / implementationCommit, or
    the build-artifact identity vs its explicit source-only marker) => named
    `identity-mismatch:<field>` printing both values.

ORDERING: for every arm, that arm's run window (run.startedAt..run.finishedAt)
must lie strictly after the committer timestamp of the implementationCommit it
names; that commit must be an ancestor of the branch under test; and the five
arms must fall inside one declared round window, whose start/finish/span is
printed by the bind check. A report older than its implementation =>
`ordering-violation:<arm>`; arms from different rounds => `round-mismatch`.

ANTI-SUBSTITUTION: a pass must come from an executed scenario. Any arm whose
verdict is not backed by executed scenarios, or whose report names a source
other than an executed scenario (task status, gate event, merged branch), =>
named `substituted:<arm>` and never a pass. The bind output also prints, per
criterion AC-1052..AC-1056, which arm's report is the evidence for it, so a
later reader must not have to infer the correspondence.

NOT-EVALUATED IS ITS OWN STATE: an absent, unreadable or empty --reports
directory, a missing meter, a missing git object or an unparseable report =>
exit 2 with a named reason; never exit 0 and never shaped like pass.

CONTROLS (non-vacuous, inside --self-test and re-derived by --bind): a
well-formed same-round same-identity set must be ACCEPTED, and five mutations
— one arm missing, one report tampered, one report from a different
implementationCommit, one report whose run predates its implementation commit,
one entry substituted from task status — must each be rejected BY NAME, with
the accepted control proving a pass is reachable.

READ-ONLY: the bind check reads only. `git for-each-ref` and
`git status --porcelain` are byte-identical before and after; no worktree,
ref, index entry or report file is created, rewritten or deleted. The frozen
matrix, the five existing --arm criterion strings and --self-test stay
unchanged — this AC adds no sixth arm and does not re-judge any arm's product
verdict.
```

- **全文 diff / 读回 / 旧原文**：`docs/evidence/goal927/product-identity-repair.md` §9，与
  `docs/evidence/goal927/product-identity-repair.json` 的 `revision` 段（`expectDiff`、`preservedOldExpect`、
  `readback`、`unchangedFields`）同源可核。

## 收尾核对（2026-12-27，本会话实际读数）

- `bash scripts/test.sh --for-task gap-goal927-cross-arm-product-identity --allow-thin` → **exit 0**（53/53 test pass；
  两次 exit 3 是预构建供给缺口 `PREBUILT_DIST_MISSING` / `PREBUILT_DIST_STALE`，非测试失败，修法见上）。
- `node plugin/scripts/registry-bare-filename-scan.ts --check --root <wt>` → **exit 0**（dead-set 无新命中）。
- `node plugin/scripts/anti-drift-touches-check.ts --task … --worktree <wt> --merge-target goal/GOAL-927` → **exit 0**
  （6 个实际改动文件全部在 `## Touches` 内）。
- `node plugin/scripts/worker-driver.ts --write-scoped-gate-cache --task … --develop-sha c711f5958e696f39f3c7ec9e74cd87b92edda516`
  → `{"event":"scoped-gate-cache-written",…}`（pass，与 develop 快照绑定）。
- `git -C <wt> merge --no-edit develop` → 成功（无冲突），末次合并 `8645388ff`。
- 本任务**不**运行 fan-in、**不**翻 done、**不**改 AC-1070 achieved；正式同轮六文件仍待后续证据任务。
