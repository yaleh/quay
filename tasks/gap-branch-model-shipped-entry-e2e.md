---
id: gap-branch-model-shipped-entry-e2e
title: 打包安装入口与真实隔离任务链独立验收
status: ready
labels:
  - gap
  - milestone-candidate
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
depends_on:
  - gap-init-success-requires-established-branch-model
  - gap-driver-admission-rechecks-branch-model
goal_ac: AC-1056
---
## Proposal

为 GOAL-927 提供交付面独立验收：源码测试绿不证明安装入口具备完整分支模型，也不证明真实任务 worktree、verification 与 fan-in 已运行。本任务用正式独立 build 的实际产物在干净隔离目录安装，穿过真实入口与任务链重算证据，不修改用户级插件、PATH 或生产服务，不把隔离验收冒称生产部署。

<!-- dedup-ref --> 历史 done 任务 gap-driver-activation-establish-doc-branch-invariant、gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config、gap-init-branch-model-runs-before-auto-commit-fresh-repo-needs-two-runs、gap-quay-init-no-doc-branch-bootstrap-leaves-main-checkout-on-develop 只覆盖其各自旧契约；本任务更强地要求实际安装产物、完整成功后置条件、常驻准入与真实任务链的可重算双证，不重复或重开旧任务。背景来自 2026-12-17 pitlane 两次 fan-in dirty-tree 失败与 off-baseline 成功对照，以及本轮第三方 unborn master/init 被误判 satisfied 的缺口。

粒度判断：无已有开放合并候选。parent 已实际运行的报告 /tmp/quay-branch-granularity-b37cdf6d.json 对全部七个 substantive paths 给出 evaluated:true、peers:[]、mentions:[]；本组按独立量具、产品判断、init、激活、常驻准入、交付验收分开，非按行数拆。本任务负责交付验收，不重新实现上游产品判据。

## Plan

1. 消费统一五臂量具与上游实现，新增 shipped-flow 组织真实交付流程。先执行正式独立 build 产物步骤并记录 code/source/build 身份，再在干净隔离目录从实际包安装；不能以源码符号链接安装代替打包产物。测试和量具只消费 prebuilt；缺包必须明确非绿，不在自动测试或 goal tick 内 build，不嵌套 build，不提交现有生成 dist 作为源码。
2. 从真实安装入口覆盖 unborn incomplete、授权首 commit 一次收敛、自定义分支名与有效配置 rerun；普通 init 的完整成功必须同时满足本地 refs/heads/develop resolve commit、primary checkout 是另一 committed 本地分支及既有关系规则。develop 为 landing role，author 只是名字默认而非协议。known-unestablished、unreadable、non-Git/not-applicable 独立分类，不以缺输入冒充成功。
3. 对真实安装入口跑 activation 与 resident admission 的拒绝/恢复矩阵，再至少运行一条真实任务链：任务 worktree 创建、实际 verification、实际 fan-in。landing 时 primary 保持 off-develop，预放的不冲突脏文件必须保留；独立 Git/进程/文件系统读数与正常 emitted records 双证对照，不伪造成功日志，不以被测对象自己的计数代替外部事实。
4. 将实际 code/build/run/scenario identity、producer/source 身份、输入矩阵与原始读数绑定进 shipped-entry.json/md。producer/build 身份须核对实际被测源码/产物的完整字节及实现提交的祖先关系，不要求随任务证据或状态提交变化的整个 HEAD 字面恒等，避免报告提交造成自指变红。工件路径可从另一隔离 root 解析，worktree 清理后仍可 replay 重算；shipped 臂读取本次实际安装和任务链记录重算，不在每个 goal tick 新建收费模型任务。stale/tamper/missing-scene 必须拒绝 pass，缺失资源显式 not-evaluated，不算验收完成。
5. 独立审计单独派发，由非实现者重新运行判据、重算关键 Git/产物/任务链事实，写 independent-audit.json；只阅读实现者 PASS 报告不算审计。可在 Goal 隔离分支完成，不要求先合回 develop 或外部上线。
6. 边界：所有实现先到 goal/GOAL-927；若 Goal active/branch:true 或对应 ref 不可核则停止，不 fallback develop。不自动合回 develop、不发布/部署、不操作生产或其他项目。不静默首 commit、不 git add -A、不 sweep unrelated staged/untracked/tracked material；不声称切分支隔离 index。不放松 fan-in clean-tree、不重设计 doc↔develop sync、不把 full suite 变成激活新前置。常驻复核只读，不自动切分支/commit/stash/清文件，不杀已准入、在飞或 fan-in。

