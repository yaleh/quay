---
id: gap-routine-architecture-analysis-dup-readjson-private-pair-host-doctor-host-parit
title: "architecture-analysis: archguard_detect_duplicates at defaults (scope
  4747cc54 plugin/scripts, generatedAt 2026-12-08T14:50:23Z, 336 files / 9782
  functions) returns exactly this on"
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
archguard_detect_duplicates at defaults (scope 4747cc54 plugin/scripts, generatedAt 2026-12-08T14:50:23Z, 336 files / 9782 functions) returns exactly this one group: host-doctor.ts:110 and host-parity-check.ts:67 each carry a private readJson with the same readText→JSON.parse→null-on-throw body differing only in parameter name, while gate-script-base.ts:584 already exports readJsonOrNull with the identical contract and BOTH files already `import { parseArgs as baseParseArgs, helpExit } from './gate-script-base.ts'` — so each copy is a reinvention of an already-imported leaf, and the sibling helpers in the same block (readText :102/:64, exists, dirNames :141/:72) sit below the 50-token instrument floor and were reported separately today

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1796741340351` · ts `2026-12-08T14:49:00.351Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`readJson`、`readJsonOrNull`、`readText`、`dirNames`
- 涉及文件：
- `plugin/scripts/host-doctor.ts:110`
- `plugin/scripts/host-parity-check.ts:67`
- `plugin/scripts/gate-script-base.ts:584`
- kind：`duplication`
- verdict：`CONFIRMED real duplication (6 statements / 53 tokens / 9 lines, group hash 65a014e80c50c445) and the third member of a helper block the semantic-dedup-scan routine already reported TODAY (dir-names-pair, read-file-or-null-private-copies-left — both rejected at quality-dedup-rate), so this is a recurrence, not a novel subject`

## Requested action
Merge, do not split: replace both private readJson copies with the imported readJsonOrNull (one import line per file, no new module, no directory-cycle risk since gate-script-base is already a leaf dependency of both), and fold this into the existing helper-block cluster carrier rather than filing a separate task per helper; AC: neither file declares readJson, both import readJsonOrNull, host-doctor/host-parity exit codes unchanged, plugin suite green

## 处置记录（5b：同一 body 的其它实例也一并处置）

已修（FR-1）。三处私有/内联的 parse-or-null 读法全部改读 `gate-script-base.ts` 的 `readJsonOrNull`：

- `plugin/scripts/host-doctor.ts`：删除私有 `readJson`，import 增 `readJsonOrNull`，8 处调用点改名。
- `plugin/scripts/host-parity-check.ts`：同上，2 处调用点改名。
- `plugin/scripts/suite-state-trigger.ts:647`（**finding 未列、5b 扫描新增**）：该处原样内联
  `try { return JSON.parse(fs.readFileSync(p, "utf8")) as T } catch { return null }` —— 与共享导出**逐字同 body**，
  仅形态不同（内联 fs 读 vs 委托 readText）。一并合入，3 处调用点改名。`experiment-manifest.ts:252` 的
  `function readJson` 返回 `{value, exists, readable, error}` 四字段状态记录，**契约不同，判定为类外**，未动。

语义等价（不是行为变更）：两条路径在「读失败」与「解析失败」上都返回 `null`（readText 的 null 分支 ≡ catch）。

### 判定产物：类守卫（把 AC 变成可长期复查的谓词）

`plugin/test/gate-script-base.test.mjs` 的 `PARSE_OR_NULL_CARRIERS` 由 2 条扩到 5 条（新增三处载体）。
原有谓词只有 `/JSON\.parse\(fs\.readFileSync\(/` 这一条 —— **它对 host 两文件恒真**（它们解析的是
`readText()` 的返回值，从不内联 fs 读），因此新增第二条谓词 `/function\s+readJson\b/`（finding 点名的声明形态）。
import 谓词由只认双引号放宽为 `["']`：三处新载体用单引号，不放宽会让这半条守卫因**引号拼写**而非契约转绿。

**双向干跑（硬规则 2 的零计数配套动作，本任务的负控制）**：把三条谓词对着 `git show develop:<file>` 的
pre-fix 源跑一遍 → host-doctor `inline=false decl=true import=false` RED、host-parity-check 同、
suite-state-trigger `inline=true decl=true import=false` RED；两个早先已修的载体 GREEN。谓词的
**已知边界**（写进测试注释，硬规则 3b）：它是 name+shape 谓词而非 parser，换个名字的副本会穿过它，
那类由仪器（archguard）发现，不由本守卫兜底。

### 退出码不变（AC 的一半，取真实读数）

同一命令、同一台机、同一时刻各跑一次（worktree vs 主检出 develop 基线）：
`host-doctor` 0 → 0；`host-parity-check` 0 → 0。逐 check 的 `(name, state)` 序列完全一致
（verdict/exit 也相同）；唯一差异是报告里回显的 `root` 路径。

### 实跑读数（DoD）

- scoped gate（`scripts/test.sh --for-task <id> --allow-thin`，worktree，merge develop 后）：**EXIT=0，tests 221 / pass 221 / fail 0**。
  首次运行是 `PREBUILT_DIST_MISSING`（全新 worktree 无 dist，exit 3 且 0 条失败行 —— 不是本任务的红），
  按脚本自报的三条 build 命令产生产物后转绿；merge develop 带入更新的 `.ts` 后**重建**再跑（避免 STALE）。
- `worker-driver --verify-run`：`exitCode 0 / classification "green" / mustFix []`。
- `anti-drift-touches-check --merge-target develop`：`4 actual file(s), all within declared Touches (6 glob(s))`。

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-08T14:49:00.351Z

## ADR-007 dark-axis record
- L_G private_parse_or_null_copies: 0 (plugin/scripts; `grep -c 'JSON.parse(fs.readFileSync('` = 0 in all three carriers, class guard green on 5 carriers / red on their pre-fix sources)

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dup-readjson-private-pair-host-doctor-host-parity`（routine `architecture-analysis`，runId `architecture-analysis-1796741340351`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/host-parity-check.ts`
- `plugin/scripts/suite-state-trigger.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/gate-script-base.test.mjs`
- `tasks/gap-routine-architecture-analysis-dup-readjson-private-pair-host-doctor-host-parit.md`