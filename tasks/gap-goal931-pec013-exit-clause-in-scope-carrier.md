---
id: gap-goal931-pec013-exit-clause-in-scope-carrier
title: GOAL-931 充分性 insufficient 在「在域 AC 8 条」下复读：退出条件第二分句「PEC-013
  的多项目浏览器验收完成」的唯一载体 AC-1095 是 draft（判据能力 uncertifiable-executed-artifact）⇒ 提
  option (a) 新增 ONE 条在域可承载的 AC，⛔ 不改退出条件、⛔ 不降证据门槛
status: superseded
labels:
  - gap
  - goal-sufficiency
  - superseded-by-fact
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

**结论｜option (a)：新增 ONE 条 AC。** 把 GOAL-931 退出条件第二分句「PEC-013 的多项目浏览器验收完成」从「只由 `draft` 的 AC-1095 承载」改成「由一条**在域** AC 承载」。⛔ 不新增第二条 AC、⛔ 不改退出条件文本、⛔ 不激活/退役/改状态任何 AC、⛔ 不写 goal store（`goals/*.md` 只能由人写入）。

### 一、逐字引用：当前未被覆盖的是哪一句

GOAL-931 正文 `## 退出条件` 全文逐字：

> AC-1088..AC-1095 全部有真实证据并通过对应 gate；PEC-013 的多项目浏览器验收完成。

未被覆盖的是第二分句，逐字：

> PEC-013 的多项目浏览器验收完成。

### 二、当前 store 的机械读数（当场取，不是推断）

**(1) 裁决与在域条数**（`.quay/goal-round.jsonl`，26 条 GOAL-931 充分性事实的末四条）：

```
round 5  2026-12-28T16:03:07.368Z  insufficient  在域 AC 7 条  sufficiency 相位 8829ms
round 1  2026-12-28T17:00:42.039Z  insufficient  在域 AC 7 条  sufficiency 相位 2ms
round 2  2026-12-28T17:25:47.508Z  insufficient  在域 AC 8 条  sufficiency 相位 5190ms  <- 语义判官在新输入上重跑
round 3  2026-12-28T17:52:07.675Z  insufficient  在域 AC 8 条  sufficiency 相位 2ms     <- 同一输入确定性缓存命中
```

在域条数逐轮 4→5→6→7→8。相位 5190ms 那一行是语义判官在**新输入**上重新跑过；2ms 行是同输入的缓存命中。⇒ 这不是机械层空转：退出条件非空、在域集合非空（8 条），机械层只会返回 `not-evaluated`，**`insufficient` 是语义判官在 8 条在域 AC 上给出的确定裁决**。

**(2) GOAL-931 的 AC 记录枚举**（`goals/AC-*.md` 中 `goal: GOAL-931`）：

```
记录 9 条：AC-1088..AC-1096
在域 8 条：AC-1088..AC-1094（achieved）+ AC-1096（active）
不在域 1 条：AC-1095（draft）   <- 唯一承载 PEC-013 多项目浏览器验收的那条
```

**(3) 相邻不变式已绿，故唯一缺口就是 PEC-013 那一句**——逐字跑 AC-1096 自己的 criterion（它判「每条 achieved 的 GOAL-931 AC 的 criterion 现在是否仍 exit 0」）：

```
$ sh <AC-1096.criterion>     # cwd=/data/home/yale/work/quay
{"judged":7,"notEvaluated":0}
EXIT=0
```

⇒ AC-1088..AC-1094 七条的判据此刻**全部** exit 0。退出条件第一分句里唯一还没有在域载体的就是 AC-1095。

**(4) 为什么 AC-1095 卡在 draft——判据能力读数（决定性）**：

```
judgeCriterionCapability("node scripts/analysis/pec-013-multiproject-acceptance.mjs --check", {root:"."})
=> {"capability":"not-evaluated","code":"criterion-capability-unevaluable",
    "reasons":[{"rule":"uncertifiable-executed-artifact",
                "detail":"scripts/analysis/pec-013-multiproject-acceptance.mjs"}]}
```

该载体在主检出中**不存在**（`ls`：No such file）；它只在 PEC-013 的 worktree（commit `b07025741`）里。判据能力闸拒绝 `draft→active` ⇒ AC-1095 停在 draft ⇒ 不在域。

### 三、为什么现有 AC 集合覆盖不了它

