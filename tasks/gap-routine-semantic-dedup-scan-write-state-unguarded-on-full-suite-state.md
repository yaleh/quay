---
id: gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state
title: "semantic-dedup-scan: Both write `.quay/full-suite-state.json`
  atomically, but runner-state-write applies a generation guard and
  red-window-triage does not, so a --partition/--recor"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
Both write `.quay/full-suite-state.json` atomically, but runner-state-write applies a generation guard and red-window-triage does not, so a --partition/--record-verdict run during a live round can clobber a newer runner's state.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797254740574` · ts `2026-12-14T13:25:40.574Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|write-state-unguarded-on-full-suite-state`
- 观测符号：`writeState`、`writeStateGuarded`
- 涉及文件：
- `plugin/scripts/red-window-triage.ts:157`
- `plugin/scripts/runner-state-write.ts:55`
- `plugin/scripts/runner-state-write.ts:51`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge — route red-window-triage through the guarded writer

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|write-state-unguarded-on-full-suite-state` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T13:25:40.574Z

## 处置（disposition：修掉，不是「已注意到」）

缺陷本体：`red-window-triage.ts` 自带一个私有 `writeState(file, state)`，直接调 `writeJsonAtomic` ——
读盘 → `applyTriage`/`recordVerdict` → 写回，中间无代数（runId）比较。于是 `--partition` /
`--record-verdict` 与一轮正在跑的 suite 并发时是 last-write-wins：写者拿的是**已被取代**的那次读，
它会把新 runner 的 `running`（或早红）状态覆盖掉，且新 runner 的终态守卫随后读到外来 runId 就静默丢写。
`runner-state-write.ts` 的 `writeStateGuarded` 本来就是为此存在（runId 代数守卫），差异只在
red-window-triage 自己另开了一个不设防的写口。

修法（requested action 的逐字落地）：
- `plugin/scripts/red-window-triage.ts` — 删掉私有 `writeState`，两条写路径统一经
  `persistTriagedState` → `writeStateGuarded`。**拒绝写不再伪装成成功**（硬规则 3b）：守卫返回 false 时
  退出码 **3**，stderr 打印两个代数（on-disk runId 与 triaged runId）并写明「NOT recorded」，
  而不是在旧文件上打一行 in-family/not-in-family 的成功输出。
- `plugin/scripts/runner-state-write.ts` — `writeState` / `writeStateGuarded` 由 `void` 改为返回
  `boolean`（true=落地，false=被代数守卫拒绝）。`full-suite-runner.ts` 的既有调用点忽略返回值，
  行为不变（已在改动中核对）。

判据实跑（本 worktree，2026-12-15 本轮**重跑**——上一轮的读数属于另一棵树，按 fan-in 判词不复用）：
- `node --test plugin/test/red-window-triage.test.mjs plugin/test/writestate-single-implementation.test.mjs`
  → `tests 17 / pass 17 / fail 0`。新增读：守卫对旧代数返回 false 且文件未被覆盖（含 fail-open 旧载体臂）、
  CLI `--partition` 保持本轮 runId、拒绝诊断点名真实 on-disk 代数、以及**位置判据**（`codeOnlyText`
  屏蔽注释后 `red-window-triage.ts` 中 `writeJsonAtomic(` 计数 = 0、`writeStateGuarded(` 存在；负臂：
  同谓词对 pre-fix 形状计 1、对仅提及该 token 的注释计 0）。
- `writestate-single-implementation.test.mjs` 的 per-entry 委托模式改为 `writeStateGuarded(`（更强，
  不是豁免）；rename/plain-write 两条读数不变，仍禁止在本文件里再造第二份原子写。
- scoped 门（driver fan-in 的同一命令）：`bash scripts/test.sh --for-task <id> --allow-thin` → **exit 0**，
  `tests 17 / pass 17 / fail 0`。合并 develop 后**首次**运行 exit 3 `PREBUILT_DIST_STALE`（develop 前进了
  `packages/quay/src/fan-in/validated-candidate.ts`，vendored bundle 落后于源码）⇒ 按提示在本 worktree 跑
  `node packages/quay/scripts/build-dist.mjs` + `node packages/quay-native/scripts/build-dist.mjs` +
  `bash plugin/scripts/sync-vendor.sh --sync-dist`（构建产物内容无 diff，`git status` 干净）后重跑为绿。
- fan-in AC 预检（suite 前 fail-fast 的**同一个**脚本）：
  `fan-in-ac-completion-gate.ts --task <id> --worktree <wt> --json` → `ok:true status:"pass" checked:4 total:4 unchecked:0`。
- 反漂移 Touches（fan-in 的同一硬闸）：`anti-drift-touches-check.ts --merge-target develop`
  → `ANTI-DRIFT OK` — 5 个实际文件全在声明的 5 条内。

硬规则 5b 扫描（同一载体、同一原则的其它适用点，实测枚举，不是抽查）：
`<root>/.quay/full-suite-state.json` 的直接原子写共 **4** 处 ——
`runner-state-write.ts:70`（守卫本体）、`suite-state-trigger.ts:1119`（`writeCrashState`，自带
「仍是在飞且 runId 相同」守卫）、`suite-state-trigger.ts:1545`（`writeSuiteState`，测试/夹具辅助）、
`mirror-full-suite-state.ts:148`（`writeMirrorState`，写本身不设防，但调用方 `shouldSkipMirrorWrite`
在「非终态=有轮在飞」时跳过写，是另一条已声明的机制）。**red-window-triage 已不在该名单上**，
其余无未设防写者。

## ADR-007 dark-axis
- L_G import-graph-check（本轮 scoped 门 run_checker，合并 develop 后的本 worktree）: valueSccs=0 typeSccs=0 reverseEdges=0（门行原文 `PASS — valueSccs=0 ≤ 0, typeSccs=0 ≤ 0, reverseEdges=0 ≤ 0`）；⚠️ archguard `detect_cycles` 对 `plugin/scripts` 恒返回 `[]`（该目录在 archguard 眼里是单个包，见 `import-graph-check.ts` 自述）⇒ compcycles=0 只能读作「未评估」，不作本轴读数
- L_D 该轴仍暗,理由:本改动只在 plugin/scripts/ 同一目录内新增一条 import 边（red-window-triage → runner-state-write），不跨 package/目录边界；仓库内已无独立 L_D 探针（git-lens 脚本集已退役），reverseEdges=0 是本轮唯一可测的跨层读数

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `write-state-unguarded-on-full-suite-state`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797254740574`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/red-window-triage.ts`
- `plugin/scripts/runner-state-write.ts`
- `plugin/test/red-window-triage.test.mjs`
- `plugin/test/writestate-single-implementation.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state.md`

## Needs-Human

**执行 2026-12-14T15:01:07.399Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：step=validated-candidate-stale: fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded c317ec7823a041b5e5e63d2cca2424ea1c2e6bb4 observed 49dbc48c7336612297bdeedde0fad038939dbd5d. The pre-landing checks verified c63f436f5310c058d970cff6d932e67465976c3f on base c317ec7823a041b5e5e63d2cca2424ea1c2e6bb4; develop is now 49dbc48c7336612297bdeedde0fad038939dbd5d. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate c63f436f5310c058d970cff6d932e67465976c3f was verified on base c317ec7823a041b5e5e63d2cca2424ea1c2e6bb4; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：0593a83e-338f-49b8-ba1c-e8b1c4b4ac40
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state-wk-prod-anchor.log

## Blocker

**2026-12-14T19:20:07.053Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: inert-base-advance recovery NOT taken — the advance since the verified base touches code the checkers read (plugin/scripts/duration-report.ts plugin/scripts/psi-failure-correlation-check.ts plugin/scripts/psi-window-join.ts plugin/scripts/relaxed-dispatch-ledger.ts plugin/scripts/scan-scope-declarations.json plugin/scripts/touches-relax-tighten.ts plugin/test/gap-routine-semantic-dedup-scan-fmtnum-sentinel-formatter-pair.test.mjs)
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded 2374a846a965165c11f5a83a5816a18e708743f3 observed ca9558089e45199722cfb9ae59580e2b37292932. The pre-landing checks verified d0e5fb789a1afcdea06e93746e76c76156518654 on base 2374a846a965165c11f5a83a5816a18e708743f3; develop is now ca9558089e45199722cfb9ae59580e2b37292932. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate d0e5fb789a1afcdea06e93746e76c76156518654 was verified on base 2374a846a965165c11f5a83a5816a18e708743f3; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：2d8490f1-f4c0-4e83-8e29-3a0a40f7a251
