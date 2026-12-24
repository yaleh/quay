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

- [x] AC1 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant` exit 0 且场景矩阵非空；unborn master/main/develop、missing baseline、checkout baseline、detached、failed read 各具名分态，known-unestablished 与 unreadable 不同形，不误 satisfied。〔实测：exit 0，14/14 pass，matrix 30443a952058483597098c57f7c7c4b58260e947e8a7a677ebbbfbb8920312a1，surface=complete-model packages/quay/src/core/execution-branch-model.ts :: measureExecutionBranchModel；unborn master/main/develop→known-unestablished/no-commits，missing-baseline、checkout-on-baseline、unrelated-checkout、behind、baseline-divergent 各具名，detached-head→unreadable/detached-head，corrupt-head→unreadable/git-unreadable，not-a-repo→not-applicable/not-a-git-worktree〕
- [x] AC2 默认名/自定义名/已有合法非 develop 分支的真实 Git 正控通过；既有兼容关系与 behind 分类有独立 Git 读数对照，不能只凭分支名不是 develop 判通过；旧假形态负控仍具名拒绝。〔实测：node --test packages/quay/test/goal927-execution-branch-model.test.mjs 17/17；positive-default-name（author）、positive-custom-name（work，同一 repo 三个不同 requested name 同判）、positive-retained-branch（release-x 领先 develop）；behind 读数与 `git rev-list --count author..develop`=2 独立一致，developContainsDefault 与 `git merge-base --is-ancestor main develop` 一致；旧假形态负控：同一 repo 上 legacy checkDocBranchInvariant 仍返回 satisfied，而完整模型给出 no-commits / missing-baseline 的具名拒绝〕
- [x] AC3 对 refs、HEAD、index bytes、工作树文件字节及树摘要做前后直接比较证明纯只读，Goal 分支与 linked task worktree 不误作 primary checkout 修复对象，无自动 checkout/commit/stash/clean/ref 写入。〔实测：satisfied / behind / no-commits / not-applicable / detached 五类真实 repo 的 snapshot（for-each-ref、symbolic-ref、HEAD sha、.git/index sha256、每个工作树文件 sha256、HEAD^{tree}）前后 deepEqual；冻结量具 14/14 场景 readOnly.unchanged=true、diff=[]；linked worktree→scope=linked-worktree + repairTarget=none + repairBlockedBy=linked-worktree，goal/GOAL-NNN checkout→checkoutRole=goal-branch + repairTarget=none；产品模块只调 rev-parse/symbolic-ref/merge-base/rev-list，无写命令〕
- [x] AC4 `bash scripts/test.sh packages/quay/test/branch-model.test.mjs packages/quay/test/goal927-execution-branch-model.test.mjs` exit 0，既有 exports/窄 doc 行为兼容，全模型消费有唯一测量源而非复制；真实临时 Git repo 实际执行产品判断，不只是注入 fixture。〔实测：该命令 exit 0，85/85 pass；scoped 门 `bash scripts/test.sh --for-task gap-branch-model-complete-invariant --allow-thin` exit 0，175/175 pass；branch-model.ts 既有导出与窄 doc 行为未变（branch-model.test.mjs 68/68）；新判断复用 branch-model.ts 的 probeGitWorkTree/resolveSha/revCount/isAncestor/sharesMergeBase/detectCheckoutScope，未克隆第二层 git 读；测试全部用 mkdtemp 真实 git repo〕
- [x] AC5 ADR-007 仪器运行输出绑定实际被测树并明确仍暗轴和原因；单独派发非实现者审计重跑关键正负控并重算来源身份和 Git 直接事实，不能用实现者自报 PASS 替代。〔实测：`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root <worktree>` exit 0，六个 scope evaluated=true、entitySccCount=0、directoryCycleCount=0（输出 sha256 记入 invariant.json）；L_G 声明仍暗并给出理由；独立审计由全新 non-implementer subagent 单独派发，自行重跑 invariant 臂（exit 0，14/14）与两个测试文件（17/17、68/68），自算 source identity（模块 sha256==HEAD blob、commit 为 HEAD 祖先）与原始 git 事实（四类 repo 逐项 agree），并做独立只读前后快照（0 差异），verdict PASS；另于 2026-12-24 就 typecheck 修复增量单独派发第二次非实现者审计（cfe19e76c..b7ccdf334）：自行重算 4 个模块 working/HEAD 双端 sha256 全等、祖先关系成立、重跑 typecheck 全绿、invariant 臂 14/14、两测试 17/17 与 68/68，并判定该差异语义等价，verdict PASS，读数记入 invariant.json 的 independentAudit.readings〕

## Definition of Done

- [x] docs/evidence/goal927/invariant.json 保存真实 Git 矩阵、旧红/新绿/负控、只读前后快照、来源身份与独立审计索引；缺场景、陈旧或篡改不 pass，能从另一 root 复算。〔已落地：14 条场景逐条含 expected/predicate/product.{state,reason}/readOnly；oldRedNewGreen 记录 T0 旧臂 red + 5 条 false-satisfied 反例到新绿具名 reason；readOnly 14/14 unchanged；implementation.modules 逐文件 sha256==committed 且 inHeadTree，recordedAtCommit 为 HEAD 祖先；independentAudit 含审计 readings；contentSha256=f79289952cbf781e44379b255450132fa2fe82cacb812f2990319f8452130980；recompute.commands + stalenessRules 给出另一 root 复算与陈旧判定规则〕 2026-12-24 重新登记：fan-in ts-typecheck 红点修复（branch-model.ts 的 probeGitWorkTree 改用 `"out" in inside` 判别，语义等价、行为不变）后，implementation 身份重锚到 b7ccdf334（branch-model.ts sha256=f029f30916a0…），invariant 臂 14/14、两个测试 17/17 与 68/68、AC4 命令 85/85、archguard 六 scope 全部重跑通过，contentSha256 按同一配方重封印。
- [x] 产品判断、兼容 exports 与 targeted tests 在 goal/GOAL-927 可核，独立量具调用实际新产品实现；其余 init/activation/admission/shipped 臂不因本任务 done 被宣称通过。〔产品判断在基于 goal/GOAL-927 的任务分支提交 1f08bb738；independent 量具解析到的 surface 是 execution-branch-model.ts :: measureExecutionBranchModel（completeModelAvailable=true），不是 legacy checkDocBranchInvariant；本任务不声称 init/activation/admission/shipped 四臂通过——T0 baseline 中它们仍为 red，且不在本任务 AC 范围〕
- [x] 全部 required AC/DoD 取得实测通过证据才完成，不用（待外部）逃避任务内可做隔离验收；独立审计单独派发，任务 done/merge 不等于 AC-1052 或 Goal achieved。〔5/5 AC + 3/3 DoD 均有上列实测读数；无（待外部）项；审计独立派发且 verdict PASS；本任务不声称 AC-1052 或 GOAL-927 achieved——Goal 由各自 AC 与另四臂独立裁决〕

## ADR-007 dark-axis record

- L_D archguard: entitySccCount=0 directoryCycleCount=0 (six scopes, evaluated=true, exit=0; producer plugin/scripts/archguard-runner.ts; 新增 core/ leaf 与 branch-model.ts 同目录，不新增目录边)
- L_G 该轴仍暗,理由:archguard 六个 scope 各自独立分析，cross-scope 边结构上不可评估（runner 记录 crossScope=not-evaluated）；且本任务只负责产品判断，init/activation/admission/shipped 四臂未由本任务验证，故无 L_G 读数

## Touches

- packages/quay/src/core/branch-model.ts
- packages/quay/src/core/branch-model-types.ts
- packages/quay/src/core/config.ts
- packages/quay/test/branch-model.test.mjs
- packages/quay/src/core/execution-branch-model.ts (new)
- packages/quay/test/goal927-execution-branch-model.test.mjs (new)
- docs/evidence/goal927/invariant.json (new)
- tasks/gap-branch-model-complete-invariant.md

## Blocker

**2026-12-24T09:23:10.137Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=typecheck: fan-in-ts-typecheck-gate: task gap-branch-model-complete-invariant — Touches cover new/moved .ts files (1); type graph changed
fan-in-ts-typecheck-gate: running ts-typecheck gate in worktree /data/home/yale/work/quay-worktrees/gap-branch-model-complete-invariant...
fan-in-ts-typecheck-gate: command [the workspace's own declaration (name: ts-typecheck)]: for d in packages/*/; do npx tsc --noEmit -p "$d" || exit 1; done
fan-in-ts-typecheck-gate: typecheck RED — BLOCKED (exit 1); do NOT fan in on scoped-green alone
fan-in-ts-typecheck-gate: last lines:
packages/quay/src/core/branch-model.ts(182,122): error TS2339: Property 'err' does not exist on type '{ ok: true; out: string; } | { ok: false; err: string; }'.
  Property 'err' does not exist on type '{ ok: true; out: string; }'.
- run_id：wk-prod-anchor
- session_id：4caea334-853e-4f3b-b31b-2a3adc6ff095
