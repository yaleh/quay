---
id: gap-routine-semantic-dedup-scan-parsecli-nine-divergent
title: "semantic-dedup-scan: Nine flag scanners with four error conventions
  ({error}, null, {ok:false}, throw), three help conventions (inline
  process.exit(0), help:true, null) and two arg"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
Nine flag scanners with four error conventions ({error}, null, {ok:false}, throw), three help conventions (inline process.exit(0), help:true, null) and two argv index bases (i=0 vs i=2), all re-deriving what baseParseArgs already offers via errors:return, help:return and string[].

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798717507069` · ts `2026-12-31T11:45:07.069Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|parsecli-nine-divergent`
- 观测符号：`parseCli`
- 涉及文件：
- `plugin/scripts/carrier-retention.ts:860`
- `plugin/scripts/checker-mutation-check.ts:1126`
- `plugin/scripts/dev-stats-collect.ts:348`
- `plugin/scripts/dispatch-gap-profile.ts:1885`
- `plugin/scripts/execution-throughput-profile.ts:1975`
- `plugin/scripts/fan-in-push-lag-check.ts:538`
- `plugin/scripts/release-model-check.ts:409`
- `plugin/scripts/suite-round-memory-projection-check.ts:475`
- `packages/quay/src/semantic/graph/graph-projection.ts:1714`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
extract - migrate the nine onto gate-script-base parseArgs with a per-caller spec.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|parsecli-nine-divergent` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-31T11:45:07.069Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `parsecli-nine-divergent`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798717507069`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence

**处置结论 = 修掉**（不是「已有机制在管」）。commit `488c481be`「refactor(cli): converge the nine parseCli
scanners onto one shared parser per layer」，工作树
`/data/home/yale/work/quay-worktrees/gap-routine-semantic-dedup-scan-parsecli-nine-divergent`（branch
`task/gap-routine-semantic-dedup-scan-parsecli-nine-divergent`）。

**1. 三类发散各自的落点（finding 的三条断言 → 修复后形态）**

- 四种 error 约定（`{error}` / `null` / `{ok:false}` / `throw`）→ 解析层统一为 `errors:"return"`（八个
  `plugin/scripts/*` 交 `gate-script-base.parseArgs`），Core 侧 `cli/flags.parseFlags`；**各 caller 自己的
  exit-code 词表保留在 caller 内**（3 = usage 等），因为那是产品表层、不是解析细节。
- 三种 help 约定 → 统一 `help:"return"` + caller 自带 usage 文本。
- 两种 argv index base（`i=0` 预切 vs `i=2` 读 `process.argv`）→ 全部按各层解析器的单一约定。
- 另收紧三处（全部朝 fail-closed 方向）：未声明 flag 现在是 usage error（carrier-retention 原来静默忽略）；
  两个命令选择器同时给出是 usage error（checker-mutation-check 原来 last-wins）；纯 boolean flag 后带值是
  usage error（graph-projection）。`unknown:"reject"` 显式声明 —— 继承默认 `"accept"` 会把拼错的 flag 存下来
  并吃掉下一个 token 当它的值（硬规则 3b）。

**2. 复核（finding 逐条重测，不是只看 diff）**

- 每个 carrier 仍有一个名为 `parseCli` 的入口函数，但**函数体只剩一张 flag TABLE**交给本层解析器；
  九个文件里再无私有 token 循环。逐文件核过（`grep -n 'function parseCli'` + 读函数体）。
- `node --test plugin/test/gate-script-base-adoption.test.mjs` → **tests 41 / pass 41 / fail 0**。其中直接
  钉住 finding 的用例：九个 carrier 各一条「parses through the shared parser of its layer, with no private
  token loop」、一条 family-wide「no module-level parseCli in plugin/scripts hand-rolls a token loop」、
  以及**双向谓词用例**「the parseCli predicate can take BOTH values — retired scanner vs adopted adapter」
  （硬规则 2：谓词对已退役形状也要能取假，否则它只是恒真）。
- 行为抽查（真跑 CLI，不是读代码）：`carrier-retention.ts --dryrun` → `unknown argument: --dryrun`（修复前
  静默忽略）；`--help` → 打印用法、退出 0；`checker-mutation-check.ts --help`、`release-model-check.ts --help`
  → 各自的 usage 与 exit-code 词表不变。

**3. 复发棘轮（Effect Prediction 的落地物）**

`plugin/test/gate-script-base-adoption.test.mjs` 新增/扩展了棘轮：九个 carrier 按名钉住 + family-wide 扫描
任何**新的** module-level `parseCli` 若不委托就报红，两条谓词都对 retired shape 做了负控制。⇒ 同一
concept_key 若要复发，必须先把这条测试改红。

**4. 门（scoped gate，merge develop 之后重跑）**

- merged develop `416079af40e1531af99872ca5d8a1cb819726a69`；重建 dist（`build-dist.mjs` ×2 +
  `sync-vendor.sh --sync-dist`）后跑
  `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-parsecli-nine-divergent --allow-thin`
  → **tests 240 / pass 240 / fail 0 / cancelled 0**，**exit 0**。
- `registry-bare-filename-scan.ts --check` → PASS，dead set 中 0 命中。
- `anti-drift-touches-check.ts --merge-target develop` → OK，10 个实际改动文件全部在 `## Touches` 内。

**5. ADR-007 暗轴读数（L_D：本任务是「同一份解析职责被复制九次」，正是 L_D 的结构问题）**

- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, files=872, edges=2914
  - 探针：`node --experimental-strip-types plugin/scripts/import-graph-check.ts --root <worktree>`，PASS
  - L_G / L_S 未测：本任务不改运行时行为与变异体度量，只改「谁来做解析」，对这两轴无读数可言。

**6. 第二轮（2026-12-31 续做）：fan-in 的两处红 —— 根因与修法**

第一轮的 exited-not-landed 不是实现错，而是**两处结构后果**（都由第一轮的改动引出，各自已在同一轮修掉）：

- **① 目录环**（`packages/quay/test/directory-cycle.test.mjs` arm 1 与 arm 5 红）：`graph-projection.ts` 原先
  `import { parseFlags } from "../../cli/flags.ts"`。这条 `semantic/graph → cli` 边合上了 `packages/quay/src`
  下 **14 个目录的 SCC**（该测试的 shrink-only 白名单已付清为 `[]` ⇒ 任何 SCC 都算未知）。文件级
  `import-graph-check` 看不到它（没有任何一对文件成环），只有目录级仪器能红 —— 这正是两把尺子量不同东西
  （也解释了为什么 `--verify-run` 的 scoped 选集会漏掉它：`directory-cycle.test.mjs` 不是本任务 Touches 的
  import 邻居）。
- **② 契约面**（`plugin/test/pec-cockpit-handoff.test.mjs` 的 AC 臂）：上一轮把 flag 表写成裸名（`"root"`），
  而 `scripts/analysis/pec-010-handoff.mjs` 的 `contract-surface` 臂是**按位置**读 `"--root"` / `"--view"`
  两个字面量是否仍在该文件的代码位置 ⇒ 改成裸名等于把一个对外契约锚点从代码里抹掉。

修法（结构性，不是回滚）：

- `parseFlags` / `CliFlags` / `ParseFlagsOptions` / `BOOLEAN_FLAGS` **整体下沉到零 import 的 kernel 叶**
  `packages/quay/src/kernel/argv-flags.ts`（`import-graph-check.ts` 第四规则：kernel 下的文件不得 import
  仓库内其它模块；该文件 import 数为 0）。`cli/flags.ts` 改为 **re-export 同一个函数对象**（与
  `relativeTimeCli` / `stripHeadings` 同一种 shim 模式）⇒ `bin/quay.ts`、`cli/shared.ts` 与一切既有 importer
  逐字不变；`semantic/graph/graph-projection.ts` 改为直接从 kernel 叶 import ⇒ `semantic/graph → cli` 边消失。
  仓库里仍**只有一个** `parseFlags` 定义（⛔ 不是两份）。
- flag 表恢复成**用户拼写**（`"--root"` …），再用 `flagName()` 去掉 `--` 交给 parser ⇒ 契约面的两个字面量
  回到代码位置，usage-error 文案也随之恢复成 `--root requires a value` 这一族拼写。
- 两条棘轮各自补了**负控制半边**：adoption 棘轮除要求 Core 侧从 kernel 叶 import，还 `assert.doesNotMatch`
  `cli/flags.ts`（那条边正是闭合目录环的边）；`flags.test.mjs` 除要求 re-export 存在，还禁止
  `export function parseFlags` 回来（第二份定义才是重复）。

**复核实跑（本工作树，真跑不是读代码）**

- `--test packages/quay/test/directory-cycle.test.mjs` → tests 13 / pass 13 / fail 0
- `--test plugin/test/pec-cockpit-handoff.test.mjs` → tests 12 / pass 12 / fail 0
- `--test plugin/test/gate-script-base-adoption.test.mjs` → tests 41 / pass 41 / fail 0
- `--test packages/quay/test/flags.test.mjs` → tests 3 / pass 3 / fail 0
- `--test packages/quay/test/domain-layer.test.mjs packages/quay/test/domain-history-layering.test.mjs
  plugin/test/import-graph-check.test.mjs` → tests 48 / pass 48 / fail 0（kernel 边界 + 分层 + 文件级图三把尺子）
- `--test packages/quay/test/cli.test.mjs` → 1 self-checking arm, pass 1 / fail 0（「All QN-033 bin/quay.js
  CLI dispatch tests passed」）；`--test packages/quay/test/gate.test.mjs` → tests 26 / pass 26 / fail 0
- 四条 usage 通道仍 fail-closed（exit 2）：`--bogus` → `unknown argument "--bogus"`；`stray` →
  `unknown argument "stray"`；`--json stray` → `--json requires no value`；`--limit`（缺值）→
  `--limit requires a value`
- 真产品面冒烟：`quay --version` → `0.40.0-dev`；`quay task list --status ready` 正常出表（eager `parseFlags`
  面 + bag 解析，即 re-export 后最容易被打破的那条路径）
- `fan-in-ts-typecheck-gate.ts --task … --worktree … --merge-target develop` → **GREEN / ADMITTED**
  （Touches 覆盖 1 个 new/moved `.ts`；`for d in packages/*/; do npx tsc --noEmit -p "$d"; done` 通过）
- `bash scripts/test.sh --for-task … --allow-thin` → **tests 248 / pass 248 / fail 0，exit 0**
  （首跑 exit 3 = `PREBUILT_DIST_STALE`：源比 dist 新 ⇒ 按脚本提示重建 dist 后重跑；⛔ exit 3 不算绿）
- `worker-driver --verify-run` → classification=green, mustFix=[], baselineRed=[], baselineAvailable=true
  —— 读数口径先说清：它跑的是**同一条 `--for-task` scoped 命令**，⛔ 不是全量 suite；全量 suite 由 driver 的
  机械 fan-in 跑（本任务上一轮正是被全量 suite 里的全局不变量抓住的，见 §6①）
- `registry-bare-filename-scan.ts --check --root <worktree>` → PASS（exit 0，dead set 0 命中）
- `anti-drift-touches-check.ts --task … --worktree … --merge-target develop` → **OK**：13 个实际改动文件
  全在声明的 14 条 Touches 内
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, files=873, edges=2917

## Touches
- `plugin/scripts/carrier-retention.ts`
- `plugin/scripts/checker-mutation-check.ts`
- `plugin/scripts/dev-stats-collect.ts`
- `plugin/scripts/dispatch-gap-profile.ts`
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/fan-in-push-lag-check.ts`
- `plugin/scripts/release-model-check.ts`
- `plugin/scripts/suite-round-memory-projection-check.ts`
- `packages/quay/src/semantic/graph/graph-projection.ts`
- `packages/quay/src/kernel/argv-flags.ts`
- `packages/quay/src/cli/flags.ts`
- `packages/quay/test/flags.test.mjs`
- `plugin/test/gate-script-base-adoption.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-parsecli-nine-divergent.md`

## Blocker

**2026-12-31T13:01:34.472Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: NEW directory cycle(s) under packages/quay/src: [[".","cli","fan-in","report","report/run-store","semantic/domain-history","semantic/graph","serve","serve/docs","serve/feat","serve/io","serve/pages","serve/store","serve/view"]] — read: [[".","cli","fan-in","report","report/run-store","semantic/domain-history","semantic/graph","serve","serve/docs","serve/feat","serve/io","serve/pages","serve/store","serve/view"]]; known shrink-only set: [] [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/pec-cockpit-handoff.test.mjs,plugin/test/pec-cockpit-handoff.test.mjs,packages/quay/test/directory-cycle.test.mjs,packages/quay/test/directory-cycle.test.mjs,packages/quay/test/directory-cycle.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：7c073df5-f73b-45ed-af08-a2465e044e42

**2026-12-31 — 该 blocker 已解除（同上 §6）**：两处红各自的根因与修法见 Evidence §6；解除不是重跑撞运气，
而是把两条相互拉扯的约束（目录环 vs 契约面字面量）同时满足 —— 解析器下沉 kernel 叶、flag 表恢复带 `--` 的拼写。
