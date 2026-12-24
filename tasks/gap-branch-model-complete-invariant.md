---
id: gap-branch-model-complete-invariant
title: 统一完整 Git 分支模型只读判定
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
depends_on:
  - gap-branch-model-acceptance-carrier
goal_ac: AC-1052
---
## Proposal

为 init、activation 与常驻准入提供同一完整 Git 分支模型的只读测量源。现有窄 doc 判定不能替代本地 committed landing baseline、主检出 committed 独立分支及既有关系规则的合取；unborn master/main 上当前名字非 develop 不代表模型已建立。背景来自 2026-12-17 pitlane 两次 fan-in dirty-tree 失败与 off-baseline 成功对照，以及本轮第三方 unborn master/init satisfied 的可证伪缺口。

<!-- dedup-ref --> 历史 done 任务 gap-driver-activation-establish-doc-branch-invariant、gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config、gap-init-branch-model-runs-before-auto-commit-fresh-repo-needs-two-runs、gap-quay-init-no-doc-branch-bootstrap-leaves-main-checkout-on-develop 分别约束旧 activation、提示/flag、写入顺序和 doc bootstrap；本任务更强地定义跨消费者共享的完整只读测量，补足 missing baseline/unborn/unreadable 的独立状态，不重复或重开旧任务。

粒度判断：无已有开放合并候选；parent 实际运行 /tmp/quay-branch-granularity-b37cdf6d.json 对七个 substantive paths 得 evaluated:true、peers:[]、mentions:[]。本组按独立量具/产品判断/init/激活/常驻准入/交付验收分开，非按行数拆；本任务只负责产品判断，先消费已冻结的独立量具，不顺带声称其它产品臂通过。

## Plan

1. 建立完整只读测量：检查 refs/heads/develop 的本地 committed existence，解析真正 primary checkout 的 named committed off-baseline 状态，再应用既有兼容关系与 behind 分类。develop 为 landing role；author 只是名字默认而非协议，名称解析复用现有 resolver。合法默认、自定义或已有非 develop 分支都按结构而非名字判定。
2. 将 unborn master/main/develop、missing baseline、checkout baseline、detached、failed read 分态，known-unestablished 与 unreadable 必须为不同值，均不能假 satisfied；non-Git/不适用性另行分类。窄 doc 判据可保留兼容，但任何 full-success 消费者不能用窄判据替代完整模型。
3. 优先将新判断放 execution-branch-model leaf；这是建议落点，保持已有 exports 兼容并复用唯一测量源，不克隆 Git 状态判断、不堆大文件。区分 primary root、Goal 分支与 linked task worktree，不把 Goal/linked worktree 当作 primary checkout 的修复对象。
4. 用真实隔离 Git repos 运行产品新判断，并由独立 Git 命令读 refs/HEAD/index bytes/工作树文件字节和树摘要作前后对照，证明测量只读、不创建 commit/ref、不切分支、不 stash/清文件。统一 invariant 臂必须由旧假形态真红转绿，保留能抓旧假形态的负控，不以 import/file missing 冒充产品反例。
5. 报告保存非空矩阵与 producer/source/run/scenario 身份，绑定实际被测源码/产物及实现祖先关系，不要求随任务证据或状态提交变化的整个 HEAD 字面恒等。提供 ADR-007 仪器读数及未覆盖暗轴声明；独立审计单独派发、重新执行/重算，不能只读实现者 PASS。
6. 实现先到 goal/GOAL-927，Goal active/branch:true 及对应 ref 不可核时停止、不 fallback develop；不自动合回 develop、不发布/部署、不操作生产或其他项目。不静默首 commit、不 git add -A、不 sweep unrelated staged/untracked/tracked material，不声称切分支隔离 index。不放松 fan-in clean-tree、不重设计 doc↔develop sync、不新增 full-suite activation 前置。常驻复核只读，不自动切分支/commit/stash/清文件，不杀已准入/在飞/fan-in。

## Acceptance Criteria

