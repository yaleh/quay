---
id: gap-routine-architecture-analysis-src-scope-stale-vs-head-god-package-counts-not-e
title: "architecture-analysis: Scope 26b300e9 was generated 2026-12-27T10:22:20Z
  while HEAD 6972f94a is 12:15:09Z, and scopeInfo.staleness.status reads
  'stale'; commit 02f7aecd0 (10:24:22Z"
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
Scope 26b300e9 was generated 2026-12-27T10:22:20Z while HEAD 6972f94a is 12:15:09Z, and scopeInfo.staleness.status reads 'stale'; commit 02f7aecd0 (10:24:22Z) landed 3 src files the snapshot never parsed, and the live fallback reader sees 1765 entities vs the snapshot's 1754 — so the 13 size-only / 23 default god-package counts describe a 3-file-older tree.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798373729091` · ts `2026-12-27T12:15:29.091Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|src-scope-stale-vs-head-god-package-counts-not-evaluated`
- 观测符号：`resolveWarmupTransport`、`transportFromRunnerArgv`、`WarmupTransport`
- 涉及文件：
- `packages/quay/src/cli/semantic-warmup.ts:449`
- `packages/quay/src/cli/semantic-warmup.ts:465`
- `packages/quay/src/core/profile-roles.ts:1`
- kind：`instrument-staleness`
- verdict：`not-evaluated`

## Requested action
Re-run archguard_analyze on packages/quay/src and re-read before acting on any god-package count; do not open a structural task from the stale numbers.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|src-scope-stale-vs-head-god-package-counts-not-evaluated` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T12:15:29.091Z

## Disposition

复核时间 2026-12-27T16:5x Z（主机本地 2026-12-28）；仪器 archguard **0.1.46**；主 scope `26b300e9` = `packages/quay/src`（realpath `/data/home/yale/work/quay/packages/quay/src`）。

### 1. 复核：finding 的前提成立，但「13/23 是旧树数字 ⇒ 不可用」被**实测否定**

| # | 读数 | 值 | 来源 |
|---|---|---|---|
| 1 | 处置开始时（**未刷新**） | scope `26b300e9` @ **2026-12-27T10:22:20.910Z**，manifest `entityCount=1754`；size-only **13 of 24**、default **23 of 24**（`(root)` fanIn=1556 fanOut=278 / 33 files / 325 entities；`cli` 0/603 / 32 files / 153 entities；`core` 445/246 / 38 / 321；`semantic` 132/100 / 6 / 82） | MCP `archguard_detect_god_packages(scope=26b300e9, minFanIn=0, minFanOut=0)` 与同 scope 默认调用 |
| 2 | **直测量**（staleness 的直读，不是时间代理） | `git rev-list --count --since=2026-12-27T10:22:20Z HEAD -- packages/quay/src` = **5**（同窗口全仓 **209** 个提交）；触及 `cli/help.ts`、`cli/semantic-warmup.ts`、`core/profile-roles.ts`、`core/semantic-warmup-carriers.ts`、`semantic/section-contract.ts`、`semantic/task-semantic-service.ts` ⇒ finding 的「3 files the snapshot never parsed」属实（它只点名了自己那 3 个；窗口内实为 6 个文件 / 5 个提交） | `git rev-list`、`git log --since --name-only` |
| 3 | **重新分析后**（`archguard_analyze(sources=["packages/quay/src"])`，4.6s） | scope **仍是 `26b300e9`**（key 按 realpath 哈希，⛔ 不是内容哈希），`generatedAt=2026-12-27T16:55:16.816Z`，`entityCount` **1754 → 1773**；size-only **仍 13 of 24**、default **仍 23 of 24**，**成员集合逐字相同**：size-only = `(root) core cli kernel report report/run-store serve serve/io serve/view semantic domain observation gate`；default 再加 10 个 hub = `serve/feat serve/pages serve/docs gate/factories init serve/view/i18n serve/store fan-in gate/config gate/shared` | 同两个 MCP 调用（`staleScope=false`） |
| 4 | 新旧之差的**落点** | 只落在被提交触及的三个桶：`cli` fanOut 603→632、entities 153→159；`core` fanIn 445→468 / fanOut 246→260、entities 321→329；`semantic` fanOut 100→104、entities 82→87；其余 10 个桶**逐字不变** | 同上 |

⇒ **结论**：旧快照的数字**在成员判据上与当前树一致**（与 2026-12-25 那次「stale `26b300e9` 与全新 scope 同一包集合」的读数同形），两轮的全部差异都能由窗口内被触及的那三个桶解释 ⇒ **没有结构任务因这份旧快照而漏立或错立**；finding 的 suggestedAction（不据旧数字立结构任务）已遵守，本轮也**不**据这些数字开任何结构任务。

### 2. 「已有机制在管、失败在哪一步」

机制（三条都在，且都读得出）：
- (a) archguard 每个 scope 自带 `generatedAt`，`scopeInfo.staleness` 由 `computeStaleness(scope.generatedAt, git HEAD)` 计算（archguard `src/cli/query/engine-loader.ts:176`，三态 `fresh`/`stale`/`not-checked`）；
- (b) 探针规格 `plugin/probes/architecture-analysis.md` 规则 (1)–(5)：必须显式传 `scope`、`stale`/`not-checked` 视为 REFUSAL、不许把同一仪器缺陷重复立案；
- (c) `plugin/scripts/archguard-runner.ts` 是按需分析入口（`ARCHGUARD_RUNNER_CLI` 可注入 CLI）。

失败在 **(c) → 探针** 这一步（刷新排期），三处实测：
1. **刷新不再排期**：`scripts/test.sh` 里 `archguard-runner` 命中数 = **0**（已从 suite/fan-in 退役，`plugin/test/archguard-structural-gate-fan-in.test.mjs` AC1 反向钉住这条）；主检出 `.archguard/query/manifest.json` 里该 scope 的 `generatedAt` 从 10:22:20Z 到本轮手动重新分析（16:55:16Z）**没有再动过** —— 6h33m、209 个提交，其中 5 个触及该 scope 的源。
2. **探针结构上不能执行规则 (2) 的「re-analyze」**：`buildProbePrompt`（`plugin/scripts/probe-routine.ts:967`）逐字声明「⛔ READ-ONLY: do NOT modify, create, or delete any file in the workspace」，而 `archguard_analyze` 必然写 `.archguard/` ⇒ 那条指令对唯一的读者不可执行。
3. **`stale` 是时间代理，不是「输入变了」**：`computeStaleness` 只比 `generatedAt` 与 HEAD 的**提交时刻**，所以在每几分钟一提交的仓库里刚分析完也会在几分钟内读 `stale`（本窗口 209 个提交只有 5 个触及该 scope）⇒ 例程的合法输出长期退化成 `not-evaluated`，filing gate 再把它当一条可行动 finding 立案 —— 这就是同一 concept 复发的机制。直测量（§1 读数 2）本来就能分开两种情形：`0 ⇒ 计数对当前树有效`；`≥1 ⇒ 真是旧树`。

### 3. 本仓修掉的部分（随本分支提交，`plugin/probes/architecture-analysis.md`）

staleness 规则段：规则 (2) 改写 + 新增规则 (6)，把探针从「照枚举值办事」改成**一条可执行判定**：
- stale/not-checked 时先取 §1 读数 2 那条直测量（`git rev-list --count --since=<scope generatedAt> HEAD -- <scope source dir>`）：`0` ⇒ 解析输入未变、计数就是当前树的读数（报 `stale`+`inputCommits=0`）；`≥1` ⇒ 旧树（点名提交数与被触及文件），⛔ 不据数字立结构任务；
- 写明探针 **READ-ONLY ⇒ 刷新属于派发链/操作者**，刷新 = `archguard_analyze(sources=[<scope source dir>])`（实测 4.6s）；scope key 按 **realpath** 哈希 ⇒ 同检出刷新只移动 `generatedAt`，任务 worktree 会开出另一个 key（本轮用与 `hashSources` 同一公式 `sha256("typescript::"+realpath)[:8]` 复算：workspace 路径 ⇒ `26b300e9`，`/home/yale/work/quay-worktrees/<task>/packages/quay/src` ⇒ `c7ab36c4`）；
- 写明「只有 `stale` 枚举、没有直测量的 finding 是**刷新排期**的陈述，不是结构缺陷」⇒ 记 `notes`、⛔ 不立案（实测发生率 **1**，2026-12-27，本次一次刷新即处置；符合 CLAUDE.md 硬规则 12：一次发生率不立新机制）。

### 4. 处置动作（本轮真跑）

`archguard_analyze(projectRoot=/data/home/yale/work/quay, sources=["packages/quay/src"], lang=typescript, formats=["json"], diagrams=["package"])` → 4.6s / 1 scope / 1773 entities，`.archguard/query/manifest.json` 该 scope `generatedAt` 由 `2026-12-27T10:22:20.910Z` 前进到 `2026-12-27T16:55:16.816Z`；随后重读两个调用见 §1 读数 3/4。`.archguard/` 是 gitignored 运行时缓存（`.gitignore:613`），不进提交；本任务的产品面改动只有 §3 的探针规格一段。

### 5. ADR-007 读数

- L_G archguard: god_packages_size_only=13 god_packages_default=23 out_of=24 scope=26b300e9 generatedAt=2026-12-27T16:55:16.816Z entities=1773 staleScope=false
- L_D 该轴仍暗,理由:本分支只改 `plugin/probes/architecture-analysis.md` 的一段正文，不触碰任何 `packages/` 源文件、依赖边或模块边界，模块粒度 doc:code numstat 读数对该文件不适用

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `src-scope-stale-vs-head-god-package-counts-not-evaluated`（routine `architecture-analysis`，runId `architecture-analysis-1798373729091`）所描述的问题被复核并处置 → 复核见 §1（四个读数：未刷新快照 13/23 与 1754 entities；直测量 5/209 个提交、6 个被触及文件；重新分析后 `generatedAt` 前移、1773 entities、13/23 **成员集合逐字相同**；差异只落在 cli/core/semantic 三桶）；处置见 §2+§3+§4（刷新已执行 + 探针规则改为直测量）
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 → 两条都给足：**本仓修掉**（§3：`plugin/probes/architecture-analysis.md` 规则 (2) 改写 + 新增规则 (6)，stale 必须配直测量 `git rev-list --count --since=<generatedAt> HEAD -- <scope source>`，并写明刷新属于派发链、探针 READ-ONLY 不可代跑）；**失败点写明**（§2 三处实测：`scripts/test.sh` 对 `archguard-runner` 命中 0 ⇒ 刷新不再排期、6h33m 未动；`probe-routine.ts:967` READ-ONLY ⇒ 规则 (2) 的 re-analyze 不可执行；`computeStaleness` 是提交时刻代理 ⇒ 209 中仅 5 个提交触及该 scope 也读 stale）

## DoD
- [x] 上面的判据实跑通过 → §1/§2 的每个数字都来自本轮真实调用与真实载体（MCP `archguard_analyze` / `archguard_detect_god_packages` 两次、`.archguard/query/manifest.json`、`git rev-list` / `git log --name-only`、`grep -c archguard-runner scripts/test.sh` = 0、`probe-routine.ts:967`），命令逐条可重跑；§3 的规格改动随本任务分支提交（scoped gate 见 fan-in）
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 → 本任务由派发链的 worker 执行（例程只产出 finding、未跑刷新/修复）；重新分析与规格修订都在本 worker 会话内完成

## Touches
- `plugin/probes/architecture-analysis.md`
- `packages/quay/src/cli/semantic-warmup.ts`
- `packages/quay/src/core/profile-roles.ts`
- `tasks/gap-routine-architecture-analysis-src-scope-stale-vs-head-god-package-counts-not-e.md`