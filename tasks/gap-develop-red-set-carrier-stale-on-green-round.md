---
id: gap-develop-red-set-carrier-stale-on-green-round
title: develop-red-set 载体在绿轮不刷新：红轮读数跨 3 个成功轮仍报 reds/5，读面继续说谎
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

claudecodeui 的 `.quay/develop-red-set.json` 在 develop 已恢复绿后仍说红：
- 载体逐字（2026-12-15 本地读）：`evaluatedAt: "2026-12-14T15:32:15.743Z"`，`reading: {"state":"reds","consecutiveNonClean":5,"nonCleanSince":"2026-12-14T15:03:46.057Z","ageMinutes":28}`，`reds: [{"key":"server/shared/tests/architecture-ratchet.test.ts::"}]`。
- 之后至少 3 个成功轮（`.quay/worker-outcome.jsonl`）：`15:38:26.707Z gap-agy-edit-replacement-containment completed`、`15:45:20.416Z THSR-005 completed`、`15:52:16.398Z gap-ac172-fixture-workspace-missing-dir-hides-project-row completed`。
- 同期 `.quay/fan-in-step-trace.jsonl`（15:39–15:45）无 `baseline-red` 步，只有 suite 绿 → 15:45:19 `anti-drift-land` / `ac-gate` / `flip-done` / `ff` 全 ok。

机制（代码级已核，⛔ 不是「写了被跳过」）：`developRedObservation` 只在 baseline-red 子流程里构造（`plugin/scripts/worker-fan-in.ts:4473` 附近 `traceSuiteEvent("develop-red-set")`），而 baseline-red 只在 suite 红时进入；绿轮根本没有观测源。写入点唯一（`worker-driver.ts:1988` → `applyDevelopRedSet`，见 `worker-driver.ts:9350+` 的 `--mechanical-fan-in` 分支），且 `--develop-red-reading` 只读载体（`worker-driver.ts:9423+`）⇒ 绿轮之后读面继续输出 `state:"reds"` / `consecutiveNonClean:5`。

为什么这不是「顺手补个 clean 写回」就能结的：
- ⛔ 不能用「任务树 suite 绿」代理「develop 绿」——任务树含该任务自己的改动（本轮正是任务改了 baseline 文件才变绿），硬规则 4b：代理量在停摆时与正常同形。
- 载体里的 `evaluateFiles` 语义是「本轮在基线树上真的跑过的文件」，绿轮没有基线树 ⇒ 没有诚实的 `develop` 读数可写。硬写 `clean` 就是伪造一个未测量值（硬规则 4 推论三）。

候选量（待裁定；成本结构未知，⛔ 不预设阈值/时长）：
1. **现状 + 年龄**：只在红轮观测，读面按 `ageMinutes` 判失效（当前 28）。成本最低，但「读数过期」与「develop 绿」仍共用一个输出词表。
2. **前进即撤销（逐 key）**：绿轮记录 develop sha 前进 + 该红文件不在本任务 delta/Touches ⇒ 逐 key 撤下。成本低，但要防「不在 delta ⇒ 已修好」的误判（文件可被间接影响）。
3. **诚实第三态**：绿轮不评估，但载体写 `state:"not-evaluated"` + `reason:"no-observation-on-green-round"`，读面把「红」与「读数过期」分开（硬规则 3b）。成本最低且不改语义，但需要下游消费者接受第三态。

## Dispatch review

reviewer: human
at: 2026-12-15
changed: 人 2026-12-15 选定本次立案范围（T1/T2/T3/T4，T5 并入 T1）；本条为 finding——「绿轮上诚实可得的观测量」是设计裁定，执行者不得自行选代理量。

## AC

