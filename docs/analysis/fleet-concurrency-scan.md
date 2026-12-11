# Fleet concurrency resource scan — fleet-concurrency-2026-12-11T0135Z

Generated: 2026-12-11T02:33:04.682Z
Window (UTC): 2026-12-11T01:22:52.096Z → 2026-12-11T02:28:48.089Z
Host: nproc=128 effective_cpu=128 effective_mem_mb=26624 cgroup_v2=true

## Ladder validity (one dimension per step — AC2)

valid=true violations=0

## Per-layer coverage

| layer | declared values | observed (min–max) | evaluated levels | complete (≥3) | note |
|---|---|---|---|---|---|
| project | 1 | 1–1 | — | false | only 1 distinct evaluated value(s); AC2 requires 3 |
| worker | 3 | 2–6 | — | false | only 1 distinct evaluated value(s); AC2 requires 3 |
| subagent | 0 | 0–5 | — | false | only 1 distinct evaluated value(s); AC2 requires 3 |
| tool | 36 | 15–93 | — | false | only 1 distinct evaluated value(s); AC2 requires 3 |
| test | 8, 16, 32 | 3–133 | 2, 3 | true |  |

## Per-level readings

PSI cells are full-line avg10/avg60/avg300 (%), one resource per column.

| # | raised | dims p/w/s/t/c | steady | samples | CPU% | RSStotal MB | PSI cpu | PSI mem | PSI io | OOM kills host | OOM kills cgroup | fork/s | provider 429 | accepted tasks/h | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | baseline | 1/3/0/36/8 | 1202s | 227 | 33.02 | 7033 | 0/0/0 | 0/0/0 | 0.26/0.38/0.45 | 56 | 0 | 4501.3 | 0% | 2.731 | unsafe |
| 2 | test | 1/3/0/36/16 | 1203s | 227 | 35.72 | 8203 | 0/0/0 | 0/0/0 | 10.07/9.65/6.99 | 66 | 0 | 5315.43 | 0% | 0 | unsafe |
| 3 | test | 1/3/0/36/32 | 1200s | 226 | 36.86 | 9389 | 0/0/0 | 0/0/0 | 0.52/0.32/2.17 | 68 | 0 | 5080.1 | 0% | 2.736 | unsafe |

## Safe point (AC4: PSI full avg60 < 2%, OOM = 0, provider 429 < 1%, guardrail not worsened)

First saturation: level 1 (baseline/ambient — no layer was raised yet)
- OOM kills=56 (limit 0)
Recommendation: **maintain** — recommended max level: none
- no level has a complete, safe steady window

## Not evaluated (never rendered as zero)

- layer project: only 1 distinct evaluated value(s); AC2 requires 3
- layer worker: only 1 distinct evaluated value(s); AC2 requires 3
- layer subagent: only 1 distinct evaluated value(s); AC2 requires 3
- layer tool: only 1 distinct evaluated value(s); AC2 requires 3

## Method notes

