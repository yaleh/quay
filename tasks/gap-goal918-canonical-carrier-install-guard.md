---
id: gap-goal918-canonical-carrier-install-guard
title: GOAL-918 AC-977 载体安装闸：任务 worktree 写出的载体（blob 只存在于在飞分支）覆盖了 canonical 载体 ⇒
  写入路径必须拒绝 root≠目的工作区
status: ready
labels:
  - gap
  - defect
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-977
---
## Proposal

（一）本轮读数（2026-12-29T01:46Z，主检出 `/data/home/yale/work/quay`，`author` 分支）

AC-977 判据此刻 exit 1，stderr 逐字：

```
carrier was produced by plugin/scripts/throughput-ab.ts@c09d75f0480a but the producer on disk is 0b9d01435803 -> re-measure before judging any AC against this carrier
```

同一时刻三条直读：

- 载体 `.quay/throughput-ab.json`：`generatedAt=2026-12-29T01:26:57.388Z`，`producerBinding.producerSha=c09d75f0480a59da54d721a6daf3ff216dbbb105`，`root=/home/yale/work/quay-worktrees/gap-goal-outcome-not-achieved-disposition-budget`，`producerCommand` 的 `--root` 与 `--out` **双双**指向那个任务 worktree。
- 主检出盘上生产者：`git hash-object plugin/scripts/throughput-ab.ts` = `0b9d0143580343b52aed358a8519b751f78bfc1d`；`git rev-parse author:plugin/scripts/throughput-ab.ts` 与 `git rev-parse develop:plugin/scripts/throughput-ab.ts` 同为此值（两分支该文件此刻无差异）。
- `c09d75f` 这个 blob **不在任何生产分支上**：`git branch -a --contains b555b2aa0`（唯一引入它的提交，2026-12-29T09:27:14+0800，AC-1100 的 `dispositionBudget` +310 行）只列出 `task/gap-goal-outcome-not-achieved-disposition-budget` 一条。

即：被主检出当作「当前」的那个载体，是**在飞任务 worktree 里、用那条分支未合入的生产者**写出来的，然后被装到了 canonical 路径上。举证：canonical 载体与该 worktree 的 `.quay/throughput-ab.json` md5 同为 `922434fc0852f6415e655d8d4357d810`，size 同为 184911，mtime 同为 Dec 29 09:26，**inode 不同** ⇒ 它是拷贝，不是同一个文件。

（二）此前五次修复为什么没挡住（`done` 不代表缺陷从源码里消失）

`grep -l '^goal_ac: AC-977' tasks/*.md` = 5，状态全为 `done`、在飞 0：`gap-goal918-throughput-ab-producer-binding`（让块存在）、`gap-meta-throughput-ab-refresh`（写模式不绕过例程耐久）、`gap-meta-runthroughputabrefreshround`（生产者源码变了必须重测）、`gap-goal918-producer-identity-bypasses-durable-window`（身份不被持久窗口吞）、`gap-goal918-carrier-remeasure-invocation-interval-gate`（重测调用间隔闸）。

这五条的共同盲点：**它们全都约束「谁写、什么时候重测」，没有一条约束「载体可以装到哪个目的地」**。绑定值按 `--root` 算（`plugin/scripts/throughput-ab.ts:83`：`--root` 默认 cwd），所以一个在任务 worktree 里跑的构建**内部完全自洽**——它的 sha 确实等于那个 worktree 的 blob。写入侧的既有判据 `judgeCarrierWrite`（`plugin/scripts/throughput-ab.ts:4585`）只判一件事：会不会用 `not-evaluated` 覆盖掉 `evaluated:true` 的旧载体（`WRITE_REFUSAL.wouldDowngradeEvaluated`）。它**从不比较 `doc.root` 与 `--out` 所在的工作区**。于是一个对 canonical 工作区**错误**的载体通过了写路径上每一个内部检查，只在 AC 判据那里被判红——这正是 AC-977 自己的 expect 要消灭的「同形」，只是它现在发生在**目的地**这一维，而非绑定值那一维。

恢复面也没有兜住：刷新例程是**周期性读数**，不是写闸。`.quay/routine-last-run.json` 里 `throughput-ab-refresh@producer_identity` = `producerIdentity=mismatch producerSha=0b9d014…`（attempt 2026-12-27T20:43:48Z），而 `throughput-ab-refresh` 末次运行 = 2026-12-29T00:50:20Z，比这次覆盖（01:26:57Z）**早 36 分钟**。检测机制存在，但它在覆盖之后才有下一次机会；中间 AC-977 每轮都红、gap 每轮重新立案——本轮就是这个链条的第 N 次。

