---
id: gap-meta-exitcodefor
title: check.mjs must map NOT-EVALUATED to exit 3 so the goal gate reads an
  unmeasured claim as not-evaluated, not as a violated requirement
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1123
---
## Finding
experiments/progress-path-repair/check.mjs declares EXIT.NOT_EVALUATED = 2 (line 64, exitCodeFor at 2461), but the goal gate resolves only exit 3 as not-evaluated, so AC-1118/1119/1120/1121 are recorded as violated ACs at (exit 2) with 'RESULT NOT-EVALUATED' in their own output; AC-1123 (active) has no carrier task at all.

本轮读数（divergences.AC-1123.reason）= `"acceptance failed (exit 1) — replay reports NOT-EVALUATED but exits 2 — the goal gate resolves only exit 3 as not-evaluated, so an unmeasured claim is recorded as a violated requirement | counterfactual reports NOT-EVALUATED but exits 2 — the … [truncated, 649 chars of stderr omitted] … sured claim is recorded as a violated requirement | conclusion reports NOT-EVALUATED but exits 2 — the goal gate resolves only exit 3 as not-evaluated, so an unmeasured claim is recorded as a violated requirement"`，采于 2026-12-31T19:38:31Z，由 meta-driver 机械采集。
⚠️ 机制词 `exitCodeFor` 命中【已完成】任务：gap-goal927-branch-model-acceptance-carrier.md[done]、gap-goal927-meter-not-evaluated-exit3.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

**根因（本任务实读，2027-01-01）**：那两个 done 任务修的是**同一缺陷的另一条载体**——`scripts/analysis/goal927-branch-model-acceptance.mjs`（GOAL-927 的五臂量具）的 `exitCodeFor` 改成 0/1/3。它们没有、也声明不覆盖 `experiments/progress-path-repair/` 这一族（各有各的 `EXIT` 副本）。而**管这件事的机制早就存在且已经统一**：① `packages/quay/src/core/acceptance-runner.ts` 的 `verdictFromAcceptance`（`r.code === 3 ? "declared" : null`，单一映射，gap-goal-gate-verdict-single-mapping-not-evaluated 交付）；② `plugin/scripts/checker-cost-lib.sh` 的 `RUN_CHECKER_EXIT_NOT_EVALUATED=3`（gap-not-evaluated-harness-third-state 统一了 harness 层）。⇒ 本任务**不新建机制**，只是把 GOAL-933 的量具家庭对齐到这套既有词汇（DoD 第 2 条的判据）。

**同族命中（硬规则 5b，`grep -rn 'NOT_EVALUATED: 2' experiments/progress-path-repair/`）**：`check.mjs:74`、`corpus.mjs:63`、`harness.mjs:62`、`policies.mjs:61`、`reference.mjs:52` —— 五份各自漂移的副本，不是一处。check.mjs 的零依赖边界（其 import 白名单本身就是一条测试）不允许它 import 兄弟模块，因此「单一正本」在本目录只能是「五份副本必须逐字一致」，并已由一条机械测试钉住。

## AC（draft）
- [x] `node -e "const cp=require('child_process');const claims=['corpus','replay','counterfactual','evaluation','conclusion'];const bad=[];for(const c of claims){const r=cp.spawnSync(process.execPath,['experiments/progress-path-repair/check.mjs','--claim',c],{encoding:'utf8',maxBuffer:67108864,timeout:300000});const out=String(r.stdout||'')+String(r.stderr||'');if(r.status===null){bad.push(c+': no exit status (killed or not started)');continue}if(out.indexOf('NOT-EVALUATED')>=0&&r.status!==3){bad.push(c+' prints NOT-EVALUATED but exits '+r.status+' — the goal gate reads only exit 3 as not-evaluated, so an unmeasured claim is recorded as a violated requirement');continue}if([0,1,2,3].indexOf(r.status)<0){bad.push(c+': exit '+r.status+' is outside the exit vocabulary {0,1,2,3}')}}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({claims:claims.length,notEvaluatedMapsTo3:true}))"` ⇒ Every claim exits 3 when its own state is NOT-EVALUATED (0 = evidence PASS, 1 = RED, 2 = usage only), so the gate and the meter share one vocabulary and AC-1118..1121 stop reading as violated while unmeasured.

**AC 读数（measured，2027-01-01，worktree `/home/yale/work/quay-worktrees/gap-meta-exitcodefor`）**

改动后：`{"claims":5,"notEvaluatedMapsTo3":true}`，`EXIT=0`。
改动前（同一谓词、同一棵树的前一字节，硬规则 2 的「已知为真样本」干跑）：`EXIT=1`，逐条具名
`replay|counterfactual|evaluation|conclusion prints NOT-EVALUATED but exits 2` —— 正是本 finding 那四条。

