---
id: gap-goal-next-not-evaluated-self-describing
title: goal next 的非评估读数自述出处与年龄：`servedFrom`（round/ts/ageMs）+ `consecutiveNotEvaluated`
status: ready
labels:
  - gap
  - goal-driver
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-953
---
## Proposal

**机制现状（实测，非推断）**：`goal next` 的非评估读数只有**一个**生产者——`packages/quay/src/cli/goal.ts` 的 `readGoalNextCarrier()`（`:400`）与它的打印点（`:752`）；`grep -rn "no-projection" packages/ plugin/ scripts/ | grep -v dist` 命中且仅命中这一处源码（其余两处是构建产物）。该分支返回 `{state:"not-evaluated", reason}`，`--json` 打印 `{evaluated:false, cause:"no-projection", reason:"round <N> carries goal-next as not-evaluated: <cause>"}`——**只有轮号，没有时间戳、没有年龄、没有「已连续几轮」**。

**本轮实测（2026-12-07）**：`--round-log` 指向一条 {round:5, ts:now−1h, goal-next:evaluated:false} 的记录时，exit 3，stdout 逐字为 `{"evaluated":false,"cause":"no-projection","reason":"round 5 carries goal-next as not-evaluated: goal-list-unreadable"}`，`servedFrom` / `consecutiveNotEvaluated` 均缺席。生产载体同形：本仓 `.quay/goal-round.jsonl` 里最新携带 `goal-next` fact 的记录是 round 5、ts `2026-12-07T00:14:24.529Z`——读面无法区分「本轮刚没算出来」与「已经冻了十几个小时」。

**为什么这是缺陷而不是缺特性（硬规则 4c）**：年龄这个量**在源头就有**——`computeRoundRecord` 给每条轮记录都写 `ts`（`plugin/scripts/quality-gate-driver.ts:4290` 追加到 carrier），`readGoalNextCarrier` 手上正握着整条 `rec`；它在返回值里只留下 `round`，把 `ts` 丢在了到达读面之前。不是算不出，是**没带出来**；于是 `evaluated:false` 的「刚红」与「红了半天」同形（硬规则 3b 的同形失败）。同理，「连续几轮」可由同一次 tail 读得到，不需要新载体。

**改法（单一生产者；⛔ 不建并行读器 / 并行命令 / 并行命令面）**：

1. `not-evaluated` 分支带上被服务记录的出处与连续计数：`--json` 对象新增 `servedFrom: {round, ts, ageMs}` 与 `consecutiveNotEvaluated`；`evaluated` / `cause` / `reason` 三键**语义与取值不变**（⛔ 不重写既有键），exit code 仍为 3。
2. `ageMs = Date.now() − Date.parse(rec.ts)`（非负）；记录**没有**可解析的 `ts` ⇒ `servedFrom.ts: null` 且 `servedFrom.ageMs: null`——⛔ 不回落 `0` 或 `Date.now()`（那会把「没测到」伪装成「刚发生」，硬规则 3b）。
3. `consecutiveNotEvaluated` = 从被服务的记录起**沿 log 记录向后**数「携带 `goal-next` fact 且该 fact 不是 `evaluated:true`」的轮记录条数，**遇到第一条 `evaluated:true` 即停**；**不携带 `goal-next` fact 的轮（停机/截断）既不计入也不打断**——与 `readGoalNextHistory` 的同一条过滤规则一致，⛔ 不得写成第二套语义。**按记录计数，⛔ 不按 round 号**：round 号在驱动重启后会重排（生产载体里 `5,4` 之后紧跟 `30,29`），按号会得到假的断裂。
4. 落点：连续计数是对同一 carrier 的跨轮问题，按 `packages/quay/src/core/goal-round-carrier.ts` 头注释（「每个跨轮问题都需要前几轮记录」「两处 tail reader 就是硬规则 5b 的漂移」）放进**该模块**并被 CLI 消费；CLI 继续复用同一次 tail 读的结果，⛔ 不再写第二份 tail walker。`--round-log` 覆盖路径与缺省路径**走同一个函数**。
5. 人读路径（不带 `--json`）的 stderr 也要自述何时与连续几轮，形如：`goal next NOT-EVALUATED: <原 reason> (served from round <N> at <ISO ts>, <h>h old — consecutive not-evaluated rounds: <K>)`；ts 不可用 ⇒ `at unknown time, age unknown`。
6. ⛔ 红线：`evaluated:true` 路径的 stdout **必须仍是 rows 数组**（AC-935 的判据按数组解析，AC-943 的 `unchangedRounds` 在行上）。本次只动 `not-evaluated` 分支的对象形状。

