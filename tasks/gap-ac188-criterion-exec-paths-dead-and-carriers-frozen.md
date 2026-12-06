---
id: gap-ac188-criterion-exec-paths-dead-and-carriers-frozen
title: AC-188 判据执行已删 shim（MODULE_NOT_FOUND）且三条载体 AC 不在复验域——修判据口径、补 long-term、清扫
  12 条同族 criterion、扩路径字面量守
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-188
---
## Proposal

**本轮逐字实测（2026-12-04，主检出 /data/home/yale/work/quay；不是 ledger 尾巴）**

```
node packages/quay/bin/quay.js goal gate AC-188 --root . --json
⇒ verdict=fail
   reason="acceptance failed (exit 1) — Cannot find module
   '/data/home/yale/work/quay/packages/quay/src/goal-store.ts'"
```

用不退化的面读同一个谓词（`quay goal list --json --root .`）：**covered 3/3**
（AC-192 覆盖 `gap-fan-in-ff-retry-counter-scope`、AC-193 覆盖
`gap-suite-load-sampler-orphan-process`、AC-194 覆盖 `gap-direct-to-develop-bypasses-fan-in-gates`）。
⇒ **保证本身仍在，死的是仪器。** 控制（硬规则 4 推论四）：若「覆盖丢失」而非「仪器坏」，
稳定面会读到 <3/3；它读到 3/3。

**成因（有提交号，不是推测）**：`fb1c1a240`（2026-10-21，AC-911）
`refactor(core): delete 10 src-root forwarding shims` 删掉
`packages/quay/src/{adr-store,branch-model,contract-validator,criterion-fidelity,document-store,frontmatter-store-base,goal-store,plugin-root,store-commit,worktree-namespace}.ts`，
实现下沉 `src/core/`。它按 import/测试 spawn 扫了 103 项消费方，**没有扫 goal criterion 的命令串**——
那是数据，不是 import。

**同族普查（按位置判，只算 criterion 的可执行行，`#`/`//`/`*` 开头的注释行不计，硬规则 2）**：
24 条 criterion 提到已删 shim 路径。可执行形态 15 条，其中 in-scope（active/achieved）13 条：
AC-170 / 171 / 172 / 174 / 175 / 188 / 191 / 195 / 208 / 217 / 223 / 349 / 359
（另 AC-180 retired、AC-267 superseded 不在复验域）；注释形态 9 条（AC-196 / 290 / 291 / 292 / 297 / 301 / 302 / 303 / 347）。
本轮逐条实跑 `quay goal gate <id> --root . --json` 的读数：
- **fail 10**：AC-170（`CAUSE=get-GOAL-001-failed`）、171、172、174、175、188、191、208、349（`path 'packages/quay/src/criterion-fidelity.ts' does not exist in 'develop'`）；AC-359 的 fail 是另一个 CAUSE（见非目标）。
- **not-evaluated 2**：AC-217 / AC-223 —— 被 `criterion-capability.ts` 的第三轴（执行的路径字面量不解析 ⇒ 能力不可确立）拒绝，拒绝码 `criterion-capability-unevaluable`。
- **pass 3**：AC-195 / 196 / 347（195 的 grep 对缺失文件容忍，195 自身读到 0 即过——它仍须重锚）。

**第二处缺陷（更深，且现判据结构上看不见）**：AC-188 的判据只要求载体
`status ∈ {active, achieved}`，**不要求在复验域**。GOAL-007 已是 achieved，而 AC-192/193/194
没有 `long-term: true` ⇒ `inAchievedReverifyScope(ac, activeGoalIds)` 的两条分支都不成立，它们自
2026-10-21 起**出域**。实测：AC-192/193/194 的 `evidence.at` 停在 2026-10-21，而同批 long-term 的
AC-189/AC-190 今天（2026-12-04）仍在跑。AC 标题写着「【在域】AC」，判据却从不检查在域——
硬规则 4c（判据的量必须穿过所有中间层）与 GOAL-013（判据保真）的同一形态。

