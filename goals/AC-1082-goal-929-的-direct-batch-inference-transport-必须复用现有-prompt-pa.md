---
id: AC-1082
title: GOAL-929 的 direct batch inference transport 必须复用现有
  prompt/parser/逐项校验/重试，并以 Claude Code 为默认 fallback
status: achieved
kind: criterion
goal: GOAL-929
criterion: node --test plugin/test/model-batch-direct-transport.test.mjs
expect: The direct HTTP transport and the Claude Code transport share
  buildBatchExtractionPrompt, parseBatchExtractionAnswer,
  validateExtractionPayload and the same single-item retry shape; HTTP
  429/timeout are named readings; exact token usage and transport are recorded;
  the production default remains claude-code and no task-worker/fix-worker role
  is changed.
origin: "User-approved follow-up to the direct transport validation
  (2026-12-27): direct HTTP was measured at 16/32/64/128 concurrency with 0
  failed and 0 429, but the production default was not switched. Existing
  evidence: scripts/analysis/direct-warmup-bench.mjs and
  docs/analysis/direct-warmup-bench-20261227.json."
activatedAt: 2026-12-27T12:41:27.237Z
statusLog:
  - at: 2026-12-27T12:41:27.237Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-27T12:57:11.611Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-27T12:41:27.237Z
timeoutMs: 120000
---