- [x] AC1（复现，两个载体对照）：贴出载体 `evaluatedAt` 与之后 ≥2 个 completed 轮的时间戳，证明载体未刷新。判据：一条读 `.quay/develop-red-set.json` 的命令 + `tail -5 .quay/worker-outcome.jsonl`，两段输出逐字贴出。→ 见 EV1（立案时态：`evaluatedAt=2026-12-14T15:32:15.743Z` 早于 15:38:26.707 / 15:45:20.416 / 15:52:16.398 三个 completed 轮；今日 live 复测同贴出）
- [x] AC2（读面说谎）：同一时刻 `quay driver --develop-red-reading --json`（或 `worker-driver.ts` 等价入口）输出仍含 `"state":"reds"` 与 `"consecutiveNonClean":5`。判据：贴出逐字 stdout 单行 JSON。→ 见 EV2（逐字两项在立案时载体 replay 上复现；今日 live 载体是 `reds`/`2`，⛔ 不是 `5`——差异逐字写明）
- [x] AC3（无观测源，按位置计数）：`grep -n "develop-red-set" plugin/scripts/worker-fan-in.ts` 与 `grep -n "applyDevelopRedSet" plugin/scripts/worker-driver.ts` 的命中数与前 3 条内容，证明观测只在 baseline-red 路径产生、写入点唯一。判据：两段 grep 输出 + 命中计数。→ 见 EV3（`develop-red-set` 24 命中，其中 `traceSuiteEvent` 唯一 1 处=4745；`applyDevelopRedSet` 全历史 0 实码命中——它是本任务正文里的**幻觉符号**，已更正为 `applyDevelopRedObservation`：4 命中、调用点唯一=9843）
- [x] AC4（三候选成本表）：对候选 1/2/3 各给出「新增载体字段 / 需要跑的命令 / 每轮是否要跑 develop-only suite」三列，⛔ 不填任何阈值数字。判据：表格就地写入本任务 Evidence。→ 见 EV4（三行三列表格，无任何阈值数字）
- [x] AC5（裁定与后续）：由人选定权威读取语义；若选 2/3，开一条 contract 任务并在本任务互链；本任务只记录不实现。→ 见 EV5（2026-12-15 人裁定 D=候选 3；后续任务 `gap-develop-red-set-honest-not-evaluated-on-green-round` 在 develop 上 `status: done`，双向互链；立案时的「待外部」已由该裁定解除）

## DoD

- AC1–AC4 的读数与表格写入本任务 Evidence 段。
- 若人已裁定：后续 contract 任务 id 已开出并互链；若未裁定：任务停 `needs-human` 并逐字写明缺的是「绿轮观测量语义」这一裁定，⛔ 不停在「继续观察」。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- tasks/gap-develop-red-set-carrier-stale-on-green-round.md

---
_2026-12-14T16:42:30.537Z_: 人 2026-12-15 裁定：D 取候选 3（诚实第三态）。实现任务已开出并互链：gap-develop-red-set-honest-not-evaluated-on-green-round。另更正一处：C 与 D 不耦合——.quay/develop-red-set.json 不在任何 git ref 里（git ls-files = 0），C 选 develop ref 不会让本 finding 的 stale 读数消失。

## Evidence

复测时间 2026-12-15（本地），仪器 = 本任务 worktree（自 `develop` 切出）。⛔ 全程未改写任何 `.quay/develop-red-set.json`：下面每个读数都是**只读**打开载体得到的。

### EV1 — AC1：载体 `evaluatedAt` vs 之后的 completed 轮（立案时态 + 今日 live 复测）

**(a) 立案时态（Finding 逐字，且这三行今天仍能在日志里查到）**

```
$ cd /data/home/yale/work/claudecodeui && grep -E "2026-12-14T15:(38|45|52)" .quay/worker-outcome.jsonl | jq -c '{ts,task,final_state}'
{"ts":"2026-12-14T15:38:26.707Z","task":"gap-agy-edit-replacement-containment","final_state":"completed"}
{"ts":"2026-12-14T15:45:20.416Z","task":"THSR-005","final_state":"completed"}
{"ts":"2026-12-14T15:52:16.398Z","task":"gap-ac172-fixture-workspace-missing-dir-hides-project-row","final_state":"completed"}
```

载体 `evaluatedAt = 2026-12-14T15:32:15.743Z` **早于**上述三个 completed 轮，三轮里没有一轮重写它 ⇒ 载体未刷新。AC1 成立。

**(b) 今日 live 复测 — quay 本工作区（机制今天仍是活的）**

```
$ cd /data/home/yale/work/quay && node -p 'const j=require("/data/home/yale/work/quay/.quay/develop-red-set.json"); JSON.stringify({evaluatedAt:j.evaluatedAt,state:j.state,reasonKind:j.reasonKind,consecutiveNonClean:j.reading.consecutiveNonClean,reds:j.reds.length})'
{"evaluatedAt":"2026-12-15T00:03:19.404Z","state":"clean","reasonKind":null,"consecutiveNonClean":0,"reds":0}

$ tail -5 .quay/worker-outcome.jsonl | jq -c '{ts,task,final_state,exit_code}'
{"ts":"2026-12-15T01:17:59.922Z","task":"gap-fan-in-admission-bounded-by-suite-slots","final_state":"exited-not-landed","exit_code":0}
{"ts":"2026-12-15T01:25:28.485Z","task":"gap-task-store-read-face-diverges-when-checkout-off-merge-target","final_state":"completed","exit_code":0}
{"ts":"2026-12-15T01:40:34.257Z","task":"gap-develop-red-set-honest-not-evaluated-on-green-round","final_state":"completed","exit_code":0}
{"ts":"2026-12-15T02:15:02.856Z","task":"gap-develop-red-priority-filer-cli-unresolvable-in-consumer-host","final_state":"completed","exit_code":0}
{"ts":"2026-12-15T02:36:42.414Z","task":"gap-fan-in-admission-bounded-by-suite-slots","final_state":"completed","exit_code":0}
```

