---
id: AC-1074
title: An AC whose criterion waits internally longer than the gate default must
  declare a record `timeoutMs` at least that long, so it cannot be killed at
  60000ms and recorded as a verdict
status: superseded
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  fs=require(\"fs\"),path=require(\"path\"),cp=require(\"child_process\");const
  NL=String.fromCharCode(10);let
  base;try{base=path.dirname(cp.execFileSync(\"git\",[\"rev-parse\",\"--path-fo\
  rmat=absolute\",\"--git-common-dir\"],{encoding:\"utf8\",stdio:[\"ignore\",\"\
  pipe\",\"ignore\"]}).trim())}catch(e){console.error(\"NOT-EVALUATED: canonical
  store root unresolvable: \"+e.message);process.exit(3)}const
  gdir=path.join(base,\"goals\");let
  files;try{files=fs.readdirSync(gdir)}catch(e){console.error(\"NOT-EVALUATED:
  goals/ unreadable: \"+e.message);process.exit(3)}const
  fmOf=t=>{if(!t.startsWith(\"---\"))return null;const
  e=t.indexOf(NL+\"---\",3);return e<0?null:t.slice(3,e)};const
  field=(f,k)=>{const m=new RegExp(\"^\"+k+\":[
  \\\\t]*(.*)$\",\"m\").exec(f);return m?m[1].trim():null};const
  critOf=f=>{const L=f.split(NL);let i=-1;for(let
  j=0;j<L.length;j++)if(L[j].indexOf(\"criterion:\")===0){i=j;break}if(i<0)retu\
  rn null;const out=[L[i].slice(10)];for(let
  j=i+1;j<L.length;j++){if(L[j].trim()===\"\"){out.push(\"\");continue}if(!/^[
  \\\\t]/.test(L[j]))break;out.push(L[j])}return out.join(NL)};let
  judged=0;const bad=[],ne=[];for(const n of
  files){if(!/^AC-.*[.]md$/.test(n))continue;const
  t=fs.readFileSync(path.join(gdir,n),\"utf8\");const
  fm=fmOf(t);if(fm===null){ne.push(n+\" carries no frontmatter\");continue}const
  c=critOf(fm);if(c===null)continue;const want=[...c.matchAll(/timeout:[
  \\\\t]*([0-9]{4,})/g)].map(m=>Number(m[1])).filter(v=>Number.isFinite(v)&&v>6\
  0000);if(want.length===0)continue;const need=Math.max(...want);const
  id=field(fm,\"id\")||n;const
  own=field(fm,\"timeoutMs\");judged+=1;if(own===null){bad.push(id+\" waits up
  to \"+need+\"ms inside its own criterion but declares no record timeoutMs, so
  the gate kills it at the 60000ms default and records that as the AC
  verdict\");continue}const
  v=Number(own);if(!Number.isFinite(v)||v<need)bad.push(id+\" declares
  timeoutMs=\"+own+\" below its own internal \"+need+\"ms
  allowance\")}if(ne.length){console.error(\"NOT-EVALUATED: \"+ne.join(\" |
  \"));process.exit(3)}if(judged===0){console.error(\"NOT-EVALUATED: no AC
  record declares an internal timeout above the gate default, so this rule has
  no subject\");process.exit(3)}if(bad.length){console.error(\"UNMET:
  \"+bad.length+\" of \"+judged+\" self-bounded AC(s) are mis-budgeted:
  \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({judged:judged,misbudgeted:0}\
  ))'"
expect: Exit 0 only when every AC record that lets its own criterion wait longer
  than 60000ms declares a record `timeoutMs` at least that long; a record whose
  bound is shorter than its own internal allowance fails by name, so a kill at
  the default can never again be recorded as a verdict.
origin: "This round's criteria: AC-1072 is not-evaluated with cause `timeout` —
  \"acceptance timed out after 60000ms (killed) — set the record's `timeoutMs`\"
  — while its own criterion passes `timeout:600000` to each inner spawn; AC-1064
  (the GOAL-927 timeoutMs guard) reads `pass` in the same round, so the guard
  does not see it. The same defect has been patched one goal at a time and keeps
  recurring: AC-1050 (GOAL-918), AC-1059 and AC-1064 (GOAL-927) all read `pass`,
  yet the next record written still lacks a bound. This criterion is the
  record-level form the per-goal scopes cannot be re-opened around."
activatedAt: 2026-12-26T18:14:00.871Z
statusLog:
  - at: 2026-12-26T18:14:00.871Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-26T21:20:28.485Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-28T22:34:49.036Z
    from: achieved
    to: superseded
    actor: goal-driver
    reason: "supersede mirror: AC-1097 is in force (active) and declares supersedes:
      [AC-1074]"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T18:14:00.871Z
timeoutMs: 120000
superseded-by:
  - AC-1097
---