**为什么上一次的修没顶住（两条，都有实测）**
1. AC-911 的任务体逐字写着「`inAchievedReverifyScope` = 活跃 GOAL ∨ `longTerm`，本仓库零
   `longTerm: true` ⇒ 这些判据**不会被重新求值**」，据此把 31 条 goal criterion 排除出清扫。
   该前提为假：同一提交上 `git grep -l '^long-term: true' fb1c1a240 -- goals/ | wc -l` = **38**
   （含 AC-188 自身，其 frontmatter `long-term: true`）。被排除的恰是每轮会被求值的那批。
   控制：若前提为真，goal-driver 不会重跑 AC-188，就不会有 2026-12-04 的 fail 证据；证据存在 ⇒ 前提假。
2. 唯一的防复发仪器 `packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` 自陈
   COVERAGE BOUNDARY：只覆盖带 `./`/`../` 的引号 specifier，**不覆盖** `node <path>`、
   `grep`/`test -e`、`root+"/..."` 动态拼接。AC-188 的路径正是 `node -e` 里
   `root+"/packages/quay/src/goal-store.ts"` ⇒ 结构上不可见。AC-353 已记过同族盲区
   （同一检查器漏掉 `fs.readFileSync` 形态），这次在拼接形态复发。

**修法（已裁：不重建 shim——它与 AC-911 的方向相反）**
- (a) 新增稳定入口 `plugin/scripts/long-term-guarantee-goal-store-coverage-check.ts`（形态对齐
  AC-190 的 checker）：读 store 走 Core 的读 API 与 `inAchievedReverifyScope`（**单源复用，不复制判定**），
  `--goals-dir` 只作负控注入缝（正判读生产 `goals/`）；三态 exit 0 / 1 / 3。
- (b) 判定面加严：每条 need 的宿主载体必须**在复验域**（活跃 GOAL ∨ `long-term: true`），且
  `kind=criterion`、criterion ≥20 非空白字符、origin 点名来源 task；按 id 排除
  GOAL-007 与 AC-188..191 自身（沿用自满足防护）。
- (c) AC-188 的 criterion 改为单行调用该 checker —— 它自己不再内联任何 `packages/...` 内部路径。
- (d) 三条载体 AC-192/193/194 补 `long-term: true`（`quay goal write --long-term`），
  让「长期保证」真的每轮复验。`--long-term` 是 store-only 旗标
  （`packages/quay/src/cli/goal.ts` 的 `STORE_ONLY_WRITE_FLAGS`），⛔ 走 ABI 路由会被静默丢弃。
- (e) 清扫 12 条同族 criterion 的可执行路径字面量（13 条里 AC-188 由 (c) 覆盖）：
  优先改指**文档化 CLI 面** `quay goal <verb>`（先例：`packages/quay/src/cli/goal.ts` 头注释
  「drivers now spawn `quay goal gate|check|batch|write` instead」，理由正是
  `packages/quay/src/goal-store.ts` 在 installed layout 里不存在），CLI 不给的能力才改指现存
  `packages/quay/src/core/*`；origin / expect 逐字保留。
- (f) 扩既有守 `packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` 到全部
  **可执行**路径字面量形态（引号 / 无引号 `node x.ts` / `root+"/..."` 拼接 / grep / test -e），
  注释行不计；负控注入一条指向不存在路径的 criterion ⇒ 必红；goals 目录不可读 ⇒ NOT-EVALUATED
  而非绿；同步改写 COVERAGE BOUNDARY。⛔ 不新造第二个检查器（两份同判定必漂移，见
  `criterion-failure-attribution-check.ts` 头注释的先例）。

**非目标**：不重建任何 shim；不改 AC-359 的 `CAUSE=not-converged` 语义（它指向
computeDispatchExclusion 的结构保证，是 GOAL-036 的真失败，需自己的裁定，本次只重锚它的 pathspec）；
不重锚注释里提到旧路径的 9 条（守按可执行行判定）；不动 `packages/quay/src/core/**` 实现。

