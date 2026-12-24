---
id: gap-goal-ac-timeout-calibration-derived-from-measured-cost
title: GOAL-927 各臂的 record timeoutMs 必须由实测成本机械派生：声明低于
  measured/0.6、或已声明臂从未被判定时都不得读成 pass
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1059
---
## Proposal

AC-1059 今天在真载体上 exit 0（真读数，不是 fixture），但**没有任何机件从实测成本算出「声明至少该多大」**，而且它自己的判定对标题承诺的 every arm 有一个可复现的漏判。以下读数取于 2026-12-25，判据根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`（`goal gate AC-1059 --dry-run` 回报的 `evaluationRoot`）。

**一、直接量**：`.quay/gate-events.jsonl` 中 `gate:"goal"` 行 373 条，六臂全部被判定：

| AC | measuredMax(ms) | declared timeoutMs | 占声明 | requiredMin = ceil(measured/0.6) |
|---|---|---|---|---|
| AC-1052 | 3325.5 | 90000 | 3.7% | 5543 |
| AC-1053 | 3114.3 | 90000 | 3.5% | 5191 |
| AC-1054 | 90802.3 | 240000 | 37.8% | 151338 |
| AC-1055 | 14460.1 | 90000 | 16.1% | 24101 |
| AC-1056 | 81.4 | 90000 | 0.1% | 136 |
| AC-1057 | 217.6 | 90000 | 0.2% | 363 |

⇒ 六臂均 ≤60%，AC-1059 当前**真绿**，不是空转绿。

**二、判据自身的漏判（本轮实跑负控制）**：把 AC-1054 的 `gate:"goal"` 事件整批剔除后重算同一算法 ⇒ `{"declaredCount":6,"judged":["AC-1052","AC-1053","AC-1055","AC-1056","AC-1057"],"bad":[],"EXIT":0}`。**一条已声明却零事件的臂被静默 `continue` 跳过，判据仍 exit 0** —— 正是硬规则 3b/4c 的空转形态（标题说 every，代码只判「恰好有事件」的那几条）。AC-1050（GOAL-918 的同族判据）用的是同一 `if(d===undefined)continue` 写法，同一不变量在两处各写一遍（硬规则 5b：缺陷成簇）。

**三、代价已有历史读数**（硬规则 12 的发生率证据，不是凭空新建）：AC-1054 的臂实测需 87–112s，先在 60000ms 档被自己的期限杀掉（记 `durationMs=60062`、`not-evaluated (cause=timeout)`），再在声明 `75000ms` 档被杀（`gate spawn error: spawn timeout after 75000ms (SIGKILL)`）；AC-988 同形（GOAL-918，75000ms 被杀之前 `pass` 连持 10 轮）。⇒「声明存在」（AC-1057 已 done）被验过，「声明的**充分性**」只在被杀之后被记录，没有机件在授权那一刻把它算出来。

**四、交付一个四态 fail-closed 机件**（不新建第二份不变量，把已存在的 60% 规则收进单一可执行源）`plugin/scripts/goal-ac-timeout-calibration.ts`：

- 入口 `node --experimental-strip-types plugin/scripts/goal-ac-timeout-calibration.ts --root <ws> --goal <GOAL-ID> [--events <path>] [--threshold <n，默认 0.6>] [--json]`；
- 从 `<root>/goals/AC-*.md` 取该 goal 的声明（`id` + `timeoutMs`）；从 `<root>/.quay/gate-events.jsonl` 取 `gate:"goal"` 事件（末 4MB，容忍截断首行）；
- **每个声明了 `timeoutMs` 的臂都必须被判定**：零事件，或该臂事件缺有限正 `payload.durationMs` ⇒ `NOT-EVALUATED`、exit 3，并逐臂点名（⛔ 不得与 PASS 同形）；
- 任一臂 `declaredMs < ceil(measuredMax / threshold)` ⇒ `FAIL`、exit 1，逐臂打印 measured/declared/required；
- 全部满足 ⇒ `PASS`、exit 0，输出 `{goal, threshold, declaredCount, judgedCount, arms:[{id, events, measuredMaxMs, declaredMs, requiredMinMs, headroomPct, verdict}]}`。

**五、边界**：⛔ 本任务不改 goal 记录、不改 AC-1059/AC-1050 的判据正文——由执行者改写判定自己的那把尺＝自免。判据是否收薄为调用本机件，留给 driver/人 裁定（写成交接注记，不列入本任务验收）。目标外：不把本机件接成 driver/CI 的常设拦截（该拦截自身的使用读数尚不存在，硬规则 12）；不动 GOAL-927 的其余 AC 与其余机制。

<!-- dedup-ref --> 归属溯源：`tasks/gap-goal927-ac-record-timeoutms.md`（status: done，goal_ac: AC-1057）已为六臂补上声明并把 AC-1054 提到 240000，但它只提升数值、没有给出「下一次声明又太小」时的机械派生；本任务补的正是该派生与漏判闭合，二者机制不同，不合并。

## AC

- [x] AC1 `node --experimental-strip-types plugin/scripts/goal-ac-timeout-calibration.ts --help` exit 0，且输出列出 `--root`/`--goal`/`--events`/`--threshold`/`--json`（未知参数不得被静默接受）。
- [x] AC2 在真载体上运行 `--root /data/home/yale/work/quay-worktrees/goal-GOAL-927 --goal GOAL-927 --json` ⇒ exit 0；JSON 满足 `declaredCount === judgedCount`、`declaredCount >= 6`，且每臂 `requiredMinMs === Math.ceil(measuredMaxMs / 0.6)` 与 `declaredMs >= requiredMinMs`；把六臂表逐字贴进任务证据段（读数会随时间前进，准入的是这个形状，不是本轮的毫秒数）。
- [x] AC3 阈值真的参与判定（两向，且不写死毫秒）：令 `r = AC-1054 的 measuredMaxMs / declaredMs`（取 AC2 输出）；`--threshold` 取 `r × 0.9` ⇒ exit 1 且输出点名 AC-1054；取 `r × 1.1`（若 ≥1 则取 0.999）⇒ exit 0。
- [x] AC4 已声明但未被判定的臂不得读成 pass：以真载体 root 加一份「把 AC-1054 的 `gate:"goal"` 行全部删除」的 `--events` 垫片运行 ⇒ **exit 3**、输出含 `NOT-EVALUATED` 并点名 AC-1054；再把某臂事件的 `payload.durationMs` 置为缺失 ⇒ exit 3（不是 0）。两行实际输出贴出。
- [x] AC5 太小声明必红（不写死数值）：临时 root 复制真 `goals/`，把 AC-1054 的 `timeoutMs` 设为工具自报的 `requiredMinMs - 1`，事件用真载体那份 ⇒ exit 1，并逐字点名 AC-1054 的 measured/declared/required。
- [x] AC6 `plugin/test/goal-ac-timeout-calibration.test.mjs` 覆盖 PASS / FAIL（太小声明）/ NOT-EVALUATED（零事件臂、缺 durationMs、事件文件不可读）三态与 0/1/3 退出码；`bash scripts/test.sh --for-task <本任务 id>` 绿。
- [x] AC7 `bash plugin/scripts/capability-catalog.sh --json` exit 0，且输出中新脚本的 question 非 null（新脚本进入发布集即被分类）。

## DoD

- **真落地（DIR-026 Reading A）**：机件在**真载体** `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 上被实际运行（不是 fixture 回显），AC2 的六臂表、AC3 的两向阈值输出、AC4 的两行负控制、AC5 的红臂输出逐字贴进任务证据段，并各带真实退出码——「测试绿」不是本任务的达标线。
- AC7 的 catalog 门绿（新脚本有条目、question 非 null），AC6 的 scoped suite 绿。
- 边界留痕：`git diff --stat -- goals/` 为空，即本轮没有改写任何 goal 记录（AC-1059/AC-1050 的判据正文原样保留）。
- 注记（记录，不是验收项，也不由执行者执行）：AC-1059 的判据可收薄为调用本机件，AC-1050（GOAL-918）同族可复用；是否改 goal 记录由 driver/人 裁定。

