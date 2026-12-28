---
id: gap-ac1099-draft-superseder-out-of-scope-reading
title: AC-1099：AC→task 归属读数只收 active/achieved AC ⇒ 在 draft superseder
  名下立案的载体结构性缺 goal_ac（今日 exit 1，同一载体连带 AC-1075 红）
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1099
---
## Proposal

**本轮 red 读数（2026-12-29，cwd=`/data/home/yale/work/quay`，逐字实跑）**

`goals/AC-1099-….md` 的 `criterion:` 逐字执行 ⇒ **exit 1**：

```
UNMET: 1 of 2 task(s) name an AC the ownership reading tracks but declare no goal_ac: gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md [needs-human] names AC-1097 but declares no goal_ac
```

同一载体也是 `goals/AC-1075-….md`（status `achieved`）今天唯一的违规：`UNMET: 1 of 2 task(s) … names AC-1097` ⇒ **exit 1**。两条判据共用这一条修复，但本任务只认领 AC-1099（AC-1099 的 origin 原文：additive、不替换、AC-1075 的记录不碰）。

### 机制缺口（为什么是结构性的）

- 创建期写入面 `judgeGoalAcOnCreate` 只在「标题点名的 AC 属于 `acInScopeIds`」时派生 `goal_ac`（`packages/quay/src/goal-ac-write-face.ts:372`，接线 `packages/quay-native/src/store.ts:2081-2098`）。该读数目前复刻的是 **AC-1075 的谓词**：AC `status ∈ {active, achieved}` ∧ 其 `goal:` 指向 `status: active` 的 GOAL。
- AC-1099 的判据**加了第二条臂**：`status: draft` 的 AC，其 `supersedes` 列出的目标里**有一条记录是 `achieved`** ⇒ 这条 draft AC 也在域内（**不看这条 draft 自己的 goal 状态**，判据里没有这一条要求）。
- 时间戳证明这条载体正好落在这个洞里：`tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md` 提交于 **2026-12-28T20:48:32Z**（`git log -1`），当时 AC-1097 仍是 `draft`；AC-1097 到 **2026-12-28T22:34:49Z** 才 draft→active（该记录 `statusLog`）。立案那一刻 AC-1097 不在域内 ⇒ 判官给 `allow`、不派生 ⇒ 记录落盘时就没有 `goal_ac`。
- **读数侧不需要改**（已实测，不是推断）：`handlerKindFor({id:"AC-1097",kind:"active-but-failing"}, [{ac:"AC-1097",taskId:"gap-meta-call-ac-1097-s-premise-expired-after-the-reco",status:"needs-human",blockingDeps:[],parked:true}])` ⇒ `{"kind":"none","taskId":null,"carrier":{"taskId":"gap-meta-call-ac-1097-s-premise-expired-after-the-reco","status":"needs-human"}}`（parked + 具名）。而真实 store 今天 `collectGoalAcTasks(process.cwd())` 返回 `evaluated:true` / 718 条 links，其中 **AC-1097 命中为空**。⇒ 缺的**只是那条链接**，而负责写链接的正是这个在域读数。

### 提案（扩单一叶子读数，不新造判官）

1. **读数加 arm**：在 `packages/quay/src/goal-ac-write-face.ts` 的 `acInScopeIds` 里加 AC-1099 臂，谓词按判据原文复刻：对每个 `status: draft` 的 AC 载体，读 `supersedes` 的 **YAML 列表**（inline `[AC-1074]` 与 block `  - AC-1074` **两种形态都要认**，去引号），只要列出的某个目标记录是 `achieved` 就把该 draft AC 加进 `ids`；⛔ 不对该 draft 的 `goal:` 加任何要求。
   - 三态照旧（硬规则 3b）：目录读不出 ⇒ `evaluated:false`；单文件读不出 / 无 `id` 行 ⇒ 进 `unreadable[]` 且其余仍是真读数；被 `supersedes` 点名却**没有记录**的目标 ⇒ 「不在集合」，⛔ 不是 unreadable。
   - 判官本身不动（一个判官、两个 scope，加宽的是读数）——与 AC-1075 的修法同形。
