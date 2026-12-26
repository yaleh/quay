---
id: AC-1071
title: "No ACTIVE AC's criterion may be a string no shell can parse: the goal
  store must refuse (or the gate must read as not-evaluated) a criterion whose
  text exits with a shell syntax error, instead of scoring it as a violated
  requirement"
status: superseded
kind: criterion
goal: GOAL-926
criterion: "node -e 'const
  fs=require(\"fs\"),cp=require(\"child_process\");const D=\"goals\";let
  n=0;const bad=[],unread=[];for(const f of
  fs.readdirSync(D)){if(!/^AC-.*[.]md$/.test(f))continue;const
  t=fs.readFileSync(D+\"/\"+f,\"utf8\");if((t.match(/^status:[
  \\t]*(\\S+)/m)||[])[1]!==\"active\")continue;const id=(t.match(/^id:[
  \\t]*(AC-[0-9]+)/m)||[])[1];if(!id)continue;const
  r=cp.spawnSync(process.execPath,[\"--no-warnings\",\"--experimental-strip-typ\
  es\",\"packages/quay/bin/quay.ts\",\"goal\",\"show\",id,\"--json\",\"--root\"\
  ,process.cwd()],{encoding:\"utf8\",stdio:[\"ignore\",\"pipe\",\"ignore\"]});l\
  et
  c=null;if(r.status===0){try{c=JSON.parse(r.stdout).criterion}catch(e){c=null}\
  }if(typeof
  c!==\"string\"||c.trim()===\"\"){unread.push(id);continue}n+=1;if(cp.spawnSyn\
  c(\"sh\",[\"-n\",\"-c\",c],{encoding:\"utf8\",stdio:[\"ignore\",\"pipe\",\"ig\
  nore\"]}).status!==0)bad.push(id)}if(unread.length){console.error(\"NOT-EVALU\
  ATED: \"+unread.length+\" active AC criterion(s) unreadable from the store:
  \"+unread.join(\",\"));process.exit(3)}if(n===0){console.error(\"NOT-EVALUATE\
  D: no active AC yielded a criterion to
  parse\");process.exit(3)}if(bad.length){console.error(\"UNMET:
  \"+bad.length+\" of \"+n+\" active AC criterion(s) are not shell-parseable, so
  the gate scores an unmeasurable record as a violated requirement:
  \"+bad.join(\",\"));process.exit(1)}console.log(JSON.stringify({parsed:n,unpa\
  rseable:0}))'"
expect: Exit 0 only when every ACTIVE AC's store-resolved criterion parses under
  `sh -n`; an unparseable record turns it red and names its id, and an
  unreadable store exits 3 as not-evaluated.
origin: "This round AC-1065 and AC-1069 both returned exit 2 with reason
  `/bin/sh: 1: Syntax error: ( unexpected` — their records declare `criterion:
  |-` / a quoted block containing bare JavaScript with no `node -e`, so the gate
  could never execute them; AC-1068 (which does carry `node -e`) is the
  contrast. GOAL-927 exit conditions currently name both, so the clause cannot
  be closed. AC-1062 fixed this vocabulary for the GOAL-927 meter (an arm
  printing NOT-EVALUATED must exit 3 or it is scored as violated) but nothing
  guards the AC records themselves. AC-1065's live carrier
  `gap-ac1065-final-independent-audit-carrier` (status ready, Touches =
  docs/evidence/goal927/independent-audit.json + a verify script, NOT the
  record) cannot turn it green no matter how well it lands — the wrong-premise
  carrier CLAUDE.md warns about."
activatedAt: 2026-12-26T08:54:53.885Z
statusLog:
  - at: 2026-12-26T08:54:53.885Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-26T13:20:17.238Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-26T17:51:14.369Z
    from: achieved
    to: superseded
    actor: goal-driver
    reason: "supersede mirror: AC-1073 is in force (active) and declares supersedes:
      [AC-1071]"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T08:54:53.885Z
superseded-by:
  - AC-1073
---
