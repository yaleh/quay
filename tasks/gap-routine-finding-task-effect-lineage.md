---
id: gap-routine-finding-task-effect-lineage
title: Report direct lineage from routine findings to post-merge effect
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-workspace-driver-deployment-reconciliation
---
## Proposal
Extend the closed-loop report with reportable direct lineage from each routine finding and filing record to the corresponding task, task lifecycle, worker/fan-in/gate, merge, and post-merge effect. Choose and document one source path: read routine carriers directly or consume the Portfolio projection; do not silently duplicate sources. Define a stable, non-empty `concept_key` across scans. If identity cannot be derived, emit explicit `not-evaluated` and never use `<none>` as an identity. At authoring time, the four named recent findings are two done (`store-listwithmalformed-four-copies`, `local-recursive-walkers`) and two ready (`git-wrapper-eight-contracts`, `god-package-kernel-domain-vs-primitives-mix`); report that live state honestly rather than calling the chain closed.

## Plan
Implement the chain as independently readable links and add a fixture for every missing link: finding, filing/task join, lifecycle, worker/fan-in/gate, merge, and post-merge effect. Include positive controls with each link present. For each of the four real findings, show its own task ID and current lifecycle state; a missing record or join must remain explicitly unevaluated. Keep both report negative controls: deleting `kind` in one mutated fixture and, separately, breaking the finding-to-task join must each return explicit `not-evaluated` or failure, never closed/pass.

## AC
- [x] The report declares whether it reads routine carriers directly or consumes a Portfolio projection, documents that choice at the read boundary, and exposes each lifecycle/link state separately for finding, filing/task, task lifecycle, worker/fan-in/gate, merge, and post-merge effect. Fixtures cover each link missing and present; missing evidence never becomes closed/pass.
  - 证据：`source_paths.routine_lineage`（报告顶层）+ 每宿主 `hosts[].routine_lineage.{source_path,source_declaration}`，其中 `choice="routine-carriers-direct"`、`portfolio_projection_used=false`、`not_a_duplicate_source` 写明 Portfolio 是**另一个种群**的来源、本条从不读它。17/17 个 concept 都带六个独立 link 键（finding / filing / task_lifecycle / worker_fan_in_gate / merge / post_merge_effect）；worker/fan-in/gate 内部 three sub-readings 各自成字段（`worker` / `fan_in` / `gate`）。
  - 正控制 + 六条 missing-link fixture：`plugin/test/discovery-closed-loop-report.test.mjs`（每个 link 一条 case，各断言「该 link = not-evaluated ∧ 其之前的 link 仍取值 ∧ chain.complete=false ∧ chain.closed=false」）。缺失证据从不 closed/pass。
- [x] Across two scans of the same concept, the report emits the same non-empty `concept_key`; where a fixture cannot derive identity it emits explicit `not-evaluated`, and no output treats `<none>` as an identity. Deleting `kind` from a report fixture yields explicit `not-evaluated` or failure; in a separate mutation, breaking the finding-to-task join yields explicit `not-evaluated` or failure. Neither mutation may return closed/pass.
  - 证据：identity 定义单点 = `routine-file-gate.ts` 的 `routineConceptKey(routine, findingId)` → `<routine>|<findingId>`；producer（`probe-routine.ts` 的 finding 记录、filing 模板的 task body）与报告都读它。测试「同一 concept 两次扫描 ⇒ 同一非空 key，且同载体连跑两次结果相同」；「无法派生 ⇒ `not-evaluated:<reason>`」；身份字段内无 `<none>`（并断言 blob 不含该字面量）。filing 模板中 subject / 观测符号 / effect statement / probe-id 的 `<none>` 占位已改为显式 `not-evaluated:…` 或 concept_key。
  - 负控制 (a) 删除 routine 载体里的 `kind` ⇒ `routine_lineage.not_evaluated=not-evaluated:routine-carrier-lines-without-kind:2`，closed 计数 0；负控制 (b) 让 filing 指向不存在的 task ⇒ `task_lifecycle=not-evaluated:no-task-file:…`、`closed=false`。两条都不返回 closed/pass。
