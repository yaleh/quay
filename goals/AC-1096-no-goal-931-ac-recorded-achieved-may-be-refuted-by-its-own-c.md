---
id: AC-1096
title: "No GOAL-931 AC recorded `achieved` may be refuted by its own criterion:
  every achieved AC's criterion must exit 0 on the current store, or the record
  must be re-opened/re-scoped"
status: achieved
kind: criterion
goal: GOAL-931
criterion: |-
  node -e 'const cp=require("child_process");
  const NL=String.fromCharCode(10);
  // ── SELF-EXCLUSION: the census must not contain the record it is judging ─────────────
  // AC-1096 is itself an `achieved` GOAL-931 AC, so before this exclusion the census ran
  // its own criterion and recursed until the gate SIGKILLed it (75000ms) — an achieved
  // record that could never return a verdict. SELF is this record; MARK self-identifies a
  // census record, so a COPY of this criterion placed on another record also excludes
  // itself instead of re-introducing the loop (an id-hardcoded exclusion would not survive
  // the copy). Several independent GOAL-931 censuses are therefore finite by construction.
  const SELF="AC-1096";
  const MARK="ACHIEVEDINVARIANTSELF";
  const GOALID="GOAL-931";
  // ── WALL BUDGET: the census REPORTS, it is never killed ───────────────────────────────
  // 38000ms total / 15000ms per child: strictly below the 45000ms bound that certifies this
  // record (so re-running that certification still sees a verdict, never a kill), and
  // strictly below the declared timeoutMs (120000) the gate kills at. A slow child therefore
  // becomes a NAMED NOT-EVALUATED instead of a SIGKILL whose result could be passed off as
  // "this is false".
  const BUDGET=38000;
  const PERCHILD=15000;
  const end=Date.now()+BUDGET;
  const root=process.cwd();
  const die=(m)=>{console.error(m);process.exit(3)};
  const first=(s)=>String(s||"").trim().split(NL)[0].slice(0,200);
  // Population and criterion texts come from the STORE READER (`goal list --json`), never
  // from a frontmatter regex re-implemented here: a second YAML reader already mis-judged
  // multi-line criteria once and refuted records it could not parse.
  const s=cp.spawnSync(process.execPath,["--no-warnings","--experimental-strip-types","packages/quay/bin/quay.ts","goal","list","--json","--store","--root",root],{cwd:root,encoding:"utf8",maxBuffer:67108864,timeout:20000,killSignal:"SIGKILL"});
  if(s.status!==0||typeof s.stdout!=="string"||s.stdout.trim()===""){die("NOT-EVALUATED: the goal store is unreadable through `goal list --json` (exit "+String(s.status)+"): "+first(s.stderr))}
  let rows=null;try{rows=JSON.parse(s.stdout)}catch(e){die("NOT-EVALUATED: `goal list --json` returned unparseable JSON: "+e.message)}
  if(!Array.isArray(rows)){die("NOT-EVALUATED: `goal list --json` did not return a record array")}
  const pop=rows.filter((r)=>r&&r.goal===GOALID&&r.status==="achieved");
  const judged=[],refuted=[],unmeasured=[],excluded=[];
  for(const r of pop){
    const id=String(r.id||"");
    if(id===""){unmeasured.push("(an achieved record with no id)");continue}
    if(id===SELF){excluded.push(id+" (this record — a census cannot judge itself)");continue}
    if(typeof r.criterion!=="string"){refuted.push(id+": achieved with no criterion at all");continue}
    const c=r.criterion;
    if(c.trim()===""){unmeasured.push(id+" (achieved with an EMPTY criterion — nothing to judge)");continue}
    if(c.indexOf(MARK)>=0){excluded.push(id+" (census record, marker "+MARK+")");continue}
    const left=end-Date.now();
    if(left<=1000){unmeasured.push(id+" (this census ran out of its "+BUDGET+"ms wall budget before reaching it)");continue}
    const wait=Math.min(PERCHILD,left);
    const r2=cp.spawnSync("sh",["-c",c],{cwd:root,encoding:"utf8",maxBuffer:67108864,timeout:wait,killSignal:"SIGKILL"});
    if(r2.status===0){judged.push(id);continue}
    if(r2.status===null){unmeasured.push(id+" (killed at the "+wait+"ms per-child bound)");continue}
    if(r2.status===3){unmeasured.push(id+" (declared exit 3 — it cannot measure itself here)");continue}
    refuted.push(id+" exits "+String(r2.status)+": "+first(r2.stderr));
  }
  const reading={population:pop.length,judged:judged.length,refuted:refuted.length,notEvaluated:unmeasured.length,excluded:excluded.length,selfExcluded:SELF,goal:GOALID,wallBudgetMs:BUDGET};
  console.log(JSON.stringify(reading));
  if(refuted.length){console.error("UNMET: "+refuted.length+" of "+pop.length+" achieved "+GOALID+" AC(s) are refuted by their own criterion right now: "+refuted.join(" | ")+(unmeasured.length?" (not evaluated: "+unmeasured.join(", ")+")":""));process.exit(1)}
  if(judged.length===0){console.error("NOT-EVALUATED: not one achieved "+GOALID+" AC could be judged in this root — population "+pop.length+", excluded: "+(excluded.join(", ")||"none")+", not evaluated: "+(unmeasured.join(", ")||"none"));process.exit(3)}
  if(unmeasured.length){console.error("NOT-EVALUATED: "+unmeasured.length+" of "+pop.length+" achieved "+GOALID+" AC(s) could not be judged here, so the invariant is NOT established for the whole recorded-achieved population: "+unmeasured.join(", ")+" (judged "+judged.length+")");process.exit(3)}
  '