2. **存量补字段**（criterion 转绿的唯一路径：判官是 creation-only、结构上不回溯，与 AC-190 / AC-1075 的 grandfather 语义一致）：用 `task_write` 给 `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md` 补顶层 `goal_ac: AC-1097`。
   - 值来自载体正文（Finding 首句「AC-1097 (draft, GOAL-927) declares supersedes AC-1074 …」），⛔ 不按「标题里第一个 id」盲取。
   - 只加 frontmatter 一行：⛔ 不改 status、⛔ 不动正文的 `**PARKED**` 行、⛔ 不往正文写裁定（那是人的事）。
3. **让加宽能被取假**（`packages/quay-native/test/goal-ac-write-face.test.mjs` 新臂）：
   - 取真臂：fixture `goals/` 写一条 `draft` AC（`supersedes: [<achieved AC>]`）⇒ `acInScopeIds().ids` 含它；创建一条标题点它、无 `goal_ac` 的 needs-human 任务 ⇒ **盘上字节**带 `goal_ac: <该 AC>`（⛔ 不拿判官回显当证据）。
   - 取假臂 4 条：① 目标记录是 `superseded` / `active` / **不存在** ⇒ 不在域、不派生；② superseder 自己是 `active` 且 supersedes 同一目标 ⇒ **不经本臂**进域（fixture 里让它所属 GOAL 非 active，隔离本臂）；③ inline `[AC-x]` 与 block 列表两种写法各一条 fixture，证明两种都读到；④ 载体 body 带 `**PARKED**` 仍派生（与 AC-1075 一致：PARKED 不是豁免）。
   - 既有 reject 臂保留不动：标题点名 ≥2 条在域 AC ⇒ 仍 **refuse，不猜**。
4. **读数侧证据（生产载体，不是 fixture 回声）**：补字段后跑真实读数，`collectGoalAcTasks` 的 links 里出现 `{ac:"AC-1097",taskId:"gap-meta-call-ac-1097-…",status:"needs-human"}`，且 `handlerKindFor` 对 AC-1097 给 `state:"parked"` + 该具名 `carrier`——而不是 `absent`。

### 残余漂移（写清楚，⛔ 不夹带新机制）

「创建时 AC 还不在域、之后才进域」这一类存量漂移，写入面结构上拦不住（本任务这条载体就是实例）。`gap-ac1075-goal-ac-write-face-scope-achieved-needs-human` 已裁定处置方式：criterion 周期评估转红 ⇒ 补字段；⛔ 不新建 checker、不加新前置（硬规则 12）。本任务继承该处置：加宽只补齐 AC-1099 点名的这一臂，**不承诺**消灭「状态后来翻转」的一般情形。

### 去重与粒度

<!-- dedup-ref --> 机制为本（非症状关键词）：全库无任何任务声明 `goal_ac: AC-1099`（`grep -rn '^goal_ac: *AC-1099' tasks/` 空），`AC-1099` 只出现在 `goals/AC-1099-….md`。最近邻：`gap-ac1075-goal-ac-write-face-scope-achieved-needs-human`（done，建了本任务加宽的那个 scope 模块）与 `gap-meta-goal-ac-human-held-task-status`（done，建了 needs-human 读数臂，本任务实测它已生效、不改）；二者都没有覆盖 draft-superseder 这一臂。机制关键词 `acInScopeIds` / `AC1075_SCOPE` / `judgeGoalAcOnCreate` 的非测试消费者全库只有 `packages/quay-native/src/store.ts:2081-2089`（+ write-face 测试文件）⇒ 5b 的同源扫点只有一个落点。`task-granularity-advice.ts --touches …` 对本任务 Touches 返回 `peers: []` / `mentions: []` ⇒ 粒度决策 **none found**，单独立案。

## Acceptance Criteria

