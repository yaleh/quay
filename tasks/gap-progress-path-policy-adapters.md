---
id: gap-progress-path-policy-adapters
title: R3 四臂策略适配器：现有机制、checklist、路径修复与效果反馈
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-research-protocol
  - gap-progress-path-temporal-corpus
lands_after:
  - gap-progress-path-independent-reference
goal_ac: AC-1118
---
## Proposal
实现四个可比策略适配器：B0 当前机制、B1 checklist、P0 路径修复但无效果反馈、P1 路径修复并加入效果反馈。四臂在同一冻结可见信息、基础模型配置和资源预算下生成公开决策、证据、建议动作与可检验预测。候选输入不得获得独立评分参考；适配器不得具有私有推理输出或生产权限。

## Plan
新增 policies.mjs 与最小策略输入 schema，复用当前 launcher 的角色作为适配接口，不在测试中调用 launcher 或模型。统一输入截断、授权上下文、动作输出和运行计量字段；四臂只通过显式政策差异改变内容。为每臂记录版本和输入摘要，验证候选侧不接收 R2 reference。适配器定义的反馈只能使用当时可用的效果载体。

## AC
- [ ] `node experiments/progress-path-repair/check.mjs --claim replay` 对四个已声明适配器版本、统一输入/预算 schema 和实际策略记录做校验，任一缺臂或缺载体时具名非零退出。
- [ ] `node --test plugin/test/progress-path-policies.test.mjs` 验证 B0、B1、P0、P1 全部注册且只有预注册政策差异，并校验相同可见字段与基础资源配置。
- [ ] `node --test plugin/test/progress-path-policies.test.mjs` 验证候选请求不含 reference/score 字段、不授予生产动作权限且不会在测试中触发 launcher 或模型调用。

## DoD
四臂适配器及其版本化输入输出契约实际可执行，参考隔离、相同可见条件和无生产权限均由负控验证。策略记录由真实实验载体产生；定义存在或 fixture 输出不等于回放完成。

## Touches
- experiments/progress-path-repair/policies.mjs (new)
- experiments/progress-path-repair/policy-schema.json (new)
- experiments/progress-path-repair/policy-records.jsonl (new)
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/protocol.json
- experiments/progress-path-repair/reference.jsonl
- experiments/progress-path-repair/sealed-reference.jsonl
- experiments/progress-path-repair/reference-access-proof.json
- plugin/test/progress-path-policies.test.mjs (new)
- .quay/suite-bucket-reattribution.jsonl
- tasks/gap-progress-path-policy-adapters.md