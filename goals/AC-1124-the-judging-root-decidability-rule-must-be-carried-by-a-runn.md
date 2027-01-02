---
id: AC-1124
title: The judging-root decidability rule must be carried by a runnable sweep
  whose 'undecidable' verdicts are cross-checked by executing the named
  criterion, so a carrier read through the canonical common dir is not reported
  unreadable
status: active
kind: criterion
goal: GOAL-927
criterion: |-
  node -e '
  const fs=require("fs"),cp=require("child_process"),path=require("path");
  const NL=String.fromCharCode(10);
  const S="scripts/analysis/goal-undecidability-sweep.mjs";
  const die=m=>{console.error("NOT-EVALUATED: "+m);process.exit(3)};
  if(!fs.existsSync(S)){console.error("UNMET: no runnable undecidability sweep at "+S+" - the rule that decides whether an achieved AC is decidable at the judging root exists only inside one record criterion, so it can be neither revised nor cross-checked by execution");process.exit(1)}
  let wt;
  try{wt=cp.execFileSync("git",["worktree","list","--porcelain"],{encoding:"utf8"}).split(NL).filter(l=>l.indexOf("worktree ")===0).map(l=>l.slice(9))}catch(e){die("git worktree list unreadable: "+e.message)}
  const roots=wt.filter(p=>path.basename(p)==="goal-GOAL-927");
  if(roots.length!==1)die("expected exactly one goal-GOAL-927 worktree, found "+roots.length);
  const root=roots[0];
  const r=cp.spawnSync(process.execPath,["--no-warnings",S,"--json"],{cwd:root,encoding:"utf8",maxBuffer:67108864,timeout:180000});
  if(r.status===3)die("the sweep reported not-evaluated at "+root+": "+String(r.stderr||"").slice(0,300));
  if(r.status!==0&&r.status!==1)die("the sweep exited "+r.status+" at "+root+": "+String(r.stderr||"").slice(0,300));
  let out;
  try{out=JSON.parse(String(r.stdout||""))}catch(e){die("the sweep did not emit JSON on stdout at "+root+": "+e.message)}
  const flagged=(out&&Array.isArray(out.undecidable))?out.undecidable:[];
  const bad=[];
  for(const id of flagged){
    let crit=null;
    try{crit=JSON.parse(cp.execFileSync(process.execPath,["--no-warnings","--experimental-strip-types","packages/quay/bin/quay.ts","goal","show",String(id),"--json"],{encoding:"utf8",maxBuffer:67108864,timeout:120000})).criterion}catch(e){die("goal show "+id+" failed: "+e.message)}
    if(typeof crit!=="string"||crit.trim()===""){bad.push(id+" is reported undecidable but carries no runnable criterion, so the report is not a measurement");continue}
    const rr=cp.spawnSync("bash",["-c",crit],{cwd:root,encoding:"utf8",maxBuffer:67108864,timeout:120000});
    if(rr.status===0)bad.push(id+" is reported undecidable at "+root+" yet its own criterion exits 0 there - a carrier read through the canonical common dir is counted as unreadable");
  }
  if(bad.length){console.error("UNMET: "+bad.length+" of "+flagged.length+" sweep verdict(s) are contradicted by execution: "+bad.join(" | "));process.exit(1)}
  console.log(JSON.stringify({flagged:flagged.length,falsePositives:0}))
  '
expect: A tracked sweep script exists; run at the goal-branch worktree its
  'undecidable' list contains only ACs whose own criterion actually fails there,
  and an AC-1114-shaped criterion that resolves the canonical common dir reads
  as decidable rather than absent.
origin: "divergences[AC-1110] reports '4 of 4 in-scope AC(s) ... cannot be
  evaluated at the root the gate judges them in' and names AC-1114, while
  criteria[AC-1114].verdict is pass in this same round — AC-1114 passes because
  its criterion resolves `git rev-parse --git-common-dir` rather than depending
  on the judging root. Two readings from one round therefore contradict each
  other, and the sweep's criterion text lives only inside the record, so it
  cannot be revised or consumed. All three tasks carrying goal_ac: AC-1110 are
  status done, so no live carrier exists to correct the rule; retiring AC-1110
  itself remains a human decision and this supersede only declares the
  replacement."
activatedAt: 2027-01-01T18:44:14.140Z
statusLog:
  - at: 2027-01-01T18:44:14.140Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
supersedes:
  - AC-1110
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-01T18:44:14.140Z
---