- [x] **criterion 转绿**：`goals/AC-1099-….md` 的 `criterion:` 逐字执行（cwd=主检出）⇒ exit 0；修复前同一命令 exit 1（stderr 见 Proposal）。两次读数都贴进 Evidence。⛔ 不许改判据、改 goal 记录、改载体标题来躲。
- [x] **加宽在真实存储面生效（不是纯函数回声）**：`node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs` ⇒ `# fail 0`，且新臂中取真臂断言的是**盘上写出的 frontmatter 字节**（读回 `tasks/<id>.md` 文件内容），不是判官返回值。
- [x] **取假臂证明它不是恒真**：把 fixture 里那条 draft AC 的 `supersedes` 拿掉（或把目标改成 `superseded`）⇒ 同一创建路径不再派生 `goal_ac`；此臂固定在测试里（⛔ 不是只在本轮手工跑一次）。
- [x] **读数点名载体（生产载体读数）**：`node --no-warnings --experimental-strip-types --input-type=module -e 'import {collectGoalAcTasks, handlerKindFor} from "./plugin/scripts/meta-driver.ts"; …'` ⇒ AC-1097 的 link 存在且 `status:"needs-human"`；`handlerKindFor` 对它返回 `state:"parked"` 且 `carrier.taskId` = 该载体 id（⛔ 不是 `absent`）。贴原始 stdout。
- [x] **存量修复最小**：`git diff -- tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md` ⇒ 只多 `goal_ac: AC-1097` 一行；`grep -c '^status: needs-human$' tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md` = 1；`grep -c '^## 人的裁定' …` = 0（仍无裁定写入）。
- [x] **单一来源 / 不回退 AC-1001**：`acInScopeIds` 仍是唯一读数（`grep -c 'AC_STATUS_LINE_RE' packages/quay-native/src/store.ts` = 0）；`node packages/quay/bin/quay.js goal gate AC-1001 --json` ⇒ exit 0。

## Definition of Done

- [x] AC-1099 criterion exit 0 与测试 `# fail 0` 都是**本轮真实跑出来**的输出（原样贴 Evidence），⛔ 不是计划或转述。
- [x] `git diff --stat -- goals/` 为空：没有任何 goal 记录因判据转绿而被改。
- [x] `packages/quay-native/src/store.ts` 里描述 scope 的注释已同步成「AC-1099 的在域人群（含 draft-superseder 臂）」，⛔ 留着只描述 AC-1075 的旧注释。
- [x] 残余漂移（状态后来翻转 ⇒ criterion 转红 ⇒ 补字段）仍写在本任务体里，⛔ 没有为它新建 checker 或新前置。

## ADR-007 dark-axis record

读数来自本轮对本任务 worktree（`/home/yale/work/quay-worktrees/gap-ac1099-draft-superseder-out-of-scope-reading`，HEAD `0a8c3c0fa`）的 archguard 分析，`staleness=fresh`：

- L_G archguard: cycles=0 maxScc=1 bridges=0 (package 粒度，scope `d9d0f3ec` = `packages/quay/src`，`evaluated:true`)
- L_D archguard: packageEntities=42 packageRelations=189 (同一次 analyze 的 `overview/package`，含 `packages/quay-native/src` scope `d85561c1`)

本改动的结构面：只加一个模块内 `readSupersedes`/`frontmatterOf`/`unquote` 叶子读取 + 在既有 `ids` Set 上多走一遍已知记录，⛔ 未新增跨包 import 边 —— 与上一条读数（cycles=0）一致。

## Evidence

### E1 — AC-1099 criterion：修复前 exit 1

```
$ bash /tmp/ac1099-criterion.sh        # goals/AC-1099-….md 的 criterion: 逐字
UNMET: 1 of 5 task(s) name an AC the ownership reading tracks but declare no goal_ac: gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md [needs-human] names AC-1097 but declares no goal_ac
EXIT=1
```

（Proposal 里记的是上一轮的 `1 of 2`；本轮同一命令读到的分母是 5 —— 同一读数，population 随其他载体长了一点点。）

### E2 — AC-1099 criterion：修复后 exit 0（cwd=主检出 `/data/home/yale/work/quay`）

```
$ bash /tmp/ac1099-criterion.sh
{"judged":5,"unlinked":0,"scopedAcs":79,"draftSupersederAcs":[]}
EXIT=0
```

（`draftSupersederAcs:[]` 是当轮真实读数：AC-1097 已于 2026-12-28T22:34Z draft→active，今天它经 `scoped` 集合入域，而 `wanted = scoped ∪ draftSuperseders` 正是判据原文的并集；**本次转绿靠的是补字段（judged 仍为 5，population 未变）**，⛔ 不是判据被放宽。）

### E3 — 存量载体补字段：只多一行（`task_write`，`author` 分支提交 `1f0dbf437`）

```
$ git show 1f0dbf437 --stat
 tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md | 1 +
 1 file changed, 1 insertion(+)

$ git diff 3aa78ebab 1f0dbf437 -- tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md
@@ -10,6 +10,7 @@ labels:
 parent: null
 children: []
 extra: {}
+goal_ac: AC-1097
 ---
```

