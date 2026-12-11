# Dispatch gap — slot-free & candidate-ready → dispatch written (72h)

Window: **2026-12-08T00:30:00.000Z → 2026-12-11T00:30:00.000Z** (72h, UTC). Generated 2026-12-11T00:42:08.287Z.

## 与 AC69 的区分（先读这一行）

AC69 (`gap-ac69-suite-slot-full-should-queue-not-wait`, **done**) measured the **suite lock slot**: suite terminal → next suite start, median **123.4s**, verdict **maintain**. That is a test-runner lock. **This** artifact measures the **dispatch spine**: when a *worker* slot was free **and** a candidate was ready, how long until `dispatched_at` was written. The two numbers look alike and must never be compared or summed: a large value here is a scheduler/candidate-supply question, a large value there is a suite-queue question.

## 结论（先读这一段）

- **The ~50s poll is not the dispatch bottleneck.** poll-wait is quay: 0.5% · claudecodeui: 0.7% · meta-cc: 0.8% of each project's measured gap time.
- **Candidate supply dominates:** task-not-ready quay: 52.5% · claudecodeui: 48.6% · meta-cc: 0.0%; depends-on quay: 32.5% · claudecodeui: 19.9% · meta-cc: 99.2%; touches quay: 9.8% · claudecodeui: 8.2% · meta-cc: 0.0%.
- **Idle slot-hours, per project** (never summed across a mixed workload): quay → depends-on 148.15h of 187.56h idle; claudecodeui → depends-on 207.92h of 309.43h idle; meta-cc → no-ready-candidate 358.80h of 358.85h idle.
- **Dispatch spine** (free slot + ready candidate → dispatch written) P50/P95: quay 8.0m/1.21h · claudecodeui 4.6m/49.5m · meta-cc 12.2s/12.2s.
- **Verdict for EVENT-DISPATCH: MAINTAIN** — the poll-zero counterfactual lifts the dispatch rate by 0.5% (the bar is ≥10% with a CI lower bound > 0). The slot-hours are in supply (depends_on / Touches / pool eligibility), not in wake-up mechanics.

## 口径

- **window** — half-open [start, end) in UTC, recorded verbatim; only records whose own timestamp is inside it contribute. Each source renders its own first/last record, line count, malformed-line count and whether it covers the window start
- **dispatchEvent** — worker-outcome.dispatched_at (the moment the driver wrote the dispatch). The legacy orchestration/dispatch-record.jsonl ts is a SECONDARY source, counted separately, never merged into the primary n
- **slotRelease** — worker-outcome.fanin_ended_at (task leaves the in-flight set ⇒ its slot is free), falling back to worker_exited_at then ended_at; reconstructed:true records are excluded and counted
- **candidateReady** — task-status-events transition to `ready` (v1 `at`/`recordedAt`, legacy `ts`), read over the WHOLE carrier so a pre-window ready flip still has a known status at any in-window instant
- **occupancy** — replayed from the dispatch/release event stream. Seed: the last worker-round in_flight at or before the window start; if the round carrier starts INSIDE the window, the seed is event-derived (outcomes dispatched before the window whose release is absent or later). No seed at all ⇒ not-evaluated (never 0)
- **slotReleaseToDispatch** — dispatched_at − releaseAt, where releaseAt is the release event this dispatch CONSUMES (FIFO: each release is matched to exactly one dispatch, the next one). A dispatch that consumes a window-start sentinel slot is counted as anchor-clamped and excluded from the percentiles; a sample spanning a driver-silent interval wider than the round carrier's downtime window is counted as driver-down and excluded too
- **dispatchSpine** — dispatched_at − max(releaseAt, candidateReadyAt) — the delay a scheduling change can remove
- **supply** — the part of the gap spent waiting for the dispatched task to become ready; attributed to depends-on / touches / no-ready-candidate / pool-ineligible / task-not-ready / unknown
- **spine** — the part of the gap after BOTH a free slot and a ready candidate existed; attributed to poll-wait / selector / touches / wrong-root / no-ready-candidate / unknown
- **classNoReadyCandidate** — the dispatchable set was empty: no task had status ready at the anchor, or every pool candidate was already in flight (filter_trace = notInFlight / self-Touches only)
- **classPoolIneligible** — status ready existed at the anchor while the dispatch pool was 0 ⇒ the eligibility predicates (four-artifacts / touches-narrow / self-touch / compound / retired-mechanism) rejected them; those per-round reasons are NOT persisted, so the predicate is not attributable while the fact is
- **classTaskNotReady** — the pool had other work at the anchor, but the dispatched task had not reached ready ⇒ this slot waited for THIS task's own promotion
- **touchesWitness** — every Touches attribution is re-verified with the production checkTouchesPair over the tasks' declared ## Touches (expandDeclaredTouches); a recorded block that does not reproduce is NOT trusted and falls to unknown; a self-block (task === blocker) is not a Touches block — it is the already-in-flight predicate
- **dependsOnWitness** — every dependency attribution is re-judged with the production judgeDeps at that round's own timestamp, never against the final status
- **wrongRoot** — the dispatch event's RECORDED root (absolute paths the event itself carries, including JSON nested in argv) vs the task provider root; never derived from process.cwd(). A plugin-installation path is a code root ⇒ not-evaluated. A harness transcript project dir is decoded by matching it against the known roots (match / mismatch)
- **unknown** — the residue; every unknown sample keeps raw source refs (file:line, round number, task ids) — `other=0` is not a legal answer
- **idleSlot** — time-weighted from the round heartbeats: for each round interval, (cap − in_flight) × min(interval, the downtime window) is attributed to the round's own class; longer intervals are counted as driver downtime and excluded
- **counterfactual** — pollZero replays the same samples with the poll-wait component set to 0 ms and every other component unchanged; a reading, NOT an action (no config is written)

