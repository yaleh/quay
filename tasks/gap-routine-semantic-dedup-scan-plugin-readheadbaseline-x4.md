---
id: gap-routine-semantic-dedup-scan-plugin-readheadbaseline-x4
title: "semantic-dedup-scan: Four copies of the same `git -C root show
  HEAD:<rel>` + try/catch->null bootstrap seam re-declared with inconsistent
  maxBuffer/stdio (import-graph-check omits "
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
Four copies of the same `git -C root show HEAD:<rel>` + try/catch->null bootstrap seam re-declared with inconsistent maxBuffer/stdio (import-graph-check omits stdio, so git's fatal can leak into the reading).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797853071560` · ts `2026-12-21T11:37:51.560Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|plugin-readheadbaseline-x4`
- 观测符号：`readHeadBaseline`
- 涉及文件：
- `plugin/scripts/checker-mechanical-spine-check.ts:296`
- `plugin/scripts/import-graph-check.ts:795`
- `plugin/scripts/sh-census-check.ts:910`
- `plugin/scripts/shipped-set-rules.ts:438`
- kind：`divergent-implementation`
- verdict：`real-duplication`

## Requested action
merge onto gate-script-base's git() wrapper

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|plugin-readheadbaseline-x4` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T11:37:51.560Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `plugin-readheadbaseline-x4`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797853071560`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Disposition
**复核**：finding 记录逐字取自 `.quay/routine-findings.jsonl:5073`（`findingId:"plugin-readheadbaseline-x4"`,
`dupKind:"divergent-implementation"`, `verdict:"real-duplication"`, `files` = 上面四处），属实。

**处置：已修（不是「已注意到」）。** 四处私有的 `git -C root show HEAD:<rel>` + try/catch→null 收敛到一个
home —— `plugin/scripts/git-runner.ts` 的 `showFile(root, ref, rel)`（`gate-script-base.git()` 与两个 ratchet
检查器本来就读 HEAD 文件的那片叶子），调用方只保留各自的基线 **schema** parse：
- `checker-mechanical-spine-check.ts` `readHeadBaseline` → `showFile(root,"HEAD",EXEMPTIONS_REL)` + `parseExemptions`
- `import-graph-check.ts` `readHeadBaseline` → `showFile(root,"HEAD",relPath)` + 三 numeric 校验
- `sh-census-check.ts` `readHeadBaseline` → `showFile(root,"HEAD",relPath)` + 两 numeric 校验
- `shipped-set-rules.ts` `readHeadBaseline` → `showFile(repoRoot,"HEAD",rel)` + `readBaselineText`
同一 seam 的另一半（两处私有 `rev-parse --verify HEAD` guard）也收敛到 git-runner 的三态 `headExists`，
fold 不变（无 HEAD / git 不可问 ⇒ bootstrap 读数）。

**可核读数**（在任务 worktree 内实跑）：
- `grep -n 'show", \`HEAD:\|rev-parse", "--verify", "HEAD"' <四文件>` ⇒ **0 命中**（exit 1，无私有 HEAD 读取残留）
- `grep -rn 'showFile' plugin/scripts/*.ts` ⇒ **1 个 home + 4 个调用点**（checker:300 / import-graph:802 / sh-census:918 / shipped-set:443）
- `SHOW_FILE_MAX_BUFFER = 16 * 1024 * 1024` 一处声明，`showFile` 用它 —— 不再有 per-caller maxBuffer/stdio 分歧；
  两个流由 runner 的 `spawnSync` 捕获，bootstrap 态 git 的 `fatal:` 不再漏进日志
- 回归：`plugin/test/git-runner.test.mjs` 新增 3 条断言（按位置过 non-code mask：四文件不得再声明 HEAD 读取 /
  必须 import `showFile` / `showFile` 必须用声明的 buffer）；受影响 5 个测试文件 `scripts/test.sh` ⇒ **tests 112, pass 112, fail 0**

- 该轴仍暗,理由: 本任务只把四处私有 `git show HEAD:<rel>` 收敛到既有 git-runner 叶（函数体内删除/替换，未新增或移除模块依赖边），L_D/L_G 无增量可测，本轮未重新跑 archguard。

## Touches
- `plugin/scripts/checker-mechanical-spine-check.ts`
- `plugin/scripts/import-graph-check.ts`
- `plugin/scripts/sh-census-check.ts`
- `plugin/scripts/shipped-set-rules.ts`
- `plugin/scripts/git-runner.ts`
- `plugin/test/git-runner.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-plugin-readheadbaseline-x4.md`