- Controlled dimension: test. Level value = the load generator's --test-concurrency (8 / 16 / 32) held for 20 minutes after a 2-minute warmup.
- Load generator: 200 real plugin/test/*.test.mjs files, run in a loop with `node --test --test-concurrency=N` (a fixed workload mix; nested-suite/e2e/smoke files excluded).
- The other four dimensions (project/worker/subagent/tool) are AMBIENT production concurrency on the shared host, recorded per sample as observedRange; they are NOT controlled by this plan. OFAT validity is on the declared vector; the observed range is published so the reader can see the ambient drift.

## Evidence links

- `tasks/gap-suite-default-oversubscription-assumes-dedicated-host.md` — the default `max_oversubscription=1` shape this scan bounds.
- `tasks/gap-ci-self-hosted-runner-shares-fleet-host.md` — the fourth concurrency source (self-hosted CI runner) sharing this host.


---

## Interpretation (hand-written; the tables above are machine-generated from the carrier)

### What was measured

One controlled ladder was run on the real shared host (128 vCPU / 246 GB, cgroup v2) over a
66-minute UTC window (`2026-12-11T01:22:52Z → 02:28:48Z`). The **test** layer was the controlled
dimension: the load generator ran 200 real `plugin/test/*.test.mjs` files in a loop at
`--test-concurrency` 8 → 16 → 32, each held 20 minutes after a 2-minute warmup. The ladder is
one-dimension-at-a-time by construction (`ladder.valid=true`). The other four layers (project,
worker, subagent, tool) were **ambient production concurrency** on the same host and are reported as
observed ranges, not as controlled rungs.

Real provider traffic was measured independently: 2,258 assistant API requests were recorded across
live sessions inside the window (from session transcripts), with **0** rate-limit (429) responses.

### Where the first saturation point is

| dimension | reading across 8 → 16 → 32 lanes | verdict |
|---|---|---|
| CPU | utilisation 33.0% → 35.7% → 36.9% mean of 128 cores; PSI cpu `full` avg10/60/300 = 0/0/0 at every level | **not binding** |
| memory | PSI memory ≈ 0; the fleet's own cgroup RSS grew 7.0 → 8.2 → 9.4 GB; `MemAvailable` never below 143 GB | **not binding for this workload** |
| memory OOM (host) | 56 → 66 → 68 host-wide OOM kills per 20-minute window; the fleet's own cgroup had **0** | **already breached at the baseline rung** |
| IO | PSI io `full` avg60 0.38% → **9.65%** → 0.32%; `some` avg10 0.26% → **10.07%** → 0.52% | **breached at 16 lanes, recovered at 32** |
| provider | 0% rate-limited of 2,258 requests | **not binding** |
| throughput (guardrail) | accepted landed tasks/h 2.73 → 0.00 → 2.74 | level 2 below baseline |

**The first saturation is memory at the HOST level, and it is already present at the baseline rung
(before any test concurrency was raised).** The host-wide `oom_kill` counter advanced by 56–68 per
20 minutes while the fleet's own cgroup advanced by 0: other cgroups on the shared host are being
OOM-killed continuously at ambient concurrency. Under AC4's literal rule (`OOM = 0`) no rung of this
ladder — including the ambient baseline — is a safe operating point.

The second, load-attributable signal is **IO pressure at 16 lanes** (PSI io `full` avg60 9.65%,
6× the 2% limit), which then *fell* at 32 lanes; that non-monotonic shape means the IO burst is
driven by which heavy files happen to run together in a phase, not by the lane count alone — the same
shape the `.quay/config.yml` suite notes describe for the `heavy_*` bucket.

### Why the recommendation is `maintain`

- No level satisfies the safe point; the highest level that would be recommendable is therefore none.
- Level 2 is additionally below the baseline throughput (0 accepted landings in its 20-minute
  window), so raising the default would be proposed against a guardrail regression.
- Raising production defaults is explicitly out of scope for this task (AC5); the evidence here
  argues the opposite direction.

### Limits of this scan (read before citing any number)

1. **Only the test layer was actively controlled.** Project / worker / subagent / tool are ambient
   observations with no controlled level (the artifact marks each layer `complete=false`). A full
   five-layer ladder is 11 one-dimension-at-a-time rungs × 20 minutes ≈ 3.7 hours of controlled load
   and was not run in this session; AC2's per-layer three-level bar is therefore met for `test`
   only.
2. **The host OOM counter is host-wide** (all cgroups, all tenants). It answers "is the host past its
   memory edge", not "did this load cause the kill". The per-level cgroup column is the
   fleet-attributable half.
3. **20-minute throughput windows are noisy.** Accepted tasks/h is 0–2.7 depending on whether a
   landing happened to land inside the window; the guardrail arm is therefore directional evidence,
   not a rate estimate (the 72h baseline lives in `docs/analysis/execution-throughput-profile-72h.*`).
4. **Level boundaries drifted** by up to ~2 minutes between the sampler and the load generator
   (sample-side windows: 01:22:52–01:44:50 / 01:44:52–02:06:51 / 02:06:52–02:28:48), and ambient test
   concurrency varied 3–133 while the controlled lanes were 8 / 16 / 32. This is a shared-host scan;
   the ambient range is published rather than hidden.
5. **PSI on this host** is fully available (all three resources, both lines); no level carries the
   PSI-unavailable state, so the 2% rule is actually evaluated here.

### Evidence links

- `tasks/gap-suite-default-oversubscription-assumes-dedicated-host.md` (needs-human): this scan
  bounds that task's default-shape question from the resource side — at ambient concurrency the host
  is already OOM-killing (56–68/20min) while CPU/PSI-cpu stay at zero, so the binding resource is
  **memory on the shared host**, not lane count.
- `tasks/gap-ci-self-hosted-runner-shares-fleet-host.md` (ready): the fourth concurrency source is
  not separable in a host-wide `oom_kill` reading; the cgroup column shows the fleet's own envelope
  stayed at 0 kills, which is exactly the distinction that task needs when it places CI's budget.

### Raw carriers (provenance)

The machine-readable artifact above is the aggregation. The raw per-sample carrier and the
provider-record extract are not committed (they are run-scoped evidence, ~1 MB), but they are
identified by hash so a re-run can be compared against this one:

- `samples.jsonl` (749 samples, 5 s nominal interval) — sha256 `cba69df0d53e8917c45d3883e4b98da7121966f01872dc10b37edc2cb30dc0ef`
- `provider-records.jsonl` (2,258 records) — sha256 `928a7232899e3d188693306d2f18d734f82247c70a849eac70ac38a4b70e19d2`
- Regenerate the aggregates with:
  `node --experimental-strip-types plugin/scripts/effective-capacity-probe.ts --analyze --in samples.jsonl --plan plan.json --root /data/home/yale/work/quay --root /data/home/yale/work/claudecodeui --root /data/home/yale/work/meta-cc --provider-records provider-records.jsonl --out-json docs/analysis/fleet-concurrency-scan.json --out-md docs/analysis/fleet-concurrency-scan.md`
