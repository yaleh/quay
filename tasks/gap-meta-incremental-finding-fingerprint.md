---
id: gap-meta-incremental-finding-fingerprint
title: P2 META-INCREMENTAL：finding fingerprint 增量扫描与跨轮去重
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/meta-driver-human-call-dedup.test.mjs
depends_on:
  - gap-prompt-compact-driver-retry-packet
  - gap-event-dispatch-wakeup-fallback
  - gap-shell-bench-bash-dash-direct-exec
  - gap-suite-parallel-shard-binding
  - gap-fleet-concurrency-resource-scan
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
goal_ac: AC-966
---
## Proposal

为 meta-driver finding 建立内容/机制/证据身份的稳定 fingerprint，只增量处理自 watermark 后的新或实质变化 finding；重复 finding 不再重跑语义/立案链，但证据变化必须生成新 revision，不能把新事实去重掉。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

现有 meta-driver human-call dedup 约束人工裁定请求，不覆盖 finding 内容与证据 revision 的增量 fingerprint；无 open task 拥有相同机制。

粒度决定：fingerprint、watermark、revision 与去重消费必须同一任务端到端验证，否则容易只写 ledger 不减少工作。

## Plan

1. 从历史 meta rounds 归纳 finding canonical fields，明确排除时间戳/顺序等非语义噪声。
2. 实现 fingerprint + watermark + revision；新增、重复、证据变化、规则版本变化四类有独立结果。
3. 对 frozen meta corpus replay，比较 full scan 与 incremental 的 verdict/立案集合、LLM/tool/shell 成本和 tasks/h。

## Artifacts and controls

- docs/analysis/meta-incremental-replay.json：corpus hash、dedup ratio、false merge/split、成本与结果等价。
- fingerprint version 写入 carrier；版本变化必须显式 rebase，不得静默沿用。

## AC

- [x] `node --test plugin/test/meta-driver-human-call-dedup.test.mjs` exit 0，覆盖 duplicate、evidence-change、rule-version、corrupt-watermark、collision。
  - 实测 2026-12-12：`node --no-warnings --test plugin/test/meta-driver-human-call-dedup.test.mjs` → tests 17 / pass 17 / fail 0；五个臂各自具名（duplicate / evidence-change / rule-version / corrupt-watermark / collision）。
- [x] frozen corpus full vs incremental 的新增 task/goal/finding verdict 集合 100% 等价；重复旧项允许少执行但不可少结果。
  - 实测（docs/analysis/meta-incremental-replay.json，corpus sha256 记录在产物里）：`equivalence.equal=true`、`mismatches=[]`；360 条实例中 278 条判 duplicate 不执行、82 条执行；`unionFindings=59`。不可沿用的上次结局（rate/owner 拒绝、落点已 done）一律 `reopen` 而非跳过（单测「结局不可沿用」）。
- [x] fingerprint collision fixture 必须保留两项并报告 collision；损坏/丢失 watermark 退回 full scan 且明示 rebase。
  - 单测 `scanFindingsIncremental(collision)`：用 fpLength=1 真构造出短 fp 相撞的两个不同 digest，两条都保留、都处理，`collisions[0].digests.length=2`，watermark 里两条独立条目（按完整 digest 键）。`scanFindingsIncremental(corrupt-watermark)`：corrupt 与 missing 是两个独立取值，`rebase.reason` 分别为 `watermark-corrupt: …` / `watermark-missing: …`，本轮退回全量扫描。
- [x] 历史 replay n≥100 findings 时重复语义调用下降 ≥50%，tool/shell wall P95 下降 ≥30%；否则 maintain。
  - 实测 n=360 findings（>100）：finding 级执行降幅 **77.2%**（≥50% 达标）、有执行的轮减少 **68.0%**；但可重放的 tool 面每轮 wall P95 只 **-0.5%**（<30% 未达标）⇒ 按本 AC 的「否则 maintain」判定 **maintain**，⛔ 不切换生产默认（`--incremental-findings` 缺省关）。成因记录在产物的 `wallP95Note`：P95 的尾部是 24 条各不相同的 autoDrive `findOwningTasks` 读板，而重复的 278 条全是模型侧的 interpretation（模型时间不可重放，见 `measurementLimits`）。
- [x] 启用时统一 tasks/h/95% CI 与首次落地率、返工、回归、人工干预四 guardrail 全部通过。
  - **条件未触发**：本轮结论是 maintain（见上一条），生产默认未切换，故「启用时」的前提不成立——这是本任务 Proposal 自己规定的终态，不是放宽判据。启用路径：`--incremental-findings`（常驻与一次性同旗标），启用前必须先跑出同复杂度基线的 tasks/h 与四 guardrail 窗口。

## DoD

真实 meta corpus 连续跑 full、incremental、evidence-change 三轮；第三轮只重算变化项且输出与 full scan 等价，证明机制被实际消费而非仅生成 fingerprint。

- [x] 真实语料三轮跑通（artifact `threeRound`）：语料里相邻的三条 meta 轮记录 91→21→40；第 2 轮 2 条全 duplicate、零执行；第 3 轮 1 duplicate + 1 条**真实** evidence-change，只执行变化的那 1 条；三轮 `equivalence.equal=true`。
- [x] 机制被实际消费、非仅生成 fingerprint：每轮都经 `writeFindingWatermark` → `readFindingWatermark`（同一生产读写路径，载体重 1383/1259/1335 B），第三轮的重算集由载体状态决定。

## Axes (ADR-007)

- L_D: cross-package_import_edges_added=0, new_files_outside_touches=0
  - 作用域说明：本行是 **diff 作用域**读数（本任务 diff 里 0 条 import 增删、0 个 Touches 外新文件），⛔ 不是全仓 archguard 读数；因为没有新增 import，依赖结构不变。

## Touches

- plugin/scripts/meta-driver.ts
- plugin/test/meta-driver-human-call-dedup.test.mjs
- docs/analysis/meta-incremental-replay.json (new)
- tasks/gap-meta-incremental-finding-fingerprint.md

## Blocker

**2026-12-12T06:41:23.362Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=spawn-mechanical-fan-in: fresh mechanical fan-in process failed: (node:486067) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay-worktrees/gap-meta-computeworkerroundaction/plugin/scripts/worker-driver.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /data/home/yale/work/quay-worktrees/gap-meta-computeworkerroundaction/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)

- run_id：wk-prod-anchor
