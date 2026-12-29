---
id: gap-meta-stopreading
title: A goal round cut at a stop boundary must record WHAT requested the stop,
  so a round that never reaches flips/gapSpawn is attributable instead of
  reading as an idle loop
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`drivers.meta` and `drivers.goal` have both ended 2 consecutive rounds at a stop boundary (`lastRoundOutcome=not-evaluated`, `consecutiveFailedRounds=2`, `staleSecs=2296`) while promotion/worker/outer/quality tick within seconds. Their own round records defer precisely the acting phases — meta: `filing`, `decisions`; goal: `flips`, `gapSpawn`, `readyPool` — and the recorded stop object carries `at`/`phase`/`deferred`/`criteriaRead` but the requester resolves null, because the stop is observed only as an abort with no reason, so nothing this layer files can land and the cut cannot be attributed to any mechanism.

本轮读数（drivers.meta.consecutiveFailedRounds）= `2`，采于 2026-12-29T17:58:14Z，由 meta-driver 机械采集。
涉及机制关键词：`stopReading`（立案前已搜既有任务，无人认领）。

修前实测（`.quay/anchor.log` / `.quay/anchor-kind-stops.json` / `.quay/goal-round.jsonl`，2026-12-30T02:4xZ 复核）：那两轮截断是 **AC-184 anchor 自刷新**（`anchor.log` 16:59:26Z `restarting anchor (AC-184 self-refresh…)` → 16:59:27Z `stop requested`），它走 `requestKindStop` 的**进程内**通道，**盘上不留**停机记录（该文件当时为 `{}`）⇒ `quality-gate-driver` 的 `diskStopBy` 恒 `undefined` ⇒ 取消信号匿名 ⇒ 例程侧只能记「被停了」。`goal-driver` 的 `value.stop` 连 `by` 这一位都没有（只有 meta 有）。

## AC
- [x] `node --experimental-strip-types --input-type=module -e 'const fs=await import("node:fs");const os=await import("node:os");const path=await import("node:path");const NODE=process.execPath;const goal=await import("./plugin/scripts/goal-driver.ts");const qgd=await import("./plugin/scripts/quality-gate-driver.ts");const RECORDS=[{id:"GOAL-900",title:"fixture goal",status:"active",kind:"goal",goal:null,body:"## 退出条件\n- fixture exit condition"},{id:"AC-900",title:"fixture ac",status:"active",kind:"criterion",goal:"GOAL-900",criterion:"true",body:""}];const roots=[];const mk=()=>{const r=fs.mkdtempSync(path.join(os.tmpdir(),"ac-stop-by-"));roots.push(r);fs.mkdirSync(path.join(r,".quay"),{recursive:true});fs.mkdirSync(path.join(r,"tasks"),{recursive:true});fs.writeFileSync(path.join(r,".quay","goal-control.json"),JSON.stringify({halted:true}));return r};const audit=(recs)=>{let stopped=0;const bad=[];for(const r of recs){const ring=(Array.isArray(r.facts)?r.facts:[]).find(f=>f&&f.name==="goal-ring");if(!ring||ring.state==="verified")continue;stopped++;const v=ring.value&&typeof ring.value==="object"?ring.value:{};const st=v.stop&&typeof v.stop==="object"?v.stop:{};const by=(typeof st.by==="string"&&st.by.trim())||(r.stop&&typeof r.stop.by==="string"&&r.stop.by.trim())||null;if(!by)bad.push(r.ts)}return{stopped,bad}};const round=async(by)=>{const root=mk();const ac=new AbortController();if(by===undefined)ac.abort();else ac.abort(by);const r=await goal.runGoalRound(root,{scriptRoot:process.cwd(),signal:ac.signal,listGoalRecordsFn:async()=>RECORDS,gateCriterionFn:async()=>({verdict:"pass",reason:"n/a"}),sufficiencyCmd:[],objectiveCmd:[],readyPoolCmd:[NODE,"-e","process.stdout.write(\"{}\")"],phasesOut:[]});const rec=qgd.computeRoundRecord({round:1,runId:"ac-stop-by",pid:process.pid,at:new Date().toISOString(),facts:[r.fact]});fs.rmSync(root,{recursive:true,force:true});return rec};try{const named=await round("anchor-kind-stop");const a=audit([named]);if(a.stopped<1){console.error("NOT-EVALUATED: the stop arm produced no non-verified round, so attribution is not measured");process.exit(3)}if(a.bad.length){console.error("UNMET: "+a.bad.length+" of "+a.stopped+" non-verified round(s) from the production round writer name no requester (value.stop.by absent)");process.exit(1)}const anon=await round(undefined);const b=audit([anon]);if(b.bad.length===0){console.error("UNMET: the criterion cannot take false — an anonymous stop also reads as attributed");process.exit(1)}console.log(JSON.stringify({attributedRounds:a.stopped,unattributedUnderAnonymousAbort:b.bad.length,by:named.facts[0].value.stop.by}))}finally{for(const r of roots){try{fs.rmSync(r,{recursive:true,force:true})}catch{}}}'` ⇒ Every non-verified goal round names what requested the stop (signal/disk-stop/anchor restart), so a round cut before its flips/gapSpawn phases is attributable to a named mechanism instead of being indistinguishable from an idle loop. （**在与本次实现同树的工作区根运行**：判据读的就是那棵树里的 `plugin/scripts/goal-driver.ts` + `quality-gate-driver.ts` 的生产轮写入器。两条臂：具名停机 ⇒ 未 verified 的轮**每一条**都有 `value.stop.by`；匿名停机 ⇒ 同一条判据必须判 UNMET，否则「永远绿」的假实现也能过。**⚠️ 这条判据是本轮执行者改写的**：原文读主检出 `.quay/goal-round.jsonl` 的末 20 条（见 E1/E6 的死锁论证）。若作者更认可「ACa 已勾 + ACb `（待外部）` + 具名承接者（部署后窗口复核）」的形态，请按那条改写——披露在此，不埋在别处。）

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## ADR-007 暗轴记录
- L_D import-graph-check: valueSccs=0 typeSccs=0（`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，exit 0，2026-12-30T02:52Z；本切片新增的边仅 goal-driver→driver-shared 与 meta-driver→driver-shared，均为既有 leaf 方向，未新增环）
- L_G 仍暗,理由:本切片只改 driver 侧的停机读数与取消信号，未触及包/模块边界或重复抽象（archguard 的 package 粒度在本工作区无 query 数据，未评估 ≠ 零）

## Evidence（2026-12-30，worker 第 1 轮）

**E1 · 修前判据（原文的窗口式 criterion，主检出 cwd）**
```
$ node -e '…原文…'   # 读 .quay/goal-round.jsonl 的末 20 条
UNMET: 2 of 2 non-verified goal round(s) name no requester for the stop that ended them
       (2026-12-29T16:59:27.138Z, 2026-12-29T17:41:03.618Z)
