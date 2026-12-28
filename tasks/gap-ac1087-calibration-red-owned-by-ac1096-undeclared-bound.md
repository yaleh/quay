---
id: gap-ac1087-calibration-red-owned-by-ac1096-undeclared-bound
title: AC-1087 的全店成本标定现在只剩一条红：AC-1096 被 60000ms 默认界杀死且未声明 timeoutMs；修已在
  gap-meta-goals-ac-1096 worktree 备好但未进 develop，且声明界必须清掉全历史
  maxDurationMs=60060.9ms（≥100102ms）才算标定过
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
depends_on:
  - gap-meta-goals-ac-1096
goal_ac: AC-1087
---
## Finding

本轮读数逐字来自本检出实跑（不是转述，也不是台账窗口）：

`node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json` → **exit 1**

```json
{"acRecords":416,"measured":151,"judged":166,"undeclaredKill":1,"over60":0,
 "bad":["AC-1096 was killed at the gate bound (not-evaluated (timeout): acceptance timed out after 60000ms (killed) — set the r) and declares no timeoutMs"],
 "producedBy":"goal-store:ledger-rebuild","ledgerBytesScanned":314474077,
 "carrierUpdatedAt":"2026-12-28T19:00:35.356Z"}
```

`.quay/goal-ac-cost-calibration.json` 里的 AC-1096 条目：`maxDurationMs=60060.894812`、`durationSamples=15`、`killCount=4`、`declaredTimeoutMsAtKill=null`、`lastKillAt=2026-12-28T18:55:55.648Z`。`goals/AC-1096-no-goal-931-ac-recorded-achieved-may-be-refuted-by-its-own-c.md` 在**本检出与 develop 两处都没有 `timeoutMs`**，criterion 仍是自指那一版（枚举 status=achieved 的 GOAL-931 AC、对每条跑它的 criterion，而它自己就在这个集合里 ⇒ 递归 ⇒ 被闸门按 60000ms 默认界 SIGKILL）。

**为什么此前两条 claiming AC-1087 的 `done` 任务没有让这条 AC 保持为真。** `gap-ac1087-goal-ac-cost-calibration-store-wide` 建的是**载体 + 判定器**（把「被界杀死且未声明 timeoutMs」变成全历史可查的一条持久判定），`gap-meta-readaccostcalibration` 修的是载体缺席的可归因性。两者都已落地，而且**正在按设计工作——本轮这条红正是它们抓出来的**，不是它们失效。判定器只能**报**红，不能替**主体**（AC-1096）声明界。⇒ 本轮的缺口是「主体修复没有落地」，不是判定器回归。

**主体修复已存在但没进 develop。** `gap-meta-goals-ac-1096`（status `ready`，AC/DoD 已勾）在其 worktree `/data/home/yale/work/quay-worktrees/gap-meta-goals-ac-1096` @ `903782703` 的父提交 `22cec9d12`（`goals: AC-1096 field:criterion,expect,origin,timeoutMs`）里把 criterion 改成 SELF 排除 + 38s 墙钟预算，并声明 `timeoutMs: 120000`。该 commit 不在 develop 上（`git show develop:goals/AC-1096-*.md` 仍无 `timeoutMs`），所以本轮判据仍红。其机械 fan-in 停在第 2 步——`.quay/fan-in-gap-meta-goals-ac-1096-wk-prod-anchor.log` 末行是 `candidate-base ... baseSha=d3bb53d41`，之后没有 step；登记的 worker pid 2853203 已不存在。

**为什么「声明一个 timeoutMs」本身不足以让 AC-1087 转绿（本任务必须量的那一条）。** 载体是**全历史**派生：`maxDurationMs=60060.894812` 是被杀那一次留下的永久读数，不会因为以后跑得快而下降。arm ② 判 `maxDurationMs >= bound*0.6`，所以 AC-1096 的声明界必须 `> 60060.894812/0.6 = 100101.5ms`（≥100102ms）才清得掉。现成的 `120000` 满足（60060.9/120000 = 50.05%，余量 49.95%）；而任何「沿用旧 60s 默认值」的声明（例如 `timeoutMs: 60000`）会继续红。⇒ 复验必须同时读「声明存在」与「声明相对**全历史最大耗时**留出 ≥40% 余量」，不能只看 exit 0 就以为标定过了。

