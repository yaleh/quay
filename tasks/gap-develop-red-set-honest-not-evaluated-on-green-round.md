---
id: gap-develop-red-set-honest-not-evaluated-on-green-round
title: 绿轮诚实第三态：carrier 写 not-evaluated + reason，读面把「红」与「读数过期」分开（人裁定 D=3）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

人 2026-12-15 裁定（D）：绿轮取**候选 3（诚实第三态）**。现场读数与诊断见 finding `gap-develop-red-set-carrier-stale-on-green-round`：claudecodeui carrier 停在 `2026-12-14T15:32:15.743Z` 的 `state:"reds"` / `consecutiveNonClean:5`，之后 3 个成功轮（15:38:26 / 15:45:20 / 15:52:16 completed）与无 `baseline-red` 步的 trace 证明绿轮**没有观测源**（⛔ 不是「写了被跳过」）。

改造边界：
- 绿轮（无 baseline-red 观测）后，载体写 `state:"not-evaluated"` + `reason:"no-observation-on-green-round"`，`reds` **保留**原值（不清空、不伪造 clean）；
- `consecutiveNonClean` 不因绿轮归零——它计的是连续红轮，绿轮不是它的观测；
- 读面把「红」与「读数过期」分开（硬规则 3b），`--develop-red-reading` 输出第三态而不是继续报 `reds`；
- ⛔ 不得以「任务树 suite 绿」代理「develop 绿」（硬规则 4b：任务树含任务自己的改动）；⛔ 不写 `clean`。
- ⛔ 本任务不引入 develop-only suite 运行（那会改变成本结构，需另裁）。

## Contract

```
measure carrier_state = `.quay/develop-red-set.json` 的 state / reason / reds 三个字段
measure reading_state = `node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --json` 输出的 state 字段
band carrier_state = 红轮 state=reds；其后无观测的成功轮 state=not-evaluated 且 reason=no-observation-on-green-round；reds 长度不变
invariant 绿轮不产生 clean：没有真实 develop 观测时 state ⛔ 不得为 clean，consecutiveNonClean ⛔ 不得归 0
invoke `bash scripts/test.sh --for-task gap-develop-red-set-honest-not-evaluated-on-green-round --allow-thin`
control 负控：红轮仍写 state=reds 且 consecutiveNonClean 递增；无观测的轮也不得把 reds 清空
resume 写入调用点 / 载体 schema / 读面 三处，任一落地即提交，其余留可续说明
```

## Dispatch review

reviewer: human
at: 2026-12-15
changed: 人裁定 D=候选 3（诚实第三态）；本任务只改「无观测时如何记录」与读面，不改红轮观测逻辑、不新增 suite 运行。

## AC

- [ ] AC1（绿轮写入）：一次无 baseline-red 的成功轮后，carrier 为 `state:"not-evaluated"` + `reason:"no-observation-on-green-round"`，且 `reds` 数组长度与之前相同。判据：before/after 两段 JSON 贴出。
- [ ] AC2（读面区分）：同一时刻 `--develop-red-reading` 输出 `state:"not-evaluated"`，⛔ 不是 `"reds"`；`reds` 计数与 `evaluatedAt` 仍可见。判据：贴出逐字 stdout。
- [ ] AC3（负控：红轮不变）：红轮仍写 `state:"reds"` 且 `consecutiveNonClean` 相对上一段递增。判据：测试用例 pass + 贴出 JSON。
- [ ] AC4（⛔ 不伪造 clean / 不归零）：绿轮后 `state !== "clean"` 且 `consecutiveNonClean` 不归 0。判据：两条断言 + 贴出读数。
- [ ] AC5（回归）：`bash scripts/test.sh --for-task gap-develop-red-set-honest-not-evaluated-on-green-round --allow-thin` rc=0 且 `plugin/test/develop-red-set.test.mjs` `# fail 0`。判据：贴出 rc 与 `# tests` / `# pass` / `# fail`。

## DoD

- 五条 AC 全绿，改动经 `scripts/test.sh` 泳道通过并合入 develop。
- **生产载体读数**：本仓一次真实绿轮后读 `.quay/develop-red-set.json`（贴 JSON），并用 `.quay/fan-in-step-trace.jsonl` 证明该轮**没有** `baseline-red` 步——⛔ 不用 fixture 冒充生产读数。
- ⛔ 不改红轮观测源；不改 claudecodeui 或任何外部工作区。

## Touches

- plugin/scripts/worker-driver.ts
- plugin/scripts/worker-fan-in.ts
- plugin/test/develop-red-set.test.mjs
- tasks/gap-develop-red-set-honest-not-evaluated-on-green-round.md