## slot-release → dispatch (AC2)

| project | evaluated | n | P50 | P95 | >50s | >100s | insufficient-sample | anchor-clamped | driver-down |
|---|---|---|---|---|---|---|---|---|---|
| quay | yes | 45 | 1.03h | 9.61h | 100.0% | 100.0% | no | 4 | 9 |
| claudecodeui | yes | 125 | 59.7m | 7.22h | 100.0% | 100.0% | no | 5 | 7 |
| meta-cc | yes | 1 | 25.4m | 25.4m | 100.0% | 100.0% | **insufficient-sample** | 5 | 0 |

## 分解：supply（等候选）vs spine（两个前提都成立后的派发延迟）

| project | samples | spine P50 | spine P95 | poll-wait ms | poll-wait share of all gap ms |
|---|---|---|---|---|---|
| quay | 45 | 8.0m | 1.21h | 2106732 | 0.5% |
| claudecodeui | 125 | 4.6m | 49.5m | 6176220 | 0.7% |
| meta-cc | 1 | 12.2s | 12.2s | 12179 | 0.8% |

## 阻塞瀑布（每个 gap 的 SUPPLY + SPINE 分解，按毫秒）

| project | class | ms | share (ms) | count (primary) |
|---|---|---|---|---|
| quay | poll-wait | 2106732 | 0.5% | 0 |
| quay | selector | 13652650 | 3.4% | 5 |
| quay | touches | 39279333 | 9.8% | 15 |
| quay | depends-on | 129737313 | 32.5% | 7 |
| quay | wrong-root | 0 | 0.0% | 0 |
| quay | no-ready-candidate | 73258 | 0.0% | 0 |
| quay | pool-ineligible | 2143882 | 0.5% | 0 |
| quay | task-not-ready | 209349314 | 52.5% | 17 |
| quay | unknown | 2794914 | 0.7% | 1 |
| claudecodeui | poll-wait | 6176220 | 0.7% | 0 |
| claudecodeui | selector | 181434 | 0.0% | 0 |
| claudecodeui | touches | 69552862 | 8.2% | 23 |
| claudecodeui | depends-on | 169193937 | 19.9% | 30 |
| claudecodeui | wrong-root | 0 | 0.0% | 0 |
| claudecodeui | no-ready-candidate | 32825693 | 3.9% | 13 |
| claudecodeui | pool-ineligible | 158147322 | 18.6% | 13 |
| claudecodeui | task-not-ready | 412627810 | 48.6% | 46 |
| claudecodeui | unknown | 329559 | 0.0% | 0 |
| meta-cc | poll-wait | 12179 | 0.8% | 0 |
| meta-cc | selector | 0 | 0.0% | 0 |
| meta-cc | touches | 0 | 0.0% | 0 |
| meta-cc | depends-on | 1510510 | 99.2% | 1 |
| meta-cc | wrong-root | 0 | 0.0% | 0 |
| meta-cc | no-ready-candidate | 0 | 0.0% | 0 |
| meta-cc | pool-ineligible | 0 | 0.0% | 0 |
| meta-cc | task-not-ready | 0 | 0.0% | 0 |
| meta-cc | unknown | 0 | 0.0% | 0 |

