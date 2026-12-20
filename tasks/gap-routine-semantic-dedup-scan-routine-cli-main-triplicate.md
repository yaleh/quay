---
id: gap-routine-semantic-dedup-scan-routine-cli-main-triplicate
title: "semantic-dedup-scan: Same ~303-token CLI skeleton (baseParseArgs
  root/json/no-run, cwd fallback, assemble-then-section fallback, JSON vs line
  output, exit 0/1/3); ready-pool alread"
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
Same ~303-token CLI skeleton (baseParseArgs root/json/no-run, cwd fallback, assemble-then-section fallback, JSON vs line output, exit 0/1/3); ready-pool already drifted by one extra config field and fact tag.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797766620698` · ts `2026-12-20T11:37:00.698Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|routine-cli-main-triplicate`
- 观测符号：`main`
- 涉及文件：
- `plugin/scripts/coldstart-carrier-routine.ts:538`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts:804`
- `plugin/scripts/report-refresh-routine.ts:714`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|routine-cli-main-triplicate` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-20T11:37:00.698Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `routine-cli-main-triplicate`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797766620698`）所描述的问题被复核并处置 —— 复核：三份 `main()` 确为逐字节相同的骨架（`--root` / `--json` / `--no-run` flag spec、cwd 兜底、assemble-then-section 配置回退、JSON vs 行输出、0/1/3 退出码），且复制已经漂移（ready-pool 多带一个配置字段与一个 Fact 键）；处置：**extract** —— 骨架抽成 `runRoutineRoundCli`、`fact` 一行闭包抽成 `makeRoutineFact`，两者落 `plugin/scripts/gate-script-base.ts`
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 已修掉，且结论可机械复核：`grep -n 'runRoutineRoundCli(' plugin/scripts/*routine.ts` ⇒ 3 个调用点；`grep -c 'baseParseArgs' <三个 carrier>` ⇒ `0 / 0 / 0`；`grep -rln '"no-run": { type: "boolean" }' plugin/scripts/` ⇒ 仅 `gate-script-base.ts`（唯一定义点）

## DoD
- [x] 上面的判据实跑通过 —— 见 `## Evidence`：新测试 21/21、三个 carrier 既有测试 44/44、family-wide ratchet 通过，读数均为本 worktree 实跑
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 本次修复由 worker 派发链（本会话）执行，探针只产出 finding

## Evidence

**处置 = 修掉（extract），不是「已注意到」。** 公共骨架 → `plugin/scripts/gate-script-base.ts`
`runRoutineRoundCli`（`--root` / `--json` / `--no-run` 解析、cwd 兜底、assemble-then-section 三臂回退、
JSON vs 行输出、0/1/3 三值退出码）；`fact` 的三份逐字节相同一行闭包 → 同文件 `makeRoutineFact`。
该文件本就是去重后 CLI 助手的落点（`flagValue` / `norm` / `runCheckerCli` / `runReportCli`）。
每个 carrier 只留自己的五个值（usage 文本、默认配置、两个配置读函数、no-run Fact、round runner）。

机械读数（本 worktree 实跑，逐条可重放）：

```
$ grep -n 'runRoutineRoundCli(' plugin/scripts/*routine.ts
plugin/scripts/coldstart-carrier-routine.ts:707:  return runRoutineRoundCli(argv, {
plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts:805:  return runRoutineRoundCli(argv, {
plugin/scripts/report-refresh-routine.ts:779:  return runRoutineRoundCli(argv, {

$ grep -c 'baseParseArgs' plugin/scripts/coldstart-carrier-routine.ts \
      plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts \
      plugin/scripts/report-refresh-routine.ts
plugin/scripts/coldstart-carrier-routine.ts:0
plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts:0
plugin/scripts/report-refresh-routine.ts:0

$ grep -rln '"no-run": { type: "boolean" }' plugin/scripts/
plugin/scripts/gate-script-base.ts        # 唯一定义点（家庭扫描的 BASE 豁免）
```

测试（实跑）：
- `node --test plugin/test/routine-round-cli.test.mjs` ⇒ **21/21 pass** —— 三值退出码
  （verified→0 / failed→1 / not-evaluated→3，`instrument-dark` 仍为 3，⛔ 不折叠进 0 或 1）、JSON vs 行输出、
  `--no-run` 抑制（`run` 零调用）、未知 flag→2、三条 assemble-then-section 回退臂、`--root` 绝对化与
  `--root=` 空值兜底；并对三个真 carrier 端到端跑 `--help` / 未知 flag / `--no-run --json`。
- `node --test plugin/test/gate-script-base-adoption.test.mjs` ⇒ **30/30 pass** —— 新增 family-wide ratchet：
  任何第四份私有 `--no-run` flag spec 报红，并以**被删除前的原文**作负控制（谓词能取假，硬规则 2）。
- 三个 carrier 自己的测试 ⇒ **44/44 pass**（`coldstart-carrier-routine` / `ready-pool-apply-overhead-ab-refresh-routine` / `report-refresh-routine`）。

Effect Prediction 复核（机械代理量，⛔ 不是重跑 LLM 探针）：该 concept 的载体（三份逐字节相同的 `main` 体）
在树中已不存在（三个 carrier 的 `baseParseArgs` 计数 0/0/0），且第四份复制会被上面的 family-wide ratchet
在 scoped gate 直接报红，而不是等下一轮 `semantic-dedup-scan` 才发现。
`.quay/routine-findings.jsonl` 中该 concept_key 当前记录数 = 1（即本次立案本身）。

## L_D / L_G（ADR-007 dark-axis record）

- L_G archguard: cycles=0，entitySccCount=0，directoryCycleCount=0（6 个 scope 全 `evaluated=true`；scripts scope entities=6163 relations=15171，`archguard-runner.ts --root .` ⇒ PASS — no dependency cycles in any scope）
- L_D: 本任务是纯代码抽取，无文档结构变化；`L_D` 读数未单独测（与 L_G 同源的 archguard 六 scope 均无环）

## Touches
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/gate-script-base-adoption.test.mjs`
- `plugin/test/routine-round-cli.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-routine-cli-main-triplicate.md`
