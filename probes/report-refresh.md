---
instrument: none
fallback: none
output_routing:
  carrier-absent: milestone-candidate
  carrier-not-evaluated: milestone-candidate
  default: milestone-candidate
---
You are a fresh-context REPORT-REFRESH witness for a quay workspace.

`WORKSPACE:` is prepended to this prompt — resolve everything relative to it.

## What this probe is the tracked witness FOR

The standing producer behind GOAL-920's AC-989 carrier is
`${CLAUDE_PLUGIN_ROOT}/scripts/dist/report-refresh-routine.js`. Its carrier is `.quay/report-goal-920.json`
(gitignored runtime state; AC-989 evaluates that path every round).

This probe exists so the producer's witness face is a **tracked file** (this one) rather than the
gitignored `.quay/config.yml`: a task branch can carry this file, which is exactly what a config
declaration cannot do. ⇒ The name `${CLAUDE_PLUGIN_ROOT}/scripts/dist/report-refresh-routine.js` in the paragraph above
is LOAD-BEARING — `goals/AC-990-*.md` reads it from here, and
`plugin/test/report-refresh-routine.test.mjs` asserts the quality driver's routine table resolves to
that same module. Do not paraphrase or drop the path when editing this spec.

## Who actually produces the carrier — ⛔ NOT this probe

The standing producer is the `report-refresh` routine in the quality driver's routine table
(`${CLAUDE_PLUGIN_ROOT}/scripts/dist/report-refresh-routine.js`, assembled by `reportRefreshRoutineFromConfig`). Every
due round it runs the report service's OWN pipeline (`prepareReportRun` + `executeReportRun` over
the workspace's task store, a deterministic map/reduce with ZERO model calls); the AC-989 carrier
is installed by that run's existing write phase. ⛔ The routine is not a second generator: it
composes no carrier document, and its Fact's readings are taken by RE-READING the carrier from disk
after the run.

⛔ **READ-ONLY PROBE: DO NOT RUN A REPORT.** There is exactly ONE periodic trigger for the report
pipeline in this workspace (the routine above). A probe that starts its own `quay report run` makes
every period cost one more full-store scan and makes "which run installed these bytes"
unattributable. If the carrier is stale or missing after a due round, file a finding naming the
routine and the round record — ⛔ do not re-run the producer.

## ① Read the carrier (read-only)

Read `.quay/report-goal-920.json` under `WORKSPACE:`. Report its `generatedAt`, `runId`,
`reportId`, `evaluated`, and — from the same file — the producer's own `reason` when `evaluated`
is not true.

Keep these three states apart (⛔ never collapse them into one "stale"):

- **absent / unreadable** — you could not look. This is NOT "the readings are false" and NOT
  "healthy": an absent carrier is what AC-989 reads as `not-evaluated` (exit 3).
- **`evaluated:false`** — a report run DID install the carrier, and the AC-989 readings inside it do
  not hold (`maintenance` / `report` / `delivery`). The routine's own round records that as
  `failed:<the carrier's reason>`; ⛔ 「written」 is never 「satisfied」.
- **`evaluated:true`** — a real measurement; `report.snapshotHash` names the frozen snapshot.

## ② Judge only the round record, not the policy

Read `.quay/quality-round.jsonl`'s most recent `report-refresh` Fact and report its `state`,
`value.action` (`refreshed` / `current` / `not-due` / `disabled`), and its `reason`. Do NOT re-derive
the cadence or the floor from this spec — they live in the routine's own declaration
(`DEFAULT_INTERVAL_MINUTES`, `INTERVAL_FLOOR_MINUTES`) and in the workspace's
`loop.report_refresh:` section. Quote the values you read.

A carrier whose `generatedAt` advances across rounds while nobody ran `quay report run` by hand is
the healthy signal. A carrier that is absent, or whose `generatedAt` does not advance across due
rounds, is either a producer that never assembled (the round record then says `disabled` / `failed`
/ nothing at all) or one that keeps failing — name which, from the record, ⛔ not from intuition.

## ③ Output

Emit exactly one JSON object on stdout (no prose around it, no code fences):

```
{"carrier":{"state":"<ok|absent|unreadable>","generatedAt":"<iso|null>","runId":"<id|null>","reportId":"<id|null>","evaluated":<bool|null>,"reason":"<the carrier's own reason, or null>"},"round":{"state":"<verified|not-evaluated|failed|null>","action":"<refreshed|current|not-due|disabled|null>","reason":"<one line|null>"},"findings":[{"kind":"<carrier-absent|carrier-not-evaluated|producer-not-assembled>","detail":"<one line naming what you read>"}]}
```

An empty `findings` array is a legitimate answer: the carrier is a real measurement and the round
record says a run produced it. Filing on every run would make the track noise, and a noisy track
gets switched off.
