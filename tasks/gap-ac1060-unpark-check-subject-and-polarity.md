---
id: gap-ac1060-unpark-check-subject-and-polarity
title: AC-1060 的真实主体与极性：parking recheck 识别 `## Unpark`，且 unpark check 的 exit 0
  只能是阻塞已解除
status: ready
labels:
  - gap
  - goal926
  - mechanism
parent: null
children: []
extra:
  schema: plan
  goal: GOAL-926
---
**type:** plan

## Context

2026-12-27 人裁：AC-1060 选 **(1) 补真实检查**，不把 `no-unpark-check` 立为合法终态。重取读数（`needs-human-parking-recheck.ts --root /data/home/yale/work/quay --json`，2026-12-27）显示主体其实已经存在：两个 meta-call 任务各有一条真实 `## Unpark` 检查，当前 `unpark-still-blocked:2`；`tasks/gap-meta-rundraftcommitmentreadingpass.md` 的检查是反向的（exit 0 表示仍然 PARKED），被判 `not-evaluated`；其余 `no-unpark-check:3`。本任务落 **生产脚本**（merge target = develop，不合并 GOAL-926 分支），只修读取器与测试，并保留一个长期存活的真实主体。⛔ 用户明示 `tasks/gap-meta-rundraftcommitmentreadingpass.md` 不动：本任务不修改它的任务体。

**执行时的读数更正（2026-12-27）**：Context 里那两个 meta-call 任务在此后已转 terminal（`gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo` = superseded，另一个 done），按 ARM 2 的 terminal-residue 规则不再评估 ⇒ 开工前的真实读数是 `{unpark-passed:0, unpark-still-blocked:0, no-unpark-check:3, not-evaluated:1}`，judged=0。即 AC-1060 的「judged≥1」当时不成立，主体**不是已经存在，而是既被 terminal 过滤掉、又被 `## Unpark` 标题形态看不见**。

## Proposal

在 2026-12-27 人裁 (1) 下，本任务修生产 `needs-human-parking-recheck.ts` 的 `## Unpark` 读取与极性判定，并保留一个长期 PARKED 任务上的真实、可假 unpark 检查；不触碰 `tasks/gap-meta-rundraftcommitmentreadingpass.md`，不合并 GOAL-926。

## Plan

1. **先取读数**：`needs-human-parking-recheck.ts --json`，记录 `parked.counts` 与 `parked.tasks`（当前 `unpark-still-blocked:2 / no-unpark-check:3 / not-evaluated:1`）；确认两个 meta-call 任务的 `## Unpark` 声明被 `readUnparkDeclaration` 识别，且它们的命令是 `grep -q '^## 人的裁定' … && echo ruled`。
2. **修读取器**：在 `needs-human-parking-recheck.ts` 中把 `## Unpark` 块的识别/极性判定收紧到「exit 0 必须只在阻塞解除时成立」：反向检查（exit 0 = still-parked，marker 移除后 exit 1）必须落 `not-evaluated` 并带方向说明（现有逻辑已覆盖 `tasks/gap-meta-rundraftcommitmentreadingpass.md`；补一条可操作的 note/分类，使它不再与 `no-unpark-check` 同形）。
3. **保留一个长期主体**：在 `tasks/gap-prompt-compact-pilot.md` 或 `tasks/gap-prompt-compact-real-retry-observation.md` 二者之一（选一个仍 PARKED、其阻塞条件可机械判定的）加一条真实、可取的 unpark 检查；该检查在阻塞仍成立时 exit 非 0，在阻塞解除后 exit 0。⛔ 不选 `tasks/gap-meta-rundraftcommitmentreadingpass.md`，⛔ 不改它的检查。
4. **测试**：扩 `plugin/test/needs-human-parking-recheck.test.mjs`，覆盖四态 + 反向检查 + `## Unpark` 两种书写形态；`node --test` 全绿，并贴一个变异臂（去掉 marker-removal 复核）转红。
5. **收尾读数**：重跑 recheck，贴 `parked.counts` 与至少一个真实主体的 `command` / `state` / `exitCode` / `output`。

