---
id: AC-1062
title: GOAL-927 的验收计量器必须以本仓库的退出码词汇表达「无法评估」：臂打印 NOT-EVALUATED 时须 exit
  3，否则该臂会被判据记成一条被违反的需求
status: achieved
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  cp=require(\"child_process\"),fs=require(\"fs\");const
  A=\"scripts/analysis/goal927-branch-model-acceptance.mjs\";if(!fs.existsSync(\
  A)){console.error(\"NOT-EVALUATED: the meter is absent from this tree:
  \"+A);process.exit(3)}const
  r=cp.spawnSync(process.execPath,[A,\"--arm\",\"shipped\"],{encoding:\"utf8\",\
  maxBuffer:67108864});if(r.error){console.error(\"NOT-EVALUATED: the arm could
  not be spawned:
  \"+r.error.message);process.exit(3)}if(r.status===null){console.error(\"NOT-E\
  VALUATED: the arm did not run (killed or unsignalled)\");process.exit(3)}const
  out=String(r.stdout||\"\")+String(r.stderr||\"\");const
  counts=[...out.matchAll(/([0-9]+)[
  \\\\t]+not-evaluated/g)].map(x=>Number(x[1]));const
  ne=counts.length?Math.max(...counts):0;if(ne>0&&r.status!==3){console.error(\
  \"UNMET: the shipped arm judged \"+ne+\" arm(s) not-evaluated but exited
  \"+r.status+\" — the goal gate resolves only exit 3 as not-evaluated, so an
  unmeasurable arm is recorded as a violated
  requirement\");process.exit(1)}if(ne===0&&r.status===3){console.error(\"UNMET:
  the shipped arm exited 3 (not-evaluated) although it reports 0 not-evaluated
  arms, so exit 3 no longer means what the gate reads it
  as\");process.exit(1)}console.log(JSON.stringify({arm:\"shipped\",exit:r.stat\
  us,notEvaluatedArms:ne}))'"
expect: When any shipped-entry arm cannot be judged, the meter exits 3 and the
  AC record reads not-evaluated; exit 0/1 is reserved for fully evaluated runs —
  so a missing prebuilt dist can never be recorded as a branch-model violation.
origin: "`criteria` AC-1056 (goal GOAL-927) verdict `fail`, reason: 'acceptance
  failed (exit 2) … shipped: NOT-EVALUATED (0/3 pass, 0 fail, 3 not-evaluated,
  19 ms)'; `timeSeries` goal:AC-1056:verdict is unchanged `fail` with count 19
  and crossed=true — i.e. an arm that its own output calls unevaluable has been
  recorded as a failing requirement for 19 consecutive rounds because the meter
  declares '2 = not-evaluated' while the gate resolves only exit 3 that way."
activatedAt: 2026-12-24T21:45:57.362Z
statusLog:
  - at: 2026-12-24T21:45:57.362Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-25T01:18:07.274Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-24T21:45:57.362Z
timeoutMs: 90000
---