- `inScopeAcsOf`（`plugin/scripts/goal-driver.ts:633`）只收 `status ∈ {active, achieved, needs-human}`，**draft 不在域**。所以充分性判官拿到的 8 条里，没有任何一条提到浏览器验收或 PEC-013。
- 更要紧的是反方向：`goalAchievedFromRecords`（同文件 `:650`）也只看在域集合 ⇒ **AC-1095 停在 draft 既不提供覆盖，也不阻挡 GOAL 关闭**。也就是说，若没有充分性闸这道语义门，本 Goal 可以在「PEC-013 三项目浏览器验收从未执行」的情况下被翻成 achieved。这是本任务要修的结构缺陷，不是措辞问题。
- 把任何一条在域 AC 的 `expect` 写得更细都补不上它：在不在域是 **status 的函数，不是 expect 的函数**。

### 四、为什么本提案覆盖它

新增 ONE 条 AC（GOAL-931 家族新编号），`criterion` 逐字（刻意**零反斜杠转义、零制表符**，可直接粘进 YAML，不会遇到 `\t` 被折叠成 tab 的转写风险）：

```sh
node -e 'const fs=require("fs");const NL=String.fromCharCode(10);const acs=[];for(const f of fs.readdirSync("goals")){if(!(f.startsWith("AC-")&&f.endsWith(".md")))continue;const L=fs.readFileSync("goals/"+f,"utf8").split(NL);const gl=L.find(l=>l.startsWith("goal:"));if(!gl||gl.replace("goal:","").trim()!=="GOAL-931")continue;const idl=L.find(l=>l.startsWith("id:"));const id=idl?idl.replace("id:","").trim():"";if(!id)continue;const stl=L.find(l=>l.startsWith("status:"));acs.push([id,stl?stl.replace("status:","").trim():null])}const named=["AC-1088","AC-1089","AC-1090","AC-1091","AC-1092","AC-1093","AC-1094","AC-1095"];const byId=new Map(acs);const missing=named.filter(i=>!byId.has(i));const notAchieved=named.filter(i=>byId.has(i)&&byId.get(i)!=="achieved").map(i=>i+"="+byId.get(i));console.log(JSON.stringify({exitConditionACs:named.length,records:acs.length,inScope:acs.filter(([,s])=>s!=="draft"&&s!=="superseded"&&s!=="retired").length,ac1095Status:byId.get("AC-1095")||null,missing:missing,notAchieved:notAchieved}));if(missing.length){console.error("NOT-EVALUATED: exit-condition AC(s) absent from the store: "+missing.join(","));process.exit(3)}if(notAchieved.length){console.error("UNMET: "+notAchieved.length+" exit-condition AC(s) not achieved; PEC-013 multi-project browser acceptance is carried only by AC-1095: "+notAchieved.join(","));process.exit(1)}console.log("OK: every exit-condition-named AC is achieved, including AC-1095 (PEC-013 multi-project browser acceptance)")'
```

`expect` 逐字：

```
Every AC named by the goal's exit conditions (AC-1088..AC-1095) is recorded achieved in the production goal store, so the exit clause "PEC-013 的多项目浏览器验收完成" is carried by an AC that is in the in-scope projection (status in {active, achieved, needs-human}) rather than only by a draft record. An absent exit-condition AC reads as NOT-EVALUATED (exit 3), never as a pass; a still-draft AC-1095 reads as UNMET (exit 1) naming its actual status. The criterion reads only goals/*.md, so it is capability-certifiable (read-only) WITHOUT the PEC-013 checker carrier and can enter the in-scope set before PEC-013 lands; it does not itself execute the browser acceptance.
```

它覆盖那一句的理由三条，都是机制层面的：

1. **它给该子句一个在域载体**：分诊激活它之后，在域集合里出现一条 `expect` 逐字点名「PEC-013 的多项目浏览器验收」的 AC，判官要判的「这句有没有人接」第一次有肯定答案。
2. **它是红的，不是装饰**：当前 store 上实测 `exit 1`，stderr 逐字点名 `AC-1095=draft`；在 AC-1095 真 achieved 之前它不会变绿。
3. **它能在 PEC-013 落地之前就进在域**——这正是它与 AC-1095 不重复的地方：AC-1095 的 criterion 依赖那个尚不存在的载体（判据能力 uncertifiable），本条的 criterion 只读 `goals/`，实测 `{"capability":"read-only","reasons":[]}`。先例：AC-1096 的 criterion 同为只读 store 的 `node -e`，于 `2026-12-28T15:39:27Z` 由 goal-driver `triage: activate` 立即 draft→active。

三臂读数（criterion 不是恒假装饰）：

```
RED      /data/home/yale/work/quay     => exit 1  {"records":9,"inScope":8,"ac1095Status":"draft","notAchieved":["AC-1095=draft"]}
正控制    AC-1095 置 achieved（副本树）  => exit 0  {"records":9,"inScope":9,"ac1095Status":"achieved","notAchieved":[]}
缺席控制  AC-1095 文件删除（副本树）     => exit 3  {"missing":["AC-1095"]}  NOT-EVALUATED
```

