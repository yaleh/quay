---
id: AC-359
title: 结构护栏：computeDispatchExclusion 是 {inFlight,retryExhausted} 的唯一纯函数计算点，不含
  backoff；两消费者收敛到一次调用
status: achieved
kind: criterion
goal: GOAL-036
criterion: |-
  set -u
  root=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "NOT-EVALUATED: not inside a git repository" >&2; exit 3; }
  cd "$root"
  df="plugin/scripts/driver-filters.ts"
  wf="plugin/scripts/worker-driver.ts"
  wp="plugin/scripts/worker-pool.ts"
  grep -q "computeDispatchExclusion" "$df" || { echo "NOT-EVALUATED: $df does not define computeDispatchExclusion yet" >&2; exit 3; }
  grep -q "computeDispatchExclusion" "$wp" 2>/dev/null || { echo "NOT-EVALUATED: $wp does not delegate to computeDispatchExclusion yet" >&2; exit 3; }
  node -e '(()=>{const fs=require("fs");
  const rd=(f)=>fs.readFileSync(f,"utf8");
  const live=(t)=>t.split("\n").filter(l=>{const s=l.trim();return !(s.startsWith("//")||s.startsWith("*")||s.startsWith("/*"))}).join("\n");
  const df="plugin/scripts/driver-filters.ts",wf="plugin/scripts/worker-driver.ts",wp="plugin/scripts/worker-pool.ts";
  const dfText=live(rd(df)),wfText=live(rd(wf)),wpText=live(rd(wp));
  const defCount=(dfText.match(/^export function computeDispatchExclusion\(/mg)||[]).length;
  if(defCount!==1){console.error("CAUSE=not-single-definition -- computeDispatchExclusion must be defined exactly once in driver-filters.ts, found "+defCount);process.exit(1)}
  const fnStart=dfText.indexOf("export function computeDispatchExclusion(");
  const fnBody=dfText.slice(fnStart,fnStart+1200);
  const fnEnd=fnBody.indexOf("\n}\n")>=0?fnBody.slice(0,fnBody.indexOf("\n}\n")+2):fnBody;
  if(/backedOff|isBackedOff/.test(fnEnd)){console.error("CAUSE=scope-crept -- computeDispatchExclusion must NOT fold in backoff/backedOff; backoff must stay a per-candidate fresh Date.now() check, not a round-start snapshot (that would reintroduce the stale-backoff bug this goal explicitly excludes)");process.exit(1)}
  if(/fs\.|spawnSync|spawn\(|await /.test(fnEnd)){console.error("CAUSE=not-pure -- computeDispatchExclusion must be a pure function (no I/O), found fs/spawn/await inside its body");process.exit(1)}
  if(!/running\.map/.test(fnEnd)||!/coldInflight/.test(fnEnd)||!/retryState\.needsHuman/.test(fnEnd)){console.error("CAUSE=not-deriving-both-inputs -- computeDispatchExclusion must still derive inFlight from running+coldInflight and retryExhausted from retryState.needsHuman; the pure computation point has been hollowed out");process.exit(1)}
  const wpCalls=(wpText.match(/computeDispatchExclusion\(/g)||[]).length;
  if(wpCalls!==1){console.error("CAUSE=delegation-not-single -- worker-pool.ts must call computeDispatchExclusion exactly once (the WorkerPool read face), found "+wpCalls);process.exit(1)}
  const mIdx=wpText.indexOf("  dispatchExclusion(");
  if(mIdx<0){console.error("CAUSE=delegation-carrier-gone -- worker-pool.ts must expose a dispatchExclusion( method (the AC-914 read face for {inFlight,retryExhausted})");process.exit(1)}
  const mTail=wpText.slice(mIdx,mIdx+600);
  const mEnd=mTail.indexOf("\n  }\n")>=0?mTail.slice(0,mTail.indexOf("\n  }\n")+4):mTail;
  if((mEnd.match(/computeDispatchExclusion\(/g)||[]).length!==1||!/this\.#retryState/.test(mEnd)){console.error("CAUSE=delegation-not-through-pool -- the dispatchExclusion method must delegate to computeDispatchExclusion exactly once and pass this.#retryState (state stays owned by WorkerPool)");process.exit(1)}
  const stepIdx=wfText.indexOf("step = \"ready-pool\"");
  if(stepIdx<0){console.error("CAUSE=nongoal-moved -- the ready-pool dispatch step marker is gone");process.exit(1)}
  const applyIdx=wfText.indexOf("step = \"apply-filters\"");
  if(applyIdx<0||applyIdx<stepIdx){console.error("CAUSE=nongoal-moved -- the apply-filters dispatch step marker is gone or reordered");process.exit(1)}
  const window=wfText.slice(stepIdx,applyIdx+1200);
  const producer=(window.match(/(?:workerPool\.dispatchExclusion|computeDispatchExclusion)\(/g)||[]).length;
  if(producer!==1){console.error("CAUSE=not-converged -- expected exactly 1 dispatch-exclusion computation (workerPool.dispatchExclusion( or computeDispatchExclusion() between the ready-pool and apply-filters steps, found "+producer+"; both consumers must read one computed value");process.exit(1)}
  const prodIdx=window.search(/(?:workerPool\.dispatchExclusion|computeDispatchExclusion)\(/);
  const readyIdx=window.search(/readyPoolCheck\(/);
  if(prodIdx<0||readyIdx<0||prodIdx>readyIdx){console.error("CAUSE=not-converged -- the exclusion must be computed BEFORE the readyPoolCheck call (it is the round-start snapshot; computing it after that await reintroduces the drift window this guard exists for)");process.exit(1)}
  const inFlightTasksCallsInWindow=(window.match(/inFlightTasks\(\)/g)||[]).length;
  if(inFlightTasksCallsInWindow>0){console.error("CAUSE=not-converged -- the old inFlightTasks() closure is still called "+inFlightTasksCallsInWindow+" time(s) in this window; both call sites must read the single computed exclusion result instead");process.exit(1)}
  const bound=window.match(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:workerPool\.dispatchExclusion|computeDispatchExclusion)\(/);
  if(!bound){console.error("CAUSE=not-converged -- the single computation must be bound to a value read by both consumers (no `const <name> = ...dispatchExclusion(...)` in the window)");process.exit(1)}
  const v=bound[1].replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  const inFlightReads=(window.match(new RegExp("\\b"+v+"\\.inFlight\\b","g"))||[]).length;
  const retryReads=(window.match(new RegExp("\\b"+v+"\\.retryExhausted\\b","g"))||[]).length;
  if(inFlightReads<2){console.error("CAUSE=not-converged -- the bound exclusion value (const "+bound[1]+") exposes .inFlight in "+inFlightReads+" place(s); ready-pool and apply-filters must read the same snapshot (expected >=2)");process.exit(1)}
  if(retryReads<1){console.error("CAUSE=not-converged -- the bound exclusion value (const "+bound[1]+") .retryExhausted is never read; apply-filters must consume the same snapshot");process.exit(1)}
  if(!/Date\.now\(\)/.test(wfText.slice(applyIdx,applyIdx+1600))){console.error("CAUSE=nongoal-moved -- the per-candidate fresh Date.now() backoff check near apply-filters is gone");process.exit(1)}
  for(const name of ["export function advanceRetryCap(","export interface RetryState","export function isBackedOff("]){const inD=dfText.includes(name),inW=wfText.includes(name),inP=wpText.includes(name);if(!inD&&!inW&&!inP){console.error("CAUSE=nongoal-moved -- "+name+" must still exist unchanged");process.exit(1)}}
  })()' || { echo "CAUSE=structural-scan-red -- the scan above printed the specific CAUSE" >&2; exit 1; }
  oos=$(git diff --name-only develop...HEAD -- packages/quay/src/gate packages/quay/src/core/goal-store.ts packages/quay/src/goal-merge.ts plugin/scripts/worker-fan-in.ts plugin/scripts/ready-pool-check.ts 2>/dev/null)
  [ -z "$oos" ] || { echo "CAUSE=out-of-scope-edit -- this goal must not touch: $(echo $oos | tr '\n' ' ')" >&2; exit 1; }
  echo "PASS: computeDispatchExclusion is the single, pure, round-start source of {inFlight, retryExhausted}; WorkerPool.dispatchExclusion passes its private retry state and both the ready-pool and apply-filters consumers read one bound result; backoff stays an unchanged per-candidate fresh Date.now() check; Gate/Fan-in/Goal files untouched"
expect: exit 0 = 单一纯函数（driver-filters.ts 内唯一且纯、不含 backoff）+
  WorkerPool.dispatchExclusion 是唯一读面并委托它 + dispatch
  窗口内恰一次计算（`workerPool.dispatchExclusion(` 或 `computeDispatchExclusion(`）且发生在
  readyPoolCheck await 之前 + 两个消费者读同一绑定值的 `.inFlight`(≥2)/`.retryExhausted`(≥1) +
  逐候选新鲜 `Date.now()` backoff 不变 + 越界文件未动；exit 1 = `CAUSE=` 指明哪一项；exit 3 =
  computeDispatchExclusion 或 WorkerPool 委托尚未落地。
origin: 用户 2026-10-11 批准三轨①
activatedAt: 2026-10-10T18:35:00.887Z
statusLog:
  - at: 2026-10-10T18:35:00.887Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-10-10T19:08:21.926Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-10-10T18:35:00.887Z
---
