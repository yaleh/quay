---
id: gap-driver-admission-rechecks-branch-model
title: 常驻晋升与派发前只读复核完整分支模型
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
  - gap-driver-activation-requires-established-branch-model
goal_ac: AC-1055
---
## Proposal

激活时正确不代表常驻过程中新工作的准入仍正确。2026-12-17 pitlane 两次 fan-in dirty-tree 失败与 off-baseline 成功对照，以及本轮第三方 unborn master/init satisfied 缺口，要求在真实常驻 promotion/worker 的 new-work admission 前重新只读检查完整分支模型。本任务阻止模型退化后的新晋升写入和新 worker spawn，不中断此前已准入的工作或 fan-in。

<!-- dedup-ref --> 历史 done 任务 gap-driver-activation-establish-doc-branch-invariant 明确没有覆盖循环期间退化窗口；gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config、gap-init-branch-model-runs-before-auto-commit-fresh-repo-needs-two-runs、gap-quay-init-no-doc-branch-bootstrap-leaves-main-checkout-on-develop 的旧 init/可见性/命名契约也不是常驻准入。本任务契约更强，非重复，不重开旧任务。

粒度判断：无已有开放合并候选。报告 /tmp/quay-branch-granularity-b37cdf6d.json 为 parent 实际运行，七个 substantive paths evaluated:true、peers:[]、mentions:[]。本组按独立量具/产品判断/init/激活/常驻准入/交付验收分开，非按行数拆；本任务仅消费共享 policy 并建立常驻真实运行证据。

## Plan

1. 在 promotion-driver 的新晋升写入和 worker-driver 的新派发准入位置消费统一执行分支 policy；复用完整读数，不复制模型判断。枚举普通选择和 explicit task 入口，确保所有真实可达的新工作入口都经过只读复核。
2. 模型完整成功仍为：本地 refs/heads/develop resolve commit、primary checkout 为另一 named committed 本地分支、既有兼容关系/behind 规则成立；develop 是 landing role，author 仅名字默认。known-unestablished 与 unreadable 独立分类，两者都不能假 satisfied 或默许 execution；non-Git/not-applicable 单独说明。
3. 在真实隔离 running instance 中分别切回 develop、删除 baseline、制造读取失败；下一次 new-work admission 必须无 promotion write、无新 worker spawn。负向观测使用独立子进程、文件系统与 Git 事实对照，不依赖被测对象自写计数。给出模型正常时确有工作可准入的正控，修复模型后同一实例可恢复，避免仪器恒零。
4. guard 本身只读，不切分支、commit、stash、清文件、重写用户 refs；不杀已准入、在飞或 fan-in。用隔离场景证明已有工作可继续，失败读数带原因和观测位置，不承诺全局 Git 事务锁或消除所有人为竞态。
5. 用统一 `--arm admission` 冻结矩阵、阶段报告与实际 producer/source/run/scenario 身份，保存真实常驻回合载体和独立事实绑定；缺读数、缺场景、陈旧或篡改均不能 pass。独立审计单独派发并重算，不接受实现者自报 PASS。
6. 所有实现先到 goal/GOAL-927，Goal active/branch:true 及对应 ref 不成立时停止，不 fallback develop；不自动合回 develop、不发布/部署、不操作生产或其他项目。不静默首 commit、不 git add -A、不 sweep unrelated staged/untracked/tracked material，不声称切分支隔离 index。不放松 fan-in clean-tree、不重设计 doc↔develop sync、不把 full suite 加为 activation 或常驻准入的新前置。

## Acceptance Criteria

- [ ] AC1 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm admission` exit 0，非空矩阵逐一覆盖真实隔离 resident 的 checkout-baseline、baseline-missing、unreadable；下一次新工作准入均拒绝，具名读数区分 known-unestablished/unreadable。
- [ ] AC2 普通与 explicit task 真实入口都受同一 policy 约束；独立子进程/文件系统/Git 读数证明退化后没有新 promotion write 或 worker spawn，不能只用内部候选数或源码 grep 充证据。
- [ ] AC3 有合法模型的非空正控能真实准入新工作，退化后修复模型同一实例可恢复；已准入、在飞、fan-in 均未被 guard 杀掉，记录其继续运行的外部事实。
- [ ] AC4 guard 前后 primary refs、HEAD、index bytes、工作树文件字节/树摘要的隔离快照一致，未自动 checkout/commit/stash/clean 或重写用户 ref；失败读数有可复核归因，未知输入不作成功。
- [ ] AC5 `bash scripts/test.sh plugin/test/goal927-branch-admission.test.mjs` exit 0，测试包含真实 running instance 回合而非仅 fixture 注入回显；独立审计重新执行关键场景并核验直接事实。

## Definition of Done

- [ ] docs/evidence/goal927/admission.json 保存实现之后真实常驻回合的非空运行记录、普通/explicit 入口清单、正负控与独立子进程/FS/Git 对照，绑定实际 source/run/scenario 身份，可复算且非 fixture-only。
- [ ] 代码和新测试在 goal/GOAL-927 可核，未扩大为自动修复/停止在飞的机制；如需修改既有 driver tests，先经 ABI 协调补充精确 Touches，不无界扩 scope。
- [ ] 全部 required AC/DoD 均有真实通过证据才完成，不用（待外部）逃避可执行隔离验收；独立审计单独派发，任务 done/merge 不等于 Goal AC passed，不声称生产已部署。

## Touches

- plugin/scripts/promotion-driver.ts
- plugin/scripts/worker-driver.ts
- plugin/test/goal927-branch-admission.test.mjs (new)
- docs/evidence/goal927/admission.json (new)
- tasks/gap-driver-admission-rechecks-branch-model.md

## Blocker

**2026-12-24T13:00:50.434Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/8，剩余未勾 8）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
