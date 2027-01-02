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

- [ ] **AC1 判据正文已改为权威根解析。** 从 store 读判据（⛔ 不手抄）并检查两处：`node /data/home/yale/work/quay/packages/quay/bin/quay.js goal show AC-1125 --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s.split("\n").filter(l=>!l.startsWith("quay-native mcp")).join("\n"));const c=j.criterion||"";console.log("rootResolve="+(c.includes("--git-common-dir")?1:0),"cwdRelativeCarrier="+(c.includes("C=\".quay/gate-events.jsonl\"")?1:0),"rootSourceField="+(c.includes("rootSource")?1:0))})'` ⇒ 输出恰为 `rootResolve=1 cwdRelativeCarrier=0 rootSourceField=1`。把命令原文与这行输出贴进 `## Evidence`。
- [ ] **AC2 在真实判据根上跑出 pass（生产臂，seam 未设置）。** `cd /data/home/yale/work/quay-worktrees/goal-GOAL-927 && env -u QUAY_GOAL_SWEEP_ROOT sh -c "$(node /data/home/yale/work/quay/packages/quay/bin/quay.js goal show AC-1125 --json | sed '1{/^quay-native mcp:/d}' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).criterion))')"` ⇒ **exit 0**，stdout 的 JSON 满足：`rootSource` 为 `git-common-dir`、`ledger.path` 为 `/data/home/yale/work/quay/.quay/gate-events.jsonl`、`undisposed` 为 `0`。把 exit code 与该 JSON 贴进 `## Evidence`。
- [ ] **AC3 空总体 ≠ 读不到。** 用合成夹具（显式 seam 指向一份「无任何 ACTIVE GOAL-927 AC 达到 ≥3 连击」的载体 + 对应 `goals/`、`tasks/`）跑同一判据 ⇒ **exit 0** 且 `judged=0, undisposed=0, offenders=[]`，输出 `rootSource="env"`。贴命令、exit code 与该 JSON。
- [ ] **AC4 负臂点名（判据真的会红）。** 合成夹具中放一个 ACTIVE GOAL-927 AC（≥3 连击 not-evaluated）且该夹具的 `tasks/` 里**没有** todo/ready/needs-human 任务声明它的 `goal_ac` ⇒ 判据 **exit 1**，输出**恰好**点名该 id 并打印违规条数（`undisposed` 与该 id 同时出现）。贴命令、exit code 与输出。
- [ ] **AC5 不可评估臂仍可分。** seam 指向不存在的载体路径 ⇒ **exit 3** 且 stderr 以 `NOT-EVALUATED` 开头；与 AC3 的 exit 0 并列贴出两条 exit code（这条证明 AC3 的绿不是靠吞掉「读不到」换来的）。
- [ ] **AC6 三臂进测试，且判据文本取自 store。** 新增 `plugin/test/ac1125-undecidability-sweep-criterion.test.mjs`：用例覆盖 AC3/AC4/AC5 三臂，判据正文一律从 goal store 读出（⛔ 不在测试里手抄判据）。`node --test plugin/test/ac1125-undecidability-sweep-criterion.test.mjs` ⇒ exit 0，断言数 ≥3（贴 `# pass N` 行）。
- [ ] **AC7 证据可复核。** `## Evidence` 记录：AC1–AC6 每条的命令原文、实测 exit code、关键输出片段，以及跑判据时的两个 HEAD（判据根 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 的 `git rev-parse HEAD` 与权威主检出的），使「在哪棵树上得到这次 pass」可独立重跑。

## DoD

- 重锚后的判据**真实写进 goal store**（`quay goal show AC-1125 --json` 读出的是新正文，⛔ 不是只在任务体里贴一段文本），并在**真实判据根**（`/data/home/yale/work/quay-worktrees/goal-GOAL-927`，seam 未设置）上跑过一次且 exit 0 —— AC-1125 从「结构上不可评估」变成「可判且读为 pass」。
- 三态词汇真的三分：空总体 exit 0、违规 exit 1 点名、载体不可读 exit 3，各有一条**真实断言**（AC3/AC4/AC5），且 AC2 在不设 seam 时独立通过 —— 证明 AC2 不是夹具回声（硬规则 4 推论三）。
- 判据输出自带 `root` / `rootSource` / `ledger.path` / `judged` / `offenders`，使下一次任何人（以及独立审计）不必再猜「它读的是哪根、哪份载体」。
- 若重锚后判据依然只能 exit 3，⛔ 不得把本任务判 done：如实记为「重锚不足以救活该 AC」，并把它交回 AC-1125 的 retirement 决定（人）。

## Touches

- `goals/AC-1125-an-active-goal-927-ac-whose-criterion-can-never-be-evaluated.md`
- `plugin/test/ac1125-undecidability-sweep-criterion.test.mjs`
- `tasks/gap-ac1125-undecidability-sweep-undecidable-at-judging-root.md`
