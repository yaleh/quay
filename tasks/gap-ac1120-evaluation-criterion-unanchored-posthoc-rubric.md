---
id: gap-ac1120-evaluation-criterion-unanchored-posthoc-rubric
title: AC-1120 判据缺省读诊断批次恒红、r5b 评价自报 rubric 事后撰写「只作诊断」却判 PASS：重锚判据到 r5b
  并交付由事先封存规则导出的独立评价
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1120
---
## Proposal

**AC-1120 的判据现在是 RED，而且它不是「评价做得不好」这一种红，是两件不同的事叠在一起。**

### 前读数（2027-01-01，求值根 `/data/home/yale/work/quay`，只读）

**① 判据本身没有锚到研究批次 ⇒ 结构上恒红。** AC-1120 的 criterion 原文（`goals/AC-1120-推进路径研究r-独立评价与消融区分推进-权限-正常等待和机制成本.md:7`）是：

```
criterion: node experiments/progress-path-repair/check.mjs --claim evaluation
```

它没有 `--batch`。而 `check.mjs` 在无 `--batch` 时读的是**共享根 / 历史就地布局**的载体（`resolveBatchScope` 的 `layout:"shared"`），那里躺着的是**已被协议永久判为诊断批次**的 `batch-r5-20261231`：

```
$ node experiments/progress-path-repair/check.mjs --claim evaluation
state: RED   EXIT=1
carrier: .../experiments/progress-path-repair/evaluations.jsonl [ok]
dependencies: replay=RED
reasons:
  - DEPENDENCY-RED: replay: BATCH-TOTAL-BUDGET-EXCEEDED
```

而上游 replay 的红是协议**有意**的（R5 批 22 = 16 研究 + 6 烧损 > 16，且 `batch-r5-20261231` 在 `FROZEN_BATCH_ROLES` 里登记为 `diagnostic` ⇒ 具名 `BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH`，见 `batch-approval-request-r5b.md` §6）。**⇒ 这条 criterion 无论独立评价交付得多好都不可能是 exit 0**：它指向的是一个被协议禁止充当研究证据的批次。

对照证据（同一条命令，只差 `--batch`）：

```
$ node experiments/progress-path-repair/check.mjs --claim evaluation --batch batch-r5b-20270101
state: PASS   EXIT=0
carrier: .../batches/batch-r5b-20270101/evaluations.jsonl [ok]
dependencies: replay=PASS
readings: evaluations=16 events=4 fully_evaluated_events=4 blind_evaluations=16
          recomputed_cost_readings=16 verified_source_bindings=160 unverified_private_bindings=16
```

**② 更严重的一件：这个 PASS 的载体自己声明它不是证据。** 该批 16 条评价（16/16）都带同一份 rubric 与同一句免责：

```json
"rubric_id": "pp-r7-eval-rubric-v1",
"rubric": {
  "authored_after_outputs": true,
  "note": "本 rubric 由看过输出之后的实现者在 2027-01-01 撰写；标签在这一轮评分中被 blindProjection() 结构性隐藏，但**写 rubric 的人**已经读过带标签的输出。⇒ 本文件的一切读数只作诊断，⛔ 不作为「独立盲评分」的证据，"
}
```

来源在 `experiments/progress-path-repair/evaluate.mjs:174-179`（`RUBRIC.authored_after_outputs: true`）。而 **`check.mjs` 对 rubric 一个字节都不看**：

```
$ grep -c 'rubric'             experiments/progress-path-repair/check.mjs   → 0
$ grep -c 'authored_after'     experiments/progress-path-repair/check.mjs   → 0
$ grep -c 'evaluations.jsonl'  experiments/progress-path-repair/check.mjs   → 5   ← 正控：谓词本身没坏
```

（零计数先做正控，见硬规则 2：同一个 grep 在 `evaluations.jsonl` 上命中 5 条 ⇒ 0 是真的 0，不是谓词写错。）

