---
id: AC-1064
title: The GOAL-927 timeoutMs reading must key on the real child-process call
  set, not the bare word `node`, and require a declared timeoutMs only for ACs
  that actually spawn
status: achieved
kind: criterion
goal: GOAL-927
criterion: >-
  node -e 'const fs=require("fs");

  const NL=String.fromCharCode(10);

  const SP=String.fromCharCode(32);

  const NT=/node[\s]+--test/;

  const
  CALL=/(?:spawnSync|spawn|execFileSync|execFile|execSync|exec|fork)[\s]*[(]/;

  function field(fm,key){
    const L=fm.split(NL);
    const head=new RegExp("^"+key+":");
    for(let i=0;i<L.length;i++){
      if(!head.test(L[i]))continue;
      const parts=[L[i].slice(key.length+1).replace(/^[\s]+/,"")];
      for(let j=i+1;j<L.length;j++){
        if(L[j].trim()!==""&&!/^[\s]/.test(L[j]))break;
        parts.push(L[j].replace(/^[\s]+/,""));
      }
      let s=parts[0]||"";
      for(let k=1;k<parts.length;k++){
        s = s.endsWith(String.fromCharCode(92)) ? s.slice(0,-1)+parts[k] : s+SP+parts[k];
      }
      return s;
    }
    return null;
  }

  const bad=[];

  let n=0;

  for(const f of fs.readdirSync("goals")){
    if(!/^AC-[0-9]+.*[.]md$/.test(f))continue;
    const L=fs.readFileSync("goals/"+f,"utf8").split(NL);
    let end=L.length;
    for(let i=1;i<L.length;i++){if(L[i].trim()==="---"){end=i;break}}
    const fm=L.slice(1,end).join(NL);
    if(!/^goal: GOAL-927$/m.test(fm))continue;
    const c=field(fm,"criterion");
    if(c===null)continue;
    if(!(NT.test(c)||CALL.test(c)))continue;
    n+=1;
    const id=(fm.match(/^id: (AC-[0-9]+)/m)||[null,f])[1];
    if(!/^timeoutMs: [1-9][0-9]*$/m.test(fm))bad.push(id);
  }

  if(n===0){console.error("NOT-EVALUATED: no GOAL-927 AC record declares a
  criterion that shells out");process.exit(3)}

  if(bad.length){console.error("GOAL-927 ACs whose criterion spawns a child but
  declare no record timeoutMs: "+bad.join(","));process.exit(1)}

  console.log(JSON.stringify({checked:n,missing:0}));'
expect: Exit 0 means every GOAL-927 AC whose criterion really spawns a child
  (node --test, or spawn/exec/fork at a call site) declares its own record
  timeoutMs; exit 1 names the ones that do not (AC-1062 today) and exit 3 means
  no such record exists, so it cannot pass vacuously.
origin: >-
  AC-1057 is achieved-but-failing on 11 consecutive rounds (timeSeries
  goal:AC-1057:verdict count=11 crossed=true, handler.state=absent) versus 7
  prior identical recommendations. Its detector's alternation `\bnode\b` matches
  every record whose criterion begins `node -e`, so it is red for any GOAL-927
  AC without timeoutMs regardless of whether it spawns: goals/AC-1059-…md
  matches neither `node --test` nor spawn/exec/fork( (a false positive), while
  goals/AC-1062-…md calls spawnSync( once (a true positive). This exact
  replacement command exits 1 naming only AC-1062. Because
  goal-driver.ts:335-342 locks an achieved AC (carrier withdrawal is the only
  reverse flip), the loop cannot repair AC-1057 in place — the corrected reading
  has to supersede it.


  2026-12-25 (gap-ac1064-timeoutms-reading-self-match): the reading is judged on
  the criterion field ONLY, and the detector literals are assembled at run time
  (this record's own criterion carries no continuous node-test token and no bare
  call-site token), because the previous form matched itself two ways — a YAML
  line fold joined the test flag back into its own criterion text, and its
  expect/origin prose spelled the literals out — so checked was >=1 by
  construction, the exit-3 arm was unreachable, and the record named itself as
  missing a deadline. Do not widen the scan back to the whole frontmatter and do
  not inline the literals: either change re-creates the self-match.
activatedAt: 2026-12-24T23:54:47.044Z
statusLog:
  - at: 2026-12-24T23:54:47.044Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-25T01:35:31.512Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
supersedes:
  - AC-1057
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-24T23:54:47.043Z
---