- [x] AC1 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant` exit 0 且场景矩阵非空；unborn master/main/develop、missing baseline、checkout baseline、detached、failed read 各具名分态，known-unestablished 与 unreadable 不同形，不误 satisfied。〔实测：exit 0，14/14 pass，matrix 30443a952058483597098c57f7c7c4b58260e947e8a7a677ebbbfbb8920312a1，surface=complete-model packages/quay/src/core/execution-branch-model.ts :: measureExecutionBranchModel；unborn master/main/develop→known-unestablished/no-commits，missing-baseline、checkout-on-baseline、unrelated-checkout、behind、baseline-divergent 各具名，detached-head→unreadable/detached-head，corrupt-head→unreadable/git-unreadable，not-a-repo→not-applicable/not-a-git-worktree〕；2026-12-24 归位复测：同命令 exit 0、14/14、matrix 同值 a1（branch-model.ts 的 sharesMergeBase 改为委托 core/ancestry.ts 后重跑，并由 `--report` 在最终 HEAD 上重新生成 entries 与 readOnly 快照）
- [x] AC2 默认名/自定义名/已有合法非 develop 分支的真实 Git 正控通过；既有兼容关系与 behind 分类有独立 Git 读数对照，不能只凭分支名不是 develop 判通过；旧假形态负控仍具名拒绝。〔实测：node --test packages/quay/test/goal927-execution-branch-model.test.mjs 18/18；positive-default-name（author）、positive-custom-name（work，同一 repo 三个不同 requested name 同判）、positive-retained-branch（release-x 领先 develop）；behind 读数与 `git rev-list --count author..develop`=2 独立一致，developContainsDefault 与 `git merge-base --is-ancestor main develop` 一致；旧假形态负控：同一 repo 上 legacy checkDocBranchInvariant 仍返回 satisfied，而完整模型给出 no-commits / missing-baseline 的具名拒绝〕；本轮新增 leaf 直测：core/ancestry.ts 的 sharesMergeBase 三态（true / 实测 false / 无法询问 null）各自断言；非实现者审计用「null 折成 false」变异体重跑整个测试文件得 17 pass / 1 fail，唯一红点正是该新测试——即它是测量而非自证
- [x] AC3 对 refs、HEAD、index bytes、工作树文件字节及树摘要做前后直接比较证明纯只读，Goal 分支与 linked task worktree 不误作 primary checkout 修复对象，无自动 checkout/commit/stash/clean/ref 写入。〔实测：satisfied / behind / no-commits / not-applicable / detached 五类真实 repo 的 snapshot（for-each-ref、symbolic-ref、HEAD sha、.git/index sha256、每个工作树文件 sha256、HEAD^{tree}）前后 deepEqual；冻结量具 14/14 场景 readOnly.unchanged=true、diff=[]；linked worktree→scope=linked-worktree + repairTarget=none + repairBlockedBy=linked-worktree，goal/GOAL-NNN checkout→checkoutRole=goal-branch + repairTarget=none；产品模块只调 rev-parse/symbolic-ref/merge-base/rev-list，无写命令〕
- [x] AC4 `bash scripts/test.sh packages/quay/test/branch-model.test.mjs packages/quay/test/goal927-execution-branch-model.test.mjs` exit 0，既有 exports/窄 doc 行为兼容，全模型消费有唯一测量源而非复制；真实临时 Git repo 实际执行产品判断，不只是注入 fixture。〔实测：该命令 exit 0，86/86 pass；scoped 门 `bash scripts/test.sh --for-task gap-branch-model-complete-invariant --allow-thin` exit 0，176/176 pass；branch-model.ts 既有导出与窄 doc 行为未变（branch-model.test.mjs 68/68）；新判断复用 branch-model.ts 的 probeGitWorkTree/resolveSha/revCount/isAncestor/sharesMergeBase/detectCheckoutScope，未克隆第二层 git 读；测试全部用 mkdtemp 真实 git repo〕；2026-12-24 归位：develop 的 ratchet packages/quay/test/ancestry.test.mjs §7 禁止 carrier 第二次声明 `merge-base`，故把 `merge-base --all` 的调用搬进 core/ancestry.ts、branch-model.ts 只留 timeout 包装（与 isAncestor 同款处置），ancestry.test.mjs 8/8、directory-cycle.test.mjs 13/13 同跑通过；两次读数均在重新构建 bundle（packages/quay dist + quay-native dist + sync-vendor --sync-dist）之后取得
- [x] AC5 ADR-007 仪器运行输出绑定实际被测树并明确仍暗轴和原因；单独派发非实现者审计重跑关键正负控并重算来源身份和 Git 直接事实，不能用实现者自报 PASS 替代。〔实测：`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root <worktree>` exit 0，六个 scope evaluated=true、entitySccCount=0、directoryCycleCount=0（stdout sha256=dec881fd54228a9a17b9179414cf96d2f1bd6655d170c1027e9aab1d1b71aeb9，记入 invariant.json）；L_G 声明仍暗并给出理由；独立审计由全新 non-implementer subagent 单独派发，自行重跑 invariant 臂（exit 0，14/14）与两个测试文件（17/17、68/68），自算 source identity（模块 sha256==HEAD blob、commit 为 HEAD 祖先）与原始 git 事实（四类 repo 逐项 agree），并做独立只读前后快照（0 差异），verdict PASS；另于 2026-12-24 就 typecheck 修复增量单独派发第二次非实现者审计（cfe19e76c..b7ccdf334），verdict PASS；第三次审计针对最终 HEAD 05ff696ac：自行重跑 typecheck 四包全绿、四个测试文件 18/18 与 68/68 与 8/8 与 13/13、invariant 臂 14/14 且 matrix 复算一致，并以 Node loader 把 core/ancestry.ts 换成「null→false」变异体重跑整个测试文件得 17 pass/1 fail（唯一红点即新测试），自算五个模块 working 与 `git show HEAD:<path>` 双端 sha256 全等且都在 HEAD tree；其两项发现（证据身份陈旧、leaf 头注释过宽）已分别在 ab7a5391f 与 05ff696ac 处置并写回 invariant.json〕

## Definition of Done

- [x] docs/evidence/goal927/invariant.json 保存真实 Git 矩阵、旧红/新绿/负控、只读前后快照、来源身份与独立审计索引；缺场景、陈旧或篡改不 pass，能从另一 root 复算。〔已落地：14 条场景逐条含 expected/predicate/product.{state,reason}/readOnly；oldRedNewGreen 记录 T0 旧臂 red + 5 条 false-satisfied 反例到新绿具名 reason；readOnly 14/14 unchanged；implementation.modules 逐文件 sha256==committed 且 inHeadTree，recordedAtCommit 为 HEAD 祖先；independentAudit 含审计 readings；recompute.commands + stalenessRules 给出另一 root 复算与陈旧判定规则〕 2026-12-24 第一次重新登记：fan-in ts-typecheck 红点修复（branch-model.ts 的 probeGitWorkTree 改用 `"out" in inside` 判别，语义等价、行为不变）后，implementation 身份重锚到 b7ccdf334。2026-12-24 第二次重新登记（ancestry 归位）：`merge-base --all` 谓词迁入 core/ancestry.ts 后，modules 改为五条路径（branch-model.ts 88a3e8cd088f7d9e25b7e668fc105508c9c49a489c95f269ce1934932cf6c186、ancestry.ts 8dbf5187611c0f96c307bf869609c8c6e2cb11ef19134fc9910ddceaee902a03、execution-branch-model.ts 15d29a2b…、branch-model-types.ts 8c04ff4e…、goal927 测试 09e749eb…，逐条 working==committed==in HEAD tree），recordedAtCommit=05ff696ac 且为 HEAD 祖先；invariant 臂与 readOnly 由该 HEAD 上的一次 `--report` 运行重生成（14/14、matrix 30443a95…a1）；测试读数 AC4 86/86、goal927 18/18、branch-model 68/68、ancestry 8/8、directory-cycle 13/13、scoped 门 176/176；archguard 六 scope 重跑（stdout sha256=dec881fd…）；contentSha256 按同一配方重封印为 35a931562cd022d63d9de1ee5eb490ad384749fddfdccf38e924f61a6e285c04。**同时诚实登记一处非可执行面**：`recompute.stalenessRules` 没有任何 gate 执行（独立审计实测：树内不存在该 schema 的 producer/validator，量具的 `--check` 以 schema-mismatch 拒绝本文件），所以「陈旧或篡改不 pass」目前由独立审计者的复算承担，已写入 `recompute.validatorStatus`，不声称由门禁强制。
- [x] 产品判断、兼容 exports 与 targeted tests 在 goal/GOAL-927 可核，独立量具调用实际新产品实现；其余 init/activation/admission/shipped 臂不因本任务 done 被宣称通过。〔产品判断在基于 goal/GOAL-927 的任务分支上（实现提交 1f08bb738，谓词归位 05ff696ac）；independent 量具解析到的 surface 是 execution-branch-model.ts :: measureExecutionBranchModel（completeModelAvailable=true），不是 legacy checkDocBranchInvariant；本任务不声称 init/activation/admission/shipped 四臂通过——T0 baseline 中它们仍为 red，且不在本任务 AC 范围〕
- [x] 全部 required AC/DoD 取得实测通过证据才完成，不用（待外部）逃避任务内可做隔离验收；独立审计单独派发，任务 done/merge 不等于 AC-1052 或 Goal achieved。〔5/5 AC + 3/3 DoD 均有上列实测读数；无（待外部）项；三次独立审计均单独派发且 verdict PASS（1f08bb738 / b7ccdf334 / b21572783+05ff696ac），最后一次带变异体负控；本任务不声称 AC-1052 或 GOAL-927 achieved——Goal 由各自 AC 与另四臂独立裁决〕

## ADR-007 dark-axis record

- L_D archguard: entitySccCount=0 directoryCycleCount=0 (six scopes, evaluated=true, exit=0, stdout sha256=dec881fd54228a9a17b9179414cf96d2f1bd6655d170c1027e9aab1d1b71aeb9; re-run at 05ff696ac, src entities=1753 relations=5674 sourceFiles=248, every other scope unchanged; producer plugin/scripts/archguard-runner.ts; 新增的 core/ leaf 谓词与 branch-model.ts 同目录，不新增目录边)
- L_G 该轴仍暗,理由:archguard 六个 scope 各自独立分析，cross-scope 边结构上不可评估（runner 记录 crossScope=not-evaluated）；且本任务只负责产品判断，init/activation/admission/shipped 四臂未由本任务验证，故无 L_G 读数

## Touches

- packages/quay/src/core/branch-model.ts
- packages/quay/src/core/branch-model-types.ts
- packages/quay/src/core/ancestry.ts
- packages/quay/src/core/config.ts
- packages/quay/test/branch-model.test.mjs
- packages/quay/src/core/execution-branch-model.ts (new)
- packages/quay/test/goal927-execution-branch-model.test.mjs (new)
- docs/evidence/goal927/invariant.json (new)
- tasks/gap-branch-model-complete-invariant.md

## Blocker

**2026-12-24T09:48:32.381Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: core/branch-model.ts declares the ancestry invocation again ("merge-base\", \"--all\", a, b], { timeout: ") — it must delegate to src/core/ancestry.ts [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-927 baseline red set: added=packages/quay/test/ancestry.test.mjs,packages/quay/test/ancestry.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：87b1ceee-0be3-4eb4-8077-64ab4dde3fc9

**2026-12-24 已解除**：两处 fan-in 红点都在本轮修好，未再绕开——(1) ts-typecheck `TS2339`（branch-model.ts probeGitWorkTree 的 `err` 取值）由 b7ccdf334 的 `"out" in inside` 判别修复，四包 typecheck 全绿并由审计复算；(2) suite 红点是 develop 的 ancestry ratchet（`packages/quay/test/ancestry.test.mjs` §7，按位置判定而非关键词）：`core/branch-model.ts` 自己声明了 `merge-base --all` 调用，违反「Core 只能有一处 `merge-base` 声明」。修法是把该谓词搬进 `core/ancestry.ts`（该测试点名的 leaf），`branch-model.ts` 只保留 timeout 包装——与既有 `isAncestor` 同款处置，未复制第二层 git 读；`ancestry.test.mjs` 由红转绿 8/8。

**本轮没有回避该守卫，而是让它继续咬**：新增 leaf 若把「git 未作答」折成 `false`，独立审计的变异体实验会让本任务自己的新测试变红（整文件 17 pass / 1 fail），即该守卫与测试都取得到假。
