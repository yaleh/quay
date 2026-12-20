---
id: gap-meta-cost-decomposition
title: P1 META-COST-DECOMPOSITION：readingsDigest vs incremental Findings 的成本分解
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P1
  schema: execution
depends_on:
  - gap-opt-exposure-audit
goal_ac: AC-966
---
## Proposal

AC-966 记录的是 finding 执行数 360→82，但这不是 LLM 调用次数的减少；需要把 pre-LLM readingsDigest 与 post-LLM incremental Findings 分开，结合 GOAL-921 的 ready-pool 成本改造，拆出真实调用次数/token/耗时、重复分析和遗漏风险。前置增量是否可行只作建议，不在本任务实施。

<!-- dedup-ref --> 已有 `gap-meta-incremental-finding-fingerprint`（AC-966）、GOAL-921 的 `gap-ready-pool-apply-overhead-ab-rerunnable-carrier`/`gap-ac995`/`gap-ac996`/`gap-ac998` 相关任务；本任务不重复实现增量，只做成本分解与遗漏风险。

## Plan

1. 读取 meta/goal/quality round 载体、routine findings、GOAL-921 的 A/B 载体与调用日志；区分 readingsDigest（pre-LLM）与 incremental Findings（post-LLM）。
2. 统计真实 LLM 调用次数、token、耗时、重复分析次数、遗漏风险；给出 n、P50/P95、分母/单位。
3. 复核 AC-966 的 360→82 口径，明确它衡量的是 finding 执行而非 LLM 调用。
4. 评估前置增量（pre-LLM 过滤）在现有机制上是否可能，列出条件/风险/预期收益（仅建议）。
5. 产出 `docs/analysis/goal918-meta-cost.json`；`scripts/analysis/goal918-meta-cost.mjs --check` 校验阶段分解、调用/token/时间、n、覆盖、建议边界。

## Acceptance Criteria

- [x] `node scripts/analysis/goal918-meta-cost.mjs --check` exit 0；JSON 分开 readingsDigest 与 incremental Findings，含真实调用次数/token/耗时、重复分析、遗漏风险、n、单位、建议边界。
  - 实测 2026-12-20（worktree `/home/yale/work/quay-worktrees/gap-meta-cost-decomposition`）：`node scripts/analysis/goal918-meta-cost.mjs --check` exit 0 → `PASS on the in-repo readings (meta executions 334, LLM attempted 219, skip rate 0.3458, AC-966 360→82 finding executions, replay verdict maintain)`；同一命令如实打印 4 条 `NOT-EVALUATED`（worktree 的 `.quay` 无 meta/goal/quality round 载体、无 ready-pool A/B 载体 ⇒ 不冒充重读）。强臂 `--check --carriers /data/home/yale/work/quay/.quay` exit 0：4 个 round/ findings 载体按**同一闭窗**重推并逐项 diff（meta executions 334 / judged 210 / skipped 111 / attempted 219 / skipRate 0.3458 / durations n），2 个 GOAL-921 点载体按 sha256 对上。
  - 分离口径（JSON 键）：pre-LLM = `rings.meta.digestGate`（evaluated=321、skipped=111、skipRate=0.3458、`wakeCause.state="not-evaluated"` + lowerBounds）；post-LLM incremental = `rings.meta.incrementalFindingsFlag`（readings=210、enabled=0、disabled=210、disabledReason=「flag off: production default stays off until AC5's tasks/h window passes」）与 `duplicates.replay`（360/82/278、verdict=maintain）。
  - 调用/耗时：`rings.meta.llm`（attempted=219 = judged 210 + failedAfterSpawn 9；failedBeforeLlm 4 单列不计入 LLM；perDay=31.29，分母 coveredHours=168）；`durations`（judged n=210 P50=587142ms P95=1112149ms；skippedByDigest n=111 P50=411057ms P95=521821ms；deltaMedianMs=176085，字段自述「非配对的同轮测量」）。token：`tokens.openSemanticDiscovery.state="measured"`（n=23、modelCalls=201、input P50=644457/P95=884294/sum=14,243,839、output P50=50743/P95=87049/sum=1,243,882、cost_usd=122.00、zeroUsageRounds=1 单列）；`tokens.meta`/`tokens.goal`/`tokens.qualityOtherRoutines` 均为 `not-evaluated` 且各带 reason（⛔ 不写 0）。
  - n/单位/分母：`units` 六项（durationMs / call / skipRate / token / findingInstance / round），每项带 unit、statistic、denominator；每个数值组旁边带自己的 n，P50/P95 为 nearest-rank 且 `--check` 校验 P50≤P95。
  - 重复分析与遗漏风险：`duplicates.replay`（instances=360、duplicate=278、full−incremental=278 恒等式；roundsWithExecution 128→41；semanticRoundsReduction=0.6797；wallP95Reduction=-0.0054）；`missedRisk.digestExclusions` 9 条逐条（field/inDigest=false/why/riskOfMissing），`missedRisk.notEvaluatedRisks` 2 条各带 reason，`missedRisk.incrementalScan` 四条已处理臂（evidence-change/reopen/collision/rule-version-rebase）+ productionOff=measured。
  - 建议边界：`recommendations` 3 条全部 `status="recommendation-only"`、`implemented=false`，R2（前置增量）的 `expectedBenefit.state="not-evaluated"`（wake cause 未记录 ⇒ 可跳人群无读数），每条带 non-empty conditions/risks/boundary（`--check` 强制）。
  - 负臂（可假）：13 个单字段变异逐个 exit 1 并点名——删 `digestExclusions`→「no digest exclusions enumerated」；`ac966Reading.metric="llm-invocations"`→「≠ finding-executions」；`tokens.meta={state:"measured",n:0}`→「is measured with n=0」；`identity.holds=false`→「does not hold」；`skipRate=0.5`→「≠ skipped/321」；finding 改 `conclusion`→「presented as conclusion, not hypothesis」；recommendation 改 `implemented=true`；`methodLimits=[]`；judged P50/P95 互换→「P50 > P95」；`productionSource.state="incomplete"`；`duplicates.replay.instances=361`→「corpus findings 361 ≠ 360」；`duplicate=999`；一条 exclusion 去掉 why。每次后 artifact 逐字节还原（`sha256 36a0626a087dac82becf806e02813a86dee00c31ef79c008ed105bd17c08738d`）。强臂篡改 `judged+1` → 5 条 violation（含 `executions.total: artifact 335 ≠ live 334`）。
