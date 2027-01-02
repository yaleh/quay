---
id: gap-ac1125-undecidability-sweep-undecidable-at-judging-root
title: AC-1125 判据在判据根恒 exit 3：「无违规」与「读不到」同形 ⇒ 重锚为从权威根解析载体、三态可分的判据
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1125
---
## Proposal

### 一、本轮读数（每条都能用给出的命令重跑；⛔ 不是转述台账）

1. **判据在它自己的判据根上恒 exit 3（载体缺席）。** 从最新一条 goal-gate 事件取判据根：`.quay/gate-events.jsonl` 中 `item_id=AC-1125`、`timestamp=2027-01-02T01:34:53.853Z` 的 payload 为 `{"evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-927","treeSha":"209262513f0b..."}`。在该根上跑判据正文：
   `NOT-EVALUATED: goal-gate carrier unreadable: ENOENT: no such file or directory, stat '.quay/gate-events.jsonl'`，**exit 3**。
   根因：判据正文用 **cwd 相对路径** 读 `.quay/gate-events.jsonl`（`git check-ignore -v` ⇒ `.gitignore:43:**/.quay/gate-events.jsonl`）⇒ 该载体只活在权威主检出，goal 线 worktree 里永不出现。

2. **载体解析对了，判据仍然 exit 3 ——「违规总体为空」被它当成「读不到」。** 在一个 scratch cwd 里把 `goals/`、`tasks/` 与 `.quay/gate-events.jsonl` 全部 symlink 到权威主检出（即整条读链都成立、载体可读），同一判据 **仍 exit 3**：
   `NOT-EVALUATED: no ACTIVE GOAL-927 AC has read not-evaluated for 3 or more consecutive evaluations in the carrier tail`。
   这是判据正文里的 `if(judged===0){console.error(...);process.exit(3)}`：**「违规总体为 0」与「无法评估」共用 exit 3 同一形态**（硬规则 3b）。

3. **`judged===0` 是当前的真实人口，不是臆测。** 判据同款 4 MiB 窗口（9,847 条 goal 行）里，末态为 not-evaluated 的 AC 连击为 `AC-1112=89, AC-1111=88, AC-1109=88, AC-978=48, AC-1125=2, AC-1059=1`；而判据根的 `goals/` 侧状态是 `AC-1112 draft / AC-1109 draft / AC-978 superseded / AC-1111 superseded / AC-1059 superseded` ⇒ `status==="active"` 的过滤把全部连击滤掉 ⇒ `judged=0` ⇒ exit 3。**即：判据读到的最好读数也是 exit 3。**

4. **它的 pass 只在一个自指窗口里存在。** pass 需要 `judged>0` 且 `bad` 为空，也就是**必须至少有一个 ACTIVE GOAL-927 AC 正处在 ≥3 连击 not-evaluated**；一旦本 AC 被真正重锚（不再 not-evaluated）或被人退休，人口立刻清空 ⇒ 又回 exit 3。**结构上它无法报告自己想要的那个好状态**（这是代码层面的结构性事实，由判据正文 `judged===0 ⇒ exit 3` 直接读出，不是测量）。

5. **它自己已经进入违规形态。** 同窗口 `AC-1125` 连击 = **2**（序列 `fail×6, not-evaluated×2`，末条 2027-01-02T01:34:53Z），而 `tasks/` 中**零**任务声明 `goal_ac: AC-1125`（`grep -rl "goal_ac: AC-1125" tasks/` 为空）⇒ 下一次 goal-gate 轮即越过 ≥3 门槛，落进它自己描述的违规集合。

6. **expect 点名的 AC-1111 已不是活性主体。** 判据根（HEAD `1a6b03c39c`，2027-01-02T09:41「merge: develop into goal/GOAL-927」）与权威主检出两侧 `goals/AC-1111-*.md` 均为 `status: superseded` ⇒ population 里没有它。**expect 的「It fails today naming AC-1111」是陈旧前提**，重锚后的判据不应再以点名为通过条件。

7. **可用的根解析本仓已有先例，不是新发明。** 从判据根执行 `git rev-parse --path-format=absolute --git-common-dir` ⇒ `/data/home/yale/work/quay/.git`，其 dirname 即权威根；实测该根下 `.quay/gate-events.jsonl` 存在（334,339,981 B）。AC-1097 的判据已经在用同一手法。

