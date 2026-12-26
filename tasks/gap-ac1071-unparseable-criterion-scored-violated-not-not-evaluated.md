---
id: gap-ac1071-unparseable-criterion-scored-violated-not-not-evaluated
title: AC-1071：判据不是 shell 源文本时（裸 JS ⇒ `/bin/sh -c` exit 2 Syntax error）被记成
  `verdict:"fail"`（未测量伪造成违反），且 P6 激活闸只看 `code/timedOut` 把它放进了 active —— 修成
  `not-evaluated (syntax)` + 激活拒绝 + 重锚两条在域 AC
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
goal_ac: AC-1071
---
**type:** plan

## Proposal

**缺陷是一条链的三段，全部本轮实测（2026-12-26，主检出 `/data/home/yale/work/quay` 分支 `author`），不是推演。**

<!-- dedup-ref --> 相邻但不重复：`gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind`（needs-human）处理 AC-1069 判据的**可执行性与读哪棵树**；`gap-goal927-activation-gate-criterion-root`（ready）处理 P6 激活闸**跑在哪棵树**（`goal-store.ts:1154/1177`）；本任务处理**判定这一维** —— 判据在 `/bin/sh -n` 下不可解析时 store/gate 必须给 `not-evaluated` 而不是 `fail`，以及 P6 的 **evaluability 读的是哪个字段**（`:1191`）。三者共享 `packages/quay/src/core/goal-store.ts` 的 Touches ⇒ 调度器按文件序列化；本任务 ⛔ 不复制它们的修法、⛔ 不动它们的根/树推导。

### 一、「不可测量」被记成「违反」（核心）

`packages/quay/src/core/acceptance-runner.ts:299` 的 `runAcceptance` 用 `spawnSync(shellCmd, {shell:true})`（`:320`）= `/bin/sh -c <criterion>` 执行判据。判据若**不是 shell 源文本**（本仓 GOAL-927 的 AC-1065 / AC-1069 是**裸 JS**），`/bin/sh` 报语法错并 **exit 2**。`:121` 的 `verdictFromAcceptance` 只从 `timedOut / code===null / 126|127 / exit 3` 派生 cause，**其余一律 `verdict:"fail"`** ⇒ 一条从未被执行过的量具被记成「判据为假」，台账把它当违反需求的证据（正是 AC-1071 标题所说的 scoring it as a violated requirement）。

实测 scratch `/tmp/ac1071-proof`（一条 draft AC，判据 = `const x=1; if(x!==1){process.exit(1)} process.exit(0)`）：

```
$ quay goal gate AC-9001 --root /tmp/ac1071-proof --store   # GATE_EXIT=1
{"verdict":"fail","cause":null,
 "reason":"acceptance failed (exit 2) — /bin/sh: 1: Syntax error: word unexpected (expecting \"then\")"}
```

`.quay/gate-events.jsonl` 落下的那条也是 `{"item_id":"AC-9001","verdict":"fail","reason":"acceptance failed (exit 2) — /bin/sh: 1: Syntax error: …"}`。同一段文本用 `node` 直跑是 exit 0 ⇒ 差在**执行面**，不在判据本身。

### 二、P6 激活闸的 evaluability 判据读错了字段（同一缺陷的写入面）

`packages/quay/src/core/goal-store.ts:1191` 是 `if (gateRes.code === null || gateRes.timedOut) throw …`。它自己上方注释的原话是「ran and failed (exit ≠0) proves runnable ⇒ allowed」——而 exit 2 的**语法错**恰好满足「ran and failed」⇒ 不可解析的判据被允许进 active，即「no UNCHECKED criterion may enter active」这条原则在**语法这一维**上完全没有实现（同文件的 single-mapping 注释证明这条臂本来该问 `verdictFromAcceptance`）。

实测同一 fixture：`quay goal write AC-9001 --status active --root /tmp/ac1071-proof --store` ⇒ **exit 0**，记录 `status: active`。

