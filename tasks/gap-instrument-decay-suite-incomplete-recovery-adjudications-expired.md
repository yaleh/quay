---
id: gap-instrument-decay-suite-incomplete-recovery-adjudications-expired
title: "instrument-decay: fan-in-step-trace.jsonl 的 3 个 rate-stopped
  分组（suite-incomplete / suite-recovery / suite-recovery-blocked）裁定于 2026-11-22
  过期 — 复核后刷新 reviewAfter"
status: ready
labels:
  - gap
  - defect
  - meta
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**Finding（2026-12-12 复核实读，主检出 `/data/home/yale/work/quay`）。**
`node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`

```
decayedCount=3  adjudicatedCount=7  totalRecords=32539  freshest=2026-12-12T13:24:41.124Z  groupCount=32
decayed:
  suite-incomplete        count=153  lastWrite=2026-12-11T09:48:52.378Z
  suite-recovery          count=161  lastWrite=2026-12-11T09:50:53.356Z
  suite-recovery-blocked  count=85   lastWrite=2026-12-11T09:50:53.356Z
每条 detail 均为：adjudication expired at 2026-11-22T00:00:00.000Z — re-review it (an adjudication is not a permanent exemption)
```

三条裁定（MANIFEST `adjudicated[]` 的 `suite-incomplete` / `suite-recovery` / `suite-recovery-blocked` 三项）`kind` 均为 `conditional-on-input`，`reviewAfter` 停在 `2026-11-22T00:00:00.000Z`，已过期约 20 天。

**复核定论：成因仍然成立，应续期；不是写手腐烂，也不是「触发长期不发生」。**

- **写手路径在 HEAD 上仍在**：`plugin/scripts/worker-fan-in.ts:4748` 写 `suite-incomplete`；`:4846` / `:4859` / `:4875` 写 `suite-recovery`；`:4984` 写 `suite-recovery-blocked`。
- **直接重跑两条既有条件命令，均 exit 0**：
  - `SUITE_INCOMPLETE_TRIGGER_CMD`（suite-incomplete 的触发输入读数，读 `.quay/verification-round.jsonl` 的原轮 `notEvaluated`）：窗口内没有「一轮真的没得出完整结论」却未在 120s 内留痕的原轮。
  - `RECOVERY_LADDER_CONDITION_CMD`（suite-recovery / suite-recovery-blocked 共用）：最近一次降档/耗尽之后，每条 `suite-incomplete` 都等到了同 task 的认证。
- **载体侧佐证**：自末次写入 `2026-12-11T09:50:53.356Z` 之后共 47 条 `suite-end`（33 条 ok:true / 14 条 ok:false）；14 条红全部走 rerun 路径（14 条 `rerun`、7 条 `baseline-red-exempt`、2 条 `suite-rerun-green`），**0 条 `suite-incomplete` / `suite-recovery` / `suite-recovery-blocked`** ⇒ 恢复阶梯的触发（incomplete / OOM）确实没有发生，红是普通红。
- **节奏判据**：末次写入距今约 27.5h，而三组自身历史最大写入间隔分别为 575.0h / 616.9h / 616.1h ⇒ 远未超出自身节奏，不满足「触发未发生远超自身节奏」的立案条件（若是 writer rot，缺口不会只比 24h 线多 3.5h 且远端仍有一串同源写入）。

**为何仍要立案，而不是只报告裁定。** 裁定已过期 ⇒ 检测器当前把三组放进 `decayed[]`（读数仍暗）。上一轮同类任务 `gap-instrument-decay-fan-in-step-trace-adjudications-expired`（done）只续期了它当时读数里的 6 组，未覆盖这三组（它们当时尚未越过 Shape B 的 24h 伴生陈旧线）；这是同一机制的兄弟实例遗漏（硬规则 5b）。不续期，`decayedCount=3` 会持续为红；而「不算腐烂」也不得等于「从读数里消失」（硬规则 3b）。

