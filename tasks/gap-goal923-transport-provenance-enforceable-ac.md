---
id: gap-goal923-transport-provenance-enforceable-ac
title: GOAL-923 的 report/round 载体必须带 provenance 与 transport，并让错 role
  fail-closed（替代已 supersede 的 AC-1022 提案）
status: ready
labels:
  - gap
  - delivery
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-923
  actorKind: mcp
goal_ac: AC-1045
---
**type:** proposal

## Proposal

GOAL-923 的退出条件②（transport）与⑥（自动化测试不调用真实模型 / 错 role）仍无在域 AC 覆盖。今天复读：8 条在域 AC（AC-1013..AC-1019、AC-1024，均 achieved）中 `真实模型` / `错 role` / `servedModel` 命中 0，`transport` 只在 AC-1019（warmup）；生产 role 已修为 `report-synthesizer` / `semantic-extractor`（run `rep-20261221T150526Z-9937f0`），但 `run.json` 无顶层 `provenance` 块、`ModelCallRecord` 无 `transport`。本任务把这条缺口落成一条可判 AC 并实现单一写入点。旧提案 `gap-goal923-exit-conditions-2-6-transport-and-containment-uncovered` 已 supersede：其候选 id AC-1022 已被 GOAL-918 占用，且在域 AC 数与 role 常量已过期；其 §四 criterion 仍可作底稿。

## AC

- [x] AC1｜**新 AC 已在 goal store 且可执行**：id = AC-1045（写入前复核仍空闲；若已被占用，停在 needs-human 并报告，不得静默改号），criterion 以旧提案 §四 为底稿、把 role 期望改为 `report-synthesizer` / `semantic-extractor`；`quay goal show AC-1045 --json` 读回 criterion 并在当前树执行 ⇒ exit 0；`expect` 逐字覆盖 transport / 真实模型 / 错 role。
- [x] AC2｜**provenance 单一写入点**：round manifest 与 report run manifest 顶层都有 `provenance{job,role,declaredModel,transport}`；四字段齐全，`transport ∈ {claude-code,injected,replay,unknown}`，`unknown` 带具名 reason；贴两份真实载体的字段原文与写入点 `file:line`。
- [x] AC3｜**负臂可打红**：把 role 改成 `task-worker`（或 job/role 错配）⇒ criterion exit 1，stderr 含具名 `错 role` 读数；注入 seam 下真实 launcher 调用数 = 0，故意 spawn 的负控制 = 1。
- [x] AC4｜**生产读数**：一次真实 Claude Code report run 的 `run.json` 出现 `transport:"claude-code"` 且 `phase=succeeded`；贴 runId 与字段原文。⛔ 不以 deterministic 报告凑绿。
- [x] AC5｜**未越界**：未改 GOAL-923 退出条件文本、未改其它 AC 的 criterion/expect/status；`git diff --name-only develop...HEAD` 只含本任务 `## Touches` 列出的路径。

## DoD

真实落地 = goal store 里存在 AC-1045，且生产 JSON 载体真的带 `provenance{job,role,declaredModel,transport}`、错 role 可被打红、一次真实调用的 `transport=claude-code` 可复核。文件存在 / 测试绿 / 任务体里写了一段建议都不算。

## Touches

- tasks/gap-goal923-transport-provenance-enforceable-ac.md
- goals/AC-1045-goal-923-的-run-载体必须如实记录-provenance-transport-使真实-claude-code.md (new)
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-model-call.ts
- plugin/scripts/task-semantic-manifest.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/report-model-host.ts
- packages/quay/src/core/profile-roles.ts
- packages/quay/src/report/report-service.ts
- plugin/test/semantic-report-plane-containment.test.mjs (new)

## Blocker

**2026-12-23T01:17:56.458Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor

## Evidence

