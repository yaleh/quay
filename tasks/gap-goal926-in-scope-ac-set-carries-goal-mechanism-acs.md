---
id: gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs
title: "GOAL-926 的 `## 范围` 从未写下本 Goal 的 AC 集合：19 条 `goal: GOAL-926` 记录里 10 条是
  goal 机制判据，而在域集合同时决定充分性判决与 goal 达成 ⇒ 提 option (b) 改范围文本并把这 10 条改挂（⛔ 不写 goal
  store、⛔ 不翻任何状态、⛔ 不降门槛）"
status: ready
labels:
  - gap
  - goal-sufficiency
  - claim-protocol
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
---
**type:** proposal

## Proposal

## 刷新（2026-12-27，人裁 (a') 的当前读数）

原文 §二 的 R1/R2/R3 是 2026-12-26 的读数，今天已变；以下为本轮重取：

- 在域 **18** 条 = 9 条交付 `AC-1033..AC-1041`（全部 achieved）+ 8 条通用机制 `AC-1043 / AC-1044 / AC-1047 / AC-1051 / AC-1060 / AC-1063 / AC-1073 / AC-1077` + `AC-1067`（goal-specific，active）。
- 原文说「六条 exit-named AC 仍 draft」已不成立：AC-1033/1037/1038/1039/1040/1041 全部 achieved；AC-1042/AC-1058 superseded、AC-1061 draft，均不在域。
- 仍在域且未 achieved 的：`AC-1051` active（它的绿要求 GOAL-926 先合并 ⇒ 循环）、`AC-1067` active（由 `gap-goal926-exit-scope-canonical-root-owner` 重锚/落地）、`AC-1077` active（goal 机制判据；其 expect 自述今天 exit 1 点名 GOAL-928，与 Claim 安全无关）。
- ⇒ 单源缺陷仍在：`## 范围` 从未写下本 Goal 的 AC 集合；通用机制判据把本 Goal 的达成绑在 Goal 自身的合并与无关机制上。
- §四 的 G1/G2 状态是 2026-12-26 的历史；两者均已 done，六条 exit-named AC 已 achieved，本任务不再翻它们的状态。


**结论（已被 2026-12-27 人裁 (a') 取代）**：原提案的 option (b) 是「只改 `## 范围` 文本」；现行裁定改为 **(a') 窄口径**，见下面的 `## 人的裁定（2026-12-27）`。要写入 GOAL-926 `## 范围` 的现行文本是：

```
## AC 集合（本 Goal 的交付由哪些判据构成）
本 Goal 的 AC 集合 = AC-1033..AC-1041 + AC-1067。
以下 8 条通用机制记录不计入本 Goal 的在域集合，改挂到「goal 机制」Goal：
AC-1043 / AC-1044 / AC-1047 / AC-1051 / AC-1060 / AC-1063 / AC-1073 / AC-1077。
```

### 一、逐字：未被覆盖的是哪一句

`goal_get GOAL-926` 的 `## 退出条件` 首句，逐字：

> AC-1033..AC-1041 全部 achieved；其中 AC-1041 必须有来自上述同一项目多 checkout 实际开发流的可复核报告，且包括并发 admission、重叠 Touches 拒绝、disjoint control、续租/过期回收、旧 generation 的 release/result/landing 负控、fan-in 成功路径，以及 shadow 与实际决定对照且无第二次 Claim。

**未被覆盖的是这句话的主语在 `## 范围` 里没有任何对应行**——「本 Goal 由 AC-1033..AC-1041 这九条构成」这件事，全文没有写过一次。`## 范围` 首句逐字是「把已经存在的跨机器 Claim 协议真正接入 Worker Driver 和 fan-in，并在本 Goal 独立分支上验证端到端安全」，通篇讲 Claim / Worker Driver / fan-in / remote 授权；`goal` 机制（充分性、draft-commitment、supersede 镜像、PARKED unpark、`.quay/` 运行时载体求值根）**一个字都没有**。

而充分性判官的 prompt 恰恰把范围节当作「AC 分解的正本」：`plugin/scripts/goal-sufficiency-judge.ts::buildSufficiencyPrompt` 单独给出 `## 范围 (scope, verbatim headings and bodies from the goal body)` 段，并要求 `judge the AC set against it, not against the exit conditions alone`。范围节空着 ⇒ **任何**被 `goal:` 字段挂上来的记录都自动成为本 Goal 的交付判据，没有任何一句话说它不该是。

