---
id: gap-init-success-requires-established-branch-model
title: init 完整成功统一保证 committed develop 与独立主检出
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
goal_ac: AC-1053
---
## Proposal

普通 init 的完整成功必须说明操作后真实模型已建立，而不是脚手架存在、可见性提示或额外严格 flag 才保证正确。本任务为 fresh/rebuild/valid-config-rerun/branch-model-only 所有完成路径统一 final postcondition，封住有效配置重跑的 auto-commit early-return 缺口。背景是 2026-12-17 pitlane 两次 fan-in dirty-tree 失败与 off-baseline 成功对照，及本轮第三方 unborn master/init satisfied 缺口。

<!-- dedup-ref --> 历史 done 任务 gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config 只强化提示和可选严格 flag；gap-init-branch-model-runs-before-auto-commit-fresh-repo-needs-two-runs 覆盖初次写入后重新判定但未统一所有 early-return；gap-quay-init-no-doc-branch-bootstrap-leaves-main-checkout-on-develop 只建立 doc bootstrap；gap-driver-activation-establish-doc-branch-invariant 允许 pending 激活。本任务契约更强：普通 init 的所有完整成功都要求 complete committed 模型，非重复，不重开旧任务。

粒度判断：无已有开放合并候选。parent 实跑报告 /tmp/quay-branch-granularity-b37cdf6d.json 对七个 substantive paths 为 evaluated:true、peers:[]、mentions:[]。本组按独立量具/产品判断/init/激活/常驻准入/交付验收分开，非按行数拆；本任务独立交付 init 收敛和真实输出契约。

## Plan

1. 将 fresh、rebuild、valid-config-rerun、branch-model-only 的所有完成分支汇合到共享只读 full postcondition；特别检查配置已有效的 auto-commit early-return。完整成功要求本地 refs/heads/develop resolve commit、primary checkout 为另一 named committed 本地分支、既有关系/behind 规则成立。develop 是 landing role，author 只是名字默认；名字复用现有 resolver，不造第二优先级。
2. 普通 init success 默认严格，不靠额外 flag 才保证模型。未授权首 commit 时保留脚手架但必须输出 incomplete/非完成、非零与可执行 remedy，不无条件宣称 Workspace ready。known-unestablished 与 unreadable 分态；non-Git 适用性单独分类，不误 claim 分支模型完整成功。
3. 复用既有 auto-commit 授权及 closed-set，只在已有授权下创建首 commit，不造第二提交机制。授权首 commit 一次调用收敛；隔离测试放入无关 staged/untracked/tracked 用户材料，验证未被带入提交、删除或清理。不 git add -A、不 sweep unrelated material、不声称切分支隔离 index，不改 Claude permissions/settings 或 harness 机制。
4. 保持自定义与保留名处理、strict-ancestor FF、collision 拒绝与显式 adoption 备份的既有边界；dry-run 不动 refs。对每个完成路径在操作后重新读真实状态，JSON/text/exit 均与之匹配，不用预操作结果或计划值冒称完成。init skill relay 在 incomplete 下也不能 claims ready。
5. 通过统一 `--arm init`、真实隔离 Git/CLI 矩阵与 canonical selected tests 产出 docs/evidence/goal927/init.json，绑定实际 producer/source/run/scenario 身份。来源约束跟随量具冻结契约，身份需对应实际被测源码/产物及实现祖先关系，不要求随任务证据或状态提交变化的整个 HEAD 字面恒等。独立审计单独派发并重算，不只读实现者 PASS。
6. 实现、测试及证据先到 goal/GOAL-927，Goal active/branch:true 或对应 ref 不可核即停止，不 fallback develop。不自动合回 develop、不发布/部署、不操作生产或其他项目。不放松 fan-in clean-tree、不重设计 doc↔develop sync，不把 full suite 变成 activation 新前置；常驻复核只读，不自动切分支/commit/stash/清文件，不杀已准入/在飞/fan-in。

## Acceptance Criteria

- [x] AC1 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm init` exit 0，非空真实矩阵覆盖 fresh/rebuild/valid-config-rerun/branch-model-only；每条完整成功返回时独立 Git 读数均满足 committed develop + 独立 committed 主检出 + 既有关系规则。
- [x] AC2 unborn master/main/develop 且未授权首 commit 的真实入口均保持无首 commit，保留脚手架并给非完成、非零、remedy，无无条件 ready；JSON/text/exit 分别表达 known-unestablished、unreadable 和 non-Git/不适用性，不以未评估冒充完整成功。
- [x] AC3 有效配置重跑与 fresh 两类授权首 commit 均一次收敛；无关 staged/untracked/tracked 用户文件的前后字节与提交路径列表证明未被扫入提交或清除，复用唯一授权/closed-set 机制。
- [x] AC4 自定义名、保留名、strict-ancestor FF、collision/adoption 备份、dry-run refs 不变均有真实正负控；操作后分支与 SHA 同 JSON/text/exit 对应，init skill relay 在 incomplete 状态不 claims ready，未改权限/settings/harness。
- [x] AC5 `bash scripts/test.sh packages/quay/test/init.test.mjs packages/quay/test/init-rerun-convergence.test.mjs packages/quay/test/goal927-init-postcondition.test.mjs plugin/test/init-skill-size.test.mjs` exit 0，缺产物明确非绿，测试只消费 prebuilt、不嵌套 build；独立审计重新执行关键 early-return 与未授权首 commit 对照。

## Definition of Done

- [x] docs/evidence/goal927/init.json 保存操作后真实 Git/CLI 矩阵、授权与无授权对照、无关文件保护读数及来源身份，缺场景/陈旧/篡改不 pass，支持非实现者复算。
- [x] 真实临时仓库经实际 init 各完成路径运行新判断并留下非空产出，产品/测试/skill 更新在 goal/GOAL-927 可核，不只是新增 fixture 或文案。
- [x] 全部 required AC/DoD 有实测通过证据才完成，独立审计单独派发，不以（待外部）逃避本任务可做隔离验收；task done/merge 不等于 Goal AC passed，也不声称部署完成。

## ADR-007 dark-axis record（本轮）

- L_G 该轴仍暗,理由: 本任务只改 init 的完成判据与其报告面——新增一条 import 边（`init.ts` → `core/execution-branch-model.ts`，即 T1 已落地的判据模块）并移除 `cli/init.ts` 对 `branch-model.ts` 的五处直接调用；没有包边界或目录归属变化，而 archguard 的 MCP 面在本会话不可达（ToolSearch 对预期名称返回零 schema），因此没有取得 cycles/god-package 的数值读数，不以文字冒称读数。

## Touches

- packages/quay/src/init.ts
- packages/quay/src/init/postcondition.ts (new)
- packages/quay/src/cli/init.ts
- packages/quay/src/init/delivery-surface.ts
- packages/quay/test/init.test.mjs
- packages/quay/test/init-rerun-convergence.test.mjs
- plugin/skills/init/SKILL.md
- plugin/test/init-skill-size.test.mjs
- packages/quay/test/goal927-init-postcondition.test.mjs (new)
- docs/evidence/goal927/init.json (new)
- packages/quay/test/branch-model.test.mjs
- plugin/test/quay-init-loop.test.mjs
- tasks/gap-init-success-requires-established-branch-model.md

## Blocker

**2026-12-24T11:56:13.969Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: init.ts is 3496 lines — over the 3200-line budget [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-927 baseline red set: added=packages/quay/test/profiles-carrier.test.mjs,packages/quay/test/profiles-carrier.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：07e57252-e6b1-4c60-856a-d82ac73c8a1b
