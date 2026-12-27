---
id: AC-1083
title: GOAL-929 的保守抽取粒度必须作为版本化 prompt 变体存在；质量 judge 前默认 prompt 不变
status: achieved
kind: criterion
goal: GOAL-929
criterion: node --test plugin/test/semantic-extraction-prompt-granularity.test.mjs
expect: A versioned conservative prompt variant exists with the short user
  prefix (separate bullets/requirements; no splitting of one assertion's
  examples/qualifiers; named file paths/symbols/fields/methods/metrics/test
  filenames), no long system prompt and no open-question appendix; selecting the
  variant changes the prompt schema/fingerprint so old objects cannot be reused
  as hits, while the production default prompt remains unchanged until the
  quality judge/rollout. The test pins the positive variant shape, the unchanged
  default, and the cache-key/version negative control.
origin: "User adopted the conservative prompt on 2026-12-27: short user prefix
  only, no long system prompt, openQ unchanged. Evidence:
  docs/analysis/direct-warmup-prompt-opt-20261227.json; mild-prefix on 189
  sections reached claims +1.1%, entities +16.7% vs Claude, while long system
  prompts over-split claims +123% on the difference sample."
activatedAt: 2026-12-27T10:47:30.741Z
statusLog:
  - at: 2026-12-27T10:47:30.741Z
    from: draft
    to: active
    actor: worker:gap-ac1044-goal929-zero-enforceable-exit-acs
    reason: carrier landed in canonical checkout
      (plugin/test/semantic-extraction-prompt-granularity.test.mjs;
      gap-model-batch-prompt-granularity done); goal-driver round 1 snapshot
      predates it, so this is the same writeGoalStatus activation path ⑧ uses
  - at: 2026-12-27T11:34:07.757Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-27T10:47:30.741Z
timeoutMs: 120000
---