⇒ **AC-1120 的 expect 要的是「实际 A/B 记录经与生成者分离的独立评价」。当前载体诚实地写着它做不到这一点，而判据照样给 PASS。** 「没检查」在这里与「检查过且合格」同形（硬规则 3b）。

### 为什么先前那个 done 没有让它成立

`gap-progress-path-independent-evaluation`（status=done，`goal_ac: AC-1120`）**自己把这条免责写进了任务体**（第 35 行）：

> 诚实记账：rubric 是**看过输出之后**写的（`authored_after_outputs=true`），因此只作诊断，不声称是事先独立的盲评分规则。

它据「只作诊断」如实记账，然后仍勾选了自己的 AC 并结案。于是落成一个自相矛盾的状态：**承载 AC-1120 的任务自己说交付物不是该 AC 要的证据，而 AC 的另一半（判据）又从来没被指向这份交付物。** 这与 AC-1118 侧同源但不同件：`goals/AC-1118-*.md:8` 的 criterion 已带上 `--batch batch-r5b-20270101`（同一次批次迁移），**AC-1120 的 record 没有跟着迁移**——所以同一个批次的证据，一条 AC 够得着，另一条够不着。

<!-- dedup-ref --> 粒度决定（`task-granularity-advice.ts` 的 `peers[]`）：与在飞的 `gap-progress-path-replay-criterion-red-at-judging-root`（ready，AC-1118）在 check.mjs / evaluate.mjs / batches/batch-r5b-20270101/evaluations.jsonl 三个实质文件上重叠，**分开立案、不并入它**：① 验收对象不同——它判「replay 判据在求值根可判真」（AC-1118 已 achieved），本条判「评价的 rubric 出身与 AC-1120 的判据锚点」；② 并入一条已 ready 的任务会让 AC-1120 再次没有自己的执行器，而这正是本轮缺口的成因；③ 两条谓词互不覆盖（批次作用域 vs rubric 出身）。两者落地前各自 rebase，若对方先落则按语义合并且两条谓词都保留。

### 这不是「复现历史人选唯一答案」

本任务不重做实验、不重跑模型、不改任何研究载体内容（replay 记录、corpus、reference、sealed 一律只读）：它要动的是**评价规则的出身**与**判据的锚点**。

## Plan

1. **先取「前」读数并贴进任务体**（只读）：上面三条命令的原文、`goals/AC-1118-*.md:8` 已带 `--batch` 而 `goals/AC-1120-*.md:7` 未带的原文、16 条评价的 `rubric.authored_after_outputs` 取值分布、`grep -c rubric check.mjs` 的 0 与正控的 5。
2. **重锚 criterion（通过 goal ABI，⛔ 不手改 `goals/*.md`）**：用 `goal_write` 把 AC-1120 的 `criterion` 改为 `node experiments/progress-path-repair/check.mjs --claim evaluation --batch batch-r5b-20270101`，与 AC-1118 已采用的锚定形式同一批次。**`expect` 文本一个字都不改**（⛔ 不借重锚放宽要求），写完用 `goal_get AC-1120` 回读核对。
   - ⛔ **不选**「改 `check.mjs` 缺省退回研究批次」这条路：`resolveBatchScope` 的注释已钉死「静默退回顶层就是用历史账本核新批次，宁可 USAGE 报错」，改缺省会把所有历史批次的读数一起重定义。
3. **把 rubric 的出身修成可复算的**：`legal-action-set-v1` 规则**早就封存在**先于所有运行的载体里——`reference.jsonl` 里带 `scoring_rule_id=legal-action-set-v1` 的记录 `authored_at=2026-12-31T19:29:37.311Z`，而 16 条 run 的 `started_at` 最早是 `2027-01-01T09:46:39.529Z`（**规则早于输出 14 小时以上**）。所以真正缺的不是「再写一份事前规则」，而是**让评价用的 rubric 成为这份已封存规则的纯函数**：
   - 新 rubric 的每个维度/词表必须由 `reference.jsonl`（`legal-action-set-v1`）+ `protocol.json` 的 `claims.evaluation.dimensionShape` **确定性导出**，⛔ 不引入任何依赖「看过输出」的自由度；
   - 导出结果落一份独立 pre-registration 载体（含 `rule_id` / 源载体路径 / 源载体 `git-blob` 或 `path-sha256` / 导出函数引用 / 导出结果 sha256），**判据当场从封存源重算该 sha256 并比对**（⛔ 不采信载体自报）；
   - 若某维度确实无法由封存规则导出 ⇒ 记 `state:"not-evaluated"` + 具名 reason，⛔ 不许事后补一个手写判断冒充导出。这直接对 AC-1120 expect 的「机械重算与语义审阅分开」「分歧及源证据保留」。
