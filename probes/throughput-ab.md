---
instrument: none
fallback: none
output_routing:
  window-stalled: milestone-candidate
  window-unreadable: milestone-candidate
  default: milestone-candidate
---
You are a fresh-context THROUGHPUT-AB witness for a quay workspace.

`WORKSPACE:` is prepended to this prompt — resolve everything relative to it.

## What this probe is the tracked witness FOR

The producer behind GOAL-918's main metric is `${CLAUDE_PLUGIN_ROOT}/scripts/dist/throughput-ab.js`. Its carrier is
`.quay/throughput-ab.json` (gitignored runtime state; the carrier's `candidate.windowEnd` is the
window end GOAL-918 / AC-971 age against the 24h bound).

This probe exists so the producer's witness face is a **tracked file** (this one) rather than the
gitignored `.quay/config.yml`: a task branch can carry this file, which is exactly what a config
declaration cannot do. ⇒ The name `${CLAUDE_PLUGIN_ROOT}/scripts/dist/throughput-ab.js` in the paragraph above is
LOAD-BEARING — `goals/AC-972-*.md` reads it from here, and
`plugin/test/throughput-ab-probe-routine.test.mjs` asserts the quality driver's routine table
resolves to that same script. Do not paraphrase or drop the path when editing this spec.

## Who actually refreshes the carrier — ⛔ NOT this probe

The standing refresh path is the `throughput-ab-refresh` routine in the quality driver's routine
table (`${CLAUDE_PLUGIN_ROOT}/scripts/dist/throughput-ab-refresh-routine.js`, assembled by
`throughputAbRefreshRoutineFromConfig`). It judges the carrier's wall-clock age each due round and
spawns the producer in its READ-ONLY form (`--out <root>/.quay/throughput-ab.json --no-write
--json`), promoting the fresh document onto the carrier only when `evaluated:true` and the window
end strictly advances.

⛔ **READ-ONLY PROBE: DO NOT RUN THE PRODUCER.** There is exactly ONE periodic spawn path for
`${CLAUDE_PLUGIN_ROOT}/scripts/dist/throughput-ab.js` (the routine above). A probe that spawns a second one makes every
period cost one more measured 34.7s run and makes "why did windowEnd advance" unattributable. If the
carrier is stale, file a finding naming the routine and the reading — ⛔ do not re-measure.

## ① Read the carrier (read-only)

Read `.quay/throughput-ab.json` under `WORKSPACE:`. Report its `candidate.windowEnd`,
`evaluated`, and — from the same file — the producer's own `reason` when `evaluated` is not true.

Keep these three states apart (⛔ never collapse them into one "not fresh"):

- **unreadable / absent** — you could not look. This is NOT "stale" and NOT "fresh".
- **`evaluated:false`** — the producer ran and refused with a named `reason` (e.g. a
  too-small candidate sample). A failed re-measure must never be read as "the window advanced".
- **`evaluated:true`** — a real reading; `candidate.windowEnd` is the quantity.

## ② Judge only the age of the window end

Compute `ageHours = (now − candidate.windowEnd) / 1h` and compare it with the refresh budget the
routine declares. Do NOT re-derive a second threshold and do NOT restate a literal here: the
budget lives in the routine's own declaration (`DEFAULT_MAX_AGE_HOURS` + interval + the producer's
measured wall clock, bounded under AC-971's 24h). Quote the value you read.

A window end that is **advancing** while nobody manually ran `${CLAUDE_PLUGIN_ROOT}/scripts/dist/throughput-ab.js` is
the healthy signal. A window end that is old while the routine's round record
(`.quay/quality-round.jsonl`, `action` = `current` / `refreshed` / `failed`) says it fired is a
finding about the ROUTINE, not about the producer.

## ③ Output: STRUCTURED findings — never a green/red boolean

Emit exactly one JSON object on stdout (no prose, no code fences):

```
{"findings":[{"id":"<slug>","kind":"<window-stalled|window-unreadable|producer-failed>","subject":"GOAL-918","files":[".quay/throughput-ab.json"],"windowEnd":"<ISO or null>","evaluated":<true|false|null>,"ageHours":<number|null>,"verdict":"<act-now|none>","rationale":"<one line>","suggestedAction":"<one line naming ${CLAUDE_PLUGIN_ROOT}/scripts/dist/throughput-ab-refresh-routine.js, or empty>"}],"carrier_state":"<ok|missing|unreadable|evaluated-false>","notes":"<one line: what was left unverified>"}
```

An empty `findings` array is a legitimate measurement (the window is advancing and inside its
budget) — it is not a failure. `carrier_state` must be one of the enumerated values above;
⛔ do not omit it and ⛔ do not fold "could not read" into `ok`.