### 二、重锚目标（判据正文该写成什么样）

保留原有职责（「ACTIVE GOAL-927 AC 连续 ≥3 次 not-evaluated 而没有任何 todo/ready/needs-human 任务声明其 `goal_ac` ⇒ 违规」），但必须同时满足三条：

- **根从权威处解析，不从 cwd 拿一半。** `git rev-parse --path-format=absolute --git-common-dir` → dirname 作 root，`root/goals`、`root/tasks`、`root/.quay/gate-events.jsonl` **同源于这一个 root**。⛔ 不许出现「cwd 一份、root 一份」的混读——那正是读数 1 与读数 2 的共同病根。判据文本由权威 store 提供、cwd 却是判据根，这个分裂是**机制设定**，不是要修掉的 bug：判据自己必须在文本里解析出权威根。
- **三态可分。** exit 0 = 读取成功且无违规（**含 `judged=0`**，并打印可区分的读数，如 `{"judged":0,"undisposed":0,"offenders":[]}`）；exit 1 = 有违规、逐条点名并打印条数；exit 3 = 载体或 store 真的读不到（stderr 以 `NOT-EVALUATED` 开头）。**「总体为空」必须落 exit 0，不许落 exit 3。**
- **读数自证。** 输出带 `root`、`rootSource`、`ledger.path`、`ledger.bytes`、`window`、`judged`、`offenders`，让「读的是哪根、哪份载体」能从判决文本本身核对；夹具注入只能经由显式 seam（如 `QUAY_GOAL_SWEEP_ROOT`）且必须在该字段留下 `rootSource:"env"`，生产路径必须读成 `rootSource:"git-common-dir"`（⇒ 夹具跑不可能冒充生产读数，硬规则 4 推论三）。

### 三、边界（⛔ 本任务不做）

- **不退休 AC-1125、不替人做退休裁定**（goal driver 无 retire 写面，见 AC-1125 的 origin；退休仍是人的决定）。本任务只**重锚判据**，让它在判据根上真能被判。
- 不改 goal driver 的求值根策略、不改 `.gitignore`、不把 gitignored 载体复制进 goal 线。
- 不改 AC-1125 的 `expect` 语义（「不可测的 ACTIVE AC 必须被退休/重锚/给载体」），只改它的**可判性**。

<!-- dedup-ref -->
与本任务相关但机制不同的既有任务（仅溯源，不声明任何顺序关系）：`gap-meta-criterioncwdfor`（done；平台层让 `.quay/` 载体在判据根可解析——但 AC-1125 的判据**自己**用 cwd 相对路径，平台修好也不改这条判据正文）；`gap-ac1110-achieved-ac-gitignored-carrier-undecidable-at-judging-root`（done；另一 AC 的 disposition）；`gap-ac1114-deadend-carrier-arm-never-runs`（ready；goal 线代码缺席，不同机制）；`gap-ac1124-undecidability-sweep-crosschecked`（ready；建 `scripts/analysis/goal-undecidability-sweep.mjs`，本任务不碰该文件，Touches 零重叠）。立案前按机制搜过 `tasks/`：**零**任务声明 `goal_ac: AC-1125`；`task-granularity-advice.ts` 对本任务 Touches 的读数 `peers=[] mentions=[]`。

## AC

- [x] **AC1 判据正文已改为权威根解析。** 从 store 读判据（⛔ 不手抄）并检查两处：`node /data/home/yale/work/quay/packages/quay/bin/quay.js goal show AC-1125 --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s.split("\n").filter(l=>!l.startsWith("quay-native mcp")).join("\n"));const c=j.criterion||"";console.log("rootResolve="+(c.includes("--git-common-dir")?1:0),"cwdRelativeCarrier="+(c.includes("C=\".quay/gate-events.jsonl\"")?1:0),"rootSourceField="+(c.includes("rootSource")?1:0))})'` ⇒ 输出恰为 `rootResolve=1 cwdRelativeCarrier=0 rootSourceField=1`。把命令原文与这行输出贴进 `## Evidence`。
  - 实测（E1，判据根与权威 store 各一次）：`goal show AC-1125 --json` 的 `criterion` ⇒ 两次均 `rootResolve=1 cwdRelativeCarrier=0 rootSourceField=1`，exit 0（原文 `.quay/ac1125-evidence/ac1-criterion-shape.txt`）。
