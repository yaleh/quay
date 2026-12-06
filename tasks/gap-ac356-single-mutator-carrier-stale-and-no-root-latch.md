---
id: gap-ac356-single-mutator-carrier-stale-and-no-root-latch
title: "AC-356 单一 mutator 判据仍锚 worker-driver.ts（GOAL-909/AC-914 已把三条 needs-human
  路径搬进 worker-pool.ts），且无 root 分支直写 #retryState 绕开 mutator —— 重锚判据 + 收口该分支"
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-356
---
## Finding

**本轮逐字实测（2026-12-05，主检出 `/data/home/yale/work/quay`，分支 `author`，`HEAD == develop`，`git rev-list --count develop..HEAD` = 0）**：

```
$ bash <AC-356 存储判据>
⇒ exit 1
CAUSE=consumer-not-converged -- worker-driver.ts never calls applyNeedsHumanTransition
CAUSE=structural-scan-red -- the scan above printed the specific CAUSE
```

台账（`.quay/gate-events.jsonl`，`item_id=AC-356` 且 `gate=goal`）共 **98** 条：**85 条 pass，末次 pass `2026-10-21T01:06:27.484Z`**；其后 `2026-12-04T17:06:38.258Z` / `17:11:13.516Z` 两条 fail。⇒ **2026-10-22 的重构之后，这条判据从未被独立复核过**（不是「刚刚才坏」，是坏了 6 周无人看）。

### 当前树上被断言的量（逐一实测，不是推测）

- `plugin/scripts/driver-filters.ts:1689` 仍恰定义一次 `applyNeedsHumanTransition`；`:1695-1699` 仍是 latch（`state.needsHuman.add`）+ 可选 `countsOverride`（`state.counts.set`）+ `markNeedsHuman(...)` 的唯一配对点。**但第二参数仍是 `root: string`，没有 memory-only 分支。**
- `plugin/scripts/worker-driver.ts:223` 仍 **import** `applyNeedsHumanTransition`，但全文件**仅此 1 次提及、0 次调用**——是一个死 import，判据的 `grep -q` 前置因此仍然通过，真正的调用检查才红。
- `plugin/scripts/worker-pool.ts:791` 是生产迁移点（`opts.root != null` 时调用 `applyNeedsHumanTransition`）；`:836-837` 是同类委托方法；`:782` 的 `applyTransition` 是声明式转移的唯一应用点。
  **但 `:800-805` 的「无 root」分支直接写 `this.#retryState.needsHuman.add(...)` / `this.#retryState.counts.set(...)`，并手搓一个与 mutator 同形的返回对象**——这是 `applyNeedsHumanTransition` 的第二份实现，恰好违反本 AC 的「单一 mutator」。
- 三条路径现在以**内置处理单元**注册在 `worker-pool.ts:611-693`：`exited-not-landed-baseline-red-deadlock` / `exited-not-landed-stop-terminal`（`kind: "stop-terminal"`，`countsOverride: e.maxRetries`）、`exited-not-landed-count-and-retry`（`retryAdvance` + `kind: "retry-cap"`）、`needs-human-terminal`（`kind: "quick-death-backoff"`）。`applyTransition` 统一应用它们。
- 可观测性成立：`applyTransition` 把 mutator 返回值 push 进 `needsHumanResults`；`worker-driver.ts:6429` `workerPool.dispatchOutcome(event, { root: rootDir })`，`:6434-6436` 消费 `report.needsHumanResults` 并输出 `{"event":"needs-human", ...}`。

⇒ **生产路径（root 恒给）的保证仍然成立；坏掉的是两件事：①判据把「直接调用的字面量」钉在重构前的 `worker-driver.ts`；②`worker-pool.ts` 无 root 分支保留了同一决策的第二份实现。**

### 为什么上一次的修复没顶住（必答项）

AC-356 于 `9b01ac3d2`（2026-10-10 18:14:38 +0800，`goal-035: unify the 3 needs-human transition paths into applyNeedsHumanTransition`）落地，判据当时真绿（台账 85 条 pass）。**11 天后**：

