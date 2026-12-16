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

- [ ] AC1 AC-990 判据逐字复跑 exit 0：`node --test plugin/test/report-refresh-routine.test.mjs && node -e "const fs=require('fs');const p='plugin/probes/report-refresh.md';if(!fs.existsSync(p)){console.error('tracked probe spec absent: '+p+' -> the witness face must be a TRACKED file, not the gitignored .quay/config.yml');process.exit(1)}const s=fs.readFileSync(p,'utf8');if(!/report-refresh-routine[.]ts/.test(s)){console.error('probe spec does not name the standing producer plugin/scripts/report-refresh-routine.ts -> the witness is a prose claim, not a resolvable path');process.exit(1)}console.log(JSON.stringify({probe:'report-refresh',producer:'plugin/scripts/report-refresh-routine.ts'}))"`，测试汇总须为 `pass 9` / `fail 0` 且末行 JSON 为 `{"probe":"report-refresh","producer":"plugin/scripts/report-refresh-routine.ts"}`。命令与输出原文写进 `## Evidence`。

- [ ] AC2 见证面是 tracked 且产出者可解析：`git ls-files --error-unmatch plugin/probes/report-refresh.md plugin/scripts/report-refresh-routine.ts plugin/test/report-refresh-routine.test.mjs` exit 0，且 `grep -q 'plugin/scripts/report-refresh-routine.ts' plugin/probes/report-refresh.md` exit 0、`grep -q '[.]quay/report-goal-920[.]json' plugin/probes/report-refresh.md` exit 0（probe 规格同时指明产出者与载体路径，不是不可解析的散文）。

- [ ] AC3 质量驱动例程表确实装配并解析到同一产出者（正臂 + 负控制）：`grep -q 'reportRefreshRoutineFromConfig' plugin/scripts/quality-gate-driver.ts` exit 0；且 `node --test plugin/test/report-refresh-routine.test.mjs` 输出里 arm B（生产装配把 report-refresh 放进 driver 的 table，解析同一 producer）、arm C（fixture 一轮写载体，AC-989 判据在该 fixture exit 0）、arm D 负控制（无 tracked demand ⇒ 例程缺席、零载体）三行均带 ✔，把三行原文写进 `## Evidence`。

- [ ] AC4 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-ac990-report-refresh-carrier-backing --allow-thin` exit 0（若因环境原因无法跑，须给出具名原因与替代的逐文件实测 `node --test plugin/test/report-refresh-routine.test.mjs` 读数，⛔ 不得伪装成通过）。

## DoD

- [ ] 上面的判据实跑通过，且证据是本次实测读数原文（命令 + 输出 + 时间戳）写进 `## Evidence`，⛔ 不以「任务已立案」「机制已知在 develop」本身充当完成
- [ ] 结论是「机制已在、只是 AC-990 无载体」：⛔ 不新建第二套产出者 / 探针 / 例程，只在既有 `report-refresh-routine.ts` 与 tracked `plugin/probes/report-refresh.md` 上复测并记录
- [ ] `goal_ac: AC-990` 作为顶层 frontmatter 字段在位（`task_get` 读回 `goal_ac = "AC-990"`），供 goal driver 的 `acCarrierGate` 在本任务 done 后读作 `backed`；⛔ 执行者不得手改 `goals/` 或自己翻任何 goal/AC 状态

## Touches

- `plugin/probes/report-refresh.md`
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/test/report-refresh-routine.test.mjs`
- `plugin/scripts/quality-gate-driver.ts`
- `tasks/gap-ac990-report-refresh-carrier-backing.md`
