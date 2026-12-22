---
id: gap-semantic-report-namespace-alignment
title: semantic extraction 与 report run 必须共享同一个 canonical namespace，使 model 报告
  coverage.hit>0
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on: []
---
## Proposal

GOAL-923 S2：semantic extraction 与 report generation 目前使用**不同 namespace**，导致 model 报告没有复用任何 extraction cache。

实测（2026-12-22，零模型 `report plan`）：

- `quay report plan --model unassigned --json` → sections 12,772，hit 1,295，miss 11,462，deferred 15；
- `quay report plan --model v4.1flash --json` → hit **0**，miss 12,757；
- model 报告 `rep-20261221T150526Z-9937f0` 的 `namespace.servedModel="v4.1flash"`，`coverage.hit=0`；
- deterministic 报告 `rep-20261222T090243Z-0c8674` 的 `namespace.servedModel="unassigned"`，`coverage.hit=1,223`。

即 extraction cache 的 1,298 个对象都在 `unassigned`，而最近的 model 报告以 `v4.1flash` 运行，所以 `hit=0`。这不是报告 bug，而是两个平面没有共享一个已声明的 namespace。本任务选定一个 canonical namespace，并让 extraction routine/cold start 与 report run 同时使用它；不引入 raw LLM、不改模型、不新增 driver kind。`latest` 可以 stale 已由人接受，不在本任务范围。

## Plan

1. 用 `report plan` 两个 namespace 复读并记录；确认 extraction cache 对象所在 namespace。
2. 选一个 canonical 并写明理由：
   - 优先 `v4.1flash`（报告实际 served model）：在 `loop.semantic_warmup.served_model` / cold start `--served-model v4.1flash` 下填充 extraction cache；或
   - `unassigned`：让 report run 使用 `--model unassigned`，立即复用现有 1,295 个 hit。
3. 把选择落到一个声明点：extraction routine 的 `served_model`、cold start 的 `--served-model`、report run 的 `--model` 三者不再各自默认；report 的 namespace 与 extraction 的 namespace 必须相等。
4. 新增 `plugin/test/semantic-report-namespace-alignment.test.mjs`：fixture 下两个 plan 可区分；chosen namespace hit>0、另一 namespace hit=0；一个 replay/model-seam 报告 `coverage.hit>0`；零真实模型。
5. 若选择 `v4.1flash`，跑一次 10–20 section 的真实/受控 warmup 使 cache 有对象，再用零模型 `report plan --model v4.1flash` 证明 hit>0；若选择 `unassigned`，直接用现有 cache 证明。
6. 更新 `quay report --help`/docs 中的 namespace 说明；不提 raw LLM。

## Decision（选定 canonical = `unassigned`）

选择 Plan 第 2 条的 `unassigned`，其声明点 = `loop.semantic_warmup.served_model`（未声明 ⇒ 代码默认 `unassigned`）。理由：

- 真实 workspace 实测 cache 的 **1,357 个 object 全部**在 `unassigned`（现读数；Proposal 记录时 1,298 个，本轮已增长）。这是 extraction plane 对「调用方没有声明 served model」的真实命名。
- 选 `v4.1flash` 需要把整份生产 cache 重新标注/重跑到一个 extraction plane **从未声明**的模型名下（1,346+ 个对象全部 miss）；在没有真实模型调用证明「extraction 确实以 v4.1flash 运行」时，把 v4.1flash 写成 namespace 是把假设当读数（硬规则 4 推论三）。
- 报告的**合成模型**已独立记录在 `modelSynthesis`，所以 `namespace.servedModel=unassigned` 不会隐藏「谁合成了这份报告」；namespace 回答的是「extraction cache 在哪个 key 下」，不是「synthesis 用了哪个模型」。
- 对齐后的用法：model 报告 `report run --model unassigned`（或先在 workspace 声明 `loop.semantic_warmup.served_model: unassigned`），三个平面的默认值自动取同一个声明。

## Acceptance Criteria

- [x] `node --test plugin/test/semantic-report-namespace-alignment.test.mjs` exit 0；测试断言 canonical namespace 在 extraction manifest 与 report run 中一致；chosen plan hit>0，另一 namespace hit=0；一个报告/回放的 `coverage.hit>0`；零真实模型。
- [x] `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts report plan --model <chosen> --json` 的 `sections.hit>0`；同命令对 `<other>` 记录 hit=0 作为负控制。
- [x] 一次（真实或注入 seam）model 报告 run.json 的 `coverage.hit>0`，证明报告实际读取了 extraction cache。

## DoD

- [x] 真实 workspace 上 `report plan --model <chosen>` hit>0，且最近一次 model/replay 报告的 `coverage.hit>0`。
- [x] extraction routine/cold start 与 report run 使用同一个 canonical namespace；代码里有一个声明点，不是三处默认各写一份。
- [x] 不改模型、不引入 raw LLM、不新增 driver kind；`latest` 规则不变（stale 已接受）。

## Touches

