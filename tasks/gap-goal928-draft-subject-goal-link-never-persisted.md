---
id: gap-goal928-draft-subject-goal-link-never-persisted
title: "AC-1077 红在 GOAL-928：draft GOAL 的 `subjectGoal: GOAL-920` 从未落盘（同批 919/922
  都有）⇒ 机制读侧只能读成 absent；经 goal-store ABI 在 `goal/GOAL-926`（判据真实求值根）与规范 store
  两处补链，并证明 AC-1020 的 handler 由 absent 转 parked"
status: done
labels:
  - gap
  - goal-mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1077
---
**type:** proposal

## Proposal

**结论**：AC-1077 今天红（`exit 1`，逐字点名 GOAL-928），根因是**数据缺失**而不是机制缺失——draft `GOAL-928` 的 frontmatter 只有 `id/title/status/kind/origin`，没有 `subjectGoal`；同一批 draft 里 GOAL-919（第 12 行）与 GOAL-922（第 38 行）都带 `subjectGoal: GOAL-918`，所以判据对它们通过。写面与读面都已存在且已被测试覆盖：

- 写面：`packages/quay/src/core/goal-store.ts` 的 `--subject-goal GOAL-NNN`（`GoalFrontmatter.subjectGoal`，`assertValidSubjectGoal` 校验形状与「只允许 GOAL 记录」）；meta-driver 自己的立案路径也传这个 flag（`plugin/scripts/meta-driver.ts:3174`）。
- 读面：`plugin/scripts/meta-goal-outcome-disposition.ts::draftGoalPendingAdjudications` 的**路径②**——`status: draft` 且自带 frontmatter `subjectGoal` 的 GOAL 记录（载体轮转后仍成立的那条）。
- 已有测试：`plugin/test/meta-driver-pending-adjudication-durable-link.test.mjs`（真 goal-store CLI 写 `--subject-goal` ⇒ YAML 往返后读数点名该 draft）。

⇒ 本任务 = 用 ABI 把这条链补上，落在**判据真正求值的那棵树**上，并证明机制读侧由此把 AC-1020 从 `absent` 升级成 `parked`。⛔ 不新建机制、⛔ 不改判据、⛔ 不裁定 GOAL-928 的选项。

### 1. 判据读数（本回合实跑，逐字）

`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1077 --dry-run --json`（2026-12-27T12:42:10.031Z）：

```
"verdict": "fail", "cause": null, "capabilityBypass": null,
"reason": "acceptance failed (exit 1) — UNMET: 1 of 3 draft GOAL(s) deciding an ACTIVE goal carry no
           durable subjectGoal link, so the handler axis cannot report them as parked and the same
           escalation is filed again: GOAL-928 (title names GOAL-920) carries no subjectGoal",
"event": { "timestamp": "2026-12-27T12:42:10.031Z",
           "payload": { "durationMs": 37.28,
                        "evaluationRoot": "/data/home/yale/work/quay-worktrees/goal-GOAL-926",
                        "treeSha": "2198357d6a0473eaa762fda5dbdbc8bb23768d70" } }
```

`cause: null` ⇒ 真违规（不是未评估）；`1 of 3` ⇒ 另有两条 draft 被判过并通过。

### 2. store 侧读数（枚举，不是抽样）

- `goals/GOAL-928-goal-920-的冷启动-多-workspace-退出证据以真实项目根为准-还是以夹具协议证据为准.md`：frontmatter 键 = `id/title/status/kind/origin`；`grep -c '^subjectGoal:'` = **0**；`status: draft`。
- `goals/GOAL-919-*.md:12` = `subjectGoal: GOAL-918`；`goals/GOAL-922-*.md:38` = `subjectGoal: GOAL-918` ⇒ 同形记录**能**带这条链，缺的只是 GOAL-928 那一次写入。
- GOAL-920 **active**（判据的 `named` 过滤才把 GOAL-928 判进来；不是「GOAL-920 已不 active」那种假红）。
- 创建提交：`e94e0b42b 2026-12-27 17:33:02 +0800 goals: GOAL-928 create by cli:885031` —— 一次不带 `--subject-goal` 的 CLI 创建；此后 `goals/GOAL-928-*.md` 只有这一个 commit（⇒ 后续无人补过）。

### 3. 为什么「写进主检出」不够：AC-1077 的求值根是 goal 分支的**判据 worktree**

