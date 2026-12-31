---
id: gap-progress-path-isolated-harness
title: R4 隔离回放与反事实工装：输入截断、权限边界和副作用隔离可验证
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
  - gap-progress-path-policy-adapters
goal_ac: AC-1118
---
## Proposal
建立隔离回放工装，在统一入口执行事件时间截断、隐藏参考隔离、调用/工具/墙钟计量、取消和失败记录，并禁止外部或生产写入。真实历史动作无法重放时只允许在声明的可丢弃副本中模拟，结果明确标记为非因果证据。工装不得启动生产 driver。

## Plan
新增 harness.mjs 与隔离 runner protocol data path，先验证输入快照和参考访问边界，再路由策略适配器。对工具调用实施 allowlist 和副作用拦截，采集每次调用、资源、超时、取消和异常记录。每个 runner 输出来源绑定与清理收据；测试只用临时 disposable workspace 验证保护措施，不访问生产资源。

## AC
- [ ] `node experiments/progress-path-repair/check.mjs --claim replay` 校验实际运行的输入截断、参考隔离和完整失败记录，缺少运行收据时以非零退出。
- [ ] `node --test plugin/test/progress-path-harness.test.mjs` 验证晚到信息和 reference 在策略输入边界不可见，且任何未许可的外部/生产写操作在副作用发生前被拒。
- [ ] `node --test plugin/test/progress-path-harness.test.mjs` 验证调用数、工具数、墙钟、取消及失败均留记录；无法重放的历史动作明确标注非因果模拟。
- [ ] `node --test plugin/test/progress-path-harness.test.mjs` 验证隔离测试清理收据指向本次 disposable workspace，运行中不启动生产 driver。

## DoD
隔离工装在真实回放路径中强制执行授权、截断、参考隔离与副作用边界；成功、失败、取消和清理状态都有与实际运行绑定的记录。夹具证明保护能力而不冒充真实实验结果。

## Touches
- experiments/progress-path-repair/harness.mjs (new)
- experiments/progress-path-repair/runner-protocol.json (new)
- plugin/test/progress-path-harness.test.mjs (new)
- tasks/gap-progress-path-isolated-harness.md