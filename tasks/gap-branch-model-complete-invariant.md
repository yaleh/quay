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

- [ ] AC1 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant` exit 0 且场景矩阵非空；unborn master/main/develop、missing baseline、checkout baseline、detached、failed read 各具名分态，known-unestablished 与 unreadable 不同形，不误 satisfied。
- [ ] AC2 默认名/自定义名/已有合法非 develop 分支的真实 Git 正控通过；既有兼容关系与 behind 分类有独立 Git 读数对照，不能只凭分支名不是 develop 判通过；旧假形态负控仍具名拒绝。
- [ ] AC3 对 refs、HEAD、index bytes、工作树文件字节及树摘要做前后直接比较证明纯只读，Goal 分支与 linked task worktree 不误作 primary checkout 修复对象，无自动 checkout/commit/stash/clean/ref 写入。
- [ ] AC4 `bash scripts/test.sh packages/quay/test/branch-model.test.mjs packages/quay/test/goal927-execution-branch-model.test.mjs` exit 0，既有 exports/窄 doc 行为兼容，全模型消费有唯一测量源而非复制；真实临时 Git repo 实际执行产品判断，不只是注入 fixture。
- [ ] AC5 ADR-007 仪器运行输出绑定实际被测树并明确仍暗轴和原因；单独派发非实现者审计重跑关键正负控并重算来源身份和 Git 直接事实，不能用实现者自报 PASS 替代。

## Definition of Done

- [ ] docs/evidence/goal927/invariant.json 保存真实 Git 矩阵、旧红/新绿/负控、只读前后快照、来源身份与独立审计索引；缺场景、陈旧或篡改不 pass，能从另一 root 复算。
- [ ] 产品判断、兼容 exports 与 targeted tests 在 goal/GOAL-927 可核，独立量具调用实际新产品实现；其余 init/activation/admission/shipped 臂不因本任务 done 被宣称通过。
- [ ] 全部 required AC/DoD 取得实测通过证据才完成，不用（待外部）逃避任务内可做隔离验收；独立审计单独派发，任务 done/merge 不等于 AC-1052 或 Goal achieved。

## Touches

- packages/quay/src/core/branch-model.ts
- packages/quay/src/core/branch-model-types.ts
- packages/quay/src/core/config.ts
- packages/quay/test/branch-model.test.mjs
- packages/quay/src/core/execution-branch-model.ts (new)
- packages/quay/test/goal927-execution-branch-model.test.mjs (new)
- docs/evidence/goal927/invariant.json (new)
- tasks/gap-branch-model-complete-invariant.md
