---
id: gap-routine-architecture-analysis-duplication-asstringarray-in-semantic-graph
title: "architecture-analysis: Byte-identical 9-line / 66-token private twins
  (both bodies sha256
  825717cf44c654eb82bb194b510e583dc5aec59f82ea5b9dcb9a13f8f6aeead4, both
  non-exported) insid"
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
Byte-identical 9-line / 66-token private twins (both bodies sha256 825717cf44c654eb82bb194b510e583dc5aec59f82ea5b9dcb9a13f8f6aeead4, both non-exported) inside ONE package, so no import boundary excuses the copy; reachability was verified: every product import of cockpit-contract.ts resolves, and the two copies are structurally identical

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798555092851` · ts `2026-12-29T14:38:12.851Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|duplication-asstringarray-in-semantic-graph`
- 观测符号：`asStringArray`
- 涉及文件：
- `packages/quay/src/semantic/graph/agent-context.ts:337`
- `packages/quay/src/semantic/graph/cockpit-contract.ts:421`
- kind：`duplication`
- verdict：`real-duplication`

## Requested action
extract one shared helper inside semantic/graph; do NOT point these at kernel/frontmatter.ts:91's asStringArray — that namesake returns [] on a non-array while these return null, so the naive reuse would change the null-vs-empty contract (both copies are already in the same 253-entity package, so the extraction adds one intra-package edge and removes two copies)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|duplication-asstringarray-in-semantic-graph` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T14:38:12.851Z

## Resolution
（下面是实际处置，不是计划）

**复核（finding 属实，先取证再动手）**：从 `develop` 的两个 blob 里按 `^function asStringArray\(` 到其后第一行 `}` 抽取函数体，两侧都是 **9 行**且**逐字节相同**，`sha256=7a254ae161c6713dd6ff9777cd46e591f8c4015a432aa33f13a42a032df523f1`（左=右）。finding 打印的 `825717cf…` 是同一函数体在探针自己的抽取/归一化下的摘要 —— 两种摘要不是同一次计算，但「两副本逐字节相同」这一被判事实在两种抽取下都成立（本行给出的是可重跑的那一次）。

**处置=修掉**（不是「已注意到」）：共享家落到 **`packages/quay/src/semantic/graph/string-array.ts`** —— 一个 import 为空的行内叶子（与 `packages/quay/src/kernel/plain-record.ts` 同一处置法：字节同体 → 专用叶子 + 结构守卫）。两个调用点改为 `import { asStringArray } from "./string-array.ts"`，两份私有副本已删（`agent-context.ts`、`cockpit-contract.ts`）。

**⛔ 没有指向 `kernel/frontmatter.ts:91` 的同名者**——这是 finding 明确禁止的那一步，理由是契约而非整洁：kernel 版对非数组返回 `[]`，这两处依赖 `null` 去**拒绝**（`cockpit-contract.ts` 的 `fail(...)`；`agent-context.ts` 的 attribute 不拾取）。改用 `[]` 会把每一次拒绝变成空接受（硬规则 3b）。真正共享的是「返回 null 的那种 asStringArray」，它此前**没有家**，所以只能靠手抄一致。

**复发闸（产物，不是提醒）**：`packages/quay/test/semantic-graph-string-array.test.mjs`（13 arms）—— ① 用**名字/形参无关**的判据扫描 `packages/quay/src`，要求该契约的声明**恰好 1 处且是叶子**；② 两个前副本必须 import 叶子且不再带函数体、且仍**真的调用**它（删掉能力同样红）；③ 行为逐条枚举；④ 负控制证明判据**能咬**（改名函数/改箭头形式都命中）、且**不误咬** kernel 同名者与两种不同契约的近邻；⑤ 叶子零 import（不参与环）。判据对**修复前**的树会红（见 Verification 的 pre-fix 命中数）。

**5b 同族复核（同类缺陷是成簇的，不止被报出来的那一个）**：全 `packages/quay/src` + `plugin/scripts` 684 个文件按该契约扫描 → 修复前 **2 命中**（正是这两个文件），修复后 **1 命中**（叶子）。过程中另有两个**近似体**被显式排除，理由逐条：
- `plugin/scripts/carrier-retention.ts` `readManifest` —— 同样以 `!Array.isArray(...)) return null;` 开头，但累积的是 `CarrierManifest` 而非 `string[]`，答的是另一个问题；
- `plugin/scripts/ci-red-attribute.ts` flake 读取器 —— 元素是 record（`{test,firstRegistered,evidence}`），非字符串数组；
- `packages/quay/src/kernel/frontmatter.ts:91` —— 返回 `[]` 的那一种（上一轮 `gap-routine-semantic-dedup-scan-as-string-array` 合并的就是它），契约不同，**不并入**。
三者都不是同一契约，因此不属同一 concept，不并入。

