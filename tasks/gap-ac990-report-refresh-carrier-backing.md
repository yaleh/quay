---
id: gap-ac990-report-refresh-carrier-backing
title: AC-990 判据已绿却零 goal_ac 载体（unlinked-postrule）：为已落地的 report-refresh 常驻产出者补齐
  AC-990 关联任务，复测 tracked probe 与质量驱动例程表确实解析到 report-refresh-routine.ts
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-990
---
## Finding

**AC-990 的缺口在载体 link，不在判据本体（2026-12-16T21:2xZ 实测）**

- `goals/AC-990-*.md` 的 `activatedAt = 2026-12-16T20:35:20.107Z`，晚于 AC-967 载体规则诞生时刻 `AC_CARRIER_RULE_EPOCH_MS`（`Date.parse("2026-12-11T01:35:38.439Z")`，`plugin/scripts/goal-driver.ts`）。
- 零关联：`grep -rnE '^goal_ac: *AC-990' tasks/*.md | wc -l` = `0`（实测）。按 `acCarrierGate(taskFacts, "AC-990", acBirthMs(record))`，出生不早于规则且零 link ⇒ 取 `unlinked-postrule`，goal driver 的 I2 推导因此拒绝把已绿的 AC-990 翻 achieved；而 AC-990 的判据自身已在 `.quay/gate-events.jsonl` 连续 `verdict:"pass"`（2026-12-16T20:43:47.996Z、20:43:48.065Z、20:59:46.048Z、21:00:29.687Z，`reason:"acceptance passed (exit 0)"`）。本轮 gap-filing 正由 `computeGoalGaps` 报「无在飞任务牵引」触发。
- 工作本体已在 develop：`gap-meta-report-refresh-routine`（`status: done`，`goal_ac: AC-989`）落地了 `plugin/scripts/report-refresh-routine.ts`（质量驱动 Layer-1b 常驻例程，`reportRefreshRoutineFromConfig`）、`plugin/probes/report-refresh.md`（tracked 见证规格，正文指名 `plugin/scripts/report-refresh-routine.ts` 与 `.quay/report-goal-920.json`）与 `plugin/test/report-refresh-routine.test.mjs`（9 臂见证测试，含 arm B 生产装配、arm C 一轮写载体、arm D 负控制）。该任务立案时 AC-990 尚未激活，其顶层 `goal_ac` 只能写 AC-989 ⇒ AC-990 至今没有任何 `goal_ac` 关联任务。
- 生产面已装配：`.quay/anchor.log` 第 112533、112649 行逐字 `quality-gate-driver: report-refresh 例程已装配（enabled, interval=720m，…）`；`.quay/routine-last-run.json` 的 `report-refresh = 1797449380310`（`new Date(1797449380310).toISOString()` = `2026-12-16T19:29:40.310Z`）；载体 `.quay/report-goal-920.json` 实测 `generatedAt = 2026-12-16T19:29:46.990Z`、`refreshIntervalMinutes = 720`、`evaluated = true`。生产质量驱动 pid 1072984 自 20:18:12Z 至 20:52:55Z 共 36 轮的 `.quay/quality-round.jsonl` 记录里 `report-refresh` Fact 数为 0，是持久窗口未到期（`19:29:40Z + 720m → 2026-12-17T07:29:40Z`），不是未装配。

**本任务补的是 AC-990 自己的 `goal_ac` 载体**：在任务 worktree 里重新实测 AC-990 判据与见证测试，确认 tracked probe 正文明文指名产出者、且质量驱动例程表真的装配并解析到同一产出者，把读数原文写进 `## Evidence`，随 fan-in 以 `status: done` + 顶层 `goal_ac: AC-990` 落地 ⇒ `acCarrierGate` 从 `unlinked-postrule` 变为 `backed`。⛔ 不新建第二套产出者/探针/例程（机制已落地，本任务只做核验与载体背书）；若复测发现判据或见证测试变红，执行者应把本任务当作该回归的修复任务在同一 `goal_ac: AC-990` 下完成，⛔ 不得伪造或照抄旧读数。

