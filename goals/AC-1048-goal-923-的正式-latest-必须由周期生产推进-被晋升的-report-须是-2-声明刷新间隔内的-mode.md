---
id: AC-1048
title: GOAL-923 的正式 latest 必须由周期生产推进：被晋升的 report 须是 2× 声明刷新间隔内的 model-sourced
  run 且携带 provenance.transport，冻结的 latest 不得与「新鲜」同形
status: achieved
kind: criterion
goal: GOAL-923
criterion: "node -e 'const fs=require(\"fs\"),path=require(\"path\");const
  rd=p=>{try{return JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){return
  null}};const bad=[];const
  L=rd(\".quay/reports/latest.json\");if(!L||L.schema!==\"quay-report-latest/v1\
  \"||typeof
  L.runId!==\"string\"||L.runId===\"\"){console.error(\"NOT-EVALUATED: no
  readable formal latest pointer at
  .quay/reports/latest.json\");process.exit(3)}const
  rc=rd(\".quay/report-goal-920.json\");const
  iv=rc&&Number.isFinite(rc.refreshIntervalMinutes)&&rc.refreshIntervalMinutes>\
  0?rc.refreshIntervalMinutes:null;if(iv===null){console.error(\"NOT-EVALUATED:
  the report carrier declares no refreshIntervalMinutes, so staleness has no
  yardstick\");process.exit(3)}const
  rp=path.join(\".quay\",\"reports\",\"runs\",L.runId,\"run.json\");const
  R=rd(rp);if(!R){console.error(\"NOT-EVALUATED: latest names run \"+L.runId+\"
  with no readable manifest\");process.exit(3)}let
  st=null;try{st=fs.statSync(rp)}catch(e){st=null}if(!st){console.error(\"NOT-E\
  VALUATED: cannot stat the latest run
  manifest\");process.exit(3)}if(R.phase!==\"succeeded\")bad.push(\"latest run
  phase=\"+JSON.stringify(R.phase));if(((R.synthesis||{}).source)!==\"model\")b\
  ad.push(\"latest run
  synthesis.source=\"+JSON.stringify((R.synthesis||{}).source)+\" — the promoted
  report was not produced by Claude map/reduce\");const
  p=R.provenance;if(!p||typeof p!==\"object\")bad.push(\"latest run carries no
  provenance block, so its serving identity is invisible\");else if(typeof
  p.transport!==\"string\"||p.transport.trim()===\"\")bad.push(\"latest run
  provenance.transport is missing\");const
  ageMin=(Date.now()-st.mtimeMs)/60000;if(!(ageMin<=iv*2))bad.push(\"the
  promoted latest has not advanced for \"+ageMin.toFixed(0)+\"min, beyond 2x the
  declared \"+iv+\"min interval — a summary carrier can stay fresh while the
  formally promoted report stays frozen\");if(bad.length){console.error(\"UNMET:
  \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({runId:L.runId,transport:p.tr\
  ansport,ageMinutes:+ageMin.toFixed(1),intervalMinutes:iv}))'"
expect: A passing run means the formally promoted latest is a succeeded
  model-sourced report whose serving identity (provenance.transport) is recorded
  and whose manifest was advanced within 2× the producer's own declared refresh
  interval — i.e. the promoted plane is running, not merely summarized.
origin: "divergences AC-1045 and AC-1046 both read `not-evaluated (cause:
  declared)` naming the SAME newest model-sourced run
  `rep-20261221T150526Z-9937f0` as predating the provenance block (timeSeries:
  AC-1045 verdict unchanged 76 rounds, AC-1046 37 rounds at not-evaluated),
  while AC-991 keeps passing on the SEPARATE `.quay/report-goal-920.json`
  freshness. So the summary carrier can read green while the formally promoted
  latest has not advanced since 2026-12-21T15:05Z. No existing AC requires the
  promoted latest to be recent — AC-1004 checks its content, AC-991 checks a
  different carrier, AC-1045/1046 only check whatever run exists — which is
  exactly the hole this criterion closes."
activatedAt: 2026-12-23T12:08:22.488Z
statusLog:
  - at: 2026-12-23T12:08:22.488Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-23T16:22:11.397Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-23T12:08:22.487Z
---
