---
id: gap-ac1075-goal-ac-write-face-scope-achieved-needs-human
title: AC-1075：goal_ac 写入面只收 active AC × queued 任务 ⇒ achieved AC 的 needs-human
  载体结构性豁免（今日 exit 1 点名 3 条）
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1075
---
## Proposal

（本轮 red 读数，实跑 2026-12-27，cwd=`/data/home/yale/work/quay`）`goals/AC-1075-….md` 的 `criterion:` 字段逐字执行 ⇒ **exit 1**：

```
UNMET: 3 of 7 task(s) name an active/achieved AC of an active goal without declaring goal_ac: gap-goal927-init-half-coverage-uncovered.md [needs-human] names AC-1053 | gap-meta-call-ac-1060-parked-unpark-no-unpark-check-ac.md [needs-human] names AC-1060 | gap-meta-call-goal-927-ac-1072-ac-1065.md [needs-human] names AC-1072,AC-1065
```

`judged=7` ⇒ 不是 `NOT-EVALUATED`（那会是 exit 3），红是真读数。

### 机制缺口（为什么必然红，不是三条偶然遗漏）

AC-1001 的写入面判定在 `packages/quay/src/goal-ac-write-face.ts`，它的作用域被写死成：

| 轴 | AC-1001 的规则（现状） | AC-1075 的 criterion |
|---|---|---|
| AC 状态 | 只 `active`（`activeAcIds`，:310 `if (status === "active")`） | `active` **或** `achieved` |
| AC 属主 GOAL | 不读 | `AC.goal` 必须指向 `status: active` 的 GOAL |
| 任务状态 | `{todo, ready}`（`QUEUED_STATUSES`，:270） | `{todo, ready, needs-human}` |
| `**PARKED**` | 放行（:354） | **不豁免** |

而且判定只在**创建分支**（`packages/quay-native/src/store.ts:2068` `existingRaw === null`）；`needs-human` 是**状态翻转**的结果 ⇒ 即便把 needs-human 加进集合，已经在盘上的载体也不会因此补字段。三条载体刚好是「achieved AC × needs-human × 早于该规则落盘」⇒ 这是**结构性豁免**，不是遗漏。

### 三条载体的实测属性（2026-12-27）

| 载体 | status | 标题点名 | AC status / goal | AC 的 GOAL status |
|---|---|---|---|---|
| `tasks/gap-goal927-init-half-coverage-uncovered.md` | needs-human | AC-1053（标题第二行另见 AC-1072；criterion 只读 title 首行） | achieved / GOAL-927 | active |
| `tasks/gap-meta-call-ac-1060-parked-unpark-no-unpark-check-ac.md` | needs-human | AC-1060 | achieved / GOAL-926 | active |
| `tasks/gap-meta-call-goal-927-ac-1072-ac-1065.md` | needs-human | AC-1072, AC-1065 | achieved / GOAL-927 | active |

### 提案：扩既有单源模块，⛔ 不新造并行机制

1. **读数（在域 AC 集合）**：在 `packages/quay/src/goal-ac-write-face.ts` 新增 `acInScopeIds(goalDir)`，谓词 = criterion 的谓词：`AC status ∈ {active, achieved}` **∧** 该 AC 的 `goal:` 指向 `status: active` 的 GOAL。三态照旧：目录不可读 ⇒ `evaluated:false`；单文件读不出 `id` ⇒ 进 `unreadable`；**GOAL 文件缺失 / GOAL 非 active ⇒ 该 AC 不在域**（criterion 对同样形状也是「不在集合」，⛔ 不是 unreadable）。⛔ 不得让「读不懂」与「零在域」同形（硬规则 3b）。
2. **判官（写入面）**：`judgeGoalAcOnCreate(candidate, scope)` 加一个**可选 scope** 参数，默认值 = 现状的 AC-1001 作用域（既有调用面零改动）：
   - `AC1001_SCOPE = {statuses: {todo, ready}, exemptParked: true}`（byte-for-byte 现状语义）
   - `AC1075_SCOPE = {statuses: {todo, ready, needs-human}, exemptParked: false}`
   - candidate 增加 `acIds`（在域集合；`null` = 未评估）。derive / reject / allow 三值与「0 或 ≥2 都不猜」的既有语义不变。
3. **接线**：`packages/quay-native/src/store.ts` 的创建分支（:2067-2097）改调 `acInScopeIds(goalDir)` + `AC1075_SCOPE`；`derive` / `reject` / stderr 留痕沿用既有形态，未评估仍须 stderr 可见。
   - ⚠️ **这条会翻一个既有期望值，必须显式记账**：`packages/quay-native/test/goal-ac-write-face.test.mjs` 的 AC-1001-5 现在断言「PARKED ⇒ 不派生」（:496-502）。AC-1075 的 criterion **不豁免 PARKED**，一条 parked 的 todo/ready 任务若标题点名在域 AC 而缺 `goal_ac`，AC-1075 今天就是红的 ⇒ 该臂期望必须改成「仍派生」，并在测试里注释说明是被 AC-1075 取代（⛔ 不是为了让测试变绿而放宽）。
   - `node packages/quay/bin/quay.js goal gate AC-1001 --json` 必须仍 exit 0（AC-1001 的 criterion 是单边「不得有违规」，对 parked 任务不设要求 ⇒ 加严不会把它弄红）。