- [x] AC-966 的 360→82 被明确读成 finding 执行数，不作为 LLM 调用减少。
  - `ac966Reading.metric="finding-executions"`、`notMetric="llm-invocations"`、full=360、incremental=82、duplicate=278，且 `statement` 同时写明「finding」与「not … LLM」（`--check` 强制这两个词都在）。逐字来源：`docs/analysis/meta-incremental-replay.json`（`full.executions=360`、`incremental.executions=82`、`equivalence.equal=true`、`unionFindings=59`、`verdict="maintain"`）与 AC-966 载体任务体同一物理行的读数（`tasks/gap-meta-incremental-finding-fingerprint.md`：「360 条实例中 278 条判 duplicate 不执行、82 条执行」）；两处都在 `--check` 每轮重读，任一漂移即红（实测把 artifact 的 360 改 359 → 红）。
  - 结论边界：该读数只属于 L3（finding 执行层）；它的 LLM 面是间接的（semantic rounds −68.0%），且 wall P95 只 −0.54%，生产开关关闭（210/210 disabled）⇒ 生产未实现该节省、也未承担该风险。

## DoD

- [x] 能回答「成本下降发生在哪一层、是否以遗漏风险为代价」；前置增量只作建议。
  - 答案在 artifact `answer.verdict`（逐层带读数）：L0 机械读数半是 meta ring 的最大经常性成本（跳过 LLM 的轮 P50 411s，n=111；判读轮 P50 587s，n=210；中位数差 176s 只是 LLM 半的非配对估计）；goal ring 仅 criteria 相位 P50 776860ms（n=163；criterionCount P50=75、max=84）；L0b 每 tick 固定开销已由 GOAL-921 S1 落地（ready-pool `--apply` 30310ms/7239 git spawns → 949ms/27，parity 8 keys mismatch 0）；L1 digest 闸在 111/321 次判定上跳过 LLM（34.6%）；L2 LLM attempt 219；L3 = AC-966 的 278/360 finding 执行不重跑（回放语料，生产关）。
  - 代价：`missedRisk` 枚举 9 个**不进摘要**的读数维度（计数/时间/推荐文本/结算结果等）与各自 riskOfMissing；judged 轮的 wake cause 未被记录（0/210 带 digest，只能由 skip 锚得到下限 changeWoken≥32、floorWoken≥1）；incremental 的四类可沿用性风险（evidence-change/reopen/collision/rebase）在代码上有独立结局。
  - 前置增量：R2 仅 `recommendation-only`、`implemented=false`，条件三条（先记录 wake cause、每维需内容寻址身份、需回放等价载体），风险两条（pre-LLM 跳过完全隐藏读数；机械半才是主成本），预期收益 `not-evaluated`（没有 wake cause 读数就没有可跳过人群的规模）。
- [x] 不改生产配置、不改阈值、不发起高负载实验；初步发现仅作待核对假设。
  - 本分支只新增 2 个文件（`scripts/analysis/goal918-meta-cost.mjs`、`docs/analysis/goal918-meta-cost.json`），commit `22a968bc6`；`.quay/config.yml`、`drivers.yml`、`profiles.yml`、`goals/*.md`、既有 A/B 产物一律未动，未启动 driver/worker、未重跑 A/B、未跑高负载实验。
  - `findings` 三条全部 `status="hypothesis"` 且各带 non-empty `needsVerification`（`--check` 强制；实测改 `conclusion` → 红）。F1（机械半主导）自述「两组是不同轮，非配对测量，未做 `--no-llm` 对照」；F2/F3 的边界写在 `needsVerification`。

