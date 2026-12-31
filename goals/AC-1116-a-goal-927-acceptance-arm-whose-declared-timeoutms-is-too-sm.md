---
id: AC-1116
title: A GOAL-927 acceptance arm whose declared timeoutMs is too small to run
  must be reported as uncalibrated, and a run SIGKILLed at its own bound must
  never count as a verdict
status: active
kind: criterion
goal: GOAL-927
# ⛔ LITERAL BLOCK SCALAR, not a double-quoted folded string. The criterion this replaces was a
# double-quoted scalar whose `\`-terminated lines made YAML eat the line breaks, gluing `)` onto `if(`
# (`…that run is not a verdict")if(bad.size){…`) — so the stored text did not even LEX, and four
# consecutive goal events recorded `verdict:"fail"` at 53–60ms for a criterion that never ran a single
# statement (硬规则 3b: something that could not be READ was recorded as a JUDGEMENT). A `|` scalar
# preserves every byte, and `goal show --json`'s `.criterion` is therefore runnable as stored (AC①).
criterion: |-
  node -e 'const fs=require("fs"),p=require("path");
  const die=(msg,cause)=>{console.error("NOT-EVALUATED: "+msg);console.error("CAUSE="+cause);process.exit(3)};
  const cf=p.join(".quay","goal-ac-cost-calibration.json");
  let raw;
  try{raw=fs.readFileSync(cf,"utf8")}catch(e){die(cf+" could not be read ("+(e.code||e.message)+")",e.code==="ENOENT"?"carrier-absent":"carrier-unreadable")}
  let carrier;
  try{carrier=JSON.parse(raw)}catch(e){die(cf+" does not parse as JSON ("+e.message+") — a truncated or half-applied write","carrier-torn")}
  if(carrier===null||typeof carrier!=="object")die(cf+" parses but is not this carrier (found "+(carrier===null?"null":typeof carrier)+")","carrier-foreign-schema");
  if(carrier.acs===null||typeof carrier.acs!=="object")die(cf+" parses but carries no acs map — another writer or another schema","carrier-foreign-schema");
  const decl={};
  for(const f of fs.readdirSync("goals")){
    if(!/^AC-.*[.]md$/.test(f))continue;
    const t=fs.readFileSync(p.join("goals",f),"utf8");
    if(!/^goal:[ \t]*GOAL-927$/m.test(t))continue;
    const id=(/^id:[ \t]*(AC-[0-9]+)/m.exec(t)||[])[1];
    if(!id)continue;
    const tm=/^timeoutMs:[ \t]*([0-9]+)/m.exec(t);
    decl[id]=tm?Number(tm[1]):null;
  }
  const declared=Object.keys(decl).filter((id)=>decl[id]!==null&&decl[id]>0);
  if(declared.length===0)die("no GOAL-927 AC declares a timeoutMs, so no GOAL-927 bound can be calibrated","no-declared-bound");
  const bad=[],unrecorded=[],withdrawn=[];
  for(const id of declared){
    const d=decl[id];
    const e=carrier.acs[id];
    if(e===undefined||typeof e!=="object")continue;
    const dur=Number.isFinite(e.maxDurationMs)?e.maxDurationMs:null;
    if(dur!==null&&dur>d*0.6)bad.push(id+" measured "+dur+"ms = "+Math.round(100*dur/d)+"% of its declared "+d+"ms, so the declaration is a label, not a calibrated bound");
    const kills=Number.isFinite(e.killCount)?e.killCount:0;
    if(kills<=0)continue;
    const reason=typeof e.lastKillReason==="string"?e.lastKillReason:"";
    if(!/^not-evaluated[ \t]*\([ \t]*timeout[ \t]*\)/i.test(reason))continue;
    let applied=Number.isFinite(e.appliedTimeoutMsAtKill)&&e.appliedTimeoutMsAtKill>0?e.appliedTimeoutMsAtKill:null;
    if(applied===null){
      const m=/^(?:not-evaluated[ \t]*\([ \t]*timeout[ \t]*\):[ \t]*)?acceptance timed out after ([0-9]+)ms/.exec(reason);
      if(m!==null)applied=Number(m[1]);
    }
    if(applied===null){unrecorded.push(id);continue}
    if(d>applied){withdrawn.push(id+" killed at "+applied+"ms, now declares "+d+"ms");continue}
    bad.push(id+" was killed at its own bound ("+applied+"ms) and still declares "+d+"ms — the declaration has not been raised above the bound that killed it");
  }
  if(unrecorded.length>0)die(unrecorded.length+" GOAL-927 arm(s) carry a bound kill with NO recorded applied bound, so whether it was killed at its own bound cannot be computed: "+unrecorded.join(", "),"bound-kill-applied-bound-unrecorded");
  if(bad.length>0){console.error("UNMET: "+bad.length+" GOAL-927 arm(s) uncalibrated or killed at a bound they still declare: "+bad.join(" | "));process.exit(1)}
  console.log(JSON.stringify({scope:"GOAL-927",declared:declared.length,withdrawn}));
  '
# THE CRITERION'S OWN BOUND (AC①). This criterion spawns a node child, so it is exactly the class
# AC-1064 refuses to admit without a declaration — and the record it was replacing had none, i.e. the
# arm judging bounds was itself unbounded. 60000 is 3 orders of magnitude above the measured cost
# (see the task's Evidence: `time`, and the goal event's `durationMs`), so the declaration cannot be
# the thing that ends a run; that is the point — a bound that is a LABEL is what arm ② reds.
timeoutMs: 60000
expect: Every GOAL-927 arm's longest measured run stays at or below 60% of its
  declared timeoutMs and no arm shows a run killed at its own bound; an
  unreadable carrier or zero declared bounds exits 3 instead of passing.
origin: "criteria: AC-1065 (spawn timeout after 45000ms), AC-1068 (30000ms),
  AC-1069 (45000ms) and AC-1097 (75000ms) are all not-evaluated with cause
  `spawn` this round, and timeSeries shows AC-1065/AC-1068/AC-1069 each held
  `pass` for 22 consecutive rounds before it; AC-1059 — the GOAL-927 arm that
  measured exactly bound-vs-measured-cost — is `superseded` by AC-1110, whose
  criterion judges gitignored-carrier decidability at the judging root, not
  calibration, so the calibration ground has no live owner for GOAL-927; AC-1064
  only requires a bound to be DECLARED and passes on the very records that were
  killed; AC-1050 proves the reading works but its criterion tests `goal:
  GOAL-918` only."
activatedAt: 2026-12-30T20:20:22.751Z
statusLog:
  - at: 2026-12-30T20:20:22.751Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-30T20:20:22.751Z
---
