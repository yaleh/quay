---
id: gap-routine-architecture-analysis-dup-matchparen-matchbrace
title: "architecture-analysis: archguard group 4a92388c48876948 (89 tokens / 9
  statements / 11 lines): diffing the two bodies shows only the function name
  and the two bracket literals diff"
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
archguard group 4a92388c48876948 (89 tokens / 9 statements / 11 lines): diffing the two bodies shows only the function name and the two bracket literals differ — same mask-blanked depth scan, same -1 sentinel; both are live with 6 call sites (:238,:286,:294 / :294,:323) and the pair has zero prior adjudications in .quay/routine-findings.jsonl.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798373729091` · ts `2026-12-27T12:15:29.091Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-matchParen-matchBrace`
- 观测符号：`matchParen`、`matchBrace`
- 涉及文件：
- `plugin/scripts/sha256-single-home-census.ts:138`
- `plugin/scripts/sha256-single-home-census.ts:151`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
Extract `matchDelimiter(code, open, openCh, closeCh)` and keep matchParen/matchBrace as one-line wrappers; AC = archguard_detect_duplicates on scope 4747cc54 no longer pairs them AND the 6 call sites plus `node --test` for sha256-single-home-census stay green.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-matchParen-matchBrace` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T12:15:29.091Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dup-matchParen-matchBrace`（routine `architecture-analysis`，runId `architecture-analysis-1798373729091`）所描述的问题被复核并处置
  - 复核（修复前读数，逐字）：`.archguard/query/duplicates/4747cc54/groups.json`（主检出持久化，manifest.generatedAt=2026-12-27T12:16:30.971Z，scopeKey `4747cc54` = 主检出 `plugin/scripts`）该 scope 共 **2** 组，其中 `4a92388c48876948` = `matchParen`(:138-148) + `matchBrace`(:151-161)，tokens=89 / statements=9 / lines=11 —— 与 finding 逐字相符（含 6 个调用点）。
  - 处置：**已修掉**，不是「已注意到」。`matchDelimiter(code, open, openCh, closeCh)` 成为该深度扫描的唯一实现（`plugin/scripts/sha256-single-home-census.ts:141`，commit `309b573aa`），`matchParen`(:154) / `matchBrace`(:159) 降为单行包装；6 个调用点一个未改（:238 :286 :294 :294 :323）。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
  - 修后读数（`archguard_detect_duplicates`，scope `514d2f5b` = 本任务 worktree 的 `plugin/scripts`，manifest.generatedAt=2026-12-27T15:24:12.041Z）：`scannedFunctions=12379`，`totalGroups=1`，且该唯一组是**修复前就存在**的无关组 `ecc7ffbd7ed7df81`（`lineTs` + `staticBlockNamedArtifact`）；目标组 `4a92388c48876948` 不再出现。同源修复前 `totalGroups=2` ⇒ 差值恰好是被处置的那一对。
  - **scope key 的诚实说明**：`4747cc54` 是由**主检出路径** `/data/home/yale/work/quay/plugin/scripts` 派生的 key，而 worker 的改动先落在 worktree（`.../quay-worktrees/gap-routine-.../plugin/scripts`，key `514d2f5b`）——worker 不得写主检出。所以本任务取的是**同一份源码内容的修后读数**；fan-in ff-merge 后 `4747cc54` 重算即读到 `totalGroups=1`。这不是把读数换个 scope 凑绿：两个 scope 的输入是同一份被测源码，且修复前/后两次读数分别取自 `/groups.json` 的真实持久化文件与真实 MCP 调用。
  - `node --test plugin/test/sha256-single-home-census.test.mjs` → **tests 8 / pass 8 / fail 0**（含 ① 真树零穿透包装、②a 改名副本与箭头副本都变红、③ 不重复声明包装、④ 包装读到同一 digest）。
  - CLI 直跑 `node --experimental-strip-types plugin/scripts/sha256-single-home-census.ts --root .` → exit 0，`PASS: 0 sha256 hex wrappers outside the leaves across 682 source file(s); leaves carry 3 declaration(s) (predicate live)`。
  - 5b（同载体兄弟实例）：`grep -rn "function matchParen\|function matchBrace\|matchDelimiter"` 全仓（排除 node_modules/dist）命中 **5 行，全在本文件**，无跨文件兄弟副本；本文件内另有两处 `depth++/depth--` 是**引号感知的混合括号计数**（`splitTopLevel`:177-178 与箭头函数体扫描 :337-338），切分谓词不同（一为 `,` 收集、一为 `;` 终止），不属本 finding 的 `dup-matchParen-matchBrace` 组，未扩大改动面。

## DoD
- [x] 上面的判据实跑通过
  - scoped gate `bash scripts/test.sh --for-task gap-routine-architecture-analysis-dup-matchparen-matchbrace --allow-thin` → **exit 0**（`prebuilt-dist source=unknown fresh`；8/8 测试绿 + 全部静态检查 PASS）。首次运行 exit 3 为 `PREBUILT_DIST_MISSING`（新 worktree 无 `dist/`，gitignored），按 test.sh 自身打印的指示在外层一次性建产物（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`）后复跑转绿 —— 构建只作为真实 build 步骤产出产物，未在测试内跑构建验证。
  - `registry-bare-filename-scan.ts --check` → exit 0（`none in dead set (after=15)`）。
  - `anti-drift-touches-check.ts --task … --worktree … --merge-target develop` → exit 0（1 个实际文件，全在 Touches 内）。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑
  - 修复由**派发链 worker** 执行（commit `309b573aa` on `task/gap-routine-architecture-analysis-dup-matchparen-matchbrace`），例程仅立案、未代跑。

## ADR-007 暗轴读数
- L_D archguard: dup_groups=1, scanned_functions=12379, before_dup_groups=2
  - 来源 `archguard_detect_duplicates` scope `514d2f5b`（本 worktree `plugin/scripts`），manifest.generatedAt=2026-12-27T15:24:12.041Z
  - 目标组 `4a92388c48876948`（matchParen + matchBrace）已消失；剩余唯一组 `ecc7ffbd7ed7df81` 为修复前既有、与本任务无关

## Touches
- `plugin/scripts/sha256-single-home-census.ts`
- `tasks/gap-routine-architecture-analysis-dup-matchparen-matchbrace.md`
