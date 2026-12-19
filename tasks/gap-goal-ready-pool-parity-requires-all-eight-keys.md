---
id: gap-goal-ready-pool-parity-requires-all-eight-keys
title: AC-995 parity must compare all eight decision keys
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-ready-pool-apply-zero-promotion-fixed-overhead
---

## Proposal

The AC-995 parity check currently accepts `keys_compared>=6`, which can pass while omitting decision fields. The required semantic surface is the exact eight-key set already named by the ready-pool contract: `pool`, `floor`, `deficit`, `dispatchable_disjoint`, `criterion_met`, `landing_blocked`, `excluded`, and `promotions`. Tighten the checker without editing the live ready-pool task or its acceptance criteria; this follow-up waits for that implementation task to finish.

## Contract

measure   Read the parity result's `keys_compared`, compared-key set, and mismatch count from the generated A/B evidence carrier.
band      The compared-key set equals the exact eight named decision keys and `keys_compared===8`; any absent, extra, or mismatched key fails parity.
invariant `all_eight_decision_keys_compared = 1` (six or seven compared keys can never pass).
invoke    Run the ready-pool A/B parity checker and its focused test against the generated evidence carrier.
control   Remove each key in a negative-control fixture, especially one key while the other seven remain; every omission makes the checker exit nonzero.
resume    Update checker and focused tests after the live ready-pool task is complete; run the eight-key positive case and one-key omission negative case before recording evidence.

## AC

- [x] AC1 The parity checker compares exactly `{pool,floor,deficit,dispatchable_disjoint,criterion_met,landing_blocked,excluded,promotions}` and requires `keys_compared===8`; a positive fixture with all eight equal values exits 0.
- [x] AC2 `node --test plugin/test/ready-pool-apply-overhead-ab.test.mjs` exits 0 and includes a negative control removing one named decision key while retaining the other seven; the checker must reject it.
- [x] AC3 A machine-readable checker result records the exact compared-key set, `keys_compared: 8`, and zero mismatches for the positive fixture; a Node assertion rejects any result with a non-exact key set or count.
- [x] AC4 The seven-key negative control returns failure/nonzero and identifies the omitted key; weakening the expected count to `>=6` must make this test fail.

## DoD

- [x] AC-995 parity cannot pass unless all eight specified decision keys are present and compared exactly once.
- [x] Positive and omission negative-control cases pass their expected verdicts in the focused test command, with named machine-readable evidence.
- [x] The active ready-pool task's body and ACs remain unchanged; this follow-up's dependency ensures it is not dispatched before that task completes.

## Evidence

- AC1/AC3 (positive fixture, real checker CLI): `node --experimental-strip-types plugin/scripts/ready-pool-check.ts --parity-check /tmp/ac995-parity-evidence/positive.json` ⇒ exit 0, stdout `{"ok":true,"keys_compared":8,"mismatches":0,"compared_keys":["pool","floor","deficit","dispatchable_disjoint","criterion_met","landing_blocked","excluded","promotions"],"missing_keys":[],"extra_keys":[]}`.
- AC2 (`node --test plugin/test/ready-pool-apply-overhead-ab.test.mjs`) ⇒ exit 0, 8/8 pass, including "AC2/AC4: a seven-key comparison is rejected and names the omitted key" and "negative control: removing ANY one decision key from the surface is rejected" (all eight single-key omission arms).
- AC4 (seven-key control): the same checker CLI on `requested_keys` of seven ⇒ exit 1, stdout `{"ok":false,"keys_compared":7,"missing_keys":["excluded"]}`. The focused test also asserts `parityCountIsExact(7)===false` and `parityCountIsExact(6)===false`; weakening the gate to `>=6` makes those assertions FAIL and the seven-key rejection PASS.
- DoD-3 (live task/AC untouched): `git diff --stat develop -- tasks/gap-ready-pool-apply-zero-promotion-fixed-overhead.md goals/AC-995-*.md` is empty; `depends_on: [gap-ready-pool-apply-zero-promotion-fixed-overhead]` is `done`.
- Negative controls in the focused test: each single-key omission, absent-vs-explicit-null (the old `?? null` defect), a value mismatch (`promotions`), an extra requested key (`sync`), and a duplicated requested key (`pool`).

## Dark-axis record (ADR-007)

- 该轴仍暗,理由:archguard MCP 在本 worker 会话不可用(ToolSearch 对 archguard_detect_cycles 返回零结果,仓内也无本地 L_D/L_G 探针),且本任务只新增纯判定函数与聚焦单测,未改动模块依赖方向或跨包边,故不虚报 cycles 读数。

## Touches

- `plugin/scripts/ready-pool-check.ts`
- `plugin/test/ready-pool-apply-overhead-ab.mjs`
- `plugin/test/ready-pool-apply-overhead-ab.test.mjs`
- `tasks/gap-goal-ready-pool-parity-requires-all-eight-keys.md`
