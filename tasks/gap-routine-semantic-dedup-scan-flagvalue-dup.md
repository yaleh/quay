---
id: gap-routine-semantic-dedup-scan-flagvalue-dup
title: "semantic-dedup-scan: Byte-identical indexOf+next-arg guard duplicated
  while a canonical exported flagValue exists, but the canonical one lacks the
  next.startsWith('--') guard so th"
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
Byte-identical indexOf+next-arg guard duplicated while a canonical exported flagValue exists, but the canonical one lacks the next.startsWith('--') guard so the merge must carry the stricter semantics.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798285183206` · ts `2026-12-26T11:39:43.206Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|flagvalue-dup`
- 观测符号：`flagValue`
- 涉及文件：
- `plugin/scripts/coldstart-warmup-carrier.ts:1860`
- `plugin/scripts/semantic-warmup-coordinator.ts:578`
- `plugin/scripts/gate-script-base.ts:295`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|flagvalue-dup` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-26T11:39:43.206Z

## Disposition
已修掉（merge 到 canonical，且 stricter semantics 由 canonical 承接）。

- `plugin/scripts/gate-script-base.ts`：`flagValue` 的正文换成两份副本的**严格**写法
  `if (idx === -1) return undefined; const next = argv[idx + 1]; return next === undefined || next.startsWith("--") ? undefined : next;`
  —— 即「`--root --json` 里的 `--json` 不是一个值」。副本与 canonical 只有这一处输入不同（旧 canonical 会返回 `"--json"`，
  两个调用点随后把它交给 `path.resolve()`，等于把一个旗标当成用户点名的目录：硬规则 3b）。
- `plugin/scripts/coldstart-warmup-carrier.ts` / `plugin/scripts/semantic-warmup-coordinator.ts`：删除各自的私有副本，
  改为从 `./gate-script-base.ts` 导入（两文件本来就已从同一模块导入 `isDirectEntrySafe`，未新增依赖边）。
- 语义面：对这两个调用点是**中性**（它们本来就是这个读法），对其余 ~330 个调用点是一次收紧；
  真正以 `--` 开头的值改走 parseArgs() 的 `--flag=value` 拼写（注释已写明这条出口）。

可核证据（本轮实跑）：

- `node --test --experimental-strip-types plugin/test/gate-script-base.test.mjs` → 113 pass / 0 fail
- 新增 ratchet：`flagValue: defined exactly ONCE under plugin/scripts (gate-script-base.ts)` +
  `no former carrier declares it, and each IMPORTS it from the base`（此前 flagValue **没有任何** 单一定义 ratchet，
  这正是第一轮删掉 ~54 份副本后仍有两份活着的原因）
- 负控制：往 `plugin/scripts/` 放回一份副本 ⇒ ratchet 按名报红
  （`found: gate-script-base.ts, zz-flagvalue-negative-control.ts`），随后删除该文件
- `npx tsc --noEmit` → exit 0；`plugin/test/{coldstart-warmup-carrier,semantic-warmup-coordinator-resume,registry-bare-filename-scan}.test.mjs` → 46 pass / 0 fail
- 顺带修掉两处**断言了旧契约**的注释（`registry-bare-filename-scan.ts` 及其测试）：那里本地的 `--` guard 现在是第二道防线（另挡空白串），不再是唯一一道。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `flagvalue-dup`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798285183206`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/coldstart-warmup-carrier.ts`
- `plugin/scripts/semantic-warmup-coordinator.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/gate-script-base.test.mjs`
- `plugin/scripts/registry-bare-filename-scan.ts`
- `plugin/test/registry-bare-filename-scan.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-flagvalue-dup.md`

## ADR-007 dark-axis
该轴仍暗,理由:本 finding 是同一文件内共享原语的去重/语义收紧，未改变 packages/ 的依赖结构、循环或包粒度 —— L_D/L_G 的读数载体（archguard 结构分析）不在本次改动的判定面上，故不产出数值读数。
