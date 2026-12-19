---
id: gap-goal-criteria-parallel-ab-frozen-input-and-adoption-evidence
title: goal criteria parallel A/B frozen inputs and adoption evidence
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-goal-criteria-parallel-admission-stop-safety
  - gap-ac998-criteria-parallel-ab-rerunnable-carrier
---

## Proposal

The existing AC-998 A/B carrier provides a rerunnable timing comparison, but a valid adoption decision also needs a frozen, attributable experiment contract: only supported widths may run, each arm must bind to the actual criterion text and timeout inputs, per-criterion outcomes must be comparable, and the result must identify the implementation/config/store snapshot it measured. Experiment ledger writes must not contaminate production records, and adoption must be followed by a real production goal-round reading. This follow-up is deliberately separate from the current carrier task and the admission/stop-safety task; it consumes their settled mechanisms rather than editing either in flight.

## Contract

measure   contract_evidence = Emit `.quay/goal-criteria-parallel-ab-contract-evidence.json` with both arm inputs, per-criterion outcomes, implementation/config/store identity, ledger destination, and the first post-adoption production goal-round reading (AC1/AC2/AC4/AC5/AC6 read this carrier).
band      widths_and_parity = Only widths 1 and 4 are accepted; each arm has a stable fingerprint over actual criterion text and timeout inputs; parity is checked per AC for verdict and cause; production reading is explicitly evaluated or has a distinct not-evaluated reason.
invariant `supported_widths_only = 1` (widths other than 1 and 4 are rejected before any gates or ledger writes).
invariant `arm_inputs_and_outcomes_bound = 1` (criterion text, timeout, per-AC verdict/cause, implementation, config, and store snapshot are fingerprinted and compared).
invoke    `node --test scripts/goal-criteria-parallel-ab-contract.test.mjs` runs the dedicated contract test against the A/B runner using frozen fixture inputs and an isolated experiment ledger destination.
control   Negative controls reject width 2, mutate criterion text or timeout after snapshot, alter one AC verdict/cause, mismatch implementation/config/store identity, and direct a write to the production ledger.
resume    Freeze inputs and identities first, validate arm parity second, isolate ledger output, then record the post-adoption production round; each stage writes its named evidence before proceeding.

## AC

- [x] AC1 `node --test scripts/goal-criteria-parallel-ab-contract.test.mjs` exits 0 and proves widths 1 and 4 are accepted while widths 2 and 3 are rejected before evaluation or ledger mutation.
- [x] AC2 The test snapshots and fingerprints the actual criterion text and timeout input for each arm; changing either after snapshot makes the check fail, and `.quay/goal-criteria-parallel-ab-contract-evidence.json` records the actual inputs or their lossless hashes.
- [x] AC3 The test compares every AC's verdict and cause across arms; a negative control that changes one AC verdict or cause must fail parity.
- [x] AC4 The carrier binds both arms to implementation revision, effective configuration identity, and goal-store snapshot identity; a negative control changing any one identity invalidates adoption.
- [x] AC5 Experiment ledger writes are isolated to a named experiment ledger or explicitly tagged experiment namespace; a test proves production ledger records are unchanged and the evidence names the isolated destination.
- [x] AC6 Following an adoption result, record a subsequent production goal-round reading in the named evidence file, with evaluated state, timestamp/run identity, and result; absent production observation must remain not-evaluated rather than pass.

## DoD

- [x] Unsupported widths, changed inputs, per-AC verdict/cause drift, identity mismatch, or production-ledger contamination all prevent adoption with a specific recorded reason.
- [x] A successful adoption has a complete machine-readable evidence file and a post-adoption production goal-round observation generated from the production carrier.
- [x] Focused contract tests pass, including all negative controls; the test/evidence paths are distinct from the AC-998 task's primary timing carrier.

## Touches

- `scripts/goal-criteria-parallel-ab.mjs`
- `scripts/goal-criteria-parallel-ab-contract.test.mjs`
- `.quay/goal-criteria-parallel-ab-contract-evidence.json`
- `tasks/gap-goal-criteria-parallel-ab-frozen-input-and-adoption-evidence.md`

## Evidence

实现提交 `613f4bcb8`（契约层 + 单测）、`fc9346150`（证据载体）。载体：`.quay/goal-criteria-parallel-ab-contract-evidence.json`，run `2026-12-19T14-05-30-730Z`，`generatedAt=2026-12-19T14:05:30.730Z`，绑定实现修订 `6a5094df27c6…`（含契约实现的合并树）。下列读数逐字取自该载体或该测试的实跑输出。