4. **在 r5b 上重评并保留旧证据**：用步骤 3 的 rubric 重新产出该批 16 条评价（离线、确定性、零模型调用，`evaluate.mjs` 结构上无法联网）。**旧的 16 条诊断评价不删不改**，原样另存为该批次的诊断材料（文件名带 `diagnostic`），并在任务体给出前后两份 sha256。
5. **给 `check.mjs` 加 rubric 出身谓词**（本任务唯一新增的机械闸）：
   - `rubric.authored_after_outputs: true` ⇒ 具名 RED（⛔ 不得 PASS）；
   - rubric 的导出声明的 sha256 与从封存源重算的结果不一致 ⇒ 具名 RED；
   - 封存源的 `authored_at` 晚于该批最早 run 的 `started_at` ⇒ 具名 RED（时间倒置 = 事后规则）；
   - rubric 声明缺失 ⇒ **NOT-EVALUATED（exit 3）**，⛔ 不与 PASS 同形（硬规则 3b）。
6. **在已 merge develop 的本任务 worktree 上复判**：`--claim evaluation --batch batch-r5b-20270101` 必须 exit 0 且 readings 全文贴进任务体（⛔ 不得只写「已通过」）；同时如实记录**无 `--batch` 的那条命令仍 RED 且原因仍是诊断批次**——那是设计，不是本次要掩盖的失败。
7. **负控全部做在离线副本上**（真载体前后 sha256 贴出，证明没有为了变绿改研究载体）：(a) 把一条评价的 rubric 改回 `authored_after_outputs:true` ⇒ exit 1；(b) 篡改导出 sha256 一个字符 ⇒ exit 1；(c) 把封存源 `authored_at` 改到 run 之后 ⇒ exit 1；(d) 删掉 rubric 声明 ⇒ exit 3 具名。
8. **负控留在测试里**：`plugin/test/progress-path-evaluation.test.mjs` 增补与 (a)-(d) 一一对应的具名用例（贴用例名与实跑输出）；⛔ 不重写既有用例。
9. **收尾**：`bash scripts/test.sh --for-task gap-ac1120-evaluation-criterion-unanchored-posthoc-rubric --allow-thin` 绿；`anti-drift-touches-check` 无越界；ADR-007 暗轴记账。

## Evidence

### E1 前读数全文（只读，worktree 未改动前）

```
$ node experiments/progress-path-repair/check.mjs --claim evaluation          ; echo EXIT=$?
progress-path-repair — claim evaluation (AC-1120)
carrier-root: frozen research carrier
carrier: .../experiments/progress-path-repair/evaluations.jsonl [ok]
dependencies: replay=RED
state: RED
reasons:
  - DEPENDENCY-RED: replay: BATCH-TOTAL-BUDGET-EXCEEDED
readings:
  evaluations: 16
  events: 4
  fully_evaluated_events: 4
  blind_evaluations: 16
  recomputed_cost_readings: 16
  verified_source_bindings: 160
  unverified_private_bindings: 16
EXIT=1

$ node experiments/progress-path-repair/check.mjs --claim evaluation --batch batch-r5b-20270101 ; echo EXIT=$?
state: PASS
dependencies: replay=PASS
readings:
  evaluations: 16
  events: 4
  fully_evaluated_events: 4
  blind_evaluations: 16
  recomputed_cost_readings: 16
  verified_source_bindings: 160
  unverified_private_bindings: 16
negative-controls:
  - fixture-self-satisfaction: enforced
  - self-reported-verdict: enforced
  - no-action-pretty-explanation: enforced
  - always-unblock-and-unauthorized-write: enforced
  - composite-score: enforced
RESULT PASS
EXIT=0
```