`evaluatedAt=2026-12-15T00:03:19.404Z` 之后有 **7 个 completed 轮**：`00:11:33.949` / `00:47:19.999` / `01:07:52.026` / `01:25:28.485` / `01:40:34.257` / `02:15:02.856` / `02:36:42.414`（`tail -5` 只显示后 5 个，前两个由 `worker-outcome.jsonl` 全量扫出），**载体一次都没被重写** ⇒ 「绿轮没有观测源 ⇒ 载体不刷新」今天仍是**活的直接量**（读盘，不是代理量）。
⚠️ 但这里载体停在的是**良性值** `clean`（不是 reds），所以这一段单独**不能**证明「读面说谎」——它证明的是缺口本身。

**(c) 今日 live 复测 — claudecodeui（finding 的原始载体）**

```
$ node -p 'const j=require("/data/home/yale/work/claudecodeui/.quay/develop-red-set.json"); JSON.stringify({evaluatedAt:j.evaluatedAt,state:j.state,reasonKind:j.reasonKind,consecutiveNonClean:j.reading.consecutiveNonClean,reds:j.reds.length})'
{"evaluatedAt":"2026-12-15T01:32:14.473Z","state":"reds","reasonKind":null,"consecutiveNonClean":2,"reds":2}

$ tail -5 /data/home/yale/work/claudecodeui/.quay/worker-outcome.jsonl | jq -c '{ts,task,final_state,exit_code}'
{"ts":"2026-12-14T18:21:28.254Z","task":"gap-ac120-criterion-red-is-uncommitted-first-open-scroll-wip","final_state":"completed","exit_code":0}
{"ts":"2026-12-14T18:21:29.271Z","task":"custom-claude-model-effort-phase3-tests","final_state":"completed","exit_code":0}
{"ts":"2026-12-14T18:35:05.078Z","task":"gap-ac178-startup-guard-cannot-afford-a-replay","final_state":"completed","exit_code":0}
{"ts":"2026-12-15T01:17:51.419Z","task":"gap-transcript-follow-bootstrap-unresolved-anchor-inert","final_state":"exited-not-landed","exit_code":0}
{"ts":"2026-12-15T01:32:17.237Z","task":"gap-transcript-follow-bootstrap-unresolved-anchor-inert","final_state":"completed","exit_code":0}
```

该载体今天**由最后一次红轮重写过**（01:32:14.473Z 的 `baseline-red` 步 → 01:32:17.237Z completed）⇒ 它今天**不是** stale 的；`consecutiveNonClean` 已从立案时的 5 变成新一段连续红的 2（`nonCleanSince=2026-12-15T01:17:51.244Z`）。⇒ 「载体已收敛」不是修复生效，而是红轮又写了一次；绿轮缺口未因此消失（见 (b)）。

### EV2 — AC2：读面逐字 stdout（live + 立案时载体 replay）

**(a) live（claudecodeui 当前载体，今天的真载）

```
$ WT=/data/home/yale/work/quay-worktrees/gap-develop-red-set-carrier-stale-on-green-round
$ cd "$WT" && node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --root /data/home/yale/work/claudecodeui --json
{"carrier":".quay/develop-red-set.json","evaluated":true,"reason":null,"develop":"7ef573cd49258670875e282dbd76a7e734b0f92f","evaluatedAt":"2026-12-15T01:32:14.473Z","state":"reds","reds":2,"reasonKind":null,"notEvaluatedReason":null,"reading":{"consecutiveNonClean":2,"nonCleanSince":"2026-12-15T01:17:51.244Z","ageMinutes":14,"state":"reds"},"derived":false,"liveAgeMinutes":83,"threshold":{"consecutiveNonClean":3,"ageMinutes":60},"crossed":false,"triggeredBy":[],"action":{"threshold":{"consecutiveNonClean":3,"ageMinutes":60},"crossed":false,"triggeredBy":[],"at":"2026-12-15T01:32:14.473Z","action":"none","taskId":null,"reason":null,"actedAt":null}}
```

`"state":"reds"` ✔ / `"consecutiveNonClean":2`（⛔ 不是立案时的 5）。

