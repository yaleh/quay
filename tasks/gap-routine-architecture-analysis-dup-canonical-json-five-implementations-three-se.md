---
id: gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se
title: "architecture-analysis: canonical-JSON is implemented 5 times in 3
  semantic families: A (dispatch-gap-profile.ts:176 private +
  execution-throughput-profile.ts:266 exported) is a byt"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
canonical-JSON is implemented 5 times in 3 semantic families: A (dispatch-gap-profile.ts:176 private + execution-throughput-profile.ts:266 exported) is a byte-identical recursive key-sort + JSON.stringify pair; B (develop-deliver-python-steps.ts:123 + experiment-manifest.ts:167) is a byte-equivalent hand-rolled builder ending JSON.stringify(v ?? null); C (build-evidence-manifest.ts:239) sorts only TOP-LEVEL keys while its docstring at :237 claims 'canonical JSON bytes' — A drops undefined-valued keys, B emits them as null, so hashing one record through A vs B yields different digests

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797168336872` · ts `2026-12-13T13:25:36.872Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-canonical-json-five-implementations-three-semantics`
- 观测符号：`canonicalJson`、`canonicalValue`、`manifestRefForReceipt`
- 涉及文件：
- `plugin/scripts/dispatch-gap-profile.ts:173`
- `plugin/scripts/execution-throughput-profile.ts:266`
- `plugin/scripts/develop-deliver-python-steps.ts:123`
- `plugin/scripts/experiment-manifest.ts:167`
- `plugin/scripts/build-evidence-manifest.ts:239`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
add plugin/scripts/canonical-json-lib.ts beside checker-lib.ts/source-text-lib.ts (no new dir, no entry point moves, so the load-bearing flat surface is untouched) exporting the deep variant, replace the byte-identical A and B pairs with imports, and either deepen C or rename it shallowSortedJson and drop the 'canonical' claim — deepening C changes manifestRefForReceipt digests so it needs a versioned migration; zero cross-file importers of canonicalJson/canonicalValue exist today, so blast radius is these 5 files

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-canonical-json-five-implementations-three-semantics` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-13T13:25:36.872Z

## Execution record

**复核（先取读数，再动手）**：5 个 `canonicalJson` 体确为 3 个语义族。A 与 B 在同一记录
`{z:undefined,a:1}` 上分别产出 `{"a":1}` 与 `{"a":1,"z":null}` —— 实测**非等价**，故 **A/B 没有被合并成一个函数**，
而是各给一个名字（合并会静默改掉 B 已写出的每一个 digest）。

**处置 = 修掉**：新增唯一实现 `plugin/scripts/canonical-json-lib.ts`，导出
`canonicalValue` / `canonicalJson`（族 A，`JSON.stringify` 语义：`undefined` 键被丢弃）、
`canonicalJsonNullLeaves`（族 B，python `json.dumps(sort_keys=True)` 语义：`undefined` 叶子为 `null`）、
`shallowSortedJson`（族 C：**仅顶层**键排序，⛔ 不再是 canonical）。

- 族 A：`dispatch-gap-profile.ts`（私有 `canonicalValue` 删除）、`execution-throughput-profile.ts`（导出的那一对删除）→ 改为 import；两者原导出名保留为 re-export，公共面不变。
- 族 B：`develop-deliver-python-steps.ts`（私有删除）、`experiment-manifest.ts`（导出的体删除；`canonicalJson` 这个导出名保留，指向 null-leaf 变体）→ 改为 import。
- 族 C：`build-evidence-manifest.ts` 的 `manifestRefForReceipt` → `shallowSortedJson(manifest)`，文档从「canonical JSON bytes」改为「top-level-sorted，⛔ 非 canonical」。**digest 逐字节不变**：同一 fixture 的 sha256 = `8dab48c474a5421ddb8d50c33635b4e68d37ef8756c7247c3e73323fdab6725b`，已由测试钉死，深排序会得到不同的值（这正是不做版本化迁移就不加深的理由）。
- **5b 扫描（同一原则的其它适用点）**：全 plugin/scripts 扫「递归排序 + stringify」与「手写 key:value builder」⇒ 另有 2 处同契约私有体，已一并收敛：`execution-policy.ts:130` 的局部 `sortValue` 箭头（族 A 的第 7 份）与 `proposal-convergence.ts:1148` 的 `_canonicalJSON`（族 C 的第 8 份）。二者在 `experiments/quay-perpetual-stream/scripts/` 下是**符号链接**而非副本，所以不需要第二份 lib。
- **新增守卫**：`plugin/test/canonical-json-lib.test.mjs` —— 三个与标识符无关的结构谓词断言每族的定义集恰好是 `[canonical-json-lib.ts]`；每个 former carrier 必须 import（「删除」≠「抽取」）；A/B/C 的语义差异双向断言；receipt digest 字面钉死；谓词对退役体与近邻样本**双向**干跑（⛔ 非回声）。
- **声明的连带面**：新脚本进 `capability-catalog-declarations.json` 六字段（catalog 现为 461/461/0 unclassified）；新扫描型测试进 `scan-scope-declarations.json`（declared+exempt 与 detected 同步 +1；残留的 1 条 unclassified `ac979-carrier-measurement-witness.test.mjs` 是 develop 既有基线红，主检出实测同红，非本任务引入）。

**实跑**：`node --test plugin/test/canonical-json-lib.test.mjs` 9/9 绿；旧体等价性干跑 25 个值 × 5 个旧实现逐字节相同；受影响既有测试 build-evidence-manifest 24/24、experiment-manifest 8/8、dispatch-gap-profile 13/13、execution-throughput-profile 16/16、execution-policy 6/6、proposal-convergence 218/218 全绿；`evidence-append` 端到端去重仍为「2 已存在 / 1 追加」。

**ADR-007 暗轴读数**（archguard_analyze 于本任务工作树的 `plugin/scripts` scope `71abfb6f`：5647 entities / 13513 relations）：
- L_D archguard: cycles=0
- L_D archguard: duplicateGroups=1
（唯一的 duplicate group 是 `oom-classify.lineTs` ↔ `worker-driver.staticBlockNamedArtifact`，与本 finding 无关；canonical-JSON 各族已无可判重体。）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dup-canonical-json-five-implementations-three-semantics`（routine `architecture-analysis`，runId `architecture-analysis-1797168336872`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/canonical-json-lib.ts`
- `plugin/scripts/dispatch-gap-profile.ts`
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/develop-deliver-python-steps.ts`
- `plugin/scripts/experiment-manifest.ts`
- `plugin/scripts/build-evidence-manifest.ts`
- `plugin/scripts/execution-policy.ts`
- `plugin/scripts/proposal-convergence.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/test/canonical-json-lib.test.mjs`
- `tasks/gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se.md`

## Blocker

**2026-12-13T13:54:13.452Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (714/714 files) — static gate failed closed on registry-bare-filename-scan(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se~wk-prod-anchor~1797170053946-d4df30.log
- run_id：wk-prod-anchor