**去重与粒度**
<!-- dedup-ref -->
- 机制级去重：全库 `goal_ac: AC-188` 仅 `gap-ac188-three-long-term-guarantee-goal-acs`（done）；
  同族前例 `gap-ac196-criterion-four-state-vocabulary-carrier-stale`、
  `gap-ac353-criterion-pins-moved-acceptance-runner-path` 均 done，且都只修了被报出来的那一个实例；
  `gap-ac911-src-root-forwarding-shim-deletion` 是本次失效的成因提交，已 done。
  in-flight 任务中无 `goal_ac: AC-188`，也无覆盖「criterion 可执行路径失效」机制的任务（`grep` 全 tasks 后逐条核 status）。
- `task-granularity-advice.ts --touches … --json`：`peers: []`、`mentions: []`。决定：**separate**
  （独立验收 = AC-188 判据本身，与上述 done 前例机制相同但实例是新的且范围更大）。
- 写面：goal store 的正本是 `goals/`；criterion / long-term 一律用 `quay goal write`
  （store 路由，`--root <worktree>`，origin 先读后逐字回填），⛔ 不手改 frontmatter 绕过写面。

## AC

- [x] (a) 新 checker 三态可分：`node --no-warnings --experimental-strip-types plugin/scripts/long-term-guarantee-goal-store-coverage-check.ts --root <worktree>` exit 0，stdout 含 `covered: 3/3` 与 AC-192/AC-193/AC-194 三个 id，并逐条打印 status / long-term / 最后证据时刻。
- [x] (b) 负控三条，读数互不相同且贴原文：① `--goals-dir <tmp>` 注入一份删掉 AC-193 的 store ⇒ exit 1 且 stderr 含 `CAUSE=` 并点名 AC-193；② 同一 store 里把 AC-194 的 `long-term: true` 去掉且其 GOAL 为 achieved ⇒ **同样 exit 1（在域判定真的生效，不是摆设）**；③ `--goals-dir` 指向不可读目录 ⇒ exit 3（NOT-EVALUATED）。
- [x] (c) `goals/AC-188-goal-ac-criterion.md` 的 criterion 中 `packages/quay/src/goal-store.ts` 出现次数 = 0；`quay goal gate AC-188 --root <worktree> --json` ⇒ `verdict=pass`（贴 JSON）。
- [x] (d) AC-192/193/194 三个 goal 文件 frontmatter 各有 `long-term: true`（逐条 `grep -c` = 1，`quay goal show <id> --json` 的 `longTerm` 为 true），且 `quay goal gate <id> --root <worktree> --json` 三条均 `verdict=pass`（它们今天 pass 但冻结，补 long-term 后本轮读数仍须 pass；贴三条）。
- [x] (e) 同族清扫：对 AC-170/171/172/174/175/191/195/208/217/223/349/359 十二条，criterion 可执行行（非 `#`/`//`/`*` 开头）里 `packages/quay/src/<已删 shim>.ts` 计数 = 0（逐条打印 id 与计数）；且逐条 `quay goal gate <id> --root <worktree> --json` 不再出现 `Cannot find module` / `path '…' does not exist`（AC-217/223 若仍被 criterion-capability 拒，必须贴出拒绝码并说明重锚是否解除；AC-359 的 `CAUSE=not-converged` 属非目标，须原文贴出并在交付说明单列）。
- [x] (f) 扩后的守：`node --test packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` exit 0；新增的「可执行路径字面量必须解析」判据对**注入的**指向不存在路径的 criterion 实际跑红过（贴红/绿两次读数）；goals 目录不可读 ⇒ NOT-EVALUATED 而非绿（贴读数）；文件头 COVERAGE BOUNDARY 已更新到新覆盖。
- [x] (g) 登记齐全：`bash plugin/scripts/capability-catalog.sh --summary` 报 `0 unclassified` 且脚本数比本轮 +1；`plugin/shipped-set-baseline.json` 按仓库既有做法一次性上调（附 `_reanchorLog` 理由）；`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac188-criterion-exec-paths-dead-and-carriers-frozen.md` exit 0。

## Notes

**逐字读数（2026-12-07，worktree `/data/home/yale/work/quay-worktrees/gap-ac188-criterion-exec-paths-dead-and-carriers-frozen`；生产 `goals/`，⛔ 非 fixture）**

