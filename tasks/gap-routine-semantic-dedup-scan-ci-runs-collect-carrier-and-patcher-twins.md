---
id: gap-routine-semantic-dedup-scan-ci-runs-collect-carrier-and-patcher-twins
title: "semantic-dedup-scan: J=0.93 and J=0.80 pairs whose only delta is the
  predicate and the field literal (prereqProvision vs schedulerMs); every other
  line — ENOENT-to-empty, blank ski"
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
J=0.93 and J=0.80 pairs whose only delta is the predicate and the field literal (prereqProvision vs schedulerMs); every other line — ENOENT-to-empty, blank skip, byName set, changed flag returning null — is identical

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797939510011` · ts `2026-12-22T11:38:30.011Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|ci-runs-collect-carrier-and-patcher-twins`
- 观测符号：`knownPrereqRunsFromCarrier`、`knownSchedulerRunsFromCarrier`、`prereqPatch`、`schedulerPatch`
- 涉及文件：
- `plugin/scripts/ci-runs-collect.ts:938`
- `plugin/scripts/ci-runs-collect.ts:968`
- `plugin/scripts/ci-runs-collect.ts:1005`
- `plugin/scripts/ci-runs-collect.ts:1025`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract knownRunsFromCarrier(path, has) and patchField(existing, incoming, has, key)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|ci-runs-collect-carrier-and-patcher-twins` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-22T11:38:30.011Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `ci-runs-collect-carrier-and-patcher-twins`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797939510011`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Disposition（处置：已修掉 —— 抽取，非「已注意到」）

finding 的两处 `byte-identical-body` 已按 `suggestedAction` 抽取，公共行为不变：

| 抽取物 | 原先的两份 | 现在 |
|---|---|---|
| `knownRunsFromCarrier(carrierPath, has)` | `knownPrereqRunsFromCarrier` / `knownSchedulerRunsFromCarrier` 各自一份同一读面 | 一个读面 + 两个一行 wrapper（导出名不变） |
| `patchField(existingJobs, incomingJobs, has, key)` | `prereqPatch` / `schedulerPatch` 各自一份同一补全面 | 一个补全面 + `enrichable` 里两次调用 |
| `FieldProbe`（判定形状） | 两处各自内联「该字段算不算已经在」 | 同一个谓词类型 —— 读面与补全面不再可能对同一件事有两种定义（缺 ≠ 0，硬规则 6） |

复核读数（同一文件、develop vs 本分支，`grep -Fc` 可复算）：

- `const jobs = Array.isArray(r.jobs) ? r.jobs : [];` → develop 2 / 本分支 1
- `const byName = new Map<string, Record<string, unknown>>();` → develop 2 / 本分支 1
- `if (!Array.isArray(existingJobs) || !Array.isArray(incomingJobs)) return null;` → develop 2 / 本分支 1

行为不变的正臂：`node --experimental-strip-types --test plugin/test/ci-runs-collect.test.mjs`
→ 60 pass / 0 fail（含两条读面的「缺 ≠ 已知」臂、两条 `writeCarrier 就地补全` 臂、以及
两个 job 级补全在同一行上串联的臂）。类型面：
`tsc --ignoreConfig --noEmit --target ES2022 --module esnext --moduleResolution bundler
--allowImportingTsExtensions --skipLibCheck --types node plugin/scripts/ci-runs-collect.ts` → exit 0。

「复发」这半边的口径：`concept_recurs_after_merge` 的读数是 routine `semantic-dedup-scan`
**合并后**下一轮重扫给出的「同 concept_key 记录数」，本任务⛔ 不提前把它记为 0（那是未来一轮的读数，
不是本轮的观测）。

## Dark axis（ADR-007）

- L_G archguard-runner: entitySccCount=0, directoryCycleCount=0（六个 scope 全部 evaluated=true，本 worktree 上实跑 `plugin/scripts/archguard-runner.ts --root .`，exit 0）

## Touches
- `plugin/scripts/ci-runs-collect.ts`
- `tasks/gap-routine-semantic-dedup-scan-ci-runs-collect-carrier-and-patcher-twins.md`
