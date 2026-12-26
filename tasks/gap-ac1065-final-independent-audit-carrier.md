---
id: gap-ac1065-final-independent-audit-carrier
title: GOAL-927 终局独立审计载体（AC-1065）：由晚于实现、独立派发的审计者重读真实主检出与真实隔离任务落地，并实测拒绝陈旧与夹具链载体
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
goal_ac: AC-1065
---
**type:** proposal

## Proposal

AC-1065 的判据今天在本仓**实跑为红**，载体字段缺失且陈旧。实测（2026-12-26）：从 `quay goal get AC-1065 --json` 取 `criterion` 原文，在 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`（goal 判据 worktree，detached at `2f071f817d52c066badee21e7d7b35bf370322ac` = `goal/GOAL-927`）执行 ⇒ exit 1，`UNMET: 18 final-audit requirement(s) not met: missing-field:auditedTip | missing-field:auditedPaths | missing-field:implementer.tasks | missing-field:primaryCheckout.path | missing-field:primaryCheckout.branch | missing-field:primaryCheckout.dirtyFiles | missing-field:isolatedTask.id | missing-field:isolatedTask.worktreePath | missing-field:isolatedTask.landingCommit | missing-field:conclusion.verdict | missing-audited-paths | no-dirty-file-preserved | missing-implementer-tasks | unrelated-audited-tip:undefined | primary-not-main-worktree:undefined!=/data/home/yale/work/quay | primary-detached-or-unreadable:undefined | primary-status-unreadable:undefined | fixture-isolated-task:undefined`。

**判据的 cwd 是 goal 判据 worktree，不是主检出**：branch-mode goal 的 AC 判据由 `plugin/scripts/goal-driver.ts` 每轮 pass 1 之前用 detached worktree 承载，派生规则在 `packages/quay/src/core/goal-store-criterion-address.ts:100` 的 `resolveCriterionRoot`（`goal.branch===true` 且 `goal/<id>` 存在 ⇒ `goalCriterionWorktreeDir(mainRoot,id)`）。⛔ 载体只有提交到 `goal/GOAL-927` 才被判据看见；也正因此 `auditedTip` 与 `isolatedTask.landingCommit` 必须是**该树 HEAD 的祖先**，`auditedPaths[*]` 必须在**该树**里用 `git log -1 -- <path>` 取得到。

**现存载体不能复用**：`docs/evidence/goal927/independent-audit.json`（goal 分支上 33,084 字节）顶层键只有 `schema, auditor, generatedAt, worktree, head, commands, selfTest, invariantArm, baselineCheck, independentControls, provenance, discrepancies, conclusion, shippedEntry` —— 没有 `auditedTip` / `auditedPaths` / `implementer` / `primaryCheckout` / `isolatedTask` / `conclusion.verdict`。其 `generatedAt=2026-12-24T08:45:49.384Z`（=16:45:49+08:00）**早于**它应审计的实现提交（goal 分支实测 `%cI`）：`packages/quay/src/core/branch-model.ts` 17:52:07、`packages/quay/src/init.ts` 20:10:08、`packages/quay/src/domain/execution-branch-policy.ts` 21:06:54、`scripts/analysis/goal927-branch-model-acceptance.mjs` 2026-12-25T06:30:18；它记录的主检出是 `/tmp/goal927-shipped-run/chain/repo` 这条夹具链。⛔ 在旧 JSON 上补键冒充「新的独立审计」、或只改 `generatedAt`，都不满足「晚于实现 + 独立派发 + 读真实对象」。

**本任务做什么**：新增 `scripts/analysis/goal927-independent-audit-verify.mjs`（判据原文只从 goal store 读，⛔ 不手抄一份），做两件事：①`--arm status|pass` 把 AC-1065 的 `criterion` 原文写到仓外临时文件、在本 worktree 跑一次，输出 exit code 与首行；②`--arm stale-binding|pre-implementation|fixture-primary|fixture-isolated` 在 `quay-worktrees/ac1065-negative-control`（`git worktree add --detach` 建、跑完 `worktree remove --force` 删）上复制载体并只改一个字段，期望判据 exit 1 且报出**同名**失败码 —— 即「夹具链与陈旧审计不得通过」的实测负控。载体本身由**独立派发的 fresh-context 审计者**重读 Git 事实后写出：`auditor.implementerRead=false`，`auditor.dispatchedBy` 不在 `implementer.tasks` 内（`implementer.tasks` = 真实实现该分支模型的 T0–T5 任务 id），provenance 日志逐条记下它实际执行的命令与 exit —— ⛔ 不写不能复现的字段，⛔ 不编造派发者身份。

**审计者必须重读的量（本任务 2026-12-26 测量，落地时重测，⛔ 不得照抄）**：真实主检出 = `git worktree list --porcelain` 首条 `/data/home/yale/work/quay`，live 分支 `author`（⛔ 不是 develop）；主检出 104 条 `status --porcelain` 条目（绝大多数是 `.quay/**` 未跟踪证据）。可作为 `isolatedTask` 的真实隔离任务（HEAD 已是 `goal/GOAL-927` HEAD 的祖先）：`gap-goal920-latest-promotion-model-citation-gate` @`bac0a367b`、`gap-build-dist-missing-gomemlimit-unbounded-esbuild-service` @`72fe5a270`、`gap-host-release-and-user-scope-install` @`6620133f4`、`gap-suite-esbuild-lock-contention-and-closure-reuse` @`7ff0037bb`；GOAL-927 自己的 T5 落地 `gap-branch-model-shipped-entry-e2e` @`a4217def3`（其 worktree 在 fan-in 后已退役）。⛔ 主检出由常驻 driver 持续写（本任务两次读数之间 HEAD 从 `0bdfce598` 走到 `2719ee55c`）⇒ 审计只断言「它自己的动作没有写入」，不要求 HEAD 前后相同；`dirtyFiles` 只许记**仍长期在盘**的未跟踪条目，且必须逐字取 `status --porcelain` 行去掉前 3 字节后的字符串（未跟踪目录带尾斜杠）。

<!-- dedup-ref --> 去重：`goal_ac: AC-1065` 在本 store 无任何承接（`grep -rl '^goal_ac: *AC-1065' tasks/*.md` 零命中）；`gap-goal927-exit-condition3-final-independent-audit-uncovered` 是提出本 AC 的提案且已 superseded；`gap-goal927-branch-model-acceptance-carrier` 只负责量具与逐条激活（其 AC3），不产出本载体。

## AC

- [x] AC1｜载体结构齐备：用 `node -e` 从 `docs/evidence/goal927/independent-audit.json` 读 16 个字段（`generatedAt` / `auditedTip` / `auditedPaths` / `auditor.mode` / `auditor.dispatchedBy` / `auditor.implementerRead` / `implementer.tasks` / `primaryCheckout.path` / `primaryCheckout.branch` / `primaryCheckout.dirtyFiles` / `isolatedTask.id` / `isolatedTask.worktreePath` / `isolatedTask.landingCommit` / `commands` / `discrepancies` / `conclusion.verdict`），全部非 `undefined`/`null`/空串；`commands` ≥3 且每条 `cmd` 非空、`exit` 为整数；`discrepancies` 为 `[]`。粘出该读数与 `auditedPaths.length`。
- [x] AC2｜晚于实现且逐条对得上：对 `auditedPaths` 每条跑 `git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 log -1 --format='%H %cI' -- <path>`，其 `%H` 等于载体记录值、其 `%cI` 不晚于 `generatedAt`；至少覆盖 `packages/quay/src/core/branch-model.ts`、`packages/quay/src/domain/execution-branch-policy.ts`、`packages/quay/src/init.ts`、`scripts/analysis/goal927-branch-model-acceptance.mjs`。粘出四条读数与载体对应值。
- [x] AC3｜真实主检出、非夹具链：`realpath(primaryCheckout.path)` == `git worktree list --porcelain` 首条 worktree 的 realpath（实测 `/data/home/yale/work/quay`），其 live `git -C <path> symbolic-ref --short HEAD` == `author`（⛔ 不是 `develop`）且 == 载体 `primaryCheckout.branch`；`dirtyFiles` 非空且逐条命中 `git --no-optional-locks -c core.quotePath=false -C <path> status --porcelain` 去前 3 字节后的实时条目。粘出三组命令读数。
- [x] AC4｜真实隔离任务落地：`isolatedTask.worktreePath` 匹配 `quay-worktrees/` 且该目录在盘上存在；`git -C /data/home/yale/work/quay-worktrees/goal-GOAL-927 cat-file -e tasks/<id>.md` 成立；`<landingCommit>` 满足 `git cat-file -e <c>^{commit}` 且在 goal 判据 worktree 内 `git merge-base --is-ancestor <c> HEAD` exit 0；`git log -1 --format='%H %s' <c>` 表明它是一次真实任务落地。粘出四条读数。
- [x] AC5｜判据本体现在绿：`node scripts/analysis/goal927-independent-audit-verify.mjs --arm pass`（判据原文取自 `quay goal get AC-1065 --json`，⛔ 不手抄）在本 worktree 跑出 exit 0；粘整行 stdout（含 `verdict`）与 exit code。跑前先确认本 worktree 从 `goal/GOAL-927` 派生（`git merge-base --is-ancestor <auditedTip> HEAD` exit 0）。
- [x] AC6｜陈旧/夹具红臂实测：`--arm stale-binding`、`--arm pre-implementation`、`--arm fixture-primary`、`--arm fixture-isolated` 各跑一次，期望 exit 1 且 stderr 首行分别含 `stale-audit-binding` / `pre-implementation-audit` / `primary-not-main-worktree` / `fixture-isolated-task`；粘四条 exit code 与首行。（这才是「夹具链与陈旧审计不得通过」的实测，⛔ 不以「判据里写了这条检查」代替。）
- [x] AC7｜只读与未越界：`--arm pass` 前后各记一次主检出 `git --no-optional-locks status --porcelain | wc -l` 与 `git rev-parse HEAD`；本任务不得在仓库内新增未声明条目、不得改 ref 或 index；`git status --porcelain` 的新增条目只含本任务 `## Touches` 的路径。粘两次读数并说明差异归因。

## DoD

真实落地 = 载体在 `goal/GOAL-927` 上可读出新 `generatedAt`（⛔ 不是 `2026-12-24T08:45:49.384Z`）与完整字段，且 AC-1065 的判据原文在那个判据 worktree 里 exit 0；四条负控按名红；provenance 日志里每条命令都能重跑出同样 exit。⛔ 不以「任务 done」「分支已合并」「旧 JSON 补键」「fixture 绿」冒充独立审计；⛔ 不写不能复现的字段（每个值都要有 provenance 命令支撑）。

- 该轴仍暗,理由:本任务仅新增分析验证脚本、单元测试与证据载体，无产品代码或依赖边界变化，L_D/L_G 不变

## Touches

- scripts/analysis/goal927-independent-audit-verify.mjs (new)
- plugin/test/goal927-independent-audit-verify.test.mjs (new)
- docs/evidence/goal927/independent-audit.json
- docs/evidence/goal927/independent-audit.provenance/audit-commands.log (new)
- docs/evidence/goal927/independent-audit.provenance/negative-controls.log (new)
- tasks/gap-ac1065-final-independent-audit-carrier.md