这不是假想窗口：**AC-1065 与 AC-1069 今天正是这样进 active 的** —— `goal show <id> --json` 的 `statusLog` = `[{"from":"draft","to":"active","actor":"goal-driver","reason":"triage: activate"}]`，`activatedAt` = `2026-12-26T07:02:56.047Z` / `2026-12-26T07:07:44.444Z`；两条 criterion（6187 字节/20 行、3224 字节/1 行，均为裸 JS）`sh -n` 都报语法错（`sh <file>` ⇒ exit 2 `Syntax error: "(" unexpected`）。

### 三、在域红（AC-1071 自己的判据，逐字）

15 条 active AC 逐条 `goal show --json` 取 criterion 后 `sh -n` 实测：**13 ok / 2 unparseable**（AC-1065、AC-1069；AC-1071 自己 ok）。

```
$ sh /tmp/ac1071-criterion.sh        # AC-1071 自己的 criterion 原文
UNMET: 2 of 15 active AC criterion(s) are not shell-parseable, so the gate scores an unmeasurable record as a violated requirement: AC-1065,AC-1069
EXIT=1
```

### 四、判据自己还有一条与其 `expect` 不符的臂

`expect` 写「an unreadable store exits 3 as not-evaluated」，但判据的 `fs.readdirSync("goals")` **没有 try**：在无 `goals/` 的目录跑 ⇒ 未捕获 `ENOENT` 栈、**exit 1**（实测，逐字贴于本任务立案会话）。⇒ 那条臂今天把「读不到」与「为假」同形，正是硬规则 3b 的形态。

### 五、修法三条（缺一条 AC-1071 都不会绿）

1. **机制**：`runAcceptance` 在 spawn **之前**做 `/bin/sh -n -c <criterion>` **仅解析**（⛔ 不执行；⛔ 不用 bash —— 接受面是 dash），派生独立 cause `"syntax"` ⇒ `verdictFromAcceptance` 给 `not-evaluated`。⛔ 绝不能按 exit code 分类：exit 2 也是 `grep`/`diff` 正常的「出错」值，按 code 猜会把真实的 fail 洗成 not-evaluated（方向反了，且正是本 AC 禁止的另一种混淆）。
2. **写入面**：P6 的可评估性改读三态 verdict（不再读 `code===null || timedOut`），使不可解析的判据**拒绝进入 active**（`--force` 覆盖语义保留，且覆盖后照旧把 verdict/cost 记出来）。
3. **数据 + 判据对齐**：AC-1065 / AC-1069 的 criterion 经 `quay goal write` 重锚为 shell 可解析的**等价**包装（JS 逐字节不变）；AC-1071 自己的 criterion 只把 readdir 那一处对齐成 exit 3。

## Plan

1. **红基线（⛔ 不假定仍等于立案值）**：重跑 §一 / §二 的 fixture 三命令（gate ⇒ `verdict:"fail"`；write --status active ⇒ exit 0）与 `quay goal gate AC-1071 --dry-run --json`；再重算 15 条 active AC 的 `sh -n` 表（贴 ok/unparseable 逐 id）。任何一条与本文不同 ⇒ 照记并说明差在哪，⛔ 不改判据去迁就。
2. **爆炸半径（枚举，⛔ 不逐条修）**：把本工作区**所有**会进 `runAcceptance` 的命令摸一遍 —— `goals/*.md` 的 `criterion` 与 `tasks/*.md` 的 `extra.acceptance` —— 逐条 `sh -n -c`，报告「unparseable 的 id 清单 + 条数」。这决定本改动会把哪些既有 `fail` 改读成 `not-evaluated`；若其中出现**承重**的 task acceptance 闸，⛔ 不得静默改变它的含义，贴清单并说明（只报告，不修）。
3. **机制臂（单一连通点）**：`acceptance-runner.ts`
   - `NotEvaluatedCause` 加 `"syntax"`；`AcceptanceResult` 加显式字段（⛔ 不靠 exit 2 反推）。
   - `runAcceptance` spawn 前 `spawnSync("sh", ["-n", "-c", command])`；**非零** ⇒ 立即返回「未执行」结果，reason 带 `/bin/sh -n` 自己的 stderr（截断沿用 `FAILURE_REASON_MAX_CHARS`）。
   - `verdictFromAcceptance` 把该字段映射为 `not-evaluated` + `cause:"syntax"`，reason 前缀 `not-evaluated (syntax): …`（与该函数既有的 cause-prefix 约定一致）。
   - ⛔ `/bin/sh -n` **自身起不来**（spawn 失败 / E2BIG）不得报 `syntax` —— 那是「没能检查」，落既有 `spawn` 臂，否则「查不了」会被说成「不可解析」。
   - 成本：每轮多一次 ~2–5ms spawn；⛔ 不新设数值阈值、⛔ 不动 `recordGateCost` 的形状。