- `goals/GOAL-926-*.md` 的 frontmatter 是 `branch: true` ⇒ goal-store 的 gate 段（§5 B1 注释）对 branch-mode goal 的 AC 用 `criterionCwdFor(...)` 把判据放到 `goal/<id>` 的判据 worktree 上跑；上面 `payload.evaluationRoot` 正是 `/home/yale/work/quay-worktrees/goal-GOAL-926`。
- 那棵树由 `plugin/scripts/goal-driver.ts::syncGoalCriterionWorktrees` / `ensureGoalCriterionWorktree` 管理：建树用 `git worktree add --detach <goal/GOAL-926 tip>`，刷新用 `checkout --detach --force <tip>`，脚本注释写明「判据 worktree 是一次性的求值面（§4.10：预览内的写操作随刷新丢弃）」。⇒ **直接手改 `.../goal-GOAL-926/goals/GOAL-928*.md` 既不持久，也不合法**；持久性要求 commit 落在 `refs/heads/goal/GOAL-926` 上。
- 本回合 refs：`develop=5c7d31b9a`、`author=6da64ee69`、`goal/GOAL-926=c48ec69be`；`develop..goal/GOAL-926` = **206**、`goal/GOAL-926..develop` = **36**、`author..goal/GOAL-926` = 206、`goal/GOAL-926..author` = 37。判据 worktree 当前 HEAD = `c48ec69` = goal tip（`state: current`）。⇒ 两个写面（goal 分支 / 规范 store）都需要，但它们不是两个机制：同一条 `goal write` ABI，只换 `--root`。

### 4. 机制读侧（这条链为什么值得补）

`draftGoalPendingAdjudications(records, routedDecisions)` 的两条取证路径：① 已路由决策条目的 `subjectGoal`；② **draft GOAL 记录自带的 `subjectGoal`**（载体轮转后仍成立的那条路）。GOAL-928 缺字段 ⇒ 路径②对它不命中 ⇒ `meta-driver.ts::pendingAdjudicationsForCriteria` 给不出 AC-1020 的待裁项 ⇒ AC-1020 的 handler 停在 `{kind:"none", state:"absent"}`（=「没人管」）而不是 `parked` + `carrier {draftGoalId, subjectGoal}`，probe 每轮把同一条建议再提一遍（`repeatCount` 已到 4~5）。这正是 AC-1077 标题所指的「handler axis reads its target as parked instead of absent」。

### 5. 边界（不重复、不越权）

