---
id: AC-972
title: GOAL-918 的主指标载体必须由【机制】周期产出：`loop.routines` 中有一条其 trigger/spec 真正指向
  plugin/scripts/throughput-ab.ts，而不是靠人手动跑“按需”脚本
status: active
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  t=fs.readFileSync('.quay/config.yml','utf8');const
  lines=t.split(String.fromCharCode(10));let cur=null;const blocks=[];for(const
  l of lines){const
  m=l.match(/^\\s*-\\s+name:\\s*([A-Za-z0-9._-]+)\\s*$/);if(m){cur={name:m[1],f\
  ields:{}};blocks.push(cur);continue}if(!cur)continue;const
  f=l.match(/^\\s*(trigger|probe|dispatch):\\s*(.+?)\\s*$/);if(f)cur.fields[f[1\
  ]]=f[2]}const
  b=blocks.find(x=>/throughput/i.test(x.name)||/throughput/i.test(JSON.stringif\
  y(x.fields)));if(!b){console.error('no throughput producer routine declared
  under
  loop.routines');process.exit(1)}if(!b.fields.trigger){console.error('routine
  '+b.name+' has no trigger');process.exit(1)}let
  src=b.fields.dispatch||null;if(b.fields.probe){const
  p='plugin/probes/'+b.fields.probe+'.md';if(!fs.existsSync(p)){console.error('\
  probe spec missing:
  '+p);process.exit(1)}src=fs.readFileSync(p,'utf8')}if(!src||!/throughput-ab\\\
  .ts/.test(src)){console.error('routine '+b.name+' does not resolve to a
  producer naming
  plugin/scripts/throughput-ab.ts');process.exit(1)}console.log(JSON.stringify(\
  {name:b.name,trigger:b.fields.trigger}))\""
expect: A declared loop routine exists, carries a trigger, and its probe spec
  (or dispatch) names plugin/scripts/throughput-ab.ts — i.e. GOAL-918's
  main-metric carrier is refreshed by the routine track instead of by a hand-run
  on-demand script.
origin: "criteria: AC-971's criterion voids the main-metric reading when
  `.quay/throughput-ab.json`'s candidate.windowEnd is >24h old (verdict `pass`,
  timeSeries `goal:AC-971:verdict` unchanged for 3 rounds) — a 24h time bomb
  with no refresher. Code/wiring check this round:
  `plugin/scripts/capability-catalog-declarations.json:946` declares
  `\"throughput-ab.ts\": \"按需\"` (on demand), `.quay/config.yml` `loop.routines`
  declares exactly six routines (self-validation, architecture-analysis,
  history-mining, browser-explorer, semantic-dedup-scan, freshness-refresh) none
  of which produces the A/B carrier, `plugin/freshness-producers.json` contains
  no throughput entry, and no file outside `plugin/scripts/throughput-ab.ts`,
  its test and the catalog mentions `throughput-ab` at all — so AC-968/970/971
  rest on a carrier only a person can refresh. NOT a duplicate of AC-971: AC-971
  is the DETECTOR of staleness (it already fails correctly); this AC requires
  the PRODUCER, which is the half that is missing. Its natural implementation is
  also the missing `goal_ac: AC-971` carrier task, which is what AC-967's
  failing criterion is asking for."
activatedAt: 2026-12-12T09:01:48.083Z
statusLog:
  - at: 2026-12-12T09:01:48.083Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-12T09:01:48.082Z
---