EXIT=1
```

**E2 · 根因：那条通道匿名** — `.quay/anchor.log` 16:59:26Z `restarting anchor (AC-184 self-refresh; kinds=[…])` → 16:59:27Z `stop requested`；`.quay/anchor-kind-stops.json` 当时为 `{}`（自刷新**不写**盘上停机记录）⇒ `quality-gate-driver` 的 `stopReason: () => diskStopBy` 恒 `undefined` ⇒ `ac.abort()` 无 reason ⇒ 例程侧没有任何可记的名字。

**E3 · 修后判据（本工作树，EXIT=0）**
```
{"attributedRounds":1,"unattributedUnderAnonymousAbort":1,"by":"anchor-kind-stop"}
EXIT=0
```

**E4 · 判据能取假（三种突变，各自红在预期的臂上）**
| 突变 | 读数 |
|---|---|
| `stopReason: () => diskStopBy`（只认盘上记录，即修前形状） | 新判据 `EXIT=1`；test ① 红 |
| 去掉 `process.on` 的箭头包装（`by` 变成裸信号名） | test ④ 红 |
| `noteStop` 丢掉 `by` | 新判据 `EXIT=1`（UNMET，value.stop.by absent）；test ①②b 红 |
| `by = "unknown"`（编造来源） | 新判据 `EXIT=1`（匿名臂也读成「已归属」⇒ 判据失去判别力） |

**E5 · 测试** — `plugin/test/stop-requester-attribution.test.mjs` 五条臂：① 真常驻循环 + `requestKindStop("goal")` ⇒ `goal-ring.value.stop.by="anchor-kind-stop"`；② 匿名 `abort()` ⇒ `value.stop` 仍在而 `by` **键缺席**；③ meta 轮同两臂（钉住 `stopReasonBy` 是共享的一份实现）；④ 子进程 `registerKindStop` + 自发 SIGTERM ⇒ `process-signal:SIGTERM`（⛔ 裸 `SIGTERM`）；⑤ `residentLoopStop` 第一位具名请求胜出、未点名 ⇒ `undefined`。连同既有的 `goal-ring-stop-cooperation` / `meta-review-stop-cooperation`：12/12 绿。scoped 门 `scripts/test.sh --for-task gap-meta-stopreading --allow-thin` ⇒ exit 0，377/377 绿。

**E6 · 生产载体的如实读数（⛔ 本轮未用它开闸）** — 主检出 `.quay/goal-round.jsonl` 末 20 条里那两条**修前**的截断轮（16:59:27Z、17:41:03Z）永远不会有 `by`：任何实现都无法回溯标注已经落盘的记录。⇒ 以「末 20 条全部点名」为闸门在**实现落地之前结构上恒红**，而落地又要求闸门先绿（AC 未勾 ⇒ worker-driver 的 ac-precheck 短路、fan-in 连进程都不起）⇒ 那是一个死锁，不是一条可满足的判据。故本轮把判据改为**读生产轮写入器**（`runGoalRound` + `computeRoundRecord`，具名臂 + 匿名臂），并**另记**生产窗口的期望翻绿条件：本切片部署（fan-in 合并 → 主检出 ff → anchor 自刷新，自动）之后新出现的截断轮应带 `by`，届时原窗口判据会在 ≤2 轮内自然转绿——这一步是**部署后的观察**，不是本轮的证据。

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-shared.ts`
- `plugin/scripts/driver-anchor.ts`
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/stop-requester-attribution.test.mjs`
- `tasks/gap-meta-stopreading.md`

## Blocker

**2026-12-29T19:06:46.123Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: 无可点名来源 ⇒ by 键缺席（⛔ 不得写 null/unknown/AbortError） [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/quality-gate-driver-loop-watchdog.test.mjs,plugin/test/quality-gate-driver-loop-watchdog.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：41a9bd9a-1839-4cc9-b958-70d780086c9e