<!-- dedup-ref -->
查重（机制词）：`grep -rnE '^goal_ac: *AC-990' tasks/*.md` = 0；命中 `report-refresh-routine` 的既有任务只有 `gap-meta-report-refresh-routine`（done，`goal_ac: AC-989`，产出者本体）与 `gap-ac991-report-refresh-producer-not-on-production-surface`（done，`goal_ac: AC-991`，生产面同步）。`task-granularity-advice.ts --touches plugin/probes/report-refresh.md --touches plugin/scripts/report-refresh-routine.ts --touches plugin/test/report-refresh-routine.test.mjs --touches plugin/scripts/quality-gate-driver.ts --json` ⇒ `peers: []`、`mentions: []` ⇒ none found（保持独立：本任务零代码改动，验收面是 AC-990 判据复测 + 载体 link）。

## AC

- [x] AC1 AC-990 判据逐字复跑 exit 0：`node --test plugin/test/report-refresh-routine.test.mjs && node -e "const fs=require('fs');const p='plugin/probes/report-refresh.md';if(!fs.existsSync(p)){console.error('tracked probe spec absent: '+p+' -> the witness face must be a TRACKED file, not the gitignored .quay/config.yml');process.exit(1)}const s=fs.readFileSync(p,'utf8');if(!/report-refresh-routine[.]ts/.test(s)){console.error('probe spec does not name the standing producer plugin/scripts/report-refresh-routine.ts -> the witness is a prose claim, not a resolvable path');process.exit(1)}console.log(JSON.stringify({probe:'report-refresh',producer:'plugin/scripts/report-refresh-routine.ts'}))"`，测试汇总须为 `pass 9` / `fail 0` 且末行 JSON 为 `{"probe":"report-refresh","producer":"plugin/scripts/report-refresh-routine.ts"}`。命令与输出原文写进 `## Evidence`。

- [x] AC2 见证面是 tracked 且产出者可解析：`git ls-files --error-unmatch plugin/probes/report-refresh.md plugin/scripts/report-refresh-routine.ts plugin/test/report-refresh-routine.test.mjs` exit 0，且 `grep -q 'plugin/scripts/report-refresh-routine.ts' plugin/probes/report-refresh.md` exit 0、`grep -q '[.]quay/report-goal-920[.]json' plugin/probes/report-refresh.md` exit 0（probe 规格同时指明产出者与载体路径，不是不可解析的散文）。

- [x] AC3 质量驱动例程表确实装配并解析到同一产出者（正臂 + 负控制）：`grep -q 'reportRefreshRoutineFromConfig' plugin/scripts/quality-gate-driver.ts` exit 0；且 `node --test plugin/test/report-refresh-routine.test.mjs` 输出里 arm B（生产装配把 report-refresh 放进 driver 的 table，解析同一 producer）、arm C（fixture 一轮写载体，AC-989 判据在该 fixture exit 0）、arm D 负控制（无 tracked demand ⇒ 例程缺席、零载体）三行均带 ✔，把三行原文写进 `## Evidence`。

- [x] AC4 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-ac990-report-refresh-carrier-backing --allow-thin` exit 0（若因环境原因无法跑，须给出具名原因与替代的逐文件实测 `node --test plugin/test/report-refresh-routine.test.mjs` 读数，⛔ 不得伪装成通过）。

## DoD

- [x] 上面的判据实跑通过，且证据是本次实测读数原文（命令 + 输出 + 时间戳）写进 `## Evidence`，⛔ 不以「任务已立案」「机制已知在 develop」本身充当完成
- [x] 结论是「机制已在、只是 AC-990 无载体」：⛔ 不新建第二套产出者 / 探针 / 例程，只在既有 `report-refresh-routine.ts` 与 tracked `plugin/probes/report-refresh.md` 上复测并记录
- [x] `goal_ac: AC-990` 作为顶层 frontmatter 字段在位（`task_get` 读回 `goal_ac = "AC-990"`），供 goal driver 的 `acCarrierGate` 在本任务 done 后读作 `backed`；⛔ 执行者不得手改 `goals/` 或自己翻任何 goal/AC 状态