<!-- dedup-ref --> 关联但不重复：`gap-meta-goals-ac-1096`（在飞 ready）拥有主体修复与它的落地；`gap-ac1087-goal-ac-cost-calibration-store-wide` 与 `gap-meta-readaccostcalibration`（均 done）拥有判定器与载体归因。本任务只收「两者的合成状态」：依赖落地后 AC-1087 的判据在本店 exit 0，且这个绿是**测量**（两条臂都能取假）。`task-granularity-advice.ts` 对本任务 Touches 返回 `peers: []`、`mentions: []`，故不并入上述任一任务（判据对象不同：它们分别测「判定器存在」与「AC-1096 终止」，本任务测「标定在全店层面为真」）。

## Acceptance Criteria

- [x] `node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json` ⇒ exit 0，且 JSON 里 `undeclaredKill:0`、`over60:0`、`bad:[]`；读数必须是本检出 `--root .`（生产载体 `.quay/goal-ac-cost-calibration.json` + 真 `goals/`），⛔ 不接受 fixture 根
- [x] 两臂负控制（同一份真店副本，各自只改一处），证明上一条的绿是测量而不是空转：① 删掉副本 `goals/AC-1096-*.md` 的 `timeoutMs:` 行 ⇒ 同一条 checker exit 1 且 `violations` 含 `{id:"AC-1096",arm:"undeclared-kill"}`；② 把该行改成 `timeoutMs: 60000`（等于旧默认界）⇒ exit 1 且 `violations` 含 `{id:"AC-1096",arm:"over-60"}`。命令：`node -e 'const fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");
const mk=(tag,mut)=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),"ac1087-neg-"+tag+"-"));
fs.cpSync("goals",path.join(root,"goals"),{recursive:true});fs.mkdirSync(path.join(root,".quay"),{recursive:true});
fs.copyFileSync(".quay/goal-ac-cost-calibration.json",path.join(root,".quay","goal-ac-cost-calibration.json"));
const f=fs.readdirSync(path.join(root,"goals")).find(n=>/^AC-1096-.*\.md$/.test(n));
if(!f){console.error("NOT-EVALUATED: no AC-1096 record in the store");process.exit(3)}
const p=path.join(root,"goals",f);const before=fs.readFileSync(p,"utf8");const after=mut(before);
if(after===before){fs.rmSync(root,{recursive:true,force:true});console.error("NOT-EVALUATED: mutation was a no-op on "+f+" — the real store lacks the field this arm needs (run the repair first)");process.exit(3)}
fs.writeFileSync(p,after);
const r=cp.spawnSync(process.execPath,["--no-warnings","--experimental-strip-types","plugin/scripts/goal-ac-cost-calibration-check.ts","--root",root,"--json"],{encoding:"utf8",maxBuffer:67108864});
fs.rmSync(root,{recursive:true,force:true});
let j=null;try{j=JSON.parse(r.stdout)}catch(e){}
return {status:r.status,undeclaredKill:j&&j.undeclaredKill,over60:j&&j.over60,violations:(j&&j.violations)||[],stderr:String(r.stderr||"").slice(0,300)}};
const a=mk("strip",s=>s.replace(/^timeoutMs:.*\r?\n/m,""));
const b=mk("default",s=>s.replace(/^timeoutMs:.*$/m,"timeoutMs: 60000"));
const named=(v,arm)=>Array.isArray(v.violations)&&v.violations.some(x=>x.id==="AC-1096"&&x.arm===arm);
const bad=[];
if(a.status!==1||!named(a,"undeclared-kill"))bad.push("arm 1 (strip timeoutMs) => exit "+a.status+" violations "+JSON.stringify(a.violations)+" stderr "+a.stderr);
if(b.status!==1||!named(b,"over-60"))bad.push("arm 2 (timeoutMs: 60000) => exit "+b.status+" violations "+JSON.stringify(b.violations)+" stderr "+b.stderr);
if(bad.length){console.error("UNMET: negative control did not behave as required:\n"+bad.join("\n"));process.exit(1)}
console.log(JSON.stringify({arm1:{status:a.status,undeclaredKill:a.undeclaredKill,violations:a.violations.map(x=>x.id+":"+x.arm)},arm2:{status:b.status,over60:b.over60,violations:b.violations.map(x=>x.id+":"+x.arm)}}))'`
- [x] 生产面（真实 gate 入口，不是手搓 harness）：`node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1096 --root .` 在**该记录自己声明的界内返回裁决**（`status !== null`，不是被杀），且 wall `< 0.6 × 声明界`（落地后的声明应为 120000ms ⇒ `< 72000ms`）——即声明界是**真界**而不是为躲判定器写的纸面值。命令：`node -e 'const fs=require("fs"),cp=require("child_process");
const f=fs.readdirSync("goals").find(n=>/^AC-1096-.*\.md$/.test(n));
if(!f){console.error("NOT-EVALUATED: no AC-1096 record in goals/");process.exit(3)}
const m=/^timeoutMs:\s*([0-9]+)\s*$/m.exec(fs.readFileSync("goals/"+f,"utf8"));
if(!m){console.error("UNMET: AC-1096 declares no numeric timeoutMs, so its gate still runs at the default bound");process.exit(1)}
const declared=Number(m[1]);const t0=Date.now();
const r=cp.spawnSync(process.execPath,["--no-warnings","--experimental-strip-types","packages/quay/bin/quay.ts","goal","gate","AC-1096","--root",process.cwd()],{encoding:"utf8",maxBuffer:67108864,timeout:declared});
const wall=Date.now()-t0;
if(r.status===null){console.error("UNMET: the real gate entry point KILLED AC-1096 at its declared "+declared+"ms (wall "+wall+"ms) — the declaration is a paper bound, not a calibrated one");process.exit(1)}
const pct=100*wall/declared;
if(!(pct<60)){console.error("UNMET: the real gate run took "+wall+"ms of its declared "+declared+"ms = "+pct.toFixed(1)+"% — no 40% headroom; raise the declaration to a bound this run actually leaves 40% of");process.exit(1)}
console.log(JSON.stringify({verdictExit:r.status,wallMs:wall,declaredTimeoutMs:declared,percentOfBound:Number(pct.toFixed(1)),stderrTail:String(r.stderr||"").slice(-300)}))'`