- `f19a95371`（2026-10-22 03:20:48 +0800，`worker-pool: WorkerPool owns retry/backoff state (AC-914 / GOAL-909)`）新建 `WorkerPool`，重试/退避状态由 `#retryState` 私有拥有，读/写面改成池方法；
- `024f9d7f2`（2026-10-22 03:51:28 +0800，`worker-pool: 结局处理扩展点…（AC-915）`）把三条 needs-human 路径改成声明式内置处理单元，`worker-driver.ts` 的直接调用清零。

**这是被 AC-914/AC-915 明确批准的重构（状态私有、外部只能经方法转移），不是回退。** 判据钉的是实现形态而不是保证 ⇒ 同一份正确源码上判据恒红。`gap-ac356-criterion-environment-fatal-window-check-unsatisfiable`（done）修的是判据内部另一条子检查（environment-fatal 窗口），并不能防止载体被后续重构搬走。鉴于 AC-356 在 2026-10-21 之后离开复验域，此后 6 周没有任何重跑。

### 修法取舍（为什么不是把代码改回 `worker-driver.ts` 直接调用）

- ✗ 让 `worker-driver.ts` 再次直接调用 `applyNeedsHumanTransition`：需要把 `#retryState` 以可写引用暴露到类外，与已 achieved 的 AC-914「状态由 WorkerPool 私有拥有、外部只能经方法转移」相抵，并给同一转移造出第二条入口。
- ✗ 只重锚判据、不动代码：`worker-pool.ts:800-805` 的 no-root 分支仍是第二份 latch 实现，且手搓返回对象使「返回的转移结果永不丢弃」在这一路径上靠复制而不是构造保证——AC 标题所说的「唯一 mutator」在内存路径上仍为假。
- ✓ **重锚判据到真承载者，并把 memory-only 分支收进 mutator**：
  1. `applyNeedsHumanTransition(state, root: string | null, …)`——`root == null` 时完成 latch + 可选 countsOverride 后**早返回** `{ok:true, committed:false}`，不碰盘（构造与纯内存分派仍无磁盘副作用）；
  2. `worker-pool.ts` 的 `applyTransition` 把「有 root / 无 root」合成**一次** `applyNeedsHumanTransition` 调用 + **一次** `needsHumanResults.push(res)`；
  3. 删除 `worker-driver.ts` 的死 import（它已不是消费者）。

<!-- dedup-ref -->
**去重与相邻工作**：`grep -l "goal_ac: AC-356" tasks/*.md` ⇒ 2 个 `done` 任务（`goal-035-needs-human-transition-unify`、`gap-ac356-criterion-environment-fatal-window-check-unsatisfiable`）；`done` 不构成 in-flight 重复，上面「为什么上一次的修复没顶住」说明了它们为何没顶住。**无 in-flight 的 AC-356 声明者。** 相邻的 `gap-ac359-criterion-carrier-stale-workerpool-delegation` / `gap-ac908-postmerge-criterion-stale-carrier-and-deadline`（均 ready）修的是 AC-359 / AC-908 的同类载体陈旧谓词（`computeDispatchExclusion`），且各自任务体都把自己的范围限定在那条 AC；本任务不碰 `goals/AC-359-*`、`goals/AC-908-*` 或 `packages/**`。`task-granularity-advice.ts --touches plugin/scripts/{driver-filters,worker-pool,worker-driver}.ts --touches plugin/test/*.mjs --root . --json` ⇒ `peers: []`（二者只在 `mentions[]`，未声明 Touches）。

## Execution notes