## 实现轮读数（2026-12-25，执行轮；真载体 = /data/home/yale/work/quay-worktrees/goal-GOAL-927）

机件：`plugin/scripts/goal-ac-timeout-calibration.ts`（实现提交 `5c0dc8ca6`）；测试：`plugin/test/goal-ac-timeout-calibration.test.mjs`；catalog 声明：`plugin/scripts/capability-catalog-declarations.json`。以下每条都是真命令的真输出，各带真实退出码（⛔ 不是 fixture 回显）。

### AC1 — `--help` exit 0 列出五参数；未知参数 exit 2

```
$ node --experimental-strip-types plugin/scripts/goal-ac-timeout-calibration.ts --help
usage: goal-ac-timeout-calibration.ts --root <workspace> --goal <GOAL-ID> [--events <path>] [--threshold <n>] [--json]

Calibrate every declared record timeoutMs of a goal's acceptance arms against measured goal-gate cost.

  --root <dir>      workspace root holding goals/AC-*.md (required)
  --goal <id>       goal whose declared arms are judged, e.g. GOAL-927 (required)
  --events <path>   gate-event JSONL carrier (default: <root>/.quay/gate-events.jsonl; last 4 MB read)
  --threshold <n>   headroom fraction, 0 < n <= 1 (default: 0.6); a declaration must be >= ceil(measuredMaxMs / n)
  --json            machine-readable report on stdout
  --help, -h        print this usage and exit 0

Exit codes: 0 = PASS; 1 = FAIL (a judged arm declares below its measured-cost bound);
            3 = NOT-EVALUATED (a declared arm could not be judged, or a carrier is unreadable);
            2 = usage error.
EXIT=0

$ node --experimental-strip-types plugin/scripts/goal-ac-timeout-calibration.ts --root . --goal GOAL-927 --bogus
unknown argument: --bogus
EXIT=2
```