<!-- dedup-ref -->
`gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs`（ready）按人 2026-12-27 裁定 (a') 把 AC-1077 等 8 条通用机制判据改挂到「goal 机制」Goal 并改 GOAL-926 `## 范围` 文本；它不写 `goals/GOAL-928-*.md` 的任何字段，Touches 里也没有该文件。本任务不改任何 AC 的 `goal:` 归属、不改 GOAL-926 的范围/退出条件 ⇒ 两者是不同机制、不同文件，**不合并**。⚠️ 若那条先落地，AC-1077 的求值根可能不再是 `goal/GOAL-926` 的判据 worktree：本任务取证一律以**当次** `goal gate AC-1077 --dry-run --json` 报出的 `evaluationRoot` 为准，⛔ 不硬编码路径。
⛔ 不裁定 GOAL-928 的问题（补声明 ≥2 真实项目根 vs 重定 AC-1020 范围）——那是人的决定，本任务只补链接字段、`status` 保持 `draft`。
⛔ 不改 `criterion`/`expect`/阈值；⛔ 不用 `--force` / `--allow-side-effects`；⛔ 不手改 `goals/*.md`、不手改判据 worktree。
granularity 读数：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches goals/GOAL-928-…md --json` ⇒ `peers: []`、`mentions: []`、`nLanded: 0` ⇒ **separate（none found）**。

## Plan

1. **先取基线读数**（写之前，一条不省）：
   - `quay goal gate AC-1077 --dry-run --json` → 记 `reason`（应逐字点名 GOAL-928）、`payload.evaluationRoot`、`payload.treeSha`、`timestamp`；
   - `git rev-parse develop author goal/GOAL-926`，以及 `git -C <evaluationRoot> rev-parse HEAD`；
   - `git show {author,develop,goal/GOAL-926}:goals/GOAL-928-*.md | grep -c '^subjectGoal:'` 三处（预期三个 0）。
2. **在 goal 分支上做持久写入**（这是判据求值的那条线）：为本任务建一个**命名**临时 worktree 检出 `goal/GOAL-926`（`git worktree add /home/yale/work/quay-worktrees/<task-id>-goalbranch goal/GOAL-926`），在该 root 上经 **goal-store ABI** 写：
   `node --experimental-strip-types packages/quay/bin/quay.ts goal write GOAL-928 --subject-goal GOAL-920 --actor worker:<task-id> --reason "<一句：draft GOAL-928 decides GOAL-920's AC-1020; the durable link was never persisted at creation>" --root <goal-branch worktree>`
   读回：`exit 0`、commit subject 形如 `goals: GOAL-928 field:subjectGoal by cli:<pid>`、`git rev-parse goal/GOAL-926` 前进一格、`git show goal/GOAL-926:goals/GOAL-928-*.md | grep '^subjectGoal:'` = `GOAL-920`、`status` 仍 `draft`。完成后 `git worktree remove <path>`（⛔ 不删/不移动分支，⛔ 不 `reset` 回去）。
   ⛔ 不把写入直接做在 `.../goal-GOAL-926` 判据 worktree 里（下一次 `checkout --detach --force` 会丢弃）。
3. **在规范 store 上做同一次写入**：同一条命令、`--root /data/home/yale/work/quay`（落在主检出分支 `author`，由既有 doc→develop 同步推进；读完 `git show author:…` 再等 `git show develop:…`，⛔ 不自己去 develop 提交）。两次写入语义零差异，只报 root 与 commit 两个读数。
4. **让判据在它自己的求值根上重读**：读 `.quay/goal-round.jsonl` 末行的 `criterionWorktrees` 载荷，等 goal driver 下一轮把该树刷到新 `goal/GOAL-926` tip（`state: refreshed|current`，且 `git -C <evaluationRoot> rev-parse HEAD` == 新 tip）。仅当该轮长时间不来时，在确认**无 goal 轮在飞**（末行 `ts` 与活进程）后，按 driver 的同一条命令 `git -C <evaluationRoot> checkout --detach --force <new tip>` 手动镜像一次刷新——并在证据里写明是哪一种（⛔ 不把「手动镜像」说成「driver 刷的」）。
5. **负控制**（三次读数，缺一不可）：
   - (a) **错臂**：临时目录 `cp -a goals/ fixture/goals`，把 GOAL-928 的 `subjectGoal` 改成 `GOAL-918`（形状合格、但不等同标题点名的 active goal），在该 fixture 里跑同一条 criterion ⇒ `exit 1` 且 reason 含 `subjectGoal=GOAL-918 matches none of the active goals its title names (GOAL-920)`；
   - (b) **未评估臂**：另一份 fixture 里删掉点名 active goal 的那三条 draft（GOAL-919/922/928）⇒ `exit 3` 且 stderr 含 `NOT-EVALUATED`；
   - (c) **未改判据**：`goals/AC-1077-*.md` 的 `criterion`+`expect` 两字段前后 sha256 相等、`git diff` 为空；`goal gate` 读数 `capabilityBypass: null`。
6. **机制读侧两臂取证**：用 store 的**真实**记录集（`quay goal list --json`，⛔ 不手搓记录）直调 `draftGoalPendingAdjudications(records, routed)`：写后 GOAL-920 应得到 `subjectGoal: GOAL-920` 的待裁项（`draftGoalId: GOAL-928`），写前（同一记录集取自写前 commit）对它无条目。`routed` 用当轮决策通道的真实读数；读不出就传 `null` **并明说这只走了路径②**（该函数的文档明确：`null` 下「没有条目」不等于「查过没有待裁」）。

## Acceptance Criteria

- [x] AC1｜三处 ref 均带链接（读数时刻 `2026-12-27T13:51:03Z`）：`goal/GOAL-926 = d211ca72f`、`author = 18a7a985b`、`develop = 962508a7f`；三处 `git show <ref>:goals/GOAL-928-…md | grep -E '^(subjectGoal|status):'` 逐字为 `status: draft` + `subjectGoal: GOAL-920`（⛔ 状态未翻）。
  写面一（判据求值那条线）：命名临时 worktree `/data/home/yale/work/quay-worktrees/gap-goal928-goalbranch`（检出 `goal/GOAL-926`，写前 tip `c48ec69be`）上跑 `node --experimental-strip-types packages/quay/bin/quay.ts goal write GOAL-928 --subject-goal GOAL-920 --actor worker:gap-goal928-draft-subject-goal-link-never-persisted --reason "draft GOAL-928 decides GOAL-920's AC-1020; the durable subjectGoal link was never persisted at creation" --root /data/home/yale/work/quay-worktrees/gap-goal928-goalbranch` ⇒ `exit 0`、提交 `d211ca72f goals: GOAL-928 field:subjectGoal by cli:1678142`、`goal/GOAL-926` `c48ec69be → d211ca72f`；写后 `git worktree remove`（分支未删、未移动）。
  写面二（规范 store）：同一命令 `--root /data/home/yale/work/quay` ⇒ `exit 0`、提交 `f5d207251 goals: GOAL-928 field:subjectGoal by cli:1698724`、`author` `23be51482 → f5d207251`；此后既有 doc→develop 同步把同一内容带到 `develop`（本任务未自行向 develop 提交）。
  ⚠️ 观测（不属本任务的机制改动）：以符号链接拼法 `/home/yale/...` 作 `--root` 时 CLI 报 `goal-store: commit of "GOAL-928" failed — the file was written to disk but is not on any branch's history`；trace 显示 `--show-toplevel` 回真实路径 `/data/home/yale/...` 而 `--root` 是 `/home/yale/...` 拼法 ⇒ `path.relative` 拼出仓外路径 ⇒ `git add`/`commit` 均 `fatal: … is outside repository`（exit 128）。改用同一目录的真实拼法后成功。
- [x] AC2｜`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1077 --json` ⇒ `"verdict": "pass"`、`"reason": "acceptance passed (exit 0)"`、`"cause": null`、`"timestamp": "2026-12-27T13:46:14.203Z"`、`payload.evaluationRoot = "/data/home/yale/work/quay-worktrees/goal-GOAL-926"`、`payload.treeSha = "4a59e0eb6ed6d9c3d54a13e2ea65acc455512a92"`（= 该树 `HEAD^{tree}` = `goal/GOAL-926^{tree}`）。
  判据自身 stdout（在该 evaluationRoot 上直接跑同一条 criterion，`exit 0`）逐字：`{"activeGoals":["GOAL-918","GOAL-920","GOAL-926","GOAL-927","GOAL-929"],"draftsJudged":["GOAL-919","GOAL-922","GOAL-928"]}`（三条 draft 全被判过，⛔ 非「没有可判对象」的假绿）。
  写前基线（同一命令 `--dry-run`，`2026-12-27T13:39:43.100Z`）：`"verdict": "fail"`、reason 逐字 `… GOAL-928 (title names GOAL-920) carries no subjectGoal`、`treeSha = 2198357d6a0473eaa762fda5dbdbc8bb23768d70`。
- [x] AC3｜三条负控制（fixture 均为 `cp -a goals/ <fixture>/goals`，跑同一条 criterion，⛔ 未改判据）：
  (a) 错臂（GOAL-928 的 `subjectGoal` 改成 `GOAL-918`，形状合格但不等同标题点名的 active goal）⇒ `exit 1`，stderr 逐字：`UNMET: 1 of 3 draft GOAL(s) deciding an ACTIVE goal carry no durable subjectGoal link, so the handler axis cannot report them as parked and the same escalation is filed again: GOAL-928 subjectGoal=GOAL-918 matches none of the active goals its title names (GOAL-920)`；
  (b) 未评估臂（删掉 GOAL-919/922/928 三条 draft）⇒ `exit 3`，stderr 逐字：`NOT-EVALUATED: no draft GOAL names an active goal id in its title, so nothing could be judged`；
  (c) 未改判据：`goals/AC-1077-a-draft-goal-that-decides-an-active-goal-must-carry-a-durabl.md` 的 sha256 = `c7d71ac5a00e6b8cd411b4311d03491825025681fcd6a20e7742efe41d6c5c5d`，与写前 commit `c48ec69be` 的同文件逐字节相等（`git diff c48ec69be -- goals/AC-1077-*.md` 空输出）；gate 读数 `"capabilityBypass": null`。
- [x] AC4｜直调两臂（记录集经 `quay goal list --json --no-evidence --root <tree>` 取得，⛔ 未手搓；`routedDecisions = null` ⇒ **只走路径②**，按函数文档此形态下的「无条目」不等于「查过没有待裁」）：
  写前（树 `c48ec69be`，472 条记录）逐字：`{"goal":"GOAL-920","evaluatedWith":"routedDecisions=null (path ② only)","entriesForGoal":[],"allEntries":[{"subjectGoal":"GOAL-918","draftGoalId":"GOAL-922","routedAt":null}]}`；
  写后（当前 store，473 条，多出的一条是 AC-1087）逐字：`{"goal":"GOAL-920","evaluatedWith":"routedDecisions=null (path ② only)","entriesForGoal":[{"subjectGoal":"GOAL-920","draftGoalId":"GOAL-928","routedAt":null}],"allEntries":[{"subjectGoal":"GOAL-918","draftGoalId":"GOAL-922","routedAt":null},{"subjectGoal":"GOAL-920","draftGoalId":"GOAL-928","routedAt":null}]}`。
  生产轮读数：**尚无生产轮读数**——写后最近一条 meta 轮（`.quay/meta-driver-round.jsonl` ts `2026-12-27T13:45:45.883Z`）里没有 `pendingAdjudication` / `AC-1020` 字段；`.quay/meta-driver-readings.json` 仍是写前那份（mtime 21:15+0800 = 13:15Z），其中 `divergences[AC-1020].handler = {"kind":"none","state":"absent"}`、`repeatCount: 7`（= 写前的「无待裁项」一侧）。⇒ 上面的直调读数不得当作生产轮读数。
- [x] AC5｜`git -C /data/home/yale/work/quay-worktrees/goal-GOAL-926 rev-parse HEAD` = `d211ca72f191f46420a0f4c5b36920c60f175753` == `git rev-parse goal/GOAL-926` = `d211ca72f`；该树 `HEAD^{tree}` = `4a59e0eb6ed6d9c3d54a13e2ea65acc455512a92`，与 gate `payload.treeSha` 一致。
  刷新形态 = **goal driver 自己刷的，不是手动镜像**：该树 reflog 首行 `d211ca72f HEAD@{2026-12-27 21:42:23 +0800}: checkout: moving from c48ec69bea31118c44d2bde86000ca8a0393f990 to d211ca72f191f46420a0f4c5b36920c60f175753`；本任务在该树上未执行任何 `checkout`、未写任何文件（唯一写面是 goal-store 的 commit 与 `--root` 指向别处的 fixture）。写前该树停在 `c48ec69be`（`.quay/goal-round.jsonl` 末条 ts `2026-12-27T13:41:08.219Z` 的 `criterionWorktrees` GOAL-926 行 = `{"state":"current","headSha":"c48ec69bea31118c44d2bde86000ca8a0393f990"}`），该命令在仓库里只有 `goal-driver.ts::ensureGoalCriterionWorktree` 一个调用点。

## Definition of Done

真实落地 = 这条 durable link 在**判据真正求值的那条 ref 上**可读、`goal gate AC-1077` 在该树上 `exit 0` 且三条 draft 都被判过、机制读侧由「无待裁项」变成「有具名待裁项」，全部读数可复现（命令 + exit code + 原文）。
⛔「字段写进了主检出」不单独算；⛔「手改了判据 worktree 的盘上文件」不算；⛔ 用放宽 `criterion`/`expect`、`--force`、`--allow-side-effects` 换绿；⛔ 把 GOAL-928 的选项裁定（补声明 vs 重定范围）算进本任务。

## Touches

- goals/GOAL-928-goal-920-的冷启动-多-workspace-退出证据以真实项目根为准-还是以夹具协议证据为准.md
- tasks/gap-goal928-draft-subject-goal-link-never-persisted.md

- L_G：该轴仍暗,理由:本任务只写 goal store 的一个 frontmatter 字段并读回判据，不改 `packages/`/`plugin/` 的 import 边或包结构，L_D/L_G 无新结构读数可测。

## Blocker

**2026-12-27T14:31:32.273Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=doc-face-done-sync: propagateDocBranchToDevelop failed (doc→develop ff-only ∧ semantic fallback both failed)
- run_id：wk-prod-anchor
- session_id：e310f09b-3488-4901-8cc0-88ffe1875d71