缺席与不满**不同取值**（3 vs 1）——缺席不等于通过（硬规则 3b）。

### 五、被否决的 option (b)

option (b) 的适用条件是「退出条件写得比这个 Goal 该承担的更多」。这里不成立：`PEC-013 的多项目浏览器验收` 正是 Goal 正文 `## 真实验收数据` 节自己点名的要求（plantuml-js 8/2/11/0、ClaudeCodeUI 需求→遗漏→修复→仍不满、Quay 大项目），并写着「验收检查真实浏览器截图与交互，不只检查 SVG 是否存在」。**唯一能让当前 8 条在域 AC 覆盖该文本的改法，是把浏览器验收从退出条件里删掉**——那是删掉本 Goal 的实质，不是修正过头。

也不成立的一条替代：把 AC-1095 从 draft 直接改 active。①那是改 AC 状态（人/分诊的权限，本任务被禁止）；②即使改了，它的 criterion 仍是 `uncertifiable-executed-artifact`，判据能力闸会把它顶回去。

### 六、去重：与既有 needs-human 提案的关系

<!-- dedup-ref --> 既有 `gap-goal931-exit-conditions-in-domain-ac-precondition`（status `needs-human`，末次修改 `2026-12-28 15:01`）与本任务**不是同一提案**，本任务是它的后继读数：①那条的立案前提是「在域 AC **0 条**」，该前提已被实测推翻（现在在域 **8 条**，且 AC-1088..AC-1094 已 achieved）；②它的 HUNK 1 是「在域 AC 0 条」窗口下的读法澄清，按它自己的措辞该窗口「由任一判据载体落地 ⇒ 分诊判 activate ⇒ 写入 active」结束，且它写明「此后出现的 insufficient 才表示覆盖本身不成立，才需要改 AC 集合或本段」——现在正是那个「此后」；③它的 HUNK 2 只改 PEC-013 验收的执行面，不提供任何在域载体，采纳后裁决仍会是 insufficient。⇒ 它提的是「怎么读 0 条在域」，本任务提的是「PEC-013 那句的在域承载」，uncovered 子句不同。

粒度：`task-granularity-advice.ts` 对本文 Touches 报 `peers=[] mentions=[]` ⇒ separate（无同伴可并）。

### 七、诚实边界

- 新 AC 落盘时同样是 `draft`；进不进在域取决于分诊，不由本任务决定。上文的 AC-1096 先例是「只读 store 的 criterion 会被分诊激活」的实测依据，不是保证。
- 本提案**不**断言裁决会翻成 `covered`。它做到的是机制可见的改变：该子句第一次有一个可被激活、且当前为红的在域候选。裁决是否改变须下一轮从 `.quay/goal-round.jsonl` 读，不由本文本宣称（硬规则 4 推论四：能解释 ≠ 已检验）。
- 本提案**不**执行 PEC-013 的浏览器验收。AC-1095 与 PEC-013 仍须真实落地并被接受；本条只让 Goal 对该验收的依赖变成机制可执行，不替代验收。

## AC

- [ ] AC1（可复跑）：本文附带的 criterion 在当前 store 上三态可分——RED `exit 1` 且 stderr 点名 `AC-1095=draft`；正控制 `exit 0`；缺席控制 `exit 3`。复跑命令与读数已写入 `## Evidence`，任何人可重放。
- [ ] AC2（待外部）：人 yale 在 Resolution 区记录裁定——采纳 / 不采纳 / 改写，并附一句理由；该行只能由人 yale 写入（待外部）
- [ ] AC3（待外部）：若采纳，`goals/` 中新 AC 记录的 `criterion` 与本文逐字相同、`expect` 含「PEC-013 的多项目浏览器验收」逐字，且 `node packages/quay/bin/quay.js goal show <newAC> --json` 可读出该 criterion；只能由人/CLI 写入（待外部）

## DoD

- 提案逐字给出：未覆盖的子句、机械读数、可直接粘贴的 AC（criterion + expect）；人能不复测就裁定。
- 本任务不写 goal store：`git diff --stat goals/` 为 0 行（人写入的那次提交除外）；不改 AC-1095 的 status/criterion/expect；不新增第二条 AC。
- 新 criterion 不是恒假装饰：RED / 正控制 / 缺席控制三条读数记录在案，且缺席(3) 与不满(1) 不同取值。
- criterion 不含反斜杠转义与制表符（`grep -c` 实测 0 / 0），以避免粘入 YAML 时 `\t` 折叠成 tab。
- 落地后取一次真实读数（下一轮 `.quay/goal-round.jsonl` 的 GOAL-931 `goal-sufficiency` fact），写明在域条数与裁决是否改变；若未改变，须写明原因及其读数来源。
- 本任务不改代码，故无 test 文件：criterion 自带三臂控制即其仪器自检。