### 二、为什么现有 AC 集合覆盖不了（读数，逐条可核）

**R1｜在域集合的构成**：`goals/` 里 19 条记录的 `goal:` = `GOAL-926`；按 `goal-driver.ts::inScopeAcsOf`（`status ∈ {active, achieved, needs-human}`）得 **10 条**，其中只有 **3 条**属于退出条件点名的九条：

```
IN  AC-1034 achieved   IN AC-1035 achieved   IN AC-1036 achieved      ← 九条中的三条
IN  AC-1043 achieved   IN AC-1044 achieved   IN AC-1047 achieved
IN  AC-1060 achieved   IN AC-1063 achieved   IN AC-1051 active        ← 机制判据 7 条
IN  AC-1067 active
out AC-1033 draft  AC-1037 draft  AC-1038 draft  AC-1039 draft  AC-1040 draft  AC-1041 draft
out AC-1042 superseded  AC-1058 superseded  AC-1061 draft
（inScope = 10，与 `.quay/goal-round.jsonl` 的 `sufficiency=insufficient（在域 AC 10 条）` 同一口径）
```

原文的 10 条机制判据（含已 superseded / draft 与后来决定保留的 AC-1067）各自的题目（`goals/AC-*.md` 的 `title:`，逐条）；按 2026-12-27 人裁 (a')，需要改挂的是 8 条通用机制，AC-1067 保留：AC-1042 active-goal 必须带可执行 AC · AC-1043 AC-1042 的红臂 · AC-1044 可执行性须按 canonical store 判 · AC-1047 未写交付物的归属 · AC-1051 draft-commitment 读数 · AC-1058 supersede 双边镜像 · AC-1060 PARKED unpark 检查可证伪 · AC-1061 `.quay/` 运行时载体的求值根 · AC-1063 supersede 走 `superseded-by` 规范键 · AC-1067 退出条件点名 AC 离开 draft。**没有一条**关于 Worker Driver 的 Claim admission / generation fence / fan-in landing。

**R2｜九条里 6 条根本不在判官输入里（draft）**：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1067 --dry-run --json`（2026-12-26T07:51:35Z）⇒ `verdict: "fail"`，reason 逐字 `UNMET: 6 of 9 AC(s) named by GOAL-926 exit conditions have not left draft, so the exit condition clause is unreachable pre-merge: AC-1033 status=draft carriers=[{"p":"scripts/analysis/goal926-claim-readiness-check.mjs","inCanonicalCheckout":false,"onGoalBranch":true}] | … | AC-1041 …`。`inScopeAcsOf` 是判官输入的**唯一**来源 ⇒ 这六个 id 一次都没进过 prompt。

**R3｜那 6 条的载体只在 goal 分支（两个根逐条）**：`test -f` / `git cat-file -e` 三处读数，六条同形 `canonical N / develop N / refs/heads/goal/GOAL-926 Y`；对照：三条 achieved 的载体三处皆 `Y`（`plugin/test/worker-claim-identity.test.mjs`、`worker-claim-admission.test.mjs`、`claim-fenced-landing.test.mjs`）。⇒「已落地」与「只在 goal 线」在这条读数上形态可分，⛔ 不是同一个值。

**R4｜这个集合同时是「达成」判据，不只是判决的噪音**：`goal-driver.ts:653` 的 `goalFlipDecision = goalAchievedFromRecords(...) && sufficiency?.verdict === "covered"`，而 `goalAchievedFromRecords` 就是「全部**在域** AC achieved」。其中 AC-1051（active，机制判据）今天读红：`goal gate AC-1051 --dry-run --json` ⇒ `verdict: "fail"`，reason 逐字 `UNMET: 12 draft AC(s) under an active goal already have a DONE goal_ac carrier but no commitment-pending reading exists under any judged root (/data/home/yale/work/quay | /data/home/yale/work/quay-worktrees/goal-GOAL-926): …`。它要的读数由 `runDraftCommitmentReadingPass` 产出，实测 `grep -c`：canonical `0` / develop `0` / `refs/heads/goal/GOAL-926` `2`，且 `.quay/goal-draft-commitment-reading.json` 在**两个判根都不存在** ⇒ 这条机制判据的绿只可能在本 Goal 分支落到 canonical 之后出现。**一个不属于本交付的机制判据，把本 Goal 的达成绑在「本 Goal 自己先合并」上**，而退出条件同时写着「Goal branch merge 由用户在独立验证完成后决定；本 Goal 不自动 merge」。

### 三、为什么这条提案覆盖它

1. **判决与达成读同一个集合（R1/R4）**，而这个集合的**定义**今天没有任何正本。把定义写进 `## 范围`，就是把判据依据放回判官读的那一节（§一已引其 prompt 原文）⇒ 机制判据不再因为「恰好被 `goal:` 挂上」而成为本 Goal 的交付判据。
2. **不削弱交付**：九条 AC 一条不减；AC-1041 的七族报告要求、九条 `criterion:`/`expect:`、任何阈值、`expect` 原文、merge 授权**全部零改动**（AC5 逐字校验）。它只把**不属于**范围节的 8 条通用机制移出本 Goal 的在域集合。
3. **能取假**：改后 `inScopeAcsOf` 必须恰 10 条；在夹具里把一条机制判据的 `goal:` 写回 GOAL-926 ⇒ 同一读数 11 条（AC2）。今天红臂 = 18（刷新后的 R1），改后绿 = 10，两值互不同形；达成读数另有 A/B/C 三臂（AC4），⛔ 不是「读数变了就算」。
4. **不冒充判决会因此变绿**：九条交付 AC 已 achieved；本提案只保证判官与本 Goal 的达成读的是**本 Goal 的 10 条集合**；8 条通用机制未改挂时，本 Goal 的达成仍会被它们污染，那是正确读数。

### 四、与在飞工作的边界（⛔ 不重复）

<!-- dedup-ref -->
`gap-goal926-carrier-batch-readiness-lease-settlement`（G1，ready，AC2 激活 AC-1033/1037/1038）与 `gap-goal926-carrier-batch-shadow-multicheckout`（G2，todo，AC2 激活 AC-1039/1040/1041）承接**六条 draft 的状态翻转与载体落地**；`gap-goal926-exit-scope-canonical-root-owner`（todo，`goal_ac: AC-1067`）承接 AC-1067 在 canonical 根的读数码。三者改的是六条的 `status`；本任务**一条状态都不翻**，改的是**另外 8 条通用机制记录的 `goal:` 归挂 + 范围节文本**。`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches … --json` ⇒ `peers: []`（`goals/*.md` 不参与文件重叠判定）。上一轮同类 follow-up `gap-goal926-exit-named-acs-unattainable-pre-merge` 已 `superseded`（采纳后产出 AC-1067）；本任务**不重提** AC-1067 的内容，也不改它的 `criterion`。

### 五、边界

⛔ 不写 goal store、⛔ 不建/改/删任何 AC 记录、⛔ 不翻任何 GOAL/AC 状态、⛔ 不改任何 `criterion:`/`expect:`/阈值、⛔ 不触发 `goal merge`、⛔ 不碰 GOAL-918/920/925/927。采纳后由执行者经 goal store 写面应用（AC1-AC5）。

## 人的裁定（2026-12-27）

**选择 (a') 窄口径。**

- **GOAL-926 的 AC 集合 = `AC-1033..AC-1041` + `AC-1067`**（共 10 条）。AC-1067 保留，因为它的题目就是 GOAL-926 自己的退出条件（exit-named AC 离开 draft + 载体在 canonical 可解析），不是通用 goal 机制判据。
- 8 条通用机制 AC（`AC-1043 / AC-1044 / AC-1047 / AC-1051 / AC-1060 / AC-1063 / AC-1073 / AC-1077`）改挂到一个「goal 机制」Goal：若 goal store 要求 criterion 必须有 `goal`，则先核 `GOAL-930` 空闲并新建「goal 机制判据」Goal 后改挂（若 `GOAL-930` 已被占用，改用下一个空闲 `GOAL-<n>` 并记录）；若 ABI 允许无 `goal`，则去掉 `goal:` 字段并标为常设判据。两种都不得再计入 GOAL-926 的在域集合。
- 九条交付 AC、`AC-1041` 的七族 `expect`、`AC-1067` 的 `criterion`/`expect`、GOAL-926 的 `## 退出条件` 全部零改动；`AC-1052` 等其它 Goal 不碰。
- ⛔ 本轮不合并 `goal/GOAL-926` 到 develop（用户 2026-12-27 明示 GOAL-926 暂不合并）；本任务只改 `goals/` 的 `goal:` 归属与 `## 范围` 文本，落点在 develop。

## AC

- [x] AC1｜范围节逐字含 (a') 的 AC 集合，且**只**动范围节：`node packages/quay/bin/quay.js goal show GOAL-926 --json` 的 `body` 含「本 Goal 的 AC 集合 = AC-1033..AC-1041 + AC-1067」与 8 条通用机制 id 列表；`git diff -- goals/GOAL-926-*.md` 逐行只在 `## 范围` 段内，`## 退出条件` 段改前/改后 sha256 相等。任一假 ⇒ exit 1。贴命令、diff 与两段 sha256。
- [x] AC2｜在域集合 = 10（正臂）+ 能取假（负控制）：`node -e` 读全 store，按 `inScopeAcsOf` 口径（`goal==='GOAL-926' && status ∈ {active,achieved,needs-human}`）打印 id 列表 ⇒ 恰 10 条，且 = `AC-1033..AC-1041` ∪ `{AC-1067}`；负控制：`git init` 夹具里把一条通用机制 AC（如 AC-1051）的 `goal:` 写回 GOAL-926 ⇒ 同一读数 11 条。两次读数与夹具内容摘要贴出，⛔ 只贴「10」不贴负控制。
- [x] AC3｜8 条通用机制离开本 Goal 而自身零改动：`AC-1043 / AC-1044 / AC-1047 / AC-1051 / AC-1060 / AC-1063 / AC-1073 / AC-1077` 的 `goal:` 不再是 GOAL-926（改挂 GOAL-930，或按 ABI 去掉 `goal:` 并标为常设判据）；逐条贴改后 `goal show <id>` 的 `goal` 字段；`git diff -U0 -- goals/AC-1043* … AC-1077*` 的 `^[+-]` 行只含 `goal:` 一行/文件；8 条的 `status`/`criterion`/`expect` 改前改后 sha256 逐条相等。若新建 GOAL-930（或下一个空闲 GOAL id），先贴 `ls goals/GOAL-<n>-*` 为空与 goal write 的 id，并把该文件加入本任务 `Touches`（经 task_write）再写入。
- [x] AC4｜达成计算与机制判据解耦（A/B/C 三臂，直接调 `goalAchievedFromRecords`）：A = 8 条仍挂 + 九条交付全 achieved + AC-1067 未 achieved ⇒ **false**（AC-1051 active 也会让它 false）；B = 8 条改挂 + 九条交付全 achieved + AC-1067 achieved ⇒ **true**；C = 8 条改挂 + 九条交付里留一条 active ⇒ **false**。三臂读数逐条贴出；若 B 不是 true 或 A 不是 false ⇒ 说明解耦没发生 ⇒ exit 1。⛔ 不把 AC-1067 的 active 当成「解耦失败」——它属于本 Goal 的 10 条集合。
- [x] AC5｜未改交付：`git diff --name-only -- goals/AC-1033* … AC-1041*` 为空；`goal show AC-1041 --json` 的 `expect` 七族清单 sha256 改前改后相等；`git diff -- goals/GOAL-926-*.md | grep -c '^[-+]AC-1033'` = 0（退出条件首句逐字未动）。贴三条读数。

## DoD

真实落地 = 范围节写下本 Goal 的 AC 集合（AC-1033..AC-1041 + AC-1067，共 10 条）、8 条通用机制判据不再计入本 Goal 的在域集合（AC2 的 10 条 + AC4 的 A/B/C 三臂同时成立）、九条交付与退出条件逐字零改动。⛔「AC 记录被改过」「文案写进去了」不单独算；⛔ 把九条交付 AC 的落地（G1/G2 的交付）算进本任务；⛔ 用「充分性判决变绿」当成本任务的验收（8 条通用机制未改挂时，本 Goal 的达成仍会被它们污染）。

## Evidence

分支 `task/gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs`，基线 develop `b3244632b`。读数脚本在 `.quay/ac-goal926-inscope/`（未提交的运行时证据，索引见其 `INDEX.md`），每个都 **import 生产实现**（`inScopeAcsOf` / `goalAchievedFromRecords` / `buildSufficiencyPrompt` / `selectCriterionSet` / `exitConditionsText`），⛔ 没有重写谓词。

### AC1｜范围节写下 AC 集合（`ac1-check.ts` 8/8 PASS，exit 0）
- `node packages/quay/bin/quay.js goal show GOAL-926 --json` ⇒ body 含「本 Goal 的 AC 集合 = AC-1033..AC-1041 + AC-1067」= true，含 8 条 id = true。
- `git diff b3244632b -- goals/GOAL-926-*.md` = **+5 / -0**，且断言该 block 的位置严格落在 `## 范围` 之后、下一个 `## ` 之前（故 diff 逐行都在范围段内）；frontmatter 逐字未变（无字段重序列化）。
- sha256（canonical 抽取器 `goal-body-sections.ts::exitConditionsText`）：`## 退出条件` 改前 = 改后 = `60a781456d333914b7b92339aa7eb16d74482cdc8530a759e6a5eee77571fb27`；`## 范围` `1d85abf0f722396b0ea3ee6e2e7132c03bd6c7a7d05c319def72afc95c6e10c8` → `6472986573971f7806a75fba762d839926b31a2861314619fb6b01356a48059e`（该变化正是本任务的交付）。
- 消费侧（`judge-input.ts`）：`buildSufficiencyPrompt` 收到的 in-scope AC = **10 条**，其 scope 段逐字含该声明；该声明在 prompt 里**不是** in-scope AC 条目（`- AC-xxxx:` 计数 = 0）⇒ ⛔ 不是「写进文件了」就算，声明落在 `scopeSections()` 读得到的位置。

### AC2｜在域 = 10（正臂）+ 能取假（负控制，同一读取器同一谓词）
- 正臂 `store-reading.ts goals GOAL-926` ⇒ `count: 10`，ids = AC-1033..AC-1041 + AC-1067（改前 18）。附：改挂后 `GOAL-930` 的在域集合 = 8（AC-1043/1044/1047/1051/1060/1063/1073/1077）。
- 负控制：`git init` 夹具 `/tmp/ac-goal926-negctl.eoE0wE`（474 条 goals 副本，commit `c7b2a0e`，tree `4d6ca74fc4f1f88c0e54638d3f742f4c77e122df`），把 `AC-1051` 的 `goal:` 写回 `GOAL-926` ⇒ 同一读取器同一谓词读 `count: 11`，AC-1051 出现在 ids 里。

### AC3｜8 条改挂且自身零改动
- 逐条 `goal show <id>` ⇒ AC-1043 / AC-1044 / AC-1047 / AC-1051 / AC-1060 / AC-1063 / AC-1073 / AC-1077 全部 `goal=GOAL-930`。
- `git diff -U0 b3244632b -- <每个文件>` 的 `^[+-]` 行数：**每文件恰 2 行**（`-goal: GOAL-926` / `+goal: GOAL-930`）。
- 8 条 `status`/`criterion`/`expect` 三字段 sha256 改前 = 改后，逐条相等。
- 落点：`ls goals/GOAL-930-*` 改前为空 ⇒ `goal write GOAL-930` 产出 `goals/GOAL-930-goal-机制判据.md`；该路径在写入**之前**经 `task_write` 进 `## Touches`（task 提交 `144f05e02`，1 insertion）。
- ⚠️ 披露（不冒充零改动）：goal store 的序列化器 `frontmatter-store-base.ts:67`（`YAML.stringify`，默认 lineWidth=80）第一次回写 AC-1044 时把 3800 字符的 `criterion` 与 `expect` 折了行——纯排版、值未变。提交 `b3fdc647d` 把这两个字段的文本恢复成 base 字面形态，故最终 diff 只剩 `goal:` 一行；恢复后 `goal show AC-1044` 的 criterion/expect 与 base 逐字相等。

### AC4｜A/B/C 三臂（直接调 `goalAchievedFromRecords`，`arms.ts`）
| 臂 | 构造 | 在域 | 8 条挂 GOAL-926 | 九条交付全 achieved | AC-1067 | 读数 |
|---|---|---|---|---|---|---|
| A | base ref 的真实改前 store（零构造改动） | 18 | 8 | 是 | active | **false** |
| B | 工作树 + AC-1067→achieved（1 处改动） | 10 | 0 | 是 | achieved | **true** |
| C | 工作树 + AC-1039→active（1 处改动） | 10 | 0 | 否 | active | **false** |

B=true 且 A=false ⇒ 达成计算与本 Goal 之外的机制判据解耦；C=false ⇒ 解耦不是「恒真」的空转。

### AC5｜未改交付
- `git diff --name-only b3244632b -- goals/AC-1033* … AC-1041*` ⇒ **0 个文件**。
- `AC-1041` 的 `expect`（七族清单）sha256 改前 = 改后。
- `git diff b3244632b -- goals/GOAL-926-*.md | grep -c '^[-+]AC-1033'` ⇒ **0**。
- 全分支改动文件 = **11 条**：恰为 `## Touches` 列表（10 条 `goals/` + 本任务文件 `tasks/gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs.md`）。本任务文件的两条 ABI 提交（`144f05e02` Touches / `dcbd945d1` 勾选+Evidence）已 cherry-pick 进任务分支（`35c1f1921` / `13d436da8`）——因为 fan-in 的 ac-precheck 与 anti-drift 都从 **worktree 的 `tasks/<id>.md`** 读，而 worktree 起自 develop（那两条提交当时只在主检出/author）⇒ 不带进来就与 ABI 状态不一致。
- `git diff --name-only b3244632b -- ':!goals/'` ⇒ 仅 `tasks/gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs.md`。

### 门禁读数（本会话在 worktree 内实跑）
- `anti-drift-touches-check.ts --task <id> --worktree <WT> --merge-target develop` ⇒ `ANTI-DRIFT OK — 11 actual file(s), all within declared Touches (12 glob(s))`（exit 0）。
- `fan-in-ac-completion-gate.ts --task <id> --worktree <WT> --json` ⇒ `AC 全勾（5/5）`（exit 0）。
- scoped gate `scripts/test.sh --for-task <id> --allow-thin` ⇒ `tests 172 / pass 172 / fail 0`，`EXIT=0`。前置：worktree 无 dist 时先按 test.sh 自己的提示跑 `packages/{quay,quay-native}/scripts/build-dist.mjs` + `plugin/scripts/sync-vendor.sh --sync-dist`（否则是 `PREBUILT_DIST_MISSING/STALE` exit 3 —— 命名前置，⛔ 不是红测试）。
- `worker-driver.ts --verify-run` ⇒ `exitCode:3 / classification:not-evaluated / mustFix:[]`（当时 dist 未就绪，无失败行）。
- `worker-driver.ts --write-scoped-gate-cache --develop-sha b3244632b…` ⇒ `{"event":"scoped-gate-cache-written"}`。
- `registry-bare-filename-scan.ts --check --root <WT>` ⇒ `PASS … none in dead set (after=15)`（exit 0）。

### 披露：GOAL-930 的 status 与一项可测后果
人裁 (a') 未指定新 Goal 的状态。实测（夹具执行 `goal-store write GOAL-930 --status active`）被 I1′ 上限闸拒绝：`cannot activate GOAL-930: active GOAL count would exceed cap 5 — currently active: GOAL-918, GOAL-920, GOAL-926, GOAL-927, GOAL-929`。故 GOAL-930 以 `draft` 出生（`.quay/config.yml` 的 `goals.cap: 5`）。
可测后果（`gate-population.ts`）：每轮 gate 的判据人口只取 active goal ⇒ 改前 91 条（含 8 条机制判据 **8/8**），改后 83 条（**0/8**）——这 8 条机制判据随 GOAL-930 的 draft 离开逐轮 gate 人口。这是人裁 (a') 路线 + 当前 active 配额占满的直接结果；本任务不擅自改 cap、不擅自退役其它 Goal 来绕开它。若要让它们继续逐轮复验，需要一个 active 配额（人裁）。

## Touches

- goals/GOAL-926-cross-machine-claim-safety-in-worker-driver-and-fan-in.md
- goals/GOAL-930-goal-机制判据.md
- goals/AC-1043-ac-1042-s-active-goal-enforceability-rule-must-have-a-measur.md
- goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md
- goals/AC-1047-an-active-goal-s-unwritten-deliverable-must-have-an-owner-a.md
- goals/AC-1051-an-active-goal-s-draft-ac-whose-work-already-landed-must-be.md
- goals/AC-1060-parked-任务声明的-unpark-检查必须能取假-exit-0-只能表示阻塞已解除-停车臂不得把-确认仍然-par.md
- goals/AC-1063-supersede-declarations-between-ac-records-must-be-mirrored-o.md
- goals/AC-1073-a-shell-unparseable-active-criterion-must-be-recorded-by-the.md
- goals/AC-1077-a-draft-goal-that-decides-an-active-goal-must-carry-a-durabl.md
- tasks/gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs.md

若新建 `GOAL-930`（或下一个空闲 GOAL id），执行者必须先经 `task_write` 把 `goals/GOAL-<n>-*.md` 加入本 `Touches`，再写入。

- 该轴仍暗,理由:本任务只改 `goals/` 的归属与范围文本，不改 `packages/`/`plugin/` 代码，不产生 L_D/L_G 结构读数。
