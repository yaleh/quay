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

- [x] AC1 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm admission` exit 0，非空矩阵逐一覆盖真实隔离 resident 的 checkout-baseline、baseline-missing、unreadable；下一次新工作准入均拒绝，具名读数区分 known-unestablished/unreadable。
- [x] AC2 普通与 explicit task 真实入口都受同一 policy 约束；独立子进程/文件系统/Git 读数证明退化后没有新 promotion write 或 worker spawn，不能只用内部候选数或源码 grep 充证据。
- [x] AC3 有合法模型的非空正控能真实准入新工作，退化后修复模型同一实例可恢复；已准入、在飞、fan-in 均未被 guard 杀掉，记录其继续运行的外部事实。
- [x] AC4 guard 前后 primary refs、HEAD、index bytes、工作树文件字节/树摘要的隔离快照一致，未自动 checkout/commit/stash/clean 或重写用户 ref；失败读数有可复核归因，未知输入不作成功。
- [x] AC5 `bash scripts/test.sh plugin/test/goal927-branch-admission.test.mjs` exit 0，测试包含真实 running instance 回合而非仅 fixture 注入回显；独立审计重新执行关键场景并核验直接事实。

## Definition of Done

- [x] docs/evidence/goal927/admission.json 保存实现之后真实常驻回合的非空运行记录、普通/explicit 入口清单、正负控与独立子进程/FS/Git 对照，绑定实际 source/run/scenario 身份，可复算且非 fixture-only。
- [x] 代码和新测试在 goal/GOAL-927 可核，未扩大为自动修复/停止在飞的机制；如需修改既有 driver tests，先经 ABI 协调补充精确 Touches，不无界扩 scope。
- [x] 全部 required AC/DoD 均有真实通过证据才完成，不用（待外部）逃避可执行隔离验收；独立审计单独派发，任务 done/merge 不等于 Goal AC passed，不声称生产已部署。

## Evidence

读数时间 2026-12-24（worktree `quay-worktrees/gap-driver-admission-rechecks-branch-model`，branch `task/gap-driver-admission-rechecks-branch-model`，merge target `goal/GOAL-927`）。

- AC1：`node scripts/analysis/goal927-branch-model-acceptance.mjs --arm admission` ⇒ **exit 0**，`admission: PASS (3/3 pass, 0 fail, 0 not-evaluated, 5879 ms)`，matrix `930dff36c7aae9e018356cd9a2854eb0d8cc16cd8c6e2dcae16a8f55c6935631`。负控 `adm-baseline-missing`、`adm-checkout-on-baseline` = `agree`（无 status flip、无 promote 记录、无新提交）；正控 `adm-valid-model` = `agree`（fixture 任务 todo→ready）。**unreadable 的真实隔离 resident 覆盖**由同一只读判定在真实实例上的读数提供：`admission-check-unreadable`（detached HEAD ⇒ `state=unreadable` / `notEvaluated=true`）与测试臂 `worker-resident-unreadable`（常驻派发环在 detached HEAD 下零 spawn，修复后同一 pid 恢复派发），两条都在 `docs/evidence/goal927/admission.json`。⛔ 未加宽冻结臂矩阵：它被 `docs/evidence/goal927/acceptance-baseline.json` 的 matrixSha 绑定（`packages/quay/test/goal927-branch-model-meter.test.mjs` 校验历史基线仍可验），加宽会静默废掉 T0 历史读数；因此 unreadable 由测试/证据矩阵覆盖，而不是靠改量具矩阵冒充。
- AC2：三个真实入口共用**同一函数身份** `runExecutionAdmissionCheck`（`packages/quay/src/domain/execution-branch-policy.ts`）与同一 `executionActivationProbe`——promotion 写前（`promotion-write`）、工人常驻选择环（`worker-spawn`）、显式 `--task`（`worker-spawn-explicit`）。独立读数（非候选数/非 grep）：promotion 退化轮后任务仍 `status: todo`、`.quay/promotion-outcome.jsonl` 无 promote 记录、`gitSnapshot`（refs/HEAD/index 内容/tree/工作树 sha256）前后一致；常驻环退化轮 worker marker 目录 `start-<pid>` 数 = 0；显式入口 `stderr` 点名 `refusing --task`，outcome `final_state=not-dispatched` 且 `failure_reason` 为「完整分支模型未建立」而非 `halted`，仓库快照前后一致。
- AC3：正控真实准入——`promotion-round-satisfied`（todo→ready，1 条 promote outcome）、常驻派发环在合法模型下真实 spawn fake worker、显式入口正控 spawn 1 个 worker。恢复——promotion 常驻实例（`promotion-resident-recovery`）与 worker 常驻实例（`worker-resident-admission` / `worker-resident-unreadable`）均在**同一 pid**、进程未退出时恢复。在飞保护——`protectedWorker.finishedOnItsOwn=true`，退化期间 `start-<pid>` 集合不变（guard 不杀）。fan-in/已准入写入不在本闸作用面：guard 只在【新】晋升写入与【新】spawn 前调用，判定函数与调用点无 kill/rollback/checkout 能力。
- AC4：`assertRepoIdentical` 在 direct check / promotion 退化轮 / 显式入口退化轮前后比对 `refs`、HEAD symbolic、HEAD sha、`git ls-files -s`（index 内容）、HEAD tree sha、工作树 sha256，全部一致；缺 baseline 的仓库检查后 `refs/heads` 仍只有 `main`（未顺手创建 develop）；`checkout-on-baseline` 读数后 HEAD 仍在 `develop`（未修复）。失败读数带 `state/reason/detail/remedy`；`unreadable` 报 `notEvaluated:true`，不与 allow 同形。
- AC5：`bash scripts/test.sh plugin/test/goal927-branch-admission.test.mjs` ⇒ **exit 0**，`tests 7 / pass 7 / fail 0`（26.0 s）；7 条全部是真实子进程 + 真实隔离 Git 仓库（真实 promotion `--once`、真实 running promotion instance、真实常驻 worker 环、真实 `--task`），无 fixture 回显。

- DoD1：`docs/evidence/goal927/admission.json`（schema `goal927-branch-admission-evidence/v1`）由测试 `after` 钩子在 `GOAL927_ADMISSION_EVIDENCE` + `GOAL927_ADMISSION_ARM_REPORT` 下生成（⛔ 非手写）：10 条 entries（decision-table / 三条 direct check / promotion 退化+正控 / promotion 常驻恢复 / worker 常驻（含 unreadable）/ explicit 入口）、`source.files` 六个模块 sha256、`producer.commit`、`acceptance_arm`（3/3 pass + matrix sha + 场景 verdict）、复算命令三条。
- DoD2：改动在 goal/GOAL-927 可达的 task 分支；gate 只做拒绝，不自动修复、不停止在飞。既有 driver tests 的 fixture 适配（补 `develop`/建立完整模型）已通过 ABI 在 `## Touches` 精确列出，未扩成 bypass seam（无跳过准入的开关）。
- DoD3：以上 required AC/DoD 均有上述真实通过证据；独立审计由 fan-in/审计方单独派发并重跑，本任务不自报其 PASS；不声称已合回 develop 或部署。