1. **取现状**：`node packages/quay/bin/quay.js goal show AC-356 --root . --json`，保存 `origin`（后续 ⛔ 不传 `--origin`，patch 语义会保留它；传了就会覆盖 provenance）。
2. **先改代码**（AC1）：`driver-filters.ts` 的签名与 null 分支 → `worker-pool.ts` 的 `commit` 合成一处 → `worker-driver.ts` 死 import。
3. **写判据（走机件，⛔ 不手改 `goals/*.md`）**：把 AC2 的 criterion 原样存成临时文件 → `sh -n` 通过 → `node packages/quay/bin/quay.js goal write AC-356 --root . --criterion "$(cat <文件>)" --expect '<新 expect>'`。store 会自动提交 `goals: AC-356 field:criterion`。
4. **生产接受侧实测**：在任务 worktree 内（已 `git merge develop`）跑 `goal gate AC-356 --root . --json` ⇒ `"verdict":"pass"`；新判据也要用 `/bin/sh`（dash）跑一次，⛔ 只验 bash 不算。
5. **负控制**：在 `/tmp` 建**新的空 git fixture**（`git init -b develop`），拷贝当前 `plugin/scripts/{driver-filters,worker-driver,worker-pool}.ts` 并提交；每个臂 `cp -a` 一份副本后只改一处，跑**同一份存储判据文本**；⛔ 不改主检出代码，⛔ 不用 `git checkout` 恢复。
6. **落盘范围**：`plugin/scripts/{driver-filters,worker-pool,worker-driver}.ts` + 三个/四个测试文件 + `goals/AC-356-*.md`（store 自动提交）+ 本任务文件；⛔ 不含 `packages/**`，⛔ 不含其它 driver 文件。

## AC

- [x] **AC1 生产代码收口（单一 mutator，含 memory-only 分支）**：在 `plugin/scripts/` 落地三处改动，并逐条贴读数：
  (a) `driver-filters.ts` 的 `applyNeedsHumanTransition` 第二参数为 `root: string | null`，且 `root == null` 时在 `markNeedsHuman(` **之前**早返回 `{ id, ok: true, reason, committed: false }`；`grep -n "root == null" -A2 -B2 plugin/scripts/driver-filters.ts` 贴出该段正文。
  (b) `worker-pool.ts` 的 `applyTransition` 内对 `applyNeedsHumanTransition(` **恰 1 次**调用、对 `needsHumanResults.push(` **恰 1 次**，且函数体内零 `needsHuman.add(` / `counts.set(` 直写；贴 `sed -n` 的 `applyTransition` 全文与 `grep -c` 三个读数。
  (c) `worker-driver.ts` 的 `applyNeedsHumanTransition` 提及数 = **0**（死 import 删除）；贴 `grep -n "applyNeedsHumanTransition" plugin/scripts/worker-driver.ts` 的输出（应为空）。
  另贴：`grep -c "this.#retryState.needsHuman.add(\|this.#retryState.counts.set(" plugin/scripts/worker-pool.ts` ⇒ **0**。
- [x] **AC2 判据在 goal store 中被重锚并翻绿（生产载体，不是 fixture）**：把下面 criterion **原样**写入 goal store，`expect` 同步替换为：「exit 0 = `applyNeedsHumanTransition` 在 `driver-filters.ts` 唯一定义且拥有 latch/counts/memory-only 分支；消费方（`worker-driver.ts`/`worker-pool.ts`）零直写 `retryState.needsHuman`/`counts`；`worker-pool.ts` 的 `applyTransition` 恰一次调用、恰一次记录结果，stop-terminal/retry-cap/quick-death 三个内置处理单元仍在且 `kind` 正确，quick-death 经 `needsHumanResults` + `needs-human` json 事件可观测；非目标函数与 environment-fatal halt 未动；exit 1 = `CAUSE=` 指明哪一项；exit 3 = `applyNeedsHumanTransition` 或 `worker-pool.ts` 的转移面尚未落地」。
  贴：`goal show AC-356 --json` 读回的 criterion 全文（与写入逐字一致）、`goal gate AC-356 --root . --json` 的 `"verdict":"pass"`（exit 0）、`sh -n` 与 `sh`（dash）各一次的 exit 0。新 criterion 全文：
  ```bash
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
  ```
