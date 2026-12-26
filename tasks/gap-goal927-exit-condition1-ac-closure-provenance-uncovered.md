---
id: gap-goal927-exit-condition1-ac-closure-provenance-uncovered
title: GOAL-927 充分性 insufficient（在域 AC = 两条超时计量 AC）：退出条件第一句「五条具名 AC 均须由各自真实执行的
  criterion 达成、不得以子任务 done 或分支合并替代」在在域面上无任何承接 ⇒ 提 option (a) 新增 AC-1061（closure
  判据，draft）；⛔ 不写 goal store、⛔ 不翻任何状态
status: superseded
labels:
  - gap
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
  superseded: true
  superseded_at: 2026-12-26
  superseded_reason: 已采纳：候选 AC-1061 被 GOAL-926 占用（draft），换 id 创建
    AC-1069（draft，GOAL-927，closure AC）。载体任务 =
    gap-goal927-branch-model-acceptance-carrier。
  superseded_by:
    - AC-1069
    - gap-goal927-branch-model-acceptance-carrier
---
**type:** proposal

## Proposal

**决策句（option (a)）**：为 GOAL-927 新增一条 closure AC（建议 id `AC-1061`，本轮现存最大为 AC-1060），把退出条件第一句——五条具名 AC 均须由各自真实执行的 criterion 达成、不得以子任务 done 或分支已合并替代——落成一条自足的机械判据（内联 `node -e`，不新增脚本文件、不改任何既有 AC）。⛔ 本任务不写 goal store、⛔ 不创建 AC 记录、⛔ 不翻任何 GOAL/AC 状态、⛔ 不改 AC-1052..AC-1059 的 criterion/expect、⛔ 不降任何证据门槛。

### 一、本轮读数（2026-12-25 重取，cwd=/data/home/yale/work/quay）

**R1｜在域 AC 集合 = 两条超时计量 AC；承接退出条件的五条全部 `draft`（在域外）。**

```
$ for f in goals/AC-105[2-9]-*.md; do printf "%-8s %s\n" "$(grep -m1 '^id:' $f|sed 's/^id: //')" "$(grep -m1 '^status:' $f|sed 's/^status: //')"; done
AC-1052  draft
AC-1053  draft
AC-1054  draft
AC-1055  draft
AC-1056  draft
AC-1057  achieved
AC-1058  active
AC-1059  active
$ # in-scope 口径 = active|achieved|needs-human（goal-driver.ts:620-626 inScopeAcsOf）
IN-SCOPE AC-1057 achieved
IN-SCOPE AC-1059 active        # AC-1058 的 goal 字段不是 GOAL-927 ⇒ 不在域
```

在域这两条的题目都是 acceptance arm 的 `record timeoutMs`（声明 / 标定），与分支模型、init、driver 准入、真实交付无关；退出条件点名的五条一条都不在域内 ⇒ 判官给 `insufficient` 是**真阳性**，不是仪器故障（零读数方向的对照：同一 `inScopeAcsOf` 口径对 GOAL-920 / GOAL-926 都非零）。

**R2｜`draft` 不等于「工作没开始」：五条的判据在真载体上一直在跑，四条已有真 pass。**（`.quay/gate-events.jsonl` 全量、`gate=goal` 事件计数）

```
AC-1052  pass 60  fail 11  not-evaluated  5
AC-1053  pass 46  fail 25  not-evaluated  5
AC-1054  pass  8  fail 22  not-evaluated 46
AC-1055  pass 28  fail 43  not-evaluated  5
AC-1056  pass  0  fail 71  not-evaluated  5
```

量具 `scripts/analysis/goal927-branch-model-acceptance.mjs` 在 `author` / `develop` 上不存在、在 `goal/GOAL-927` 上存在（worktree `/data/home/yale/work/quay-worktrees/goal-GOAL-927`；上述 pass 事件的 `evaluationRoot` 正指向它、`treeSha=228dd3153251dfffd66ae3d60687351cf2453945`）。驱动只把 `active` 的 AC 翻 `achieved`（`goal-driver.ts:5183`，注释逐字：「⛔ 裁定 3：draft→active（激活）是人/manager 手动——本驱动不得把 draft（或 superseded/retired）AC 翻成 achieved」）⇒ 判据跑绿也翻不动 draft。这就是「判据长期 pass 而 AC 永远在域外」的形态。AC-1056 仍红（缺预构建产物 `plugin/vendor/quay/dist/quay.js`），它是真的没做完，不是本提案的靶子。

