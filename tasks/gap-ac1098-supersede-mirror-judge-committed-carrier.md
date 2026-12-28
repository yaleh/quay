---
id: gap-ac1098-supersede-mirror-judge-committed-carrier
title: AC-1098 的两向 supersede 镜像判据只活在记录正文里（AC-1058 已 superseded 且退出 gated 人口、继任
  AC-1063 在 GOAL-930 不在评估面）：做成 plugin/scripts/supersede-mirror-check.ts 机件 +
  suite 承载的载体在位守卫，退役记录不得静默消音（AC-1098）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1098
---
## Proposal

AC-1098（GOAL-926，`active`，在域：status=active 且所属 GOAL active）今天读红，而「两向 supersede 镜像」这条不变量的**两个旧家都在评估面之外**：规则只悬在记录正文里，没有任何机件承载它。

### 本轮实测（2026-12-29，canonical store `/data/home/yale/work/quay/goals`）

1. 原样执行 `goal_get AC-1098` 的 criterion（内联 `node -e`，2153 字符）：

```text
UNMET: 1 one-way supersede declaration(s): AC-1097 supersedes AC-1074 but AC-1074.superseded-by omits AC-1097
EXIT=1
```

2. 两个旧家都不在评估面：
   - `goals/AC-1058-a-supersede-declaration-between-ac-records-must-be-mirrored.md` 持有同一条规则，但 `status: superseded`；自 `gap-goal-supersede-mirror-and-gate-population` 落地后，`plugin/scripts/goal-driver.ts:629` 的 `NOT_GATED_CRITERION_STATUSES = {superseded, retired}`（`:4661` 用同一个常量）把它排除出判据人口 ⇒ 旧家已被机制**静默消音**。这是设计，不是 bug；缺的是**第二个在域载体**接住这条规则。
   - 它的继任 `AC-1063` 是 `achieved`，但属于 `GOAL-930`；goal driver 只评估 **active GOAL**（`activeGoalIdsOf`，`plugin/scripts/goal-driver.ts:1184`），今天 active 的是 GOAL-918/920/926/927 ⇒ 继任者在测量面之外。
3. 没有机件承载这条规则（按硬规则 2，计数前已打印实际命中）：`find plugin -name '*supersede*'` 命中 **1** 条，唯一命中是 `plugin/test/roadmap-superseded-check.test.mjs`（另一件事）；`grep -rl 'superseded-by' plugin/scripts/` 命中 **1** 个文件 `plugin/scripts/meta-driver.ts`，其两处命中（`:217` / `:663`）都是**注释**，不是判定器。⇒ 规则的可执行形态只存在于 `AC-1058`（已消音）与 `AC-1098`（内联 blob）两条**记录正文**里；记录一旦被退役或重写，没有任何机械读数会变红（硬规则 3b：缺席与合格同形）。
4. **唯一红因是一笔已停放的人裁，本任务不处置它**：`tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`（`status: needs-human`）——AC-1097（draft）声明 `supersedes: [AC-1074]`，而 `.quay/meta-driver-readings.json` 的 `divergences[5].lastRecommendation` 逐字要求「do NOT write superseded-by onto AC-1074 and do NOT activate AC-1098 while its two-way judge cannot be satisfied」。

### 要做的事

- **P1 机件化**：新增 `plugin/scripts/supersede-mirror-check.ts`，语义与 AC-1098 现有 criterion **逐条等价**（exit 0 = 全镜像；exit 1 = 逐条点名单向/悬空声明；exit 3 = store 不可读**或**零声明「无主体」），`supersedes` / `superseded-by` 的块列表与内联列表两种写法都读。
  - store 根解析必须**照抄现 criterion**：`path.dirname(git rev-parse --path-format=absolute --git-common-dir)` 再 `path.join(root,'goals')`；`--root` 缺省 = cwd。⛔ 不得简化成 `path.join(cwd,'goals')`——从 worktree 跑那样会读 worktree 副本，而不是 canonical store。
