---
id: dummy-id
status: ready
labels: []
parent: null
children: []
extra: {}
---
## Finding

`dummy-id` 是任务库里一个只有 frontmatter、没有任务体的占位条目（2026-12-07 由一次写入探测创建）。它没有 `## Contract`、`## Finding`、`## Plan` 中任何一个已登记形状标题，因此作者到 ready 的闸把它判为未登记形状，四个工件全部读作缺席；它也没有 `## Touches` 段，自触检查读作失败。这两项都不是任务内容本身的问题，而是这个占位条目从未被写成可评估的形状。

## Acceptance Criteria

- [ ] AC1（形状可判）任务体含恰好一个已登记形状标题 `## Finding`，该节非空白字符数不少于 40，闸读出四个工件齐备。
- [ ] AC2（两个工件齐备）`## Acceptance Criteria` 与 `## Definition of Done` 两节各自非空白字符数不少于 40。
- [ ] AC3（自触授权）`## Touches` 列出 `tasks/dummy-id.md` 且不带 new 注记，闸读出自触检查通过。

## Definition of Done

任务体写成 finding 形状并带自触条目后，作者到 ready 的闸对 `dummy-id` 同时读出四个工件齐备与自触通过，两条结构化缺项都不再出现在该候选的缺失清单里。

## Touches

- `tasks/dummy-id.md`