**R3｜今天挡住「只用两条超时 AC 关闭 GOAL-927」的只有一次语义采样，没有任何机械判据。**

`goal-driver.ts:5470`：`if (goal.status === "active" && goalFlipDecision(records, gid, { verdict: sufficiency }))`；`goalFlipDecision`（:660-662）= 全部在域 AC achieved ∧ `sufficiency === "covered"`；随后 `:5440` 的 `goalCloseBlockFromRecords` 再补三个闸（achieved-but-failing / 台账可读 / branch-mode 分支已并）。三者没有一条看「退出条件点名的 AC 是否达成」。

⇒ 一旦 AC-1059 的载体任务做完（当前 `gap-goal-ac-timeout-calibration-derived-from-measured-cost` 是 `ready`，AC-967 载体闸因此还不让 AC-1059 翻 achieved）且 `goal/GOAL-927` 并回 develop，关闭只差 `sufficiency === "covered"` 这一票——而它是 LLM 两次采样、按输入哈希缓存的**语义**判定（`goal-sufficiency-judge.ts`），不是机械判据。本提案补的正是这条机械判据。

**R4｜提议判据的七态控制（本轮实跑，命令可整段复现）**

```
$ bash controls.sh                              # 脚本正文见下；把它存到任意临时文件后运行
--- RED (live store) ---
UNMET: 5 of 5 exit-condition AC(s) not achieved by a real criterion run: not-in-scope:AC-1052:draft | … | not-in-scope:AC-1056:draft
EXIT=1
--- GREEN (fixture: 五条 active+achieved、各带激活后的带 treeSha pass 事件) ---
{"named":5,"achievedByCriterion":5,"ids":["AC-1052","AC-1053","AC-1054","AC-1055","AC-1056"]}
EXIT=0
--- M1 删掉 AC-1053 的 pass 事件（= 直接写 store 的替代形态） ---
UNMET: … no-criterion-pass:AC-1053
EXIT=1
--- M2 activation 晚于 pass（= 实现后于运行） ---
UNMET: … pass-predates-activation:AC-1054:2026-12-24T20:00:00.000Z<2026-12-25T00:00:00.000Z
EXIT=1
--- M3 pass 事件缺 payload.treeSha（= 未绑定被测源码身份） ---
UNMET: … unbound-identity:AC-1055:2026-12-24T20:00:00.000Z
EXIT=1
--- M4 台账删除（= 读不懂输入） ---
NOT-EVALUATED: gate ledger unreadable: ENOENT: no such file or directory, open '.quay/gate-events.jsonl'
EXIT=3
--- M5 缺 activatedAt ---
UNMET: … missing-activation-timestamp:AC-1056
EXIT=1
```

控制脚本（从任务体抽 §四 的 `criterion` 实跑，只在 `mktemp -d` 下写文件）：