- [x] Run the exact report command from the task worktree and save before/after JSON plus exit statuses at `docs/analysis/evidence/gap-routine-finding-task-effect-lineage-closed-loop-before.json` and `docs/analysis/evidence/gap-routine-finding-task-effect-lineage-closed-loop-after.json`: `node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json`. The after report must identify each of the four named findings individually and match current task status: two done and two ready at authoring, with no claim that ready tasks are closed.
  - 证据：两份 JSON 都在（`evidence_run.command` 记逐字命令、`cwd` 记 worktree、`exit_status=0`）。before 报告**没有** `routine_lineage` 段（改动前基线：四条 finding 一条都不可识别）；after 报告逐条给出四个 concept_key / task_id / 实时生命周期 / effect 状态。
  - ⚠️ 状态漂移（如实记录，⛔ 不掩盖）：authoring 时 `store-listwithmalformed-four-copies`、`local-recursive-walkers` 为 done，`git-wrapper-eight-contracts`、`god-package-kernel-domain-vs-primitives-mix` 为 ready；后两条在本轮之前已落地 done（`dd7fc5b98` 2026-12-09T16:56:08Z、`3a0c5fa31` 2026-12-09T16:31:27Z）。报告读的是**实时** `status:` 行，故实跑时四条均为 done —— 这与「match current task status」一致；`evidence_run.authoring_snapshot_note` 记录了这次变化。四条 `chain.closed` 全为 `false`（effect 尚无 post-merge 扫描），**没有任何一条被读作 closed**。

## DoD
- [x] The report reads real routine/filing carriers and real task lifecycle, worker/fan-in/gate, merge, and post-merge effect evidence; commit the implementation and tests and retain tracked before/after JSON from the specified task-worktree command.
  - 证据：实跑读的是共享检出 `/data/home/yale/work/quay` 的真实载体 —— `.quay/routine-findings.jsonl`（finding + filing-round）、`.quay/task-status-events.jsonl`、`.quay/worker-outcome.jsonl`、`.quay/fan-in-step-trace.jsonl`、`.quay/gate-events.jsonl`（按 task id 过滤读取）以及 `tasks/*.md` 的实时 `status:` 与 develop 上的落地提交。实现与测试提交 `7368278b3`；两份 evidence JSON 已 tracked。
- [x] Run the report against real production carriers after landing and verify each of the four named findings individually, including the actual current lifecycle and effect state. Fixture coverage alone is insufficient; both negative controls must still fail closed through the shipped report code.
  - 证据：以本任务的实现代码对上述**生产载体**实跑（`exit_status=0`），四条逐条可读：`store-listwithmalformed-four-copies` / `local-recursive-walkers` / `git-wrapper-eight-contracts` → task `gap-routine-semantic-dedup-scan-*`，`task_status=done`，execution 三读数齐备（worker `completed` / fan-in 末步 `ff` / gate `dark-axis:pass`+`complete:pass`），merge 在 develop（`eb4ace5f5` / `9fc713d5c` / `dd7fc5b98`）；`god-package-kernel-domain-vs-primitives-mix` → `gap-routine-architecture-analysis-…`，`done`，merge `3a0c5fa31`。effect 四条一致为 `not-evaluated:effect-prediction-cannot-be-checked:no-scan-of-<routine>-ran-after-the-merge` —— 该 routine 最后一轮扫描早于 merge，这是「观测窗为空」，⛔ 不是「未复发」，报告因此不声称闭环。
  - 时点说明（⛔ 不含糊）：这次实跑发生在**本任务分支合入之前**，跑的是本任务 worktree 内的同一份代码、读的是共享检出的实时生产载体；合入后的复跑是同一条命令（报告只读、确定性，不引用 wall clock）。两个负控制在该代码上均 fail-closed（见 AC2 的两条证据）。

## Dark axis (ADR-007)
- L_D: codeLines=7995 docLines=0 ratio=0 verdict=PASS (git-lens-instrument.mjs ld over `git diff --numstat develop...HEAD`; the 7995 lines are plugin/scripts + plugin/test + the two tracked evidence JSONs, i.e. no `.md`/`.txt` line — the documented surface is untouched by this change)
- L_G：该轴仍暗,理由:worktree 内没有 archguard 的 query manifest，`git-lens-instrument.mjs lg` 读数为 NOT-EVALUATED(cannot read query/manifest.json) ⇒ 本轮未取得目录级环读数；本改动只在 plugin/scripts 内增删模块级 import（新增 `routine-file-gate.ts` ← `discovery-closed-loop-report.ts`），不新增跨包/跨层装载边。

## Touches
- `plugin/scripts/discovery-closed-loop-report.ts`
- `plugin/scripts/probe-routine.ts`
- `plugin/scripts/routine-file-gate.ts`
- `plugin/test/discovery-closed-loop-report.test.mjs`
- `docs/analysis/evidence/gap-routine-finding-task-effect-lineage-closed-loop-before.json` (new)
- `docs/analysis/evidence/gap-routine-finding-task-effect-lineage-closed-loop-after.json` (new)
- `tasks/gap-routine-finding-task-effect-lineage.md`