修前（2026-12-04，任务 Proposal 记录的原判据，主检出）：
```
node packages/quay/bin/quay.js goal gate AC-188 --root . --json
⇒ verdict=fail
   reason="acceptance failed (exit 1) — Cannot find module
   '/data/home/yale/work/quay/packages/quay/src/goal-store.ts'"
```

修前（2026-12-07，新 checker 对本轮起始 store 的读数，AC-192/193/194 尚未补 long-term）：
```
  AC-192  task=gap-fan-in-ff-retry-counter-scope  status=achieved  long-term=false  last-evidence=2026-12-06T17:19:07.633Z  in-reverify-scope=false
  AC-193  task=gap-suite-load-sampler-orphan-process  status=achieved  long-term=false  last-evidence=2026-12-06T17:19:08.064Z  in-reverify-scope=false
  AC-194  task=gap-direct-to-develop-bypasses-fan-in-gates  status=achieved  long-term=false  last-evidence=2026-12-06T17:19:35.114Z  in-reverify-scope=false
FAIL: covered: 0/3 — long-term guarantee carrier(s) AC-192, AC-193, AC-194 do not satisfy the goal-store coverage judgment
EXIT=1
```
⇒ 「在复验域」这一半在修前取假（0/3）。

修后（AC (a)/(c)/(d)）：
```
  AC-192  task=gap-fan-in-ff-retry-counter-scope  status=achieved  long-term=true  last-evidence=2026-12-06T17:19:07.633Z  in-reverify-scope=true
  AC-193  task=gap-suite-load-sampler-orphan-process  status=achieved  long-term=true  last-evidence=2026-12-06T17:19:08.064Z  in-reverify-scope=true
  AC-194  task=gap-direct-to-develop-bypasses-fan-in-gates  status=achieved  long-term=true  last-evidence=2026-12-06T17:19:35.114Z  in-reverify-scope=true
PASS: covered: 3/3
EXIT=0
```
`quay goal gate AC-188 --root <worktree> --json` ⇒ `"verdict": "pass"`、`"reason": "acceptance passed (exit 0)"`、`"capabilityCode": null`。
AC-188 的 criterion = `node --no-warnings --experimental-strip-types plugin/scripts/long-term-guarantee-goal-store-coverage-check.ts --root .`；其中 `packages/quay/src/goal-store.ts` 出现次数 = 0。

**AC (b) 三条负控（读数互不相同，原文）**
① 注入 store 删掉 AC-193：
```
CAUSE=carrier-absent — AC-193: AC-193 is absent from the store (expected host of gap-suite-load-sampler-orphan-process)
FAIL: covered: 2/3 — long-term guarantee carrier(s) AC-193 do not satisfy the goal-store coverage judgment
EXIT=1
```
② 同一 store 去掉 AC-194 的 `long-term: true`（GOAL-007 = achieved）：
```
CAUSE=carrier-out-of-reverify-scope — AC-194: AC-194 is OUT of the achieved-reverify scope — goal=GOAL-007 is not active and long-term=false (the driver will never re-evaluate it; declare long-term: true or keep its GOAL active)
FAIL: covered: 2/3 — long-term guarantee carrier(s) AC-194 do not satisfy the goal-store coverage judgment
EXIT=1
```
③ `--goals-dir` 指向 chmod 000 目录：
```
NOT-EVALUATED: goals store at <fixture> is unreadable — coverage cannot be established (⛔ not "clean"): EACCES: permission denied, scandir '<fixture>'
EXIT=3
```
（三条的 exit 与 CAUSE 两两不同：1/carrier-absent、1/carrier-out-of-reverify-scope、3/NOT-EVALUATED。）

**AC (d)** 三个 goal 文件 `grep -c '^long-term: true$'` = 1；`quay goal show <id> --json` ⇒ `"longTerm": true`；三条 `goal gate` 均 `"verdict": "pass"`（AC-192 / AC-193 / AC-194）。写面 = `quay goal write <id> --long-term true --root <worktree>`（store 路由；三个独立 store 提交 836863725 / d0cc3f35f / f946d5025）。

