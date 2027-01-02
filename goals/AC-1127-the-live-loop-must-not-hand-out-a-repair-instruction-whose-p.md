---
id: AC-1127
title: The live loop must not hand out a repair instruction whose premise the
  tree has already satisfied — read as a production carrier, not as a fresh
  library call
status: active
kind: criterion
goal: GOAL-932
criterion: "node -e 'const
  fs=require(\"fs\"),cp=require(\"child_process\");const
  C=\".quay/meta-driver-readings.json\";let
  st;try{st=fs.statSync(C)}catch(e){console.error(\"NOT-EVALUATED: production
  readings carrier absent: \"+e.message);process.exit(3)}const
  ageMin=(Date.now()-st.mtimeMs)/60000;if(!(ageMin<=45)){console.error(\"NOT-EV\
  ALUATED: production readings carrier is \"+ageMin.toFixed(0)+\"min old, beyond
  45min, so it is not the current round reading\");process.exit(3)}let
  d;try{d=JSON.parse(fs.readFileSync(C,\"utf8\"))}catch(e){console.error(\"NOT-\
  EVALUATED: carrier unreadable: \"+e.message);process.exit(3)}const
  rr=d&&d.reportRepair;if(!rr||rr.evaluated!==true){console.error(\"NOT-EVALUAT\
  ED: the loop carried no evaluated reportRepair (cause
  \"+JSON.stringify(rr&&rr.cause)+\")\");process.exit(3)}const
  act=rr.nextAction;if(act!==\"land-repair-revision\"){console.log(JSON.stringi\
  fy({nextAction:act,state:rr.state,judged:false}));process.exit(0)}const
  rev=rr.ownerRevision;if(typeof
  rev!==\"string\"||!/^[0-9a-f]{40}$/.test(rev)){console.error(\"NOT-EVALUATED:
  ownerRevision unreadable: \"+JSON.stringify(rev));process.exit(3)}const
  r=cp.spawnSync(\"git\",[\"merge-base\",\"--is-ancestor\",rev,\"HEAD\"],{encod\
  ing:\"utf8\"});if(r.status!==0&&r.status!==1){console.error(\"NOT-EVALUATED:
  ancestry undecidable (git exit
  \"+r.status+\")\");process.exit(3)}if(r.status===0){console.error(\"UNMET: the
  live loop still serves nextAction=land-repair-revision for
  \"+rev.slice(0,12)+\" although that revision IS already an ancestor of HEAD,
  so the instruction can never change anything;
  readingAt=\"+JSON.stringify(rr.readingAt)+\"
  implementationRevision=\"+JSON.stringify(rr.implementationRevision));process.\
  exit(1)}console.log(JSON.stringify({nextAction:act,revision:rev.slice(0,12),i\
  nTree:false}))'"
expect: Passes only when the round the loop actually produced either carries no
  land instruction or carries one for a revision genuinely absent from HEAD; a
  frozen projection being re-served unchanged against an already-satisfied
  premise is red.
origin: This round's `reportRepair` reading is `state:"repair-not-ready"`,
  `nextAction:"land-repair-revision"`,
  `ownerRevision:"c23ca3a9d6d15f5d1387d978ea756ae320e584e8"`,
  `readingAt:"2027-01-01T16:02:43.109Z"`, `implementationRevision:"bf4a2ccd..."`
  — while `git merge-base --is-ancestor c23ca3a9 HEAD` exits 0. The fix that
  makes a consumer re-derive instead of re-serving is commit `b1904134f4` ("a
  stale repair projection is re-derived, not re-served"), and all six
  `drivers[*].scriptStale` read `true` with `scriptStaleProcessStartedAt`
  1798879675035-047 (08:47:55Z) against `driver-runtime.ts` mtime 13:33:39Z — so
  a criterion that imports the library fresh passes while production is red.
  That gap is why the criterion must read `.quay/meta-driver-readings.json`,
  which is what the loop actually emitted.
activatedAt: 2027-01-02T14:50:07.099Z
statusLog:
  - at: 2027-01-02T14:50:07.099Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-02T14:50:07.099Z
---