expect: 'Passing (exit 0) means every AC currently recorded `achieved` under
  GOAL-931 — EXCEPT this record itself, and except any census record carrying
  the ACHIEVEDINVARIANTSELF marker — was actually RUN here and exited 0, judged
  from the store own reader (`goal list --json --store`). A record whose
  criterion is currently false is NAMED and exits 1. A record the census cannot
  judge (declared exit 3, killed at the per-child bound, an empty criterion)
  leaves the WHOLE census at exit 3 naming it — never exit 0, because "the
  invariant holds" must not be inferred from a partially judged population — and
  a census that judges nothing at all is exit 3 as well. The census never enters
  its own population, so it always TERMINATES AND REPORTS rather than recursing;
  it bounds itself at 38000ms total / 15000ms per child and the record declares
  `timeoutMs: 120000`, so the gate deadline is strictly later than the census
  own budget.'
origin: >-
  This round's `divergences[1..3]`: AC-1090, AC-1091 and AC-1092 are each status
  `achieved` with verdict `fail` (repeatCount 0, timeSeries count 1), i.e. three
  achieved verdicts refuted by their own meters in one round; the store has no
  AC expressing that invariant for GOAL-931, while GOAL-927 already carries
  exactly this clause for itself (AC-1072) — so this is the missing twin, not a
  duplicate of AC-1072 (different goal, different population) and not a
  duplicate of `gap-ac1092-criterion-reverify-after-pec-checker-repair` (that
  task reverifies one AC after the repair; this measures whether the goal can
  ever notice the next one).

  2026-12-29 (gap-meta-goals-ac-1096): this twin shipped with exactly the defect
  class it meters. Its population was "every GOAL-931 AC whose status is
  achieved" and it did not exclude its own record, so the moment it flipped to
  achieved it entered its own population, spawned itself and recursed until the
  gate SIGKILLed it (75000ms = the 60000ms default bound + driver grace) every
  round — an achieved record that can never return a verdict, and an instance of
  the very invariant it asserts. Three changes, all inside this one criterion (⛔
  no parallel mechanism): (1) IT NEVER JUDGES ITS OWN RECORD — excluded by id
  (SELF) and by the ACHIEVEDINVARIANTSELF marker every census carries inside its
  own text, so a COPY of this criterion placed on another record also excludes
  itself instead of re-opening the loop (the same self-identifying exclusion
  AC-1072 uses; both goal censuses now share it, an id-hardcoded check alone
  would not survive the copy); (2) population and criterion texts come from the
  store own reader (goal list --json --store, ONE call) instead of a frontmatter
  scan plus N goal show calls — a second YAML reader is exactly what mis-judged
  multi-line criteria and refuted records it could not parse, and this also
  drops ~4s of the cost; (3) the census bounds itself (38000ms total, 15000ms
  per child) so a slow child becomes a NAMED exit 3 instead of a kill, and the
  record declares timeoutMs: 120000 — strictly above that budget so the gate
  deadline can never land first, and far enough above the measured cost that
  AC-1087 arm ② keeps its headroom. Measured on this root 2026-12-29: 20.6s,
  exit 0, population 9, judged 8, excluded 1 (itself); the budget is
  deliberately kept under the 45000ms bound of the task that certifies this
  record, so re-running that certification still sees a verdict rather than a
  kill.
activatedAt: 2026-12-28T15:39:27.020Z
statusLog:
  - at: 2026-12-28T15:39:27.020Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-28T18:04:15.061Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T15:39:27.020Z
timeoutMs: 120000
---
