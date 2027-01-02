---
id: AC-1129
title: "The published reportRepair reading must round-trip the repair-projection
  carrier on disk: a readable projection may never surface as not-evaluated, and
  its state may never differ from the carrier"
status: active
kind: criterion
goal: GOAL-932
criterion: "node -e 'const fs=require(\"fs\");let
  R;try{R=JSON.parse(fs.readFileSync(\".quay/meta-driver-readings.json\",\"utf8\
  \"))}catch(e){console.error(\"NOT-EVALUATED: readings carrier unreadable:
  \"+e.message);process.exit(3)}const rr=R.reportRepair;if(!rr||typeof
  rr!==\"object\"){console.error(\"NOT-EVALUATED: the readings carry no
  reportRepair block\");process.exit(3)}let
  c=null;try{c=JSON.parse(fs.readFileSync(\".quay/reports/report-repair-reading\
  .json\",\"utf8\"))}catch(e){console.log(\"no readable repair-projection
  carrier; nothing to
  round-trip\");process.exit(0)}if(!c||c.schema!==\"quay-report-repair-reading-\
  carrier/v1\"||!c.reading||typeof
  c.reading.state!==\"string\"){console.log(\"carrier is not a projection;
  nothing to
  round-trip\");process.exit(0)}if(rr.evaluated!==true){console.error(\"UNMET:
  the carrier holds state \"+JSON.stringify(c.reading.state)+\" but the
  published reportRepair is not evaluated
  (\"+JSON.stringify(rr.cause)+\")\");process.exit(1)}if(rr.state!==c.reading.s\
  tate){console.error(\"UNMET: published reportRepair state
  \"+JSON.stringify(rr.state)+\" differs from the carrier on disk
  \"+JSON.stringify(c.reading.state));process.exit(1)}console.log(\"reportRepair
  round-trips: \"+c.reading.state)'"
expect: 'A readable repair projection always appears in the production readings
  with the same state. Today it fails: the carrier holds repair-superseded, the
  reading says not-evaluated with cause carrier-state-not-in-the-closed-set:
  "repair-superseded".'
origin: "readings.reportRepair = {evaluated:false,
  cause:'carrier-state-not-in-the-closed-set: \"repair-superseded\"'} while
  .quay/reports/report-repair-reading.json holds reading.state
  'repair-superseded', and plugin/scripts/driver-runtime.ts:755 declares that
  exact state inside REPORT_REPAIR_STATES (747-759, present at HEAD). The
  producer is therefore rejecting a value from its own declared vocabulary;
  drivers[*].scriptStale is true with scriptStaleScript
  plugin/scripts/driver-runtime.ts and processStartedAt 1798879675040, and that
  mechanism documents this state as 'the process loaded its code BEFORE that
  script changed'. AC-1127 is unmeasurable for the same single cause, so the
  defect currently has no gate that can see it."
activatedAt: 2027-01-02T17:27:04.737Z
statusLog:
  - at: 2027-01-02T17:27:04.737Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-02T17:27:04.737Z
---