4. **存量修复（criterion 转绿的唯一路径）**：用 `task_write` 给上表三条载体显式补 top-level `goal_ac`。
   - 值必须来自载体正文（Evidence 里摘出支持它的那一句），⛔ 不许按「标题里第一个 id」盲取；
   - `goal_ac` 是**单值标量**（`plugin/scripts/task-schema.ts:142`）⇒ `gap-meta-call-goal-927-ac-1072-ac-1065.md` 只能声明一个 AC，另一个在这条读数里仍 absent。⛔ 不许为此把字段改成数组（那是 schema 变更，需另立任务、自带 AC）；Evidence 写明留缺的是哪个、为什么；
   - 三条都是 needs-human ⇒ 只补 frontmatter 一行，⛔ 不改 status、⛔ 不动正文的 `**PARKED**` 与裁定内容（不是替人作裁定）。
5. **criterion 转绿**：AC-1075 的 criterion ⇒ exit 0。

### 残余形态（如实写，⛔ 不夹带新机制）

写入面只防**创建**。两类漂移不被它拦住：① 创建时 AC 还是 `draft`/不存在、之后才 `active`/`achieved`；② 任务创建后才翻成 `needs-human`。这两类今天实测 **0 条**（上面三条都是规则生效前的存量），处置沿用 AC-1001 的既定方式：criterion 周期评估转红暴露 ⇒ 补字段。⛔ 不为它新建 checker、不加新前置条件（硬规则 12）。

### 去重与粒度

<!-- dedup-ref --> 机制关键词 `goal-ac-write-face` / `judgeGoalAcOnCreate` / `activeAcIds` 全库搜：命中任务全部 done（`gap-goal-ac-title-link-unguarded-at-write-face`、`gap-meta-goalacfromevidencekey-2`、`gap-ac190-write-face-rule-unreachable-under-no-verify`）；最近邻 `gap-meta-goal-ac-human-held-task-status`（done）改的是**读数侧** `handlerKindFor`，不是写入面。全库无任何任务声明 `goal_ac: AC-1075`（仅 goal 记录提到该 id）。`task-granularity-advice.ts` 对本任务 Touches 返回 `peers: []` / `mentions: []` ⇒ 粒度决策 **none found**，单独立案。

## Acceptance Criteria

