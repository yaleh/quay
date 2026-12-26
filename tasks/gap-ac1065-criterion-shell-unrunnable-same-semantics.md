---
id: gap-ac1065-criterion-shell-unrunnable-same-semantics
title: 'AC-1065 自身判据在验收执行面不可运行（35/35 次 exit 2 `Syntax error: "("
  unexpected`）：落成逐字同语义的 shell 可执行判据，并把验证器改成走同一条 /bin/sh 路径'
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
goal_ac: AC-1065
---
**type:** plan

## Proposal

**AC-1065 今天不是「判为假」，是「判不了」——而 gate 把它记成了 fail。** 2026-12-26 实测（本条所有读数为立案时读数，执行时重测，⛔ 不照抄）：

- `goals/AC-1065-…md` 的 `criterion` 字段是一段**裸 JS 正文**（`const fs=require("fs"),cp=require("child_process"); …`，6,187 字符，sha256 `85e08ff2ce3d78df806d166ee8fd24434f40ffe6ef01581bbc6c9e55ed736c1b`），没有 `node -e '…'` 外壳。
- goal gate 经 `packages/quay/src/core/acceptance-runner.ts:322` 的 `spawnSync(..., { shell: true })` 用 **`/bin/sh -c`** 执行 criterion 原文；裸 JS 在 sh 里是语法错误 ⇒ **exit 2**。
- `.quay/gate-events.jsonl` 里 `item_id=AC-1065` 共 **35 条，35 条全是** `"verdict":"fail"`、`"reason":"acceptance failed (exit 2) — /bin/sh: 1: Syntax error: \"(\" unexpected"`；首条 `2026-12-26T06:52:50.127Z`、末条 `2026-12-26T13:47:57.404Z`，`payload.evaluationRoot` 全部是 `/data/home/yale/work/quay-worktrees/goal-GOAL-927`。⇒ 这条判据**从未被执行过一次**，它的红不是产品的红。
- 同一段正文用 `node` 直跑（cwd = 该判据 worktree，HEAD `9e4eb9eb5fd9185a87f26bbca3ee4d04bd6c54b3`）⇒ **exit 0**，stdout `{"auditedTip":"2f071f817d52c066badee21e7d7b35bf370322ac","auditedPaths":4,"primaryBranch":"author","dirtyPreserved":3,"isolatedTask":"gap-build-dist-missing-gomemlimit-unbounded-esbuild-service","landing":"72fe5a27068084f585bb5a5022c4d89cb2131eef","commands":11,"verdict":"final-independent-audit-pass"}`。
- 按 shell 形式包起来（`node -e '<正文>'`）后以**驱动器同形**执行 `sh -c "$CRIT"`（cwd 同上）⇒ **exit 0**，同一行 stdout。`node -e '…'` 也是本仓既有词汇（`goals/*.md` 145 处；AC-1067 的判据即此形式且在 ledger 里连续 pass）。

**为什么上一个任务的绿不算数（根因，硬规则 4c/4b）。** `gap-ac1065-final-independent-audit-carrier`（done，2026-12-26）产出了合格的载体与验证器，但它测的是**另一条执行路径**：`scripts/analysis/goal927-independent-audit-verify.mjs` 的 `runCriterion()` 把 criterion 原文写进 `os.tmpdir()` 的 `.cjs`，再 `spawnSync(process.execPath, [file])`；其注释逐字写着 "exactly how the goal driver evaluates it"，而驱动器与 `quay goal gate` 走的是 `shell: true` ⇒ **/bin/sh**。于是该任务的 AC5/AC6「判据本体现在绿」在 `node <tmpfile>` 上为真、在验收执行面上恒为 exit 2 —— 两条路径输出同形（一个 exit code），假绿没有任何可见差异。

**本任务只做一件事的两半**：(1) 把 AC-1065 的 `criterion` 改成**逐字同语义**的 shell 可执行形式，使它在验收执行面 exit 0；(2) 把验证器 `runCriterion` 改成走**同一条** `/bin/sh -c` 路径并加一条会抓住旧缺陷的回归测试 —— 否则下一条裸 JS 判据会以完全相同的方式再假绿一次。⛔ 不改 AC-1065 的 `expect`（一字不动）、⛔ 不改载体 `docs/evidence/goal927/independent-audit.json` 的任何字节（它已经是合格的、晚于实现的）、⛔ 不改 GOAL-927 的退出条件、⛔ 不宣称任何 AC `achieved`。