```bash
set -u
T=$(mktemp -d)
CRIT=$(node -e 'const fs=require("fs");const Q=String.fromCharCode(39);const b=fs.readFileSync(process.argv[1],"utf8");const m=b.match(/```yaml\n([\s\S]*?)\n```/);const line=m[1].split("\n").find(l=>l.startsWith("criterion: "));let v=line.slice("criterion: ".length).trim();if(v.startsWith(Q)&&v.endsWith(Q))v=v.slice(1,-1);process.stdout.write(v)' tasks/gap-goal927-exit-condition1-ac-closure-provenance-uncovered.md)
mkdir -p "$T/fx/goals" "$T/fx/.quay"
cp goals/GOAL-927-*.md "$T/fx/goals/"
for i in 1052 1053 1054 1055 1056; do
  f=$(ls goals/AC-$i-*.md)
  sed -e 's/^status: draft$/status: achieved/' "$f" > "$T/fx/goals/$(basename "$f")"
  printf '\nactivatedAt: 2026-12-24T08:00:00.000Z\n' >> "$T/fx/goals/$(basename "$f")"
done
node -e '
const fs=require("fs");const out=[];
for(const id of ["AC-1052","AC-1053","AC-1054","AC-1055","AC-1056"])out.push(JSON.stringify({id:"e-"+id,item_id:id,pipeline_id:id,gate:"goal",actor:"goal-cli",verdict:"pass",timestamp:"2026-12-24T20:00:00.000Z",payload:{reason:"acceptance passed (exit 0)",durationMs:1200,treeSha:"228dd3153251dfffd66ae3d60687351cf2453945"}}));
fs.writeFileSync(process.argv[1],out.join("\n")+"\n")' "$T/fx/.quay/gate-events.jsonl"
echo "--- RED (live store) ---";             node -e "$CRIT"; echo "EXIT=$?"
echo "--- GREEN (fixture) ---";              ( cd "$T/fx" && node -e "$CRIT" ); echo "EXIT=$?"
cp -r "$T/fx" "$T/m1"; grep -v AC-1053 "$T/fx/.quay/gate-events.jsonl" > "$T/m1/.quay/gate-events.jsonl"
echo "--- M1 no pass event ---";             ( cd "$T/m1" && node -e "$CRIT" ); echo "EXIT=$?"
cp -r "$T/fx" "$T/m2"; for f in $T/m2/goals/AC-1054-*.md; do sed -i 's|^activatedAt: .*|activatedAt: 2026-12-25T00:00:00.000Z|' "$f"; done
echo "--- M2 pass predates activation ---";  ( cd "$T/m2" && node -e "$CRIT" ); echo "EXIT=$?"
cp -r "$T/fx" "$T/m3"; node -e 'const fs=require("fs");const p=process.argv[1];const rows=fs.readFileSync(p,"utf8").trim().split("\n").map(JSON.parse);for(const r of rows)if(r.item_id==="AC-1055")delete r.payload.treeSha;fs.writeFileSync(p,rows.map(r=>JSON.stringify(r)).join("\n")+"\n")' "$T/m3/.quay/gate-events.jsonl"
echo "--- M3 pass without treeSha ---";      ( cd "$T/m3" && node -e "$CRIT" ); echo "EXIT=$?"
cp -r "$T/fx" "$T/m4"; rm -f "$T/m4/.quay/gate-events.jsonl"
echo "--- M4 ledger absent ---";             ( cd "$T/m4" && node -e "$CRIT" ); echo "EXIT=$?"
cp -r "$T/fx" "$T/m5"; for f in $T/m5/goals/AC-1056-*.md; do sed -i '/^activatedAt:/d' "$f"; done
echo "--- M5 no activatedAt ---";            ( cd "$T/m5" && node -e "$CRIT" ); echo "EXIT=$?"
rm -rf "$T"
```

判据实测墙钟 0.06s（§四 声明 `timeoutMs: 30000`；AC-1059 的 60% 标定要求 < 18000ms ⇒ 余量充分）。

**R5｜去重（按机制，不按症状）**

- 机制层：仓库里没有任何脚本或判据断言「某 GOAL 退出条件点名的 AC 集合已进入在域、并各带判据出处达成」。`grep -rln '退出条件' plugin/scripts/*.ts` 的命中者中，只有 `goal-body-sections.ts` / `goal-sufficiency-judge.ts` 把退出条件**读进 prompt**，`goal-driver.ts` 从不比对「点名的 id」与「在域 / achieved 的 id」。

<!-- dedup-ref --> 相邻但在飞任务 `gap-goal927-exit-condition2-matrix-round-binding-uncovered`（needs-human）承接退出条件**第二句**（五臂报告的同轮同身份绑定 + 实现先于运行的次序），其 §二 明写不承接第一句；本任务只承接第一句，且不新增量具模式、不需要 `--bind` 实装 ⇒ 不是重复。事实更正：该任务正文提议的编号 `AC-1057` 已被一条不相关的超时 AC 占用，`AC-1058` / `AC-1059` / `AC-1060` 也已占用，若人采纳它须重定编号。

<!-- dedup-ref --> `gap-ac1044-goal927-draft-acs-activation-conflict`（needs-human）裁定的是「active goal 能否只持 draft AC」这条规则冲突（AC-1044 的谓词 vs AC-217 / 写面闸），不改 GOAL-927 的 AC 集合；本任务不改任何规则谓词，也不替它裁定。

<!-- dedup-ref --> 粒度：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches tasks/gap-goal927-exit-condition1-ac-closure-provenance-uncovered.md --touches goals/AC-1061-goal927-exit-condition-ac-closure-criterion.md --json` ⇒ `peers: []`、`mentions: []`，无合并候选（separate：独立验收面，且本任务不产出代码）。

### 二、未被覆盖的是哪一句（逐字）

GOAL-927 `## 退出条件` **第一句**，逐字（整行）：

AC-1052、AC-1053、AC-1054、AC-1055、AC-1056 均须由各自真实执行的 criterion 达成；不得以子任务 done 或分支已合并替代。