**同一对文件里还剩一处同名范围的重复，本轮有意不动**：两个文件都还有一行 `const MS_ISO_UTC = /^\d{4}-…Z$/;`。它是**常量字面量**、不带行为契约，且本 finding 的 concept 是 `asStringArray`（concept_key 按符号计），把它塞进以该 narrowing 命名的叶子会是错误的落点；若例行复核判定它值得共享，它会以**自己的** concept_key 立自己的任务。记在这里是为了说明 5b 扫描看见过它、这是一次判断而不是遗漏。

**行为不变**：`plugin/test/pec-agent-context.test.mjs` + `plugin/test/pec-cockpit-handoff.test.mjs` + `packages/quay/test/directory-cycle.test.mjs` 共 33 tests 全绿（调用点的取舍路径未动）。

**复发预测的取证边界**：`concept_recurs_after_merge` 只能在落地后的下一次 `architecture-analysis` 轮读取；截至处置时 `.quay/routine-findings.jsonl` 中该 `concept_key` 只有 1 条 finding 记录（ts `2026-12-29T14:38:12.851Z`）。本轮**不宣称**已复发/未复发。

## Verification
- finding 复现：`git show develop:<file>` 抽出的两份函数体逐字节相同，9 行，`sha256=7a254ae1…`（两文件相等）。
- 契约扫描（684 文件 = `packages/quay/src` + `plugin/scripts`）：修复前 `hits=2`（两个前副本），修复后 `hits=1`（`semantic/graph/string-array.ts`）。负控制：同一判据在 `develop` 的两个 blob 上各命中 1。
- 新守卫测试 `packages/quay/test/semantic-graph-string-array.test.mjs` → `pass 13` / `fail 0`。
- 既有测试 `plugin/test/pec-agent-context.test.mjs`、`plugin/test/pec-cockpit-handoff.test.mjs`、`packages/quay/test/directory-cycle.test.mjs` → `tests 33` / `pass 33` / `fail 0`。
- `npx tsc --noEmit -p packages/quay/tsconfig.json` → exit 0。
- scoped gate（fan-in 跑的同一命令）`bash scripts/test.sh --for-task gap-routine-architecture-analysis-duplication-asstringarray-in-semantic-graph --allow-thin` → **exit 0**，`tests 91` / `pass 91` / `fail 0`（含本任务的 13 arms）。
- `worker-driver.ts --verify-run --task … --worktree …` → `classification: "green"`，`exitCode: 0`，`baselineAvailable: true`，`mustFix: []`。
- `registry-bare-filename-scan.ts --check --root <worktree>` → **exit 0**，`PASS … none in dead set (after=15)`。
- `anti-drift-touches-check.ts --task … --worktree … --merge-target develop` → **exit 0**，`ANTI-DRIFT OK … 4 actual file(s), all within declared Touches (5 glob(s))`。
- `git merge --no-edit develop` → 干净合入（`Merge made by the 'ort' strategy`，无冲突）。
- `worker-driver.ts --write-scoped-gate-cache --develop-sha 9532655bd1b0da18d29db22d3a8d6c3c3c74955a` → cache 已写。
- dist 按 `scripts/test.sh` 自己点名的三步产物化（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`；`dist/` 为 gitignore，不入提交）——这是产出构建产物，不是把 build 当验证跑。

## Dark axis (ADR-007)
- L_D duplication: null_returning_asstringarray_defs=1 files_scanned=684 (pre-fix=2)
- L_D graph: directory_cycle_violations=0 (packages/quay/test/directory-cycle.test.mjs 13 tests green; import-graph-check valueSccs=0 typeSccs=0 reverseEdges=0)

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `duplication-asstringarray-in-semantic-graph`（routine `architecture-analysis`，runId `architecture-analysis-1798555092851`）所描述的问题被复核并处置 —— 复核：两副本 9 行逐字节相同（`sha256=7a254ae1…`，见 Resolution）；处置：抽出 `packages/quay/src/semantic/graph/string-array.ts` 唯一叶子，两处私有副本删除并改为 import（commit `85b7b6f99`）。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— **修掉**，且可核：同一判据点名的全树扫描 `hits` 由 2 → 1（唯一命中即叶子），守卫测试在副本回来时red（`pass 13`，含 4 条负控制）。

## DoD
- [x] 上面的判据实跑通过 —— 见 `## Verification`：契约扫描 684 文件 pre=2/post=1；守卫测试 13/13；既有 33 tests 全绿；`tsc --noEmit` exit 0；scoped gate 91/91 exit 0；verify-run green；anti-drift exit 0。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 例程只写了 `finding` 与 `filing-round` 两条记录（`.quay/routine-findings.jsonl`），修复与全部读数是本任务在独立 worktree `/data/home/yale/work/quay-worktrees/gap-routine-architecture-analysis-duplication-asstringarray-in-semantic-graph` 内由派发链执行的；探针未参与修复。

## Touches
- `packages/quay/src/semantic/graph/agent-context.ts`
- `packages/quay/src/semantic/graph/cockpit-contract.ts`
- `packages/quay/src/semantic/graph/string-array.ts`
- `packages/quay/test/semantic-graph-string-array.test.mjs`
- `tasks/gap-routine-architecture-analysis-duplication-asstringarray-in-semantic-graph.md`
