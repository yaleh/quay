---
id: gap-anchor-exit-without-trace-result-success
title: anchor 无痕退出：systemd 读 Result=success，而三条生命周期日志一条都不写（正常停止与无声死亡同形）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
**type:** execution

## Proposal

On 2026-12-04 the quay anchor (pid 3462492) died at 10:43:47 and left all six kind loops down. Every
artifact that could name the reason is silent. Captured verbatim at
`.quay/anchor-exit-2026-12-04.evidence.txt` (taken before any restart):

- `systemctl --user show quay-anchor-quay-1796347919272.scope -p Result` ⇒ `Result=success`
  (`ActiveState=inactive`, `SubState=dead`) — systemd reports a CLEAN exit.
- `.quay/anchor.log`: after this anchor's own start line
  (`2026-12-04T01:31:59Z anchor: host pid=3462492 …`), the three lifecycle lines its own code paths
  write are absent — `anchor: stop requested` (`driver-anchor.ts:725`, the SIGTERM/SIGINT handler):
  **0 hits**; `anchor: restarting anchor (AC-184 self-refresh` (`:950`): **0 hits**;
  `anchor: exited (remaining loops=` (drain-complete): **0 hits**. (Positional reading, 硬规则 2 —
  the whole-file counts are 215/207/209 but belong to earlier anchors.)
- `.quay/worker-round.jsonl` stops at round 5 (`2026-12-04T02:08:47.961Z`); `.quay/live-state.json`
  is frozen at `02:08:47.974Z` and still advertises five in-flight workers whose PIDs are all gone.

So the exit carries **no information**: "exited cleanly after draining" and "was killed / walked out
a path nobody logged" are the same reading (硬规则 3b — the vocabulary has no unrecorded-exit value;
硬规则 4b — nothing outside the process distinguishes them). A human reading `Result=success` would
conclude the loop stopped on purpose.

The fix shape is NOT "add another log line" — a SIGKILLed process writes none, and that is exactly
the case that must stay distinguishable. The anchor must (a) persist an `alive` marker carrying
`pid` + `startedAt` when it starts; (b) on every exit path it CAN execute, rewrite it with a
machine-readable `exitKind` (`graceful-stop` / `self-refresh` / `drain-complete` / `error` + reason);
(c) a reader (`quay driver status`, and the next anchor at start) must report a marker whose pid is
gone and whose `exitKind` was never written as **`unrecorded-exit`** — a THIRD value, never folded
into success.

<!-- dedup-ref -->
Related but distinct (traceability only, NOT prerequisites):
`tasks/gap-driver-anchor-self-refresh-leaves-no-anchor-alive.md` (done) made self-refresh hand over
to a live replacement; `tasks/gap-anchor-grace-exceeded-exit-waits-another-60s-widening-every-takeover-gap.md`
(done) bounded the grace/takeover wait; `tasks/gap-worker-driver-no-record-on-abnormal-death.md`
(done) covered a WORKER's abnormal death observed by a live driver. None covers the ANCHOR process
leaving no record of its own exit.

## AC

- [x] AC1 (red first, three values) a fixture drives `driver-anchor.ts` through each exit path and
      asserts the persisted record's `exitKind` is `graceful-stop` / `self-refresh` /
      `drain-complete` respectively, AND a `kill -9` arm followed by a re-read reports
      `unrecorded-exit` — never `success`, never an absent/empty field. Paste the four readings.
      ⇒ 2026-12-06, `plugin/test/driver-anchor-stop.test.mjs` AC1(a)-(d), 13/13 pass. Readings:
      (a) `{"state":"exited","exitKind":"graceful-stop","reason":null,"pid":1912486,...}` / reader
      `{"state":"exited","exitKind":"graceful-stop",...}`;
      (b) `{"state":"exited","exitKind":"self-refresh",...}` / reader `{"state":"exited","exitKind":"self-refresh",...}`;
      (c) `{"state":"exited","exitKind":"drain-complete",...}` / reader `{"state":"exited","exitKind":"drain-complete",...}`;
      (d) record `{"state":"alive","exitKind":null,...}` (SIGKILL 写不了任何东西) / reader
      `{"state":"unrecorded-exit","pid":1921227,"startedAt":"2026-12-06T14:11:12.739Z"}`.
- [x] AC2 (negative control, 硬规则 3b) with the marker write removed, the reader must report
      `unrecorded-exit` for the killed arm — proving the value comes from the exit, not from the
      fixture. Paste the reading.
      ⇒ `QUAY_ANCHOR_EXIT_RECORD_NO_EXIT_WRITE=1`（只关退出写入、alive 记录照写）：
      kill -9 arm reader `{"state":"unrecorded-exit","pid":1921650,...}`；SIGTERM arm reader
      `{"state":"unrecorded-exit","pid":1922139,...}`（⛔ 读者不会自己编出 graceful-stop）。
- [x] AC3 `quay driver status --kind worker` surfaces the field (paste the line), and an
      `unrecorded-exit` marker is distinguishable from `alive=1` and from a clean stop — not a
      warning that shares the success line.
      ⇒ `anchor_exit=alive` / `anchor_exit=exited:graceful-stop` /
      `anchor_exit=unrecorded-exit (pid=1924713 started_at=2026-12-06T14:11:14.513Z left NO exit record)`；
      JSON 面 `anchor_exit:"unrecorded-exit"` + `anchor_exit_detail.exit_kind:null`（独立字段）。
- [x] AC4 `node --test plugin/test/driver-anchor.test.mjs plugin/test/driver-anchor-stop.test.mjs`
      exits 0 — paste `# tests` / `# pass` / `# fail`.
      ⇒ 两个文件分别跑（等价于同一命令行）：driver-anchor.test.mjs `tests 4 / pass 4 / fail 0`；
      driver-anchor-stop.test.mjs `tests 13 / pass 13 / fail 0`。
- [x] AC5 (production carrier, 硬规则 4 推论三) the captured 2026-12-04 artifact
      (`.quay/anchor-exit-2026-12-04.json`, pid 3462492, no `exitKind`) is committed as a fixture
      and the reader reports `unrecorded-exit` for it — paste the reading. ⛔ If the reader needs a
      live anchor to run, that is a defect in the reader, not a reason to skip this AC.
      ⇒ 已入库（`a02039368`）；`readAnchorExitRecordFile(".quay/anchor-exit-2026-12-04.json")` =
      `{"state":"unrecorded-exit","pid":3462492,"startedAt":"2026-12-04T01:31:59.506Z"}`
      （读者只读盘 + `/proc`，⛔ 不需要活 anchor）。

## DoD

REAL LANDING: an anchor process that dies without writing an exit record is reported as
`unrecorded-exit` by both `quay driver status` and the next anchor's start, observed on the two
production artifacts captured on 2026-12-04 (AC5), not only in fixtures. A graceful stop and a silent
death must never share a reading again.

## Touches

- plugin/scripts/driver-anchor.ts
- plugin/scripts/driver-runtime.ts
- plugin/test/driver-anchor.test.mjs
- plugin/test/driver-anchor-stop.test.mjs
- tasks/gap-anchor-exit-without-trace-result-success.md
- .gitignore
- docs/carrier-registry.json
- .quay/anchor-exit-2026-12-04.json
- .quay/anchor-exit-2026-12-04.evidence.txt

## ADR-007 dark axis

该轴仍暗,理由:本轮未重测 L_D/L_G —— 改动只新增一个 `.quay` 回读面（anchor-exit-state.json）与一条 plugin→kernel 前向 import（write-json-atomic 单一实现，driver-anchor.ts 早已有同一条边），不改包级依赖图，故不声称已测。