**为什么现有 AC 集合不覆盖它**：在域集合是 AC-1057 + AC-1059（R1）。AC-1057 断言「凡 shell out 的臂必须声明自己的 record timeoutMs」、AC-1059 断言「声明的 timeoutMs 须按实测成本标定」——两者都只谈**判据的计时元数据**，不谈这五条是否存在、是否在域、是否达成、达成是否来自一次真实判据运行。退出条件点名的五个 id 在在域集合里**一次都没出现**，所以「均须……达成 / 不得……替代」这条要求在在域面上没有任何承接（这正是充分性判官的输入口径：它只拿到在域 AC 的 id/title/expect）。

**已覆盖、⛔ 本提案不重复的部分**（写明是为了让裁定者看清这里只补一个洞）：

- 第二句（完整矩阵 + 同轮同身份绑定 + 实现先于运行）⇒ 由 R5 引的那条在飞任务承接；
- 第三句（独立派发审计者重读 Git 事实 + 至少一条真实隔离任务 worktree→验证→fan-in + 主检出 off-develop 且保留不冲突脏文件）⇒ AC-1056 的 `expect` 逐项承接；
- 第四句（真实 build 作为单独产物步骤、测试消费预构建产物、不嵌套 build）⇒ AC-1056 的 `expect` 承接（逐字含「Build is an explicit real artifact-producing step outside automated tests… tests consume prebuilt artifacts without nested build」）；
- 第五句（分支合回与发布由用户后定）⇒ 延后声明，不是判据。

**并纠正一条在先的判断**（硬规则 5b：修一处要核同族）：R5 引的那条的 §二 断言第一句「结构上已保证」，依据是「goal driver 只在 criterion exit 0 时把 AC 翻 achieved」。这在**驱动路径**上成立（`goal-driver.ts:5183`），但不足以让这句话成为可省略的：①`goal-store write --status achieved` 这条直接写路径明确在驱动守卫射程之外（`goal-driver.ts:679` 注释逐字：「人工/`goal-cli` 的直接关闭（`goal-store write --status achieved`）不在射程内」）⇒ 一条 AC 可以不带任何判据事件就变成 achieved；②载体闸还有 `unlinked` 逃生口（零 link 的 AC 只要判据 pass 即可翻 achieved，`goal-driver.ts:593`）；③更要紧的是**没有任何载体记录「这次 achieved 出自哪一次判据运行」**，读者只能从台账反推。⇒ 第一句不是自由度为零的恒真项，而是一条**没有仪器**的纪律——硬规则 9 的形态（守与不守无法区分 ⇒ 给它造产物）。

### 三、为什么提议的判据覆盖第一句（逐词对应）

| 退出条件里的词 | AC-1061 的具名取值 |
|---|---|
| AC-1052 … AC-1056（具名集合） | id 集合**从 GOAL-927 的 `## 退出条件` 原文解析**（⛔ 不硬抄五条；退出条件增删时判据自动跟随） |
| 均须……达成 | `not-in-scope:<id>:<status>` / `not-achieved:<id>:<status>`（带 status 原文，⛔ 不折成布尔） |
| 由各自真实执行的 criterion 达成 | `no-criterion-pass:<id>`（status=achieved 但台账里该 id 零 pass 事件 ⇒ 直接写 store 的形态在此具名被拒） |
| 不得以子任务 done 或分支已合并替代 | 判据只读 `goals/` 与 `.quay/gate-events.jsonl`，**完全不读 `tasks/` 的 done 状态与分支并入态** ⇒ 一条 done 的载体任务在结构上无法把它变绿 |
| 证据绑定被测源码/产物身份（第二句被引用的那一半） | `unbound-identity:<id>:<ts>` — pass 事件必须带 40-hex `payload.treeSha`（被测源码树身份） |
| 真实机制运行须发生在对应实现之后 | `missing-activation-timestamp:<id>` / `pass-predates-activation:<id>:<passTs><<activatedAt>` — 该 AC 的 `activatedAt` 是「实现已就位」的声明点，pass 必须晚于它 |
| 缺失 / 读不懂 | **独立第三态** `exit 3 NOT-EVALUATED`：goal store 不在 / GOAL-927 无退出条件节 / 退出条件不含任何 AC id / 台账不可读 / 台账里这五个 id 零 pass 事件 ⇒ 具名理由 + exit 3，⛔ 永不 exit 0，⛔ 不与 fail 同形（硬规则 3b） |

