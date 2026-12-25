---
id: AC-1058
title: "A supersede declaration between AC records must be mirrored on both
  records: a one-way `supersedes` whose target's `superseded-by` omits it must
  be reportable drift, not silence"
status: superseded
kind: criterion
goal: GOAL-926
criterion: |-
  node -e 'const fs=require("fs"),path=require("path"),cp=require("child_process");
  const NL=String.fromCharCode(10);
  let root;
  try{root=path.dirname(cp.execFileSync("git",["rev-parse","--path-format=absolute","--git-common-dir"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim())}
  catch(e){console.error("NOT-EVALUATED: canonical goal store root unresolvable via git rev-parse --git-common-dir: "+e.message);process.exit(3)}
  const dir=path.join(root,"goals");
  if(!fs.existsSync(dir)){console.error("NOT-EVALUATED: goal store absent at "+dir);process.exit(3)}
  const R={};let n=0;
  for(const f of fs.readdirSync(dir)){
   if(!f.endsWith(".md")||!f.startsWith("AC-"))continue;
   const t=fs.readFileSync(path.join(dir,f),"utf8");
   if(!t.startsWith("---")){console.error("NOT-EVALUATED: "+f+" has no frontmatter opening ---; its supersede declarations cannot be read");process.exit(3)}
   const e=t.indexOf(NL+"---",3);
   if(e<0){console.error("NOT-EVALUATED: "+f+" frontmatter has no closing ---; its supersede declarations cannot be read");process.exit(3)}
   const L=t.slice(3,e).split(NL);
   const val=k=>{for(const l of L){if(l.startsWith(k+":"))return l.slice(k.length+1).trim()}return null};
   const listOf=k=>{const i=L.findIndex(l=>l.startsWith(k+":"));if(i<0)return null;const v=L[i].slice(k.length+1).trim();if(v.charAt(0)==="[")return v.slice(1,-1).split(",").map(x=>x.trim()).filter(Boolean);const out=[];for(let j=i+1;j<L.length;j++){const l=L[j].trim();if(l.charAt(0)!=="-")break;out.push(l.slice(1).trim())}return out};
   const id=val("id");
   if(!id){console.error("NOT-EVALUATED: "+f+" frontmatter declares no id; its supersede declarations cannot be attributed");process.exit(3)}
   const s=listOf("supersedes")||[],b=listOf("superseded-by")||[];
   R[id]={s:s,b:b};n+=s.length+b.length;
  }
  if(n===0){console.error("NOT-EVALUATED: no AC record declares supersedes/superseded-by — the mirroring rule has no subject");process.exit(3)}
  const bad=[];
  for(const id of Object.keys(R)){
   for(const x of R[id].s){if(!R[x])bad.push(id+" supersedes "+x+": no such AC record");else if(R[x].b.indexOf(id)<0)bad.push(id+" supersedes "+x+" but "+x+".superseded-by omits "+id)}
   for(const x of R[id].b){if(!R[x])bad.push(id+" superseded-by "+x+": no such AC record");else if(R[x].s.indexOf(id)<0)bad.push(id+" superseded-by "+x+" but "+x+".supersedes omits "+id)}
  }
  if(bad.length){console.error("UNMET: "+bad.length+" one-way supersede declaration(s): "+bad.join(" | "));process.exit(1)}
  console.log(JSON.stringify({records:Object.keys(R).length,declarations:n,oneWay:0}));'
expect: Exits 0 only when every supersedes/superseded-by declaration is mirrored
  on both AC records, 1 listing each one-way pair, and 3 when the goal store or
  the declarations themselves cannot be read (a record that will not parse is
  named; a vacuous green is impossible).
origin: 'readings criteria[]: AC-1044 (achieved, verdict pass) declares
  supersedes:["AC-1042"] while AC-1042 (achieved, verdict fail) declares
  superseded-by:[]; AC-1050 declares supersedes:["AC-985"] while AC-985 declares
  superseded-by:[] — two live one-way pairs that the
  achieved-but-superseder-unmet kind structurally cannot report (it fires only
  when the superseder is NOT achieved), and the parking reading carries
  gap-ac1042-criterion-record-stale-and-supersession-unmirrored at needs-human
  as the manual workaround.'
activatedAt: 2026-12-24T20:10:01.955Z
statusLog:
  - at: 2026-12-24T20:10:01.955Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-25T03:03:19.538Z
    from: active
    to: superseded
    actor: goal-cli
    reason: ""
superseded-by:
  - AC-1063
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-24T20:10:01.955Z
---