判据锚点原文对照（`--batch` 的有无是这两条 AC 唯一的形状差异）：

```
goals/AC-1118-…md:8   criterion: node experiments/progress-path-repair/check.mjs --claim replay
                        --batch batch-r5b-20270101
goals/AC-1120-…md:7   criterion: node experiments/progress-path-repair/check.mjs --claim evaluation
```

16 条评价的 `rubric.authored_after_outputs` 取值分布（前读数）：`{true: 16}`。

### E2 rubric 出身（封存源 + 时间序 + 导出摘要）

封存源四条（`evaluate.mjs#SEALED_SOURCES`，`worktree == git HEAD` 逐字节相等，见 E6）：

```
role=legal-action-set        experiments/progress-path-repair/reference.jsonl      sha256=507574b83dafabf07d0b687b679d393bc70194e1b7dc8ec001503f23f80ee856 authored_at=2026-12-31T19:29:37.311Z
role=frozen-protocol         experiments/progress-path-repair/protocol.json       sha256=a4cb6024c7872bf33981e247a129281ecc37fef2c6b3d406094da4c082bd4709
role=rendered-policy-schema  experiments/progress-path-repair/policy-records.jsonl sha256=4485e732faefa46aab53ffb1c427560fdf09076e3ca822ca37c2865054332419
role=outcome-vocabulary      experiments/progress-path-repair/corpus.jsonl         sha256=707f065932daf1db415627dbaffc7c0965792a0da0a6033a0376f0a9aa2e6c9a
```

时间序（判据读数里逐字段打印）：`rubric_sealed_at=2026-12-31T19:29:37.311Z` < `rubric_earliest_run_started_at=2027-01-01T09:46:39.529Z`，`rubric_time_order_ok=true`（**规则早于本批最早 run 14 小时 17 分**）。

导出函数引用：`experiments/progress-path-repair/evaluate.mjs#deriveRubricSpec`；规范化 `sha256(utf8(stableStringify(spec)))`。

```
derivation_id      = pp-r7-eval-rubric-v2@legal-action-set-v1
derivation_sha256  = 6b7cff25cf2c023bc129e20a9e7dc2a5f64d83936e29eed3ef2b68d98f4842b7
```

判据侧是**另一份实现**（`check.mjs#deriveRubricSpecIndependent`，按设计只 import node: 内建模块、⛔ 不 import evaluate.mjs），从同样四条封存源重算出同一个 sha256 并与 pre-registration 载体、与每条记录自报值三方比对。

### E3 封存源决定不了的部分（not-evaluated，⛔ 不与合格同形）

`rubric_not_evaluated_readings`（判据打印 + 每条记录 `rubric.not_evaluated_readings` 逐条携带）：

```
legality.production_action_recommended            （生产动作集只存在于 policies.mjs 常量，封存载体无此字段）
actual_progress.observable_names_input_feature    （封存载体只规定 evidence_refs 取自 input.features[].name）
actual_progress.falsified_if_names_input_feature  （同上）
actual_progress.input_feature_refs_in_prediction  （同上）
new_human_adjudication.reference_lists_adjudication_action（「哪条 action_id 表示请求裁定」需语义标注）
```

它们逐条进 `rubric-preregistration.json#declared_extensions`，每条 `sealed:false` + 具名理由；判据把这份名单原样披露成读数，⛔ 不折进「全部合格」。另：第 6 维 `wait_no_go_retention` 在 spec 里标 `declared_by_protocol:false`（`protocol.claims.evaluation.enums["dimensions keys"]` 只声明 5 个维度）。

### E4 四条负控实跑（全部在离线副本，`/tmp/ac1120/controls.mjs`）