⛔ 它**不**判五臂的产品判决（不设第六臂、不重跑量具）、不判第二句的跨臂同轮绑定、不改 AC-1052..AC-1059 的判据、不做 draft→active 的激活（激活归人）。

### 四、提议的 AC 全文（人裁定采纳后写入 goal store；⛔ 本任务不创建）

```yaml
---
id: AC-1061            # 编号由人定：本轮现存最大为 AC-1060（硬规则 8：编号不得复用）
title: GOAL-927 退出条件点名的 AC 集合必须进入在域并各自由一次真实判据运行达成，子任务 done 与分支合并不能替代
status: draft          # 与 AC-1052..AC-1056 同形：先 draft；是否随五条一并激活归人
kind: criterion
goal: GOAL-927
criterion: 'const fs=require("fs"); const NL=String.fromCharCode(10); const gdir="goals"; if(!fs.existsSync(gdir)){console.error("NOT-EVALUATED: goal store absent under "+process.cwd());process.exit(3)} const recs={}; for(const f of fs.readdirSync(gdir)){if(!/^AC-.*[.]md$/.test(f))continue;const t=fs.readFileSync(gdir+"/"+f,"utf8");const id=(t.match(/^id:[ \t]*(AC-[0-9]+)/m)||[])[1];if(!id)continue;recs[id]={status:((t.match(/^status:[ \t]*([A-Za-z-]+)/m)||[])[1]||"(no-status)"),goal:((t.match(/^goal:[ \t]*(GOAL-[0-9]+)/m)||[])[1]||null),activatedAt:((t.match(/^activatedAt:[ \t]*([^ \t]+)/m)||[])[1]||null)}} const gfile=fs.readdirSync(gdir).filter(f=>/^GOAL-927[-].*[.]md$/.test(f))[0]; if(!gfile){console.error("NOT-EVALUATED: GOAL-927 record absent");process.exit(3)} const lines=fs.readFileSync(gdir+"/"+gfile,"utf8").split(NL); let start=-1;for(let i=0;i<lines.length;i++){if(/^##[ \t]*[^\n]*(退出条件|Exit conditions)/.test(lines[i])){start=i;break}} if(start<0){console.error("NOT-EVALUATED: GOAL-927 has no exit-conditions section");process.exit(3)} let end=lines.length;for(let i=start+1;i<lines.length;i++){if(/^## /.test(lines[i])){end=i;break}} const named=[...new Set((lines.slice(start+1,end).join(NL).match(/AC-[0-9]+/g)||[]))].sort(); if(named.length===0){console.error("NOT-EVALUATED: GOAL-927 exit conditions name no AC id");process.exit(3)} let raw=[];try{const fd=fs.openSync(".quay/gate-events.jsonl","r");const st=fs.fstatSync(fd);const len=Math.min(st.size,8*1024*1024);const buf=Buffer.alloc(len);fs.readSync(fd,buf,0,len,st.size-len);fs.closeSync(fd);raw=buf.toString("utf8").split(NL)}catch(e){console.error("NOT-EVALUATED: gate ledger unreadable: "+e.message);process.exit(3)} const lastPass={};let seen=0; for(const l of raw){if(!l)continue;let r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate!=="goal")continue;if(named.indexOf(r.item_id)<0)continue;if(r.verdict!=="pass")continue;seen+=1;const sh=(r.payload&&r.payload.treeSha)||"";const cur=lastPass[r.item_id];if(!cur||String(r.timestamp)>String(cur.timestamp))lastPass[r.item_id]={timestamp:String(r.timestamp),treeSha:(/^[0-9a-f]{40}$/.test(sh)?sh:null)}} if(seen===0){console.error("NOT-EVALUATED: ledger holds no pass event for any AC named in GOAL-927 exit conditions");process.exit(3)} const bad=[]; for(const id of named){const r=recs[id];if(!r){bad.push("missing:"+id);continue}if(r.goal!=="GOAL-927"){bad.push("wrong-goal:"+id+":"+r.goal);continue}if(["active","achieved","needs-human"].indexOf(r.status)<0){bad.push("not-in-scope:"+id+":"+r.status);continue}if(!r.activatedAt){bad.push("missing-activation-timestamp:"+id);continue}if(r.status!=="achieved"){bad.push("not-achieved:"+id+":"+r.status);continue}const ev=lastPass[id];if(!ev){bad.push("no-criterion-pass:"+id);continue}if(ev.treeSha===null){bad.push("unbound-identity:"+id+":"+ev.timestamp);continue}if(ev.timestamp<r.activatedAt){bad.push("pass-predates-activation:"+id+":"+ev.timestamp+"<"+r.activatedAt);continue}} if(bad.length){console.error("UNMET: "+bad.length+" of "+named.length+" exit-condition AC(s) not achieved by a real criterion run: "+bad.join(" | "));process.exit(1)} console.log(JSON.stringify({named:named.length,achievedByCriterion:named.length,ids:named}));'
expect: |
  Exit 0 only when EVERY AC id named in GOAL-927's own `## 退出条件` section is
  (a) in scope under the driver's own predicate (status in {active, achieved,
  needs-human} — the same predicate `inScopeAcsOf` uses; a draft id is named
  `not-in-scope`, never silently ignored), (b) `achieved`, (c) carries an
  `activatedAt` timestamp, and (d) has a `gate=goal` pass event in
  `.quay/gate-events.jsonl` whose timestamp is strictly later than that AC's
  `activatedAt` and whose `payload.treeSha` is a 40-hex source-tree identity.
  Every violation is named together with its observed value: `missing:` /
  `wrong-goal:` / `not-in-scope:<id>:<status>` / `missing-activation-timestamp:`
  / `not-achieved:<id>:<status>` / `no-criterion-pass:` / `unbound-identity:` /
  `pass-predates-activation:`. A DONE carrier task or a merged branch never makes
  this pass: the criterion reads only the goal store and the gate ledger, and an
  `achieved` status with no post-activation pass event is rejected by name (the
  direct-store-write substitution). NOT-EVALUATED is its own state (exit 3,
  distinct from both pass and fail) when the goal store is absent, GOAL-927 has
  no exit-conditions section, the section names no AC id, the ledger is
  unreadable, or the ledger holds no pass event for any named id. READ-ONLY:
  `git for-each-ref` and `git status --porcelain` are byte-identical before and
  after; no record, ref, ledger line or file is written or deleted. It does not
  re-judge any arm's product verdict, does not add a sixth arm, and does not
  activate any AC.
