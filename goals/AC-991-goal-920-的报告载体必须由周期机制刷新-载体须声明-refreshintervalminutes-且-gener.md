---
id: AC-991
title: GOAL-920 的报告载体必须由周期机制刷新：载体须声明 refreshIntervalMinutes 且 generatedAt 在 2×
  内，否则该读数不得被当作当前证据
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs');const
  p='.quay/report-goal-920.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable report carrier: '+e.message);process.exit(3)}const
  t=Date.parse(d.generatedAt);if(!Number.isFinite(t)){console.error('carrier not
  evaluated — generatedAt is not parseable');process.exit(3)}const
  iv=d.refreshIntervalMinutes;if(!Number.isFinite(iv)||iv<=0){console.error('re\
  port carrier declares no usable refreshIntervalMinutes
  ('+JSON.stringify(iv)+'): a one-shot carrier is indistinguishable from a live
  one');process.exit(1)}const
  ageMin=(Date.now()-t)/60000;if(!(ageMin<=iv*2)){console.error('report carrier
  is '+ageMin.toFixed(0)+'min old, beyond 2x its declared '+iv+'min interval —
  re-run the routine before judging
  AC-989');process.exit(1)}console.log(JSON.stringify({ageMinutes:+ageMin.toFix\
  ed(1),intervalMinutes:iv}))\""
expect: "A one-shot or stale report carrier can no longer stand as GOAL-920's
  evidence: the carrier must declare its own cadence and sit inside 2× that
  cadence, so AC-989's full-history/delivery reading is a live mechanism reading
  rather than a frozen file."
origin: "Readings: AC-989 is `not-evaluated` (cause `declared`: carrier absent)
  for a 16th consecutive round, and `goalAcTasks` shows its remaining producer
  gap-meta-report-refresh-routine at status `ready` — no periodic producer has
  landed. GOAL-918 already carries the analogous freshness clause (AC-971:
  candidate window end older than 24h makes the reading void) and the
  routine-production witness (AC-978), while GOAL-920 carries neither, so the
  moment a single `quay report run` writes .quay/report-goal-920.json, AC-989
  would certify it permanently. This AC supplies the missing freshness clause on
  the same carrier; it is additive and does not retire or replace AC-989."
activatedAt: 2026-12-16T19:43:42.383Z
statusLog:
  - at: 2026-12-16T19:43:42.383Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-16T21:00:32.951Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-16T19:43:42.382Z
---