- **P2 重锚**：经 store 自己的写面 `quay goal write AC-1098 --origin <原 origin 逐字> --criterion '<新判据>'`，把 criterion 指向该脚本；**title / expect / status / goal 逐字不变**。⛔ 不手改 `goals/*.md`，⛔ 不把 status 翻成 achieved。重锚**不是裁定**：它不改任何判定语义（AC1⑤ 用等价臂证明同一 store 上红/绿不变），真正的人裁对象（AC-1074 / AC-1097）一字未动（AC5 反证）。
- **P3 载体在位守卫（「退役不得静默」的落点）**：`plugin/scripts/goal-carrier-demand.ts` 的 `readGoalCarrierDemand` 回答的是**弱问题**——它**不过滤 status**（读全部 `goals/*.md` 的 criterion），所以 AC-1058 那种「记录还在盘上但已退役」它照样答 `present`，正好是本次要堵的洞。守卫必须用**与 goal driver 同一个**人口判据：`selectCriterionSet` + `NOT_GATED_CRITERION_STATUSES`（`plugin/scripts/goal-driver.ts` 已 `export`，⛔ 不在此重写 `{superseded, retired}` 字面量），再与「criterion 点名 `plugin/scripts/supersede-mirror-check.ts`」取交集；三取值可区分：`carried`(0) / `not-carried`(1，逐条说明为什么) / `unreadable`(3，⛔ 不与 not-carried 同形)。
  - 守卫由 **suite** 承载（`plugin/test/supersede-mirror-carrier.test.mjs`，`scripts/test.sh` 的 glob 自动收），**不放进任何 AC 记录**——这样退役那条 AC 记录不会让守卫一起消失；反之，若在域无人点名该脚本，suite 变红。
- **P4 注册**：新脚本必须进 `plugin/scripts/capability-catalog-declarations.json`（`select-static-checks-for-touches.ts:168` 的 `NEW_SCRIPT_REGISTRATION_REQUIRED`）。

<!-- dedup-ref -->
机制去重与相邻任务：`grep -rl 'goal_ac: AC-1098' tasks/` = **0**（本任务即唯一承接者；该 AC 此前无人承接正是本 gap 本身）。`gap-goal-supersede-mirror-and-gate-population`（done）建的是**写面**镜像与人口过滤；`gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten`（done）修的是**旧判据读错键**；两者都不提供「面向已提交脚本的在位守卫」。`gap-ac1063-ac-supersede-mirror-not-in-evaluated-store` 与 `gap-ac1063-declaration-mirror-without-disposition` 均 done 且 `goal_ac: AC-1063`（GOAL-930，不在评估面）。唯一在飞的相邻任务是 `gap-meta-call-ac-1097-s-premise-expired-after-the-reco`（needs-human），它裁的是**声明本身的去留**，本任务裁的是「判定器由谁承载」，两个机制不同。`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches <上述四个 Touches> --json` 返回 `peers: []`、`mentions: []`，故分立案而非并入。

## AC

- [ ] **AC1 机件化等价（四态可区分，按硬规则 2 每臂贴实际输出前 3 条）**：`plugin/scripts/supersede-mirror-check.ts` 存在，并按下列各臂各贴命令 + 退出码 + 输出：
  - ① 全镜像 fixture（两条互镜记录，`git init -q` 过的临时根）⇒ exit 0，stdout 形如 `{"records":2,"declarations":2,"oneWay":0}`；
  - ② 单向 fixture（superseder 声明、目标缺 `superseded-by`）⇒ exit 1，且**点名那一对 id**；
  - ③ 悬空 fixture（声明的目标记录不存在）⇒ exit 1，且点名该目标 id（⛔ 不与「无声明」同形）；
  - ④ exit 3 两小臂：store 不可读（根不存在）⇒ exit 3；store 可读但零声明 ⇒ exit 3 并说明「无主体」（⛔ 不是 exit 0）；
  - ⑤ **真 store 等价臂**：在同一根上分别跑「`quay goal show AC-1098 --json` 取出的旧内联 criterion（逐字，不改一字）」与 `node --no-warnings --experimental-strip-types plugin/scripts/supersede-mirror-check.ts --root . --json`，两者**退出码相同**且**点名同一对 id（AC-1097 → AC-1074）**；贴两段输出。