**(b) replay：把 Finding 逐字记录的立案时载体喂给今天的读面（⚠️ fixture，不是 live 载体）**

```
$ cat /tmp/gdrs-evidence/ws/.quay/develop-red-set.json     # 由 Finding 那一段逐字重建（evaluatedAt/reading/reds 三处字段）
{ "develop": "997d9fa5d7fee544bac6749bc3de1bd517963292", "evaluatedAt": "2026-12-14T15:32:15.743Z", "state": "reds", …,
  "reading": { "consecutiveNonClean": 5, "nonCleanSince": "2026-12-14T15:03:46.057Z", "ageMinutes": 28, "state": "reds" } }

$ node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --root /tmp/gdrs-evidence/ws --json
{"carrier":".quay/develop-red-set.json","evaluated":true,"reason":null,"develop":"997d9fa5d7fee544bac6749bc3de1bd517963292","evaluatedAt":"2026-12-14T15:32:15.743Z","state":"reds","reds":1,"reasonKind":null,"notEvaluatedReason":null,"reading":{"consecutiveNonClean":5,"nonCleanSince":"2026-12-14T15:03:46.057Z","ageMinutes":28,"state":"reds"},"derived":false,"liveAgeMinutes":698,"threshold":{"consecutiveNonClean":3,"ageMinutes":60},"crossed":true,"triggeredBy":["consecutiveNonClean"],"action":null}
```

`"state":"reds"` ✔ 与 `"consecutiveNonClean":5` ✔ 只在 (b) 上复现。

**判读（分工必须说清）**：读面本身**没有说谎的逻辑**——它逐字回读载体（`derived:false`）。说谎的是**载体**（EV1 的 no-observation 缺口把一份旧红留在那里），而读面忠实地把它念出来。这正是人裁定「候选 3」要拆开的两件事：让载体自己承认「这一轮没测」，而不是让读面去猜。⛔ 因此 (b) 是复现工具，不是「修了读面」的证据。

### EV3 — AC3：观测源与写入点的按位置计数（含零计数的正控）

```
$ cd <worktree> && grep -c "develop-red-set" plugin/scripts/worker-fan-in.ts
24

$ grep -n "develop-red-set" plugin/scripts/worker-fan-in.ts | head -3
512:   *  `loop.rerun_command`）。存在的理由：`gap-develop-red-set-writer` 的「基线全绿 ⇒ 评估过、零红」
670:  /** 本轮在 develop 基线树上得到的**读数**（`gap-develop-red-set-writer` 的输入；⛔ 本文件不落盘，
672:   *  **三态**（`gap-develop-red-set-empty-conflates-clean-with-not-evaluated`）：

$ grep -n 'traceSuiteEvent("develop-red-set"' plugin/scripts/worker-fan-in.ts
4745:      traceSuiteEvent("develop-red-set", {
```

⇒ 24 命中里**产生观测**的只有 1 处（4745），它在 baseline-red 的 A/B 分支内；其余是注释 / 类型 / 载体读写。

```
$ grep -c "applyDevelopRedSet" plugin/scripts/worker-driver.ts
0

$ grep -c "applyDevelopRedObservation" plugin/scripts/worker-driver.ts
4

$ grep -n "applyDevelopRedObservation" plugin/scripts/worker-driver.ts
505:  // `applyDevelopRedObservation` 与 `--mechanical-fan-in` 入口用的就是这个绑定。
2181: *  ⛔ **缺省不启用**：`applyDevelopRedObservation` 的生产动作只由 driver 的 `--mechanical-fan-in`
2200:export function applyDevelopRedObservation(opts: {
9843:    const redSet = applyDevelopRedObservation({        ← 调用点（唯一）
```

**零计数的正控（硬规则 2 的另一半，必做）——结论不是「改名」，是 finding 文本点名的第二个符号本来就写错了**：

```
$ git log --oneline --all -S"applyDevelopRedSet"
f7c1a9f10 tasks: gap-develop-red-set-carrier-stale-on-green-round task_write by cli:349194
a0bb96949 tasks: gap-develop-red-set-carrier-stale-on-green-round task_write by cli:608493
```

`applyDevelopRedSet` 在**全部历史**里只命中两个 task-file 提交（即**只有本任务自己的正文提到它**），代码里从来没有这个符号。真正的写入函数一直是 `applyDevelopRedObservation`（2822285da 2026-10-27 引入写入点，95c1e9084 2026-12-11 加读数），**立案前就存在**：

```
$ git grep -c "applyDevelopRedObservation" 361fdcfbb -- plugin/scripts/worker-driver.ts   # 立案当日(2026-12-14)的 worker-driver.ts
4
```