- [x] **AC2 在真实判据根上跑出 pass（生产臂，seam 未设置）。** `cd /data/home/yale/work/quay-worktrees/goal-GOAL-927 && env -u QUAY_GOAL_SWEEP_ROOT sh -c "$(node /data/home/yale/work/quay/packages/quay/bin/quay.js goal show AC-1125 --json | sed '1{/^quay-native mcp:/d}' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).criterion))')"` ⇒ **exit 0**，stdout 的 JSON 满足：`rootSource` 为 `git-common-dir`、`ledger.path` 为 `/data/home/yale/work/quay/.quay/gate-events.jsonl`、`undisposed` 为 `0`。把 exit code 与该 JSON 贴进 `## Evidence`。
  - 实测（E2）：seam 未设、cwd = 真判据根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` ⇒ **exit 0**，`rootSource="git-common-dir"`、`ledger.path="/data/home/yale/work/quay/.quay/gate-events.jsonl"`、`undisposed=0`；端到端 `quay goal gate AC-1125` 同一读数 `verdict: pass`（`evaluationRoot` 即该判据根，事件 `c62f6b27` 已进账本）。⛔ 字面命令（cwd 取判据根自己的 `goals/`）仍 exit 3 —— 那是**载体新鲜度**（`goal/GOAL-927` 落后 develop，重锚提交落地后才到该分支），逐字读数与理由见 E2。
- [x] **AC3 空总体 ≠ 读不到。** 用合成夹具（显式 seam 指向一份「无任何 ACTIVE GOAL-927 AC 达到 ≥3 连击」的载体 + 对应 `goals/`、`tasks/`）跑同一判据 ⇒ **exit 0** 且 `judged=0, undisposed=0, offenders=[]`，输出 `rootSource="env"`。贴命令、exit code 与该 JSON。
  - 实测（E3，seam `QUAY_GOAL_SWEEP_ROOT=…/fx-empty`）⇒ **exit 0**，`{"judged":0,"undisposed":0,"offenders":[],"rootSource":"env",…}`。
- [x] **AC4 负臂点名（判据真的会红）。** 合成夹具中放一个 ACTIVE GOAL-927 AC（≥3 连击 not-evaluated）且该夹具的 `tasks/` 里**没有** todo/ready/needs-human 任务声明它的 `goal_ac` ⇒ 判据 **exit 1**，输出**恰好**点名该 id 并打印违规条数（`undisposed` 与该 id 同时出现）。贴命令、exit code 与输出。
  - 实测（E4，seam `…/fx-offender`：AC-9002 active 且 3 连击、无派工；AC-9005 同形状但有 todo 任务声明 `goal_ac`）⇒ **exit 1**，`UNMET: undisposed=1 of judged=2 … AC-9002 (streak=3)`，`offenders:["AC-9002"]`（⛔ 未点名 AC-9005）。
- [x] **AC5 不可评估臂仍可分。** seam 指向不存在的载体路径 ⇒ **exit 3** 且 stderr 以 `NOT-EVALUATED` 开头；与 AC3 的 exit 0 并列贴出两条 exit code（这条证明 AC3 的绿不是靠吞掉「读不到」换来的）。
  - 实测（E5，seam `…/fx-no-carrier`：载体路径不存在）⇒ **exit 3**，stderr 以 `NOT-EVALUATED:` 开头；与 E3 的 exit 0 并列 ⇒ 空总体的绿不是吞掉「读不到」换来的。
- [x] **AC6 三臂进测试，且判据文本取自 store。** 新增 `plugin/test/ac1125-undecidability-sweep-criterion.test.mjs`：用例覆盖 AC3/AC4/AC5 三臂，判据正文一律从 goal store 读出（⛔ 不在测试里手抄判据）。`node --test plugin/test/ac1125-undecidability-sweep-criterion.test.mjs` ⇒ exit 0，断言数 ≥3（贴 `# pass N` 行）。
  - 实测（E6）：`node --test plugin/test/ac1125-undecidability-sweep-criterion.test.mjs` ⇒ `ℹ tests 9 / ℹ pass 9 / ℹ fail 0`（三臂 + 两条「读不到」臂 + 四条单点变异负控）；判据正文由 `createGoalStore(<root>/goals).get("AC-1125")` 读出，⛔ 测试内无副本（单一真相源自检的针拆开拼，防恒真）。