（三）机制（最小改动，只动写入侧一处判据）

1. 落点 = 既有 `judgeCarrierWrite(outPath, doc, opts)`：新增一条**目的地归属**判据——当 `outPath` 的形状是 `<X>/.quay/throughput-ab.json` 时，`path.resolve(doc.root)` 必须等于 `realpath(X)`（`realpath` 后比较，避免符号链接绕过）；不等 ⇒ `allowed:false` + 具名 token `rootDoesNotOwnDestination`（字符串 `carrier-root-does-not-own-destination`），`main` 返回 1，**不落一个字节**（沿用既有「refusal 在 open 之前」的顺序，`plugin/scripts/throughput-ab.ts:4756` 的注释已把这个顺序写死）。`--force` 仍可越过，与 `wouldDowngradeEvaluated` 同构，`overrode:true` 且 detail 点名双方 root。
2. 读不懂就是读不懂（硬规则 3b）：`doc.root` 缺失 / 非字符串 / 非绝对路径 ⇒ 走**独立的具名取值** `carrier-root-unreadable`，⛔ 不与「匹配」同形、⛔ 不退回「不比较就放行」。
3. 不改 AC-977 判据一个字符，不改绑定算法，不新增生产者/刷新器，**不动 `plugin/scripts/throughput-ab-refresh-routine.ts`**（该文件正被在飞任务 `gap-goal-outcome-not-achieved-disposition-budget` 修改，本任务 Touches 主动避开它；读侧「root 不匹配」与「producerSha 不匹配」两类事实在例程里目前仍被折叠成同一个 `producerIdentity=mismatch`，本任务只记录该观察，不认领）。
4. 立即恢复：在主检出用**盘上的生产者**对 canonical root 重测一次——`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json`——让载体重新绑定 `0b9d0143…`。这一步不依赖守护落地，**先做**：AC 判的是「现在」，不是「改完之后」。⚠️ 重测必用 `--root /data/home/yale/work/quay`：用 worktree 的 root 写 canonical 路径正是本任务要消灭的动作（新判据会拒绝它）。

（四）验收分界

- 本任务能自证：canonical 载体重测后 AC-977 判据 exit 0；一次**真跑**（非 fixture）的越界写被拒并打印具名 token 且 canonical 载体 md5 不变；三条单测（拒绝 / 放行 / 读不懂各态可区分）+ 一条把拒绝归因到新判据的对照（`--force` 臂）。
- 本任务不自证、也不声称：守护合入 develop、主检出同步之后「以后不会再红」。落地本身会改 `plugin/scripts/throughput-ab.ts` 的 blob ⇒ 主检出一旦同步，载体**必然再次变旧**——这是 AC-977 设计上要的行为（旧载体不得读成当前），恢复路径是刷新例程下一次 due，或再跑一次第（三）4 条那条命令。执行者不得为这一项勾任何「以后也不会红」的 AC。

<!-- dedup-ref -->去重与粒度：`grep -l '^goal_ac: AC-977' tasks/*.md` 命中的 5 条（见（二））状态全为 `done`、**在飞 0**，按 skill 步骤 2a 它们是「上一次修复没hold住」的证据而非重复，故新立一条。`task-granularity-advice.ts --touches plugin/scripts/throughput-ab.ts` 返回 `peers=[gap-goal-outcome-not-achieved-disposition-budget]`（status ready，共享该文件）；**保持独立**：①一条任务只带一个 `goal_ac`（`AC-977`），折进去会让本 AC 在该轮的绑定计数缺席，且那个 peer 带的是 `AC-1100`；②两者的验收互不相干（一个判 `dispositionBudget` 字段，一个判写路径拒绝）；③调度器按 Touches 串行，合并并不省并行度，反而把一条在飞交付与本闸耦合起来。

## AC