<!-- dedup-ref --> 机制去重：顶层 `goal_ac: AC-1065` 在本 store 只有 `gap-ac1065-final-independent-audit-carrier`（**done** ⇒ 它是「此前的修复没有站住」的证据，不是重复）；在飞（todo/ready/needs-human）任务里 Touches 命中 `goals/AC-1065-*` / `goal927-independent-audit-verify.mjs` / `independent-audit.json` 的 **0** 条（`gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind` 是**同族不同实例**：对象是 AC-1069 自己的 store 记录与数据根，改它不会让 AC-1065 的判据可执行；`gap-goal927-activation-gate-criterion-root` 改的是激活闸的 cwd 推导，一个字都不动判据文本）。granularity：`task-granularity-advice.ts --touches` 上述三条返回 `peers: []` / `mentions: []` ⇒ **none found**，无需合并。

## Plan

1. **先记红臂，后动刀**：把 Proposal 的五组读数（35/35 事件、`sh -c` exit 2、`node` 直跑 exit 0、包裹后 `sh -c` exit 0、`node -e` 词汇量）连命令原文与原始输出贴进执行记录。
2. **改判据（本任务唯一的 goal-store 写）**：`node -e '…'` 形式，把**现有正文逐字**放进单引号内。正文里单引号 **0** 个、反引号 **0** 个，`$` 只出现在正则 `/^GOAL-927[-].*[.]md$/` 内（单引号内是字面量）⇒ 无需任何转义或改写。用**文件内容**传参（`--criterion "$(cat <仓外文件>)"`），⛔ 不手抄、⛔ 不重排换行。写前用 `evaluateCriterionAttribution` 预检：新文本 `bare.length === 0`（现文本也是 0 ⇒ shrink-only 通过）。`--origin` / `--expect` / `--status` 一律不传。
3. **改验证器** `scripts/analysis/goal927-independent-audit-verify.mjs`：`runCriterion()` 改为 `spawnSync("sh", ["-c", criterion], { cwd, … })`（与 `acceptance-runner.ts` 的 `shell: true` 同一条路径），删掉「exactly how the goal driver evaluates it」这句不实注释并改成指针式注释（指向 `packages/quay/src/core/acceptance-runner.ts` 的 `shell: true`）。返回结构、退出码映射、负控逻辑一律不变。
4. **加回归测试**（`plugin/test/goal927-independent-audit-verify.test.mjs`，`node:test` + `// @test-group engine`，不 spawn 真 git）：(a) 给 `runCriterion` 传一段**裸 JS**（形如改前的 AC-1065 正文）⇒ `exit === 2`（**不是** 0、不是 3），stderr 含 `Syntax error`；(b) 传同一段包裹后的 `node -e '…'` ⇒ `exit === 0` 且 stdout 可 `JSON.parse`；(c) **变异臂**：把 `sh -c` 改回 `process.execPath <tmpfile>` 后 (a) 转红 —— 证明这组测试不是恒绿。
5. **实测判据并让机制自己留痕**：改完后取改后 criterion 原文，在判据 worktree 以 `sh -c` 跑 ⇒ exit 0；再 `node packages/quay/bin/quay.js goal gate AC-1065 --root /data/home/yale/work/quay` 让 gate 机制写一条新 GateEvent。
6. **证明未越界**：`git diff goals/` 只有一条记录的 `criterion`（+ store 自带的 `updatedAt`），`expect` 零变化；载体与 GOAL-927 退出条件的 `git diff` 为空；判据执行前后 ref/status 逐字节相同。

## AC