## Acceptance Criteria

- [x] AC1 正式独立 build 与干净目录实际打包安装的记录可核：安装入口解析到本次 prebuilt 产物，source/code/build/run 身份一致，未改用户级插件、PATH 或生产服务；缺 prebuilt 的负控明确非绿且无自动或嵌套 build。
- [x] AC2 真实安装入口矩阵非空并覆盖 unborn incomplete、授权首 commit、自定义名字、有效配置 rerun、activation/runtime 拒绝与恢复；每格的 JSON/text/exit 与独立 Git 直接读数一致，未知或缺场景不得 pass。
- [x] AC3 至少一条实际 worktree→verification→fan-in 隔离任务链成功，正常 emitted records 与独立 Git/进程/文件系统事实对应；landing primary off-develop，不冲突脏文件字节仍保留，不造成功日志。
- [x] AC4 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped` exit 0，非空矩阵绑定本次安装、代码、构建、运行和场景身份；stale/tamper/missing 三类负控各给出具名非零拒绝，worktree 清理后仍能从保留载体 replay 重算。
- [x] AC5 `bash scripts/test.sh plugin/test/goal927-shipped-branch-model.test.mjs` exit 0；该测试仅消费 prebuilt，缺包不伪绿、不跑 build。独立单独派发审计重算关键证据并留下可复核结果，非实现者自报 PASS。

## Definition of Done

- [x] docs/evidence/goal927/shipped-entry.json 与 shipped-entry.md 保存实际安装入口、完整矩阵、任务链原始载体索引、独立事实与负控结果，路径在清理任务 worktree 后仍能解析并重算。
- [x] docs/evidence/goal927/independent-audit.json 由单独派发的非实现者审计产生，记录重新执行的命令、真实来源身份及复算差异，而非照抄实现者结论。
- [x] 代码、测试与证据在 goal/GOAL-927 可核，全部 required AC/DoD 有实测证据才可完成；不能用（待外部）逃避本任务可做的隔离验收。task done/merge 不等于 Goal AC passed，也不等于生产部署。

## 验收证据（本轮实测，2026-12-25）

全部读数取自 `docs/evidence/goal927/shipped-entry.json`（本轮真实执行生成，contentSha256 自封）；下列数字均可由该载体 replay 重算。

- **AC1 build/install**：真实 build 步骤 `bash packages/quay/scripts/build-dist.sh` → `packages/quay/dist/quay.js` sha256 `b5f99b98…63cc`（3,498,801 B）；native `69204ca1…`；`sync-vendor.sh --sync-dist` 后 vendored kernel 与 build 产物**逐字节相同**；`package.sh` 打包 `quay-0.40.0-dev.tgz`（34,145,794 B，sha256 `948db9ca…`）。干净目录 `npm install <tgz>` 后安装入口 `node_modules/.bin/quay -> ../quay/dist/quay.js`，安装产物 sha256 与 build **全等** `b5f99b98…`。`~/.claude/settings.json`、`~/.claude/plugins`、`PATH` 前后逐字节不变；未启动本工作区 driver 或任何生产服务。缺 prebuilt 负控：`--arm shipped` → exit 2、4 条 NOT-EVALUATED/missing-prebuilt，且该路径**未被自动创建**；build 后的 matrix/chain/acceptance 窗口内 `dist/quay.js` 的 sha256 **与 mtime** 都不变（`unchangedAfterBuild=true`、`mtimeUnchangedAfterBuild=true`），而 build 步骤自身的确重写了它（`rebuiltByBuildStage=true`）——不嵌套 build。
- **AC2 matrix**（安装入口驱动，8 格，均附独立 Git/进程读数）：`init-unborn-incomplete` exit1 / `postcondition.status=incomplete` / 独立谓词 `known-unestablished/no-commits` / HEAD 与 develop 均不可解析 / 脚手架保留；`init-authorized-first-commit` exit0 / 一次调用 1 commit / develop resolve / 主检出 off-develop / 独立谓词 satisfied；`init-custom-branch-name` 精确落在 `review/custom-7`；`init-valid-config-rerun` config 与 HEAD 字节不变、refs 不变；`activation-refusal` exit1 且 stderr 具名 `known-unestablished/missing-baseline`、无新进程、无 anchor/round 写入、refs/索引/工作树快照不变；`activation-recovery` 修好后 exit0、`driver status` alive=1、`stop` 后 alive=0 且无残留进程；`runtime-refusal` 输出 `branch-admission-refused`（`decision=refuse`）且 `.quay/` **零文件写入**、快照不变；`runtime-recovery` 输出 `round` + `branch_admission.decision=allow` 且 round 记录落盘。缺/未知场景不会 pass：matrix 要求 8 个具名行 + init/activation/runtime 三族齐全才算 pass。
- **AC3 真实任务链**（安装版 plugin dist 驱动）：`git worktree add` 建任务 worktree → `--verify-run` `exitCode=0`/`classification=green` → `--mechanical-fan-in` `outcome=landed`（landed `74da698b…`）。独立读数：`develop == landedSha`；主检出仍在 `author`（off develop，且不等于 landed 树）；任务 worktree 已被移除；`develop:tasks/<id>.md` status=`done`；预放的不冲突脏文件 `operator-notes.txt` sha `66e0c64e…` 前后相同。正常 emitted records：task-status 1 / verification-round 1 / gate-events 1 / fan-in-step 26 / validated-candidates 2，并与上述 Git 事实对照一致（不靠日志自证）。
- **AC4 acceptance/replay**：AC-1056 字面命令 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped` exit **0**（3/3 pass）；同一产物绑定跑（`GOAL927_PREBUILT_QUAY_JS=<安装入口>`）exit 0，report `build.artifact.sha256 == 安装产物 sha`，report sha `e893b50d…`，matrix `930dff36…`。`--check` 正控 exit 0；三类负控各具名非零：stale exit1 `stale-producer`、tamper exit1 `tamper-body`、missing exit1 `missing-scene`。`--replay --evidence docs/evidence/goal927/shipped-entry.json` exit 0（18/18；worktree 清理后仅靠保留载体重算）。
- **AC5 test/audit**：`bash scripts/test.sh plugin/test/goal927-shipped-branch-model.test.mjs` exit **0**（6/6：载体自封与身份链、矩阵谓词重算、任务链独立读数、内嵌 report 再校验、缺 prebuilt 不伪绿且不 build、replay）。独立审计 `docs/evidence/goal927/independent-audit.json` 的 `shippedEntry` 段由**单独派发的非实现者 fresh-context subagent** 产出（`implementerRead:false`）：它自行重跑 replay(18/18)、自行抽取 report 跑 `--check`/三负控、自行用 `expectedModelState` 重算 8 行谓词、用裸 git 重读任务链事实、并自行跑 AC-1056 字面 arm（exit 0），`discrepancies: []`、verdict `confirmed`；round-1 指出的 note 过度表述已修复并复验。

## ADR-007 dark-axis record（本轮）

- L_G 该轴仍暗,理由: 本轮只新增一个分析脚本（`scripts/analysis/goal927-shipped-flow.mjs`）与一个测试，二者只 import 既有叶子模块 `goal927-branch-model-fixtures.mjs` 与 node 内建，其余全部通过子进程驱动**已安装产物**；没有包边界或目录归属变化，而 archguard 对 `scripts/analysis`（`.mjs` 源集）分析后返回 `No query scopes were persisted`，取不到 cycles/god-package 的数值读数——不以文字冒称读数。

## Touches

- scripts/analysis/goal927-shipped-flow.mjs (new)
- plugin/test/goal927-shipped-branch-model.test.mjs (new)
- docs/evidence/goal927/shipped-entry.json (new)
- docs/evidence/goal927/shipped-entry.md (new)
- docs/evidence/goal927/independent-audit.json (new)
- tasks/gap-branch-model-shipped-entry-e2e.md

## Blocker

**2026-12-24T17:01:11.865Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: spawn-verify must exit non-zero from a subdirectory under the live config
- run_id：wk-prod-anchor
- session_id：8912a6a4-e14d-476e-99e8-6b1abd7dc6f6