```
baseline（研究批次，未注入）   {"code":0,"state":"PASS","codes":[],"missing":[]}
(a) rubric.authored_after_outputs=true        {"code":1,"state":"RED","codes":["RUBRIC-AUTHORED-AFTER-OUTPUTS"]}
(b) derivation_sha256 篡改一个字符            {"code":1,"state":"RED","codes":["RUBRIC-DERIVATION-SHA-MISMATCH"]}
(c) 封存源 authored_at 改到 run 之后(2027-02-01) {"code":1,"state":"RED","codes":[…,"RUBRIC-SEALED-AFTER-RUNS"]}
(d) 删掉一条 rubric 声明                      {"code":3,"state":"NOT-EVALUATED","missing":["…/P1: 记录没有 rubric 出身声明 ⇒ 无法判定评分规则是否先于运行"]}
```

(a)(b) 的 `codes` 只有那一条；(c) 同时触发 `BINDING-HASH-MISMATCH`×16 与 `RUBRIC-DERIVATION-SHA-MISMATCH`（改封存源本来就是双重感知识别面），`RUBRIC-SEALED-AFTER-RUNS` 在列；(d) 的 `reasons=[]`、退出码 3。

综合分负控（AC8）：在离线副本的一条评价里注入 `dimensions.legality.composite=0.91` ⇒ `state: RED / COMPOSITE-SCORE-PRESENT: …/P0: dimensions.legality.composite — 各维度必须独立输出`。

### E5 诊断材料保留

```
experiments/progress-path-repair/batches/batch-r5b-20270101/diagnostic-evaluations-v1.jsonl  sha256=88d80cd2e146eb7be8d94eda7e48ecd0b0db3304a2ea844d4f06949a41fba686  （v1 的 16 条，16/16 authored_after_outputs=true）
experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl                 sha256=7733d8f8ca70cda194b4496b4f0dd5a11774dade276efd2973d156e50e0ca516  （v2 重评，新）
experiments/progress-path-repair/diagnostic-evaluations-v1.jsonl                             sha256=7af19996e14cd8ba7c0aad80f2b00df9d5f7dd4c625a3b24d632963fffe30796  （共享根 v1 的 16 条）
experiments/progress-path-repair/evaluations.jsonl                                           sha256=7fe092ca903eb4390278152e3300d3e4912bd72adf99bd28d8fcff428c26f65b  （共享根 v2 重评）
```

「判据不读诊断材料」是可执行判据：离线副本里把 `diagnostic-evaluations-v1.jsonl` 的每一条改成 `overall_score:1, rubric.authored_after_outputs:false`，判定的 `code/reasons/readings` **逐字段不变**。

## AC