### AC1 — AC-1045 在 goal store 且可执行
- `node --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1045 --json` 读回：`id=AC-1045`、`status=active`、`kind=criterion`、`goal=GOAL-923`、`phase=pre-merge`；criterion 是一段 shell 命令（`node -e "…"`），`expect` 逐字覆盖 transport / 真实模型（`zero-real-model-invocations-under-a-failing-launcher`）/ 错 role（`wrong-role-for-job-fails-closed`）三组判据。goal 文件 `goals/AC-1045-…md` 已在 develop（`90cace433 goals: AC-1045 create by cli:651448`）。
- 在本 worktree（已合并 develop 的树）**现读 goal store 的 criterion 原文开一个 shell 执行**（不拷贝 criterion）：

```
$ bash .quay/ac1045-evidence/run-criterion.sh <worktree>
{"carriers":["semantic-round|semantic-extraction|semantic-extractor|claude-code","report-run rep-20261223T011537Z-7c9e55|report-map-reduce|report-synthesizer|claude-code"],"realTransports":2}
exit 0
```

### AC2 — provenance 单一写入点（round manifest + report run manifest）
round manifest（生产，主检出 `.quay`；criterion 读同一路径形态）：
- 路径 `/data/home/yale/work/quay/.quay/semantic-cache/routine/manifest.json`，`roundId=tsr-1797992142546-vdglua`，`state=completed`，`updatedAt=2026-12-23T02:17:16.441Z`，顶层字段原文：

```json
"provenance": {"job":"semantic-extraction","role":"semantic-extractor","declaredModel":"v4.1flash","transport":"claude-code","servedModel":"v4.1flash"}
```
- 写入点：`plugin/scripts/task-semantic-routine.ts:699`（`resolveExtractionProvenance(launch, root, transportFor(opts.launchFn))`，role 未声明即 fail-closed 返回 null）→ `:716` 起把 `provenance` 放进 round 结果 → `plugin/scripts/task-semantic-manifest.ts:298`（`roundManifestProvenance(opts.provenance)` 落盘，`writeManifest` 在 `:189`）。

report run manifest（本 worktree 的生产 run 载体）：
- `runId=rep-20261223T011537Z-7c9e55`，顶层字段原文：

```json
"provenance": {"job":"report-map-reduce","role":"report-synthesizer","declaredModel":"v4.1flash","transport":"claude-code","reason":"no attempt of this run has recorded a --model value (a --model-less launcher argv leaves the launcher's own default in force)"}
```
（该 run 在上一轮被中断，`reason` 文本来自合并前的投影；合并后的投影在 `declaredModel` 已读出时把 `reason` 置 `null` —— 见 AC4 的 succeeded 载体。）
- 写入点（合并后**唯一**投影）：`packages/quay/src/report/report-service.ts:404`（首次调用前就把 job/role/transport 落盘，`phase` 仍 running 也有块）→ `packages/quay/src/report/report-run-store.ts:492` `reportRunProvenance()`（`declaredModel`/`servedModel` 从 attempt ledger 投影）→ `:544` `writeRun()`（`:549` 每次写都重投影）。
- 封闭集合/判定单一来源：`packages/quay/src/core/profile-roles.ts:177`（`REPORT_TRANSPORTS = claude-code|injected|replay|unknown`）、`:190`（`ReportJobProvenance`）、`:219`（`reportJobProvenance`，`unknown` 无具名 reason 抛 `TRANSPORT_UNKNOWN_WITHOUT_REASON`）、`:262`（`BORROWED_JOB_ROLES`）、`:280`（`reportProvenanceVerdict`）。

### AC3 — 负臂可打红（criterion + witness 两层）
- 把 report run 载体 role 改成借用身份 `task-worker`（`.quay/ac1045-evidence/neg/`），用**现读的** criterion 在该树执行 ⇒ **exit 1**，stderr：
  `UNMET: report-run rep-neg-wrongrole: role="task-worker" is a borrowed identity`
