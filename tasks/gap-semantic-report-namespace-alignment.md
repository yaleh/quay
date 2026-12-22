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

## Acceptance Criteria

- [ ] `node --test plugin/test/semantic-report-namespace-alignment.test.mjs` exit 0；测试断言 canonical namespace 在 extraction manifest 与 report run 中一致；chosen plan hit>0，另一 namespace hit=0；一个报告/回放的 `coverage.hit>0`；零真实模型。
- [ ] `node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts report plan --model <chosen> --json` 的 `sections.hit>0`；同命令对 `<other>` 记录 hit=0 作为负控制。
- [ ] 一次（真实或注入 seam）model 报告 run.json 的 `coverage.hit>0`，证明报告实际读取了 extraction cache。

## DoD

- [ ] 真实 workspace 上 `report plan --model <chosen>` hit>0，且最近一次 model/replay 报告的 `coverage.hit>0`。
- [ ] extraction routine/cold start 与 report run 使用同一个 canonical namespace；代码里有一个声明点，不是三处默认各写一份。
- [ ] 不改模型、不引入 raw LLM、不新增 driver kind；`latest` 规则不变（stale 已接受）。

## Touches

- packages/quay/src/cli/semantic-warmup.ts
- plugin/scripts/task-semantic-routine.ts
- plugin/scripts/task-semantic-manifest.ts
- packages/quay/src/report/report-planner.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/cli/report.ts
- packages/quay/src/init.ts
- plugin/test/semantic-report-namespace-alignment.test.mjs
- tasks/gap-semantic-report-namespace-alignment.md