<!-- dedup-ref --> prior-claim: `gap-instrument-decay-fan-in-step-trace-adjudications-expired`（done；同机制：本载体的过期裁定复核 + 续期，但它覆盖的 6 组不含本任务的三组）。相关但不同机制：`gap-instrument-decay-explained-absence-declarations`、`gap-instrument-decay-suite-recovery-groups-unadjudicated`（均 done，建立这些裁定的机制本身）。合并检查：`task-granularity-advice.ts --touches plugin/scripts/instrument-decay-check.ts` 的 `peers=[]` ⇒ 无打开 peer，kept separate（本任务只刷新这三组的 `reviewAfter`，不改判定逻辑）。

## AC

- [ ] AC1（现状复现，机器面）主检出跑 `node --experimental-strip-types plugin/scripts/instrument-decay-check.ts --carrier fan-in-step-trace.jsonl --no-block --json`，断言 `decayedCount === 3`；`decayed[]` 的分组集合恰为 {suite-incomplete, suite-recovery, suite-recovery-blocked}；每条 `detail` 匹配 `/adjudication expired at 2026-11-22T00:00:00.000Z/`。贴出 `decayed[]` 全文（group/count/lastWrite/detail）、`freshest`、`totalRecords`。判据可假：任一条恢复写入或已续期，读数即改变。
- [ ] AC2（conditional-on-input：直接重跑条件）在仓库根逐一执行 `SUITE_INCOMPLETE_TRIGGER_CMD`（suite-incomplete）与 `RECOVERY_LADDER_CONDITION_CMD`（suite-recovery / suite-recovery-blocked 共用），断言 **exit 0**；贴出每条命令与 exit 码/输出。判据可假：任一条件 exit≠0 ⇒ 该组「成因已消失」，改按写手/触发修复收口，**不得续期**。
- [ ] AC3（写手路径在 HEAD 上仍在）用 `grep -n` 断言 `plugin/scripts/worker-fan-in.ts` 的 :4748 写 `suite-incomplete`、:4846/:4859/:4875 写 `suite-recovery`、:4984 写 `suite-recovery-blocked`；贴出命中行。判据可假：任一路径消失/改名 ⇒ 该组是写手腐烂，不得续期。
- [ ] AC4（机制落点）只改 MANIFEST `adjudicated[]` 中这三组的 `reviewAfter`：新值取本次提交当天起 14–18 天（沿既有先例），不早于提交日、不晚于提交日 + 30 天；`reason` 按本轮复核读数更新（写明两条条件命令 exit 0、末次写入时刻与距今、历史最大间隔）。**不改 Shape B 判定逻辑、不改任何 `conditionCmd`、不加永久豁免开关、不动其它组。** 贴 `git diff`。
- [ ] AC5（正负控制：读数不消失 + 过期仍然生效）① 正控制：改动后按墙钟跑同一条 detector 命令，断言这三组从 `decayed[]` 移动到 `adjudicated[]`，并带 **与 AC1 相同的 count/lastWrite**（⛔ 不得因「不算腐烂」从读数消失，硬规则 3b）。② 负控制：`--now <新 reviewAfter + 1 天>` 重放同一份载体，断言这三组回到 `decayed[]`、detail 点名新的过期时刻，且 `adjudicatedCount` 相应减少——证明续期不是永久白名单。贴两次 `--json` 的相关字段。
- [ ] AC6（回归）`bash scripts/test.sh --for-task gap-instrument-decay-suite-incomplete-recovery-adjudications-expired` 通过（含 `plugin/test/instrument-decay-check.test.mjs`；其现有的过期负控制用例必须仍绿）；贴 scoped 静态检查与命中文件的 tests/pass/fail。

## DoD

- [ ] AC1–AC6 全绿；改动只在 `plugin/scripts/instrument-decay-check.ts`、`plugin/test/instrument-decay-check.test.mjs`（仅当需要补用例时）与 `tasks/<本任务 id>.md`（经 task_write）。
- [ ] **真实载体读数（不是 fixture 回显）**：AC5① 的「三组进入 `adjudicated[]` 且 count/lastWrite 与 AC1 相同」由生产 `.quay/fan-in-step-trace.jsonl` 实跑产生，并贴出运行时刻、`freshest` 与三组的 count/lastWrite。
- [ ] 三组的复核读数落在任务体内（两条条件命令的 exit 码、末次写入时刻、历史最大间隔、写手行号），不靠会话转述。

## Touches

- plugin/scripts/instrument-decay-check.ts
- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-suite-incomplete-recovery-adjudications-expired.md