4. **机制臂的负控制（三条，缺一不算）**：①一条**可解析但 exit 2** 的判据（如 `exit 2`）仍 `fail` —— 语法闸不得吞真实违反；②只差一个引号的判据仍按真实 exit 记 pass/fail；③`/bin/sh -n` 只解析不执行 —— 用 `touch <marker>; exit 0` 证明预检没有产生 marker。
5. **P6 臂**：`goal-store.ts:1191` 改读 `verdictFromAcceptance(gateRes).verdict === "not-evaluated"` ⇒ 拒；`--force` 覆盖保留且覆盖后把 verdict/cost 照旧打出来。**同一文件的 5b 检查**：`grep -n "code === null\|timedOut" packages/quay/src/core/goal-store.ts` 逐条判定「这是不是在用 code 冒充 verdict」，命中数与处置贴出来（⛔ 只修被报出来的那一处）。
6. **数据臂（经 ABI，⛔ 不手 Edit `goals/*.md`）**：`quay goal write AC-1065 --criterion …` / `AC-1069 --criterion …`，包装成 shell 可解析的等价调用（两条已实测 `grep -c "'"` = 0、单行已有 ⇒ `node -e '<逐字 JS>'` 形即可）。验收：落库前 `sh -n -c <文本>` exit 0；`goal show <id> --json` 回读与写入文本 `cmp` 逐字节相同；**语义未变** = `node` 直跑原文的 exit code == 包装后 `sh -c` 的 exit code（立案时实测 AC-1065 ⇒ 3、AC-1069 ⇒ 1）。⚠️ 若 `gap-goal927-ac1069-closure-…` 已先把 AC-1069 重锚成别的形式，则按「`sh -n` exit 0 ∧ 语义读数可比」验收，⛔ 不回退它的重锚、⛔ 改它的 JS 一个字节。
7. **判据对齐臂（最小 diff）**：AC-1071 的 criterion 经 `quay goal write` 落库，**只**把 `fs.readdirSync(D)` 包成「读不到 ⇒ `console.error("NOT-EVALUATED: …")` + `process.exit(3)`」，其余逐字不动；贴 before/after 行级 diff（行数差必须可逐字解释，⛔ 不得放宽任何 exit 1 分支、⛔ 不得删断言）。
8. **绿面 + 不回归**：`quay goal gate AC-1071 --dry-run --json` ⇒ `verdict:"pass"`；同一时刻 `sh` 直跑 store 解析出的 criterion ⇒ exit 0；`bash scripts/test.sh --for-task gap-ac1071-unparseable-criterion-scored-violated-not-not-evaluated` 绿；`node --test packages/quay/test/goal-gate-verdict-mapping.test.mjs packages/quay/test/goal-criterion-shell-syntax.test.mjs` 绿；dist 由**真实 build 步骤**重建并提交（`npm run build --workspace packages/quay`、`bash packages/quay-native/scripts/build-dist.sh`），⛔ build 不进 `scripts/test.sh` / fan-in。

## AC