origin: GOAL-927 退出条件第一句（本任务 §二 逐字引用）在在域面上无任何承接：在域集合
  只有 AC-1057(achieved) 与 AC-1059(active) 两条 record timeoutMs 计量 AC，而该
  句点名的五条全部 draft、被判官的在域口径（goal-driver.ts:620-626 inScopeAcsOf）
  排除。goal-driver.ts:5470 的关闭路径只要求「全部在域 AC achieved ∧ sufficiency
  covered」，五个闸（goalCloseBlockFromRecords 的三个 + 判据那一条）没有一个看
  「点名的 AC 是否达成」⇒ 一旦 AC-1059 的载体做完且 goal 分支并回，关闭就只依赖
  一次 LLM 语义采样。2026-12-25 由 goal-sufficiency follow-up 立案（本任务）提出；
  AC 先 draft，⛔ 不造恒红/恒绿 stub。该句句面的逐字引用与各取值定义见本任务 §二 / §三。
timeoutMs: 30000       # 实测 0.06s；AC-1059 的 60% 标定要求 < 18000ms，余量充分
---
```

### 五、⛔ 诚实边界：只加一条 draft AC 不会改变 verdict

与 AC-1052..AC-1056 一样以 draft 立案 ⇒ 它同在域外，`inScopeAcsOf` 不收 ⇒ **机械短路仍在，充分性读数仍是 `insufficient`**。改变 verdict 只有两条路，且都归人：①把本条（与/或五条）激活进在域集合；②改退出条件文本——**本任务不建议** ②：退出条件并不比 Goal 该做的更多（四句各有承接者，见 §二），缺口在 AC 集合的**在域性**，不在退出条件的野心；把文本改宽会把真红改成绿，那是硬规则 3b 禁止的形态。

再加一层：AC-1061 若以 active 落地，它本身立即**红**（五条 draft）——这是**预期且有用**的：`goalAchievedFromRecords` 要求全部在域 AC achieved ⇒ 它把「只用两条超时 AC 关闭 GOAL-927」这条路机械堵死（R3），不再依赖一次 LLM 语义采样。

### 六、可证伪预测（用它检验本提案是否说中）

- 采纳并激活 ⇒ `sufficiencyCacheKey` 的输入（在域 AC 的 id/title/expect 有序列表）变化 ⇒ 必然重判；若语义判官**仍**给 `insufficient`，说明还有别的句子没承接（届时按同一手法再提），⛔ 不得读成「AC-1061 没写对」。
- 采纳但保持 draft ⇒ 下一周期 `insufficient` 不变（与 §五 一致）；若有人把「缓存里出现了新条目」读成「充分性已解决」，那是硬规则 4 的恒真读数。
- 判据的绿只可能在五条真达成时出现：R4 的绿控制证明 pass **可达**（不是结构性恒红），M1/M2/M3/M5 证明每一种替代/陈旧/无身份/无激活的形态都被**具名**拒绝，M4 证明「读不懂」不与 fail 同形。

### 七、立案当轮冻结的只读读数（供裁定后复算；⛔ 本任务不改它们）

```
# 2026-12-25 立案当轮，sha256
AC-1052  55a2e80d0e02f53ae47c51b4d98b1c9ec40d6c93c497b9ad7fed61db451d8f01
AC-1053  e9744a81efe1d015b3cd4aa8b34e020903a6c1746427b5ac7556b8d0e0fb0154
AC-1054  0fed54c90d529798a6a0c762e4944fd7260d8ec27987d6b626f67f87a8a36027
AC-1055  7d545454aff6cad1c43515c582a659aa2114994bbb3efc0f5f1200ce99857a89
AC-1056  7d199a86717cd3ece3d7c1bb07e518922ebe586b604bcc48624300c55952fffe
$ git log --oneline -1 -- goals/   → 871e3115f goals: AC-1060 status draft→active by cli:3584811
$ git status --porcelain goals/ | wc -l   → 0
```

## AC

- [ ] AC1｜**决策句唯一且可整行匹配。** `awk '/^## Proposal$/{f=1;next} f&&NF{print;exit}' tasks/gap-goal927-exit-condition1-ac-closure-provenance-uncovered.md` 的输出以 `**决策句（option (a)）**` 开头且含 `AC-1061`；该输出行整行在任务体中出现恰好一次（`grep -cxF "<该行>"` = 1）。任一不符 ⇒ exit 1。（贴两条命令与输出。）
- [ ] AC2｜**§二 的逐字引用必须是原文逐字、且只出现一次。** 从 GOAL-927 记录取 `## 退出条件` 首句（`awk` 取节后按第一个 `。` 截断），断言 `grep -cxF "<首句>" tasks/gap-goal927-exit-condition1-ac-closure-provenance-uncovered.md` = 1，且该首句确实存在于 GOAL-927 记录（`grep -cF "<首句>" goals/GOAL-927-*.md` ≥ 1）。⇒ 防「引用了但改了措辞」，也防同一句在本卷出现两处后各自漂移。（贴三条命令与输出。）
- [ ] AC3｜**§四 的 AC 文本结构可被 goal store 接收，判据单行、无单引号、自带界。** 跑下面这一条（逐字可复现），要求它打印 `AC3 PASS` 且 exit 0；它抽出任务体唯一的 yaml 代码块（去掉首末行的 frontmatter 定界符后整段解析）、断言八键齐备（`id`=AC-1061 / `title` / `status`=draft / `kind`=criterion / `goal`=GOAL-927 / `criterion` / `expect` / `origin`）、`criterion` 单行且不含单引号、并含九个具名取值与 `timeoutMs`：