<!-- dedup-ref -->
先例（三件均已 **done**，机制各不相同，⛔ 不并入、也不重开）：`gap-meta-readgoalnextcarrier` 把**同一轮** `goal-ring` 的失败 reason 追加进同一个 `reason` 串；`gap-goal-next-unchanged-rounds-escalation`（AC-943）在**行**上带 `unchangedRounds`（针对某个 AC 行、依赖 driver 写 fact）；`gap-goal-next-projection`（AC-935）建的是投影本身与读面。本次补的是**轮级读面**的出处与年龄，**driver 写 fact 的一侧完全不动**。

## Touches

- `packages/quay/src/cli/goal.ts`
- `packages/quay/src/core/goal-round-carrier.ts`
- `packages/quay/test/goal-round-carrier.test.mjs`
- `tasks/gap-goal-next-not-evaluated-self-describing.md`

## AC

- [x] GOAL-914/AC-953 的接受判据本身实跑通过（本任务是该 AC 的子任务；此命令逐字取自 AC-953 的 `criterion`，⛔ 不改写）：`node -e 'const fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");const d=fs.mkdtempSync(path.join(os.tmpdir(),"gn-"));const p=path.join(d,"r.jsonl");fs.writeFileSync(p,JSON.stringify({round:5,ts:new Date(Date.now()-3600e3).toISOString(),run_id:"probe",facts:[{name:"goal-next",value:{evaluated:false},state:"not-evaluated",reason:"goal-list-unreadable"}]})+"\n");const r=cp.spawnSync("node",["--experimental-strip-types","packages/quay/bin/quay.ts","goal","next","--root",".","--json","--round-log",p],{encoding:"utf8"});if(r.status!==3){console.error("expected exit 3 for a not-evaluated projection, got "+r.status+": "+r.stdout);process.exit(1)}let j;try{j=JSON.parse(r.stdout)}catch(e){console.error("not-evaluated path did not print JSON: "+r.stdout);process.exit(1)}const s=j.servedFrom||{};if(j.evaluated!==false||typeof s.round!=="number"||!Number.isFinite(Date.parse(s.ts))||typeof s.ageMs!=="number"||s.ageMs<0||typeof j.consecutiveNotEvaluated!=="number"||j.consecutiveNotEvaluated<1){console.error("not-evaluated projection is not self-describing: "+r.stdout);process.exit(1)}console.log(JSON.stringify({round:s.round,ageMs:s.ageMs,consecutiveNotEvaluated:j.consecutiveNotEvaluated}))'`
- [x] 连续计数按**记录**数、遇 `evaluated:true` 停、无 `goal-next` fact 的轮既不计入也不打断（一条记录在中间当干扰项：naive「数全部非评估记录」得 4、按 round 号断得 1，正确实现得 3）：`node -e 'const fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");const d=fs.mkdtempSync(path.join(os.tmpdir(),"gn-streak-"));const f=path.join(d,"r.jsonl");const now=Date.now();const row={goal:"GOAL-001",ac:"AC-001",gapState:"world-gated",owner:"world",action:{kind:"wait",reason:"x"},streakKey:"world-gated|wait|x",unchangedRounds:2,unchangedRoundsEvaluated:true,escalated:false};const ne=(round,ago)=>({round,ts:new Date(now-ago).toISOString(),run_id:"p",facts:[{name:"goal-next",value:{evaluated:false},state:"not-evaluated",reason:"goal-list-unreadable"}]});const recs=[ne(2,9000e3),{round:3,ts:new Date(now-7200e3).toISOString(),run_id:"p",facts:[{name:"goal-next",value:{evaluated:true,rows:[row]},state:"verified",reason:"ok"}]},ne(4,5400e3),ne(5,3600e3),{round:99,ts:new Date(now-2700e3).toISOString(),run_id:"p",facts:[{name:"goal-ring",value:{goalCount:1},state:"verified",reason:"truncated round, no goal-next fact"}]},ne(6,1800e3)];fs.writeFileSync(f,recs.map(r=>JSON.stringify(r)).join("\n")+"\n");const r=cp.spawnSync("node",["--experimental-strip-types","packages/quay/bin/quay.ts","goal","next","--root",d,"--json","--round-log",f],{encoding:"utf8"});if(r.status!==3){console.error("expected exit 3, got "+r.status+": "+r.stdout);process.exit(1)}let j;try{j=JSON.parse(r.stdout)}catch(e){console.error("not JSON: "+r.stdout);process.exit(1)}const s=j.servedFrom||{};if(s.round!==6||j.consecutiveNotEvaluated!==3){console.error("consecutiveNotEvaluated must count backwards over goal-next-carrying records, stop at the first evaluated round, and neither count nor break on a round with NO goal-next fact: "+r.stdout);process.exit(1)}if(!(typeof s.ageMs==="number"&&s.ageMs>=1800e3&&s.ageMs<2400e3)){console.error("servedFrom.ageMs does not measure the frozen projection: "+JSON.stringify(s));process.exit(1)}console.log(JSON.stringify({round:s.round,ageMs:s.ageMs,consecutiveNotEvaluated:j.consecutiveNotEvaluated}))'`
- [x] 负控制：被服务的记录**没有**可解析的 `ts` 时，`servedFrom.ts` 与 `servedFrom.ageMs` 都是 `null`（⛔ 不是 0 / 不是虚构的 now），`servedFrom.round` 照常是数字、exit 仍为 3：`node -e 'const fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");const d=fs.mkdtempSync(path.join(os.tmpdir(),"gn-nots-"));const f=path.join(d,"r.jsonl");fs.writeFileSync(f,JSON.stringify({round:9,run_id:"p",facts:[{name:"goal-next",value:{evaluated:false},state:"not-evaluated",reason:"goal-list-unreadable"}]})+"\n");const r=cp.spawnSync("node",["--experimental-strip-types","packages/quay/bin/quay.ts","goal","next","--root",d,"--json","--round-log",f],{encoding:"utf8"});if(r.status!==3){console.error("expected exit 3, got "+r.status+": "+r.stdout);process.exit(1)}let j;try{j=JSON.parse(r.stdout)}catch(e){console.error("not JSON: "+r.stdout);process.exit(1)}const s=j.servedFrom||{};if(s.round!==9){console.error("servedFrom.round does not name the served record: "+r.stdout);process.exit(1)}if(s.ts!==null||s.ageMs!==null){console.error("a record with NO usable ts must report ts/ageMs null, never a fabricated 0/now: "+JSON.stringify(s));process.exit(1)}console.log(JSON.stringify({round:s.round,ts:s.ts,ageMs:s.ageMs}))'`
- [x] 回归红线：`evaluated:true` 路径的读面契约不变——`node --test packages/quay/test/goal-analysis.test.mjs` 全绿（该文件逐项断言 stdout 是 rows **数组**、每行带 `unchangedRounds` 与 `dispatch`；本任务立案时基线实测 26/26 pass）。⛔ 若为让本任务变绿而改该测试，即失败。
- [x] 真实载体臂（硬规则 4 推论三：读到生产载体，⛔ 不用自造记录冒充）：判据从 `.quay/goal-round.jsonl` 尾部（末 2MiB、只取完整行）**逐字**取出最新一条携带 `goal-next` 且非 `evaluated:true` 的记录，喂给 `goal next --json`，要求 `servedFrom.round` / `servedFrom.ts` **等于该记录自己的值**、`servedFrom.ageMs` 与 `now − ts` 相差 <10 分钟、`consecutiveNotEvaluated ≥ 1`；尾部取不到这样的记录 ⇒ exit 1（**仪器无输入**，⛔ 不得当通过）：`node -e 'const fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");const src=".quay/goal-round.jsonl";const st=fs.statSync(src);const start=Math.max(0,st.size-2*1024*1024);const buf=Buffer.alloc(st.size-start);const fd=fs.openSync(src,"r");try{fs.readSync(fd,buf,0,buf.length,start)}finally{fs.closeSync(fd)}let lines=buf.toString("utf8").split("\n");if(start>0)lines.shift();let rec=null;for(let i=lines.length-1;i>=0;i--){if(!lines[i].trim())continue;let j;try{j=JSON.parse(lines[i])}catch(e){continue}const f=(j.facts||[]).find(x=>x&&x.name==="goal-next");if(!f)continue;const v=f.value||{};if(v.evaluated===true)break;rec=j;break}if(!rec){console.error("production carrier tail carries no not-evaluated goal-next record — the instrument has no input");process.exit(1)}const d=fs.mkdtempSync(path.join(os.tmpdir(),"gn-prod-"));const f2=path.join(d,"r.jsonl");fs.writeFileSync(f2,JSON.stringify(rec)+"\n");const r=cp.spawnSync("node",["--experimental-strip-types","packages/quay/bin/quay.ts","goal","next","--root",d,"--json","--round-log",f2],{encoding:"utf8"});if(r.status!==3){console.error("production not-evaluated record did not exit 3: "+r.status+": "+r.stdout);process.exit(1)}let j;try{j=JSON.parse(r.stdout)}catch(e){console.error("not-evaluated path did not print JSON: "+r.stdout);process.exit(1)}const s=j.servedFrom||{};const age=Date.now()-Date.parse(rec.ts);if(s.round!==rec.round||s.ts!==rec.ts){console.error("servedFrom does not name the production record: "+JSON.stringify(s)+" vs round="+rec.round+" ts="+rec.ts);process.exit(1)}if(!(typeof s.ageMs==="number"&&s.ageMs>=0&&Math.abs(s.ageMs-age)<600000)){console.error("servedFrom.ageMs does not measure the production record age: "+JSON.stringify(s));process.exit(1)}if(typeof j.consecutiveNotEvaluated!=="number"||j.consecutiveNotEvaluated<1){console.error("no consecutiveNotEvaluated on the production reading: "+r.stdout);process.exit(1)}console.log(JSON.stringify({round:s.round,ts:s.ts,ageMs:s.ageMs,consecutiveNotEvaluated:j.consecutiveNotEvaluated}))'`
- [x] 人读路径（不带 `--json`）的 stderr 也自述何时与连续几轮：exit 3 且 stderr 同时包含被服务记录的**ISO `ts` 原文**与 `consecutive not-evaluated rounds: 1`：`node -e 'const fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");const d=fs.mkdtempSync(path.join(os.tmpdir(),"gn-err-"));const f=path.join(d,"r.jsonl");const ts=new Date(Date.now()-3600e3).toISOString();fs.writeFileSync(f,JSON.stringify({round:5,ts,run_id:"p",facts:[{name:"goal-next",value:{evaluated:false},state:"not-evaluated",reason:"goal-list-unreadable"}]})+"\n");const r=cp.spawnSync("node",["--experimental-strip-types","packages/quay/bin/quay.ts","goal","next","--root",d,"--round-log",f],{encoding:"utf8"});if(r.status!==3){console.error("expected exit 3, got "+r.status+": "+r.stdout);process.exit(1)}if(!r.stderr.includes(ts)){console.error("human path does not name WHEN the projection was served: "+r.stderr.slice(0,300));process.exit(1)}if(!/consecutive not-evaluated rounds: 1/.test(r.stderr)){console.error("human path does not name how many rounds in a row the projection has been missing: "+r.stderr.slice(0,300));process.exit(1)}console.log(r.stderr.trim())'`
- [x] 新增的测试落在**既有**载体上：上面 AC1/AC2/AC3/AC6 四臂对应的断言写进 `packages/quay/test/goal-round-carrier.test.mjs`，复用它已有的 `runGoalNext` 子进程 helper 与 `roundRecord` 夹具（⛔ 不为本任务另建第二份 fixture 生成器，硬规则 5b）；该文件 `node --test packages/quay/test/goal-round-carrier.test.mjs` 全绿。