**AC (e) 同族清扫（可执行行计数）= 0**
```
AC-170:0 AC-171:0 AC-172:0 AC-174:0 AC-175:0 AC-191:0 AC-195:0 AC-208:0 AC-217:0 AC-223:0 AC-349:0 AC-359:0
```
本轮重锚两条仍有可执行死路径的：AC-195（`adr-store.ts` / `document-store.ts` → `core/`）、AC-349（`criterion-fidelity.ts` 的「src 根转发 re-export」按 AC-911 删除 shim 的人裁定反转为「shim 必须保持缺席」）。其余 10 条在 761971b84 已重锚到 `core/` 现存路径，本轮逐条复核为 0。
逐条 `goal gate`：AC-170/171/172/174/175/191/195/208/217/223/359 = `pass`；AC-349 = `not-evaluated`（declared，exit 3：「GOAL-032 has no landed goal-merge-result yet (post-merge AC)」——合并前置未满足，**不是** `Cannot find module` / `path '…' does not exist`）。AC-217/223 的 `criterion-capability-unevaluable` 拒绝在 761971b84 重锚后已消失（`capabilityCode: null`）。

**AC (f) 守的红/绿两次读数**
绿：`node --test packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` ⇒ tests 20 / pass 20 / fail 0 / exit 0。
红（`QUAY_GOALS_ROOT` 注入一条 `node packages/quay/src/__injected_gone__.ts status`）：
```
✖ every executable path literal in a live goal criterion resolves on disk
  AC-fixture.md:1 → packages/quay/src/__injected_gone__.ts [unquoted] :: node packages/quay/src/__injected_gone__.ts status
CHILD_EXIT=1
```
不可读 goals 目录：`findUnresolvedExecutablePathLiterals(dir)` ⇒ `evaluated:false` + `parseErrors=[{file:"<goals-dir>", error:"EACCES…"}]`；子进程 `QUAY_GOALS_ROOT=<unreadable>` ⇒ exit 非零且输出含 `NOT-EVALUATED`（不是绿）。
COVERAGE BOUNDARY 已改写：新增第三类「可执行路径字面量」并逐条列出仍不覆盖的形态（`$var` 插值 / `../` 片段 / git pathspec / regex 源 / JS escape / 裸文件名）。

**AC (g) 登记**
`bash plugin/scripts/capability-catalog.sh --summary` ⇒ `420 scripts | 420 declared | 0 unclassified | 413 ship`（本轮起点 419 → +1）。
`plugin/shipped-set-baseline.json`：`shipped.files 310→311`、`bytes 71419783→71435341`、`shLines 7489`，附 `_reanchorLog` 条目（source-side +1；forbidden 三轴保持 0/0/0）。
`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac188-criterion-exec-paths-dead-and-carriers-frozen.md` ⇒ exit 0（N/A legacy, 0 fail）。

**ADR-007 暗轴**
- L_D diff code:doc — docLines=136 codeLines=849 ratio=0.160188457008245 verdict=PASS flagged=false（`plugin/scripts/phase-declare.ts --ld-reading --numstat-file <git diff --numstat develop...HEAD> --json`，exit 0，12 个文件；本刀里程碑 diff，非 fixture）
- L_G: 该轴仍暗,理由:本 worktree 实跑 `experiments/quay-perpetual-stream/scripts/git-lens-instrument.mjs lg` ⇒ `NOT-EVALUATED(scope-not-evaluated: cannot read query manifest …/query/manifest.json)`（exit 3，「读不到」≠「0 cycles」）；且本刀 diff 在 `packages/quay/src/**` 下零行改动（依赖边未变），不重建 archguard 图快照、不编造读数。