- [x] **AC3 判据能取假（八臂负控制，枚举不是布尔）**：在 `/tmp` 的新空 git fixture（拷贝当前三个 `plugin/scripts/*.ts`，`git init -b develop`）上，逐臂 `cp -a` 后只改一处并运行**AC2 写进 store 的同一文本**，逐臂贴 exit 码与首行 CAUSE/NOT-EVALUATED：
  (1) baseline ⇒ exit 0；
  (2) 删掉 `root == null` 早返回 ⇒ exit 1 `CAUSE=no-root-path-missing`；
  (3) 在 `applyTransition` 内加回 `this.#retryState.needsHuman.add(...)` ⇒ exit 1 `CAUSE=direct-mutation-remains`；
  (4) 加第二个 `needsHumanResults.push(...)` ⇒ exit 1 `CAUSE=quick-death-not-recorded`（found 2）；
  (5) 把 quick-death handler 的 `kind: "quick-death-backoff"` 改成 `"retry-cap"` ⇒ exit 1 `CAUSE=quick-death-kind-lost`；
  (6) 把 `event: "needs-human"` 改成别的字符串 ⇒ exit 1 `CAUSE=quick-death-not-recorded`；
  (7) 把 `id: "needs-human-terminal"` 改名 ⇒ exit 1 `CAUSE=handler-gone`；
  (8) 删 `plugin/scripts/driver-filters.ts` ⇒ exit 3 `NOT-EVALUATED`。
  ⛔ 不得只贴 baseline 的绿；任何一臂没有按预期变红/变 exit 3，视为判据改错。