## AC

- [x] AC1｜主体存在且可取假（机械）：改后 `needs-human-parking-recheck.ts --json` 的 `parked.counts` 中 `unpark-still-blocked + unpark-passed >= 1`，且至少一条 `tasks[]` 条目带非空 `command`、`state` ∈ {`unpark-still-blocked`,`unpark-passed`}、`exitCode` 与 `output` 可读；贴该条原文与它所在任务 ID。
- [x] AC2｜反向检查不得冒充 pass（负控制）：对一个「exit 0 = 仍然 PARKED」的检查（可用 fixture 或 `tasks/gap-meta-rundraftcommitmentreadingpass.md` 的现有声明，只读），recheck 必须给 `not-evaluated` 且 note 指明「exit 0 是 still-parked，marker 移除后 exit 1」；⛔ 不得给 `unpark-passed`，⛔ 不得给 `unpark-still-blocked`（无判决）。贴该条 JSON。
- [x] AC3｜真实主体在阻塞期间为红、解除后为绿：对第 3 步选定的任务，贴 (i) 当前命令 exit 非 0（阻塞成立）与 (ii) 在去掉阻塞条件（或写入裁定）的副本上 exit 0；两臂必须是真实命令，⛔ 不按字面回显。若选定的任务是 todo+PARKED，允许用副本演示，但必须在任务体里写明该检查的真实声明。
- [x] AC4｜读取器测试可绿且可假：`node --test plugin/test/needs-human-parking-recheck.test.mjs` exit 0、`fail 0`；贴变异臂（把 marker-removal 复核删掉）⇒ 同一测试 exit 1，并贴失败断言行。
- [x] AC5｜边界：`git diff --name-only` 只含本任务 Touches；`git diff --name-only -- tasks/gap-meta-rundraftcommitmentreadingpass.md` 为空；AC-1060 的 `criterion` / `expect` 零改动（`git diff -U0 -- goals/` 为空）；⛔ 不 merge `goal/GOAL-926` 到 develop。贴三条读数。

## DoD

真实落地 = 生产 `needs-human-parking-recheck.ts` 能读 `## Unpark` 并把反向检查判为 `not-evaluated`，至少一个长期 PARKED 任务带一条真实、可假的 unpark 检查（阻塞期间红、解除后绿），测试可绿且可假，且未触碰 `tasks/gap-meta-rundraftcommitmentreadingpass.md`、未改 AC-1060 判据、未合并 GOAL-926。⛔ 不以「fixture 绿」单独算；⛔ 不以「把 no-unpark-check 记成合法终态」算。

## Evidence

**读数口径**：全部读数用**本任务分支的脚本**打**真实 store**：`node --no-warnings --experimental-strip-types <worktree>/plugin/scripts/needs-human-parking-recheck.ts --root /data/home/yale/work/quay --json`（HEAD `fc09e7ea7`，2026-12-27）。⛔ 不用 fixture 单臂充数。