- [x] AC1 canonical 载体重测后 AC-977 判据为真（恢复面）：先 `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json`（跑完再进下一步；⛔ 不得用 worktree 的 `--root`），然后在 `/data/home/yale/work/quay` 里**逐字**跑 `goals/AC-977-*.md` 的 `criterion`（⛔ 不改写、不放宽）：`cd /data/home/yale/work/quay && node -e "const fs=require('fs');const cp=require('child_process');let d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(e){console.error('unreadable throughput carrier: '+e.message);process.exit(1)}const b=d.producerBinding;if(!b||typeof b.producerSha!=='string'||!/^[0-9a-f]{40}$/.test(b.producerSha)){console.error('carrier does not bind the producer source identity (producerBinding.producerSha missing): a carrier whose producer changed since it was written must not read as current');process.exit(1)}const sha=cp.execFileSync('git',['hash-object','plugin/scripts/throughput-ab.ts'],{encoding:'utf8'}).trim();if(sha!==b.producerSha){console.error('carrier was produced by plugin/scripts/throughput-ab.ts@'+b.producerSha.slice(0,12)+' but the producer on disk is '+sha.slice(0,12)+' -> re-measure before judging any AC against this carrier');process.exit(1)}console.log(JSON.stringify({producerSha:sha.slice(0,12),bound:true}))"` ⇒ exit 0、stdout 为 `{"producerSha":"0b9d01435803","bound":true}`（sha 前 12 位以主检出当时的 `git hash-object` 为准，⛔ 不是写死的常量；因本任务落地会改生产者，执行时必现算）。判据命令与输出逐字贴进 Evidence。
- [x] AC2 真跑的越界写被拒且 canonical 载体一字未动：记 `A=$(md5sum /data/home/yale/work/quay/.quay/throughput-ab.json | cut -d' ' -f1)`，然后在**任一非 canonical 目录**（例如本任务 worktree `$(pwd)`）跑 `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root "$PWD" --out /data/home/yale/work/quay/.quay/throughput-ab.json; echo "exit=$?"`，再记 `B=$(md5sum … | cut -d' ' -f1)`；要求 stderr 含 `carrier-root-does-not-own-destination`、`exit=1`、且 `[ "$A" = "$B" ]`。三条读数逐字贴进 Evidence（这是**真跑**，不是 fixture；不满足 ⇒ 新判据没生效或生效晚了）。
- [x] AC3 三条单测把三种态分开（拒绝 / 放行 / 读不懂）：测试名必须逐字为 `judgeCarrierWrite refuses a carrier whose root does not own the destination`、`judgeCarrierWrite allows a carrier whose root owns the destination`、`judgeCarrierWrite reports an unreadable carrier root as its own named state`；判据命令 `node --test --test-reporter=tap --test-name-pattern 'judgeCarrierWrite (refuses a carrier whose root does not own the destination|allows a carrier whose root owns the destination|reports an unreadable carrier root as its own named state)' plugin/test/throughput-ab.test.mjs > /tmp/ac977-ac3.log 2>&1; node -e "const s=require('fs').readFileSync('/tmp/ac977-ac3.log','utf8');const p=/^# pass (\d+)$/m.exec(s),f=/^# fail (\d+)$/m.exec(s);if(!p||+p[1]<3||!f||+f[1]!==0){console.error('expected >=3 passing and 0 failing, got '+s.slice(-400));process.exit(1)}console.log('pass='+p[1]+' fail='+f[1])"` ⇒ `pass=3 fail=0`（三个名字缺任一个会静默跳过，故必须数 `# pass`；Node 默认 reporter 无 `# pass` 行，故必带 `--test-reporter=tap`）。三条断言内容：拒绝臂 `allowed===false` ∧ `reason==='carrier-root-does-not-own-destination'`；放行臂 `allowed===true` ∧ `reason===null`；读不懂臂 `reason==='carrier-root-unreadable'` 且该 token 与另两个互不相同。
- [x] AC4 拒绝可归因到新判据（对照臂，不是自证）：AC3 拒绝用的那次调用加 `{force:true}` ⇒ `allowed:true` ∧ `overrode:true`（证明确实是新判据在拒，不是别的分支/解析失败顺手把 `allowed` 弄成 false）；这条断言必须落在 AC3 的同一个测试文件里，判据命令同 AC3 的 `# pass`/`# fail` 计数（`pass>=3 fail=0` 已覆盖，执行时须在测试体内真实存在，逐字贴出该断言行）。
- [x] AC5 既有契约不回归：`node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs > /tmp/ac977-ac5.log 2>&1; node -e "const s=require('fs').readFileSync('/tmp/ac977-ac5.log','utf8');const f=/^# fail (\d+)$/m.exec(s),p=/^# pass (\d+)$/m.exec(s);if(!f||+f[1]!==0||!p||+p[1]<1){console.error('regression');process.exit(1)}console.log('pass='+p[1]+' fail='+f[1])"` ⇒ `fail=0`（新判据是加一条拒绝臂，不改既有 `wouldDowngradeEvaluated` 与 `incumbentUnreadable` 两臂语义）。