- AC1 — `cd <worktree> && node --test scripts/goal-criteria-parallel-ab-contract.test.mjs` ⇒ 15 tests / 15 pass / 0 fail，exit 0（含全部负控制；`@test-group engine`、`node:test`）。宽度闸：`resolveContractWidths([1,4])` ⇒ `{ok:true,widths:[1,4],reason:null}`；`[2,3]`/`[1,2]`/`[3,4]`/`[4,1]`/单臂/三臂 ⇒ `ok:false` 且 `reason` 点名位置与宽度。以 `widths=[2,3]` 启动契约运行时：注入的 gate 计数器 = 0、`<root>/.quay/experiment/` 不存在 ⇒ 拒绝发生在**任何 gate 执行与台账写入之前**。
- AC2 — 证据 `inputs.count=324`（冻结的全量 AC 输入）、`inputs.used_count=41`（两臂实际跑的判据集）、`inputs.fingerprint`/`inputs.used_fingerprint` 为 64 hex；每条记 `criterion_sha256`（64 hex）、`criterion_chars`、`timeout_ms`（未声明记 `null`，⛔ 不是 0）。负控制三种：改原文 ⇒ `AC-1: criterion text changed after the snapshot`；改 timeout ⇒ `AC-2: timeout input changed after the snapshot`；冻结后判据消失 ⇒ 报 lost criterion。契约运行内第二次 store 读数（快照之后）改动 AC-2 原文 ⇒ `adoption.verdict=blocked`，原因逐字含 `AC-2: criterion text changed after the snapshot`。
- AC3 — `parity.compared=41`、`parity.ok=true`、`parity.failures=[]`（两臂逐 AC 比对 verdict + cause，⛔ 不抽查前三个数字）。负控制：改一个 verdict ⇒ `AC-2: verdict differs across arms (N=1=pass, N=4=fail)`；改一个 cause ⇒ `AC-1: cause differs across arms`；两者都令 `adoption.verdict=blocked`。
- AC4 — 证据 `identity.recorded`：`implementation_revision=6a5094df27c6…`、`config_identity=fe00e1195f2d…`（`plugin/scripts/drivers.yml` + `.quay/config.yml` 的 sha256 折叠）、`goal_store_snapshot=fb490246f700…`；`identity.mismatches=[]`、`identity.gaps=[]`，且 `identity.before.goal_store_snapshot === identity.recorded.goal_store_snapshot`（两臂读的是同一份冻结 store）。负控制三件各改一件 ⇒ 分别点名 `identity field implementation_revision|config_identity|goal_store_snapshot differs across arms`；契约运行中两臂之间改实现修订 ⇒ blocked。缺实现修订 ⇒ `identityGaps` 报 not-evaluated（⛔ 不与「一致」同形）。
- AC5 — 实验台账 `<worktree>/.quay/experiment/goal-criteria-parallel-ab-contract-2026-12-19T14-05-30-730Z.jsonl`：`ledger.experiment.records=89`，逐条带 `namespace=experiment:goal-criteria-parallel-ab-contract:2026-12-19T14-05-30-730Z`。生产台账 `/data/home/yale/work/quay/.quay/gate-events.jsonl` 前后前缀哈希一致（`prefix_unchanged=true`；`size_delta=7983` 字节来自**并发的生产环**继续追加，载体写明不归因于本实验）。测试在 tmp 工作区直接证明生产台账逐字节不变（正臂），并把「落点指向生产台账」作为负控制：0 次 gate 调用、0 字节写入、`adoption.verdict=blocked` 且原因含 `production-ledger contamination`。
- AC6 — `production_reading.evaluated=true`、`ts=2026-12-19T14:16:01.120Z`、`round=2`、`run_id=gl-prod-anchor`、`result={goal_count:3,criterion_count:81,stop:null}`、`post_adoption_rounds=1`；`ts` 严格晚于 `adoption.at=2026-12-19T14:08:41.655Z`，`adoption_complete=true`。未发生时该字段是 `evaluated:false` + 具体原因：测试覆盖「采纳前的轮不计入」「无 `goal-ring` 事实的截断轮不算读数」「载体不可读」三种，均落 not-evaluated，⛔ 不以「没读到」冒充通过。

DoD 对应：① 五种不成立形态（不支持宽度 / 输入漂移 / 逐 AC verdict-or-cause 漂移 / 身份不一致 / 生产台账污染）各有一条负控制，且各自写出点名原因；② 成功采纳的产物即上述机器可读证据载体，其 `production_reading` 由生产载体 `.quay/goal-round.jsonl` 生成（非手写）；③ 定向测试 15/15 通过；测试与证据路径（`scripts/goal-criteria-parallel-ab-contract.test.mjs`、`.quay/goal-criteria-parallel-ab-contract-evidence.json`）与 AC-998 的时序载体路径（`scripts/goal-criteria-parallel-ab.test.mjs`、`.quay/goal-criteria-parallel-ab.json`）互不相同。

## Dark-axis record (ADR-007)

- L_D import-graph-check: files=736 edges=2332 value=2124 type=208 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 verdict.ok=true（本 worktree 实跑 `plugin/scripts/import-graph-check.ts --root <wt>`，2026-12-19）——契约层只新增 `node:crypto` / `node:child_process` 两个**内置**导入，未新增仓内模块边，故无新 cycle。

## Dispatch review

reviewer: none
at: 2026-12-19T14:20:00Z
changed: 本轮没有独立的派发评审（worker 会话直接执行，故记录 `reviewer: none` 这个选择本身而不是省略）。改动：Contract 的 `measure`/`band` 补上 NAME、`invoke` 改成反引号命令（使其可执行）；主体是 AC/DoD 勾选与 Evidence / Dark-axis 记录。