逐 claim 与各出口的实读（`exit=` 为 `$?`）：
```
claim=corpus          exit=0  RESULT PASS
claim=replay          exit=3  RESULT NOT-EVALUATED
claim=counterfactual  exit=3  RESULT NOT-EVALUATED
claim=evaluation      exit=3  RESULT NOT-EVALUATED
claim=conclusion      exit=3  RESULT NOT-EVALUATED
--all                 exit=3
（usage 侧，仍为 2：无参数 / --claim bogus / --instrument-selftest 缺 --carrier-root / 对冻结载体自检）
noargs exit=2 · bogus-claim exit=2 · selftest-no-root exit=2 · selftest-on-frozen exit=2 · --help exit=0
```

**门的读法（同一映射的直接读数，不是推断）** —— `packages/quay/src/core/acceptance-runner.ts` 的 `verdictFromAcceptance`：
```
{"exit":0,"verdict":"pass","cause":null}
{"exit":1,"verdict":"fail","cause":null}
{"exit":2,"verdict":"fail","cause":null}      ← 旧码：一个「没测」被记成「违反」
{"exit":3,"verdict":"not-evaluated","cause":"declared"}
```

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

**DoD 读数**

① 判据通过：见 AC 读数。**两向都成立**（硬规则 2 的另一半 + 硬规则 4 推论四的对照）：

- 把 `check.mjs` 的 `EXIT` 改回 `NOT_EVALUATED: 2`（只改这一个字面量，其余不动）⇒ 同一谓词 `EXIT=1`，逐条具名四条 claim；`git checkout --` 还原后 `EXIT=0`。
- 把 `policies.mjs` 的副本改回 2（其余四个仍是 3）⇒ 新的一致性测试红：`AssertionError: policies.mjs: NOT-EVALUATED must be 3 (exit 2 = usage), got 2`（`pass 31 / fail 1`）；还原后 `pass 32 / fail 0`。⇒ 判据不是恒真，且能分别抓住「实现改坏」与「兄弟副本漂移」。

② 修的是既有机制、没有新建并行机制：
- `check.mjs` 的退出码不再由两处各自计算（原先 `result.exit` 的三目与 `exitCodeFor` 各算一份）——`result.exit` 现在**调用** `exitCodeFor`，唯一映射点。
- `--all` 原先把 `USAGE` 折进 `NOT_EVALUATED` 一起返回，现在三态各自返回自己的码（RED 1 > USAGE 2 > NOT-EVALUATED 3）。
- 词汇本身**没有新造**：它照抄 goal gate（`r.code === 3 ? "declared"`）与 harness（`RUN_CHECKER_EXIT_NOT_EVALUATED=3`）的既有约定。
- 同族四份副本一并对齐，并加一条机械一致性测试（读五个文件的 `EXIT` 字面量，任一漂移即红）——**这是「不新增并行机制」在五份副本结构下的唯一可执行形态**：check.mjs 的零依赖 import 白名单使它无法 import 共享模块（该白名单本身由 `the import allowlist` 测试把守，改它会削弱判据入口的零模型边界）。

**观察项（非本任务阻塞，硬规则 12）**：`plugin/scripts/checker-io.ts` 的 `driverResultToExit` 仍把 `not-evaluated → 2`，其头注释自称「与 usage 共用 exit 2 是遗留表层，归 gap-not-evaluated-harness-third-state 处置」——而该任务已 done 且 harness 已统一到 3。本文件（check.mjs）按协议只 import `node:` 内建模块，**不能**走那条 .ts 桥，故本任务不改它；这条残留是同一原则的另一个适用点，应另立任务处置，不作本任务的前置（发生率 1，未测量）。

**ADR-007 暗轴（逐轴实读，2027-01-01；轴取直接量，非代理量）**

- L_D code:doc — docLines=0 codeLines=129 ratio=0.000 verdict=PASS（`phase-declare.ts --ld-reading` 读本任务自身 `git diff --numstat develop...HEAD`，六文件全为 .mjs）

- L_G：该轴仍暗,理由:本 worktree 无 `.archguard/query/manifest.json`，`readDirectoryCycleReading()` 返回 6/6 scope NOT-EVALUATED、totalCycleCount=null（⛔ 不是 0 条环）；且本改动只改五个模块里 `EXIT` 字面量的取值与测试断言，零 import 边增删/重定向（`git diff` 只含 `const` 初始化值与断言）⇒ L_G 无可信增量读数。

## Touches
- `experiments/progress-path-repair/check.mjs`
- `experiments/progress-path-repair/corpus.mjs`
- `experiments/progress-path-repair/harness.mjs`
- `experiments/progress-path-repair/policies.mjs`
- `experiments/progress-path-repair/reference.mjs`
- `plugin/test/progress-path-repair.test.mjs`
- `tasks/gap-meta-exitcodefor.md`

## Blocker

**2026-12-31T20:31:03.202Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
- session_id：952cafea-67a8-4d4f-acc6-44447ba152ff