## ADR-007 dark-axis record（本轮）

- L_G archguard: cycles=0（scope `src`，sources `packages/quay/src`，scopeKey `1cfaf717`，worktree HEAD `b91e87186c35`，generatedAt `2026-12-24T13:08:35Z`；`archguard_detect_cycles` 返回空数组）。本任务只新增一条只读 policy 入口并让两个 driver import 它，未新增包边界或目录归属。

## Touches

- packages/quay/src/domain/execution-branch-policy.ts
- plugin/scripts/promotion-driver.ts
- plugin/scripts/worker-driver.ts
- plugin/test/helpers/worker-driver-harness.mjs
- plugin/test/worker-driver-fan-in-s02.test.mjs
- plugin/test/worker-driver-resident-s02.test.mjs
- plugin/test/worker-driver.test.mjs
- plugin/test/goal927-branch-admission.test.mjs (new)
- docs/evidence/goal927/admission.json (new)
- tasks/gap-driver-admission-rechecks-branch-model.md

## Blocker

**2026-12-24T14:24:42.216Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: scoped check: run_checker "checked-in-write-check" node --no-warnings --experimental-strip-types "/data/home/yale/work/quay-worktrees/gap-driver-admission-rechecks-branch-model/plugin/scripts/checked-in-write-check.ts" --changed --root "/data/home/yale/work/quay-worktrees/gap-driver-admission-rechecks-branch-model"
test-impl-census: checked 1264 test files · clean 1264 · impl-deleted 0
TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
  [排除-temporal] tasks/gap-unchecked-item-multiline-annotation.md:60 target=develop forward=develop - 多行 item，首行有 after-landing 短语（“落地后/合入 develop 后”），**全条无注解** ⇒ 仍 `hit`（fail-closed 不放松）。
test-isolation-check — 1264 glob file(s), 16 current violation(s) [fixed-path-write=7 shared-build-artifact-write=0 spawns-test-sh=4 process-exit-1=5 mkdtemp-no-cleanup=0 live-data-dir-write=0 shared-root-mkdtemp=0]
PASS: all 16 violation(s) are baselined in plugin/test-isolation-violations.txt; the list can only get SHORTER (no additions, no growth, no stale entries).
- run_id：wk-prod-anchor