- [x] **AC4 没有削弱（旧守卫逐条仍在）**：贴新 criterion 的 `grep -c` 读数，证明下列词条/语义仍在：`CAUSE=not-single-definition`、`CAUSE=kind-not-added`、`CAUSE=direct-mutation-remains`、`CAUSE=nongoal-moved`、`CAUSE=out-of-scope-edit`、`CAUSE=structural-scan-red`、`exit 3`、注释剥离谓词（`s.startsWith("//") || s.startsWith("*")`）、三路径 quick-death 可观测；并贴 `git diff` 证明 `oos=$(git diff --name-only develop...HEAD -- …)` 这一行**逐字未改**。**唯一允许删除的旧词条是 `CAUSE=consumer-not-converged`**（其载体已迁移，由新的 `applyTransition`/`selector` 断言替代）；若删除任何其它词条，必须在任务体写明理由。
- [x] **AC5 回归与新契约测试**：`node --experimental-strip-types --test plugin/test/driver-filters.test.mjs plugin/test/worker-pool.test.mjs plugin/test/worker-pool-extension-point.test.mjs plugin/test/worker-driver.test.mjs` ⇒ `fail 0`，贴 pass/fail 原始计数。另在 `plugin/test/worker-pool.test.mjs` 新增一条 **memory-only 契约测试**（不能只测新分支不测调用方）：`new WorkerPool().dispatchOutcome(<quick-death newlyNeedsHuman 事件>)`（**不传 root**）⇒ `needsHumanResults[0]` 为 `{ id, ok: true, committed: false, reason }`、`pool.needsHuman(id) === true`；并直接断言 `applyNeedsHumanTransition(state, null, …)` 返回 `committed:false` 且 latch 生效（贴测试名与 pass 计数）。
- [x] **AC6 provenance 与关联**：`goal show AC-356 --json` 的 `status` 仍为 `achieved`、`goal` 仍为 `GOAL-035`、`longTerm` 仍为 `false`、`origin` 与写入前逐字相同（贴前后两次 origin）；`git log -1 --format='%h %s' -- goals/AC-356-*.md` 指向 store 自动提交；`task get <本任务 id>` 的顶层 `goal_ac` 为 `AC-356`（贴 JSON 片段）。
- [x] **AC7 任务自身合规**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac356-single-mutator-carrier-stale-and-no-root-latch.md` ⇒ exit 0；`node packages/quay/bin/quay.js task check gap-ac356-single-mutator-carrier-stale-and-no-root-latch --json` ⇒ `missing: []`（贴读数）。

## DoD

- **生产载体上的判据真的翻绿**：AC-356 的 criterion 在 goal store（`goals/AC-356-*.md`，不是 fixture）里被替换为重锚后的文本，`goal gate AC-356` 在任务工作树内两次均为 `pass`；同一文本随任务分支 fan-in 到 `develop` 后，下一轮 goal-driver 在主线复跑**同一存储文本**时 ledger 尾部翻 pass——这条外部复核由 goal-driver 承担，本任务的责任是让 store 里那段可执行文本本身为真。
- **「单一 mutator」在内存路径上也成立**：`applyNeedsHumanTransition` 是 latch + countsOverride + 磁盘承诺的唯一配对点，`root == null` 的 memory-only 情形也经它；消费方（`worker-driver.ts` / `worker-pool.ts`）零直写 `needsHuman`/`counts`；`worker-driver.ts` 不再保留死 import。⛔ 不是只把判据改绿而代码留着第二份实现。
- **判据不是恒真**：AC3 八臂逐条可区分（6 条各自的 `CAUSE=`、1 条 `handler-gone`、1 条 `NOT-EVALUATED`），且跑在接受侧 `/bin/sh`（dash）上；不得只贴 baseline 绿。
- **没有削弱既有守卫**：exit 0/1/3 三态、`CAUSE=` 词表、注释剥离、quick-death 可观测、非目标函数与 environment-fatal halt、越界 8 个 driver 文件的 diff 检查均保留；唯一删除是已失去载体的 `consumer-not-converged`，其余删除须在任务体写明理由。
- **回归真绿而非只测新函数**：四个受影响测试文件全绿（production 调用方 `worker-driver.test.mjs` 必须在列），并新增 memory-only 契约测试覆盖无 root 路径。
- **只动声明的文件**：`git diff --stat develop...HEAD` 只含 AC1/AC5 列出的 `plugin/**` 文件、`goals/AC-356-*.md` 与 `tasks/<本任务>.md`；8 个非目标 driver 文件零改动。

## Evidence

**立案轮读数（2026-12-05，主检出，供落地轮对照；落地轮在其后追加）**：

- `goal gate AC-356 --json` 的存储判据 ⇒ exit 1，`CAUSE=consumer-not-converged -- worker-driver.ts never calls applyNeedsHumanTransition`（本轮重跑，不是台账尾巴）。
- 台账：AC-356 goal 事件 98 条；pass 85 条；末次 pass `2026-10-21T01:06:27.484Z`；fail `2026-12-04T17:06:38.258Z` / `2026-12-04T17:11:13.516Z`。
- 当前树：`worker-driver.ts` 对 `applyNeedsHumanTransition` 1 次提及（`:223` import）、0 次调用；`worker-pool.ts` 的 `applyTransition` 内 1 次 mutator 调用 + 1 次 `push(res)` + 1 次 `this.#retryState.needsHuman.add(` + 1 次 `this.#retryState.counts.set(`（均在 `:800-805` 无 root 分支）；`driver-filters.ts:1689` 单一定义且第二参数为 `root: string`。
- 内置处理单元 id：`exited-not-landed-baseline-red-deadlock`、`exited-not-landed-stop-terminal`、`exited-not-landed-count-and-retry`、`quick-death-backoff`、`environment-fatal-halt`、`needs-human-terminal`（`worker-pool.ts:611-693`）。
- 重构时间线：`9b01ac3d2` 2026-10-10 18:14:38 +0800（本 AC 落地）；`f19a95371` 2026-10-22 03:20:48 +0800（WorkerPool 接管状态，AC-914/GOAL-909）；`024f9d7f2` 2026-10-22 03:51:28 +0800（声明式处理单元，worker-driver 直接调用清零，AC-915）。
- **判据预验证（立案轮在 `/tmp` fixture 内完成，主检出代码零改动）**：新 criterion 文本在模拟修复后的 fixture 上 exit 0，在原始 fixture 上 exit 1 `CAUSE=no-root-path-missing`；六臂负控制分别为 `direct-mutation-remains` / `quick-death-not-recorded`（push 2）/ `quick-death-kind-lost` / `quick-death-not-recorded`（无 event）/ `handler-gone` / exit 3（删 `driver-filters.ts`）；`sh -n` 与 dash 执行均 exit 0。落地轮须在真实代码上重跑全部八臂，⛔ 不得把本预验证当作落地证据。


**落地轮读数（2026-12-05，任务 worktree `/home/yale/work/quay-worktrees/gap-ac356-single-mutator-carrier-stale-and-no-root-latch`，代码提交 `b3e012b0c`，goal store 自动提交 `47437711d`）**：

- **AC1(a)** `grep -n "root == null" -A2 -B2 plugin/scripts/driver-filters.ts` ⇒
  `1705:  if (root == null) return { id: write.id, ok: true, reason: write.reason, committed: false };`
  `1706:  return markNeedsHuman(root, write.id, write.reason, write.kind);`
  —— 签名已为 `root: string | null`；早返回在 `markNeedsHuman(` 之前。
- **AC1(b)** `applyTransition` 体内：`applyNeedsHumanTransition(` = **1**、`needsHumanResults.push(` = **1**、`.needsHuman.add(` = **0**、`.counts.set(` = **0**。全文 `grep -c 'applyNeedsHumanTransition(' plugin/scripts/worker-pool.ts` ⇒ 3（import 1 + 委托方法 1 + applyTransition 1），`grep -c 'needsHumanResults.push(' ` ⇒ 1。
- **AC1(c)** `grep -n "applyNeedsHumanTransition" plugin/scripts/worker-driver.ts` ⇒ **空输出**（exit 1，0 提及；死 import 已删）。
- **AC1 另** `grep -c "this.#retryState.needsHuman.add(\|this.#retryState.counts.set(" plugin/scripts/worker-pool.ts` ⇒ **0**。
- **AC2** `goal show AC-356 --json` 读回 criterion 与写入文本 `verbatim-equal: true`（8695 bytes）；`goal gate AC-356 --root . --json` 在代码提交前后**各一次**均为 `"verdict":"pass"`（exit 0）；`sh -n` exit 0；`sh`（dash）exit 0 且打印 `PASS: applyNeedsHumanTransition is the single needs-human transition owner …`。
- **AC3** `/tmp/ac356-fixture-base`（`git init -b develop`，拷贝三个 `plugin/scripts/*.ts` 后提交）逐臂 `cp -a` 后只改一处，跑 AC2 写进 store 的**同一文本**：
  (1) baseline ⇒ exit **0** / PASS；
  (2) 删 `root == null` 早返回 ⇒ exit **1** `CAUSE=no-root-path-missing`；
  (3) `applyTransition` 内加回 `this.#retryState.needsHuman.add(...)` ⇒ exit **1** `CAUSE=direct-mutation-remains … 1 time(s)`；
  (4) 加第二个 `needsHumanResults.push(...)` ⇒ exit **1** `CAUSE=quick-death-not-recorded … found 2 push(es)`；
  (5) quick-death handler 的 `kind` 改 `"retry-cap"` ⇒ exit **1** `CAUSE=quick-death-kind-lost`；
  (6) `event: "needs-human"` 改名 ⇒ exit **1** `CAUSE=quick-death-not-recorded`；
  (7) `id: "needs-human-terminal"` 改名 ⇒ exit **1** `CAUSE=handler-gone`；
  (8) 删 `plugin/scripts/driver-filters.ts` ⇒ exit **3** `NOT-EVALUATED: plugin/scripts/driver-filters.ts does not define applyNeedsHumanTransition yet`。
  ⛔ 主检出/工作树代码在这些臂中零改动（fixture 全在 `/tmp`）。
- **AC4** 词条保留读数（新文本 / 旧文本 `grep -c`）：`CAUSE=not-single-definition` 2/1、`CAUSE=kind-not-added` 1/1、`CAUSE=direct-mutation-remains` 2/2、`CAUSE=nongoal-moved` 3/5、`CAUSE=out-of-scope-edit` 1/1、`CAUSE=structural-scan-red` 1/1、`exit 3` 3/2；`s.startsWith("//")||s.startsWith("*")||s.startsWith("/*")` 注释剥离谓词 1 处（逐字保留）；`export function advanceRetryCap(` / `reconcileNeedsHumanWithDisk(` / `markNeedsHuman(` 各 1、`environment-fatal-halt` 2、quick-death 可观测断言（`needsHumanResults` 4 处、`event: "needs-human"` 1 处）。**词表差分（`diff` old vs new 的 `CAUSE=` 全量）唯一减少项 = `CAUSE=consumer-not-converged`（0/2）**，即 AC4 唯一允许删除的那条；其余全部保留，另新增 `body-hollowed` / `handler-gone` / `no-root-path-missing` / `not-converged` / `quick-death-kind-lost` / `retry-cap-drift` / `stale-import` / `stop-terminal-drift` / `transition-carrier-gone`。`oos=$(git diff --name-only develop...HEAD -- …)` 这一行 `diff` ⇒ **byte-for-byte IDENTICAL**。
- **AC5** `node --experimental-strip-types --test plugin/test/driver-filters.test.mjs plugin/test/worker-pool.test.mjs plugin/test/worker-pool-extension-point.test.mjs plugin/test/worker-driver.test.mjs` ⇒ `tests 264 / pass 264 / fail 0`。新增测试名：`⑥ memory-only 契约 — applyNeedsHumanTransition(state, null, …) 与无 root 的 dispatchOutcome 走同一 mutator`（✔ 0.63ms）：直接断言 `applyNeedsHumanTransition(state, null, …)` 返回 `committed:false` 且 latch/countsOverride 生效；并断言**不传 root** 的 `dispatchOutcome(<quickDeath.newlyNeedsHuman=true 事件>)` ⇒ `needsHumanResults` 恰 1 条、`{id, ok:true, committed:false}`、`pool.needsHuman(id) === true`。
- **AC6** `goal show AC-356 --json` ⇒ `status="achieved"`、`goal="GOAL-035"`、`longTerm=false`、`origin="继 GOAL-030~034 后第二阶段"`（与写入前逐字相同）；`git log -1 --format='%h %s' -- goals/AC-356-*.md` ⇒ `47437711d goals: AC-356 field:criterion,expect by cli:2604315`；`task get` ⇒ `{"id":"gap-ac356-…","status":"ready","goal_ac":"AC-356"}`。
- **AC7** `node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac356-single-mutator-carrier-stale-and-no-root-latch.md` ⇒ exit **0**（`1 total, 0 pass, 1 N/A-legacy, 0 fail`——该文件无 schema marker，legacy 形态不算 fail）；`node packages/quay/bin/quay.js task check gap-ac356-single-mutator-carrier-stale-and-no-root-latch --root . --json` ⇒ `{"gate":"execute->done","ok":true,"acTotal":7,"acChecked":7,"dodTotal":0,"dodChecked":0,"reason":"all AC and DoD checkboxes checked; eligible to move to done"}`。⚠️ 本版本 `task check` **没有 `missing` 键**（AC7 原文按旧输出形态写）；等价的可取假读数是 `ok:true` ∧ `acChecked === acTotal === 7`。

## ADR-007 dark axis

该轴仍暗,理由:本 diff 只改既有 driver 内部函数体（`applyNeedsHumanTransition` 增加 null 分支、`applyTransition` 合并两处实现）与一次**符号级** import 清理；`worker-driver.ts → driver-filters.ts` 的模块边仍在（同一 import 语句仍承载 `advanceRetryCap` / `reconcileNeedsHumanWithDisk` / `RetryState` 等符号），无新模块、无包边界或 import 图变化，`L_D`/`L_G` 读数不因本 diff 变化。

## Touches

- plugin/scripts/driver-filters.ts
- plugin/scripts/worker-pool.ts
- plugin/scripts/worker-driver.ts
- plugin/test/driver-filters.test.mjs
- plugin/test/worker-pool.test.mjs
- plugin/test/worker-pool-extension-point.test.mjs
- plugin/test/worker-driver.test.mjs
- goals/AC-356-结构护栏-applyneedshumantransition-是-retrystate-needshuman-count.md
- tasks/gap-ac356-single-mutator-carrier-stale-and-no-root-latch.md

## Blocker

**2026-12-06T13:38:01.334Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=spawn-mechanical-fan-in: fresh mechanical fan-in process failed: (node:2906228) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay/plugin/scripts/worker-driver.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /data/home/yale/work/quay/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)

- run_id：wk-prod-anchor