## DoD

- [x] AC 全部实勾：AC1 打印 `{"round":5,"ageMs":≈3600000,"consecutiveNotEvaluated":1}`、AC2 打印 `consecutiveNotEvaluated:3`、AC5 打印一条**真实生产记录**的 `{round,ts,ageMs,consecutiveNotEvaluated}`——三条原始输出逐字贴进任务（⛔ 只写「已通过」）。
- [x] 判据能取假（负控制已实测，非声称）：立案当轮（改动前）同一条 AC1 命令 exit 1 并打印 `not-evaluated projection is not self-describing: {"evaluated":false,"cause":"no-projection","reason":"round 5 carries goal-next as not-evaluated: goal-list-unreadable"}`；AC2/AC3/AC5/AC6 同样 exit 1，AC4 基线 26/26 绿。AC5 改动前已实测**选中**生产记录 round 5 / ts `2026-12-07T00:14:24.529Z`，证明该臂读的是真载体而非自造 fixture。
- [x] 单一生产者没有被复制（硬规则 5b，落痕不是承诺）：`grep -rn "no-projection" packages/ plugin/ scripts/ | grep -v dist` 仍**只**命中 `packages/quay/src/cli/goal.ts`；`grep -rn "readRoundLogTail" packages/quay/src` 的调用点数不因本次增加；连续计数在 `packages/quay/src/core/goal-round-carrier.ts` 内，CLI 只消费。
- [x] 生产读面读数（落地后、非 fixture）：在任务 worktree 用**主检出的真实 carrier** 跑一次 `node --experimental-strip-types packages/quay/bin/quay.ts goal next --json --root <main-checkout> --round-log <main-checkout>/.quay/goal-round.jsonl`，把 exit code 与 stdout 贴进任务。若那一刻驱动已恢复成 `evaluated:true`，则贴出该读数并**同时**贴 AC5 的真实记录臂作为替代证据，⛔ 不得用自造记录替代生产读数。
- [x] `scripts/test.sh --for-task gap-goal-next-not-evaluated-self-describing` green（worktree 内按需先重建 gitignored 的 `dist`；`PREBUILT_DIST_MISSING` 是环境前置不是本任务的绿）。
- [x] L_G：该轴仍暗,理由:本次只在既有 `readGoalNextCarrier` 的 not-evaluated 返回值里补出它已握在手上的 `ts` 与一个同 tail 内的计数，不新增模块/依赖边（计数落在既有 `core/goal-round-carrier.ts`），无新增可测的 L_D/L_G 读数，故未重跑 archguard。

