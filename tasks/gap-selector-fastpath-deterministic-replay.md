---
id: gap-selector-fastpath-deterministic-replay
title: P0 SELECTOR-FASTPATH：单候选/确定性 override 快路、正确 repo root 与 replay
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/driver-runtime-s12.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
goal_ac: AC-959
---
## Proposal

在不改变多候选语义选择的前提下，为单候选和确定性 override 建立零 LLM 快路；selector 的读写根必须是 provider 解析出的真实 repo root，并用 72h 候选集做 before/after replay。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->历史 gap-ac129-driver-resident-autonomous-selection 已完成 resident selector 基础能力；本任务只处理可机械决定的 fast path、root 身份和 replay，无相同 open task。两个 meta-call task 虽声明 driver-runtime.ts，但它们是人工裁定载体，不是实现 peer。

粒度决定：保持独立，因为它有自己的确定性判据与 LLM-call 负控；与 EVENT-DISPATCH 共享中心文件时由 Touches 调度串行。

## Plan

1. 定义 fast-path eligibility：过滤后恰一候选，或 override 在候选集中唯一且全部结构判据通过。
2. 从 provider/root 解析面传递 canonical root，禁止 selector 在 nested cwd 上回退到 process.cwd。
3. 对 frozen 72h 候选/override 序列 replay，比较选中任务、LLM 调用数、延迟与后续落地结果。

## Artifacts and controls

- docs/analysis/selector-fastpath-replay.json：输入指纹、逐决策 before/after、节省调用与错选数。
- 负控：多候选无确定性 override 必须继续走原 selector；错误 root 注入必须失败关闭。

## AC

- [x] `node --test plugin/test/driver-runtime-s12.test.mjs` exit 0，并含 single-candidate、deterministic-override、ambiguous、wrong-root 四臂。
  - 实测：9/9 pass（四臂 + AC4 三根臂 + replay + artifact + 真常驻派发环集成臂）。四臂的「0 次 LLM 调用」用**会写标记文件的 selector 命令**做直接量：标记文件不存在 = 真的没 spawn。
- [x] frozen 72h replay 对所有 fast-path eligible 决策 selectedTask 与旧 selector 成功结果一致率 100%；不一致任一例则不启用。
  - 实测（docs/analysis/selector-fastpath-replay.json）：窗口 UTC `2026-12-08T00:25:35.662Z` → `2026-12-11T00:25:35.662Z`（逐字；round 载体只覆盖其中 42.3h，已在 artifact 的 `carrier_coverage` 明写）；eligible=11，agreements=11，mismatches=0，agreement_rate=1.0。旧选择按 `dispatched_at`（时间）配对，⛔ 不按 task 配对；s12 里有把旧选择换成不同任务的负控 ⇒ mismatches=1 / rate=0，证明判据可失败。
- [x] eligible 决策的 selector LLM calls 降为 0；非 eligible 的调用路径、超时和 fail-closed 语义逐字保持。
  - eligible：single-candidate 与 deterministic-override 两臂都断言 selector 标记文件不存在（0 spawn）；真常驻环集成臂的 `selector-picked` 事件理由 = `fast-path/single-candidate: …`。
  - 非 eligible：ambiguous 臂断言 selector **真的** spawn 并产出选择；`driver-runtime-s01` 5/5、`worker-driver-resident-s01` 10/10 全绿（no-valid-pick / infra-failure / 超时语义未改）。快路默认关闭（`QUAY_SELECTOR_FASTPATH` 未设 ⇒ off），配置了 `--selector-cmd` 时也不启用。
- [x] root 断言同时覆盖主检出、nested cwd、task worktree；三者均解析到任务 provider 所属根，错误根 fixture exit 非 0。
  - 实测（s12「AC4 root」臂，自造 git 夹具）：`root=主检出` → source=explicit；`startDir=<主检出>/plugin/scripts` → source=walk-up；`root=<task worktree>`（带 worktree-include 的 `.quay/config.yml` 副本）→ source=worktree-to-main；三者 realpath 相同 = provider 根。
  - 错误根：`resolveSelectorRoot` 返回独立三态 `no-root` / `root-not-found` / `not-a-workspace-root`；`runSelectorWorker` 在快路开启时 fail-closed（`failure.cause=infra-failure`，不 spawn），错误根 fixture 进程 exit=2（⛔ 不是任意非零）。
