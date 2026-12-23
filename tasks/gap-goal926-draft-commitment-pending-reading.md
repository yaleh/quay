---
id: gap-goal926-draft-commitment-pending-reading
title: AC-1051 的判据在权威 store 上 exit 1：GOAL-926 六条 draft
  AC（AC-1033/1037/1038/1039/1040/1041）各有 DONE 的 goal_ac 载体却无任何
  commitment-pending 读数 ⇒ 在 goal-driver 轮末落
  .quay/goal-draft-commitment-reading.json 逐条枚举 pending（ac/goal/carriers +
  generatedAt/producer/evaluated），并用立案提交的 store 快照固定"六条仍 draft"的输入，使判据 exit 0
  且不因 pending 归零而真空变绿
status: ready
labels:
  - gap
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
  actorKind: mcp
goal_ac: AC-1051
---
**type:** proposal

## Proposal

**结论**：AC-1051 的判据今天在权威 store 上 exit 1 —— 六条 draft AC 各有一个 DONE 的 `goal_ac` 载体任务，却没有任何 commitment-pending 读数。判据自己已经会算 pending 集（active goal × draft AC ∩ 被 DONE 任务以顶层 `goal_ac` 指向），缺的只是那份**机制产出、且每轮随 store 刷新**的载体 `.quay/goal-draft-commitment-reading.json`。本任务就是在 `goal-driver` 的轮里落这个 pass，让「工作已落地、承诺从未发生」这件事有具名读数，而不是继续藏在 draft 状态里。

**本轮读数（2026-12-24，cwd=/data/home/yale/work/quay，逐字复跑 AC-1051 的 criterion）**：

```
UNMET: 6 draft AC(s) under an active goal already have a DONE goal_ac carrier but no commitment-pending reading exists under any judged root (/data/home/yale/work/quay): AC-1033/GOAL-926, AC-1037/GOAL-926, AC-1038/GOAL-926, AC-1039/GOAL-926, AC-1040/GOAL-926, AC-1041/GOAL-926
EXIT=1
```

**逐条载体（同一轮按顶层 `goal_ac` 汇总盘上 `tasks/*.md` 的 status）**：

| draft AC | DONE 载体任务 |
|---|---|
| AC-1033 | `gap-goal926-ac1033-claim-readiness-audit` |
| AC-1037 | `gap-goal926-ac1037-lease-renewal-liveness` |
| AC-1038 | `gap-goal926-ac1038-claim-settlement-recovery` |
| AC-1039 | `gap-goal926-ac1039-shadow-decision-observation` |
| AC-1040 | `gap-goal926-ac1040-multicheckout-validation-harness` |
| AC-1041 | `gap-goal926-ac1041-seven-family-expect`、`gap-goal926-ac1041-multicheckout-evidence-report` |

**机制（生产者与位置）**：

- 一个 pass（下称 `runDraftCommitmentReadingPass`，实现放在 `plugin/scripts/goal-driver.ts` 内；⛔ 不新建 `plugin/scripts/*.ts`，否则本任务会额外拖进 outline + capability-catalog + laydown 三条注册面，而那三个对象不是本任务要判的东西）在 `runGoalRound` 的**状态写入全部完成之后、轮记录落盘之前**执行。位置要求是"轮末"而不是"轮初"：I2/I3 与 pass 2 的关闭判定会在同一轮里改写 AC/任务状态，放在轮末才让读数与该轮结束后 criterion 立刻看到的 store 同刻（硬规则 2：按位置判定，不按注释判定）。
- 原子写（`writeJsonAtomic`，核 `packages/quay/src/kernel/write-json-atomic.ts`）；单份文件覆盖，⛔ 不追加、⛔ 不另留一份"最新"副本。
- 字段：`{ producer: "goal-driver:draft-commitment", generatedAt: <ISO>, evaluated: true|false, cause?: <string>, root, activeGoals: [...], commitmentPending: N, entries: [{ ac, goal, carriers: [<task id>...] }] }`。`producer` + `generatedAt` 让机制产出与手写一次性文件可区分（判据本身只能查 `generatedAt`，手写者也能写一个；这两个字段是给本任务的 AC 与审计用的，⛔ 不声称判据因此变强）。
- 集合口径（必须覆盖 criterion，不是与它各算一份）：`activeGoals` 取 `records`（`quay goal list`）与盘上 `goals/*.md` 的 **并集**，draft AC 同理两者取并；DONE 载体取 `readTaskFacts(dataRoot)`（其 status 来自 merge-target ref，`gap-task-store-read-authority-develop-ref`）与盘上 `tasks/*.md` 的 **并集**——任一读面为 `done` 即算。理由：criterion 读盘，driver 的 `readTaskFacts` 读 ref，两者在 ref 落后/任务尚未传播时真实分叉；读数必须是 criterion 集合的**超集**（多列可接受，漏项不行）。验收时用一次双向对比把 `missing` 与"多出条数"都打印出来。
- 诚实态（硬规则 3/3b）：`goals/` 或 `tasks/` 读不到 ⇒ `evaluated:false` + `cause`，**不落** `entries:[]`；评估过且确实零条 ⇒ `evaluated:true` + `entries:[]` + `commitmentPending:0`。两种"零"不同形。
- 不 spawn、不计 LLM、不翻任何状态：纯读数。被停机截断的轮不补写（上一次的 `generatedAt` 就是陈旧信号），⛔ 不用旧值冒充本轮。