## Axes (ADR-007)

该轴仍暗,理由:本任务只新增一个只读叶子仪器（scripts/analysis/goal918-meta-cost.mjs）与其 JSON 产物——它不 import 任何生产模块，也没有任何生产模块 import 它（不进 plugin/scripts 的 L_D 闭包），不改生产路径、不改任何阈值；本轮未取 archguard 的 L_D/L_G 数值读数。

## Touches

- scripts/analysis/goal918-meta-cost.mjs (new)
- docs/analysis/goal918-meta-cost.json (new)
- tasks/gap-meta-cost-decomposition.md

## Evidence

**产物（2 个新文件，可独立重跑）：**

- `scripts/analysis/goal918-meta-cost.mjs`：`--rebuild`（按闭窗重测载体并写 artifact）/ `--check`（校验 artifact + 仓内交叉读数 + 可读载体逐项重推）/ `--check --carriers <dir>`（强臂：对同一闭窗重推 4 个 round 载体与 2 个点载体）。
- `docs/analysis/goal918-meta-cost.json`：`windows.measured`（2026-12-13T00:00Z..2026-12-20T00:00Z，168h，UTC 与 UTC+8 双渲染，`why` 记录选窗理由）、`sources[]`（每源 sha256/bytes/records/parseErrors/`coverage`）、`units`、`layers.definition`（L0/L0b/L1/L2/L3）、`rings.{meta,goal,quality,findings}`、`tokens`、`duplicates`、`goal921`、`missedRisk`、`ac966Reading`、`answer`、`recommendations`、`findings`、`methodLimits`、`adr007`。

**方法（可被独立重跑的部分）：**

- 闭窗是字面常量（`MEASURED_WINDOW`）：载体增长时窗口不能漂，否则 artifact 不可复核。每源 `coverage` 自报：meta/quality/routine-findings `full`；goal-round `partial`（首条记录 2026-12-16T15:11Z，head 缺 87.19h，读数只取其覆盖小时，⛔ 不回填、不丢弃）。
- meta 执行恒等式每轮校验：`executions = judged + skippedByDigest + mechanicalOnly + failedBeforeLlm + failedAfterSpawn`（本轮 334 = 210+111+0+4+9）。无 `meta-driver` Fact 的 4,592 个 driver tick 不是执行、不入任何计数。
- LLM 调用只在「载体证明 probe 已 spawn」时计：judged（verified 且无 `semantic` 字段）+ spawn 之后的失败（`unparseable probe output`、`probe 违约`）；`readings failed` 在 spawn 之前，单列不并入。
- digest 闸的 wake cause **未评估**（如实）：成功判读轮的 `value` 由 `base` 构造且 `base` 不含 `digest`，所以 `digest` 只出现在跳过/失败轮。用「skip 锚点」可推下限：跨段 digest 变 ⇒ 至少 1 条 change-woken；不变 ⇒ 最后一条 floor-woken；J>1 其余未知（本轮 segments=33、exact=9、changeWoken≥32、floorWoken≥1、pendingAtEnd=0）。
- 摘要词汇是声明表（`DIGEST_PARTS`）并在每次 `--check` **锚定到生产源码**：每条 anchor 必须字面出现在 `plugin/scripts/meta-driver.ts` / `meta-parking-readings.ts` / `meta-goal-outcome-disposition.ts` 之一；`missedRisk.digestExclusions` 9 条是**不进摘要**的维度（计数/时间/推荐文本/结算结果等），每条带 why 与 riskOfMissing。
- token 只在一个例程上被记录（`open-semantic-discovery` 的 `tokens{input,output}` + `model_calls` + `cost_usd`），其余三组 `not-evaluated`；`{input:0,output:0}` 的轮单列为 zeroUsageRounds，⛔ 不混进分位。

**读数边界（`methodLimits`，不藏起来）：**

- meta/goal 载体积不出 token（只记 wall 与结局）；`durationMs` 是整轮（机械读数 + LLM 半），「judged−skipped 中位数差」不是同轮配对测量，本轮按任务禁令未做 `--no-llm` 对照。
- meta 载体多次重启（run_id 恒 `mt-prod-anchor`，pid 变化）；goal 载体起点晚于闭窗起点 ⇒ 该环读数按覆盖小时计。
- AC-966 的 360/82 来自冻结的 128 轮回放语料，不是生产读数；生产旗标关闭（210/210 disabled），artifact 里的 `0` 不重跑是**实测零**，不是缺值。
- GOAL-921 两个 A/B 是点载体快照（非时序），只读方向与 parity，不重跑。
