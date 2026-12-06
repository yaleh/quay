---
id: gap-driver-status-all
title: "quay driver status --all: one read-only aggregate for every driver kind
  and serve"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal
quay driver status accepts one --kind per call. In the measured halt/resume round on 2026-12-06, a session made seven status calls across six kinds in about three minutes and then ran start-drivers twice. Add a read-only --all aggregate so one process returns every kind's alive/pid/carrier/last_record/halt state plus the serve carrier.

## Plan
- In packages/quay/src/cli/driver.ts, support --all on the status branch (mutually exclusive with --kind; --all needs no kind). Loop over KINDS and reuse the existing kernel status call; output { kinds: [...] } with the existing status fields.
- Add worker-control/promotion-control halted/halted_by and the .quay/server.json serve carrier to each relevant item.
- Keep help text generated from KINDS/VERBS; never hand-copy the enum. enum-surface-parity-check.ts must stay green.
- Tests: extend the existing driver CLI test (plugin/test/driver-cli.test.mjs, or the package test if that is the canonical one) to cover six-kind completeness, --all + --kind mutual exclusion, and unknown kind/argument fail-closed. Tests must not require a live driver.
- Real reading: run --all --json once in the live workspace and put the six-kind + serve output in Evidence; a missing kind is alive:false / NOT-EVALUATED, never omitted.
- scripts/test.sh --for-task gap-driver-status-all must be green.

## AC
- [x] node packages/quay/bin/quay.js driver status --all --json returns one entry for each of promotion/worker/outer/quality/meta/goal in one process, each with alive, pid, carrier, last_record_ts, control.halted/halted_by, plus the serve carrier; missing items appear as alive:false or NOT-EVALUATED, never omitted.
- [x] --all with --kind exits 2 with usage; unknown arguments/kinds remain fail-closed.
- [x] Help text is interpolated from KINDS/VERBS; node --experimental-strip-types plugin/scripts/enum-surface-parity-check.ts is green.
- [x] CLI tests pass; scripts/test.sh --for-task gap-driver-status-all passes; one live-workspace --all --json output is in Evidence.
- [x] The change is reachable from develop via fan-in.

## DoD
One read-only call returns every driver kind and serve state with complete, three-state fields; tests run without a live driver; scoped gate and landing completed.

## Evidence
Live workspace reading — `QUAY_PLUGIN_ROOT=<worktree>/plugin node packages/quay/bin/quay.js driver status --all --json --root /data/home/yale/work/quay` (2026-12-07, exit 0). All six kinds + serve are `evaluated:true`; the raw output is saved at `.quay/gap-driver-status-all-live.json`:

```json
{
 "schemaVersion": 1,
 "root": "/data/home/yale/work/quay",
 "kinds": [
  {"kind":"promotion","evaluated":true,"alive":true,"pid":2621899,"carrier":"/data/home/yale/work/quay/.quay/promotion-outcome.jsonl","carrier_records":202486,"last_record_ts":"2026-12-06T16:25:59.676Z","control":{"evaluated":true,"halted":false,"halted_by":null,"halted_at":null,"reason":null}},
  {"kind":"worker","evaluated":true,"alive":true,"pid":2621899,"carrier":"/data/home/yale/work/quay/.quay/worker-outcome.jsonl","carrier_records":82839,"last_record_ts":"2026-12-06T16:22:30.635Z","control":{"evaluated":true,"halted":false,"halted_by":null,"halted_at":null,"reason":null}},
  {"kind":"outer","evaluated":true,"alive":true,"pid":2621899,"carrier":"/data/home/yale/work/quay/.quay/outer-round.jsonl","carrier_records":82952,"last_record_ts":"2026-12-06T16:26:32Z","control":{"evaluated":true,"halted":false,"halted_by":null,"halted_at":null,"reason":null}},
  {"kind":"quality","evaluated":true,"alive":false,"pid":2621899,"carrier":"/data/home/yale/work/quay/.quay/quality-round.jsonl","carrier_records":88552,"last_record_ts":"2026-12-06T12:05:53.615Z","control":{"evaluated":true,"halted":false,"halted_by":null,"halted_at":null,"reason":null}},
  {"kind":"meta","evaluated":true,"alive":false,"pid":2621899,"carrier":"/data/home/yale/work/quay/.quay/meta-driver-round.jsonl","carrier_records":42303,"last_record_ts":"2026-12-06T12:05:47.073Z","control":{"evaluated":true,"halted":false,"halted_by":null,"halted_at":null,"reason":null}},
  {"kind":"goal","evaluated":true,"alive":true,"pid":2621899,"carrier":"/data/home/yale/work/quay/.quay/goal-round.jsonl","carrier_records":21476,"last_record_ts":"2026-12-06T16:19:55.839Z","control":{"evaluated":true,"halted":false,"halted_by":null,"halted_at":null,"reason":null}}
 ],
 "serve": {"carrier":"/data/home/yale/work/quay/.quay/server.json","state":"running","evaluated":true,"alive":true,"pid":1988337,"started_at":"2026-12-06T13:28:01.581Z","services":[{"name":"web","pid":1988337,"host":"172.28.0.1","port":20119,"up":true},{"name":"control","pid":1988337,"host":"127.0.0.1","port":26829,"up":true}],"reason":null}
}
```

Test readings:
- `node --test plugin/test/driver-cli.test.mjs` → 18/18 pass (5 new `gap-driver-status-all` cases: six-kind completeness + fields; serve live-pid ⇒ running / unreadable ⇒ not-evaluated; no-reading kind ⇒ evaluated:false, never omitted; mutual-exclusion/value/wrong-verb guards + unknown kind; human-readable text mode).
- `npx tsc --noEmit` → exit 0.
- `node --experimental-strip-types plugin/scripts/enum-surface-parity-check.ts` → PASS (27 surfaces consistent, 0 not evaluated).
- Scoped gate: `scripts/test.sh --for-task gap-driver-status-all` → green (recorded in the scoped-gate cache).

## ADR-007 dark-axis record
- 该轴仍暗,理由:本 diff 只在既有 core-root 内新增一个只读聚合读取（cli/driver.ts 复用 ../core/server-state.ts 这条已存在的 cli→core 边）并给 kernel status 的 JSON 加一个 control 字段；无新包、无新的 package 间依赖边、无循环，L_D/L_G 的可测读数不因本 diff 变化。

## Touches
- packages/quay/src/cli/driver.ts
- packages/quay/src/cli/help.ts
- plugin/scripts/driver-runtime.ts
- plugin/test/driver-cli.test.mjs
- tasks/gap-driver-status-all.md