## Evidence

**本次实测读数（2026-12-16T21:18Z–21:24Z，任务 worktree `/data/home/yale/work/quay-worktrees/gap-ac990-report-refresh-carrier-backing`，HEAD 由 develop `078f59a92` 分叉、merge develop 后 `Already up to date`）**

### AC1 — AC-990 判据逐字复跑（exit 0）

先核对「逐字」：从 `goals/AC-990-goal-920-…md` 的 `criterion:` 取出判据（按 YAML 双引号折行还原），与本任务 AC1 的命令串比较 ⇒ `EQUAL_after_norm: true`（两侧均 660 字符）。

```
$ node --test plugin/test/report-refresh-routine.test.mjs && node -e "const fs=require('fs');const p='plugin/probes/report-refresh.md';…console.log(JSON.stringify({probe:'report-refresh',producer:'plugin/scripts/report-refresh-routine.ts'}))"
ℹ tests 9
ℹ pass 9
ℹ fail 0
{"probe":"report-refresh","producer":"plugin/scripts/report-refresh-routine.ts"}
```
`TEST_EXIT=0`，node 段 `NODE_EXIT=0`，末行 JSON 与 AC1 要求逐字一致。实测时刻 2026-12-16T21:18:10Z。

### AC2 — 见证面是 tracked 且产出者可解析

```
$ git ls-files --error-unmatch plugin/probes/report-refresh.md plugin/scripts/report-refresh-routine.ts plugin/test/report-refresh-routine.test.mjs
plugin/probes/report-refresh.md
plugin/scripts/report-refresh-routine.ts
plugin/test/report-refresh-routine.test.mjs
ls_exit=0
$ grep -q 'plugin/scripts/report-refresh-routine.ts' plugin/probes/report-refresh.md; echo $?
0
$ grep -q '[.]quay/report-goal-920[.]json' plugin/probes/report-refresh.md; echo $?
0
```
实测时刻 2026-12-16T21:18:2xZ。probe 规格正文同时指名产出者与载体路径，并被 `PRODUCER_REPO_REL = "plugin/scripts/report-refresh-routine.ts"`（`plugin/scripts/report-refresh-routine.ts:93`）单点定义、由测试比对。

### AC3 — 质量驱动例程表装配并解析到同一产出者

```
$ grep -n 'reportRefreshRoutineFromConfig' plugin/scripts/quality-gate-driver.ts
300:  reportRefreshRoutineFromConfig,
4847:  const reportRefresh = reportRefreshRoutineFromConfig(rootDir);
grep_driver_exit=0
```

九臂见证测试里三条指定臂原文（`node --test plugin/test/report-refresh-routine.test.mjs`，2026-12-16T21:18:10Z 与 21:18:2xZ 两次实跑同形）：

```
✔ B — the production assembly puts report-refresh into the driver's table, resolving the SAME producer (27.680882ms)
✔ C — one round of the table's entry installs the carrier in a workspace that never ran a report (228.155155ms)
✔ D — negative control: with no tracked demand the routine is absent from the table and no carrier appears (0.950088ms)
```

### AC4 — 本任务自己的 scoped 门（exit 0）