**为什么快照臂是必须的**：判据在 `pending.length===0` 时**直接 exit 0**（连读数存在都不要求）。而 `goal-driver` 会自动激活 draft AC（`gap-goal-driver-auto-activates-draft-acs-interleaves-commits`），六条随时可能变 active ⇒ 只做 live 臂会让判据因为"没有主题"而真空变绿，说不清读数是真枚举过六条还是从未见过它们。所以 AC3 用**立案提交的 store 快照**（从 git 物化，⛔ 不是手写 fixture 内容）固定住"六条仍 draft"的输入，要求读数逐条含六条与它们的 DONE 载体。

**相邻任务与去重**：
<!-- dedup-ref -->
`grep -l '^goal_ac: AC-1051$' tasks/*.md` 立案前 0 命中，`grep -rl 'AC-1051' tasks/` 0 命中 ⇒ 无重复承接。相邻但对象不同：`gap-goal926-orphan-draft-ac-owners`（done；AC-1047 的镜像臂——draft AC 点名的载体**缺席**且无 todo/ready 承接，交付物是为六条各立一个承接任务）覆盖"缺席且无人承接"，本条覆盖"载体已 DONE 而 AC 仍未承诺"，两者集合互补、产物不同（那条造执行任务，本条造读数），故分立案。`gap-goal926-draft-ac-set-invisible-to-sufficiency-judge` 已 superseded，其 option (b) 由 `gap-goal926-carrier-batch-base-three` 与 `gap-goal926-ac1041-seven-family-expect` 承接，与本任务无交集。合并候选检查：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches plugin/scripts/goal-driver.ts --touches plugin/test/goal-driver-draft-commitment-reading.test.mjs --json` ⇒ `peers: []`、`mentions: []`（`goal-driver.ts` 已落地 97 条任务，此刻无一条在 todo/ready）⇒ **separate**，不合并。

**边界**：⛔ 不改任何 AC/GOAL 记录（不激活六条、不改任何 criterion/expect）；⛔ 不改 GOAL-926 正文；⛔ 不新增 AC；⛔ 不让读数变成"自动激活"的执行者——它只让未承诺可见。

## AC

- [ ] AC1｜生产者存在、被轮调用、且是纯读数：① 直接调用导出的 pass（传 hermetic root 的 goal records + 任务输入）⇒ 写出 `.quay/goal-draft-commitment-reading.json`，`generatedAt` 可被 `Date.parse`、`producer` 非空、`evaluated:true`、`entries` 为数组；调用期间注入的 spawn/exec 计数器不变（0 次）。② 用 `runGoalRound` 的既有测试缝（`listGoalRecordsFn` / `gateCriterionFn`）在同一 hermetic root 跑一轮 ⇒ 同一文件出现且 `generatedAt` 不早于该轮开始。③ 贴调用点的"位置"读数：`grep -n 'runDraftCommitmentReadingPass' plugin/scripts/goal-driver.ts` 的调用行号落在 `export async function runGoalRound(` 行号之后、该函数 `return` 构造轮结果之前（贴三个行号）。⛔ 只 grep 到函数名、没有"跑一轮就落盘"不算。
- [ ] AC2｜快照臂（六条逐条入列，固定住"仍 draft"的输入）：取 `F=$(git log -1 --format=%H -- tasks/gap-goal926-draft-commitment-pending-reading.md)`，把该提交的 `goals/*.md` 与 `tasks/*.md` 物化到临时根（`git archive` 或逐个 `git show "$F:<path>"`，⛔ 不手写 fixture 内容），对该根跑生产者 ⇒ 读数 `entries[].ac` 的集合 ⊇ `{AC-1033, AC-1037, AC-1038, AC-1039, AC-1040, AC-1041}`，每条 `goal === "GOAL-926"`、`carriers` 非空且含该 AC 的 DONE 载体（AC-1041 至少含 `gap-goal926-ac1041-seven-family-expect`），且该根不读 ref（`readTaskFacts` 走盘）时读数与走 ref 的读数在这六条上一致。逐条贴 `ac -> carriers` 输出与 `generatedAt`。
- [ ] AC3｜live 臂（权威 store，criterion exit 0 且可归因）：在权威 store 上真跑一轮（`node --experimental-strip-types plugin/scripts/goal-driver.ts --once`，或常驻轮），随即从 `node packages/quay/bin/quay.js goal list --json` 取 AC-1051 的 `criterion` 原文写成临时脚本并用 `bash` 执行 ⇒ `EXIT=0`，stdout JSON 含 `commitmentPending` 与 `reading`。断言 `reading` 指向并解析出 `.quay/goal-draft-commitment-reading.json`、其 `generatedAt` 落在该轮开始之后。若该轮结束时六条仍 draft ⇒ `commitmentPending === 6` 且 `entries` 覆盖六条；若已被激活 ⇒ 如实记录 `commitmentPending === 0` 并以 AC2 为六条枚举的证据（⛔ 不把"主题归零"当本任务的成功）。贴 criterion stdout 全文、exit 码，以及用 criterion 同一读法独立算出的 pending 数与读数 `commitmentPending` 的对比（两数必须相等，或多出条数被逐条点名）。
- [ ] AC4｜每轮刷新、且与 live store 同步（不是一次性文件）：同一 root 连续写两次 ⇒ 目录里仍只有一份 `goal-draft-commitment-reading.json`（无第二份 "latest" 副本），第二次 `generatedAt` 严格大于第一次；在 hermetic root 上把一条 pending AC 的 `status: draft` 改成 `active` 后重跑 ⇒ 该条从 `entries` 消失、其余仍在，改回后重新出现。贴三次读数的 `generatedAt` 与 `entries[].ac`。
- [ ] AC5｜负控制五臂（同一测试文件内真实跑）：① draft AC 只有 todo/ready 载体 ⇒ 不入列；② achieved（或 active）AC 即使有 DONE 载体 ⇒ 不入列；③ 非 active goal 名下的 draft AC（有 DONE 载体）⇒ 不入列；④ 零 pending ⇒ 文件仍写、`evaluated:true`、`entries:[]`、`commitmentPending:0`；⑤ `goals/` 或 `tasks/` 不可读 ⇒ `evaluated:false` + `cause` 且**不存在** `entries` 键（用 `Object.hasOwn(read,'entries')` 判定，⛔ 不是看长度）。五臂逐条贴断言与 exit 0。
- [ ] AC6｜反作弊臂（证明 criterion 消费的确实是这份文件、且对条目敏感）：在 AC2 的 hermetic 快照 root 上：① 把读数换成去掉 `generatedAt` 的版本 ⇒ 逐字复跑 criterion `EXIT=1` 且 stderr 含 `generatedAt`；② 把 `entries` 删掉 AC-1039 一条 ⇒ `EXIT=1` 且 stderr 逐字点名 `AC-1039`；③ 恢复原读数 ⇒ `EXIT=0`。三次 exit 码与 stderr 原样贴出（⛔ 不在权威 store 上做这三次替换，或做后恢复并记录）。
- [ ] AC7｜测试在套件入口下有读数：`node --experimental-strip-types --test plugin/test/goal-driver-draft-commitment-reading.test.mjs` exit 0（贴通过数）；并尝试 `scripts/test.sh plugin/test/goal-driver-draft-commitment-reading.test.mjs`——exit 0 则贴输出尾行，若因 `PREBUILT_DIST_MISSING`（exit 3，本 worktree 无预构建 dist）无法跑，如实记录该 exit 码与提示原文，⛔ 不伪装成 suite 绿，并把 fan-in 的全量 suite 作为最终验证面写明。

## DoD

- 生产者已落在 `goal-driver` 的轮里并在**权威 store** 产出读数：`.quay/goal-draft-commitment-reading.json` 的 `generatedAt` 落在一次真实轮（`--once` 或常驻轮）之内、`producer` 为机制标识、`evaluated:true`——⛔ 不是一次手跑脚本留下的文件，⛔ 不是 fixture 里写出的副本充当生产读数。
- AC2（立案提交的六条快照）与 AC3（live criterion exit 0）**两臂都有读数**：要么 live `commitmentPending=6` 且 entries 覆盖六条，要么 live 归零而快照臂证明六条仍被正确枚举——⛔ 不接受"判据因 pending 归零而绿"作为唯一证据（判据在 `pending.length===0` 时 vacuously exit 0，这正是本任务要防的空转）。
- 诚实态可演示：AC5 的 ④/⑤ 两臂在真实跑中区分"查过且为零"与"没查成"；AC6 证明 criterion 确实消费这份文件并对条目敏感。
- 改动面只有 `plugin/scripts/goal-driver.ts`、新测试文件 `plugin/test/goal-driver-draft-commitment-reading.test.mjs`、本任务文件；⛔ 无 `goals/` 改动、⛔ 无新 `plugin/scripts/*.ts`（不留 catalog/outline/laydown 注册面）、⛔ 无新依赖、⛔ 不改任何 AC/GOAL 状态或 criterion。
- scoped 检查与 AC7 的测试读数齐；该轴仍暗：本任务只新增一个读数 pass + 测试，不新增/移动生产模块或依赖边，`L_D`/`L_G` 无位移可测，不以覆盖率替代这条说明。

## Touches

- plugin/scripts/goal-driver.ts
- plugin/test/goal-driver-draft-commitment-reading.test.mjs (new)
- tasks/gap-goal926-draft-commitment-pending-reading.md
