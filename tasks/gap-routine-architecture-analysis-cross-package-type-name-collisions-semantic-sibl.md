---
id: gap-routine-architecture-analysis-cross-package-type-name-collisions-semantic-sibl
title: "architecture-analysis: three public type names are declared in both
  sibling packages under semantic/, so `import type { EvidenceRef }` resolves to
  a different contract depending on"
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
three public type names are declared in both sibling packages under semantic/, so `import type { EvidenceRef }` resolves to a different contract depending on which package the reader opened, with no compile error to warn them

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798815247515` · ts `2027-01-01T14:54:07.515Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|cross-package-type-name-collisions-semantic-siblings`
- 观测符号：`EvidenceRef`、`LineageReplay`、`NormalizedQuery`
- 涉及文件：
- `packages/quay/src/semantic/domain-history/contract.ts:300`
- `packages/quay/src/semantic/graph/contract/graph-contract.ts:311`
- `packages/quay/src/semantic/domain-history/identity.ts:692`
- `packages/quay/src/semantic/graph/theme-identity.ts:303`
- `packages/quay/src/semantic/domain-history/query.ts:131`
- `packages/quay/src/semantic/graph/history-query.ts:596`
- kind：`shape-smell`
- verdict：`confirmed name collision — explicitly NOT duplication (field sets are disjoint; EvidenceRef is {evidenceId,locator:EvidenceLocator,spans,observedAt} vs {kind,locator:string,excerptHash,taskId?,...})`

## Requested action
rename the graph-side ones (GraphEvidenceRef / GraphLineageReplay / GraphHistoryQuery) and add the collision check as an AC: a name appearing as a top-level `export interface` in two semantic/* packages must be 0

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|cross-package-type-name-collisions-semantic-siblings` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T14:54:07.515Z

## Verification
**复核**：独立机械扫描 `.quay/routine-findings.jsonl` 记录所点的两个 sibling 目录（`packages/quay/src/semantic/{domain-history,graph}`），
按**位置**（行首 `export ...` 声明，不是关键词/注释提及）判定「同名顶层导出」。对 **develop 的修复前树**（`git archive develop:packages/quay/src/semantic`）
跑修复后写成的同一个检测器，得到 **4 个**同名冲突 —— finding 点名的三个 interface，**外加 `ValidationResult`**（一个 `export type` 的同类冲突：
`{ok,value,issues}` vs `{ok,document,issues}`）。finding 的措辞只覆盖了 `export interface`，若照字面判 0 就会把同一缺陷的兄弟实例留在绿区（硬规则 5b），
故本次按【整个顶层导出命名空间】判定并一并修掉。

**处置（修掉，不是「已注意到」）**：
- 图侧改名（域侧保留原名，两侧注释互相指名）：`EvidenceRef→GraphEvidenceRef`、`LineageReplay→GraphLineageReplay`、
  `NormalizedQuery→GraphHistoryQuery`、`ValidationResult→GraphValidationResult`
- 新增 `plugin/scripts/semantic-cross-package-name-collision-check.ts`：三态读数（pass 0 / fail 1 / not-evaluated 3）；
  `--check` 每次先对已知真样本干跑谓词（谓词打不响 ⇒ not-evaluated，⛔ 不与 pass 同形）
- 新增 `plugin/test/semantic-cross-package-name-collision-check.test.mjs`（10 例，全绿）：RED 两臂（同名 interface / 同名 export type）、
  GREEN（真实面 0 碰撞且声明数 1066 > 0）、not-evaluated 三臂（缺面 / 无 sibling 对 / 零声明）、2 例 GREEN-control（非导出名与 re-export 不算、
  同包内重名只作信息）

**实跑读数**（逐条可重跑）：
- 修复前（develop 树）：`semantic-cross-package-name-collision-check --check --root <pre-fix tree>` → `FAIL: 4 name(s)`，exit **1**，逐条给出两侧 file:line
- 修复后（本 worktree）：同一命令 → `PASS: 0 ... (28 file(s), 1066 export(s) across domain-history+graph)`，exit **0**
- `plugin/test/semantic-cross-package-name-collision-check.test.mjs`：10/10 pass（`scripts/test.sh` scoped run 内同样 10/10，见下）
- `tsc -p tsconfig.json --noEmit`：exit 0；**负控制**：临时投放 `export const __typecheckProbe: number = "not a number"` → 报 TS2322，删除后复绿
- `scripts/test.sh --for-task <id> --allow-thin`：**EXIT=0**（443 tests pass，含本任务 10 例；scoped static check 全 PASS）
- `worker-driver --verify-run`：`classification=green`，exit 0，mustFix 空
- `registry-bare-filename-scan --check`：PASS（exit 0）
- `anti-drift-touches-check --task <id> --worktree <wt> --merge-target develop`：`ANTI-DRIFT OK — 17 actual file(s), all within declared Touches`

**边界（不是遗漏，是判定面之外，写明以免下一个人以为是漏网）**：
- 同一 subpackage **内部**的同名导出（实测 4 对：`SemanticComparison` / `SnapshotOutcome` / `TaskOnlyScopeReading` / `themeIdOf`）只作**信息**报告、不参与判定 ——
  每个 import 都点名了文件，不会静默绑错契约，属另一类缺陷。
- `docs/proposals/quay-milestone-workflow-stage-pipelining-and-leases.md` 仍写 `evidence: EvidenceRef[]`：该处是**提案草稿**里另一个记录形状的示意，
  没有 import 也没有声明该类型，未纳入本次改名（若将来落地须自行指名所有者）。

**ADR-007 暗轴记录**：
- L_D semantic-cross-package-name-collision-check: collisions=0 declarations=1066 subpackages=2 (pre-fix control: collisions=4)
- 该轴仍暗,理由:本机无 archguard CLI（`archguard --version` → command not found），L_G 的 cycles 读数取不到；本次改动只有类型改名 + 新增检测器，未增删任何 import 边

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `cross-package-type-name-collisions-semantic-siblings`（routine `architecture-analysis`，runId `architecture-analysis-1798815247515`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/domain-history/contract.ts`
- `packages/quay/src/semantic/graph/contract/graph-contract.ts`
- `packages/quay/src/semantic/domain-history/identity.ts`
- `packages/quay/src/semantic/graph/theme-identity.ts`
- `packages/quay/src/semantic/domain-history/query.ts`
- `packages/quay/src/semantic/graph/history-query.ts`
- `packages/quay/src/semantic/graph/claim-residual.ts`
- `packages/quay/src/semantic/graph/agent-context.ts`
- `packages/quay/src/semantic/graph/decision-proposal.ts`
- `packages/quay/src/semantic/graph/graph-store.ts`
- `packages/quay/src/semantic/graph/status-assessment.ts`
- `plugin/scripts/semantic-cross-package-name-collision-check.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/semantic-cross-package-name-collision-check.test.mjs`
- `docs/references/pec-graph-contract.md`
- `docs/references/pec-claim-residual.md`
- `tasks/gap-routine-architecture-analysis-cross-package-type-name-collisions-semantic-sibl.md`
