# gap-report-map-call-output-reliability — evidence bundle

Carrier: production workspace `/data/home/yale/work/quay` (`.quay/reports/runs/*/run.json`,
`.quay/reports/model-shards/<snap>/<inputKey>.json`). Every number below is recomputed by a script in
this directory; ⛔ none is a hand-copied constant.

**Scope (`corpus.mjs`).** The finding (and AC1/AC2/AC6) is quantified over the three real Claude runs
recorded 2026-12-20 — `rep-20261220T050529Z-2cb334`, `rep-20261220T051451Z-98a1f1`,
`rep-20261220T053015Z-4184f5`. The production carrier GROWS with every new `report run --model`, so
`corpus.mjs` pins that run list (the default) and offers `--all` for the moving whole-carrier reading
(reported, never asserted). ⛔ The pin is a run-id scope, not a fixture: every entry is read from the
production manifests.

Recompute (from any checkout — the scripts take the carrier as an argument):

```bash
D=.quay/gap-report-map-call-output-reliability
node $D/recompute-ac1.mjs                       # AC1  (expect 65 / 14 / 21.5%, shapes 6/3/3/2)
node $D/ac2-separability.mjs                    # AC2  (+ negative control)
node $D/ac5-two-paths.mjs                       # AC5  (transport vs parse: wallMs / actualTokens)
node $D/ac6-replay.mjs --mode before            # AC6 before  (expect 14/65)
node $D/ac6-replay.mjs --mode after             # AC6 after   (expect  3/65)
node $D/ac6-replay.mjs --mode control           # AC6 negative control (expect 14/65)
node $D/ac7-production-reading.mjs --run <runId> # AC7  (a REAL --model run's manifest)
node --test plugin/test/quay-report-claude-map-reduce.test.mjs   # AC3/AC4/AC5 arms H,H2,J,J2,K
```

## AC1 — four failure shapes, recomputed from the production carrier

Predicate `kind === "map" && status !== "reused"` over the three runs.

| runId | phase | map attempts | ok | fail |
|---|---|---|---|---|
| `rep-20261220T050529Z-2cb334` | failed | 10 | 5 | 5 |
| `rep-20261220T051451Z-98a1f1` | failed | 23 | 20 | 3 |
| `rep-20261220T053015Z-4184f5` | failed | 32 | 26 | 6 |

**65 attempts / 14 failures / 21.5%**, shapes **6 / 3 / 3 / 2** (sum 14, unmatched 0):

| shape | n | promptChars | wallMs | actualTokens |
|---|---|---|---|---|
| `SCHEMA_INVALID` "the payload has no \`claims\` array" | 6 | 95,929 – 476,864 | 183,676 – 244,794 | 525,831 / 248,312 / 174,929 … |
| `TIMEOUT` "spawn timeout after 300000ms (SIGKILL)" | 3 | 145,189 – 485,700 | **300,319 – 300,365** | **null ×3** |
| `PAYLOAD_UNPARSEABLE` "…position 41243" | 3 | 89,566 (same key, 3 attempts) | 2,311 – 102,810 | 67,286 ×3 |
| `CITATION_UNKNOWN` "unitId … is not an id this request named" | 2 | 145,189 / 455,449 | 93,941 / 288,863 | 234,629 / 145,539 |

(`recompute-ac1.mjs --all` reports today's whole-carrier aggregate separately; it is not the finding's
number and is never asserted.)

## AC2 — prompt length is NOT the separating surface

| promptChars bucket | n | ok | fail | failure rate |
|---|---|---|---|---|
| < 100k | 19 | 15 | 4 | **21%** |
| 100k–130k | 4 | 4 | 0 | 0% |
| 130k–160k | 32 | 27 | 5 | **16%** |
| ≥ 400k | 10 | 5 | 5 | **50%** |

`< 100k` mixes both: ok `map:16@96011, map:17@94710, map:19@99103, map:18@97726, map:20@93679,
map:21@91357, map:25@83270, map:26@95970, map:24@83130` and fail `map:23@89566 ×3, map:22@95929`.
⇒ any single length threshold both drops real successes and passes real failures.

**Negative control** (same bucketer, synthetic sample where `fail ⇔ promptChars ≥ 130k`): buckets come
out pure (0% below the cut, 100% above) ⇒ the bucketer *can* report a separation, so the production
「no separation」 is a reading about the carrier, not the instrument's constant.