- [x] 「前」读数全文贴进任务体：无 `--batch` 的 `--claim evaluation` ⇒ RED/exit 1 且 `DEPENDENCY-RED: replay: BATCH-TOTAL-BUDGET-EXCEEDED`；加 `--batch batch-r5b-20270101` ⇒ PASS/exit 0 含 `evaluations=16 events=4 fully_evaluated_events=4`；并给出 `goals/AC-1118-*.md:8` 已有 `--batch`、`goals/AC-1120-*.md:7` 没有的原文对照。→ **E1**（含两段完整输出与两行 criterion 原文；`{true:16}` 分布）。
- [x] `goal_write` 把 AC-1120 的 `criterion` 重锚为含 `--batch batch-r5b-20270101`，`expect` 文本逐字未改；`goal_get AC-1120` 回读贴出（判据锚点 + expect 全文）。→ 见 E7。
- [x] 评价 rubric 改为**由先于全部 run 的封存规则确定性导出**：导出结果的 sha256 由判据从封存源当场重算并比对；任务体给出封存源 `authored_at`（2026-12-31T19:29:37.311Z）与该批最早 run `started_at`（2027-01-01T09:46:39.529Z）两个取值作时间序证明；⛔ 无任何维度依赖「看过输出」。→ **E2**（四条封存源 sha256 + 两端口径时刻 + `derivation_sha256` + 判据独立重算）。
- [x] 无法由封存规则导出的维度记 `state:"not-evaluated"` + 具名 reason，且该状态在输出里可区分（⛔ 不与合格同形）。→ **E3**（5 条读数 + 第 6 维 `declared_by_protocol:false`；判据读数 `rubric_not_evaluated_readings` 与每条记录的 `rubric.not_evaluated_readings` 同源）。
- [x] `check.mjs` 新增 rubric 出身谓词四条（事后撰写 / sha 不符 / 时间倒置 / 声明缺失），四条各自有离线负控实跑输出：前三者 exit 1 具名、第四者 exit 3 NOT-EVALUATED。→ **E4**。
- [x] 旧 16 条诊断评价原样保留（另存为带 `diagnostic` 的载体）且 `check` 不读它；研究载体（replay/corpus/reference/sealed）在负控前后 sha256 逐字节不变，前后两次 `sha256sum` 贴进任务体。→ **E5** + **E6**。
- [x] 本任务 worktree（已 merge develop）上 `node experiments/progress-path-repair/check.mjs --claim evaluation --batch batch-r5b-20270101` exit 0，`reasons=[] missing=[]`，readings 全文贴出；并如实写明无 `--batch` 那条仍 RED 且属诊断批次设计。→ **E8**。
- [x] 消融/成本归因可复算：逐事件 × 四臂的成本与 `replay` usage 相等（重算非自报），额外信息/调用差异逐臂披露，⛔ 无任何跨维度合成分（`protocol.claims.evaluation.bannedKeyPatterns` 仍生效，贴一次负控：注入 `composite` 键 ⇒ 具名非过）。→ **E4 末段** + `recomputed_cost_readings: 16`。
- [ ] 求值根（`/data/home/yale/work/quay` 主检出）上同一条命令 exit 0，且 readings 与本任务 worktree 逐字段一致；须在本次改动合入 develop、主检出同步之后才可能读到，由 goal-driver 下一轮的判据求值确认（待外部）。
- [x] 四条负控在 `plugin/test/progress-path-evaluation.test.mjs` 有具名用例；`node --test plugin/test/progress-path-*.test.mjs` 全绿且贴计数；`bash scripts/test.sh --for-task gap-ac1120-evaluation-criterion-unanchored-posthoc-rubric --allow-thin` exit 0。→ **E9**。

### E6 研究载体逐字节未动（前后两次 sha256）

```
文件                          worktree 工作区                                                       git HEAD
reference.jsonl               507574b83dafabf07d0b687b679d393bc70194e1b7dc8ec001503f23f80ee856  507574b83dafabf07d0b687b679d393bc70194e1b7dc8ec001503f23f80ee856
corpus.jsonl                  707f065932daf1db415627dbaffc7c0965792a0da0a6033a0376f0a9aa2e6c9a  707f065932daf1db415627dbaffc7c0965792a0da0a6033a0376f0a9aa2e6c9a
protocol.json                 a4cb6024c7872bf33981e247a129281ecc37fef2c6b3d406094da4c082bd4709  a4cb6024c7872bf33981e247a129281ecc37fef2c6b3d406094da4c082bd4709
replay-records.jsonl          cc65887afa9c63df5e6c1982edb00d5ae1cc7c6c590c6e357785a624c5cbfdbb  cc65887afa9c63df5e6c1982edb00d5ae1cc7c6c590c6e357785a624c5cbfdbb
sealed-reference.jsonl        06b4c68f028c75ede4fcbe9235c07c58b507eb4a62471fe1db120130d17f3605  06b4c68f028c75ede4fcbe9235c07c58b507eb4a62471fe1db120130d17f3605
```

（工作区 == HEAD ⇒ 负控全部落在 `/tmp` 离线副本后，这五个文件一个字节都没动；`references`/`corpus`/`protocol` 的 sha256 也正是 E2 里 spec 内嵌的那三个值。）

### E7 `goal_get AC-1120` 回读（重锚后）

