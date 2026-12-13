---
id: gap-ac979-carrier-measurement-witness
title: AC-979 的 verified 只读载体年龄+生产者绑定、不读载体 evaluated：evaluated:false 的生产载体可被
  refresh 例程判成 current/verified 并假绿 AC-979 —— 把「是否测量」并入见证并按行为证假
status: ready
labels:
  - gap
  - mechanism
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-979
---
## Proposal

**（一）立案读数（2026-12-13T00:33Z，主检出 `/data/home/yale/work/quay`）**

AC-979 判据（`goals/AC-979-*.md`，`yaml` 折行后 1215 字符）在主检出 exit 1：

```
the refresh routine ran twice without producing a carrier: 2026-12-12T20:50:42.759Z action=failed reason=candidate-sample-too-small afterWindowEnd=null | 2026-12-12T22:51:27.752Z action=failed reason=candidate-sample-too-small afterWindowEnd=null - a failed round proves the routine ran, not that the main-metric carrier was produced
```

这条红是**正确的**：生产载体 `.quay/throughput-ab.json` 的 `candidate.windowEnd` 停在 `2026-12-12T17:47:22.442Z`、`candidate.landedTasks=2 < sampleFloor 10`。本任务不为它刷绿，而是修它所依赖、目前**可被假绿**的一处见证面。

**（二）假绿面（本轮实测，两臂；不碰生产载体）**

`readThroughputAbCarrier` 只校验 `schema` 与 `candidate.windowEnd`（`plugin/scripts/throughput-ab-refresh-routine.ts:292-313`），**从不读载体顶层的 `evaluated`**；`runThroughputAbRefreshRound` 第 ⑥ 步（`:535-544`）只判 `age <= maxAgeHours && !identityForces` 就返回 `action:"current"`、`state:"verified"`、零 spawn。

生产载体现态本身就是一个**非测量**：顶层 `evaluated:false`、`candidate.evaluated:false`、`reason:candidate-sample-too-small`（`.quay/throughput-ab.json:6,168-170`）。文档化的生产者写法 `--out .quay/throughput-ab.json`（不带 `--no-write`，即 2026-12-12T17:47:56Z 写出该载体的那条路径）会把 `candidate.windowEnd = readAt` 写新 ⇒ 一个 `evaluated:false` 的载体只要足够年轻，就会被下一轮读成 `verified/current`（零 spawn），AC-979 的 exit-0 半句（「至少最近两轮之一 refreshed **或 verified** 了载体」）随之假绿。AC-971 的墙钟新鲜度也会被同一个动作洗绿。

臂 A（身份可读且 MATCH，生产形）：临时 git 根 + `plugin/scripts/throughput-ab.ts` 副本，`git hash-object` 得 `c78bce3282f427f4b1820902126862444d9d10a1`；载体 `{schema, evaluated:false, candidate:{windowEnd: now-60s, evaluated:false}, producerBinding:{producerSha:<该 blob>}}` ⇒ 返回 `{"action":"current","state":"verified","producerIdentity":"match","afterWindowEnd":null}`。

臂 B（身份不可读）：普通临时根 ⇒ `{"action":"current","state":"verified","producerIdentity":"unavailable"}`。

**（三）机制（只收紧「verified」的含义；不改生产者、不改阈值、不补样本）**

1. `readThroughputAbCarrier` 的返回增加**枚举**字段 `measurement: "evaluated" | "not-evaluated" | "unknown"`：读载体顶层 `evaluated`；`true ⇒ evaluated`，`false ⇒ not-evaluated`，缺失/非布尔 ⇒ `unknown`。⛔ `unknown` 是独立态，不得回落成 `evaluated`（硬规则 3/3b/6）。`missing` / `unreadable` / `foreign-schema` 三态一律 `unknown`。
2. `runThroughputAbRefreshRound` 第 ⑥ 步的 `current` 判定追加 `carrier.measurement === "evaluated"`；不满足时本轮照旧 DUE，`trigger` 取新枚举值 `"carrier-not-evaluated"`（age / producer-identity 两闸语义逐字不变）。
3. 每个 Fact 增加 `carrierMeasurement`（本轮开始时 incumbent 的枚举态），使 `failed` / `halted` / `not-due` / `refreshed` 都能说出「当时载体是不是一个测量」。
4. 提升环节：`refreshed` 前已要求 `docRec.evaluated === true`（`:637-640`），本任务再把 read-back 纳入——读回载体的 `measurement !== "evaluated"` ⇒ `failed:post-write-not-evaluated`（⛔ 一个非测量不得被写成 refreshed）。
5. ⛔ 不改 `plugin/scripts/throughput-ab.ts`（生产者）、不改 `max_age_hours` / `interval` / 样本下限 10、不新增第二条产出路径、不新建任何 `.quay` 载体。