- [x] AC1｜红臂逐字复现：从 `goal get AC-1065 --json` 取 `criterion` 原文写入**仓外**临时文件，在 `/data/home/yale/work/quay-worktrees/goal-GOAL-927` 里 `sh -c "$(cat <file>)"` ⇒ **exit 2**，stderr 首行含 `Syntax error: "(" unexpected`。贴该 exit 与首行，并贴 `item_id=AC-1065` 事件统计：总条数、`verdict=fail` 条数、`reason` 含 `Syntax error` 条数（三者相等），以及 `payload.evaluationRoot` 去重后的唯一值。
- [x] AC2｜改后的判据在验收执行面绿：取改后 `criterion` 原文，同一 worktree、同一 `sh -c "$CRIT"` 形式 ⇒ **exit 0**，stdout 可 `JSON.parse` 且 `verdict === "final-independent-audit-pass"`。贴 exit、整行 stdout，以及本任务提交时判据 worktree 的 `git rev-parse HEAD`。
- [x] AC3｜语义逐字不变（可假）：把改后 `criterion` 去掉 `node -e '` 前缀与末尾 `'` 得到正文，与改前正文 `sha256` **逐字相同**（改前 `85e08ff2ce3d78df806d166ee8fd24434f40ffe6ef01581bbc6c9e55ed736c1b`）。贴两个 sha256 与 `diff` 的空输出；`git diff -U0 goals/` 里含 `expect` 的行数为 **0**，改动的 `goals/` 文件数 = **1**，且差异只落在 `criterion`（及 store 自写的 `updatedAt`）字段。
- [x] AC4｜验证器走同一条生产路径：`grep -c 'spawnSync(process.execPath, \[file\]' scripts/analysis/goal927-independent-audit-verify.mjs` = **0**；`grep -c '"-c"' scripts/analysis/goal927-independent-audit-verify.mjs` ≥ **1**；`grep -c 'exactly how the goal driver evaluates it' scripts/analysis/goal927-independent-audit-verify.mjs` = **0**。贴三条读数。
- [x] AC5｜回归测试可假且能抓旧缺陷：`node --experimental-strip-types --no-warnings --test plugin/test/goal927-independent-audit-verify.test.mjs` ⇒ exit 0 且 `fail 0`。贴 (a) 裸 JS 入参的 `exit=2` 与 stderr 首行、(b) 包裹后 `exit=0`、以及 (c) 变异臂（改回 `process.execPath` 后该测试转红）的 `fail` 计数 ≥1。
- [x] AC6｜四条负控在 shell 路径上仍按名红：用改后的验证器跑 `--arm stale-binding` / `--arm pre-implementation` / `--arm fixture-primary` / `--arm fixture-isolated`，每臂 **exit 0 且 `result=met`**，且被判据原文报出同名码 `stale-audit-binding` / `pre-implementation-audit` / `primary-not-main-worktree` / `fixture-isolated-task`。贴四臂的 exit 与首行。
- [x] AC7｜机制自己留痕：`node packages/quay/bin/quay.js goal gate AC-1065 --root /data/home/yale/work/quay` ⇒ **exit 0**；`.quay/gate-events.jsonl` 新增一条 `item_id=AC-1065` 事件，`verdict=pass`、`reason` 以 `acceptance passed (exit 0)` 开头、`payload.evaluationRoot` = 判据 worktree、`payload.treeSha` 匹配 `^[0-9a-f]{40}$`。贴该行的 `id` / `timestamp` / `verdict` / `reason` / `treeSha`。⛔ 本任务不宣称 AC-1065 或任何 AC `achieved`（状态翻转是 goal driver 的裁决）。
- [x] AC8｜只读面与未越界：`sh -c` 跑判据前后各取主检出的 `git for-each-ref` 与 `git --no-optional-locks status --porcelain` 写入**仓外**文件，`cmp -s` 两对均 **exit 0**；终态 `git status --porcelain` 的新增/修改条目逐条属 `## Touches`（`.quay/**` 除外）。贴两组 `cmp` exit 与条目清单。

## DoD

- **真实落地面 = 判据在验收执行面真的跑出 pass：** 改后 `criterion` 以 `/bin/sh -c` 在判据 worktree exit 0 并打印 `"verdict":"final-independent-audit-pass"`（AC2），且 **gate 机制自己**写下一条 `verdict=pass` 的 GateEvent（AC7）。⛔ 不以「验证器绿」「测试绿」「AC 文本改了」代替。
- **改动只是「换执行形式、语义逐字不变」：** 正文 sha256 前后相同（AC3），`expect` 零改动，载体与 GOAL-927 退出条件零改动。
- **假绿被堵住且可证：** 验证器改走 `sh -c`（AC4），裸 JS / 包裹后 / 变异臂三组证明测试能区分（AC5），四条负控仍按名红（AC6）。
- **没有顺带写脏别处：** ref/status 前后 `cmp` 相同（AC8），`goals/` 只有 AC-1065 一条记录的 `criterion` 变化。
- ⛔ 不把今天那 35 条 `Syntax error` 事件读成「判据判了假」；⛔ 不补写/篡改 ledger；⛔ 不改载体 JSON 的任何字段来换绿。

## ADR-007 暗轴记录

- L_G archguard: cycles=0, maxScc=1
读数 provenance：archguard package-scope cycle detection on `packages/quay/src`（scope 26b300e9，evaluated=true，cycles=[]，maxScc=1）；该 snapshot 的 generatedAt 早于当前 HEAD，archguard 自报 stale，但本任务 diff 只动 scripts/analysis 下一条判据外壳的执行形式、一条单测与 AC-1065 的 criterion 字符串，不含 packages/ 下的 import 边 ⇒ 该读数不受本次改动影响。⛔ 本任务不宣称 L_D/L_S 已被测量。
## Touches

- goals/AC-1065-goal-927-的终局判定必须由一次晚于实现-独立派发-读真实主检出与真实隔离任务落地的审计给出-夹具链与陈旧审计不得.md
- scripts/analysis/goal927-independent-audit-verify.mjs
- plugin/test/goal927-independent-audit-verify.test.mjs
- tasks/gap-ac1065-criterion-shell-unrunnable-same-semantics.md
