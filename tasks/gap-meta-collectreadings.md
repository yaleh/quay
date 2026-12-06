---
id: gap-meta-collectreadings
title: meta-driver 的读数看不见它自己写下的 draft 升级记录：collectReadings 只投影
  status==='active'，22 轮重复推荐因此无法变成可测的停摆
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`collectReadings` (plugin/scripts/meta-driver.ts:1570) filters goals to `status === "active"`, so the draft GOAL that the decisions carrier writes as its escalation target is invisible to every subsequent round: the loop can only re-emit the same per-AC recommendation (22 consecutive identical ones) and can never measure how long its own escalation has been unadjudicated, nor tell 'escalated, pending' from 'never escalated'.

本轮读数（divergences.AC-936.repeatCount）= `22`，采于 2026-12-04T18:24:52Z，由 meta-driver 机械采集。
⚠️ 机制词 `collectReadings` 命中【已完成】任务：gap-ac940-exit-condition-contradiction.md[done]、gap-goal-gate-timestamp-commit-flood.md[done]、gap-meta-driver-no-steering-channel-focus-unreachable.md[done]、gap-meta-readings-no-timeseries-derivation.md[done]、gap-meta-readingsdigestpartsforparking.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [x] `node --experimental-strip-types --input-type=module -e "import { collectReadings, listGoalRecords } from './plugin/scripts/meta-driver.ts'; const all = await listGoalRecords(process.cwd()); const expected = all.filter((r) => String(r.id ?? '').startsWith('GOAL-') && String(r.status ?? '') === 'draft').map((r) => String(r.id)).sort(); if (expected.length === 0) { console.error('no draft goal in the production workspace — the reading would be vacuous, not passed'); process.exit(2); } const r = await collectReadings(process.cwd(), null); const d = r.draftGoals; if (!Array.isArray(d)) { console.error('readings carry no draftGoals dimension (absent is not empty)'); process.exit(1); } const got = d.map((g) => String(g?.id ?? '')).sort(); if (JSON.stringify(got) !== JSON.stringify(expected)) { console.error('draftGoals disagrees with the production goal store: ' + JSON.stringify({ expected, got })); process.exit(1); } const bad = d.filter((g) => typeof g.ageDays !== 'number' || !(g.ageDays >= 0) || g.status !== 'draft'); if (bad.length) { console.error('malformed draft-goal rows: ' + JSON.stringify(bad)); process.exit(1); } console.log(JSON.stringify({ drafts: d.length, sample: d[0] }));"` ⇒ The round readings carry a `draftGoals` dimension whose id set equals, one-for-one, the goal store's `status: draft` GOAL records, each row carrying a numeric `ageDays`; dropping, fabricating or age-less rows turn it red, and an empty production draft set reports not-evaluated (exit 2) instead of passing vacuously. The per-round age must NOT enter `readingsDigest` (only the draft id set may), or the change-detection gate goes permanently unequal.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/probes/meta-driver.md`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-collectreadings.md`

## Evidence（执行轮，2026-12-06，worktree `/home/yale/work/quay-worktrees/gap-meta-collectreadings`，commit `5dca2396e`）

**结论：已有机制在管、只是失败的半边。** 修的是 `collectReadings` 本身（同一批 `listGoalRecords` 记录里筛 draft 人群，⛔ 第二次 store 读、⛔ 新 store、⛔ 新载体），不是并行机制。前五个 done 任务点名 `collectReadings` 但各自只补一个**别的**维度（supersedes 字段 / 跨轮派生 / 摘要缺键 / focus 通道），draft 人群从未进入读数——本任务的 Finding 前提成立。