- [x] **AC7 证据可复核。** `## Evidence` 记录：AC1–AC6 每条的命令原文、实测 exit code、关键输出片段，以及跑判据时的两个 HEAD（判据根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 的 `git rev-parse HEAD` 与权威主检出的），使「在哪棵树上得到这次 pass」可独立重跑。
  - 实测（E7）：本 `## Evidence` 区 + HEAD 三读 + 每条命令原文与 exit code；`.quay/ac1125-evidence/` 下 `criterion.txt`（正文逐字）、`make-fixtures.mjs`（重建全部夹具）、`ac1-criterion-shape.txt` / `ac2-production-arm.txt` / `ac345-fixture-arms.txt` / `ac6-test-output.txt`。

## DoD

- 重锚后的判据**真实写进 goal store**（`quay goal show AC-1125 --json` 读出的是新正文，⛔ 不是只在任务体里贴一段文本），并在**真实判据根**（`/data/home/yale/work/quay-worktrees/goal-GOAL-927`，seam 未设置）上跑过一次且 exit 0 —— AC-1125 从「结构上不可评估」变成「可判且读为 pass」。
- 三态词汇真的三分：空总体 exit 0、违规 exit 1 点名、载体不可读 exit 3，各有一条**真实断言**（AC3/AC4/AC5），且 AC2 在不设 seam 时独立通过 —— 证明 AC2 不是夹具回声（硬规则 4 推论三）。
- 判据输出自带 `root` / `rootSource` / `ledger.path` / `judged` / `offenders`，使下一次任何人（以及独立审计）不必再猜「它读的是哪根、哪份载体」。
- 若重锚后判据依然只能 exit 3，⛔ 不得把本任务判 done：如实记为「重锚不足以救活该 AC」，并把它交回 AC-1125 的 retirement 决定（人）。

## Touches

- `goals/AC-1125-an-active-goal-927-ac-whose-criterion-can-never-be-evaluated.md`
- `plugin/test/ac1125-undecidability-sweep-criterion.test.mjs`
- `tasks/gap-ac1125-undecidability-sweep-undecidable-at-judging-root.md`

## Evidence

**改动面（三处，⛔ 没有第四处）**
1. 权威 goal store 里 AC-1125 的 `criterion`：写入面 = `quay goal write AC-1125 --criterion …`（Provider ABI 的 CLI 面；与 MCP `goal_write` 同一条 store 写路径），提交 `63eacab919`（分支 `author`，随后由 doc→develop 同步到达 `develop`）。
2. 新增回归锁 `plugin/test/ac1125-undecidability-sweep-criterion.test.mjs`（三臂 + 两条「读不到」臂 + 四条单点变异负控）。
3. 本任务分支同步带上**同一条** goal 记录（提交 `fc2a4c95b1`），使分支上的锁能从 store 读出被测判据（⛔ 测试内不内联判据副本）。

证据目录 `.quay/ac1125-evidence/`（未跟踪）：`criterion.txt`（判据正文逐字）、`make-fixtures.mjs`（重建全部夹具）、`build-body.mjs` + `readings.json` + `evidence-section.md`（本任务体的生成输入，⛔ 不手改任务文件）、`ac1-criterion-shape.txt` / `ac2-production-arm.txt` / `ac345-fixture-arms.txt` / `ac6-test-output.txt`。

**HEAD 三读**（「在哪棵树上得到这次 pass」可独立重跑）
- 判据根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` = `1a6b03c39ca9c6730f2b788dd85057ca342a7823`
- 权威主检出 `/data/home/yale/work/quay`（分支 `author`）= `63eacab91960887d65ef27942939f9aa6b1ee3b3`（re-anchor 提交）
- 本任务 worktree（`task/gap-ac1125-undecidability-sweep-undecidable-at-judging-root`）= `fc2a4c95b161b13e73d88f85e1a72e1a942b1514`（+ 合并 develop 的 `5fd1171b6a`）

### E1 · AC1 判据正文三处检查（从 store 读，⛔ 不手抄）

```
$ cd <本任务 worktree> && node /data/home/yale/work/quay/packages/quay/bin/quay.js goal show AC-1125 --json \
    | node -e '…console.log("rootResolve="+(c.includes("--git-common-dir")?1:0), …)'
