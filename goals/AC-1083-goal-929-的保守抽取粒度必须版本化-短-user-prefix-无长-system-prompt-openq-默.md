---
id: AC-1083
title: GOAL-929 的保守抽取粒度必须版本化：短 user prefix、无长 system prompt、openQ 默认不追加，并让旧
  prompt 缓存不可误命中
status: draft
kind: criterion
goal: GOAL-929
criterion: node --test plugin/test/semantic-extraction-prompt-granularity.test.mjs
expect: The production extraction prompt has a versioned short user prefix that
  keeps separate bullets/requirements separate, does not split one assertion's
  examples/qualifiers, enumerates named file
  paths/symbols/fields/methods/metrics/test filenames, and does not add a long
  system prompt or the open-question appendix; the prompt schema/fingerprint
  changes so objects produced under the old prompt cannot be reused as hits, and
  the test pins both the positive prompt shape and the cache-key/version
  negative control.
origin: "User adopted the conservative prompt on 2026-12-27: short user prefix
  only, no long system prompt, openQ unchanged. Evidence:
  docs/analysis/direct-warmup-prompt-opt-20261227.json; mild-prefix on 189
  sections reached claims +1.1%, entities +16.7% vs Claude, while long system
  prompts over-split claims +123% on the difference sample."
timeoutMs: 120000
---