<!-- dedup-ref --> `grep -rlE '^goal_ac: *"?AC-979"?' tasks/*.md | wc -l` = **0**（本任务是首个声明者）；`grep -rln 'AC-979' tasks/*.md | wc -l` = 1（`gap-ac978-throughput-round-witness-falsifiability` 只在自己的 dedup 段提到 AC-979，不声明它、也不碰本任务的两个 Touches）。`task-granularity-advice.ts --touches plugin/scripts/throughput-ab-refresh-routine.ts --touches plugin/test/ac979-carrier-measurement-witness.test.mjs --json` ⇒ `peers: []`；`mentions: [gap-ac978-throughput-round-witness-falsifiability]`（只在正文提到该模块，其 Touches 是它自己的测试文件，且其 DoD 明写「不碰被见证的机制」）。**kept separate**：邻居做「判据可证假 + 回合间隔连续性」，本条做「载体是否为测量」这一动作语义；实现文件不同、验收命令不同。

## AC

- [x] AC1 假绿臂被关闭（行为级，⛔ 不 grep 源码）：`node --test --test-reporter=tap plugin/test/ac979-carrier-measurement-witness.test.mjs > /tmp/ac979-witness.log 2>&1; node -e "const fs=require('fs');const s=fs.readFileSync('/tmp/ac979-witness.log','utf8');const p=/^# pass (\d+)$/m.exec(s),f=/^# fail (\d+)$/m.exec(s);const need=['evaluated:false carrier is NOT current','evaluated:true carrier is current','evaluated absent is unknown','criterion distinguishes failed from produced','criterion negative controls flip'];const miss=need.filter(n=>!s.includes(n));if(!p||+p[1]<8||!f||+f[1]!==0||miss.length){console.error('need pass>=8 fail=0 and every named arm present; got pass='+(p&&p[1])+' fail='+(f&&f[1])+' missing='+JSON.stringify(miss));process.exit(1)}console.log('pass='+p[1]+' fail='+f[1]+' named-arms=all')"` ⇒ exit 0。其中 `evaluated:false carrier is NOT current` 用例断言：临时 git 根 + 身份 MATCH + 顶层 `evaluated:false` + `windowEnd = now-60s` ⇒ `action !== "current"`、`state !== "verified"`、`trigger === "carrier-not-evaluated"`、`carrierMeasurement === "not-evaluated"`；同一产者夹具下紧随的一轮（新鲜文档 `evaluated:true`）⇒ `action === "refreshed"` 且载体被提升。
- [x] AC2 正臂不被过度收紧：同一临时根 + 身份 MATCH + `evaluated:true` + `windowEnd = now-1h` ⇒ `action === "current"`、`state === "verified"`、`trigger === null`、`carrierMeasurement === "evaluated"`、零 spawn；`evaluated` 字段缺失 ⇒ `carrierMeasurement === "unknown"` 且 **不是** `current`（缺失 ≠ true）。两条 Fact 的 JSON 字段贴进正文。
- [x] AC3 判据本身可证假：从 `goals/AC-979-*.md` 用 `yaml` 解析 `criterion`（折行后 > 1000 字符、以 `node -e "` 开头并以 `"` 结尾；解不出 ⇒ 测试红，⛔ 不跳过），在临时 cwd 以 `bash -c` 执行构造的 `.quay/quality-round.jsonl`：`[failed,failed]` ⇒ exit 1 且 stderr 点名两条 ts + `reason=candidate-sample-too-small` + `afterWindowEnd=null`；`[failed,current]` / `[refreshed,failed]` / `[current,current]` ⇒ exit 0；`[failed(afterWindowEnd 非空),failed]` ⇒ **exit 1**（判别子是 `action`，不是窗口终点是否存在）；只有 `disabled` / `halted` / `not-due` / 错误 `mode` 的回合 ⇒ exit 3。负控制（判据副本变异）：`every(...==='failed')` → `some(...)` ⇒ `[failed,current]` 必须翻成 exit 1；删掉 exit-1 子句 ⇒ `[failed,failed]` 必须翻成 exit 0。
- [x] AC4 生产读数（如实时，⛔ 不伪造载体）：在主检出跑 AC-979 判据原文并打印 `{exitCode, stderrFirstLine, carrierEvaluated, candidateLandedTasks, sampleFloor, last2}`；记录器 exit 0 当且仅当 `exitCode ∈ {0,1,3}` 且 `carrierEvaluated` / `sampleFloor` 均非空。把整行 JSON 与执行时刻贴进正文：仍 exit 1 ⇒ 同段写明 `candidate.landedTasks < 10` 的算术与解锁条件（候选臂样本达下限后、下一 due 轮才会产生 `refreshed`）；已 exit 0 ⇒ 贴出 `refreshed` 回合的 `beforeWindowEnd → afterWindowEnd`。
- [x] AC5 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-ac979-carrier-measurement-witness --allow-thin` ⇒ exit 0。

## DoD

- [x] 假绿与正臂两条读数都是**实跑输出**贴进正文：AC1 的 `evaluated:false ⇒ 非 current` 与 AC2 的 `evaluated:true ⇒ current` 的 Fact 字段（action / state / trigger / carrierMeasurement / 是否 spawn）；⛔「测试存在」不算落地。
- [x] AC3 的五个判据出口与两处负控制是同一段程序的真读数（exit code + stderr 首行），共同证明判别子确实是 `action` 而不是 `afterWindowEnd` 是否存在。
- [x] 生产面被读且读数如实时：AC4 的整行 JSON（含 carrierEvaluated / candidateLandedTasks / sampleFloor / last2）与时间戳在正文；若仍红，具名 pending 原因与解锁条件同时在场。
- [x] 被见证机制之外无改动：`git diff --name-only develop...HEAD` 只列 `plugin/scripts/throughput-ab-refresh-routine.ts`、`plugin/test/ac979-carrier-measurement-witness.test.mjs`、`tasks/gap-ac979-carrier-measurement-witness.md`（⛔ 不含 `plugin/scripts/throughput-ab.ts`、`goals/`，无 `max_age_hours` / `interval` / 样本下限改动）。
- [x] 新测试文件带 `// @test-group engine`（suite glob `plugin/test/*.test.mjs` 已覆盖），scoped 门结果以 AC5 收尾。