rootResolve=1 cwdRelativeCarrier=0 rootSourceField=1
EXIT=0

$ cd /data/home/yale/work/quay && <同一命令>
rootResolve=1 cwdRelativeCarrier=0 rootSourceField=1
EXIT=0
```

### E2 · AC2 生产臂（seam 未设置，cwd = 真判据根）

判据正文在生产里的来源是 **store**（`packages/quay/src/core/goal-store.ts:2042`：`const criterion = rec.criterion`，store 根 = 主检出），cwd 由 `criterionCwdFor`（`packages/quay/src/core/goal-store-criterion-address.ts`，SPEC-goal-branch §5 B1）定为该 goal 的判据 worktree —— 生产读法 = 「正文取主检出 store、cwd 取判据根」。第一条读数就是这条生产路径：

```
$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-927 && env -u QUAY_GOAL_SWEEP_ROOT \
    sh -c "$(cd /data/home/yale/work/quay && node packages/quay/bin/quay.js goal show AC-1125 --json 2>/dev/null \
             | node -e '…process.stdout.write(JSON.parse(s).criterion)')"
{"root":"/data/home/yale/work/quay","rootSource":"git-common-dir","ledger":{"path":"/data/home/yale/work/quay/.quay/gate-events.jsonl","bytes":334422764},"window":{"bytes":4194304,"start":330228460,"goalRows":9857},"judged":0,"undisposed":0,"offenders":[]}
EXIT=0
```

端到端同一条生产路径（与 goal driver 同一调用面；读数进账本，任何人可复算）：

```
$ cd /data/home/yale/work/quay && node packages/quay/bin/quay.js goal gate AC-1125 --json
{"id":"AC-1125","verdict":"pass","cause":null,"reason":"acceptance passed (exit 0)","capabilityCode":null,
 "capabilityBypass":null,"timeoutMs":60000,"dryRun":false,
 "event":{"id":"c62f6b27-78e9-474e-b766-e8724f001d78","item_id":"AC-1125","gate":"goal","actor":"goal-cli",
          "verdict":"pass","timestamp":"2027-01-02T02:15:24.548Z",
          "payload":{"reason":"acceptance passed (exit 0)","durationMs":231.3804309999996,
                     "evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-927",
                     "treeSha":"185b097aa16b2fd40eb1860f1caa1f50946654b7"}}}
EXIT=0
```

⛔ **字面命令的读数如实记录（不替换、不隐藏）**：`cd 判据根 && node …/quay.js goal show AC-1125 --json` 的 cwd 是判据根，故它读的是**判据根自己的 `goals/`** —— 该 worktree 是 `goal/GOAL-927`=`1a6b03c39c` 的 detached 检出，重锚提交尚未到达该分支，取回的仍是落地前正文：

```
NOT-EVALUATED: no ACTIVE GOAL-927 AC has read not-evaluated for 3 or more consecutive evaluations in the carrier tail
EXIT=3
```

这是**载体新鲜度**，不是判据缺陷：`ensureGoalCriterionWorktree`（`plugin/scripts/goal-driver.ts`）每轮把判据 worktree `checkout --detach --force` 到 `goal/<id>` tip，重锚落地并经 doc→develop→goal 分支同步后，该分支的 `goals/` 即携带新正文（届时字面命令与 E2 第一条同形）。判据在**生产中的**正文来源本来就是主检出 store（E2 第一条 + `goal-store.ts:2042`），故这不改变本次 pass 的读数含义。

### E3 / E4 / E5 · 三态三臂（合成夹具，seam 显式，输出自带 `rootSource:"env"`）

夹具可重建：`node .quay/ac1125-evidence/make-fixtures.mjs`。

```
$ QUAY_GOAL_SWEEP_ROOT=<…>/fx-empty     sh -c "$(cat criterion.txt)"      # AC3
{"root":"…/fx-empty","rootSource":"env","ledger":{"path":"…/fx-empty/.quay/gate-events.jsonl","bytes":1111},"window":{"bytes":1111,"start":0,"goalRows":11},"judged":0,"undisposed":0,"offenders":[]}
EXIT=0

