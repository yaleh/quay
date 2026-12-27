---
id: AC-1068
title: GOAL-927 的「真实 build 只作为单独产物步骤、测试消费预构建产物、不嵌套
  build」必须由一条活在真实载体上的三态判据承接——独立步骤、消费方零 build 调用、产物身份对账且不陈旧
status: achieved
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  cp=require(\"child_process\"),fs=require(\"fs\"),path=require(\"path\"),crypt\
  o=require(\"crypto\"); function
  die(code,msg){console.error(msg);process.exit(code)} const
  ACCEPT=process.cwd(); function git(args){const
  r=cp.spawnSync(\"git\",args,{cwd:ACCEPT,encoding:\"utf8\",maxBuffer:67108864}\
  );return r.status===0?String(r.stdout).trim():null} const
  WTS=git([\"worktree\",\"list\",\"--porcelain\"]); if(WTS===null)
  die(3,\"NOT-EVALUATED: git worktree list is unreadable in \"+ACCEPT); const
  MAIN=(WTS.match(/^worktree (.+)$/m)||[])[1]; if(!MAIN) die(3,\"NOT-EVALUATED:
  no worktree entry to locate the authoritative store\"); let gfile=null;
  try{for(const f of fs.readdirSync(path.join(MAIN,\"goals\")))
  if(/^GOAL-927-.*\\.md$/.test(f)) gfile=path.join(MAIN,\"goals\",f)}catch(e){}
  if(!gfile) die(3,\"NOT-EVALUATED: the authoritative GOAL-927 record is
  unreadable under \"+path.join(MAIN,\"goals\")); const
  gbody=fs.readFileSync(gfile,\"utf8\"); const clause=gbody.split(\"##
  退出条件\").slice(1).join(\"\\n\"); if(!/不嵌套 build/.test(clause))
  die(3,\"NOT-EVALUATED: the GOAL-927 exit conditions carry no build-separation
  clause any more\"); const
  CARRIERS={producer:\"scripts/analysis/goal927-shipped-flow.mjs\",meter:\"scri\
  pts/analysis/goal927-branch-model-acceptance.mjs\",test:\"plugin/test/goal927\
  -shipped-branch-model.test.mjs\",prebuilt:\"plugin/vendor/quay/dist/quay.js\"\
  ,evidence:\"docs/evidence/goal927/shipped-entry.json\"}; for(const k of
  [\"producer\",\"meter\",\"test\"])
  if(!fs.existsSync(path.join(ACCEPT,CARRIERS[k]))) die(3,\"NOT-EVALUATED:
  carrier absent from the root it is judged in: \"+CARRIERS[k]); const
  Q2=String.fromCharCode(34),Q1=String.fromCharCode(39),BQ=String.fromCharCode(\
  96); function strip(src){let out=\"\",i=0,inq=null,esc=false;
  while(i<src.length){const c=src[i],n=src[i+1]; if(inq){out+=c;
  if(esc)esc=false; else if(c===\"\\\\\")esc=true; else if(c===inq)inq=null;
  i++; continue} if(c===Q2||c===Q1||c===BQ){inq=c;out+=c;i++;continue}
  if(c===\"/\"&&n===\"/\"){while(i<src.length&&src[i]!==\"\\n\")i++;continue}
  if(c===\"/\"&&n===\"*\"){i+=2;while(i<src.length&&!(src[i]===\"*\"&&src[i+1]=\
  ==\"/\"))i++;i+=2;continue} out+=c;i++} return out} const
  BUILD=/(?:build-dist\\.(?:sh|mjs)|package\\.sh|sync-vendor\\.sh)/; const
  problems=[]; function bodyOf(src,fn){const a=src.indexOf(\"function
  \"+fn+\"(\");if(a<0)return null;const b=src.indexOf(\"\\nfunction
  \",a+1);return src.slice(a,b<0?src.length:b)} const
  pro=strip(fs.readFileSync(path.join(ACCEPT,CARRIERS.producer),\"utf8\"));
  const proBody=bodyOf(pro,\"stageBuild\");
  if(proBody===null)problems.push(\"the producer has no stageBuild function, so
  no separate artifact-producing step exists\"); const
  proLines=pro.split(\"\\n\").filter(l=>BUILD.test(l)); const
  proOutside=proBody===null?proLines:proLines.filter(l=>!proBody.includes(l));
  if(proOutside.length>0)problems.push(\"the producer spawns build scripts
  outside its build stage: \"+proOutside.map(l=>l.trim()).join(\" | \"));
  for(const k of [\"meter\",\"test\"]){ const
  src=strip(fs.readFileSync(path.join(ACCEPT,CARRIERS[k]),\"utf8\")); const
  hits=src.split(\"\\n\").filter(l=>BUILD.test(l));
  if(hits.length>0)problems.push(CARRIERS[k]+\" spawns a build
  (\"+hits.length+\" call line(s)): \"+hits.map(l=>l.trim()).join(\" | \"))}
  const pre=path.join(ACCEPT,CARRIERS.prebuilt),
  evi=path.join(ACCEPT,CARRIERS.evidence); for(const [k,p] of
  [[\"prebuilt\",pre],[\"evidence\",evi]]){ if(!fs.existsSync(p))
  die(3,\"NOT-EVALUATED: the artifact this clause is about does not exist in
  this root: \"+CARRIERS[k]+\" (\"+p+\")\")} const
  sha=(p)=>crypto.createHash(\"sha256\").update(fs.readFileSync(p)).digest(\"hex\
  \"); const preSha=sha(pre); let eviRaw;
  try{eviRaw=JSON.parse(fs.readFileSync(evi,\"utf8\"))}catch(e){die(3,\"NOT-EVA\
  LUATED: the shipped-entry carrier is unreadable or not JSON:
  \"+String(e.message))} const nn=eviRaw.noNestedBuild||{}; for(const f of
  [\"rebuiltByBuildStage\",\"unchangedAfterBuild\",\"mtimeUnchangedAfterBuild\"\
  ])
  if(nn[f]!==true)problems.push(\"noNestedBuild.\"+f+\"=\"+JSON.stringify(nn[f]\
  )+\" (the carrier does not read true)\"); const
  buildSha=eviRaw&&eviRaw.identity&&eviRaw.identity.build&&eviRaw.identity.buil\
  d.core&&eviRaw.identity.build.core.sha256; if(!buildSha)
  die(3,\"NOT-EVALUATED: the carrier records no build identity
  (identity.build.core.sha256)\"); if(buildSha!==preSha)problems.push(\"the
  prebuilt this root holds (\"+preSha.slice(0,12)+\") is not the artifact the
  recorded build produced (\"+String(buildSha).slice(0,12)+\")\"); const
  paths=[\"scripts/analysis/goal927-shipped-flow.mjs\",\"scripts/analysis/goal9\
  27-branch-model-acceptance.mjs\",\"plugin/test/goal927-shipped-branch-model.t\
  est.mjs\"]; const
  impl=git([\"log\",\"-1\",\"--format=%cI\",\"--\"].concat(paths));
  if(impl===null) die(3,\"NOT-EVALUATED: git log is unreadable for the
  implementation paths\"); const
  gen=Date.parse(String(eviRaw.generatedAt||\"\")); if(!Number.isFinite(gen))
  die(3,\"NOT-EVALUATED: the carrier has no readable generatedAt\"); const
  implMs=Date.parse(impl); if(!Number.isFinite(implMs)) die(3,\"NOT-EVALUATED:
  the newest implementation commit time is unreadable\");
  if(gen<implMs)problems.push(\"the build evidence (\"+new
  Date(gen).toISOString()+\") predates the newest commit touching the acceptance
  carriers (\"+impl+\") — a stale-run reading\");
  if(problems.length){console.error(\"UNMET: \"+problems.length+\"
  build-separation requirement(s) violated: \"+problems.join(\" ;
  \"));process.exit(1)}
  console.log(JSON.stringify({acceptRoot:ACCEPT,mainRoot:MAIN,separateBuildStep\
  :{producerSites:proLines.length,outsideStageBuild:0},consumersSpawnNoBuild:[\
  \"meter\",\"test\"],prebuilt:{path:CARRIERS.prebuilt,sha256:preSha.slice(0,12\
  )},noNestedBuild:nn,evidenceGeneratedAt:new
  Date(gen).toISOString(),newestImplementationCommit:impl}))'"
expect: Exit 0 only when, in the root the arms run in, every build-script call
  site lives inside the producer's own build stage, neither the meter nor the
  shipped test carries a build call site (judged by call position after comment
  stripping, never by the word "build"), the prebuilt bundle on hand is
  byte-identical to the artifact the recorded build produced, the carrier reads
  noNestedBuild {rebuiltByBuildStage, unchangedAfterBuild,
  mtimeUnchangedAfterBuild} all true, and the build evidence was generated after
  the newest commit touching those carriers. Exit 1 names each violated
  requirement (a consumer that builds, a build outside the separate step, a
  rebuild after the build, a prebuilt that is not that build, a stale run). Exit
  3 = not-evaluated whenever the carriers, the prebuilt, the evidence or git are
  unreadable — a missing build artifact can never be recorded as a branch-model
  violation and never as a pass.
origin: GOAL-927 退出条件第四句「真实 build 只作为单独产物步骤，测试消费预构建产物、不嵌套 build」在在域 AC
  集合（AC-1059/AC-1062/AC-1064，全部只谈计量器的计时与退出码卫生）里无任何判据承接；唯一在文本上认领它的 AC-1056 是
  draft（在域外）、在激活根被判 criterion-capability-unevaluable、且它自己的 --arm shipped 判据不含任何
  build 分离读数。仅有的 noNestedBuild 读数来自 producer-era 冻结载体，由一条不在主检出上的测试断言（:151 自标 "a
  producer-era reading"）。实读今日状态：主检出 plugin/vendor/quay/dist/quay.js sha
  85b13524… 与载体记录 identity.build.core.sha256 b5f99b98401e… 不同，且落后 goal 分支 117
  个提交 —— 退出条件禁止的陈旧/不匹配，无人读。
activatedAt: 2026-12-26T07:06:27.794Z
statusLog:
  - at: 2026-12-26T07:06:27.794Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-26T10:55:37.452Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T07:06:27.794Z
timeoutMs: 15000
---
