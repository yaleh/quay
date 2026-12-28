---
id: AC-1097
title: 判据总体的读取不得依赖原始 frontmatter 文本：被 YAML 行折叠拆开的内部 timeout
  声明仍必须进入预算判定总体，否则判定器对自己的主体保持绿
status: active
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  fs=require(\"fs\"),os=require(\"os\"),path=require(\"path\"),cp=require(\"chi\
  ld_process\");const
  s=cp.spawnSync(process.execPath,[\"--no-warnings\",\"--experimental-strip-typ\
  es\",\"packages/quay/bin/quay.ts\",\"goal\",\"show\",\"AC-1074\",\"--json\",\
  \"--root\",process.cwd()],{encoding:\"utf8\",maxBuffer:67108864});let
  crit=null;try{crit=JSON.parse(s.stdout).criterion}catch(e){}if(typeof
  crit!==\"string\"||crit.trim()===\"\"){console.error(\"NOT-EVALUATED: AC-1074
  criterion unreadable from the store\");process.exit(3)}const
  root=fs.mkdtempSync(path.join(os.tmpdir(),\"ac-fold-pop-\"));let
  code=0,msg=\"\";try{fs.cpSync(\"goals\",path.join(root,\"goals\"),{recursive:\
  true});cp.execFileSync(\"git\",[\"init\",\"-q\"],{cwd:root,stdio:[\"ignore\",\
  \"ignore\",\"ignore\"]});const
  r=cp.spawnSync(process.execPath,[\"--no-warnings\",\"-e\",crit],{cwd:root,enc\
  oding:\"utf8\",maxBuffer:67108864});const
  err=String(r.stderr||\"\");if(r.status===3){code=3;msg=\"NOT-EVALUATED: the
  detector could not read its input in the git-backed copy:
  \"+err.slice(0,300)}else if(r.status===0){code=1;msg=\"UNMET: the budget
  detector reports pass on a copy of the real store, so its population silently
  excludes the record whose internal timeout is split by YAML line folding
  (goals/AC-1096-*.md:22 carries an inner 180000ms spawn while the record
  declares no timeoutMs, and the gate kills it at the default bound): a raw-text
  token match is not a measurement of the population\"}else
  if(err.indexOf(\"AC-1096\")<0){code=1;msg=\"UNMET: the detector failed but did
  not name AC-1096, so the folded record is still outside the population it
  judges:
  \"+err.slice(0,300)}else{msg=JSON.stringify({detectorCaughtFoldedRecord:true,\
  exit:r.status})}}finally{fs.rmSync(root,{recursive:true,force:true})}if(code=\
  ==0){console.log(msg)}else{console.error(msg);process.exit(code)}'"
expect: Accepted only when running AC-1074's own criterion against a git-backed
  copy of the real goals/ store exits non-zero AND names AC-1096 — i.e. the
  population is derived from the parsed criterion, not from tokens that survive
  raw line layout; a green run today would prove the reader was repaired.
origin: "readings.criteria: AC-1074 verdict `pass` (status achieved) while
  AC-1096 verdict `not-evaluated` with cause `spawn` ('spawn timeout after
  75000ms (SIGKILL)'), and AC-1087 this round fails with 'AC-1096 was killed at
  the gate bound … and declares no timeoutMs'. The raw record
  goals/AC-1096-no-goal-931-ac-recorded-achieved-may-be-refuted-by-its-own-c.md\
  :22 shows the token split by YAML line folding (`…,timeou\\` newline
  `t:180000}`), so AC-1074's raw-frontmatter regex cannot see it; AC-1074's OWN
  budget is folded the same way, which is why the instrument still reports pass
  on the very pathology it exists to catch (hard rule 3b, fail-open)."
activatedAt: 2026-12-28T22:34:49.034Z
statusLog:
  - at: 2026-12-28T22:34:49.034Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
supersedes:
  - AC-1074
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T22:34:49.034Z
---