- **AC1（真实主体，改前改后对照）**：改前 `parked.counts = {"unpark-passed":0,"unpark-still-blocked":0,"no-unpark-check":3,"not-evaluated":1}`（judged=0 ⇒ AC-1060 的 `judged<1` 分支当时成立）；改后 `parked.counts = {"unpark-passed":0,"unpark-still-blocked":2,"no-unpark-check":1,"not-evaluated":1}` ⇒ judged = **2**；`parked_total:12` = `tasks:4` + `terminal_markers:8`（分区仍成立）。条目原文：
  `{"id":"gap-prompt-compact-pilot","state":"unpark-still-blocked","polarity":"unestablished","command":"grep -q '^## 人的裁定' tasks/gap-prompt-compact-pilot.md && { echo ruled; } || { echo awaiting-ruling; exit 1; }","expectedOutput":"ruled","exitCode":1,"output":"awaiting-ruling\n\n","note":"unpark check still fails (exit 1)"}`
  `{"id":"gap-prompt-compact-real-retry-observation","state":"unpark-still-blocked","polarity":"unestablished","command":"node -e \"const fs=require('fs');const p='docs/analysis/prompt-compact-pilot.json';if(!fs.existsSync(p))process.exit(1);const d=JSON.parse(fs.readFileSync(p,'utf8'));process.exit(d.realRetryDriven===true?0:1)\" && echo observed","expectedOutput":"observed","exitCode":1,"output":"\n","note":"unpark check still fails (exit 1)"}`
  （第二条正是 Plan 第 2 步点名的形态：`## Unpark / 完成检查` 标题 + `- 只读命令（可直接跑）：` 泛型 bullet。改前它被判 `no-unpark-check`（note「body announces no unpark check」），改后成为第二个真实主体。）
- **AC2（反向检查，只读，任务体未改）**：`{"id":"gap-meta-rundraftcommitmentreadingpass","state":"not-evaluated","polarity":"inverted","command":"grep -q '^\\*\\*PARKED\\*\\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-parked","exitCode":0,"output":"still-parked\n\n","note":"INVERTED POLARITY — exit 0 是 still-parked，marker 移除后 exit 1: on a temp-root copy with the PARKED marker removed (grep -q '^\\*\\*PARKED\\*\\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-parked) it exited 1, so this check's exit 0 IS the still-parked state and cannot tell blocked from unblocked (⛔ not a pass · ⛔ not still-blocked — we have no verdict; the task stays PARKED)"}`
  ⇒ `state=not-evaluated`、note 同时给方向（`exit 0 是 still-parked`）与证据（`marker 移除后 exit 1` ↘ `it exited 1`）；⛔ 不是 `unpark-passed`、⛔ 不是 `unpark-still-blocked`。新增的机器可读分类 `polarity:"inverted"`（∈ {normal,inverted,unestablished}）使它不再与 `no-unpark-check` 同形；fixture 三态臂见测试 `AC2(q)`。
- **AC3（真实主体的两臂）**：选定 `gap-prompt-compact-pilot`（todo+PARKED），真实声明已通过 `task_write` 写进它的 `## Unpark` 第一条（该任务体即声明的正本）：`grep -q '^## 人的裁定' tasks/gap-prompt-compact-pilot.md && { echo ruled; } || { echo awaiting-ruling; exit 1; }`，预期输出 `ruled`。命令由**生产读取器** `readUnparkDeclaration` 从任务体取出后原样执行（`{"command":"grep -q '^## 人的裁定' …","expectedOutput":"ruled","laterProseLabel":"deprecated citation \"realRetryDriven===true\""}`），⛔ 非按字面回显：
  (i) `cwd=/data/home/yale/work/quay`（阻塞成立）⇒ stdout `awaiting-ruling`，**exit 1**；
  (ii) `cwd=` 一份副本（副本内写入 `## 人的裁定` 段，仅演示臂）⇒ stdout `ruled`，**exit 0**。
- **AC4（测试可绿且可假）**：绿 ⇒ `node --no-warnings --experimental-strip-types --test plugin/test/needs-human-parking-recheck.test.mjs` 退出 0，`ℹ tests 38 / ℹ pass 38 / ℹ fail 0`。变异臂（把 `whyPassIsNotFalsifiable(id, body, decl, timeoutMs)` 换成 `const notFalsifiable = null;`，即删掉 marker-removal 复核）⇒ 同一测试 **exit 1**、`fail 2`：
  `✖ AC2(n) — a pass must SURVIVE the PARKED marker being removed`
  `✖ AC2(q) — POLARITY is measured, never assumed (硬规则 3b: three distinct values)`
  失败断言行：`AssertionError: a check whose exit 0 IS the still-parked state must not be a verdict: {…"polarity":"normal","state":"unpark-passed"…}` 与 `actual: 'unpark-passed' / expected: 'not-evaluated'`。复原后复跑回到 38/38 全绿。