## AC3 — a structural failure is REPAIRED, by name, and the repair is cached

`report-model-call.ts`:
- `buildRepairPrompt(request, {attempt, terminal, reason})` — the original prompt verbatim + the
  **named** failure + the position citation shape. A repair therefore changes the INPUT (the
  measured defect is deterministic: `map:23` failed 3× at the same byte offset 41,243, the last two in
  ~2.5 s).
- PARSE/PROVENANCE failures retry with it; TRANSPORT failures retry the same prompt.
- The repaired shard is written under `modelShardInputKey(snapshotId, request)` — the REQUEST's
  prompt, not the repair prompt — so the next run reuses it (`invocations: 0`).

Positive arm `plugin/test/quay-report-claude-map-reduce.test.mjs#H`; negative control `#H2` (repair
never converges ⇒ `failed after 3 attempt(s): PAYLOAD_UNPARSEABLE: …`, never an empty `claims` array,
no shard written). TAP: `tests-repair-position-paths.tap` (`ok 5`, `ok 6`).

## AC4 — citation by POSITION (fabrication is not expressible)

The repair prompt asks for `unitIndex`/`claimIndex` — the 0-based position in the request's own list.
The adapter resolves it against the request it built: an in-range index denotes exactly one named id,
an **out-of-range** index is a named `CITATION_UNKNOWN` (`unitIndex 9 is outside 0..0 (the 1 unit(s)
this request named)`), never clamped and never a nearest neighbour. Id-shaped answers remain accepted
exactly (the shard cache replays them).

Arms: `#J` (legal set passes; out-of-range named; legacy id passes) and `#J2` (a fabricated
`unitId "codex-stage1-live-proof-check|ac#4"` — verbatim from run `…4184f5:map:12` — is corrected to
the id the request named, and the fabricated attempt stays on the ledger as `CITATION_UNKNOWN`).
TAP: `ok 7`, `ok 8`.

## AC5 — TIMEOUT and parseability are two independent paths

| | transport | parse |
|---|---|---|
| source | `classifyTransportFailure(r.error)` — no document | `classifyAnswerDocument(parseHostAnswer(stdout))` — a document exists |
| terminals | `TIMEOUT`, `SPAWN_ERROR` | `PAYLOAD_NOT_JSON`, `PAYLOAD_UNPARSEABLE`, `SCHEMA_INVALID`, `HOST_UNREADABLE` |
| production wallMs | **300,319 / 300,365 / 300,362** | 2,311 – 244,794 |
| production actualTokens | **null ×3** | 67,286 – 525,831 |
| retry prompt | the SAME prompt | the REPAIR prompt |

`ac5-two-paths.mjs` recomputes the two families from the carrier and asserts both halves, including
that the one-expression `r.error ? /timeout/…` classification is ABSENT from the adapter and that both
classifiers are called at the call site. Arm `#K` asserts the same in-process (`ok 9`).

## AC6 — fixed-corpus A/B

Same script (`ac6-replay.mjs`), same 65 carrier entries, only the adapter's repair budget differs:

| mode | failed | recovered by repair | residual (named) |
|---|---|---|---|
| `before` (retries 0) | **14/65** | 0 | the 14 carrier shapes, verbatim |
| `after` (retries 1) | **3/65** | 11 | `TIMEOUT: spawn timeout after 300000ms (SIGKILL)` ×3 |
| `control` (repair answer malformed) | **14/65** | 0 | unchanged ⇒ the repair is not a rubber stamp |

Every residual failure is named by terminal + reason; the shard key is stable across the repair
(`stableResumeKeys=true` in all three modes).

## AC7 — production reading (real model)

The real `--model` run is recorded under `.quay/reports/runs/<runId>/run.json` in the production
workspace; `ac7-production-reading.mjs --run <runId>` prints its manifest reading and exits 0 only if
`phase === "succeeded"`, `modelSynthesis.source === "model"`, `modelSynthesis.modelCalls > 0` and
`usage.actual` is finite. The outcome of the current run is recorded in the task body's Evidence
section — ⛔ a failed real call is a real reading and is reported BY NAME; the deterministic path is
never substituted.
