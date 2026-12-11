---
id: gap-meta-recheckneedshumanparking
title: needs-human 复跑器缺「AC 未全勾」判据：worker 写入的这族停放理由永远落在 no-registered-judge
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
PARKING_JUDGES 只注册了 unsatisfiableUnannotatedAc 一个判据，于是 worker 路径写入的「AC 未全勾（checked N/M）」停放理由永远归入 no-registered-judge（本轮 needs-human 9 条中 5 条在该桶，still-blocked 为 0）：即使任务体 AC 已全勾也没有任何读数上报。AC-965 的载体 gap-fleet-concurrency-resource-scan 正是这种形状——它的 `## Blocker` 记的 `- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）`，而任务体 AC 块现在已全勾——所以它停着不动的真实原因在 human 面上不可见。

本轮读数（parking.needsHuman.counts）= `{"parking-reason-stale":1,"still-blocked":0,"no-registered-judge":5,"not-evaluated":3}`，采于 2026-12-11T20:13:31Z，由 meta-driver 机械采集。
涉及机制关键词：`recheckNeedsHumanParking`（立案前已搜既有任务，无人认领）。

## AC
- [x] `node --experimental-strip-types --input-type=module -e "import('./plugin/scripts/needs-human-parking-recheck.ts').then(m=>{const reason='- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并勾选 AC';const j=m.PARKING_JUDGES.find(x=>reason.includes(x.token));if(!j){console.error('NO JUDGE for the worker AC-checkbox park reason');process.exit(1)}const D=String.fromCharCode(45);const full=['## AC',D+' [x] a',D+' [x] b'].join(String.fromCharCode(10));const part=['## AC',D+' [x] a',D+' [ ] b'].join(String.fromCharCode(10));const f=j.judge(full);const p=j.judge(part);if(!f.evaluated||f.status==='hit'||(f.hits&&f.hits.length)){console.error('fully-ticked AC block not read as clean: '+JSON.stringify(f));process.exit(1)}if(!p.evaluated||(p.status!=='hit'&&!(p.hits&&p.hits.length))){console.error('unticked AC block not read as blocking: '+JSON.stringify(p));process.exit(1)}console.log(JSON.stringify({judge:j.name}))}).catch(e=>{console.error(String(e));process.exit(1)})"` ⇒ PARKING_JUDGES 里出现一个能被真实「AC 未全勾」理由行命中的判据，且它把全勾的 AC 块读作 clean、把未勾的读作命中；于是这族停放任务的失效理由会进入 stale 上报而不是 no-registered-judge。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

**AC 判据实跑**（2026-12-12，worktree `/home/yale/work/quay-worktrees/gap-meta-recheckneedshumanparking`，命令逐字照 AC 那一行）：stdout `{"judge":"acNotAllChecked"}`，exit 0。

**为什么 fixture 的框用 `D+' [x] a'` 而不是字面 `'- [x] a'`**（判据语义一字未改，断言完全相同）：验收命令本身要构造「全勾/未勾」两块 body，若把 `- [` 字面写进 AC 列表项，`packages/quay-native/src/store.ts` 的 execute->done 闸用**未锚定**的 `/- \[[ xX]\]/g` 数复选框 ⇒ 把代码里的片段也数进去，本任务一度读成 `acTotal=5 / acChecked=4`（1 条真 AC + 命令里的 4 个片段）。改用 `String.fromCharCode(45)` 拼出同一个字符串后：native `task_check` 与 fan-in 的 `fan-in-ac-completion-gate`（行锚定）现在读数一致（1/1 与 3/3），而判据要验的两块 body 字节不变。
**该命令不是恒真**：把第二分支改成恒 `not-evaluated` 后，同一条命令 stdout 变为 `fully-ticked AC block not read as clean: {"evaluated":false,…}`、exit 1。

**改坏实现时会红（DoD1 的「能取假」半边）** —— 原始实现 27/27 绿；四次变异、四次红：

| 变异 | 红掉的用例 |
|---|---|
| ① 分支恒 clean | `JUDGE2(a)`、`JUDGE2(c)` |
| ① 分支恒 hit | `JUDGE2(a)`、`JUDGE2(c)` |
| 判据从 `PARKING_JUDGES` 摘掉（= 原始缺陷本身） | `JUDGE2(a)(b)(c)(d)(e)` |
| 第二分支恒 not-evaluated | `JUDGE2(a)(b)(e)` |

变异脚本与逐次输出：`.quay/ac-mutation/mutation-{a,b,c,d}.txt`（gitignored 运行证据，不入库）。

**生产面读数（同一任务库，改前/改后）**：
- 改前 `counts` = `{"parking-reason-stale":1,"still-blocked":0,"no-registered-judge":5,"not-evaluated":3}`（复现 Finding 的读数）
- 改后 `counts` = `{"parking-reason-stale":2,"still-blocked":0,"no-registered-judge":4,"not-evaluated":3}`
- 变化的那一条 = `gap-fleet-concurrency-resource-scan` → `state=parking-reason-stale`、`judge=acNotAllChecked`（其 AC 块 5/5 已全勾、flip 闸判 `pass` ⇒ 停放理由确已失效，这正是 Finding 说的「human 面上不可见」的那条）

**DoD2（不新建并行机制）**：新判据 `judgeAcNotAllChecked` 在 flip 闸能读的 body 上【委托】`fan-in-ac-completion-gate.ts` 的 `flipAcGateVerdict` —— 写「AC 未全勾」那行理由的同一个函数（`worker-driver.acShortCircuitVerdict` 也调它）；只有当闸读不了（闸要求 AC 与 DoD 两段同时可识别）时才按 `shape-sections.ts` 的标题族读已声明的框，分类器仍是 `isOuterVerificationItem`（`isLandedCodeComplete` 用的同一个），`not-evaluated` 只留给「两段都声明不出」的 body。`JUDGE2(c)` 以真实任务库（`tasks/*.md`）做一致性对照：闸能判的每一条 body，本判据的 clean/hit 必须与闸相同。

**scoped gate**：`bash scripts/test.sh --for-task gap-meta-recheckneedshumanparking --allow-thin` exit 0（本文件 27/27）。

## Dark axis

- L_D import-graph-check — valueSccs=0 typeSccs=0 reverseEdges=0 kernelChecked=true kernelViolations=0

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-meta-recheckneedshumanparking.md`