## DoD

- [x] 主检出 `.quay/throughput-ab.json` 由**盘上生产者**对 canonical root 真跑一次写出，`producerBinding.producerSha` 等于主检出 `git hash-object plugin/scripts/throughput-ab.ts`，AC-977 判据在 `/data/home/yale/work/quay` exit 0 打印 `bound:true`；读数（含 `generatedAt`、`producerSha`、`root`）逐字贴进 Evidence
- [x] 写入路径多了一条**目的地归属**判据且是 fail-closed 的三态：`root` 匹配 ⇒ 放行；`root` 不匹配 ⇒ `carrier-root-does-not-own-destination`；`root` 读不懂 ⇒ `carrier-root-unreadable`。⛔ 没有第四种「读不懂就当匹配」
- [x] 拒绝发生在**打开任何句柄之前**：AC2 的 md5 前后相等即是证据；⛔ 不存在半写载体
- [x] ⛔ 没有改 AC-977 判据文本、没有把任何 sha 写成常量、没有新增生产者或刷新器、`plugin/scripts/throughput-ab-refresh-routine.ts` 未被本任务修改（Touches 未列它）
- [x] 任务体记录了这条读侧观察，不认领它：「刷新例程把 `root` 不匹配与 `producerSha` 不匹配都折叠成 `producerIdentity=mismatch`」——留给该文件的在飞所有者或后续任务
- [x] 执行者不声称「以后不会再红」：落地会改生产者 blob，主检出同步后载体必然再次变旧（这是 AC-977 要的语义）；恢复动作是刷新例程下一次 due 或重跑 AC1 那条命令，执行者不为此勾任何额外项

## Evidence

（一）AC1 / DoD1 —— 恢复面：用盘上生产者对 canonical root 重测，再逐字跑 AC-977 判据

```
$ cd /data/home/yale/work/quay && time node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json
throughput-ab: evaluated baseline=1.611111 candidateLanded=450 candidate=1.1420077597820006 ciLow=-0.7855960983678036 guardrails=violated capacity=comparable (slotHoursRatio=5.121420848765432) attribution=published (capacity-comparable) experiments=0 adopted / 10 maintain contradictedAchieved=AC-973 -> /data/home/yale/work/quay/.quay/throughput-ab.json
real	0m35.397s

$ cd /data/home/yale/work/quay && node -e "…goals/AC-977-*.md criterion, verbatim, unrewritten…"
{"producerSha":"0b9d01435803","bound":true}
exit=0
```

重测后 canonical 载体三条读数（`node -e` 直读 `.quay/throughput-ab.json`）：

```
{"generatedAt":"2026-12-29T03:03:08.382Z","producerSha":"0b9d0143580343b52aed358a8519b751f78bfc1d","root":"/data/home/yale/work/quay","evaluated":true}
```

主检出 `git hash-object plugin/scripts/throughput-ab.ts` = `0b9d0143580343b52aed358a8519b751f78bfc1d`（即判据 stdout 里的 `0b9d01435803`）。

（二）AC2 / DoD3 —— 真跑的越界写被拒，canonical 载体 md5 前后相等

```
A=9d8c2259562bb990d17b8f035a5917f7
$ cd /data/home/yale/work/quay-worktrees/gap-goal918-canonical-carrier-install-guard && node --experimental-strip-types plugin/scripts/throughput-ab.ts --root "$PWD" --out /data/home/yale/work/quay/.quay/throughput-ab.json
throughput-ab: carrier-root-does-not-own-destination — the carrier was measured at root /data/home/yale/work/quay-worktrees/gap-goal918-canonical-carrier-install-guard but the destination /data/home/yale/work/quay belongs to another workspace; a reading produced elsewhere (e.g. inside a task worktree) must not become a workspace's own carrier — refusing; the carrier's bytes are unchanged. Re-measure with --root /data/home/yale/work/quay, or rerun with --force to override
exit=1
B=9d8c2259562bb990d17b8f035a5917f7
UNCHANGED=yes
```

这是**真跑**（真的建 doc、真的走 `main` 的写路径），不是 fixture：`judgeCarrierWrite` 在 `fs.mkdirSync`/`fs.writeFileSync` 之前返回，故字节未动。

（三）AC3 / AC4 —— 三态单测（`pass=3 fail=0`）+ 归因对照臂