### AC2 — 真载体六臂：`declaredCount === judgedCount === 6`，exit 0

`--root /data/home/yale/work/quay-worktrees/goal-GOAL-927 --goal GOAL-927 --json` ⇒ `EXIT=0`，
`{"goal":"GOAL-927","threshold":0.6,"declaredCount":6,"judgedCount":6,"verdict":"PASS", ...}`。

| AC | events | measuredMaxMs | declaredMs | requiredMinMs | headroomPct | verdict |
|---|---|---|---|---|---|---|
| AC-1052 | 72 | 3325.49934 | 90000 | 5543 | 96.3 | PASS |
| AC-1053 | 72 | 3114.260972 | 90000 | 5191 | 96.5 | PASS |
| AC-1054 | 72 | 90802.279075 | 240000 | 151338 | 62.2 | PASS |
| AC-1055 | 72 | 14460.113465999999 | 90000 | 24101 | 83.9 | PASS |
| AC-1056 | 72 | 81.3537110000002 | 90000 | 136 | 99.9 | PASS |
| AC-1057 | 13 | 217.58619 | 90000 | 363 | 99.8 | PASS |

逐臂核对（同一 JSON）：`requiredMinMs === Math.ceil(measuredMaxMs / 0.6)` ∧ `declaredMs >= requiredMinMs` 对六臂全部为真（AC-1054: ceil(90802.279075/0.6)=151338 ≤ 240000）。

### AC3 — 阈值两向（r = 90802.279075 / 240000 = 0.37834282947916664）

```
$ ... --threshold 0.34050854653125   # r × 0.9
FAIL — goal GOAL-927: 1 of 6 declared arm(s) declare less than the measured-cost bound requiredMinMs = ceil(measuredMaxMs / 0.34050854653125)
  AC-1054 events=72 measuredMaxMs=90802.28 requiredMinMs=266667 declaredMs=240000 headroomPct=62.2 verdict=FAIL cause=declared-below-measured-cost
EXIT=1

$ ... --threshold 0.41617711242708333   # r × 1.1
PASS — goal GOAL-927: all 6 declared arm(s) are judged and declare at least the measured-cost bound (threshold 0.41617711242708333)
  AC-1054 events=72 measuredMaxMs=90802.28 requiredMinMs=218182 declaredMs=240000 headroomPct=62.2 verdict=PASS
EXIT=0
```

### AC4 — 已声明未判定臂不读成 pass（两行负控制，exit 3）

