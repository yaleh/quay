---
id: AC-1131
title: A driver-published round record must carry the identity and staleness of
  the driver code that produced it, so a round judged by pre-edit code is
  distinguishable from a current one
status: active
kind: criterion
goal: GOAL-920
criterion: "node -e 'const fs=require(\"fs\");const
  P=\".quay/meta-driver-round.jsonl\";let
  raw;try{raw=fs.readFileSync(P,\"utf8\")}catch(e){console.error(\"NOT-EVALUATE\
  D: round carrier unreadable: \"+e.message);process.exit(3)}const
  L=raw.trim().split(\"\\n\").filter(Boolean);if(L.length===0){console.error(\"\
  NOT-EVALUATED: no round recorded\");process.exit(3)}let
  last;try{last=JSON.parse(L[L.length-1])}catch(e){console.error(\"NOT-EVALUATE\
  D: latest round unparseable: \"+e.message);process.exit(3)}const
  b=last.producerBinding;const bad=[];if(!b||typeof
  b!==\"object\"||Array.isArray(b))bad.push(\"the latest round record carries no
  producerBinding, so a round judged by driver code older than the on-disk
  script cannot be told apart from one judged by current code\");else{if(typeof
  b.producerSha!==\"string\"||!/^[0-9a-f]{40}$/.test(b.producerSha))bad.push(\"\
  producerBinding.producerSha=\"+JSON.stringify(b.producerSha)+\" is not a
  source identity\");if(typeof
  b.scriptStale!==\"boolean\")bad.push(\"producerBinding.scriptStale=\"+JSON.st\
  ringify(b.scriptStale)+\" (a three-state must resolve per round, never be
  omitted)\");if(b.scriptStale===true&&typeof
  b.staleScript!==\"string\")bad.push(\"producerBinding.scriptStale is true but
  names no staleScript, so a reader cannot tell which file
  moved\")}if(bad.length){console.error(\"UNMET: \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify(b))'"
expect: The latest driver round record names the producing code (producerSha)
  and resolves that process's script staleness to a boolean, naming the stale
  script when true — so any consumer can tell whether a round's verdicts were
  produced by code that predates the tree.
origin: 'This round every one of the six registered drivers reports
  scriptStale=true (readings.drivers: promotion/worker/outer/quality/meta/goal)
  with scriptStaleProcessStartedAt 2027-01-02T08:47:55Z, and nothing durable
  records it: `tail -1 .quay/meta-driver-round.jsonl` has keys
  round,run_id,pid,ts,halted,facts,stopped_mid_round,skipped_routines,... with
  no producer field, and `.quay/meta-driver-state.json` holds only
  {digest:"7ecf58be3b0e6dc6",lastJudgedAt} — the readable `drv:<kind>:...:stale`
  tokens are hashed away (meta-driver.ts:2577 builds them, 5647 persists only
  the digest). GOAL-920 already binds three other carriers to their producer
  (AC-1002, AC-1012, AC-1049); this is the same rule for the carrier that
  decides whether anything else is current.'
activatedAt: 2027-01-02T21:23:39.416Z
statusLog:
  - at: 2027-01-02T21:23:39.416Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-02T21:23:39.415Z
---