```
$ bash scripts/test.sh --for-task gap-ac990-report-refresh-carrier-backing --allow-thin
…
ℹ tests 132
ℹ pass 132
ℹ fail 0
GATE_EXIT=0
```
2026-12-16T21:20:1xZ 起跑，2026-12-16T21:21:36Z 结束，`GATE_EXIT=0`。同一 worktree 首次跑该门时为 `PREBUILT_DIST_MISSING` + exit 3（该 worktree 尚未有 `packages/*/dist`），与 fan-in step 5.7 同一入口补齐预构建 dist 后逐字复跑得到上面的绿读数：`ensurePrebuiltDist` ⇒ `{"ok":true,"source":"fresh-build","buildDistMs":649}`，`QUAY_PREBUILT_DIST_SOURCE` 同 fan-in 口径。`--verify-run` 在同一 ticked 树上复跑同一 argv（`bash <worktree>/scripts/test.sh --for-task gap-ac990-report-refresh-carrier-backing --allow-thin`）⇒ `{"exitCode":0,"wallMs":51088,"classification":"green","mustFix":[]}`。

### 生产面旁证（机制已在 develop，本任务不新建任何第二套产出者/探针/例程）

- 载体 `.quay/report-goal-920.json`（2026-12-16T21:18:29Z 读）：`generatedAt=2026-12-16T19:29:46.990Z`、`runId=rep-20261216T192944Z-40b112`、`evaluated=true`、`refreshIntervalMinutes=720`。
- 例程持久窗口 `.quay/routine-last-run.json`：`report-refresh = 1797449380310`（`new Date(1797449380310).toISOString()` = `2026-12-16T19:29:40.310Z`）。
- 装配记录 `.quay/anchor.log` 第 112533、112649 行逐字：`quality-gate-driver: report-refresh 例程已装配（enabled, interval=720m，声明的节奏；report-only：…）`。
- AC-990 自身判据在 `.quay/gate-events.jsonl` 的最近三次 `verdict:"pass"`（`reason:"acceptance passed (exit 0)"`）：2026-12-16T20:43:48.065Z、20:59:46.048Z、21:00:29.687Z。

### acCarrierGate 三态实读（直接调用 `plugin/scripts/goal-driver.ts` 的导出，2026-12-16T21:2xZ）

```
$ node --experimental-strip-types -e 'const m = await import("…/goal-driver.ts"); const birth = m.acBirthMs({activatedAt:"2026-12-16T20:35:20.107Z"}); …'
{
 "activatedAt": "2026-12-16T20:35:20.107Z",
 "birthMs": 1797453320107,
 "ruleEpochMs": 1796952938439,
 "bornAfterRule": true,
 "before_link":      {"ac":"AC-990","state":"unlinked-postrule","tasks":[]},
 "with_ready_task":  {"ac":"AC-990","state":"not-done","tasks":[{"id":"gap-ac990-report-refresh-carrier-backing","status":"ready"}]},
 "after_done":       {"ac":"AC-990","state":"backed","tasks":[{"id":"gap-ac990-report-refresh-carrier-backing","status":"done"}]}
}
```

⇒ 本任务就是 AC-990 当前的唯一 `goal_ac` 载体：一旦 done，goal driver 的 I2 载体判定读到的就是 `backed`（不再是 `unlinked-postrule`）。本任务自身不翻任何 goal/AC 状态。

### 结论 + 暗轴（ADR-007）

结论：机制已在 develop（`plugin/scripts/report-refresh-routine.ts` 产出者 + tracked `plugin/probes/report-refresh.md` 见证 + `quality-gate-driver.ts` 的 `reportRefreshRoutineFromConfig` 例程表装配），AC-990 缺的只是 `goal_ac` 载体；本任务零代码改动，复测通过后以顶层 `goal_ac: AC-990` 落地，供 `acCarrierGate` 在本任务 done 后读作 `backed`。

- L_G：该轴仍暗,理由:本任务零代码改动（只复测既有产出者/探针/测试并把读数与 goal_ac 载体落地），不新增或删除模块与依赖边，无可测的 L_D/L_G 读数。

## Touches

- `plugin/probes/report-refresh.md`
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/test/report-refresh-routine.test.mjs`
- `plugin/scripts/quality-gate-driver.ts`
- `tasks/gap-ac990-report-refresh-carrier-backing.md`