$ QUAY_GOAL_SWEEP_ROOT=<…>/fx-offender  sh -c "$(cat criterion.txt)"      # AC4
UNMET: undisposed=1 of judged=2 unmeasurable ACTIVE GOAL-927 AC(s) have read not-evaluated for 3 or more consecutive goal-gate evaluations and carry no todo/ready/needs-human task declaring their goal_ac: AC-9002 (streak=3) ; root=…/fx-offender rootSource=env ledger=…/fx-offender/.quay/gate-events.jsonl
{"root":"…/fx-offender","rootSource":"env","ledger":{"path":"…/fx-offender/.quay/gate-events.jsonl","bytes":1405},"window":{"bytes":1405,"start":0,"goalRows":14},"judged":2,"undisposed":1,"offenders":["AC-9002"]}
EXIT=1

$ QUAY_GOAL_SWEEP_ROOT=<…>/fx-no-carrier sh -c "$(cat criterion.txt)"     # AC5
NOT-EVALUATED: goal-gate carrier unreadable: …/fx-no-carrier/.quay/gate-events.jsonl: ENOENT: no such file or directory, stat '…/fx-no-carrier/.quay/gate-events.jsonl'
EXIT=3
```

夹具里「出册」的三种方式各自独立放在 `fx-empty`（任何一条被抹掉都只会让该臂更容易绿）：`AC-9000` draft 但连击 9（status 过滤）、`AC-9001` active 但连击 2（门槛过滤）；`fx-offender` 里 `AC-9005` 与 `AC-9002` 同形状、只差一条 `todo` 任务声明 `goal_ac`（证明「点名」是恰好点名，且 `judged` 计入已派工的那条）。

### E6 · AC6 回归锁

```
$ node --test plugin/test/ac1125-undecidability-sweep-criterion.test.mjs
ℹ tests 9
ℹ pass 9
ℹ fail 0
EXIT=0
```

四条变异负控各只改一个分支、对应断言必须翻面（`变异后仍为 X ⇒ 这把锁测的不是那条分支`）：空臂 `exit 0`（改回 `exit 3`）、违规牙（`exit 1`→`0`）、连击门槛（`r.n<3`→`r.n<1`）、载体三态（`process.exit(3)`→`0`）。

### E8 · 机械门（本 worktree，合并 develop 之后）

```
$ node --no-warnings --experimental-strip-types …/registry-bare-filename-scan.ts --check --root <worktree>
PASS: bare-filename scan found 11 referenced script(s) + 1123 extra-kind ref(s); … none in dead set (after=15)
EXIT=0

$ bash scripts/test.sh --for-task gap-ac1125-undecidability-sweep-undecidable-at-judging-root --allow-thin
… (全部 static check PASS；ℹ tests 41 / ℹ pass 41 / ℹ fail 0)
EXIT=0

$ node …/anti-drift-touches-check.ts --task gap-ac1125-… --worktree <worktree> --merge-target goal/GOAL-927
ANTI-DRIFT OK: task gap-ac1125-… — 2 actual file(s), all within declared Touches (3 glob(s))
EXIT=0
```

（首次 scoped 门是 `PREBUILT_DIST_MISSING`（exit 3）：裸 worktree 没有 `packages/*/dist`，且本分支的 `packages/` 与 develop **不同**（goal 线自带未合并代码）⇒ ⛔ 不能复制主检出的 dist。按 `scripts/test.sh` 头注释给出的真实 build 步骤在本 worktree 内构建后转绿。）

### 判据行为的两处**附带**变更（如实登记）

- 窗口首行：`slice(1)` 改为 `(winStart>0?lines.slice(1):lines)` —— 从文件中间读时首行是**被截断的记录**必须丢；`winStart===0`（小载体/夹具）时首行是完整记录，旧写法会静默丢掉它。
- 载体路径：由 cwd 相对的 `.quay/gate-events.jsonl` 改为 `path.join(root,".quay","gate-events.jsonl")`，与 `goals`、`tasks` 同源于**一个** root。

- 该轴仍暗,理由: 本任务只重锚一条 goal 判据并新增一个测试锁（`goals/` + `plugin/test/`），未触碰 `packages/` 或 `plugin/scripts/` 的任何 import 面 ⇒ 不存在属于本任务的 L_D/L_G 结构 delta 可读
