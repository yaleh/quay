---
id: gap-meta-priorreasoning
title: architecture-review judge prompt carries U+0000 from prior-round
  reasoning, so every due round dies at spawn
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
archReviewJudgePrompt interpolates prior-round judge text (priorReasoning) and cluster labels verbatim into argv[14]; the last judged record's reasoning contains a U+0000 character, so child_process.spawn throws 'The argument args[14] must be a string without null bytes', which the driver classifies as the retryable 'no-stdout' (empty capture, one futile retry) — the last 8 architecture-review facts in .quay/quality-round.jsonl (16:28-21:52Z on 2026-12-15) are all this same failure, while drivers.quality.consecutiveFailedRounds stays at 1 because non-due rounds read verified, so the quality guard is dark and the counter cannot see it.

本轮读数（drivers.quality.lastRoundOutcome）= `"failed"`，采于 2026-12-15T21:55:08Z，由 meta-driver 机械采集。
涉及机制关键词：`priorReasoning`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import {archReviewJudgePrompt} from './plugin/scripts/quality-gate-driver.ts';const N=String.fromCharCode(0);const p=archReviewJudgePrompt([{clusterId:'c1',primitive:'p',files:['a.ts'],rawCount:2,label:'x'+N+'y'}],'.',[{clusterId:'p1',primitive:'p',priorVerdict:'abstract',priorRound:1,label:'l',files:['a.ts'],priorReasoning:'r'+N+'s'}]);if(p.indexOf(N)>=0){console.error('judge prompt still carries U+0000 -> spawn throws and the round fails');process.exit(1)}if(p.indexOf('c1')<0||p.indexOf('p1')<0){console.error('sanitization dropped the cluster/prior block instead of replacing the NUL');process.exit(1)}console.log('no-nul')"` ⇒ The judge prompt carries no U+0000 for NUL-bearing cluster labels or priorReasoning while still carrying both blocks, so argv[14] is spawnable and the next due round records a judge outcome instead of the spawn TypeError.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- **病根坐实（live carrier，2026-12-16）**：`.quay/architecture-review-round.jsonl` 最后一条 judged 记录（round 125）里 `P2-judgment-rewrites` 的 `reasoning` 含 1 个真 NUL（judge 在 JSON 里写 `\u0000` 转义，`JSON.parse` 物化为 U+0000）。`readPriorRoundFindings` 把它读成 prior finding ⇒ `archReviewJudgePrompt` 原样插值进 argv[14] ⇒ `spawn` 同步抛 `The argument 'args[14]' must be a string without null bytes`。
- **判据实跑（AC 命令逐字）**：输出 `no-nul`，exit 0。
- **判据能取假（负控制）**：把 `plugin/scripts/quality-gate-driver.ts` 还原成修复前版本（HEAD）后跑同一条 AC 命令 ⇒ exit 1，输出 `judge prompt still carries U+0000 -> spawn throws and the round fails`；恢复修复后 ⇒ exit 0。
- **修复作用于真实输入（live carrier）**：用 round 125 的真实 prior findings 构造 prompt ⇒ `prior state=read round=125 NUL-bearing findings=1 (P2-judgment-rewrites)`、`NUL count in prompt=0`、`spawn of the REAL prompt: status=0 error=none`。
- **同一载体其余构造点一并修（硬规则 5b）**：`sanitizeNulForArgv`（U+0000 → 可见 `\u0000` 记法，⛔ 不删除）覆盖 `poolJudgePrompt` / `archReviewJudgePrompt` / `buildArchGapWorkerPrompt` / `buildPackagingGapWorkerPrompt` / `buildInstrumentDecayGapWorkerPrompt` 与 probe argv 闭包共 6 个「prompt → argv」构造点；`plugin/test/quality-gate-driver.test.mjs` 新增 3 条测试（含 `spawnSync` 抛/不抛的对照 + 6 点覆盖守卫），该文件 123/123 pass。

## ADR-007 暗轴记录
- 该轴仍暗,理由:本任务只在既有 prompt 构造点加字符串净化（argv 边界，单文件），未新增或删除模块与依赖边，本次改动不产生可测的 L_D/L_G 读数。

## Touches
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/quality-gate-driver.test.mjs`
- `tasks/gap-meta-priorreasoning.md`