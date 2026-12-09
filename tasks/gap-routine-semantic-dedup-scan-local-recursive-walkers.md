---
id: gap-routine-semantic-dedup-scan-local-recursive-walkers
title: "semantic-dedup-scan: Two private recursive readdirSync walkers
  re-implement fs-walk.ts#walkFiles (absolute-collect with no prune;
  relative-prefix with skipDirs) even though walkFil"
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
Two private recursive readdirSync walkers re-implement fs-walk.ts#walkFiles (absolute-collect with no prune; relative-prefix with skipDirs) even though walkFiles already exposes absolute/prune/include options and the fs-walk header documents this exact family.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796827307783` · ts `2026-12-09T14:41:47.783Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`walkFiles`
- 涉及文件：
- `plugin/scripts/fs-walk.ts:200`
- `plugin/scripts/codex-plugin-package.ts:170`
- `plugin/scripts/shipped-shell-reachability.ts:190`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
extract - migrate both callers onto walkFiles or record the deliberate exception at each declaration

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-09T14:41:47.783Z

## 处置（复核结论）
**结论：修掉（两个调用方都迁到共享遍历）。** 共享原语不需要新增选项 —— 既有的
`absolute` / `entryKind` / `prune` / `sort` 足以表达两处私有 walker。

改动（commit `426724838`，task branch `task/gap-routine-semantic-dedup-scan-local-recursive-walkers`）：
- `plugin/scripts/codex-plugin-package.ts`：删除私有 `walkFiles`（absolute-collect / `statSync` 分类 / 无 prune），
  改为 `walkFiles(root, { absolute: true, entryKind: "stat", sort: false })`。`stat` 分类是承重的：
  `plugin/agy/skills/*` 就是指向 canonical skill 的 symlink（本树实测 12 条），`dirent` 会把它们当非目录。
- `plugin/scripts/shipped-shell-reachability.ts`：删除私有 `walkFiles`（relative-prefix / `Dirent` 分类 /
  目录级 skip-set），改为单行适配器 `listFilesUnder(dir, skipDirs)` 委托
  `walkFiles(dir, { sort: false, prune: (name, isDir) => isDir && skipDirs.has(name) })`；7 个调用点经它。
- `plugin/scripts/fs-walk.ts`：header 记录本轮（family 收口），并写明没有「下一个 walker」可扫。

两条轴按 fs-walk header 的要求仍属于调用方，各调用点注释写明：分类方式（`stat` vs `dirent`）、
prune 形状（目录 only、按 basename）、遍历顺序（`sort: false`；reachability 的 reachable map 是
first-write-wins，重排会改写 `reachableReasons` 的归因，是读数变化而非装饰）。

## 证据（逐条 AC 的实跑读数）
载体：worktree 内 `.quay/ac-local-recursive-walkers/`（`verify.sh` / `verify.out` / `scoped-gate-green.log`，均 gitignored）。

AC1 —— finding 描述的问题被复核并处置：
- 私有递归定义剩余：`grep -n '^function walkFiles'` 对两文件 ⇒ `(none)`。
- 残留 `readdirSync` 3 处（codex-plugin-package.ts:575/879/929），全部是单层
  `.readdirSync(<dir>, { withFileTypes: true })` + `.filter/.map` 的目录列举，**无递归**。
- 两文件均有 `import { walkFiles } from "./fs-walk.ts"`（codex:70 / shipped:56）。

AC2 —— 处置结论可核（修掉；等价性是测出来的，不是断言的）：
- 合成树 differential（含 file named like a skip-dir / symlinked dir / symlinked file / dangling symlink）：
  `PASS codex-walker: old=9 new=9`、`PASS shipped-walker: old=8 new=8`、order PASS ×2（exit 0）。
- 真实仓库 differential（编辑前 baseline vs 编辑后）：`deriveSkillRuntimeClosure` + `deriveReachability` +
  `judgeShellReachability` 输出 **byte-identical**（`diff before.json after-rerun.json` 为空）。
  读数：closure skills=27 references=66；reachability evaluated=true reachable=79 unreachable=9 rootFiles=248。
  （`judgeShellReachability` 的 FAIL 是「拿 plugin 源树当 artifact 读」的既有读数，前后一致，不是本改动引入。）
- 消费者自身测试：`plugin/test/fs-walk.test.mjs` 24/24 pass；`plugin/test/codex-plugin-package.test.mjs`
  15 pass / 0 fail / 1 precondition skip。
- 真实 CLI：`shipped-shell-reachability.ts --json --repo-root .` exit 0，evaluated=true。
- **scoped 门（fan-in 同一条命令）**：`bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-local-recursive-walkers --allow-thin`
  ⇒ `GATE_EXIT=0`，tests=40 / pass=39 / fail=0 / skipped=1（skip 是需要真实 publish artifact 的前置）。
  首轮曾以 `PREBUILT_DIST_MISSING`（exit 3）失败，随后按 test.sh 自身指出的三步在 worktree 内建 dist 后复跑转绿。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `local-recursive-walkers`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796827307783`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过 —— 见「证据」：两处 differential + 两个测试文件 + 真实 CLI 读数 + scoped 门 GATE_EXIT=0
- [x] ⛔ 探针只立案不执行 —— 修复与验证全部由派发链（worker session）执行；例程只写了 `.quay/routine-findings.jsonl` 的 finding 与 filing-round，未改任何 tracked 文件

## ADR-007 dark-axis
该轴仍暗,理由:archguard CLI 不在本机（command -v archguard 空）且 archguard MCP 不可用（ToolSearch select 零结果），L_D/L_G 无读数；本改动只新增 2 条指向 fs-walk.ts 的导入边，而 fs-walk.ts 的本地 import 数为 0，经它成环在结构上不可能——这是论证，不是读数，故按暗轴记录

## Touches
- `plugin/scripts/fs-walk.ts`
- `plugin/scripts/codex-plugin-package.ts`
- `plugin/scripts/shipped-shell-reachability.ts`
- `tasks/gap-routine-semantic-dedup-scan-local-recursive-walkers.md`