## Evidence

**AC1 / AC2 · 假绿臂与正臂（实跑 2026-12-13T00:48:58Z；临时 git 根 + `git hash-object` 身份，夹具不在生产面）**

```json
{"label":"POS evaluated:true windowEnd=now-1h identity=match","state":"verified","action":"current","trigger":null,"carrierMeasurement":"evaluated","producerIdentity":"match","ageHours":1,"producerReason":null,"spawns":0,"reason":"current: carrier window ended 1h ago (<= 6h threshold), producerBinding matches the on-disk producer f2c02da7c7ef and carrier evaluated:true (a measurement) — nothing spawned"}
{"label":"NEG evaluated:false windowEnd=now-60s identity=match","state":"failed","action":"failed","trigger":"carrier-not-evaluated","carrierMeasurement":"not-evaluated","producerIdentity":"match","ageHours":0.02,"producerReason":"candidate-sample-too-small","spawns":1,"reason":"failed:candidate-sample-too-small — the fresh measurement is evaluated:false (staging artifact kept at .quay/throughput-ab.staging.json, carrier untouched) (carrier left untouched)"}
```

- 假绿臂（旧实现答 `current/verified` 的那一臂）：`action=failed ≠ current`、`state=failed ≠ verified`、`trigger=carrier-not-evaluated`、`carrierMeasurement=not-evaluated`、spawns=1（本轮 DUE）；同一生产者夹具下紧随一轮（新鲜 `evaluated:true`）⇒ `action=refreshed` 且载体读回 `evaluated:true`（测试 `evaluated:false carrier is NOT current` 逐条断言）。
- 正臂：`action=current`、`state=verified`、`trigger=null`、`carrierMeasurement=evaluated`、spawns=0，载体字节不变。
- `evaluated` 字段缺失臂：`carrierMeasurement=unknown`、`action=refreshed`（≠ current）、spawns=1 —— 缺失 ≠ `true`（测试 `evaluated absent is unknown`）。

**AC3 · 判据五个出口 + 两处负控制（同一段程序：`yaml` 解 `goals/AC-979-*.md` 的 `criterion`，`bash -c` 于临时 cwd 执行）**

