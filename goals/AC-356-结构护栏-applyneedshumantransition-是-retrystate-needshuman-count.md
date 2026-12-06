---
id: AC-356
title: 结构护栏：applyNeedsHumanTransition 是 retryState.needsHuman/counts 的唯一
  mutator；三条路径（stop-terminal/retry-cap/quick-death）收敛，quick-death
  转移现在可观测；非目标文件与函数未动
status: achieved
kind: criterion
goal: GOAL-035
criterion: |-
  set -u
  root=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "NOT-EVALUATED: not inside a git repository" >&2; exit 3; }
  cd "$root"
  df="plugin/scripts/driver-filters.ts"
  wp="plugin/scripts/worker-pool.ts"
  wf="plugin/scripts/worker-driver.ts"
  grep -q "applyNeedsHumanTransition" "$df" || { echo "NOT-EVALUATED: $df does not define applyNeedsHumanTransition yet" >&2; exit 3; }
  grep -q "applyNeedsHumanTransition" "$wp" 2>/dev/null || { echo "NOT-EVALUATED: $wp does not route needs-human transitions through applyNeedsHumanTransition yet" >&2; exit 3; }
  node -e '(()=>{const fs=require("fs");
  const rd=(f)=>fs.readFileSync(f,"utf8");
  const live=(t)=>t.split("\n").filter(l=>{const s=l.trim();return !(s.startsWith("//")||s.startsWith("*")||s.startsWith("/*"))}).join("\n");
  const dfText=live(rd("plugin/scripts/driver-filters.ts"));
  const wfText=live(rd("plugin/scripts/worker-driver.ts"));
  const wpText=live(rd("plugin/scripts/worker-pool.ts"));
  const defCount=(dfText.match(/^export function applyNeedsHumanTransition\(/mg)||[]).length;
  if(defCount!==1){console.error("CAUSE=not-single-definition -- applyNeedsHumanTransition must be defined exactly once in driver-filters.ts, found "+defCount);process.exit(1)}
  if(!/NeedsHumanKind\s*=.*[\x22\x27]quick-death-backoff[\x22\x27]/.test(dfText)){console.error("CAUSE=kind-not-added -- NeedsHumanKind must keep the distinct \"quick-death-backoff\" value (quick-death transitions were mislabelled before GOAL-035)");process.exit(1)}
  const fnStart=dfText.indexOf("export function applyNeedsHumanTransition(");
  const fnEnd=dfText.indexOf("\nexport ",fnStart+1);
  if(fnStart<0||fnEnd<0){console.error("CAUSE=not-single-definition -- cannot delimit the applyNeedsHumanTransition body");process.exit(1)}
  const fnBody=dfText.slice(fnStart,fnEnd);
  if(!/state\.needsHuman\.add\(/.test(fnBody)||!/state\.counts\.set\(/.test(fnBody)){console.error("CAUSE=body-hollowed -- applyNeedsHumanTransition no longer owns the latch + optional counts override side effect");process.exit(1)}
  const nullIdx=fnBody.search(/root\s*==\s*null/);
  const markIdx=fnBody.indexOf("markNeedsHuman(");
  if(nullIdx<0||markIdx<0||nullIdx>markIdx){console.error("CAUSE=no-root-path-missing -- applyNeedsHumanTransition must own the memory-only (root==null) branch and return before the markNeedsHuman disk promise, otherwise every no-root caller re-implements the latch");process.exit(1)}
  const directMutations=(wpText.match(/this\.#retryState\.needsHuman\.add\(/g)||[]).length+(wpText.match(/this\.#retryState\.counts\.set\(/g)||[]).length+(wfText.match(/retryState\.needsHuman\.add\(/g)||[]).length+(wfText.match(/retryState\.counts\.set\(/g)||[]).length;
  if(directMutations!==0){console.error("CAUSE=direct-mutation-remains -- consumers still write retryState.needsHuman/counts directly "+directMutations+" time(s); every needs-human transition must go through applyNeedsHumanTransition");process.exit(1)}
  const wfCalls=(wfText.match(/applyNeedsHumanTransition\(/g)||[]).length;
  const wfMentions=(wfText.match(/applyNeedsHumanTransition/g)||[]).length;
  if(wfMentions>0&&wfCalls===0){console.error("CAUSE=stale-import -- worker-driver.ts mentions applyNeedsHumanTransition but never calls it; drop the dead import (the consumer moved to worker-pool.ts)");process.exit(1)}
  const atIdx=wpText.indexOf("\n  applyTransition(");
  const atEnd=wpText.indexOf("\n\n  constructor()",atIdx);
  if(atIdx<0||atEnd<0){console.error("CAUSE=transition-carrier-gone -- worker-pool.ts must expose the applyTransition method (the single application point for declared transitions)");process.exit(1)}
  const atBody=wpText.slice(atIdx,atEnd);
  const mutatorCalls=(atBody.match(/applyNeedsHumanTransition\(/g)||[]).length;
  if(mutatorCalls!==1){console.error("CAUSE=not-converged -- applyTransition must route every needs-human declaration through exactly 1 applyNeedsHumanTransition call (root-present and memory-only alike), found "+mutatorCalls);process.exit(1)}
  if(/\.needsHuman\.add\(/.test(atBody)||/\.counts\.set\(/.test(atBody)){console.error("CAUSE=direct-mutation-remains -- applyTransition still mutates needsHuman/counts itself instead of delegating every case to applyNeedsHumanTransition");process.exit(1)}
  const pushes=(atBody.match(/needsHumanResults\.push\(/g)||[]).length;
  if(pushes!==1){console.error("CAUSE=quick-death-not-recorded -- applyTransition must push the mutator result exactly once; found "+pushes+" push(es) (a hand-built duplicate hides the transition from needsHumanResults)");process.exit(1)}
  const handlerIds=[...wpText.matchAll(/id:\s*["\x27]([^"\x27]+)["\x27]/g)].map(m=>m[1]);
  for(const id of ["exited-not-landed-baseline-red-deadlock","exited-not-landed-stop-terminal","exited-not-landed-count-and-retry","needs-human-terminal","environment-fatal-halt"]){if(!handlerIds.includes(id)){console.error("CAUSE=handler-gone -- builtin outcome handler \""+id+"\" is missing; the three needs-human paths must stay registered on the one dispatch surface");process.exit(1)}}
  const stIdx=wpText.indexOf("id: \"exited-not-landed-stop-terminal\"");
  const stWin=wpText.slice(stIdx,stIdx+700);
  if(!/kind:\s*["\x27]stop-terminal["\x27]/.test(stWin)||!/countsOverride:\s*e\.maxRetries/.test(stWin)){console.error("CAUSE=stop-terminal-drift -- the stop-terminal handler must still declare kind: stop-terminal and countsOverride: e.maxRetries");process.exit(1)}
  const rcIdx=wpText.indexOf("id: \"exited-not-landed-count-and-retry\"");
  const rcWin=wpText.slice(rcIdx,rcIdx+900);
  if(!/kind:\s*["\x27]retry-cap["\x27]/.test(rcWin)||!/retryAdvance:/.test(rcWin)){console.error("CAUSE=retry-cap-drift -- the count-and-retry handler must still declare retryAdvance with kind: retry-cap");process.exit(1)}
  const qdIdx=wpText.indexOf("id: \"needs-human-terminal\"");
  const qdWin=wpText.slice(qdIdx,qdIdx+700);
  if(!/kind:\s*["\x27]quick-death-backoff["\x27]/.test(qdWin)){console.error("CAUSE=quick-death-kind-lost -- the quick-death handler must declare kind: quick-death-backoff (not the retry-cap default)");process.exit(1)}
  if(!/newlyNeedsHuman\s*===\s*true/.test(qdWin)){console.error("CAUSE=quick-death-not-recorded -- the needs-human-terminal handler must still match quickDeath.newlyNeedsHuman === true");process.exit(1)}
  if(!/workerPool\.dispatchOutcome\(event,\s*\{\s*root:\s*rootDir\s*\}\)/.test(wfText)){console.error("CAUSE=not-converged -- onWorkerFinished must dispatch the outcome with { root: rootDir } so the transition commits to disk");process.exit(1)}
  if(!/for \(const nh of report\.needsHumanResults\)/.test(wfText)){console.error("CAUSE=quick-death-not-recorded -- worker-driver must consume report.needsHumanResults (the returned transition result)");process.exit(1)}
  if(!/event: "needs-human"/.test(wfText)){console.error("CAUSE=quick-death-not-recorded -- worker-driver must emit a needs-human json event for every returned transition result");process.exit(1)}
  for(const name of ["export function advanceRetryCap(","export function reconcileNeedsHumanWithDisk(","export function markNeedsHuman("]){if(!dfText.includes(name)){console.error("CAUSE=nongoal-moved -- "+name+" must still exist with an unchanged signature in driver-filters.ts");process.exit(1)}}
  if(!/haltForEnvironmentFatal\(/.test(wfText)){console.error("CAUSE=nongoal-moved -- the environment-fatal halt path must still exist in worker-driver.ts");process.exit(1)}
  const efIdx=wpText.indexOf("id: \"environment-fatal-halt\"");
  const efWin=wpText.slice(efIdx,efIdx+700);
  if(!/halt:/.test(efWin)){console.error("CAUSE=nongoal-moved -- the environment-fatal handler must still declare a halt transition (it must never fall through to a needs-human transition)");process.exit(1)}
  })()' || { echo "CAUSE=structural-scan-red -- the scan above printed the specific CAUSE" >&2; exit 1; }
  oos=$(git diff --name-only develop...HEAD -- plugin/scripts/goal-driver.ts plugin/scripts/promotion-driver.ts plugin/scripts/meta-driver.ts plugin/scripts/quality-gate-driver.ts plugin/scripts/outer-driver.ts plugin/scripts/driver-runtime.ts plugin/scripts/driver-shared.ts plugin/scripts/driver-config.ts 2>/dev/null)
  [ -z "$oos" ] || { echo "CAUSE=out-of-scope-edit -- this goal must not touch: $(echo $oos | tr '\n' ' ')" >&2; exit 1; }
  echo "PASS: applyNeedsHumanTransition is the single needs-human transition owner (latch + counts override + disk promise, memory-only branch included); worker-pool.ts's applyTransition routes all declared transitions through exactly one call and records its result; stop-terminal / retry-cap / quick-death stay registered and converge; quick-death is observable through needsHumanResults and the needs-human json event; non-goal functions and the environment-fatal halt are untouched"
expect: exit 0 = applyNeedsHumanTransition 在 driver-filters.ts 唯一定义且拥有
  latch/counts/memory-only 分支；消费方（worker-driver.ts/worker-pool.ts）零直写
  retryState.needsHuman/counts；worker-pool.ts 的 applyTransition
  恰一次调用、恰一次记录结果，stop-terminal/retry-cap/quick-death 三个内置处理单元仍在且 kind
  正确，quick-death 经 needsHumanResults + needs-human json 事件可观测；非目标函数与
  environment-fatal halt 未动；exit 1 = CAUSE= 指明哪一项；exit 3 =
  applyNeedsHumanTransition 或 worker-pool.ts 的转移面尚未落地
origin: 继 GOAL-030~034 后第二阶段
activatedAt: 2026-10-10T09:38:55.464Z
statusLog:
  - at: 2026-10-10T09:38:55.464Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-10-10T11:07:41.616Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-10-10T09:38:55.464Z
---