- [x] 若行为变更启用，匹配复杂度 tasks/h 达统一 +10%/95% CI 门槛且四项 guardrail 不恶化；否则落 maintain artifact。
  - 结论 **maintain**（artifact `throughput.decision`）：生产默认未切换（`production_default_switched=false`，`fastpath_enabled_by_default=false`）。replay 也给出了上界读数：真实决策里只有 11/52 = 21.2% 是 eligible，因此即使全部命中，selector 调用也只减少约五分之一；selector 自身墙钟无载体（`worker-outcome.jsonl` 只有 `dispatched_at` 与 worker 墙钟），成本结构未知 ⇒ 按硬规则 4 不设 tasks/h 点估计与 CI，四项 guardrail 全部 `not-evaluated`。

## DoD

快路在真实 frozen decision stream 上实际选择任务并生成 dispatch 等价读数；不是只新增分支单测。生产默认只在 replay 与统一吞吐门槛都通过时切换。

实测：`replaySelectorFastPath()` 在真实 `worker-round.jsonl` × `worker-outcome.jsonl` 上重放 52 个派发决策，其中 11 个可**结构证明**为单候选（`pool===1` ∧ 该轮唯一新派发），逐条产出 before（旧 selector 的 task + `selector_reason`）/ after（快路 pick）/ agreement；另有真常驻 worker-driver 集成臂：唯一 ready 候选 + `QUAY_SELECTOR_FASTPATH=1` ⇒ worker 真被 spawn（worker 自己写的标记文件），`selector-picked` 事件理由来自快路，selector 侧未注入任何命令（快路失效时默认 selector 只会 fail-closed，不会派发）。⛔ 未切换生产默认。

## ADR-007 dark axis

- L_D import-edges: added=0 removed=0 — 快路复用的是 driver-runtime.ts 已经 import 的 `readControlState` / `writeControlState` / `mainCheckoutRoot`；`git diff develop...HEAD -- plugin/scripts/driver-runtime.ts | grep -cE '^[+-](import |\} from )'` = 0。续轮修静态检查时 repo-root.ts 的改动也不增删 import（该文件零 import 变化）。
- L_G archguard: not-evaluated（本次未对 worktree 跑 archguard_analyze）；模块体量代理 driver-runtime.ts lines=5607 delta=+386 vs develop（该模块本已有一条 god-module finding）。该轴仍暗,理由:没有对本次 diff 跑 archguard_analyze，而仓内 L_G fallback 探针因 sibling 依赖迁走报 ERR_MODULE_NOT_FOUND，所以只记录可复算的模块体量代理，不冒充结构读数。

## Touches

- plugin/scripts/driver-runtime.ts
- plugin/scripts/repo-root.ts（strict provider-root 形状模式：布局知识正本收敛于此，driver 层只调共享访问器）
- plugin/test/driver-runtime-s12.test.mjs
- docs/analysis/selector-fastpath-replay.json (new)
- tasks/gap-selector-fastpath-deterministic-replay.md

## Evidence

**2026-12-11 续轮修静态检查（上一轮 exited-not-landed 的真因）**

- 真因：`kernel-sibling-resolution-check` exit=1，唯一命中 `[driver-root-anchor] plugin/scripts/driver-runtime.ts:3060 fs.existsSync(path.join(dir, "plugin"))` —— 快路在 driver-scope 文件里重拼了 workspace 形状，正是该规则禁的「布局知识散成两处」。
- 修法：形状判据与向上走查收敛到 `repo-root.ts`（新增 `{strict:true}` 模式：只认 provider-root 两形 `.quay/config.yml` / bundle，miss=`""`，⛔ 不落裸 `.git`、不 spawn git、不回退 `process.cwd()`）；`driver-runtime.ts` 的 `isWorkspaceRootShape`/`walkToWorkspaceRoot` 变成对共享访问器的两行封装。⛔ 未改检查器、未加白名单/豁免。
- 实测：checker `PASS — 554 kernel file(s) scanned, 0 naive kernel resource resolution(s)`；`driver-runtime-s12.test.mjs` 9/9；`kernel-sibling-resolution-check.test.mjs` 27/27 + mutation case exit 0；`repo-root{,-unification,-derivation-check}.test.mjs` 20/20。

## Blocker

**2026-12-11T00:41:23.299Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (683/683 files) — static gate failed closed on kernel-sibling-resolution-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-selector-fastpath-deterministic-replay~wk-prod-anchor~1796949505458-971e6c.log
- run_id：wk-prod-anchor
- session_id：fc43e721-c0d4-4c18-8df1-e00c0b7a49ae