```
node -e '
const fs=require("fs"), YAML=require("yaml"), Q=String.fromCharCode(39);
const b=fs.readFileSync("tasks/gap-goal927-exit-condition1-ac-closure-provenance-uncovered.md","utf8");
const blocks=[...b.matchAll(/```yaml\n([\s\S]*?)\n```/g)];
if(blocks.length!==1){console.error("AC3 FAIL: expected exactly one yaml block, got "+blocks.length);process.exit(1)}
const fm=blocks[0][1].split("\n");
if(fm[0]!=="---"||fm[fm.length-1]!=="---"){console.error("AC3 FAIL: yaml block is not frontmatter-delimited");process.exit(1)}
const o=YAML.parse(fm.slice(1,-1).join("\n"));
const keys=["id","title","status","kind","goal","criterion","expect","origin"];
const missing=keys.filter(k=>!(k in o));
const toks=["not-in-scope","not-achieved","no-criterion-pass","unbound-identity","pass-predates-activation","missing-activation-timestamp","missing:","wrong-goal","NOT-EVALUATED"];
const c=String(o.criterion);
const checks={keys:missing.length===0, id:o.id==="AC-1061", status:o.status==="draft", kind:o.kind==="criterion", goal:o.goal==="GOAL-927", singleLine:c.indexOf("\n")<0, noQuote:c.indexOf(Q)<0, ledger:c.includes("gate-events.jsonl")&&c.includes("goals"), tokens:toks.every(t=>c.includes(t)), timeout:Number(o.timeoutMs)>0};
console.log(JSON.stringify(checks));
const ok=Object.values(checks).every(Boolean);
console.log(ok?"AC3 PASS":"AC3 FAIL");process.exit(ok?0:1);
'
```

