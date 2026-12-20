---
id: gap-semantic-report-plane-baseline
title: 记录角色分离前后的 no-behavior-change 基线（prompt/schema/cache 身份）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on:
  - gap-semantic-extractor-role
  - gap-report-synthesizer-role
goal_ac: AC-1014
---
## Proposal

GOAL-923 的 Phase 1 只做身份、provenance、控制面与行为一致性，不改模型。为了让「行为不变」可核，本任务记录一次角色分离前后的对照基线：同一批 section 的 extraction 调用、同一次 report map/reduce 调用，在 prompt 字符数、schema、cache object IDs、citation 校验结果上应完全一致；新增的只有 `job`/`role`/`declaredModel`/`transport` 字段。基线用 replay/fixture，不调用真实模型。

## Plan

1. 在角色切换前（T2/T3 落地前）用 fake launcher 录一份基线：N 个 section 的 prompt chars、prompt schema、期望 payload schema、cache object 身份、report map/reduce 的 citation 输入。
2. 把基线写进 `plugin/test/fixtures/semantic-report-plane-baseline.json`（脱敏、无真实模型输出）。
3. 新增 `plugin/test/semantic-report-plane-baseline.test.mjs`：角色切换后重放同一输入，断言 prompt/schema/cache 身份/citation 输入与基线逐字段相等；只允许新增 provenance 字段。
4. 负臂：改一个 prompt 字符或一个 object ID 会让测试红，证明基线不是恒真。
5. 不调用真实模型；不改生产代码。

## Acceptance Criteria

- [ ] `node --test plugin/test/semantic-report-plane-baseline.test.mjs` exit 0；测试断言角色切换前后的 prompt chars/schema/cache object IDs/citation 输入逐字段相等，且 provenance 字段是唯一新增。
- [ ] 负臂（改一个 prompt 字符或一个 object ID）使同一测试红。

## DoD

- [ ] 基线 fixture 与测试文件随 T1–T3 同分支落地；测试在角色切换后仍绿。
- [ ] 任务体 Evidence 记录基线读数与负臂读数；不调用真实模型。
- [ ] 不修改生产代码；不改变模型、prompt、schema、cache namespace。

## Touches

- plugin/test/semantic-report-plane-baseline.test.mjs (new)
- plugin/test/fixtures/semantic-report-plane-baseline.json (new)
- tasks/gap-semantic-report-plane-baseline.md