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
3. **把 rubric 的出身修成可复算的**：`legal-action-set-v1` 规则**早就封存在**先于所有运行的载体里——`reference.jsonl` 全 7 条 `scoring_rule_id=legal-action-set-v1`、`authored_at=2026-12-31T19:29:37.311Z`，而 16 条 run 的 `started_at` 最早是 `2027-01-01T09:46:39.529Z`（**规则早于输出 14 小时以上**）。所以真正缺的不是「再写一份事前规则」，而是**让评价用的 rubric 成为这份已封存规则的纯函数**：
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

## AC

- [ ] 「前」读数全文贴进任务体：无 `--batch` 的 `--claim evaluation` ⇒ RED/exit 1 且 `DEPENDENCY-RED: replay: BATCH-TOTAL-BUDGET-EXCEEDED`；加 `--batch batch-r5b-20270101` ⇒ PASS/exit 0 含 `evaluations=16 events=4 fully_evaluated_events=4`；并给出 `goals/AC-1118-*.md:8` 已有 `--batch`、`goals/AC-1120-*.md:7` 没有的原文对照。
- [ ] `goal_write` 把 AC-1120 的 `criterion` 重锚为含 `--batch batch-r5b-20270101`，`expect` 文本逐字未改；`goal_get AC-1120` 回读贴出（判据锚点 + expect 全文）。
- [ ] 评价 rubric 改为**由先于全部 run 的封存规则确定性导出**：导出结果的 sha256 由判据从封存源当场重算并比对；任务体给出封存源 `authored_at`（2026-12-31T19:29:37.311Z）与该批最早 run `started_at`（2027-01-01T09:46:39.529Z）两个取值作时间序证明；⛔ 无任何维度依赖「看过输出」。
- [ ] 无法由封存规则导出的维度记 `state:"not-evaluated"` + 具名 reason，且该状态在输出里可区分（⛔ 不与合格同形）。
- [ ] `check.mjs` 新增 rubric 出身谓词四条（事后撰写 / sha 不符 / 时间倒置 / 声明缺失），四条各自有离线负控实跑输出：前三者 exit 1 具名、第四者 exit 3 NOT-EVALUATED。
- [ ] 旧 16 条诊断评价原样保留（另存为带 `diagnostic` 的载体）且 `check` 不读它；研究载体（replay/corpus/reference/sealed）在负控前后 sha256 逐字节不变，前后两次 `sha256sum` 贴进任务体。
- [ ] 本任务 worktree（已 merge develop）上 `node experiments/progress-path-repair/check.mjs --claim evaluation --batch batch-r5b-20270101` exit 0，`reasons=[] missing=[]`，readings 全文贴出；并如实写明无 `--batch` 那条仍 RED 且属诊断批次设计。
- [ ] 消融/成本归因可复算：逐事件 × 四臂的成本与 `replay` usage 相等（重算非自报），额外信息/调用差异逐臂披露，⛔ 无任何跨维度合成分（`protocol.claims.evaluation.bannedKeyPatterns` 仍生效，贴一次负控：注入 `composite` 键 ⇒ 具名非过）。
- [ ] 求值根（`/data/home/yale/work/quay` 主检出）上同一条命令 exit 0，且 readings 与本任务 worktree 逐字段一致；须在本次改动合入 develop、主检出同步之后才可能读到，由 goal-driver 下一轮的判据求值确认（待外部）。
- [ ] 四条负控在 `plugin/test/progress-path-evaluation.test.mjs` 有具名用例；`node --test plugin/test/progress-path-*.test.mjs` 全绿且贴计数；`bash scripts/test.sh --for-task gap-ac1120-evaluation-criterion-unanchored-posthoc-rubric --allow-thin` exit 0。

## DoD

AC-1120 的判据在求值根上 exit 0，而这个 0 同时满足三件事：① 它锚在**研究批次**而不是被协议判为诊断的批次；② 它评的那份评价**带可复算出身的 rubric**——rubric 是早于全部运行封存的 `legal-action-set-v1` 的纯函数，判据从封存源重算 sha256 当场比对，而不是采信载体自报；③「事后撰写」「sha 被改」「规则晚于运行」「rubric 声明缺失」四种形态各自被具名打回（前三种 exit 1、最后一种 exit 3），所以这次的绿不依赖任何人记得复核。研究载体本身逐字节未动；旧的诊断评价保留为诊断材料；无 `--batch` 的那条命令仍是 RED，且任务体写明那是诊断批次的设计而不是被修好的东西。本任务不改 `expect` 文本、不改已冻结的批次预算与批准声明、不改 `protocol.json` 的 schemaVersion，也不追认诊断批次 `batch-r5-20261231`。

## Touches

- goals/AC-1120-推进路径研究r-独立评价与消融区分推进-权限-正常等待和机制成本.md
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/evaluate.mjs
- experiments/progress-path-repair/rubric-preregistration.json (new)
- experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl
- experiments/progress-path-repair/batches/batch-r5b-20270101/diagnostic-evaluations-v1.jsonl (new)
- plugin/test/progress-path-evaluation.test.mjs
- tasks/gap-ac1120-evaluation-criterion-unanchored-posthoc-rubric.md