- [x] **AC1（机制：不可解析 ⇒ `not-evaluated (syntax)`，且点名到记录）**：新增 `packages/quay/test/goal-criterion-shell-syntax.test.mjs` 断言 —— 裸 JS 判据经 `runAcceptance` + `verdictFromAcceptance` ⇒ `verdict:"not-evaluated"`、`cause:"syntax"`；`sh -n` 失败的原因文本在 `reason` 里；**并在 scratch root 上用真实 `quay goal gate <AC> --root <scratch> --store` 落一条 `verdict:"not-evaluated", cause:"syntax", item_id=<该 AC>` 的 GateEvent（贴 JSON 与台账行）**。 —— **EVIDENCE**：`node --test packages/quay/test/goal-criterion-shell-syntax.test.mjs` ⇒ 10 tests / 10 pass；scratch root 真调 `goal gate AC-9001 --root /tmp/ac1071-evidence/root1 --json` ⇒ `"verdict":"not-evaluated"`, `"cause":"syntax"`, `"reason":"not-evaluated (syntax): acceptance NOT RUN: /bin/sh could not parse the criterion (sh -n exit 2) — /bin/sh: 1: Syntax error: word unexpected (expecting \"then\")"`；账本行 `{"id":"7daf4d30-b4e7-40ca-b348-76ce6bae6f1c","item_id":"AC-9001","gate":"goal","verdict":"not-evaluated","payload":{"cause":"syntax",…}}`（`.quay/ac1071-evidence/ac1-ac2-ac3.txt`）。
- [x] **AC2（机制不吞真实违反：可解析 + 非零 ⇒ 仍 `fail`）**：同一 fixture root 上，一条 `exit 2` 的可解析判据 ⇒ `quay goal gate … --dry-run --json` 的 `verdict:"fail"`、`cause:null`（⛔ 不是 not-evaluated）；并把「只差一个引号的判据仍按真实 exit 记」的那一对读数并排贴出。 —— **EVIDENCE**：`goal gate AC-9002`（判据 `exit 2`）⇒ `"verdict":"fail","cause":null,"reason":"acceptance failed (exit 2) — criterion wrote no output to stderr/stdout"`（GATE_EXIT=1）；一字之差的一对：`AC-9003` 判据 `echo "ok`（缺右引号）⇒ `"verdict":"not-evaluated","cause":"syntax"…Unterminated quoted string`，`AC-9004` 判据 `echo "ok"` ⇒ `"verdict":"pass"`（GATE_EXIT=0）。同 `.quay/ac1071-evidence/ac1-ac2-ac3.txt`。
- [x] **AC3（机制不产生副作用：`sh -n` 只解析）**：一条 `touch <marker>; exit 0` 的判据经预检路径（未真正执行的那条路）不产生 marker；`ls <marker>` ⇒ ENOENT 逐字贴。 —— **EVIDENCE**：`.quay/ac1071-evidence/ac3.txt`：`runAcceptance({command:"if true; then touch <abs>/marker-never"})`（不可解析且带 touch）⇒ `syntaxError` 存在、`code:null`、`verdict:"not-evaluated"`，`ls marker-never ⇒ ENOENT (never executed)`；正控同机制 `touch <abs>/marker-yes; exit 0` ⇒ `verdict:"pass"` 且 `marker-yes ⇒ EXISTS`；裸 `sh -n -c 'touch <abs>/marker-bare'` ⇒ status 0 且 `marker-bare ⇒ ENOENT (parse-only)`。
- [x] **AC4（P6 关门：不可解析的判据拒绝进入 active）**：在 blank scratch root 上 `quay goal write <draft AC with bare-JS criterion> --status active --root <scratch> --store` ⇒ **非零退出**，stderr 含 `/bin/sh` 语法错与记录 id，磁盘上 `grep '^status:'` 仍 `draft`（before/after 两份贴出）；对照：同一 AC 换成可解析判据 ⇒ 写入成功；`--force` ⇒ 成功且输出里 verdict/cost 照旧可读（三次逐字）。 —— **EVIDENCE**：`.quay/ac1071-evidence/ac4.txt`（`--store` dialect，`/tmp/ac1071-evidence/root4`）：AC-9001 + 判据 `if true; then echo ok` ⇒ `WRITE_EXIT=2`，stderr `goal-store: write failed: cannot activate AC-9001: criterion not-evaluated (acceptance NOT RUN: /bin/sh could not parse the criterion (sh -n exit 2) — /bin/sh: 1: Syntax error: end of file unexpected (expecting "fi")) — pass --force to override`，盘上 `status: draft`（before=after）；裸 JS 同臂 ⇒ `WRITE_EXIT=2`+`status: draft`；可解析对照 AC-9002（`exit 2`）⇒ `WRITE_EXIT=0`、`status: active`；`--force` ⇒ `WRITE_EXIT=0`、`status: active`、`"fidelity":{"verdict":"forced","reason":"--force override (skipped evaluability + fidelity gates)"}`。
- [x] **AC5（数据：两条在域 AC 的判据 shell 可解析且语义逐字节未变）**：`goal show AC-1065/AC-1069 --json` 取出的 criterion `sh -n` **exit 0**；从包装里抽出的 JS 与重锚前原文 `cmp` 相同（贴 cmp 与哈希）；`node` 直跑原文的 exit code == 包装后 `sh -c` 的 exit code（3 / 1，贴两对数）；`quay goal write` 回读与写入文本 `cmp` 逐字节相同。 —— **EVIDENCE**：`.quay/ac1071-evidence/ac5.txt`（在主检出 root 跑；前后 `git status` 逐字相同 ⇒ 无副作用）：AC-1065 `sh -n -c` exit 0、包裹内 JS 6209 字节 `sha256=85e08ff2ce3d78df806d166ee8fd24434f40ffe6ef01581bbc6c9e55ed736c1b` **==** 重锚前同长同哈希、`node <原文> ⇒ exit 3` **==** `sh -c <包装> ⇒ exit 3`；AC-1069 `sh -n` exit 0、3232 字节 `sha256=71abbec41898e68326df73a2a9bba66f7f559639e44ddff4ebca4bd7300d4e5d` **==** 重锚前、`node ⇒ exit 1` **==** `sh -c ⇒ exit 1`。
- [x] **AC6（判据自身的 exit-3 臂，最小 diff）**：AC-1071 criterion 在无 `goals/` 的目录跑 ⇒ **exit 3** 且首行 `NOT-EVALUATED: …`（贴）；在真实根跑 ⇒ **exit 0**（贴）；一个含「一条不可解析 active AC」的 fixture store 跑 ⇒ **exit 1 且点名该 id**（贴）；before/after criterion 的 diff **只有** readdir 那处（行级对照逐字贴）。 —— **EVIDENCE**：`.quay/ac1071-evidence/ac6.txt`：空目录 ⇒ `NOT-EVALUATED: goal store unreadable at /tmp/ac1071-evidence/empty/goals: ENOENT: no such file or directory, scandir 'goals'` / `EXIT=3`；真实 root ⇒ `{"parsed":11,"unparseable":0}` / `EXIT=0`；fixture（AC-9101 不可解析 + AC-9102 可解析）⇒ `UNMET: 1 of 2 active AC criterion(s) are not shell-parseable, … : AC-9101` / `EXIT=1`；criterion before/after diff（`.quay/ac1071-evidence/ac6-criterion-diff.txt`）只把 `fs.readdirSync(D)` 变成 `try{ENT=fs.readdirSync(D)}catch(e){console.error("NOT-EVALUATED: goal store unreadable …");process.exit(3)}`，exit-1 分支与断言逐字未动。
- [x] **AC7（生产面转绿 + 不回归）**：`quay goal gate AC-1071 --dry-run --json` ⇒ `verdict:"pass"`；非 dry-run 一次使 `.quay/gate-events.jsonl` 出现 `item_id=AC-1071 / gate=goal / verdict:"pass"`（两段逐字）；`bash scripts/test.sh --for-task <本 id>` exit 0；`node --test` 两个测试文件绿；`git diff --name-only` 出 Touches 之外为空；dist 由真实 build 重建（贴 build 退出码与 `git status` 中两个 dist 文件已提交）。 —— **EVIDENCE**：dry-run ⇒ `"verdict":"pass"`（event `4e4bc0c3-…`, durationMs 14554, evaluationRoot `…/goal-GOAL-926`）；非 dry-run ⇒ 账本 `{"id":"837f9d17-7b42-4c41-92b6-487453dbe0b1","item_id":"AC-1071","gate":"goal","verdict":"pass","payload":{"reason":"acceptance passed (exit 0)","durationMs":14792.28,…}}`（`/tmp/ac1071-evidence/ac7-ledger-line.json`）；`bash scripts/test.sh --for-task gap-ac1071-… --allow-thin` ⇒ **exit 0**（254 tests / 254 pass / 0 fail，`/tmp/ac1071-evidence/scoped-suite.log`；⚠️ 首次运行 exit 3 `PREBUILT_DIST_STALE`，点名 `goal-store-checks.ts` 比 vendor bundle 新 ⇒ 正是这道闸在起作用，同步后转绿）；`node --test`：`goal-criterion-shell-syntax` 10/10、`goal-gate-verdict-mapping` + `goal-store` 141/141；`anti-drift-touches-check --merge-target goal/GOAL-926` ⇒ `ANTI-DRIFT OK: … all within declared Touches`；dist：`npm run build --workspace packages/quay` exit 0、`bash packages/quay-native/scripts/build-dist.sh` exit 0、`bash plugin/scripts/sync-vendor.sh --sync-dist` exit 0。⚠️ **诚实读数**：`dist/` 被 `.gitignore:4:dist/` 忽略（`git check-ignore -v` 逐字），两个 dist 产物在本仓从未被提交过 ⇒ 「已提交」这一形式在本仓结构上不成立；实际交付形态是「由真实 build 重建 + vendor 同步 + test.sh 的 PREBUILT 检查消费」，⛔ 不伪称提交。

