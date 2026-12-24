---
id: gap-branch-model-acceptance-carrier
title: 建立 Git 分支模型五臂可证伪验收机件
status: ready
labels:
  - gap
  - milestone-candidate
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
depends_on: []
goal_ac: AC-1052
---
## Proposal

先造真实外部量具再修产品，为 GOAL-927 提供 invariant/init/activation/admission/shipped 五臂可证伪验收。事实背景为 2026-12-17 pitlane 两次 fan-in dirty-tree 失败与 off-baseline 成功对照，以及本轮第三方 unborn master/init satisfied 缺口。本任务 done 仅表示量具可用并冻结真实旧红，不要求五个产品臂全部已绿，更不能声称 AC-1052 achieved。

<!-- dedup-ref --> 历史 done 任务 gap-driver-activation-establish-doc-branch-invariant、gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config、gap-init-branch-model-runs-before-auto-commit-fresh-repo-needs-two-runs、gap-quay-init-no-doc-branch-bootstrap-leaves-main-checkout-on-develop 各自只覆盖旧 activation、提示/flag、初次写入重判、doc bootstrap；本组更强地要求 committed baseline 与独立 committed 主检出、所有完成路径、全部激活入口、常驻准入和实际安装任务链。本任务提供独立外部量具而不重做旧产品任务，非重复，不重开历史任务。

粒度判断：无已有开放合并候选。parent 实际运行报告 /tmp/quay-branch-granularity-b37cdf6d.json 对全部七个 substantive paths 得 evaluated:true、peers:[]、mentions:[]。本组按独立量具/产品判断/init/激活/常驻准入/交付验收分开，非按行数拆。量具正常自检与尚待修复产品的真实红臂分离，避免把本任务锁在下游实现上。

## Plan

1. 新建 scripts/analysis/goal927-branch-model-acceptance.mjs 与共享 fixtures harness。接口定义 `--arm invariant|init|activation|admission|shipped`、`--self-test`、`--report <path>`；可按既有 CLI 风格实现等价 self-test/report 接口，但 Goal criterion 中固定的 `--arm` 调用不得改。默认每臂真实执行/核验，未知臂、缺场景须具名归因且不得 pass，不能固定 stub、恒红或恒绿。
2. 冻结模型矩阵：完整成功为本地 refs/heads/develop resolve commit、primary checkout 为另一 named committed 本地分支、既有兼容关系/behind 规则成立。develop 为 landing role，author 仅名字默认而非协议。known-unestablished 与 unreadable 独立状态；覆盖 unborn master/main/develop、missing baseline、checkout baseline、detached、failed read、合法默认/自定义/既有非 develop 分支，以及 primary/Goal/linked worktree 区分。
3. source arms 用隔离真实 Git/CLI 有界运行并读直接事实，分别测完整只读判断、init 完成路径、真实 activation 入口与 resident admission。shipped 臂重算本次实际安装/任务链记录，不在每个 goal tick 新建收费模型任务，不在量具或自动测试内执行/嵌套 build；只消费真实独立 build 的 prebuilt，缺包或缺报告明确 not-evaluated、不伪绿。
4. 用非空 positive/negative controls 验证仪器灵敏度：正常量具 self-tests 绿，旧实现 invariant 臂必须真实 exit 1 且具名产品反例，不能因 import/file missing 或固定 stub 红而充数。其它臂也有可执行归因路径；冻结矩阵、阶段报告与 baseline 后，缺失/陈旧/篡改/缺场景均不可 pass。普通 suite 仅包含机件自检，不将尚未修复必红的产品臂纳为本任务自锁依赖。
5. 报告 provenance 绑定 actual producer/source/build/run/scenario identity，核对实际被测源码/产物的完整字节及实现提交祖先关系；不要求随任务证据或状态提交变化的整个 HEAD 字面恒等，避免提交报告后自指变红。保留旧实现 baseline 的固定身份与原始读数；路径可从另一 root 解析，worktree 清理后仍能复算，不能只回显报告 PASS 字段。
6. 逐 arm 记录实测 wall、分阶段耗时和实际运行边界；若 Goal criterion 默认 deadline 不足，原样报告超墙与需校准的证据，不拍固定超时、不自行改 Goal criterion 或降低验收。区分产品反例、运行超时、缺包、缺报告和读取失败，不将未评估与合格同形。
7. 所有实现先到 goal/GOAL-927；Goal active/branch:true 及对应 ref 不可核即停止，不 fallback develop。不自动合回 develop、不发布/部署、不操作生产或其他项目。只在隔离仓库构造场景，不静默为用户仓库首 commit、不 git add -A、不 sweep unrelated staged/untracked/tracked material；不声称切分支隔离 index。不放松 fan-in clean-tree、不重设计 doc↔develop sync、不把 full suite 加作激活新前置。常驻复核只读，不自动切分支/commit/stash/清文件，不杀已准入/在飞/fan-in。

## Acceptance Criteria

- [ ] AC1 `node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test` exit 0，枚举全部五臂矩阵及非空正负控；每个正控证明能通过，每个负控证明相应缺陷能被拒绝，不能仅计字段存在或 PASS 回显。
- [ ] AC2 对冻结的当前旧产品实现运行 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant` exit 1，输出具名真实 Git/CLI 产品反例；失败不得来自 import/file missing、固定 stub 或不可达场景。固定旧实现身份和原始输出可复核。
- [ ] AC3 init/activation/admission/shipped 其它四臂均有可执行、非空的场景与归因路径，默认真实执行/核验；缺包、缺报告、缺场景、读取失败明确分类为非通过/未评估，未知臂不得 pass，不以当前尚未修复臂全绿作为本任务完成要求。
- [ ] AC4 阶段报告与冻结矩阵绑定实际 producer/source/build/run/scenario 身份、源码/产物字节与实现祖先关系；篡改、陈旧、缺场景负控各产生具名非通过。记录各 arm 实测 wall；deadline 不足如实报告需校准，不写死未经测量超时。
- [ ] AC5 `bash scripts/test.sh packages/quay/test/goal927-branch-model-meter.test.mjs` exit 0，canonical suite 只收量具自检而非旧产品必红臂；不触生产 refs/工作树，不自动 build、不嵌套 build；隔离前后直接读数证明边界成立。

## Definition of Done

- [ ] docs/evidence/goal927/acceptance-baseline.json 与 acceptance-baseline.md 冻结真实旧红、完整矩阵、正负控、各臂实测 wall/运行边界和 provenance；另一个 root 能重算，缺包/缺报告不被当成通过，deadline 不足留下校准证据而非拍值。
- [ ] 量具、共享 harness 与自身测试在 goal/GOAL-927 可核；真实隔离 Git/CLI 操作已由机件执行并留下非空直接读数，正常 self-tests 绿，不是只写计划、fixture 或断言模板。
- [ ] 独立审计单独派发、由非实现者重跑/重算量具关键正负控而非阅读自报 PASS；全部 required AC/DoD 有实测证据才完成，不以（待外部）逃避隔离验收。task done/merge 仅表示量具可用，不表示五个产品臂绿或 AC-1052/Goal achieved。

## Touches

- scripts/analysis/goal927-branch-model-acceptance.mjs (new)
- scripts/analysis/goal927-branch-model-fixtures.mjs (new)
- packages/quay/test/goal927-branch-model-meter.test.mjs (new)
- docs/evidence/goal927/acceptance-baseline.json (new)
- docs/evidence/goal927/acceptance-baseline.md (new)
- tasks/gap-branch-model-acceptance-carrier.md