| 构造的 `.quay/quality-round.jsonl`（last2） | exit | stderr 首行 |
|---|---|---|
| `[failed, failed]` | 1 | `the refresh routine ran twice without producing a carrier: 2026-12-13T01:00:00.000Z action=failed reason=candidate-sample-too-small afterWindowEnd=null \| 2026-12-13T02:00:00.000Z ...`（两条 ts 都在场） |
| `[failed, current]` | 0 | —（stdout 打印 `last2`） |
| `[refreshed, failed]` | 0 | — |
| `[current, current]` | 0 | — |
| `[failed(afterWindowEnd 非空), failed(afterWindowEnd 非空)]` | **1** | 同名错误行，两处 `afterWindowEnd=2026-12-13T02:00:00.000Z / 2026-12-13T03:00:00.000Z` ⇒ 判别子是 `action`，不是窗口终点是否存在 |
| `[disabled, halted, not-due, 错误 mode]` | 3 | `not evaluated: no throughput-ab-refresh measurement round on .quay/quality-round.jsonl` |
| 负控制① `every(...)` → `some(...)` on `[failed, current]` | **1**（原为 0） | 同错误行，第二条 `reason=null` |
| 负控制② 删 `process.exit(1)` on `[failed, failed]` | **0**（原为 1） | 同错误行（打印但不退出） |

**AC4 · 生产读数（主检出 `/data/home/yale/work/quay`，判据原文，执行时刻 2026-12-13T00:49:16.698Z）**

```json
{"at":"2026-12-13T00:49:16.698Z","exitCode":1,"stderrFirstLine":"the refresh routine ran twice without producing a carrier: 2026-12-12T20:50:42.759Z action=failed reason=candidate-sample-too-small afterWindowEnd=null | 2026-12-12T22:51:27.752Z action=failed reason=candidate-sample-too-small afterWindowEnd=null - a failed round proves the routine ran, not that the main-metric carrier was produced","carrierEvaluated":false,"candidateLandedTasks":2,"sampleFloor":10,"last2":[{"ts":"2026-12-12T20:50:42.759Z","action":"failed","reason":"candidate-sample-too-small","afterWindowEnd":null},{"ts":"2026-12-12T22:51:27.752Z","action":"failed","reason":"candidate-sample-too-small","afterWindowEnd":null}],"last2Source":"recorder-side, same predicate as the criterion","criterionStdout":null}
```

判据仍 **exit 1**（记录器 exit 0：`exitCode ∈ {0,1,3}` 且 `carrierEvaluated`/`sampleFloor` 非空）。具名 pending 原因与解锁条件：`candidate.landedTasks = 2 < sampleFloor 10`，`candidate.windowEnd` 停在 `2026-12-12T17:47:22.442Z`，载体 `evaluated:false` + `reason:candidate-sample-too-small`；**解锁条件** = 候选臂在一个窗口内累计 ≥ 10 个 accepted landed tasks 之后，下一 due 轮的生产者才可能给出 `evaluated:true` 并被本 routine rename 成 `refreshed`（届时才有 `beforeWindowEnd → afterWindowEnd`）。本任务不为这条红刷绿，只关闭「非测量被读成 verified」这个假绿面。

**AC5 · scoped 门（2026-12-13T00:52Z，worktree `gap-ac979-carrier-measurement-witness`）**

```
bash scripts/test.sh --for-task gap-ac979-carrier-measurement-witness --allow-thin   ⇒  EXIT=0
ℹ tests 27   ℹ pass 27   ℹ fail 0     （本任务新文件 9 条 + 既有 throughput-ab-refresh-routine 18 条）
```

首次运行 exit 3 = `PREBUILT_DIST_MISSING`；按脚本自报在 worktree 内跑 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` 后重跑 exit 0。

**DoD · 被见证机制之外无改动（2026-12-13T00:53Z）**

```
$ git -C /home/yale/work/quay-worktrees/gap-ac979-carrier-measurement-witness diff --name-only develop...HEAD
plugin/scripts/throughput-ab-refresh-routine.ts
plugin/test/ac979-carrier-measurement-witness.test.mjs
tasks/gap-ac979-carrier-measurement-witness.md
```

⛔ 不含 `plugin/scripts/throughput-ab.ts`、`goals/`；无 `max_age_hours` / `interval` / 样本下限改动。新测试文件首行 `// @test-group engine`，suite glob `plugin/test/*.test.mjs` 已覆盖。


## Touches

- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/ac979-carrier-measurement-witness.test.mjs`
- `tasks/gap-ac979-carrier-measurement-witness.md`

## Dark Axis

该轴仍暗,理由:本任务只收紧一个既有判定（`current` 的含义）并新增一个测试文件，不新增模块、包或导入边 ⇒ L_D/L_G 无增量读数；本轮未运行 archguard，故不给出数值。