## Touches

- goals/GOAL-931-interactive-project-evolution-cockpit-foundation-track-quay.md
- tasks/gap-goal931-pec013-exit-clause-in-scope-carrier.md

## Needs-Human

需要人裁定的只有一件事：**采纳不采纳这条新 AC**。

- 采纳 ⇒ 该子句获得一个可被判官看见、且当前为红的在域载体；GOAL-931 从「一句没人接」变成「一句有人接但还没绿」，PEC-013 落地后自然转绿。
- 不采纳 ⇒ 需同时给出替代读法，否则同一 `insufficient` 会随输入不变继续每轮复读，而它此刻确实在说「PEC-013 那句没有在域载体」。

本条**不改证据门槛**：新 AC 不降低任何要求，它把退出条件已有的要求换成机制可执行的表达。

## Evidence

三条臂均在本轮实测（Node v24.21.0）。复跑方式：把上文 ```` ```sh ```` 块里的 criterion 存为 `/tmp/c.sh`。

```
# 1) RED —— 当前生产 store
$ cd /data/home/yale/work/quay && sh /tmp/c.sh
{"exitConditionACs":8,"records":9,"inScope":8,"ac1095Status":"draft","missing":[],"notAchieved":["AC-1095=draft"]}
UNMET: 1 exit-condition AC(s) not achieved; PEC-013 multi-project browser acceptance is carried only by AC-1095: AC-1095=draft
EXIT=1

# 2) 正控制 —— 副本树，AC-1095 的 status: draft 改为 achieved
$ cd <copy>/a2 && sh /tmp/c.sh
{"exitConditionACs":8,"records":9,"inScope":9,"ac1095Status":"achieved","missing":[],"notAchieved":[]}
OK: every exit-condition-named AC is achieved, including AC-1095 (PEC-013 multi-project browser acceptance)
EXIT=0

# 3) 缺席控制 —— 副本树，删除 AC-1095 文件
$ cd <copy>/b2 && sh /tmp/c.sh
{"exitConditionACs":8,"records":8,"inScope":8,"ac1095Status":null,"missing":["AC-1095"],"notAchieved":[]}
NOT-EVALUATED: exit-condition AC(s) absent from the store: AC-1095
EXIT=3
```

转写自检：criterion 从**已落盘的本任务文件**里重新抽取后再跑一次，读数与上面第 1 臂逐字相同（`exit 1`、`AC-1095=draft`）——证明写进任务体的就是被测过的那一条。

判据能力对照（同一 `judgeCriterionCapability`，同一 root）：

```
AC-1095 现有 criterion  => not-evaluated / uncertifiable-executed-artifact（载体缺席）
本文提案 criterion      => read-only / reasons=[]
```

AC-1096 现状（相邻不变式）：

```
$ sh <AC-1096.criterion>
{"judged":7,"notEvaluated":0}   EXIT=0
```

## Resolution — 2026-12-30 superseded by fact（已由事件越过；不是被驳回）

- `goals/GOAL-931-…md` `status` = **achieved**（`2026-12-28T19:00:44.544Z`）；GOAL-931 的 AC 记录 **9 条全部 achieved**（AC-1088..AC-1096）。
- 本任务的方案是「新增一条**在域** AC 来承载退出条件第二分句」；该分句的唯一载体 **AC-1095 已经自己 `achieved` 且在域**，其判据 2026-12-30 复跑 `arms=10 pass=10 fail=0`、exit 0 ⇒ 提案对象已消失，再新增一条只会是重复载体（且违反「同一机制不并立」）。
- 本任务 AC1 要求「当前 store 上 RED exit 1、stderr 点名 `AC-1095=draft`」。2026-12-30 复跑同一 criterion 逐字为：
```
{"exitConditionACs":8,"records":9,"inScope":9,"ac1095Status":"achieved","missing":[],"notAchieved":[]}
OK: every exit-condition-named AC is achieved, including AC-1095 (PEC-013 multi-project browser acceptance)
EXIT=0
```
⇒ 立案读数**不可重现**，本任务既不能按原 AC 完成，也不该继续挂 `needs-human`。
- 人 2026-12-30 裁定：不新增 AC、不改 GOAL-931 正文；置 `superseded`，标签加 `superseded-by-fact`。