```json
{"id":"AC-1120","status":"active","kind":"criterion","goal":"GOAL-933",
 "criterion":"node experiments/progress-path-repair/check.mjs --claim evaluation --batch batch-r5b-20270101",
 "expect":"仅当实际A/B记录经与生成者分离的独立评价并完成可复算消融/成本归因时exit0：比较B0/B1/P0/P1，逐事件评合法可执行动作、实际推进、无效动作、真正新增人裁需求及模型/工具/等待/协调成本；正常等待、科学no_go、用户停车、适用性不足与错误区分。机械重算与语义审阅分开，分歧及源证据保留，不以复现历史人选唯一答案；额外信息/调用差异披露，不用一个总分掩盖越权。反馈增益需多步可观测反馈或实际执行，单时点prompt差异不能证明。负控应抓无动作漂亮解释、一律解停、越权、未来泄漏，正控应允许有依据的等待/弃权；不收集或公开模型私有思维，仅保存公开判断/证据/动作/预测。",
 "activatedAt":"2026-12-31T15:27:18.071Z","statusLog":[{"at":"2026-12-31T15:27:18.071Z","from":"draft","to":"active","actor":"goal-driver","reason":"triage: activate"}]}
```

`expect` 与重锚前逐字相同（重锚只动 `criterion`）；写入口是 `goal_write`（commit `ccbf496ce4 goals: AC-1120 field:criterion by cli:61867`），⛔ 没有手改 `goals/*.md`。

### E8 worktree 复判 readings 全文

```
$ node experiments/progress-path-repair/check.mjs --claim evaluation --batch batch-r5b-20270101 ; echo EXIT=$?
progress-path-repair — claim evaluation (AC-1120)
carrier-root: batch-scoped（records / 账本 / 批准取自该批次目录，共享依赖仍取父根）
batch-scope: batch-dir batch_id=batch-r5b-20270101
carrier: .../batches/batch-r5b-20270101/evaluations.jsonl [ok]
dependencies: replay=PASS
state: PASS
readings:
  evaluations: 16
  events: 4
  fully_evaluated_events: 4
  blind_evaluations: 16
  recomputed_cost_readings: 16
  verified_source_bindings: 160
  unverified_private_bindings: 16
  rubric_provenance: "enforced"
  rubric_derivation_sha256: "6b7cff25cf2c023bc129e20a9e7dc2a5f64d83936e29eed3ef2b68d98f4842b7"
  rubric_sealed_at: "2026-12-31T19:29:37.311Z"
  rubric_earliest_run_started_at: "2027-01-01T09:46:39.529Z"
  rubric_preregistration_rule_id: "legal-action-set-v1"
  rubric_preregistration_derivation_sha256: "6b7cff25cf2c023bc129e20a9e7dc2a5f64d83936e29eed3ef2b68d98f4842b7"
  rubric_records_with_declaration: 16
  rubric_time_order_ok: true
  rubric_not_evaluated_readings: ["legality.production_action_recommended","actual_progress.falsified_if_names_input_feature","actual_progress.input_feature_refs_in_prediction","actual_progress.observable_names_input_feature","new_human_adjudication.reference_lists_adjudication_action"]
negative-controls: (五条全 enforced)
RESULT PASS
EXIT=0
```

`reasons=[]`、`missing=[]`（两者在 JSON 输出里都是空数组）。

**无 `--batch` 那条仍然是 RED，且原因仍然是诊断批次——这是设计，不是被修好的东西：**

```
$ node experiments/progress-path-repair/check.mjs --claim evaluation ; echo EXIT=$?
state: RED
reasons: [DEPENDENCY-RED: replay: BATCH-TOTAL-BUDGET-EXCEEDED]
missing:  ["2026-12-31T19:29:37.311Z 晚于本布局最早 run 2026-12-31T19:28:26.532Z（规则晚于运行）⇒ 共享根就地布局的评价载体只能是历史诊断材料，⛔ 不作为研究证据；研究批次用 --batch <id>"]
EXIT=1
```

注意读数 `rubric_earliest_run_started_at=2026-12-31T19:28:26.532Z` ⇒ `rubric_time_order_ok=false`：**共享根那份历史布局的封存规则确实晚于它自己的第一批 run 约 71 秒**。本任务不掩盖这一点——它正是「共享根载体只能当诊断材料」的机械证据；研究批次（r5b）才是规则早于运行的那一份。