## idle slot-hours by cause (time-weighted from the round heartbeats)

| project | total | poll-wait | selector | touches | depends-on | wrong-root | no-ready-candidate | pool-ineligible | task-not-ready | unknown | downtime excluded |
|---|---|---|---|---|---|---|---|---|---|---|---|
| quay | 187.56h | 0.13h | 0.41h | 18.26h | 148.15h | 0.00h | 20.42h | 0.00h | 0.00h | 0.18h | 0.0s |
| claudecodeui | 309.43h | 0.00h | 0.08h | 22.77h | 207.92h | 0.00h | 78.58h | 0.00h | 0.00h | 0.07h | 7.8m |
| meta-cc | 358.85h | 0.00h | 0.00h | 0.00h | 0.00h | 0.00h | 358.80h | 0.00h | 0.00h | 0.05h | 0.0s |

## 归因覆盖率 (AC3)

| project | n | coverage by ms | coverage by count | unknown samples (with refs) |
|---|---|---|---|---|
| quay | 45 | 99.3% | 97.8% | 1 |
| claudecodeui | 125 | 100.0% | 100.0% | 0 |
| meta-cc | 1 | 100.0% | 100.0% | 0 |

### unknown samples (raw refs — never collapsed to `other=0`)

- **quay** gap-workspace-driver-deployment-reconciliation @ 2026-12-09T17:11:58.502Z (gap 2395.177s): worker-outcome.jsonl:3879 (dispatch) · task=gap-workspace-driver-deployment-reconciliation · dispAt=2026-12-09T17:11:58.502Z · slotReleaseAt=2026-12-09T16:32:03.325Z (worker-outcome.jsonl:3875) · occupancyBefore=1/5 · supply: no round in the span (2026-12-09T16:32:03.325Z → 2026-12-09T17:08:09.995Z) records a pool size ⇒ not attributable · candidateReadyAt=2026-12-09T17:08:09.995Z · spine: 229s ≤ poll budget 287s (observed round cadence p95 + round work)

## wrong-root (AC4: event-recorded root vs task provider root)

| project | dispatch events checked | readings | match | mismatch | not-evaluated |
|---|---|---|---|---|---|
| quay | 42 | 210 | 84 | 0 | 126 |
| claudecodeui | 137 | 411 | 137 | 0 | 274 |
| meta-cc | 6 | 30 | 6 | 0 | 24 |