## Evidence

**执行轮（worker，2026-12-07 UTC）— 下列均为本 worktree 实跑原始输出，⛔ 非转述。**

E1（AC1 / GOAL-914-AC-953）exit 0：
`{"round":5,"ageMs":3600220,"consecutiveNotEvaluated":1}`

E2（AC2）exit 0：
`{"round":6,"ageMs":1800208,"consecutiveNotEvaluated":3}`

E3（AC3 负控制）exit 0：
`{"round":9,"ts":null,"ageMs":null}`

E4（AC4 回归红线）`node --test packages/quay/test/goal-analysis.test.mjs` → `tests 26 / pass 26 / fail 0`。

E5（AC5 真实载体臂，生产 `.quay/goal-round.jsonl` 末 2MiB）exit 0：
`{"round":2,"ts":"2026-12-07T06:13:27.676Z","ageMs":253920,"consecutiveNotEvaluated":1}`
选中的是该 carrier 里由 quality-gate-driver 真实写入的 round 2 记录（ts 逐字 `2026-12-07T06:13:27.676Z`），`servedFrom.round`/`servedFrom.ts` 与记录自身相等，`ageMs` 与 `now − ts` 相差远小于 10 分钟。

E6（AC6 人读路径，stderr）exit 3：
`goal next NOT-EVALUATED: round 5 carries goal-next as not-evaluated: goal-list-unreadable (served from round 5 at 2026-12-07T05:07:55.220Z, 1.0h old — consecutive not-evaluated rounds: 1)`

