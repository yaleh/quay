---
id: gap-mcp-stdout-pollution-drops-strict-client
title: MCP stdout 污染（init/lifecycle/action 的 console.log）会让严格客户端丢弃整个
  server；probe 与回归测试必须能抓到
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Blocker

**2026-12-10T03:55:44.923Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
- run_id：wk-prod-anchor