- [ ] **AC2 判据重锚（只动 AC-1098，语义逐字保持）**：`quay goal write AC-1098 --origin <原 origin 逐字> --criterion 'node --no-warnings --experimental-strip-types plugin/scripts/supersede-mirror-check.ts --root . --json'` 之后：①`quay goal show AC-1098 --json` 的 criterion 含脚本路径，且 `grep -c 'require(' goals/AC-1098-*.md` = **0**；②`quay goal gate AC-1098` 的 verdict 与 reason 与重锚**前同形**（仍 fail、仍只点名 AC-1097/AC-1074），贴前后两段；③title / expect / status / goal 四字段前后逐字相同（贴前后取值），⛔ status 不得变为 achieved。
- [ ] **AC3 载体在位守卫（退役不得静默）**：`plugin/test/supersede-mirror-carrier.test.mjs` 存在且 `node --test plugin/test/supersede-mirror-carrier.test.mjs` exit 0，覆盖三臂：①真 store ⇒ `carried`(0) 并列出 AC-1098；②真 store 的**副本**里把 AC-1098 的 `status` 改成 `superseded` ⇒ **`not-carried`(1)**，理由里点名该 id 与状态（证明「退役该记录」这一动作被看见，⛔ 不是仍报 carried）；③`goals/` 不可读 fixture ⇒ `unreadable`(3)，⛔ 不与 not-carried 同形。守卫的人口判据必须 `import { selectCriterionSet, NOT_GATED_CRITERION_STATUSES } from "../scripts/goal-driver.ts"`；贴 `grep -n '"superseded"\|"retired"' plugin/test/supersede-mirror-carrier.test.mjs` 的实际输出，证明测试体内没有重写的状态字面量（注释命中须逐条说明）。
- [ ] **AC4 注册与交付面**：`bash plugin/scripts/capability-catalog.sh --json` exit 0，且新脚本在 `plugin/scripts/capability-catalog-declarations.json` 有条目（贴条目键，并贴 `--json` 中该条的实际内容）。
- [ ] **AC5 未越界（负控制）**：`git diff --name-only develop...HEAD` **不含** `goals/AC-1074-`、`goals/AC-1097-`、`tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`；且 `quay goal show AC-1098 --json` 的 `status` 仍为 `active`。贴命令与输出。

## DoD

真实落地 = 脚本与守卫**在 develop 上可见并被执行过**，且 AC-1098 的重锚到达 canonical store：

- `git show develop:plugin/scripts/supersede-mirror-check.ts | head -3` 与 `git show develop:plugin/test/supersede-mirror-carrier.test.mjs | head -3` 都有内容（⛔ 只在 worktree 里不算落地）。
- `git show develop:goals/AC-1098-the-two-way-supersede-mirroring-judge-must-be-carried-by-an.md | grep -c 'supersede-mirror-check.ts'` ≥ 1 —— 这正是 `gap-ac1058-criterion-reanchor-never-reached-canonical-store` 留下的坑：重锚没到 canonical store 等于没重锚。
- 红/绿对照可复跑：AC3 第②臂在**改动前不存在**（脚本与守卫都不存在），改动后 exit 1 点名 AC-1098；同一测试第①臂 exit 0 ⇒ 既不是恒红也不是恒绿。
- 生产读数：真 store 上 `quay goal gate AC-1098` 仍为 fail(exit 1)，原因**仅** AC-1097 → AC-1074 那一条；任务体写明「AC-1098 的绿取决于 `gap-meta-call-ac-1097-s-premise-expired-after-the-reco` 的人裁，本任务不代裁、不宣称 AC-1098 achieved」。
- 全量 `scripts/test.sh` 绿，或逐项列出与本改动无关的红（⛔ 不写「应该绿」）。

## Touches

- plugin/scripts/supersede-mirror-check.ts (new)
- plugin/test/supersede-mirror-carrier.test.mjs (new)
- plugin/scripts/capability-catalog-declarations.json
- goals/AC-1098-the-two-way-supersede-mirroring-judge-must-be-carried-by-an.md
- tasks/gap-ac1098-supersede-mirror-judge-committed-carrier.md

## Blocker

**2026-12-28T21:24:09.876Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite never started (0/818 files) — static-check red — failed checkers: rhythm-consumer-check(exit=1) (0 tests executed) — static gate failed closed on rhythm-consumer-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-ac1098-supersede-mirror-judge-committed-carrier~wk-prod-anchor~1798492772832-456b15.log
- run_id：wk-prod-anchor
- session_id：4849a75b-f118-4371-85b0-c282ad3f56a7