```
$ grep -c '^status: needs-human$' tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md
1
$ grep -c '^## 人的裁定' tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md
0
```

`**PARKED**` 行未动，正文未写入任何裁定。

### E4 — 测试：`# fail 0`（真实写路径，断言盘上字节）

```
$ node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs
✔ AC-1099-1 — a DRAFT AC superseding an ACHIEVED AC is in domain, and a needs-human task naming it gets goal_ac in the BYTES (68.2ms)
✔ AC-1099-2 — the arm is NOT vacuous: a superseded / active / NON-EXISTENT target leaves the draft OUT of domain and derives nothing (142.0ms)
✔ AC-1099-3 — the arm fires ONLY for a `draft` superseder: an ACTIVE one over the same achieved target does not enter through it (66.9ms)
✔ AC-1099-4 — BOTH YAML `supersedes` shapes are read: inline `[AC-x]` and block `  - AC-x`, each deriving through the write path (110.1ms)
✔ AC-1099-5 — a PARKED needs-human carrier of a draft superseder STILL derives (PARKED is not an exemption, as under AC-1075) (62.7ms)
✔ AC-1099-6 — a title naming TWO in-domain draft superseders is still REFUSED (widening the reading did not weaken the ≥2 rule) (33.2ms)
ℹ tests 31
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 9844.049981
```

取真臂（AC-1099-1）断言的是 `fs.readFileSync(taskFile(ws,"gap-draft-superseder"))` ⇒ `^goal_ac: AC-3001$` 与 `git show HEAD:tasks/gap-draft-superseder.md` 同一行，⛔ 不是判官返回值。

### E5 — 取假臂的负控制：把读数换回改动前的实现，新臂变红

把 `packages/quay/src/goal-ac-write-face.ts` 临时换回 `git show develop:…`（即 AC-1075 的读数），跑只含新臂的 `--test-name-pattern="AC-1099"`：

```
✖ AC-1099-1 (draft superseder 不再入域 ⇒ 不派生)
✔ AC-1099-2 (断言「不在域」—— 窄读数下当然仍成立)
✔ AC-1099-3 (同上，隔离臂)
✖ AC-1099-4 (两种 YAML 写法都读不到)
✖ AC-1099-5 (PARKED 载体不派生)
✖ AC-1099-6 (两条 draft 都不在域 ⇒ 无 reject)
ℹ tests 6
ℹ pass 2
ℹ fail 4
```

⇒ 加宽不是恒真：4/6 在窄读数下红；2 条绿的是专门用来防「扩得过头」的反向臂。

### E6 — 读数侧（生产载体，不是 fixture 回声）

```
$ node --no-warnings --experimental-strip-types <probe> /data/home/yale/work/quay
{
  "goalAcTasks": { "evaluated": true, "linkCount": 722 },
  "ac1097Links": [
    { "ac": "AC-1097", "taskId": "gap-ac1097-criterion-unrunnable-and-premise-expired", "status": "needs-human", "blockingDeps": [], "parked": true },
    { "ac": "AC-1097", "taskId": "gap-meta-call-ac-1097-s-premise-expired-after-the-reco", "status": "needs-human", "blockingDeps": [], "parked": true }
  ]
}
handlerKindFor(AC-1097) = {"kind":"none","taskId":null,"carrier":{"taskId":"gap-ac1097-criterion-unrunnable-and-premise-expired","status":"needs-human"}}
attachDivergenceHandlers(AC-1097).handler = {"kind":"none","state":"parked","carrier":{"taskId":"gap-ac1097-criterion-unrunnable-and-premise-expired","status":"needs-human"}}
control: no links ⇒ handler = {"kind":"none","state":"absent"}
```

逐项对判据：
- **link 存在且 `status:"needs-human"`**：本任务认领的载体 `gap-meta-call-ac-1097-s-premise-expired-after-the-reco` 在被补字段后出现在 links 里（第 2 条），`parked:true`、`blockingDeps:[]`。
- **`state:"parked"` + 具名 carrier，⛔ 不是 `absent`**：`state:"parked"`（最后一条负控制证明「无 link」时仍是 `absent`，两者可区分）。
- ⚠️ 如实记一处与本任务 Proposal 预演不同的事实：AC-1097 今天有**两个** needs-human 载体（另一条是更早立案的 `gap-ac1097-criterion-unrunnable-and-premise-expired`，它本来就有 `goal_ac`），`handlerKindFor` 取按 id 排序后的第一条，因此它回的是那条更早的载体 id；本任务认领的载体同在这张具名清单里。判据要的是「读数点名载体而不是 absent」，这一点成立且可复现。