- 同一 criterion 跑诚实 twin（`.quay/ac1045-evidence/pos/`）⇒ **exit 0**（`{"carriers":[…],"realTransports":2}`）—— 判定不是常量，两臂只差 role 一个字段。
- 注入 seam 下真实 launcher 调用数 = 0、故意 spawn 的负控制 = 1：`node --test --test-reporter=tap plugin/test/semantic-report-plane-containment.test.mjs` ⇒ `1..4 / pass 4 / fail 0`，其中
  - `injected-run-cannot-read-as-claude-code`：注入 `call` seam 后断言 `seen.length === 0`（真实 launcher 零次）且 `transport="injected"`，随后故意 `await spawn(...)` 断言 `seen.length === 1`（计数器能动的负控制）；
  - `zero-real-model-invocations-under-a-failing-launcher`：host 不可解析 ⇒ `phase="failed"`、`seen.length === 0`、`transport="unknown"` 且 `reason` 非空。

### AC4 — 真实 Claude Code report run 的 `phase=succeeded` 读数
- `runId=rep-20261223T022325Z-4a9f6e`（本 worktree 合并后的代码执行；**真实 `claude-fjdac` launcher**，`synthesis.source="model"`，非 deterministic），`phase="succeeded"`，`progress.modelCalls=2`，载体 `.quay/ac1045-evidence/live-run/ws2/.quay/reports/runs/rep-20261223T022325Z-4a9f6e/run.json`。顶层字段原文：

```json
"provenance": {"job":"report-map-reduce","role":"report-synthesizer","declaredModel":"v4.1flash","transport":"claude-code","reason":null,"servedModel":"v4.1flash"}
```
```json
"modelCalls": [
 {"callId":"map:0","status":"ok","terminal":"ok","declaredModel":"v4.1flash","servedModel":"v4.1flash","launcher":"claude-fjdac","claims":59,"wallMs":55668},
 {"callId":"reduce:L1:0","status":"ok","terminal":"ok","declaredModel":"v4.1flash","servedModel":"v4.1flash","launcher":"claude-fjdac","claims":44,"wallMs":107163}
]
```
- 该 run 的 store 是 **3 个真实生产任务文件的逐字拷贝**（`tasks/gap-goal923-*.md`），root 为 `.quay/ac1045-evidence/live-run/ws2`（provisioned workspace：本 worktree 的 `.quay/profiles.yml` + `.claude/launch.settings.json` + native provider config）。⛔ 全量 store 的生产 run `rep-20261223T011537Z-7c9e55` 为 12,797 section / 32 batch，单 worker 轮跑不完（其顶层 provenance 已是 `transport=claude-code`，`phase=running`），故以小型真实 store 取得 `phase=succeeded` 的端到端读数。

### AC5 — 未越界
- `git diff --name-only develop...HEAD`（5 条，全部在本任务 `## Touches`）：

```
packages/quay/src/core/profile-roles.ts
packages/quay/src/report/report-run-store.ts
packages/quay/src/report/report-service.ts
plugin/test/semantic-report-plane-containment.test.mjs
tasks/gap-goal923-transport-provenance-enforceable-ac.md
```
- `git diff --name-only develop...HEAD -- goals/` 为空 ⇒ 未改 GOAL-923 退出条件文本、未改任何 AC 的 criterion/expect/status（AC-1045 本体由 goal ABI 写入并已在 develop）。
- `packages/quay` `tsc --noEmit` ⇒ exit 0；`anti-drift-touches-check` ⇒ `5 actual file(s), all within declared Touches`。

### DoD
真实落地：goal store 存在 AC-1045 且其 criterion 在生产载体上 exit 0；生产 round manifest 与 report run manifest 顶层都带 `provenance{job,role,declaredModel,transport}`；错 role 载体被同一 criterion 打红（exit 1）且诚实 twin 通过（exit 0）；一次真实 Claude Code report run（`rep-20261223T022325Z-4a9f6e`）`transport="claude-code"` 且 `phase="succeeded"` 可复核。

该轴仍暗,理由:本任务只在 packages/quay/src 与 plugin/test 内增加 provenance 投影/判定与 containment 测试，未改变包间依赖边，本轮未运行 archguard L_G 读数。