- **AC5（边界；读数取自已合并 develop 的分支尖 `HEAD=fc09e7ea7`、`develop=173d64c25`）**：① `git diff --name-only develop...HEAD` ⇒ 仅 `plugin/scripts/needs-human-parking-recheck.ts`、`plugin/test/needs-human-parking-recheck.test.mjs`（均在 Touches 内；与 fan-in 同一条检查 `anti-drift-touches-check.ts --task … --merge-target develop` 判 `2 actual file(s), all within declared Touches (5 glob(s))`，exit 0）；② `git diff --name-only develop...HEAD -- tasks/gap-meta-rundraftcommitmentreadingpass.md` ⇒ **空**；③ `git diff -U0 develop...HEAD -- goals/` ⇒ **0 行**（AC-1060 的 `criterion`/`expect` 零改动）；④ `git log --oneline --merges develop..HEAD` ⇒ **只有一条** `fc09e7ea7 Merge branch 'develop' into task/gap-ac1060-unpark-check-subject-and-polarity`（worker 收尾规定的预合并 `git merge develop`），⛔ 没有任何把 `goal/GOAL-926` 合进来的提交；`git merge-base --is-ancestor goal/GOAL-926 develop` ⇒ 非祖先（exit 1）。
- **同一入口的门（与 fan-in 一致）**：`bash scripts/test.sh --for-task gap-ac1060-unpark-check-subject-and-polarity --allow-thin` ⇒ exit 0（38 tests / 0 fail，全部 scoped 静态检查 PASS）；`registry-bare-filename-scan.ts --check` ⇒ exit 0 `PASS … none in dead set`；`import-graph-check.ts --json` ⇒ exit 0，`valueSccs=0 / typeSccs=0 / reverseEdges=0`；`worker-driver.ts --verify-run` 复跑（先在 worktree 跑真实 build 产出 dist）⇒ `{"classification":"green","mustFix":[]}`；兄弟消费者回归 `--test-name-pattern=renderHumanCallBody plugin/test/meta-driver.test.mjs` 3/3、`plugin/test/meta-parking-readings.test.mjs` 5/5 全绿。

## Dark Axis

- L_G import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0（`node --experimental-strip-types plugin/scripts/import-graph-check.ts --root <worktree> --json`，exit 0，evaluated:true / kernelChecked:true，merge develop 之后重跑）
- 该轴仍暗,理由:本条只改 needs-human-parking-recheck.ts 的声明读取与极性分类（文件内逻辑），未新增或删除任何 import 边，L_D（依赖方向）与 L_S（语义/变异面）没有本任务可采的新读数。

## Touches

- plugin/scripts/needs-human-parking-recheck.ts
- plugin/test/needs-human-parking-recheck.test.mjs
- tasks/gap-prompt-compact-pilot.md
- tasks/gap-prompt-compact-real-retry-observation.md
- tasks/gap-ac1060-unpark-check-subject-and-polarity.md

## Blocker

**2026-12-27T13:17:50.817Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: inert base advance RECOVERED — d5121766282e916065ba1baf100e92e4e65fc469 advanced over d2d259d1eb49f28103944246207a176dc9069b5e with 2 inert path(s); merged into the verified candidate f6805d64078c7f61ea7e4c39eb61525f7b0dc2b3 inside the lock ⇒ landing 80673e1ef2d633aac66e08ab67150686d6c60bb6 (code tree unchanged, advance preserved)
fan-in-ff-merge: FF FAILED — ! [rejected]            80673e1ef2d633aac66e08ab67150686d6c60bb6 -> develop (stale info); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
