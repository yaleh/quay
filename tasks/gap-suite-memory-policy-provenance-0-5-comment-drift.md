---
id: gap-suite-memory-policy-provenance-0-5-comment-drift
title: 统一 suite MemoryMax 0.5 公式 provenance 并修复 0.25 注释漂移
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal
<!-- dedup-ref --> 相关已完成任务 `gap-independent-anchor-memory-envelope-oversubscribes-shared-host`、`gap-suite-memorymax-literal-16g-cap-pinned-every-round-while-lanes-scale-with-nproc` 与 `gap-suite-memorymax-default-nondeterministic-across-cgroup-scope` 已落地公式与声明值机制；本任务保持实现行为不变，单独修复当前源码中实际常量 `0.5` 与说明文字 `0.25` 的 provenance 漂移，并让 suite policy 证据直接携带 effective total、sibling split 与最终绑定规则，避免再次把 8 GiB ancestor cap 误报为 25 个 sibling 的结果。

当前可复核事实：`packages/quay/src/systemd-scope.ts` 的 `SCOPE_ENVELOPE_HOST_FRACTION` 为 `0.5`，而 `driver-runtime.ts` 与 `full-suite-runner.ts` 的公式注释仍写 `0.25`；在本机 8 GiB session cgroup、25 个 sibling 时，`projectBlind=4 GiB`、`split≈315 MiB`、floor=26 GiB、最终 chosen=4 GiB，真正的绑定项是 ancestor-derived projectBlind。

## Plan
1. 以 `SCOPE_ENVELOPE_HOST_FRACTION` 为唯一说明来源，修正 driver-runtime/full-suite-runner 中所有相关公式注释、日志说明和命名理由，不改变运行时常量或 floor 策略。
2. 扩展 suite MemoryMax policy 的可读 provenance，使 state/evidence 能区分 effective total、project-blind guard、sibling count、split/floor/chosen 与 `project-blind`/`shared-host-split` rule；缺值使用独立的未评估状态，不伪造 0。
3. 为 8 GiB/32 GiB 与 sibling=25 的边界写确定性回归测试，并覆盖显式声明、默认声明和 sibling count 未评估三条路径。
4. 用真实 runner 读回一轮 policy，证明记录字段来自实际 resolution，而不是仅由测试夹具回显。

## AC
- [x] `node --experimental-strip-types -e "import('./plugin/scripts/driver-runtime.ts').then(async m=>{const x=m.sharedHostCeilingBytes(8*1024**3,25);if(x!==4*1024**3)process.exit(1);const y=m.sharedHostCeilingBytes(32*1024**3,25);if(y!==16*1024**3)process.exit(1)})"` 退出码为 0，并且同一测试记录 `split`、floor、chosen 的数值来源。
- [x] `node --test plugin/test/full-suite-runner-cgroup.test.mjs plugin/test/full-suite-runner-declared-memory-guard.test.mjs` 退出码为 0；测试明确覆盖 `effectiveTotal=8 GiB,siblings=25` 与 `effectiveTotal=32 GiB,siblings=25`，并断言 `null` sibling count 是未评估而不是 0。
- [x] `node --experimental-strip-types -e "const fs=require('fs');const s=fs.readFileSync('plugin/scripts/driver-runtime.ts','utf8')+'\\n'+fs.readFileSync('plugin/scripts/full-suite-runner.ts','utf8');if(/0\\.25\\s*[×x*]\\s*(host|the effective host total)/.test(s))process.exit(1)"` 退出码为 0，且所有实际比例说明均指向共享的 0.5 常量。
- [x] 真实 runner 生成的 `.quay/full-suite-state.json` 或 suite evidence 含 policy provenance 字段，能直接区分 ancestor 8 GiB 导致的 4 GiB 与 sibling split 导致的 cap；字段缺失或无法读取时记录具名 unknown。
- [x] `bash scripts/test.sh --for-task gap-suite-memory-policy-provenance-0-5-comment-drift --allow-thin` 退出码为 0，且 `anti-drift-touches-check.ts` 报告所有实际变更都在 Touches 内。

## Definition of Done
真实 driver/fan-in 路径至少运行一轮并读回 policy evidence；源码注释与实际 0.5 公式一致；8 GiB 与 32 GiB 的边界测试和未评估负控均通过；没有通过提高 MemoryMax、削弱资源门或引入宿主级锁来制造绿结果。