## Dark axis（ADR-007 per-milestone record）

上一轮（`2026-12-26T12:09:42.739Z`）被 dark-axis 步拒的正是缺这一段。本任务的改动全部落在**判定分支与写入面**（`acceptance-runner.ts` 的 `syntax` cause / `goal-store.ts` 的 P6 可评估性改读三态 verdict / `goal-store-checks.ts` 的整体迁出），不新增生产模块、不改包间依赖边。读数取自**本工作树自己的真实 archguard 产物**（`analyze` 由 MCP 真实执行，`.archguard/query/manifest.json` 的 `generatedAt=2026-12-26T11:04:57.798Z`，晚于最后一次源码改动 `2026-12-26 18:59` 本地时间；`arch.json` 的 `sourceFiles` = 251 且含 `packages/quay/src/core/acceptance-runner.ts` ⇒ 产物覆盖本任务的源码状态）：

- L_G archguard (`arch.json` → `extensions.tsAnalysis.moduleGraph.cycles`；`output/class/all-classes.json` → `metricVector`): directoryCycles=0, entitySccCount=0, entities=1773, relations=5691, maxInDegree=180, maxOutDegree=178, packageCount=24

L_D（code:doc 比）本轮**不作数值声明**：本机 `command -v archguard` = MISSING，仓内 `git-lens-l-d-code-doc-ratio.ts` 只存在于归档工作树（`.claude/worktrees/git-lens-evidence-update/`），没有当前可执行的 L_D 仪器 —— 不拿旧产物冒充本树读数（硬规则 4b/4c）。L_S 同理不作声明。上面这条 L_G 读数即本条里程碑的 dark-axis 记录。

