---
id: gap-goal925-live-comparison-growth
title: 修 GOAL-925 live 比较：append-only 增长判 extended 不判 diverged，并加负臂
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  priority: P1
depends_on: []
goal_ac: AC-1028
---
## Proposal

`scripts/analysis/goal925-measurement-contract.mjs` 的 `liveComparison` 把「冻结事件流 + 当前 live 事件流」的并集交给 `deriveReport` 再算 `same`，然后才检查 `added`。因此只要 live 载体按 append-only 增长并新增一条被接受的交付，`n` 就变化，函数会返回 `diverged`，而脚本头注释承诺的 `extended` 分支不可达。2026-12-27 实测：冻结快照 n=907 / P50=3137985ms，live n=1069 / P50=3156645ms，`--check --live-root /data/home/yale/work/quay` 因此 exit 1 报 `LIVE-DIVERGED`。这是快照与当前载体之间的正常增长，不是快照读数错误；但当前实现把正常 appen-only 增长读成了 violation。

本任务只修这个只读分析脚本的 live 分类语义，并补上可区分 `extended` 与 `diverged` 的负臂；不改 artifact 的任何冻结读数，不改生产配置，不改任务/目标定义。

## Plan

1. 把 live 分类抽成可注入 live 事件流的纯函数（或等价 seam），让 `--selfcheck` 无需写临时 `.quay/` 文件即可构造臂；`liveComparison` 只负责读载体并调用它。
2. 分类用 **冻结事件流本身** 重推的读数与 `doc.readings.deliveredLatency` 比较：不一致才是 `diverged`。`added` 非空且冻结子集一致时为 `extended`；`added` 为空且一致时为 `reproduced`；frozen 记录在 live 中缺失时为 `not-evaluated`（保留现有 retention 语义）。
3. 在 `negativeArms()` 增加具名臂：
   - `live-append-only-growth`：在冻结事件流上追加一个新的被接受交付，期望分类 `extended`，绝不 `diverged`；
   - `live-frozen-tamper`：篡改一条冻结记录或冻结读数，期望仍为 `diverged`（保证修复没有把真分歧也放过）；
   - 如现有结构允许，再加 `live-retention-missing`：删掉一条冻结记录，期望 `not-evaluated`。
4. 更新脚本头注释的 live 语义、`--selfcheck` 臂数与输出；不改变 `--check` 的冻结读数、artifact 或生产行为。
5. 实跑并记录：`--selfcheck --json`、`--check`、`--check --live-root /data/home/yale/work/quay`（应为 `extended` 且 exit 0），以及一个 frozen-tamper 负控仍为 `diverged`。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal925-measurement-contract.mjs --selfcheck --json` exit 0，臂数 ≥ 14，且至少包含并通过 `live-append-only-growth` 与 `live-frozen-tamper`；前者必须分类 `extended` 而非 `diverged`。
- [ ] `node scripts/analysis/goal925-measurement-contract.mjs --check --live-root /data/home/yale/work/quay` exit 0；`live.state` 为 `extended`（live 增长时）或 `reproduced`（未增长时），不得出现 `LIVE-DIVERGED`；输出保留 `missing`/`added` 计数。
- [ ] `node scripts/analysis/goal925-measurement-contract.mjs --check` exit 0，冻结 artifact 的 n=907、P50=3137985ms 等读数逐字不变。
- [ ] 负控：人为篡改冻结子集的一条记录仍得 `diverged`；live 中缺少冻结记录仍得 `not-evaluated`，不得判 pass。

## DoD

- [ ] 只改 `scripts/analysis/goal925-measurement-contract.mjs` 与任务文件；`docs/analysis/goal925-measurement-contract.json` 不被重写，冻结读数不变。
- [ ] 脚本头注释、usage 与 selfcheck 臂数一致；`--check` / `--selfcheck` 不写 `.quay/` 或任何生产载体。
- [ ] 任务体写入精确命令、真实输出、负臂结果与 `git show --stat`；不创建实施任务、不改阈值、不改其他 goal/task。
- [ ] 若 runner 环境没有 `/data/home/yale/work/quay/.quay/task-status-events.jsonl`，live 臂必须读 `not-evaluated` 并说明原因，不能因此判 pass 或 fail。

## Verification

```bash
node scripts/analysis/goal925-measurement-contract.mjs --selfcheck --json
node scripts/analysis/goal925-measurement-contract.mjs --check
node scripts/analysis/goal925-measurement-contract.mjs --check --live-root /data/home/yale/work/quay
```

预期：前两条 exit 0；第三条在 live 为冻结超集时 exit 0 且 `live.state=extended`；篡改冻结记录时仍 exit 1 报 `LIVE-DIVERGED`；删除冻结记录时 exit 3 报 retention `not-evaluated`。

## Touches

- scripts/analysis/goal925-measurement-contract.mjs
- tasks/gap-goal925-live-comparison-growth.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只修改一个只读分析脚本及其自检臂，不新增/改变包依赖或生产 import 边，L_D/L_G 结构轴不适用也未被测量。