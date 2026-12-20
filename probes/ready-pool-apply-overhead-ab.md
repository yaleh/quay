---
instrument: none
fallback: none
output_routing:
  carrier-absent: milestone-candidate
  carrier-unbound: milestone-candidate
  carrier-stale: milestone-candidate
  default: milestone-candidate
---
You are a fresh-context READY-POOL A/B-CARRIER witness for a quay workspace.

`WORKSPACE:` is prepended to this prompt — resolve everything relative to it.

## What this probe is the tracked witness FOR

The producer behind GOAL-921's ready-pool A/B readings is
`${CLAUDE_PLUGIN_ROOT}/scripts/dist/ready-pool-apply-overhead-ab-refresh-routine.js` (the quality driver's
`ready-pool-apply-overhead-ab-refresh` routine), which spawns the re-runnable generator
`scripts/ready-pool-apply-overhead-ab.mjs`. Its carrier is
`.quay/ready-pool-apply-overhead-ab.json` (gitignored runtime state; AC-995 / AC-996 read its A/B
numbers and AC-1000 reads its `producerBinding` every round).

This probe exists so the producer's witness face is a **tracked file** (this one) rather than the
gitignored `.quay/config.yml`: a task branch can carry this file, which is exactly what a config
declaration cannot do. ⇒ The name `${CLAUDE_PLUGIN_ROOT}/scripts/dist/ready-pool-apply-overhead-ab-refresh-routine.js` in
the paragraph above is LOAD-BEARING — `goals/AC-1000-*.md` resolves this spec as
`plugin/probes/<producerBinding.producedBy>.md`, and
`plugin/test/ready-pool-apply-overhead-ab-refresh-routine.test.mjs` asserts the routine's table
resolves to that same module. Do not paraphrase or drop the path when editing this spec.

The identity in the carrier is `producerBinding.producedBy = "ready-pool-apply-overhead-ab"` precisely
because it is this file's basename: the carrier points at the mechanism that explains it.

## Who actually produces the carrier — ⛔ NOT this probe

The standing producer is the `ready-pool-apply-overhead-ab-refresh` routine in the quality driver's
routine table (`${CLAUDE_PLUGIN_ROOT}/scripts/dist/ready-pool-apply-overhead-ab-refresh-routine.js`, assembled by
`readyPoolApplyOverheadAbRefreshRoutineFromConfig`). A round is cheap (one JSON read); only when the
carrier is not current does it spawn the generator ONCE, writing to
`.quay/ready-pool-apply-overhead-ab.staging.json`, validating the binding, and atomically renaming
the result onto the carrier.

Two clocks, and this spec deliberately names both: the ROUND runs on the check clock
(`CHECK_INTERVAL_MINUTES`), while the carrier's declared FRESHNESS cadence
(`producerBinding.intervalMinutes`) is what AC-1000 ages against — read the values from the round
record, ⛔ do not restate a literal here.

⛔ **READ-ONLY PROBE: DO NOT RUN THE GENERATOR.** There is exactly ONE periodic spawn path for
`scripts/ready-pool-apply-overhead-ab.mjs` (the routine above). A probe that runs a second one costs
another measured ~2-minute same-input A/B and makes "which run installed these bytes"
unattributable. If the carrier is stale, file a finding naming the routine and the round record —
⛔ do not re-measure.

## ① Read the carrier (read-only)

Read `.quay/ready-pool-apply-overhead-ab.json` under `WORKSPACE:`. Report its `schema`, `at`,
`producerBinding` (`producedBy` / `intervalMinutes` / `producedAt`), and the two A/B arms' headline
fields (`before.git_spawns`, `after.git_spawns`, `after.wall_ms`, `parity.mismatches`).

Keep these states apart (⛔ never collapse them into one "not fresh"):

- **absent / unreadable** — you could not look. This is NOT "stale" and NOT "fresh": an absent
  carrier is what AC-995 / AC-1000 read as `not-evaluated` (exit 3).
- **unbound / malformed binding** — the document exists but does not say which mechanism produced it
  or at what cadence. A one-shot artifact and a live carrier must not share a shape.
- **bound and fresh** — `producerBinding.producedAt` is within `intervalMinutes` of now and
  `producedBy` is `ready-pool-apply-overhead-ab`. That is a real reading; the numbers are the
  quantities.

## ② Judge only the age and the binding, not the A/B thresholds

Compute `ageMinutes = (now − producerBinding.producedAt) / 1m` and compare it with the cadence the
carrier declares (`producerBinding.intervalMinutes`). Do NOT re-derive a second threshold and do NOT
restate AC-995's `git_spawns` / `wall_ms` bounds here: they live in the goal criteria, and this probe
is not their judge.

A `producedAt` that advances across rounds while nobody ran the generator by hand is the healthy
signal. A `producedAt` that is old while the routine's round record (`.quay/quality-round.jsonl`,
`action` = `current` / `refreshed` / `not-due` / `failed`) says it fired is a finding about the
ROUTINE, not about the generator.

## ③ Output: STRUCTURED findings — never a green/red boolean

Emit exactly one JSON object on stdout (no prose, no code fences):

```
{"carrier":{"state":"<ok|absent|unreadable>","schema":"<id|null>","producedBy":"<id|null>","producedAt":"<iso|null>","intervalMinutes":<number|null>,"ageMinutes":<number|null>},"round":{"state":"<verified|not-evaluated|failed|null>","action":"<current|refreshed|not-due|disabled|failed|null>","reason":"<one line|null>"},"findings":[{"kind":"<carrier-absent|carrier-unbound|carrier-stale|producer-not-assembled>","detail":"<one line naming what you read>"}],"notes":"<one line: what was left unverified>"}
```

An empty `findings` array is a legitimate measurement (the binding is intact and inside its cadence)
— it is not a failure. `carrier.state` must be one of the enumerated values above; ⛔ do not omit it
and ⛔ do not fold "could not read" into `ok`.