## Definition of Done

- [x] 三条 AC 实跑通过，**逐字**输出（exit code + JSON，含采集时刻）贴进 `## Evidence`；⛔ 不写「已通过」而留下可复核读数
- [x] 依赖 `gap-meta-goals-ac-1096` 已 `done` 但 `git show develop:goals/AC-1096-*.md` 里仍无 `timeoutMs`（即落地是空的、修复只停在 worktree）⇒ 由本任务把它落地：**复用**其提交 `22cec9d12` 里的判据文本与 `timeoutMs: 120000`（⛔ 不重写判据文本、⛔ 不自己发明另一个界），经 goal store 写面落到 develop，然后重跑三条 AC
- [x] 声明界必须清掉**全历史**最大耗时：`declared > maxDurationMs/0.6`（当前 `60060.894812/0.6 ⇒ ≥100102ms`）。若落地后的声明界不满足（例如沿用旧默认 `60000`），把它改成满足该不等式的最小值并记录「原界 → 新界 → 三读数」；⛔ 为凑绿把界改大到远超声明的意义（例如 `>600000`）——界必须是这条判据真会用到的时间尺度
- [x] ⛔ 不改 `goals/AC-1087-*.md` 的 criterion / expect（那是本任务要服从的判据，不是它可以改的对象）；⛔ 不改 `plugin/scripts/goal-ac-cost-calibration-check.ts` 与 `packages/quay/src/core/goal-ac-cost-calibration.ts` 的判定语义
- [x] 不新建并行检查器/机制：判定入口仍是 `plugin/scripts/goal-ac-cost-calibration-check.ts`（正本注释已钉「一个实现，两个消费者」）
- [x] 若载体本身变暗（checker 报 `CAUSE=carrier-*`，exit 3），那是 `gap-meta-readaccostcalibration` 的归因范围，本任务只记录读数并 park `needs-human`，⛔ 不手写/伪造 `.quay/goal-ac-cost-calibration.json`

## Evidence

采集时刻 `2026-12-28T19:10Z`（本地 2026-12-29 03:10），worktree `gap-ac1087-calibration-red-owned-by-ac1096-undeclared-bound` @ `ad09237ff` = `develop` @ `ad09237ff`（已 merge develop）。逐条实跑，逐字粘贴。

