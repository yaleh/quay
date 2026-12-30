---
id: AC-1061
title: A goal criterion that judges a `.quay/` runtime carrier must not be green
  on a carrier produced for a different evaluation root (stale/foreign copy), or
  AC-1060-style guards fail silently
status: achieved
kind: criterion
goal: GOAL-926
criterion: node --test plugin/test/goal-criterion-runtime-carrier-root.test.mjs
expect: A criterion that judges a runtime carrier is NOT-EVALUATED (exit 3) or
  judged only against the canonical root's carrier when its evaluation root's
  copy is absent/stale/foreign — never exit 0 on an empty local copy; today
  AC-1060 exits 0 at goal-GOAL-926's 14:25Z carrier (unpark-passed 0) while the
  canonical 20:31Z carrier holds the inverted `unpark-passed` entry.
origin: "This round: AC-1060 verdict `pass` while `parking.parked.entries[0]`
  (canonical carrier, produced 2026-12-24T20:31Z) is an `unpark-passed` whose
  command is `grep -q '^**PARKED**' tasks/... && echo still-parked`; the four
  `gate:\"goal\"` events for AC-1060 in `.quay/gate-events.jsonl` all carry
  `evaluationRoot: /data/home/yale/work/quay-worktrees/goal-GOAL-926`, whose
  `.quay/needs-human-parking-recheck.json` (14:25Z) has `unpark-passed: 0` /
  `unpark-still-blocked: 1`; the AC-1060 ready carrier records the same
  criterion exiting 1 on the main checkout. Evaluation on the goal worktree is
  by design (AC-324); what is unowned is that gitignored `.quay/` carriers are
  neither refreshed there nor refused when stale."
activatedAt: 2026-12-30T15:21:57.001Z
statusLog:
  - at: 2026-12-30T15:21:57.001Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-30T15:59:15.121Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-30T15:21:57.001Z
---