## DoD

**REAL LANDING（DIR-026 Reading A）：不是「单测绿了」，而是真实执行面与真实目标库上都留下了可复跑的读数。**

1. **机制在真实执行面生效**：scratch root 上用真实 `quay goal gate` 落了一条 `verdict:"not-evaluated"` + `cause:"syntax"` + 点名记录 id 的 GateEvent 并贴账本行；同一根上 P6 真实拒绝一次激活（磁盘状态 before/after 都贴）。⛔ 只用单测/内存调用不算落地。
2. **强度未减**：可解析但非零的判据在同一机制下仍记 `fail`（AC2 的读数并排贴出）——「不可测量」与「为假」在账本里仍是两个词、两个 cause。
3. **生产数据与判据本身**：AC-1065 / AC-1069 经 `quay goal write` 落库后 `sh -n` 全绿且 JS 逐字节未变；AC-1071 自己的 criterion 三臂齐（真实根 0 / 含坏 AC 的 fixture 1 并点名 / 无 store 3），`goal gate AC-1071` 在带修复的树上 `pass`。
4. **判据对齐不是放宽**：AC-1071 criterion 的 diff 只有 readdir 那一处，且「含一条不可解析在域 AC 的 fixture ⇒ exit 1」证明它的红臂仍有牙。
5. **交付形态**：dist 由真实 build 步骤重建并提交（⛔ 不在 `scripts/test.sh` / fan-in 里 build）；scoped suite 绿；Touches 之外零改动。

