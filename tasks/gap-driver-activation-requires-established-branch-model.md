---
id: gap-driver-activation-requires-established-branch-model
title: CLI 与 MCP/Web 激活共用完整分支模型准入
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
  - gap-branch-model-complete-invariant
goal_ac: AC-1054
---
## Proposal

执行激活不能把 pending 或读取失败当成许可。本任务让实际 CLI start/restart/real resume 与 MCP/Web halted:false 入口共用完整分支模型 policy，在真正开始 execution 之前拒绝未建立或不可读的模型。背景是 2026-12-17 pitlane 两次 fan-in dirty-tree 失败与 off-baseline 成功对照，及本轮第三方 unborn master/init satisfied 缺口；本任务补产品入口接线而非再造一份 Git 判据。

<!-- dedup-ref --> 历史 done 任务 gap-driver-activation-establish-doc-branch-invariant 的旧契约允许 pending/not-evaluated activation，且只验证窄 doc invariant；本任务更强地要求 complete reading 并覆盖 CLI 与 MCP/Web 的所有实际可达激活入口。gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config、gap-init-branch-model-runs-before-auto-commit-fresh-repo-needs-two-runs、gap-quay-init-no-doc-branch-bootstrap-leaves-main-checkout-on-develop 的旧 init/命名/可见性契约不等于完整执行准入，因此非重复，不重开旧任务。

粒度判断：无已有开放合并候选；parent 实跑报告 /tmp/quay-branch-granularity-b37cdf6d.json 对七个 substantive paths 为 evaluated:true、peers:[]、mentions:[]。本组按独立量具/产品判断/init/激活/常驻准入/交付验收分开，非按行数拆；这里的独立交付是共享 policy 与真实入口的一致行为。

## Plan

1. 枚举并验证 CLI start、restart、实际解除暂停的 resume 以及 MCP/Web halted:false 的真实 reachable 入口，将其接到统一 execution-branch-policy。policy 消费完整模型的单一只读测量源，不复制 refs/HEAD/关系判据。新增 leaf 保持既有接口兼容，不把新逻辑堆进大文件。
2. 共享完整成功定义：本地 refs/heads/develop resolve commit、primary checkout 为另一 named committed 本地分支、既有兼容关系/behind 规则成立。develop 为 landing role，author 只是名字默认，名称复用现有 resolver。pending/known-unestablished、missing baseline、unreadable 都拒 execution 且分态归因；non-Git/不适用模式独立分类，不误称模型完整成功。
3. 仅复用已有安全同 commit 修复原语和既有明确许可的修复范围，修复后重新测量 full postcondition，不靠修复函数自报成功。不可修复时保持 refs/index/tree；不隐式首 commit、不扩大为 adoption。拒绝 restart 必须发生在停止旧实例之前；拒绝 real resume 保持 halted，不把失败请求写成已激活。
4. 保持既有 primary-root、merge/conflict、tracked/index safety；不新增 full-suite、general-health 或 untracked veto，不放松已有守卫，不重设计 doc↔develop sync 或 fan-in clean-tree，不声称切分支隔离 index。
5. 用统一 `--arm activation` 跑隔离 real Git/CLI/control-plane，逐入口留下调用、状态转换、实际进程与 refs/HEAD/index/tree 前后读数；grep 到函数名不是接线证据。报告绑定真实 producer/source/run/scenario 身份，缺场景或不可读不能 pass。独立审计单独派发并重算关键入口。
6. 全部实现先到 goal/GOAL-927；Goal active/branch:true 或对应 ref 不可核时停止，不 fallback develop。不自动合回 develop、不发布/部署、不操作生产或其他项目。不 git add -A、不 sweep unrelated staged/untracked/tracked material。常驻复核只读、不自动切分支/commit/stash/清文件，不杀已准入、在飞或 fan-in；不将本任务扩大为常驻自动修复。

## Acceptance Criteria

- [ ] AC1 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm activation` exit 0，非空矩阵经过实际 CLI start/restart/real resume 与 MCP/Web halted:false 入口，而非只测 policy 或 grep 调用名；入口枚举与运行载体一一对应。
- [ ] AC2 每个适用入口在 pending/known-unestablished、missing baseline、unreadable 下拒绝 execution，失败归因分态；合法默认/自定义/既有非 develop 分支正控可激活，non-Git/不适用模式独立分类。
- [ ] AC3 既有安全同 commit 修复之后重新测量完整成功才允许激活；不可修复负控的 refs/HEAD/index bytes/工作树字节或树摘要不变，不静默 commit、adopt、stash 或清文件。
- [ ] AC4 refused restart 前后旧实例仍存活且未先 stop；refused resume 前后仍 halted；独立进程事实与 control-state 读回对应，不用被测内部计数替代事实。
- [ ] AC5 既有 primary-root/merge/conflict/tracked/index safety 正负控不回退，未新增 full-suite/general-health/untracked veto。`bash scripts/test.sh packages/quay/test/driver-control.test.mjs plugin/test/driver-cli.test.mjs plugin/test/driver-runtime-control-plane.test.mjs plugin/test/goal927-branch-activation.test.mjs` exit 0。
- [ ] AC6 独立单独派发审计重新执行至少 CLI 与 MCP/Web 的关键拒绝/允许对照，重算来源身份及进程/Git 事实，不只是读实现者 PASS 报告。

## Definition of Done

- [ ] docs/evidence/goal927/activation.json 保存真实 reachable 入口矩阵、激活/拒绝/修复后重读的直接读数、负控与实际来源身份，可独立复算，缺失与未评估不伪装绿色。
- [ ] 共享 policy、接线和 canonical targeted tests 在 goal/GOAL-927 可核，名字判定仍复用唯一 resolver，未复制完整模型测量源，未扩大 activation 安全边界。
- [ ] 全部 required AC/DoD 有实测证据才完成，不以（待外部）逃避可做隔离验收；独立审计单独派发。任务 done/merge 不等于 Goal AC passed，不声称已发布或生产部署。

## Touches

- plugin/scripts/driver-runtime.ts
- packages/quay/src/domain/control-state.ts
- packages/quay/src/domain/control-plane-http.ts
- packages/quay/test/driver-control.test.mjs
- plugin/test/driver-cli.test.mjs
- plugin/test/driver-runtime-control-plane.test.mjs
- packages/quay/src/domain/execution-branch-policy.ts (new)
- plugin/test/goal927-branch-activation.test.mjs (new)
- docs/evidence/goal927/activation.json (new)
- tasks/gap-driver-activation-requires-established-branch-model.md