**交付说明单列的三件事**
1. AC-359：本轮读数 = `pass`（761971b84 只重锚了它的 pathspec，未改 `CAUSE=not-converged` 语义）；原非目标里要「原文贴出」的 `CAUSE=not-converged` 本轮已不再产生，其指向的 computeDispatchExclusion 结构保证仍未由本刀裁定。
2. 注释形态的 9 条旧路径（AC-196/290/291/292/297/301/302/303/347）未清扫：守按可执行行判定（硬规则 2），注释里的旧路径不是被执行的主张；AC-349 的 criterion 内仍保留重锚历史注释（同上，不计入可执行行）。
3. 「上一次修复没顶住」的两条成因与本次控制证据：① AC-911 的前提「本仓库零 longTerm」被 `git grep -l '^long-term: true' fb1c1a240 -- goals/ | wc -l` = 38 证伪 —— 本次不再按「会不会被复验」排除，而是**直接判定是否在复验域**（新 checker 的 0/3 → 3/3 读数即控制）；② 旧守的 COVERAGE BOUNDARY 自陈不覆盖 node/grep/拼接 —— 本次扩到全部可执行字面量形态，并用注入红读数证明它能红。

## DoD

- AC-188 的判据在**真实载体**上读两次并留痕：修前 `goal gate AC-188` = fail（MODULE_NOT_FOUND），修后 = pass 且 stdout 打印 `covered: 3/3`；两次读数原文进任务 Notes。判据读的是生产 `goals/` 目录而非 fixture（ERR 硬规则 4 推论三）。
- AC-192/193/194 的 `long-term: true` 经 `quay goal write` **真的落到** `goals/*.md`（用 `quay goal show <id> --json` 的 `longTerm: true` 复核），不是只在任务体里声明；补后三条各有本轮 `goal gate` 的真实读数。
- 扩后的守在**本仓库全树**绿，且其负控真的红过（同 (f) 的红/绿两次读数）；覆盖边界写进文件头，⛔ 不再留「不覆盖 node/grep/拼接」的暗区。
- 新脚本经 `capability-catalog.sh` 登记（0 unclassified），`shipped-set-baseline` 按既有做法一次性提交上调；⛔ 不静默改判据、不降断言求绿、不靠给守加豁免名单掩盖未修实例（任何 allowlist 条目须带理由）。
- 交付说明单列三件事：AC-359 的 `CAUSE=not-converged` 是另一条保证（本次只重锚 pathspec）；注释形态的 9 条旧路径未清扫及其理由；「上一次修复没顶住」的两条成因与本次的控制证据。
- 生产面再评估：合入 develop 后 goal-driver 下一轮把 AC-188 记为 pass，且 AC-192/193/194 重新出现在每轮读数里（待外部）

## Touches

- goals/AC-170-goal-id-vocabulary-migration.md
- goals/AC-171-migrate-live-phases-into-store.md
- goals/AC-172-draft-status-real-carrier.md
- goals/AC-174-hard-cap-replaces-singleton.md
- goals/AC-175-staleness-three-state-and-divergence.md
- goals/AC-188-goal-ac-criterion.md
- goals/AC-191-goal-ac-evidence-at.md
- goals/AC-192-ff-retry-counter-per-cycle.md
- goals/AC-193-no-orphan-suite-process.md
- goals/AC-194-no-direct-to-develop-bypass.md
- goals/AC-195-store-git-commit-0-store-commit-ts.md
- goals/AC-208-存量-goal-的退出条件齐备-非-superseded-retired-的-goal-全部有可读的业务目标.md
- goals/AC-217-每个活跃-goal-至少有一条-ac-活跃目标无退出条件不可判定达成.md
- goals/AC-223-分诊判出-activate-后-driver-必须执行它-判决零消费等于-分诊-只做了一半-goal-010-退出条件①.md
- goals/AC-349-并入形态-并入后生产核验-goal-032-以恰好一个合并提交进入-develop-两处调用方在-develop-上确已.md
- goals/AC-359-结构护栏-computedispatchexclusion-是-inflight-retryexhausted-的唯一纯.md
- plugin/scripts/long-term-guarantee-goal-store-coverage-check.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/shipped-set-baseline.json
- packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs
- plugin/test/long-term-guarantee-goal-store-coverage-check.test.mjs
- tasks/gap-ac188-criterion-exec-paths-dead-and-carriers-frozen.md

## Blocker

**2026-12-06T20:14:21.169Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
- session_id：f478a603-d0b2-4b73-a33b-d75b85586b54