### 前置读数 — DoD ② 的前提先量再动手（结论：前提已经为假）

```
$ git -C /data/home/yale/work/quay merge-base --is-ancestor 22cec9d12 develop ; echo "ancestor_exit=$?"
ancestor_exit=0
$ git show develop:goals/AC-1096-no-goal-931-ac-recorded-achieved-may-be-refuted-by-its-own-c.md | grep -n '^timeoutMs:'
131:timeoutMs: 120000
$ git diff --stat develop 22cec9d12 -- goals/AC-1096-no-goal-931-ac-recorded-achieved-may-be-refuted-by-its-own-c.md
(空输出 = 两处逐字节相同)
```

⇒ **DoD ② 的前提不成立**：`gap-meta-goals-ac-1096`（status `done`）准备好的那份修复（判据文本 + `timeoutMs: 120000`，提交 `22cec9d12`）**已经在 develop 上**，其 fan-in 的机械停摆（`.quay/fan-in-…-wk-prod-anchor.log` 停在 `candidate-base`）是立案时的快照，落地发生在立案与派发之间。因此：

- 本任务**没有**对 `goals/AC-1096-*.md` 做任何写入——本分支相对 develop 对该文件的 diff 为空（见下）；
- **没有**重写判据文本、**没有**另发明一个界；「原界 → 新界」都是 `120000`，因为 `22cec9d12` 声明的 120000 本来就清得掉全历史最大耗时（见 DoD ③ 的算术）；
- 「修已备好但未进 develop」这条标题与 Finding 描述的**症状**（AC-1087 唯一红 = AC-1096 未声明界）在本轮确实消失了：AC ① 现为 exit 0 / `undeclaredKill:0` / `over60:0` / `bad:[]`。

### AC ① — 全店标定 `--root .` ⇒ exit 0

worktree 根（carrier 是生产 `.quay/goal-ac-cost-calibration.json` 的**逐字节副本**：源/副本 `sha256` 均为 `1188b076fbc6895b98bbaa7859d6a1cf54b687a7fc7af4e85dcfcda8968bd55d`，`mtime 2026-12-29 03:00:35 +0800`）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json
{
  "acRecords": 417,
  "measured": 152,
  "judged": 166,
  "undeclaredKill": 0,
  "over60": 0,
  "bad": [],
  "violations": [],
  "producedBy": "goal-store:ledger-rebuild",
  "ledgerBytesScanned": 314474077,
  "carrierUpdatedAt": "2026-12-28T19:00:35.356Z",
  "unreadableRecords": [],
  "orphanEntries": 0
}
EXIT=0
```

生产根同读数（cwd = `/data/home/yale/work/quay`，`--root .`，**只读**：该 checker 无写路径，本轮未向主检出写任何文件）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json
{ "acRecords": 417, "measured": 152, "judged": 166, "undeclaredKill": 0, "over60": 0, "bad": [], "violations": [],
  "producedBy": "goal-store:ledger-rebuild", "ledgerBytesScanned": 314474077,
  "carrierUpdatedAt": "2026-12-28T19:00:35.356Z", "unreadableRecords": [], "orphanEntries": 0 }
EXIT=0
carrier_sha256=1188b076fbc6895b98bbaa7859d6a1cf54b687a7fc7af4e85dcfcda8968bd55d
carrier_mtime=2026-12-29 03:00:35.355440818 +0800
goals_records=485
```

两处读数逐字段相同（worktree 在合并 develop 之前是 `71346f24b`、`goals/` 少 AC-1097 ⇒ `acRecords:416`；合并到 `ad09237ff` 后 417，与生产根一致）。

### AC ② — 两臂负控（同一份真店副本，各自只改一处）⇒ 两条臂都取假

```
$ node -e '…(AC ② 原文命令，逐字未改)…'
{"arm1":{"status":1,"undeclaredKill":1,"violations":["AC-1096:undeclared-kill"]},
 "arm2":{"status":1,"over60":1,"violations":["AC-1096:over-60"]}}
EXIT=0
```