- [ ] AC4｜**判据七态控制可复现，且绿是可达的。** 原样运行 §一 R4 的控制脚本：live store ⇒ exit 1 且 stderr 含 `not-in-scope:AC-1052:draft` 与 `not-in-scope:AC-1056:draft`；绿 fixture ⇒ exit 0 且 stdout 含 `"named":5`；M1 ⇒ exit 1 含 `no-criterion-pass:`；M2 ⇒ exit 1 含 `pass-predates-activation:`；M3 ⇒ exit 1 含 `unbound-identity:`；M4 ⇒ exit 3 含 `NOT-EVALUATED`；M5 ⇒ exit 1 含 `missing-activation-timestamp:`。任一不符 ⇒ 把差异写进任务体并**保持未勾**。（这一条同时是本判据的可证伪证据：绿可达 ⇒ 红不是结构的。）
- [ ] AC5｜**⛔ 本任务没有动状态面（对 §七 冻结读数复算）。** 重新取：五条 `goals/AC-105[2-6]-*.md` 的 sha256 与 §七 逐条相等；`git log --oneline -1 -- goals/` 与 §七 相同；`git status --porcelain goals/` 为空。任一不等 ⇒ exit 1 并把差异写进任务体。（贴六条复算输出。）
- [ ] AC6｜**人的裁定（采纳 / 驳回并给可执行替代 / 明确接受 draft 期间 `insufficient` 是预期读数）已逐字记回本任务体，并引用 §一 R1 的读数与 §四 的编号**；该行只能由人 yale 写入（待外部）。

## DoD

**真实落地 = 人作出了可留痕的裁定，且（若采纳）AC-1061 真的以 `draft` 进了权威 store（`goal_get AC-1061` 可读回），并在同一次裁定里写清它与五条激活、以及与承接第二句的在飞任务的编号冲突如何处理** —— ⛔ 不是「任务体里写了一段待批的建议文本」就算完。

1. **裁定对象可核**：人对 §四 的 AC 文本作了 采纳 / 驳回并给可执行替代 / 明确接受「draft 期间 `insufficient` 是预期读数」三者之一，裁定文字逐字记回本任务体（引用 §一 R1 的读数与 §四 的编号）。
2. **拟被裁定的文本可用**：AC2 / AC3 的读数为真——不接受「看起来像判据」的散文。
3. **若采纳**：`goal_get AC-1061` 可读回该记录且 `status: draft`；同一裁定写清 ①是否与 AC-1052..AC-1056 一并激活（§五 的两种后果），②R5 引的那条在飞任务所提编号已被占用后的新编号。
4. **⛔ 不越权**：全程未写 goal store、未翻任何 GOAL/AC 状态、未创建载体、未派发工作；AC5 的复算与 `goals/` 空 diff 是这条的证据。
5. **若人裁定「接受 draft 期间 `insufficient` 为预期读数」**：本任务的目的转为**记录该裁定**——此后同一输入再次触发同一 follow-up 时，应当引用本任务而不是重新论证（可证伪：同一 `sufficiencyCacheKey` 的重复出现仍是可读读数，它不是「已解决」）。

## Dark axis (ADR-007)

- L_G / L_D：仍暗。本任务只新增一条任务记录与一段提案文本，不新增/移动生产模块或依赖边。若采纳，AC-1061 的判据是 `node -e` 内联读（goal store + 台账尾），不新增 `plugin/scripts/*.ts` ⇒ 不触发 capability-catalog / outline / laydown 三道注册闸，也不移动 L_D / L_G。

## Touches

- tasks/gap-goal927-exit-condition1-ac-closure-provenance-uncovered.md
- goals/AC-1061-goal927-exit-condition-ac-closure-criterion.md (new)（人裁定采纳后新建；本任务 ⛔ 不创建）
无代码面：本提案不改 `plugin/`、`packages/` 或 `scripts/`，因此没有配套测试文件；判据自带的七态控制由 §一 R4 的脚本承载。