- packages/quay/src/semantic/canonical-namespace.ts
- packages/quay/src/semantic/report-plan.ts
- packages/quay/src/semantic/task-semantic-service.ts
- packages/quay/src/report/report-namespace.ts
- packages/quay/src/cli/report.ts
- packages/quay/src/cli/semantic-warmup.ts
- packages/quay/src/mcp-handlers.ts
- packages/quay/src/serve/report-routes.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/task-semantic-manifest.ts
- plugin/test/semantic-report-namespace-alignment.test.mjs
- plugin/test/semantic-report-plane-baseline.test.mjs
- plugin/test/fixtures/semantic-report-plane-baseline.json
- tasks/gap-semantic-report-namespace-alignment.md

## Evidence

实现提交 `dba4b2cd3`（worktree `/data/home/yale/work/quay-worktrees/gap-semantic-report-namespace-alignment`，branch `task/gap-semantic-report-namespace-alignment`）。零真实模型调用：extraction 走注入 `spawnFn`/`launchFn`（transport=replay），report 走 adapter 的注入 `spawn`。

**唯一声明点（DoD2）**：`packages/quay/src/semantic/canonical-namespace.ts` 定义 `loop.semantic_warmup.served_model` 的读取、默认值 `DEFAULT_CANONICAL_SERVED_MODEL = MODEL_NAMESPACE_UNASSIGNED` 与 full namespace。所有平面改为 import 它：
- routine：`taskSemanticRoutineFromRoutines` 读 root 的 canonical 并作为 `parseTaskSemanticConfig` / `demandDefaultConfig` 的 fallback；
- warmup/cold start：`canonicalizeProjects` 的 per-workspace declaration 与 `quay semantic warmup plan|start` 的 `--served-model` 默认；
- report：`quay report plan|run`、MCP `report_plan`/`report_run`、Web UI `/reports/run` 的默认；
- 底层 planner 的 `servedModel ?? …` 也统一引用该常量。
审计：`grep -rn MODEL_NAMESPACE_UNASSIGNED packages/quay/src plugin/scripts --include=*.ts` 仅剩 ①`semantic-fingerprint.ts` 的定义/内部 fallback、②`canonical-namespace.ts` 的 alias、③MCP describe 文案拼接；三个平面不再各写一份字面量。

**AC1**：`node --test plugin/test/semantic-report-namespace-alignment.test.mjs` → `tests 5 / pass 5 / fail 0`，exit 0。5 arms：A1 声明的 declared/default/invalid 三态；A2 extraction manifest 的 `namespace` 四字段 = canonical 且 servedModel=`ns-canonical-fixture`；A3 无声明 ⇒ 唯一默认 `unassigned`，坏声明 ⇒ routine 仍装配但以 named error fail-closed；B 同一 store 上 canonical plan `hit>0`、另一 namespace `hit=0` 且 `miss === total`；C model-seam 报告 `source=model`、`coverage.hit>0`，且 `run.namespace` 与 extraction manifest 的 `namespace` 逐字段相等。零真实模型。

**AC2（真实 workspace，只读）**：以本轮代码对生产 workspace 运行
- `quay report plan --root /data/home/yale/work/quay --model unassigned --json` → `sections: total 12786, hit 1354, miss 11417`（deferred 15），`evaluated:true`；
- `quay report plan --root /data/home/yale/work/quay --model v4.1flash --json` → `hit 0, miss 12771, total 12786`（负控制：另一 namespace 真是 0，且是 evaluated 读数）。
同命令在 task worktree（真实 3,725 个任务文件 + 受控 replay extraction 后）：`unassigned` → `hit 80 / miss 12691 / total 12786`；`v4.1flash` → `hit 0 / miss 12771`。

**AC3 / DoD1（model 报告的 `coverage.hit>0`）**：`.quay/ac-namespace-alignment/e2e.mjs`（gitignored 运行时证据）对 task worktree 的真实 task store 执行一次 40-section 受控 replay extraction round（`state=verified`，`servedModel=unassigned`，manifest.namespace 四字段见下），随后走生产 service 的 model 路径（`synthesis.source=model`，36 次 replay spawn，0 次真实模型）：
- `runId=rep-ns-alignment-1797961794856`，`phase=succeeded`，`modelSynthesis.source=model`，`modelCalls=36`，replay spawn calls=36；
- `report.coverage = {sections: 12786, hit: 80, miss: 12691}`（hit>0）；
- `run.namespace` 与 extraction manifest.namespace **逐字段相等**：`{servedModel:"unassigned", promptSchema:"quay-task-semantic-extract-prompt/v1", extractionContract:"quay-section-extraction/v1", canonicalizationVersion:"quay-section-canonicalization/v1"}`；
- 生产 workspace 的 `report plan --model unassigned` 读数 1354 hit>0（上条 AC2）即 DoD1 的「真实 workspace hit>0」。

**DoD3**：`git diff develop --name-only` 只含上述 Touches 文件；未改 `.quay/profiles.yml`、launcher/model 值、model 参数；无新 driver kind；`latest` 晋升规则与 `report-run-store.ts` 未改。`quay report --help` 增加 namespace 说明（`--model` 是 extraction namespace，不是 synthesis model）。

该轴仍暗,理由:本轮只新增一个 semantic 叶模块（仅 import 既有 section-contract/semantic-fingerprint 常量与 yaml）并把既有模块的默认值来源改到同一常量，未新增包/目录依赖边；未运行 archguard，L_D/L_G 无实测读数。
