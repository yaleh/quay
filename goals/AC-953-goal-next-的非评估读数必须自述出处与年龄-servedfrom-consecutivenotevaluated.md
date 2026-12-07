---
id: AC-953
title: "`goal next` 的非评估读数必须自述出处与年龄（servedFrom +
  consecutiveNotEvaluated），使「本轮没算出来」不再与「几小时前就没算出来」同形"
status: achieved
kind: criterion
goal: GOAL-914
criterion: "node -e 'const
  fs=require(\"fs\"),os=require(\"os\"),path=require(\"path\"),cp=require(\"chi\
  ld_process\");const d=fs.mkdtempSync(path.join(os.tmpdir(),\"gn-\"));const
  p=path.join(d,\"r.jsonl\");fs.writeFileSync(p,JSON.stringify({round:5,ts:new
  Date(Date.now()-3600e3).toISOString(),run_id:\"probe\",facts:[{name:\"goal-ne\
  xt\",value:{evaluated:false},state:\"not-evaluated\",reason:\"goal-list-unrea\
  dable\"}]})+\"\\n\");const
  r=cp.spawnSync(\"node\",[\"--experimental-strip-types\",\"packages/quay/bin/q\
  uay.ts\",\"goal\",\"next\",\"--root\",\".\",\"--json\",\"--round-log\",p],{en\
  coding:\"utf8\"});if(r.status!==3){console.error(\"expected exit 3 for a
  not-evaluated projection, got \"+r.status+\": \"+r.stdout);process.exit(1)}let
  j;try{j=JSON.parse(r.stdout)}catch(e){console.error(\"not-evaluated path did
  not print JSON: \"+r.stdout);process.exit(1)}const
  s=j.servedFrom||{};if(j.evaluated!==false||typeof
  s.round!==\"number\"||!Number.isFinite(Date.parse(s.ts))||typeof
  s.ageMs!==\"number\"||s.ageMs<0||typeof
  j.consecutiveNotEvaluated!==\"number\"||j.consecutiveNotEvaluated<1){console.\
  error(\"not-evaluated projection is not self-describing:
  \"+r.stdout);process.exit(1)}console.log(JSON.stringify({round:s.round,ageMs:\
  s.ageMs,consecutiveNotEvaluated:j.consecutiveNotEvaluated}))'"
expect: Running `goal next --json` against a round whose `goal-next` fact is
  `evaluated:false` still exits 3 but prints JSON carrying `servedFrom.round` /
  `servedFrom.ts` / `servedFrom.ageMs` and `consecutiveNotEvaluated`, so a
  reader can tell a fresh non-evaluation from a projection frozen for hours.
origin: "This round's `criteria[AC-935].reason` is `round 5 carries goal-next as
  not-evaluated: … cause=goal-list-unreadable` — a round number with no
  timestamp, built at `packages/quay/src/cli/goal.ts:401`/`:412` from
  `rec.round` only; `criteria[AC-950].reason` says the newest completed round is
  round 9 and is `failed`; and every `timeSeries` signal is `evaluated:false`
  with `skippedAbortedRounds:100`, so the cross-round layer is dark and NO
  reading in this round's input yields the projection's age. The quantity exists
  at the source (`rec.ts` is in hand at the reader) but is dropped before it
  reaches the judgment — hard rule 4c."
activatedAt: 2026-12-07T03:32:07.308Z
statusLog:
  - at: 2026-12-07T03:32:07.308Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-07T06:39:38.413Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-07T03:32:07.308Z
---
