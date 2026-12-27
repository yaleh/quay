---
id: AC-1073
title: A shell-unparseable ACTIVE criterion must be recorded by the goal gate as
  non-definitive, and the guard must read the canonical store — today AC-1071
  reads pass while AC-1069 is scored fail on a shell syntax error
status: achieved
kind: criterion
goal: GOAL-926
criterion: "node -e 'const
  fs=require(\"fs\"),path=require(\"path\"),cp=require(\"child_process\");const
  NL=String.fromCharCode(10);let
  base;try{base=path.dirname(cp.execFileSync(\"git\",[\"rev-parse\",\"--path-fo\
  rmat=absolute\",\"--git-common-dir\"],{encoding:\"utf8\",stdio:[\"ignore\",\"\
  pipe\",\"ignore\"]}).trim())}catch(e){console.error(\"NOT-EVALUATED: canonical
  root unresolvable via git rev-parse --git-common-dir:
  \"+e.message);process.exit(3)}const gdir=path.join(base,\"goals\");let
  files;try{files=fs.readdirSync(gdir)}catch(e){console.error(\"NOT-EVALUATED:
  canonical goals/ unreadable at \"+gdir+\": \"+e.message);process.exit(3)}const
  field=(t,k)=>{const m=new RegExp(\"^\"+k+\":[
  \\\\t]*(.*)$\",\"m\").exec(t);return m?m[1].trim():null};const
  ids=[];for(const f of files){if(!/^AC-.*[.]md$/.test(f))continue;let
  t;try{t=fs.readFileSync(path.join(gdir,f),\"utf8\")}catch(e){console.error(\"\
  NOT-EVALUATED: canonical AC record unreadable:
  \"+f);process.exit(3)}if(field(t,\"status\")!==\"active\")continue;ids.push(f\
  ield(t,\"id\")||f)}if(ids.length===0){console.error(\"NOT-EVALUATED: the
  canonical store holds no active AC, so this rule has no
  subject\");process.exit(3)}const
  q=path.join(base,\"packages/quay/bin/quay.ts\");if(!fs.existsSync(q)){console\
  .error(\"NOT-EVALUATED: goal-show entry absent from the canonical checkout:
  \"+q);process.exit(3)}const
  ledgers=[path.join(base,\".quay\",\"gate-events.jsonl\"),path.join(process.cw\
  d(),\".quay\",\"gate-events.jsonl\")].filter((v,i,a)=>a.indexOf(v)===i);let
  rows=null,ledger=null;for(const p of ledgers){let txt=null;try{const
  fd=fs.openSync(p,\"r\");const st=fs.fstatSync(fd);const
  len=Math.min(st.size,8*1024*1024);const
  buf=Buffer.alloc(len);fs.readSync(fd,buf,0,len,st.size-len);fs.closeSync(fd);\
  txt=buf.toString(\"utf8\")}catch(e){txt=null}if(txt===null)continue;const
  got=[];for(const l of txt.split(NL)){if(l.indexOf(\"gate\")<0)continue;let
  r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate!==\"goal\")continue;got.pus\
  h(r)}if(got.length){rows=got;ledger=p;break}}if(rows===null){console.error(\"\
  NOT-EVALUATED: no goal-gate events readable under \"+ledgers.join(\" |
  \"));process.exit(3)}const latest={};for(const r of rows){if(typeof
  r.item_id!==\"string\")continue;const
  cur=latest[r.item_id];if(!cur||String(r.timestamp)>String(cur.timestamp))late\
  st[r.item_id]=r}const bad=[];let unparseable=0;for(const id of ids){const
  r=cp.spawnSync(process.execPath,[\"--no-warnings\",\"--experimental-strip-typ\
  es\",q,\"goal\",\"show\",id,\"--json\",\"--root\",base],{encoding:\"utf8\",st\
  dio:[\"ignore\",\"pipe\",\"ignore\"],timeout:30000});let
  c=null;if(r.status===0){try{c=JSON.parse(r.stdout).criterion}catch(e){c=null}\
  }if(typeof c!==\"string\"||c.trim()===\"\"){console.error(\"NOT-EVALUATED:
  criterion of active AC \"+id+\" unreadable from the canonical
  store\");process.exit(3)}if(cp.spawnSync(\"sh\",[\"-n\",\"-c\",c],{encoding:\
  \"utf8\",stdio:[\"ignore\",\"pipe\",\"ignore\"]}).status===0)continue;unparse\
  able++;const ev=latest[id];if(!ev){bad.push(id+\" is not shell-parseable and
  no goal-gate event names it\");continue}const
  v=String(ev.verdict);if(v===\"pass\"||v===\"fail\")bad.push(id+\" is not
  shell-parseable yet the gate recorded verdict=\"+v+\" at
  \"+String(ev.timestamp))}if(bad.length){console.error(\"UNMET:
  \"+bad.length+\" shell-unparseable active AC criterion(s) were scored as
  definitive results (an unrunnable criterion is not a violated requirement):
  \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({ledger:ledger,activeAcs:ids.\
  length,unparseable:unparseable,scoredDefinitively:0}))'"
expect: exit 0 means every ACTIVE AC in the canonical store whose criterion the
  shell cannot parse was recorded by the goal gate with a non-definitive verdict
  (so an unrunnable criterion can never be a violated requirement), and exit 1
  names each one that was scored pass/fail — today that is AC-1069, whose
  raw-JavaScript criterion exits 2 under /bin/sh and was recorded fail.
origin: "Same-round readings: AC-1071 (goal GOAL-926, status achieved) verdict
  pass — its title forbids scoring a shell-unparseable criterion as a violated
  requirement; AC-1069 (status active, goal GOAL-927) kind active-but-failing
  with verdict fail and reason verbatim `/bin/sh: 1: Syntax error: \"(\"
  unexpected`, i.e. the criterion never executed. AC-1071's criterion only
  shell-parses each ACTIVE AC text as `goals/` holds it in its own execution
  root, so it cannot see a record that lives only in the canonical store and it
  never reads the gate verdict; that is why the objective can be unmet while its
  guard is green. Declaring the relation here does NOT retire AC-1071 — that
  stays a human decision."
activatedAt: 2026-12-26T17:51:14.368Z
statusLog:
  - at: 2026-12-26T17:51:14.368Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-26T22:59:32.049Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
supersedes:
  - AC-1071
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T17:51:14.368Z
---