⇒ 删掉 `timeoutMs:` 行 ⇒ checker exit 1 且 `violations` 点名 `AC-1096:undeclared-kill`；改成 `timeoutMs: 60000`（= 旧默认界）⇒ exit 1 且点名 `AC-1096:over-60`。两条臂都不是空转：AC ① 的绿正是靠「声明存在」与「声明留 ≥40% 余量」两件事同时成立。

### AC ③ — 生产面（真实 gate 入口，不是手搓 harness）

```
$ node -e '…(AC ③ 原文命令，逐字未改；declared 从 goals/AC-1096-*.md 读出 = 120000)…'
{"verdictExit":0,"wallMs":21628,"declaredTimeoutMs":120000,"percentOfBound":18,"stderrTail":""}
EXIT=0
```

同一次 gate 落下的**裁决**（worktree `.quay/gate-events.jsonl` 末条，未被杀、非 null）：

```
{"id":"572f921e-fef6-4dcd-aa02-2636d59f8a09","item_id":"AC-1096","pipeline_id":"AC-1096","gate":"goal",
 "actor":"goal-cli","verdict":"pass","timestamp":"2026-12-28T19:10:45.189Z",
 "payload":{"reason":"acceptance passed (exit 0)","durationMs":21094.972145,
 "evaluationRoot":"/data/home/yale/work/quay-worktrees/gap-ac1087-calibration-red-owned-by-ac1096-undeclared-bound",
 "treeSha":"583dbc7691c3e3fe7280ac5a66954977fbb181ae"}}
```

⇒ wall 21628ms / 声明界 120000ms = 18.0%，远低于 60% 上限；声明界是**真界**（该 gate 在修前正是被 60000ms 默认界 SIGKILL 的那条）。

### DoD ③ — 声明界清掉**全历史**最大耗时（carrier `acs["AC-1096"]` 读数）

```
$ node -e '…读 .quay/goal-ac-cost-calibration.json…'
{"maxDurationMs":60060.894812,"durationSamples":15,"killCount":4,"lastKillAt":"2026-12-28T18:55:55.648Z",
 "declaredTimeoutMsAtKill":null,"declaredTimeoutMs":120000,
 "threshold_max_over_0_6":100101.49135333333,"thresholdSatisfied":true,
 "ratio_pct":50.05,"headroom_pct":49.95}
```

⇒ `120000 > 60060.894812/0.6 = 100101.49`（余量 49.95%，超过 arm ② 要求的 40%）。三读数：**全历史最大耗时 60060.894812ms → 声明界 120000ms → 占用 50.05%**。界未改动（原界 = 新界 = 120000）。

### DoD ④⑤⑥ 与一处外部写入披露

- 本分支对 `goals/AC-1087-*.md`、`plugin/scripts/goal-ac-cost-calibration-check.ts`、`packages/quay/src/core/goal-ac-cost-calibration.ts` **零改动**；未新建检查器/机制（判定入口仍是那一个文件，一个实现两个消费者）。
- carrier 未被判 `carrier-*`：`producedBy=goal-store:ledger-rebuild`、`updatedAt=2026-12-28T19:00:35.356Z`、可解析。干净 worktree 首次实跑确实得到 `CAUSE=carrier-absent` / exit 3（`.quay` 为空，gitignored 载体不随 worktree 创建），所以 AC ① 的 worktree 读数用的是生产 carrier 的逐字节副本（上列 SHA），生产根读数用的则是原生文件本身；两者一致。
- **外部写入披露**：`docs/analysis/pec-013-evidence/check-output.txt` 于 03:09:36 被本任务之外的 PEC-013 探针进程改写进本 worktree（`root=` 行指向本 worktree）。该文件不在 Touches、与本任务无关，已在提交前 `git checkout --` 还原，未进入本分支任何提交。

## 暗轴（ADR-007）

- L_G：该轴仍暗,理由:本轮只读判定器、生产载体与生产 gate 入口（`goals/AC-1096-*.md` 的 `timeoutMs: 120000` 已由 22cec9d12 落在 develop 上，故本任务对该文件零写入），并只改本条任务体，不新增、移动或删除任何模块或 import 边，L_D/L_G 没有可测对象，故两轴仍暗而不是读数为零

## Touches

- `goals/AC-1096-no-goal-931-ac-recorded-achieved-may-be-refuted-by-its-own-c.md`
- `tasks/gap-ac1087-calibration-red-owned-by-ac1096-undeclared-bound.md`