E7（AC7 新增测试载体）`node --test packages/quay/test/goal-round-carrier.test.mjs` → `tests 13 / pass 13 / fail 0`（新增 AC1/AC2/AC3/AC3b/AC6 五臂，复用既有 `goalNext` 子进程 helper 与 `roundRecord` 夹具；未新建 fixture 生成器）。

E8（DoD2 判据能取假 — 本执行轮用主检出=develop 改动前代码实测，非转述）：
- AC1 → exit 1，`not-evaluated projection is not self-describing: {"evaluated":false,"cause":"no-projection","reason":"round 5 carries goal-next as not-evaluated: goal-list-unreadable"}`
- AC2 → exit 1，`consecutiveNotEvaluated must count backwards over goal-next-carrying records, …` + 同一 not-self-describing JSON
- AC3 → exit 1，`servedFrom.round does not name the served record` + 同一 JSON
- AC6 → exit 1，`human path does not name WHEN the projection was served: goal next NOT-EVALUATED: round 5 carries goal-next as not-evaluated: goal-list-unreadable`
- AC4 → 基线 `tests 26 / pass 26 / fail 0`
- AC5 断言侧：同一条真实生产记录喂给改动前代码，stdout 只有 `{evaluated:false,cause,reason}`，`servedFrom`/`consecutiveNotEvaluated` 均缺席 ⇒ 该断言确实能取假。