- **AC 判据实跑（worktree cwd，2026-12-06）**：exit 0，输出 `{"drafts":2,"sample":{"id":"GOAL-915","status":"draft","ageDays":29.724791921296298,"ageBasis":"git-first-add",…}}`。两条 draft（GOAL-915/GOAL-916）与 store 里 `status: draft` 的 GOAL 集一一相等 ⇒ 非空跑（空集会是 exit 2，而不是绿）。
- **负控制①（人群判据能取假）**：把 `selectDraftGoals` 的谓词改成 `status === "active"` ⇒ 判据 exit 1 并点名差异：`draftGoals disagrees: {"expected":["GOAL-915","GOAL-916"],"got":["GOAL-914"]}`（恢复后 sha256 `05904b2c…` 逐字节一致）。
- **负控制②（age 判据能取假）**：把行构造改成 `ageDays: null` ⇒ 判据 exit 1：`malformed draft-goal rows: [{…,"ageDays":null,…}]`（恢复后同上校验）。
- **age 的来源（不是 mtime）**：`readGoalFirstAddSecs` 取 `git log --diff-filter=A --format=%ct -- goals/`（一次调用，实测 0.18 s / 807 行），按 `goals/(GOAL-\d+)` 取首次加入提交；⛔ 不用 `updatedAt`/mtime —— goal-store I3 明文「mtime 是被测对象产出的量，不是测量」（硬规则 4b），且实测一次 checkout 把 53 个 `goals/*.md` 的 mtime 全部重置到同一秒（本 worktree 全部为 `Dec 6 22:40`）⇒ 用 mtime 会把 29 天的等待读成 0。退路 `file-mtime` 只在 git 答不出该条时使用，且 `ageBasis` 与 `git-first-add` 分形；两路都量不到 ⇒ `ageDays:null` + `unmeasured`（⛔ 不报 0）。
- **摘要（gap-meta-readingsdigestpartsforparking 的同一条纪律）**：`readingsDigestPartsForDraftGoals` 只取 `draft:<id>` 集；`ageDays` 不进摘要（它每天都变 ⇒ 变化检测闸恒不相等）。缺席 ⇒ `draft:not-evaluated`，空 ⇒ `draft:none`（硬规则 3b 三态，两个 token 不同形；GOAL id 取值域撞不上这两个 token）。
- **单测**：`node --test plugin/test/meta-driver.test.mjs` ⇒ 201 pass / 0 fail（新增 10 条：draft 人群正/负臂、git 与 mtime 两条 age 支路、未测量态、时钟回拨截断、真 git 仓库的首次加入提交（两次提交时刻不同，防「取最后一次改动」冒充）、非 git 目录 ⇒ null、`goalFileMtimeMs` 命名识别、摘要三态与「只有 age 变 ⇒ 摘要不变」）。
- **probe 规格**：`plugin/probes/meta-driver.md` 新增 `- \`draftGoals\`` 声明块（释义 + 三态 ageBasis + 处置口径：不得重复提同一决策、不得自行激活、空集不得报「升级未决」）；`UNDECLARED_READINGS_KEYS` 收录 `draftGoals`，于是 AC1（每个顶层键都被具名）与 AC2（声明块密度 ≥200 非空白字符 + 落到输出通道）对它一并成立，且负控对它有真材料。
- **轮记录**：`runMetaRoundInner` 的 `base` 携带 `draftGoals`（同 `metaRecords`/`parking` 的实测教训：只在 collectReadings 里返回而不落记录，「这个入口有没有被消费」在生产载体上不可见）；age 进记录、⛔ 不进 digest。

### ADR-007 暗轴记录

- L_D archguard: directoryCycles=0 entitySccCount=0 (scope `scripts` 4747cc54 + `plugin` eb75beb1，`.archguard/query` 产物 generatedAt=2026-12-05T15:53:32Z；本变更**未新增任何 import 边**——复用既有 `spawnSync`/`fs`/`path`，故两 scope 的环读数不变)
- L_G：该轴仍暗,理由:本任务是读数面的单文件增维（没有拆分/合并抽象，也没有可比的重复实现判决对象）；定义重复判定的正本 `archguard_detect_duplicates` 未被本变更触发，凭一次未复算的读数下结论等于把「没测」当「干净」。