*(`not-evaluated` = the event's recorded paths are the plugin installation — a code root, not a workspace root. That is a real absence of the reading, not a pass.)*

## 50s 反事实 replay (AC5) — a READING, not a change

| project | n | poll-wait ms | avoided idle slot-hours | observed dispatches/h | ceiling tasks/h (upper bound) | uplift |
|---|---|---|---|---|---|---|
| quay | 45 | 2106732 | 0.585 | 0.625 | 0.626 | 0.2% |
| claudecodeui | 125 | 6176220 | 1.716 | 1.736 | 1.744 | 0.5% |
| meta-cc | 1 | 12179 | 0.003 | 0.014 | 0.014 | 0.0% |

**Production default changed: false** — this instrument writes no config. pollZero replays the same samples with the poll-wait component set to 0 ms and every other component unchanged; a reading, NOT an action (no config is written)

## 阈值：是否值得进入 EVENT-DISPATCH

- criterion: enter EVENT-DISPATCH only if the poll-zero counterfactual lifts the dispatch rate by ≥10% (point estimate) AND the bootstrap 95% CI lower bound is >0 — the Proposal's stated bar for ANY behaviour change.
- uplift point (max across projects): 0.5% · bootstrap 95% CI low (min across projects): 0.1%
- **verdict: MAINTAIN**
- A false verdict is NOT an instruction to change production defaults — it is the reading that no scheduling change is justified by this window.

## 一条端到端重放链 (DoD)

### quay — gap-exec-profile-72h-critical-path

- slot free at **2026-12-10T09:11:03.964Z**, candidate ready at **2026-12-10T23:44:29.519Z**
- dispatch written at **2026-12-10T23:45:21.756Z** ⇒ gap **52457.792s** = supply 52405.555s + spine 52.237s
- **unique attribution: `task-not-ready`**
  - supply: `task-not-ready` 52405.555s
  - spine: `poll-wait` 52.237s
- raw refs: worker-outcome.jsonl:3916 (dispatch) · task=gap-exec-profile-72h-critical-path · dispAt=2026-12-10T23:45:21.756Z · slotReleaseAt=2026-12-10T09:11:03.964Z (worker-outcome.jsonl:3911) · occupancyBefore=0/5 · supply: readySet=159 at 2026-12-10T09:11:03.964Z, pool=2 at the anchor, but gap-exec-profile-72h-critical-path was not ready until 2026-12-10T23:44:29.519Z ⇒ this slot waited for this task's own promotion (pool sizes in span=[2,1,1,0,0,0,0,0,0,0,0,0,…]) · candidateReadyAt=2026-12-10T23:44:29.519Z · spine: 52s ≤ poll budget 287s (observed round cadence p95 + round work)

### claudecodeui — gap-agent-tool-call-prevalidation

- slot free at **2026-12-08T12:40:12.917Z**, candidate ready at **2026-12-09T00:00:41.916Z**
- dispatch written at **2026-12-09T00:01:18.089Z** ⇒ gap **40865.172s** = supply 40828.999s + spine 36.173s
- **unique attribution: `depends-on`**
  - supply: `depends-on` 40828.999s
  - spine: `poll-wait` 36.173s
- raw refs: worker-outcome.jsonl:2598 (dispatch) · task=gap-agent-tool-call-prevalidation · dispAt=2026-12-09T00:01:18.089Z · slotReleaseAt=2026-12-08T12:40:12.917Z (worker-outcome.jsonl:2593) · occupancyBefore=1/5 · supply: readySet=147, ALL depends_on-blocked at 2026-12-08T12:40:12.917Z → gap-ac317-criterion-killed-by-its-own-budget[deps=gap-ac316-restore-criterion-two-regressions],gap-ac331-gate-deadline-and-ac323-regression-reverify[deps=gap-voice-realtime-composer-embedded-spec-red-under-default-segmented-mode],gap-live-voice-caption-segment-attribution-by-item-id[deps=gap-live-voice-segmented-replay-20261012+gap-live-voice-interrupt-after-revision-enqueued+gap-live-voice-queue-depth-refresh-on-turn-boundary+gap-live-voice-scripted-upstream-protocol-state-machine],gap-live-voice-continuous-experience-e2e-harness[deps=gap-live-voice-scripted-upstream-protocol-state-machine],gap-live-voice-continuous-transport-opt-in[deps=gap-live-voice-continuous-behavior-acceptance+gap-live-voice-continuous-keepalive-long-speech-calibration+gap-live-voice-silence-tail-suppression],gap-live-voice-delivery-state-visible[deps=gap-live-voice-single-transcript-row],gap-live-voice-double-drop-browser-e2e[deps=gap-live-voice-segment-lost-uncertain-honest-state],gap-live-voice-e2e-scripted-upstream[deps=gap-live-voice-voice-terminated-interrupt+gap-live-voice-stop-vs-exit-affordances]…(+36 more) · candidateReadyAt=2026-12-09T00:00:41.916Z · spine: 36s ≤ poll budget 315s (observed round cadence p95 + round work)

### meta-cc — gap-agy-end-to-end-support

- slot free at **2026-12-10T14:12:29.874Z**, candidate ready at **2026-12-10T14:37:40.384Z**
- dispatch written at **2026-12-10T14:37:52.563Z** ⇒ gap **1522.689s** = supply 1510.51s + spine 12.179s
- **unique attribution: `depends-on`**
  - supply: `depends-on` 1510.51s
  - spine: `poll-wait` 12.179s
- raw refs: worker-outcome.jsonl:114 (dispatch) · task=gap-agy-end-to-end-support · dispAt=2026-12-10T14:37:52.563Z · slotReleaseAt=2026-12-10T14:12:29.874Z (worker-outcome.jsonl:109) · occupancyBefore=0/5 · supply: gap-agy-end-to-end-support depends_on unmet at 2026-12-10T14:12:29.874Z → gap-agy-provider-fixtures-and-tests,gap-agy-native-mcp-installation (judgeDeps) · candidateReadyAt=2026-12-10T14:37:40.384Z · spine: 12s ≤ poll budget 47s (observed round cadence p95 + round work)

## inputs

### quay (/data/home/yale/work/quay)

| source | exists | lines | in window | sha256 | first | last |
|---|---|---|---|---|---|---|
| task-status-events | yes | 2292 | 131 | bd699641f04d8f47 | 2026-10-08T23:30:43.072Z | 2026-12-11T00:41:37.697Z |
| worker-outcome | yes | 3918 | 108 | 1ed16a438bbaeee1 | 2026-08-23T07:54:29.704Z | 2026-12-11T00:41:23.299Z |
| worker-round | yes | 2217 | 2214 | 02c0c6c98e29c490 | 2026-12-09T06:04:51.216Z | 2026-12-11T00:41:23.134Z |
| dispatch-record (legacy) | yes | 304 | 0 | a9b6e39c8b563ba1 | 2026-08-14T02:50:37.569Z | 2026-10-07T08:33:02.972Z |

### claudecodeui (/data/home/yale/work/claudecodeui)

| source | exists | lines | in window | sha256 | first | last |
|---|---|---|---|---|---|---|
| task-status-events | yes | 3566 | 614 | 033cac99650045fd | 2026-10-10T10:48:19.311Z | 2026-12-10T23:48:31.233Z |
| worker-outcome | yes | 2712 | 274 | eb42c2a331b244c8 | 2026-09-20T03:05:31.215Z | 2026-12-10T23:48:47.355Z |
| worker-round | yes | 123081 | 3681 | dd710cf02601672d | 2026-09-20T02:28:52.498Z | 2026-12-11T00:41:30.258Z |
| dispatch-record (legacy) | **no** | 0 | — | — | — | — |

### meta-cc (/data/home/yale/work/meta-cc)

| source | exists | lines | in window | sha256 | first | last |
|---|---|---|---|---|---|---|
| task-status-events | yes | 265 | 17 | 3c65315380562d72 | 2026-10-26T08:40:18.773Z | 2026-12-11T00:38:38.274Z |
| worker-outcome | yes | 117 | 12 | e6b5e2a61ded0473 | 2026-09-17T08:23:24.195Z | 2026-12-11T00:38:38.458Z |
| worker-round | yes | 34468 | 7073 | 0f64bb32ad4b7601 | 2026-11-20T02:43:58.694Z | 2026-12-11T00:38:43.379Z |
| dispatch-record (legacy) | **no** | 0 | — | — | — | — |

Replay: `node --experimental-strip-types plugin/scripts/dispatch-gap-profile.ts --project quay=/data/home/yale/work/quay --project claudecodeui=/data/home/yale/work/claudecodeui --project meta-cc=/data/home/yale/work/meta-cc --end 2026-12-11T00:30:00.000Z --window-hours 72 --out-json docs/analysis/dispatch-gap-72h.json --out-md docs/analysis/dispatch-gap-72h.md`

Canonical sha256 (generatedAt removed): `a481d78b0b97811d3c966133e3b69c73699c1e60fcc1f042dafaa7f5470a8469`