```
$ node --test --test-reporter=tap --test-name-pattern 'judgeCarrierWrite (refuses a carrier whose root does not own the destination|allows a carrier whose root owns the destination|reports an unreadable carrier root as its own named state)' plugin/test/throughput-ab.test.mjs > /tmp/ac977-ac3.log 2>&1; node -e "…count # pass/# fail…"
ok 1 - judgeCarrierWrite refuses a carrier whose root does not own the destination
ok 2 - judgeCarrierWrite allows a carrier whose root owns the destination
ok 3 - judgeCarrierWrite reports an unreadable carrier root as its own named state
pass=3 fail=0
```

AC4 的断言行（`plugin/test/throughput-ab.test.mjs`，与拒绝臂同一次调用，只加 `{force:true}`）：

```js
  const forced = judgeCarrierWrite(out, { evaluated: true, root: foreignWorkspace }, { force: true });
  assert.equal(forced.allowed, true, "--force is the operator's override for the destination arm too");
  assert.equal(forced.overrode, true, "an override that actually overrode is announced, not silent");
```

三态断言：拒绝臂 `assert.equal(verdict.allowed, false)` + `assert.equal(verdict.reason, WRITE_REFUSAL.rootDoesNotOwnDestination)`；放行臂 `allowed===true` + `reason===null` + `incumbentEvaluated===true`（证明不是短路）；读不懂臂四例（缺失 / 非字符串 / 空串 / 相对路径）逐例 `reason===WRITE_REFUSAL.rootUnreadable`，并断言 `rootUnreadable` / `rootDoesNotOwnDestination` / `wouldDowngradeEvaluated` 三个 token 两两互不相同（`tokens.size === 3`）。

（四）AC5 —— 既有契约不回归

```
$ node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs > /tmp/ac977-ac5.log 2>&1; node -e "…"
pass=74 fail=0
```

（原有 71 条 + 新增 3 条；既有 `wouldDowngradeEvaluated` / `incumbentUnreadable` 两臂语义未变。）

（五）DoD4 —— 红线读数

```
$ git diff --name-only develop            # worktree 分支 vs develop
plugin/scripts/throughput-ab.ts
plugin/test/throughput-ab.test.mjs
$ git diff --stat develop -- plugin/scripts/throughput-ab-refresh-routine.ts   # 空
$ git diff --stat develop -- goals/AC-977                                      # 空
$ git diff develop -- plugin/scripts/throughput-ab.ts | grep -nE '^\+.*[0-9a-f]{40}'   # none
```

AC-977 判据文本一字未改；新增代码里没有写死任何 40-hex sha；未新增生产者/刷新器；`throughput-ab-refresh-routine.ts` 未被本任务修改。

（六）DoD5 —— 读侧观察（**记录，不认领**）

`.quay/routine-last-run.json` 此刻：`throughput-ab-refresh@producer_identity` = `producerIdentity=mismatch producerSha=0b9d0143580343b52aed358a8519b751f78bfc1d`。`classifyProducerIdentity`（`plugin/scripts/throughput-ab-refresh-routine.ts:500`）只比较 `binding.sha === producer.sha`——它**从不读载体的 `root`**。后果有两半：①一次「root 分叉 ∧ sha 分叉」与一次「仅 sha 分叉」在该例程里是**同一个读数**（`producerIdentity=mismatch`），无法区分；②一次「root 分叉 ∧ sha 相同」（正是本任务 #（一）那类覆盖在生产者未变时的形态）**完全不产生读数**。本任务只记录该观察，不改该文件（它在飞任务 `gap-goal-outcome-not-achieved-disposition-budget` 的写面内）。

（七）DoD6 —— 不声称「以后不会再红」

本任务落地会改 `plugin/scripts/throughput-ab.ts` 的 blob；该提交一旦进 develop 且主检出同步，canonical 载体的 `producerBinding.producerSha` 必然与其后的盘上 blob 不等 ⇒ AC-977 判据按设计再次 exit 1，直到刷新例程下一次 due（或人工重跑 AC1 第一条命令）。本任务不为此勾任何「长期稳定」项，也不声称覆盖了这一点。

## Touches

- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-goal918-canonical-carrier-install-guard.md`

## Dark axis

该轴仍暗，理由：本次改动只在 `judgeCarrierWrite` 里加一条比较（`doc.root` 与 `--out` 所在工作区的 `realpath`），不新增/移动模块、不增删 import 边，没有属于本任务的 `L_D`/`L_G` 数值读数；插件层结构环读数由 suite 自己的 archguard 结构门独立测量，不由本任务认领。