垫片由**真载体末 4MB 窗口**生成（`{"windowLines":10681,"noAc1054Lines":10609,"ac1054Dropped":72,"ac1056DurationsDropped":72}`）；同一窗口未改动 ⇒ `{"verdict":"PASS","declaredCount":6,"judgedCount":6}` `EXIT=0`（证明窗口本身不是红因）。

```
# a) 删除 AC-1054 的全部 gate:"goal" 行
$ ... --events <shim>/events-no-ac1054.jsonl
NOT-EVALUATED — goal GOAL-927: cause=no-events; a declared arm could not be judged, so no calibration verdict is derivable
  AC-1054 events=0 measuredMaxMs=null declaredMs=240000 headroomPct=null verdict=NOT-EVALUATED cause=no-events
EXIT=3

# b) 删除 AC-1056 事件的 payload.durationMs
$ ... --events <shim>/events-no-duration.jsonl
NOT-EVALUATED — goal GOAL-927: cause=missing-duration; a declared arm could not be judged, so no calibration verdict is derivable
  AC-1056 events=72 measuredMaxMs=null declaredMs=90000 headroomPct=null verdict=NOT-EVALUATED cause=missing-duration
EXIT=3
```

（两行都是「该臂未被判定」，⛔ 不是 PASS；旧 AC-1059 内联判据在同一载体上对 (a) 仍返回 `{"declaredCount":6,"judged":[5 ids],"bad":[],"EXIT":0}` —— 本机件正是闭合该漏判。）

### AC5 — 太小声明必红（临时 root = 真 `goals/` 副本，AC-1054 `timeoutMs` 240000→151337 = AC2 requiredMinMs−1）

```
FAIL — goal GOAL-927: 1 of 6 declared arm(s) declare less than the measured-cost bound requiredMinMs = ceil(measuredMaxMs / 0.6)
  AC-1054 events=72 measuredMaxMs=90802.28 requiredMinMs=151338 declaredMs=151337 headroomPct=40 verdict=FAIL cause=declared-below-measured-cost
EXIT=1
```

### AC6 — 测试三态 + scoped suite 绿

`node --experimental-strip-types --test plugin/test/goal-ac-timeout-calibration.test.mjs` ⇒ `tests 12 / pass 12 / fail 0`（PASS ×2、FAIL 太小声明、NOT-EVALUATED 零事件臂 / 缺 durationMs / 事件文件不可读、`--help`+未知参数、阈值两向、body-mention-not-declaration、纯函数直调）。

`bash scripts/test.sh --for-task gap-goal-ac-timeout-calibration-derived-from-measured-cost --allow-thin` ⇒
`ℹ tests 300 / pass 300 / fail 0 / cancelled 0 / skipped 0` + `TEST_SH_EXIT=0`（scoped 门绿；静态检查层与选中的测试层一起跑；在合并当前 develop tip `d85336e` 的树上重跑仍绿）。

### AC7 — 新脚本进入 catalog 且 question 非 null

`bash plugin/scripts/capability-catalog.sh --json` ⇒ `EXIT=0`；新条目：
`{"file":"goal-ac-timeout-calibration.ts","question_null":false,"ships":true,"cadence":"按需","last_reaffirmed":"2026-12-25","matching":"position"}`。

### DoD 边界

`git diff --stat -- goals/`（工作树）为空；本任务自己的实现提交 `git show --stat --oneline 5c0dc8ca6 -- goals/` 亦为空 ⇒ 本轮没有改写任何 goal 记录（AC-1059/AC-1050 判据正文原样）。develop 合并提交带来的 `goals/` 变化属他人任务，不是本任务写入。

### ADR-007 暗轴读数

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 (files=805, edges=2602, exit 0)

## Touches

- plugin/scripts/goal-ac-timeout-calibration.ts
- plugin/test/goal-ac-timeout-calibration.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-goal-ac-timeout-calibration-derived-from-measured-cost.md

## Blocker

**2026-12-24T21:32:23.400Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite never started (0/798 files) — static-check red — failed checkers: rhythm-consumer-check(exit=1) (0 tests executed) — static gate failed closed on rhythm-consumer-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-goal-ac-timeout-calibration-derived-from-measured-cost~wk-prod-anchor~1798147266069-f220f8.log
- run_id：wk-prod-anchor
- session_id：e6ef3d35-c869-4964-b164-d119dd56ea74