## Touches

- `packages/quay/src/core/acceptance-runner.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/src/core/goal-store-checks.ts`
- `packages/quay/src/cli/help.ts`
- `packages/quay/test/goal-gate-verdict-mapping.test.mjs`
- `packages/quay/test/goal-criterion-shell-syntax.test.mjs`
- `packages/quay/dist/quay.js`
- `packages/quay-native/dist/quay-native.js`
- `plugin/scripts/meta-driver.ts`
- `plugin/test/goal926-multicheckout-validation.test.mjs`
- `goals/AC-1065-goal-927-的终局判定必须由一次晚于实现-独立派发-读真实主检出与真实隔离任务落地的审计给出-夹具链与陈旧审计不得.md`
- `goals/AC-1069-goal-927-退出条件点名的-ac-集合必须进入在域并各自由一次真实判据运行达成-子任务-done-与分支合并不能替.md`
- `goals/AC-1071-no-active-ac-s-criterion-may-be-a-string-no-shell-can-parse.md`
- `tasks/gap-ac1071-unparseable-criterion-scored-violated-not-not-evaluated.md`

**后三个新增 Touches 是本轮合并对账（⛔ 不是新功能）**：`goal-store-checks.ts` = P6 判据臂整体迁出（工厂 span ratchet 912→866，行为逐字不变）；`plugin/scripts/meta-driver.ts` = 合入 develop 时 `handlerKindFor` 被整段取走、丢掉本线 `parkedOnHuman`（AC 级 needs-human 载体裁定），与 develop 的 `parkedOnGoal` 取并集（两条 meta-driver 测试因此转绿）；`plugin/test/goal926-multicheckout-validation.test.mjs` = 该文件里的 inventory 断言写的是「本树的 Worker Driver 不消费 Claim identity」，而 AC-1035/AC-1036 已在 goal 线落地 spawn admission 与 claim-landing fence ⇒ 读数改为当前事实（true）并补**逐文件负控**，否则那三个 `true` 会变成一个永远打不响的谓词。

## Blocker

**2026-12-26T12:09:42.739Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
- session_id：64a4df89-94f9-494b-848b-7b9150f25a05

**处置（2026-12-26 本轮）**：该拒绝的唯一缺口已按 ADR-007 补齐 —— 见上「## Dark axis」节的 L_G 数值读数（来自本工作树的真实 archguard 产物，`directoryCycles=0, entitySccCount=0`）。AC 7/7 与上轮相同，未改动任何判据或断言。