E9（DoD3 单一生产者，本 worktree 实测）：
- `grep -rn "no-projection" packages/ plugin/ scripts/ | grep -v dist` → 1 行：`packages/quay/src/cli/goal.ts:807`
- `grep -rn "readRoundLogTail" packages/quay/src` → 调用点仍为 2 个（`packages/quay/src/cli/goal.ts:416`、`packages/quay/src/core/goal-round-carrier.ts:117`），未新增 tail walker
- 连续计数实现位于 `packages/quay/src/core/goal-round-carrier.ts` 的 `goalNextNotEvaluatedProvenance`，CLI 只消费其返回值；行解析与 `readGoalNextHistory` 共用同一个 `parseRoundRecordLine`（硬规则 5b：不写第二套过滤语义）

E10（DoD4 生产读面，落地后、非 fixture；在任务 worktree 用主检出的真实 carrier）exit 3，stdout：
```
{
  "evaluated": false,
  "cause": "no-projection",
  "reason": "round 2 carries goal-next as not-evaluated: 未评估（cause=goal-list-unreadable）——⛔ 不是「没有下一步」 — same round's goal-ring is failed: list failed: goal-store list failed (exit null): ",
  "servedFrom": {
    "round": 2,
    "ts": "2026-12-07T06:13:27.676Z",
    "ageMs": 259896
  },
  "consecutiveNotEvaluated": 1
}
```
stderr（人读）：`goal next NOT-EVALUATED: round 2 carries goal-next as not-evaluated: … (served from round 2 at 2026-12-07T06:13:27.676Z, 0.1h old — consecutive not-evaluated rounds: 1)`

E11（DoD5 scoped 门）`bash scripts/test.sh --for-task gap-goal-next-not-evaluated-self-describing --allow-thin` → exit 0（scoped 静态检查全绿；测试 `86 pass / 0 fail`，其中含 `goal-round-carrier.test.mjs` 13/13）。`worker-driver --verify-run` → `{"classification":"green","exitCode":0,"mustFix":[]}`。

**执行说明（时间相关读数，供复核）**：立案时生产载体最新 goal-next 记录为 round 5 / `evaluated:false`；04:29–06:09 之间驱动恢复成 `evaluated:true`，AC5 的「仪器无输入」分支在此期间一度触发（实测 exit 1，`production carrier tail carries no not-evaluated goal-next record — the instrument has no input`）；06:13 之后载体重新出现真实 not-evaluated 记录（round 2），AC5 与 DoD4 均以那一刻的真实生产记录通过，⛔ 未用自造记录替代。

## Needs-Human

**执行 2026-12-07T04:05:25.290Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[生产读面读数（落地后、非 fixture）：在任务 worktree 用**主检出的真实 carrier** 跑一次 `node --experimental-strip-types packages/quay/bin/quay.ts goal next --json --root <main-checkout> --round-log <main-checkout>/.quay/goal-round.jsonl`，把 exit code 与 stdout 贴进任务。若那一刻驱动已恢复成 `evaluated:true`，则贴出该读数并**同时**贴 AC5 的真实记录臂作为替代证据，⛔ 不得用自造记录替代生产读数。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T04:38:34.122Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[生产读面读数（落地后、非 fixture）：在任务 worktree 用**主检出的真实 carrier** 跑一次 `node --experimental-strip-types packages/quay/bin/quay.ts goal next --json --root <main-checkout> --round-log <main-checkout>/.quay/goal-round.jsonl`，把 exit code 与 stdout 贴进任务。若那一刻驱动已恢复成 `evaluated:true`，则贴出该读数并**同时**贴 AC5 的真实记录臂作为替代证据，⛔ 不得用自造记录替代生产读数。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）