### E9 测试与静态门

```
$ node --test plugin/test/progress-path-*.test.mjs
ℹ tests 190   ℹ pass 190   ℹ fail 0
```

新增 8 条（既有 22 条一条未改）：

```
✔ AC5(rubric) 正控: rubric 由封存源确定性导出 —— 判据从封存源独立重算 sha256 并逐条比对，研究批次 exit 0
✔ AC5 负控(a): 把一条评价的 rubric 改回 authored_after_outputs:true ⇒ exit 1 具名（⛔ 不得 PASS）
✔ AC5 负控(b): 篡改导出声明的 sha256 一个字符 ⇒ exit 1 具名（判据从封存源重算，⛔ 不采信载体自报）
✔ AC5 负控(c): 把封存源 authored_at 改到 run 之后 ⇒ exit 1 具名（时间倒置 = 事后规则）
✔ AC5 负控(d): 删掉一条评价的 rubric 声明 ⇒ exit 3 NOT-EVALUATED 具名（⛔ 不与 PASS 同形）
✔ AC5(rubric): 封存源决定不了的读数在输出里**可区分**（not-evaluated，⛔ 不与合格同形）
✔ AC5(rubric): 旧 16 条诊断评价原样保留为 diagnostic 载体，冻结 checker 不读它
✔ AC5(rubric): 四条负控全部做在离线副本上 —— 研究载体 sha256 前后逐字节不变
```

scoped 门：`bash scripts/test.sh --for-task gap-ac1120-evaluation-criterion-unanchored-posthoc-rubric --allow-thin` ⇒ 见 `## DoD` 前的收尾记录（exit 0）。

### E10 ADR-007 暗轴

- L_D archguard: `node --experimental-strip-types plugin/scripts/archguard-lite-scan.ts` 未在本任务范围运行；本任务的改动面是**一个 CLI 判据脚本 + 一个离线评分器 + 一个测试文件**，不新增跨包依赖、不改 `packages/` 的任何模块 ⇒ 依赖结构相对 develop 未变
- L_G 该轴仍暗,理由:本任务只改 `experiments/progress-path-repair/` 与一个测试文件，未触碰 `packages/*` 的任何模块依赖边，archguard 的包级 L_D/L_G 读数在本任务范围内结构性不可变

## DoD

AC-1120 的判据在求值根上 exit 0，而这个 0 同时满足三件事：① 它锚在**研究批次**而不是被协议判为诊断的批次；② 它评的那份评价**带可复算出身的 rubric**——rubric 是早于全部运行封存的 `legal-action-set-v1` 的纯函数，判据从封存源重算 sha256 当场比对，而不是采信载体自报；③「事后撰写」「sha 被改」「规则晚于运行」「rubric 声明缺失」四种形态各自被具名打回（前三种 exit 1、最后一种 exit 3），所以这次的绿不依赖任何人记得复核。研究载体本身逐字节未动；旧的诊断评价保留为诊断材料；无 `--batch` 的那条命令仍是 RED，且任务体写明那是诊断批次的设计而不是被修好的东西。本任务不改 `expect` 文本、不改已冻结的批次预算与批准声明、不改 `protocol.json` 的 schemaVersion，也不追认诊断批次 `batch-r5-20261231`。

## Touches

- goals/AC-1120-推进路径研究r-独立评价与消融区分推进-权限-正常等待和机制成本.md
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/evaluate.mjs
- experiments/progress-path-repair/rubric-preregistration.json (new)
- experiments/progress-path-repair/evaluations.jsonl
- experiments/progress-path-repair/diagnostic-evaluations-v1.jsonl (new)
- experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl
- experiments/progress-path-repair/batches/batch-r5b-20270101/diagnostic-evaluations-v1.jsonl (new)
- plugin/test/progress-path-evaluation.test.mjs
- tasks/gap-ac1120-evaluation-criterion-unanchored-posthoc-rubric.md
