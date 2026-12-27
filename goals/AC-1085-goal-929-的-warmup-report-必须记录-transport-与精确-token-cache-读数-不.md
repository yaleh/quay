---
id: AC-1085
title: GOAL-929 的 warmup/report 必须记录 transport 与精确 token/cache 读数，不得把 Claude
  Code 的 fallback cost 当实际成本
status: achieved
kind: criterion
goal: GOAL-929
criterion: node --test plugin/test/model-batch-token-provenance.test.mjs
expect: run manifest/status expose transport, input_tokens, output_tokens,
  cache_read_input_tokens and cache_creation_input_tokens (null with a reason
  when unreadable, never zero); the direct path reads usage from its HTTP
  response; the Claude Code path keeps its own reading; priceSource/priceUnit
  are explicit and total_cost_usd is not used as the DeepSeek price; tests use a
  replay seam and no real model.
origin: "2026-12-27 token audit: warmup carrier recorded only
  turns/duration/costUsd; Claude Code's total_cost_usd for the unrecognized
  v4.1flash-anthropic alias was not DeepSeek pricing. Direct usage measurements
  were 16,564 input + 1,536 cache-read + 2,530 output for one 10-section call."
activatedAt: 2026-12-27T16:17:07.433Z
statusLog:
  - at: 2026-12-27T16:17:07.433Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-27T16:32:11.538Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-27T16:17:07.432Z
timeoutMs: 120000
---