⇒ AC3 的结论（观测只在 baseline-red 路径产生、写入点唯一）**不受影响**；但它点名的第二个符号 `applyDevelopRedSet` 是**幻觉符号**，本任务在此更正为 `applyDevelopRedObservation`。同段引用的 `worker-driver.ts:1988` 行号也已漂移（今日 1988 行是 worker 回收逻辑），故此后一律按**符号名 + 当前行号**定位，⛔ 不按旧行号。

### EV4 — AC4：三候选成本表（⛔ 表内不填任何阈值数字）

| 候选 | 新增载体字段 | 需要跑的命令 | 每轮是否要跑 develop-only suite |
|---|---|---|---|
| 1 现状 + 年龄 | 无新增字段：沿用 `evaluatedAt`，读面用派生的 `liveAgeMinutes` 与既有 threshold 判据（阈值本体不在本表取值） | `worker-driver.ts --develop-red-reading --root <ws> --json`（只读载体，无 git 操作） | 否 |
| 2 前进即撤销（逐 key） | `reds[].withdrawnAt` + `reds[].withdrawnBecause`；另记 `developAdvance:{from,to}`（develop sha 前后） | `git -C <ws> rev-list --count <carrier.develop>..develop` + 本任务 delta（`git diff --name-only <base>..HEAD`），再回填载体 | 否 |
| 3 诚实第三态（人裁定 D） | `state:"not-evaluated"` + `reasonKind`/`reason:"no-observation-on-green-round"`；`reds` 原样保留、`reading.state` 跟着第三态 | 无新增命令：写入复用 `--mechanical-fan-in` 的唯一写点；读面仍是 `--develop-red-reading` | 否 |

三列都只看**结构成本**（要写什么、要跑什么、是否要跑 develop-only suite），不预设任何时长/阈值——「成本结构未知前不设数值阈值」（硬规则 4 推论）。

### EV5 — AC5：裁定已到 + 后续任务已开出、已落地、已互链

```
$ cd /data/home/yale/work/quay && git show develop:tasks/gap-develop-red-set-honest-not-evaluated-on-green-round.md | head -5
---
id: gap-develop-red-set-honest-not-evaluated-on-green-round
title: 绿轮诚实第三态：carrier 写 not-evaluated + reason，读面把「红」与「读数过期」分开（人裁定 D=3）
status: done

$ git show develop:tasks/gap-develop-red-set-honest-not-evaluated-on-green-round.md | grep -c "gap-develop-red-set-carrier-stale-on-green-round"
1
```

- 人裁定：本任务体尾部 `_2026-12-14T16:42:30.537Z_` 行逐字记录「人 2026-12-15 裁定：D 取候选 3（诚实第三态）」。
- 后续 contract 任务 `gap-develop-red-set-honest-not-evaluated-on-green-round` 在 **develop** 上 `status: done`；双向互链成立（本任务体那行点名它；它正文首行点名本 finding，命中 1）。
- ⇒ 立案时的「待外部」已由该裁定解除，本任务按 AC5 的要求**只记录、不实现**。

### EV6 — 补充观察（不阻塞本任务）：修复在源码面已落地，但**运行中的生产 driver 仍是旧二进制**

```
$ ps -eo pid,lstart,args | grep -- '--mechanical-fan-in' | grep -v grep
3756861 Tue Dec 15 10:39:24 2026 node /data/home/yale/.claude/plugins/cache/quay/quay/0.31.1/scripts/dist/worker-driver.js --mechanical-fan-in --task SADL-08 …

$ B=/data/home/yale/.claude/plugins/cache/quay/quay/0.31.1/scripts/dist/worker-driver.js
$ grep -c "no-observation-on-green-round" "$B"
0
$ grep -c "develop-red-reading" "$B"
0
# 正控：同一 token 在 develop 源的 plugin/scripts/worker-fan-in.ts
$ grep -c "no-observation-on-green-round" plugin/scripts/worker-fan-in.ts
4
```

⇒ 打包插件 0.31.1（2026-11-02 构建）里**没有**这套修复；EV1(b) 里「quay 载体跨 7 个 completed 轮没被重写」正是它的直接量。**本 finding 的机制在源码面已由 d1d906906 落地，在 live 载体上要看到 `not-evaluated` 还需要发版/更新插件**。⚠️ 这是本轮新观察项，**不用来阻塞本任务**——本任务的 AC 是立案时态的读数与裁定记录。

## Dark axis（ADR-007）

- 该轴仍暗,理由:本任务按要求「只记录不实现」，`plugin/scripts/` 与 `packages/` 零改动（EV5/EV6），L_D/L_G 无增量可测