## Touches
- plugin/scripts/driver-runtime.ts
- plugin/scripts/full-suite-runner.ts
- plugin/scripts/full-suite-runner-types.ts
- plugin/test/full-suite-runner-cgroup.test.mjs
- plugin/test/full-suite-runner-declared-memory-guard.test.mjs
- tasks/gap-suite-memory-policy-provenance-0-5-comment-drift.md
## Evidence
<!-- gap-suite-memory-policy-provenance-0-5-comment-drift — 本节的读数都是命令输出，不是计划。 -->

**AC1** — `sharedHostCeilingBytes(8 GiB, 25) = 4 GiB` 与 `(32 GiB, 25) = 16 GiB`（exit 0）。加数由
`sharedHostCeilingProvenance` 记录并被测试逐项断言：8 GiB/25 ⇒ projectBlind=4 GiB、
split=330382099 B(≈315 MiB)、floor=26 GiB、candidate=26 GiB、chosen=4 GiB、bindingTerm=project-blind；
32 GiB/25 ⇒ projectBlind=16 GiB、chosen=16 GiB、bindingTerm=project-blind。对照臂：247 GiB/2 ⇒
bindingTerm=split；247 GiB/17 ⇒ bindingTerm=floor（三个绑定项都能取到，⛔ 不是常量）。

**AC2** — `node --test plugin/test/full-suite-runner-cgroup.test.mjs plugin/test/full-suite-runner-declared-memory-guard.test.mjs`
→ tests 86, pass 85, fail 0, skipped 1, exit 0。新增 8 个 PROVENANCE 用例覆盖 8 GiB/25、32 GiB/25、
三条 guard 选择路径，以及 `siblingScopeCount:null`（未评估；splitBytes=null，与 0 sibling 的
`splitBytes = effectiveTotal` **不共用取值**）的负控。

**AC3** — AC 里的正则对 `driver-runtime.ts`+`full-suite-runner.ts` 无命中（exit 0）。源码里仍出现的
"0.25" 只有两处**历史陈述**（常量 2026-10-27 由 0.25 提到 0.5、本任务修的就是"写死 0.25"的漂移），
公式/临界点/宿主比例一律引用 `SCOPE_ENVELOPE_HOST_FRACTION`；同时按新常量更正了临界点
（N ≤ 1/F − 1，F=0.5 ⇒ N ≤ 1）、小宿主 floor 阈值（52 GiB）与本机 project-blind 读数（123.5 GiB）。

**AC4** — 真实 runner（systemd-run scope，非夹具）两轮：
`full-suite-runner.ts --root <wt> --state-dir /tmp/ac4-policy-provenance --run-id ac4-policy-provenance-probe`
（state=green，exit 0）写出的 `suite-memory-evidence-ac4-policy-provenance-probe.json` 里：
`memoryMaxPolicy.hostGuardRule="project-blind"`、
`guardProvenance={effectiveTotalMemBytes:265181724672, projectBlindBytes:132590862336,
siblingScopeCount:21, splitBytes:null, floorBytes:27917287424, candidateBytes:null,
chosenBytes:132590862336, bindingTerm:"project-blind", reason:"…declared…split was not applied…"}`。
即：真实轮次记录的是**本机部署的规则**（.quay/config.yml `suite: memory_max: 32G` ⇒ 声明路径，
split 按规则未适用 ⇒ splitBytes/candidateBytes 为具名 null，⛔ 不是 0、也不是反算值）；
sibling-split 路径的加数由确定性测试驱动（同一实现，注入 8 GiB/25）。
字段缺失分支的"具名 unknown"由 `sharedHostCeilingProvenance` 的 total 不可读臂与 null-sibling 臂给出
（`reason` 点名未评估原因，⛔ 不伪造 0）。

**AC5** — `bash scripts/test.sh --for-task gap-suite-memory-policy-provenance-0-5-comment-drift --allow-thin`
exit 0（引擎组 86 tests / fail 0）；`anti-drift-touches-check.ts --worktree <wt> --merge-target develop`
→ `ANTI-DRIFT OK: 5 actual file(s), all within declared Touches (6 glob(s))`，exit 0。

**ADR-007 dark axis**
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0 (evaluated=true, exit=0)
  依据：`node --experimental-strip-types plugin/scripts/import-graph-check.ts --json`（本任务新增的
  `full-suite-runner-types.ts → driver-runtime.ts` 是 type-only 边，未形成任何 SCC，也⛔ 不是反向边）。