- [ ] **criterion 转绿**：`node packages/quay/bin/quay.js goal gate AC-1075 --json`（cwd=主检出）⇒ exit 0 / `verdict:"pass"`；修复前同一命令 exit 1（stderr 见 Proposal）。两次读数都贴进 Evidence。⛔ 不许改 criterion、改 goal 记录、改载体标题或改 criterion 里那条 node 命令来躲。
- [ ] **存量三条载体声明 `goal_ac`**：`for t in gap-goal927-init-half-coverage-uncovered gap-meta-call-ac-1060-parked-unpark-no-unpark-check-ac gap-meta-call-goal-927-ac-1072-ac-1065; do grep -qE '^goal_ac: AC-[0-9]+' tasks/$t.md || echo MISSING:$t; done` ⇒ 无输出 / exit 0；且 `git diff --stat -- tasks/<三个 id>.md` 每条只多 1 行，`grep -c '^status: needs-human$'` 每条仍为 1。
- [ ] **写入面纯函数臂（红-first：`acInScopeIds` / `AC1075_SCOPE` 今天不存在 ⇒ 必红）**：`node --no-warnings --experimental-strip-types --input-type=module -e 'import {judgeGoalAcOnCreate as j, AC1075_SCOPE as scope} from "./packages/quay/src/goal-ac-write-face.ts"; const S=["AC-1072","AC-1065"]; const cases=[["needs-human×achieved",{title:"AC-1072 ruling",status:"needs-human",body:"",goal_ac:null},S,"derive","AC-1072",null],["needs-human×PARKED",{title:"AC-1072 ruling",status:"needs-human",body:"**PARKED** — 等人",goal_ac:null},S,"derive","AC-1072",null],["todo×PARKED",{title:"AC-1065 x",status:"todo",body:"**PARKED** — 等人",goal_ac:null},S,"derive","AC-1065",null],["done",{title:"AC-1072 x",status:"done",body:"",goal_ac:null},S,"allow",null,null],["不在域",{title:"AC-999 old",status:"needs-human",body:"",goal_ac:null},S,"allow",null,null],["已声明",{title:"AC-1072 x",status:"needs-human",body:"",goal_ac:"AC-1"},S,"allow","AC-1",null],["两个在域",{title:"AC-1072 vs AC-1065",status:"needs-human",body:"",goal_ac:null},S,"reject",null,/AC-1072.*AC-1065/],["未评估",{title:"AC-1072 x",status:"needs-human",body:"",goal_ac:null},null,"allow",null,/not-evaluable/]]; const bad=[]; for(const [label,cand,ids,action,ga,why] of cases){const v=j(cand,{...scope,acIds:ids}); if(v.action!==action){bad.push(label+": action="+v.action);continue} if(ga!==null&&v.goal_ac!==ga){bad.push(label+": goal_ac="+JSON.stringify(v.goal_ac));continue} if(why&&!why.test(String(v.why)))bad.push(label+": why="+v.why)} if(bad.length){console.error(bad.join(" | "));process.exit(1)} console.log(JSON.stringify({arms:cases.length,ok:true}))'` ⇒ exit 0 / 打印 `{"arms":8,"ok":true}`；8 条臂对应 Proposal 第 2 条的 scope 语义，任意一条改成相反期望都必红（见 DoD 的回退臂）。
- [ ] **存储面 e2e（真写路径，不是纯函数回声）**：`node --no-warnings --experimental-strip-types --test packages/quay-native/test/goal-ac-write-face.test.mjs` ⇒ `# fail 0`。该文件须新增 AC-1075 臂并至少覆盖：① goals/ 含一个 `achieved` AC、其 GOAL `active`（fixture 必须写出 GOAL 载体 —— 现有 `makeWorkspaceWithAcs` 只写 AC 文件，需扩成可写 GOAL status）⇒ 创建 needs-human 任务，标题点名它、无 `goal_ac` ⇒ 磁盘字节与 `HEAD` blob 都有 `goal_ac: <该 AC>`；② 同一 fixture 只把 GOAL 的 status 改成非 active ⇒ 不派生（字段不出现）；③ 同一 fixture 把 AC 的 status 改成 `superseded` ⇒ 不派生；④ PARKED needs-human ⇒ 仍派生；⑤ needs-human 翻状态不被拦（创建作用域不变）；⑥ 无 goal 层的第三方 workspace 仍不挡。同一文件还须覆盖 `acInScopeIds` 三态：`active`/`achieved`（GOAL active）在 `ids`；`superseded` 与「GOAL 非 active / GOAL 文件缺失」不在；AC 文件读不出 `id` ⇒ 进 `unreadable` 且 `ids` 仍可用；goals 目录缺失 ⇒ `evaluated:false`。
- [ ] **单一来源 + 不回退 AC-1001**：`grep -c 'const AC_ID_TOKEN_RE' packages/quay/src/goal-ac-write-face.ts` ⇒ 1，`grep -c 'AC_ID_TOKEN_RE' packages/quay-native/src/store.ts` ⇒ 0（⛔ 没有第二份 title→AC 读数）；`node packages/quay/bin/quay.js goal gate AC-1001 --json` ⇒ exit 0。

## Definition of Done

- [ ] 上面 5 条 AC 全部实跑通过，每条把 command + exit code + 关键 stdout/stderr 摘录贴进 Evidence（⛔ 不写「测过了」「已实现」）。
- [ ] **判据能取假（回退臂）**：把 AC-1075 臂的 AC 集合改回只收 `active`（或把 `needs-human` 从 `AC1075_SCOPE.statuses` 移除），纯函数臂与存储面 AC-1075 臂都必须红；改回后复绿。回退前后两次读数都贴进 Evidence —— 只贴绿的那一次不算。
- [ ] **criterion 的真不是躲出来的**：三条载体补的 `goal_ac` 各有正文依据（Evidence 引原句 + 说明为何是这个 AC）；`git diff` 只有新增的 `goal_ac` 一行，status 与正文（含 `**PARKED**`、裁定文本）零改动；`gap-meta-call-goal-927-ac-1072-ac-1065.md` 只声明一个 AC 并写明另一个留缺的理由（单值标量，schema 变更不夹带）。
- [ ] **被取代的旧期望显式记账**：若 AC-1001-5 的 PARKED 臂期望被改，测试里要有指名 AC-1075 的注释，Evidence 记 before/after 两次断言的失败与通过读数；⛔ 不许把断言删掉或改成恒真。
- [ ] **残余形态如实记录**：写入面只防创建；两类创建后漂移今天 0 条，处理方式是 criterion 转红后补字段。⛔ 不新建 checker、不加新的前置条件。
- [ ] **ADR-007 暗轴**：写清该 diff 是否进入 `L_D`/`L_G` 的边集；不进入就写「不进入该图」，⛔ 不写成 0。

## Touches

- `packages/quay/src/goal-ac-write-face.ts`
- `packages/quay-native/src/store.ts`
- `packages/quay-native/test/goal-ac-write-face.test.mjs`
- `tasks/gap-goal927-init-half-coverage-uncovered.md`
- `tasks/gap-meta-call-ac-1060-parked-unpark-no-unpark-check-ac.md`
- `tasks/gap-meta-call-goal-927-ac-1072-ac-1065.md`
- `tasks/gap-ac1075-goal-ac-write-face-scope-achieved-needs-human.md`

## Evidence

（执行者填写：每条 AC 的 command + exit code + 读数摘录；回退臂的 before/after 两次读数。）