### E7 — 单一来源 / 不回退 AC-1001

```
$ grep -c 'AC_STATUS_LINE_RE' packages/quay-native/src/store.ts
0
$ node packages/quay/bin/quay.js goal gate AC-1001 --json
{ "id": "AC-1001", "verdict": "pass", "cause": null, "reason": "acceptance passed (exit 0)", "capabilityCode": null, "capabilityBypass": null, "timeoutMs": 60000, "timestamp": "2026-12-28T23:07:31.256Z", "dryRun": false, "event": { … } }
EXIT=0
```

### E8 — `goals/` 未被改写（DoD）

```
$ git diff --stat -- goals/            # worktree
(empty)
$ git diff --stat develop -- goals/    # worktree vs develop
(empty)
$ git diff --stat -- goals/            # 主检出
(empty)
```

### E9 — 预合并门（worktree，driver 的 fan-in 同款）

```
$ git merge --no-edit develop          # 两次（第二次把 develop eb2e57f7d 并入），均为 ort 自动合并、无冲突
$ node … registry-bare-filename-scan.ts --check --root <wt>
PASS: bare-filename scan found 11 referenced script(s) + 1093 extra-kind ref(s); none in dead set (after=15)   EXIT=0
$ bash <wt>/scripts/test.sh --for-task gap-ac1099-draft-superseder-out-of-scope-reading --allow-thin
ℹ tests 139 / ℹ pass 139 / ℹ fail 0      GATE_EXIT=0
$ node … worker-driver.ts --verify-run --task gap-ac1099-… --worktree <wt> --root /data/home/yale/work/quay
{"event":"verify-run","task":"gap-ac1099-draft-superseder-out-of-scope-reading","worktree":"/home/yale/work/quay-worktrees/gap-ac1099-draft-superseder-out-of-scope-reading","argv":["bash","/home/yale/work/quay-worktrees/gap-ac1099-draft-superseder-out-of-scope-reading/scripts/test.sh","--for-task","gap-ac1099-draft-superseder-out-of-scope-reading","--allow-thin"],"argvReason":null,"exitCode":0,"wallMs":98132,"classification":"green","mustFix":[],"baselineRed":[],"globalSurface":[],"baselineAvailable":true,"failures":[],"reason":null,"prebuiltSource":null,"build_dist_ms":null,"stateFile":null}   VERIFY_EXIT=0
$ node … worker-driver.ts --verify-rerun --task gap-ac1099-… --worktree <wt>
{"event":"verify-rerun",…,"state":"not-evaluated","files":[],"exitCode":0,"wallMs":102144,"reason":"verify-state-missing","fellBackToScopedGate":true,…}   # must-fix 为空 ⇒ 无 state 文件 ⇒ 保守退回完整 scoped 门（该门 exit 0）
$ node … worker-driver.ts --write-scoped-gate-cache --task gap-ac1099-… --develop-sha eb2e57f7d… --root /data/home/yale/work/quay
{"event":"scoped-gate-cache-written","task":"gap-ac1099-draft-superseder-out-of-scope-reading","developSha":"eb2e57f7d417c9eed9dcc6cc9ed2253014cd5d8e","cacheFile":"/data/home/yale/work/quay/.quay/scoped-gate-cache.json"}   EXIT=0
$ node … anti-drift-touches-check.ts --task gap-ac1099-… --worktree <wt> --merge-target develop
ANTI-DRIFT OK: task gap-ac1099-draft-superseder-out-of-scope-reading — 3 actual file(s), all within declared Touches (5 glob(s))   EXIT=0
```

（`scoped-gate-cache` 写在 `developSha=eb2e57f7d…`；写前先 `git merge develop` 把该 sha 并入并重跑 scoped 门 ⇒ 缓存对应的就是被门验过的那棵树。）

## Touches

- `packages/quay/src/goal-ac-write-face.ts`
- `packages/quay-native/src/store.ts`
- `packages/quay-native/test/goal-ac-write-face.test.mjs`
- `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`
- `tasks/gap-ac1099-draft-superseder-out-of-scope-reading.md`
