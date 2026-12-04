---
id: gap-ac359-criterion-carrier-stale-workerpool-delegation
title: AC-359 结构判据仍测重构前的直接调用载体：重锚到 WorkerPool.dispatchExclusion 委托（单一计算点 +
  双消费者读同一值 + backoff 现场判定不变）+ 八臂负控制
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-359
---
## Finding

**本轮逐字实测（2026-12-05，主检出 `/data/home/yale/work/quay`，分支 `author`，`node packages/quay/bin/quay.js goal gate <id> --root . --json`）**：

```
AC-359 → "verdict": "fail"
  CAUSE=not-converged -- expected exactly 1 call to computeDispatchExclusion between the
  ready-pool and apply-filters steps (both consumers must read the same computed value), found 0
  CAUSE=structural-scan-red -- the scan above printed the specific CAUSE

AC-908（post-merge 同族判据）→ "verdict": "fail"
  CAUSE=not-converged -- expected exactly 1 computeDispatchExclusion call in the
  ready-pool..apply-filters window on develop, found 0
  CAUSE=window-scan-red -- the scan above printed the specific CAUSE
```

**当前树上被断言的量（逐一实测，不是推测）**：`worker-driver.ts` 的 ready-pool→apply-filters 窗口里
`workerPool.dispatchExclusion(` 恰 1 次、`computeDispatchExclusion(` 字面 0 次、`inFlightTasks()` 0 次；
绑定变量 `exclusion` 的 `.inFlight` 被两个消费者共读 2 次（`readyPoolCheck` 与 `makeFilterContext`）、
`.retryExhausted` 读 1 次；`worker-pool.ts` 的 `dispatchExclusion()` 方法内部对 `computeDispatchExclusion(`
恰调用 1 次并传入 `this.#retryState`；`driver-filters.ts` 里 `computeDispatchExclusion` 仍恰定义 1 次，
函数体无 `backedOff/isBackedOff`、无 `fs/spawn/await`，仍从 `running+coldInflight` 与
`retryState.needsHuman` 派生两半。⇒ **GOAL-036 断言的保证仍然成立；坏的是判据测的载体。**

**为什么上一次的修复没顶住（必答项）**：`goal-036-dispatch-exclusion-single-source`（done）在
`b97468d69`（2026-10-11 02:46:49 +0800）让 worker-driver 在窗口内直接调用 `computeDispatchExclusion`，
判据当时真绿。**11 天后** `gap-worker-pool-owns-retry-backoff-state`（done，AC-914）在
`f19a95371`（2026-10-22 03:20:48 +0800）新建 `WorkerPool`，把读面改成
`workerPool.dispatchExclusion(running, coldInflight)`（状态由类 `#retryState` 私有拥有、方法内部委托同一纯函数），
同一提交还把 `isBackedOff` 从 `driver-filters.ts` 迁到 `worker-pool.ts`。判据把「直接调用的字面量」钉成字符串
（还把窗口固定为 `apply-filters+400`，看不到 `makeFilterContext` 里对同一绑定值的第二次读），于是同一保证在新载体上读成红；
`isBackedOff` 那条「三符号至少在一个文件里」的子句也会在前一条通过后紧接着红（它现在只在 `worker-pool.ts` 里）。
GOAL-036 已 achieved 且无 `long-term: true` ⇒ 这两条 AC 离开复验域；ledger 里 AC-359 在 2026-10-22 之后
只有 2026-12-04 起的 7 条 fail（此前 0 次重跑），AC-908 的最后一次 pass 停在 2026-10-21——即重构后从未被独立复核。

**修法取舍（为什么重锚判据而不是把代码改回直接调用）**：
- ✗ 让 `worker-driver.ts` 再次直接调用 `computeDispatchExclusion`：需要把 `#retryState` 以可写引用或快照暴露到类外，
  与已 achieved 的 AC-914「状态由 WorkerPool 私有拥有、外部只能经方法转移」相抵，并给同一读面造出第二条平行入口。
- ✓ **把判据移到真承载者**：窗口内精确匹配 `workerPool.dispatchExclusion(` **或** `computeDispatchExclusion(`
  恰 1 次；新增两条更强断言——① 该次计算必须**绑定到一个值**，且两个消费者读同一个值的 `.inFlight` ≥2 次、
  `.retryExhausted` ≥1 次（把「两消费者读同一份轮起点快照」从散文变成可执行断言）；② 该次计算必须发生在
  `readyPoolCheck` 的 await **之前**（否则快照语义丢失）。`CAUSE=` 词表、exit 0/1/3 三态、backoff 的逐候选
  `Date.now()` 现场判定、越界文件 diff 检查逐字保留；`git diff` pathspec 行**逐字不动**（见去重）。

**同族清扫（硬规则 5b，按位置）**：`grep -rl 'computeDispatchExclusion' goals/` ⇒ 5 个文件；判据文本里带本类
「直接调用字面量」谓词的是 **AC-359 / AC-908** 两条（AC-361 已 superseded；AC-360 只断言测试文件里有 ≥2 次引用并跑两个
测试文件，与调用形态无关；GOAL-036 是 goal 记录本身）。AC-908 的同一谓词本轮一并实测为红，但**不在本任务范围**——
它的 criterion 另外跑 `driver-filters.test.mjs` 与 `worker-driver.test.mjs`，本轮实测 **3.83s（93 pass）+ 56.33s
（155 pass）≈ 60.16s**，而 goal gate 的缺省 deadline 是 **60000ms**（`DEFAULT_ACCEPTANCE_TIMEOUT_MS`）⇒
它即使改对谓词也会先撞 deadline；让它在生产 driver 下真正可评，需要给该 goal 记录声明 per-record `timeoutMs`
（store 读该字段，但 `goal write` 没有对应旗标，是一条独立的、需单独验收的写面决定）。故 AC-908 单独立案；
本任务把上述实测时长与修法写进 Finding，供下一轮直接采用，⛔ 不重复测。

<!-- dedup-ref -->
**去重与相邻工作**：声称 `goal_ac: AC-359` 的既有任务只有 `goal-036-dispatch-exclusion-single-source`（done，
本任务已说明它为何没顶住）；无 in-flight 的 AC-359 声明者。`gap-ac174-criterion-address-retired-goal-store-shim`
（ready）与 `gap-ac188-criterion-exec-paths-dead-and-carriers-frozen`（ready）也把本 AC 的 goals 文件列进 Touches，
但它们修的是 criterion 里那条指向已删 shim 的 `git diff` pathspec（与本任务的 dispatch-window 谓词是不同语句）；
本任务**逐字保留**该 pathspec 行，不做第三份重复修改；三者由调度器按 Touches 串行。
`task-granularity-advice.ts --touches <两个 goals 文件>` ⇒ `peers: []`（`goals/` 属非实质路径，不入重叠判定）⇒ 无合并候选。

## Execution notes

1. **取现状**：`node packages/quay/bin/quay.js goal show AC-359 --root . --json`，保存 `origin`（后续 ⛔ 不传 `--origin`，
   update 语义会保留它；传了就会覆盖 provenance）。
2. **写判据（走机件，⛔ 不手搓 `goals/*.md`）**：把下面 `## AC` AC1 里的新 criterion 原样存成临时文件 → `sh -n` 通过 →
   `node packages/quay/bin/quay.js goal write AC-359 --root . --criterion "$(cat <file>)" --expect '<新 expect>'`
   （`--expect` 由 CLI patch 支持；`--origin` 省略）。store 自动提交 `goals: AC-359 field:criterion`。
3. **读回**：`goal show AC-359 --json` 的 `criterion` 必须与写入文本逐字一致（YAML 用 `|` 块标量，往返无损——本轮已实测）。
4. **负控制**：在 `/tmp` 下建一个**新的空 git fixture 仓库**（`git init -b develop`），把当前 `plugin/scripts/{driver-filters,worker-driver,worker-pool}.ts`
   拷进去并提交；对每个臂 `cp -a` 一份副本后只改一处，再 `bash <criterion>`；⛔ 不改主检出的代码，⛔ 不用 `git checkout` 恢复。
5. **落盘范围**：只提交 `goals/AC-359-*.md`（store 自动提交）与本任务文件；⛔ 不含任何 `plugin/**`、`packages/**` 改动。

## AC

- [x] AC1 判据取真（生产载体，不是 fixture）：把下列新 criterion 通过 `quay goal write AC-359 --criterion ...` 写入 goal store，
      然后 `node packages/quay/bin/quay.js goal gate AC-359 --root . --json` ⇒ `"verdict":"pass"`（exit 0）；
      贴 `goal show --json` 读回的 criterion 全文与 gate JSON 原文。新 criterion 全文：
      ```bash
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
      ```
      新 expect 同步为：「exit 0 = 单一纯函数（driver-filters.ts 内唯一且纯、不含 backoff）+ WorkerPool.dispatchExclusion 是唯一读面并委托它 + dispatch 窗口内恰一次计算（`workerPool.dispatchExclusion(` 或 `computeDispatchExclusion(`）且发生在 readyPoolCheck await 之前 + 两个消费者读同一绑定值的 `.inFlight`(≥2)/`.retryExhausted`(≥1) + 逐候选新鲜 `Date.now()` backoff 不变 + 越界文件未动；exit 1 = `CAUSE=` 指明哪一项；exit 3 = computeDispatchExclusion 或 WorkerPool 委托尚未落地。」
- [x] AC2 判据在**真实接受侧**可执行：对 AC1 写入后 `goal show AC-359 --json` 读回的 criterion 临时文件跑 `sh -n` 与 `sh -c` 各一次 ⇒ 均 exit 0（接受侧是 `/bin/sh`→dash，⛔ 只验 bash 不算）；并跑 `evaluateCriterionAttribution(<stored>)` ⇒ `{evaluated:true, bare:[]}`（贴三条读数）。
- [x] AC3 判据能取假（八臂负控制，enumeration 不是布尔）：在 `/tmp` 新 git fixture（拷贝当前三个 `plugin/scripts/*.ts`，`git init -b develop`）上，逐臂 `cp -a` 后只改一处并运行新 criterion，期望：
      (1) baseline ⇒ exit 0；
      (2) 把 `worker-pool.ts` 的 `return computeDispatchExclusion(...)` 换成内联重派生 ⇒ exit 1 `CAUSE=delegation-not-single`；
      (3) 窗口内加第二次 `workerPool.dispatchExclusion(...)` ⇒ exit 1 `CAUSE=not-converged`（found 2）；
      (4) 把 `readyPoolCheck(..., exclusion.inFlight, ...)` 换成 `inFlightTasks()` ⇒ exit 1 `CAUSE=not-converged`（legacy 1）；
      (5) 在纯函数体内加 `isBackedOff` ⇒ exit 1 `CAUSE=scope-crept`；
      (6) 把 `retryExhausted: retryState.needsHuman` 换成 `new Set()` ⇒ exit 1 `CAUSE=not-deriving-both-inputs`；
      (7) 把计算挪到 `readyPoolCheck` await 之后 ⇒ exit 1 `CAUSE=not-converged`（before-readyPoolCheck）；
      (8) 删 `driver-filters.ts` 或 `worker-pool.ts` ⇒ exit 3 `NOT-EVALUATED`。
      逐臂贴 exit 码与首行 CAUSE/NOT-EVALUATED（共 8 条）。⛔ 不改主检出代码，⛔ 不用 `git checkout` 恢复。
- [x] AC4 没有削弱：`git diff` 本任务的 goals 记录时，删除侧只允许是 `const callCount=(window.match(/computeDispatchExclusion\(/g)||[]).length;` 及其 `callCount!==1` 判定；新增侧是 producer/ordering/bound/reads 四段；逐条 grep 证明原 `CAUSE=` 词表与 exit 码仍在：`grep -c 'CAUSE=not-single-definition\|CAUSE=scope-crept\|CAUSE=not-pure\|CAUSE=nongoal-moved\|CAUSE=out-of-scope-edit\|CAUSE=structural-scan-red'` 与 `grep -c 'exit 3'` 贴读数；且 `oos=$(git diff --name-only develop...HEAD -- packages/quay/src/gate packages/quay/src/goal-store.ts ...)` 这一行**逐字未改**（`git diff` 中该行不出现）。
- [x] AC5 读回与 provenance：`goal show AC-359 --json` 的 `status` 仍为 `achieved`、`goal` 仍为 `GOAL-036`、`origin` 与写入前逐字相同（贴前后两次 origin）；`git log -1 --format='%h %s' -- goals/AC-359-*.md` 指向本任务工作（store 自动提交的 `goals: AC-359 field:criterion`）。
- [x] AC6 同族记录未丢：在本任务 Finding 中已记录 AC-908 的同一谓词实测（fail，found 0）与运行时长（3.83s + 56.33s vs 60000ms deadline）；`grep -c '56.33s' tasks/gap-ac359-criterion-carrier-stale-workerpool-delegation.md` ⇒ ≥1（保证下一轮 AC-908 立案不必重测）。
- [x] AC7 任务自身合规：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac359-criterion-carrier-stale-workerpool-delegation.md` ⇒ exit 0；`node packages/quay/bin/quay.js task check gap-ac359-criterion-carrier-stale-workerpool-delegation --json` ⇒ `missing: []`（贴读数）。

## DoD

- **生产载体上的判据真的翻绿**：AC-359 的 criterion 在 goal store（`goals/AC-359-*.md`，不是 fixture）里被替换为上述文本，
  `goal gate AC-359` 在任务工作树内读两次均为 `pass`；同一文本随任务分支 fan-in 到 `develop`，下一轮 goal-driver
  在主线复跑**同一存储文本**（不是本任务重写的副本）时 ledger 尾部翻 pass——这条外部复核由 goal-driver 承担，
  本任务的责任是让 store 里那段可执行文本本身为真。
- **判据不是恒真**：AC3 的八臂逐条给出可区分读数（6 条带各自的 `CAUSE=`、2 条 `NOT-EVALUATED` exit 3）；
  若任何一臂没有按预期变红/变 exit 3，视为判据改错，⛔ 不得只贴 baseline 的绿。
- **只改判据载体，不改被它断言的保证**：`git diff --stat` 本任务落地只含 `goals/AC-359-*.md` 与 `tasks/<id>.md`；
  零 `plugin/**`、零 `packages/**`；`oos` pathspec 行逐字保留（把那条已删 shim 的重锚留给 in-flight 的
  `gap-ac174-*` / `gap-ac188-*`，⛔ 不抢第三份）。
- **可诊断**：每条失败路径同一行打 `CAUSE=` 到 stderr（attribution 谓词要求），`exit 0/1/3` 三态与原文一致；
  `NOT-EVALUATED` 只用于「computeDispatchExclusion / WorkerPool 委托尚未落地」，⛔ 不把「读不懂」伪装成 pass。
- **同族不遗漏也不重复**：AC-908 的同一谓词与运行时长读数写进 Finding（供下一轮单独立案），本任务不改它。

## Evidence

**立案轮读数（2026-12-05，主检出，供落地轮对照；落地轮在其后追加）**：

- `goal gate AC-359 --json` ⇒ fail，reason=`CAUSE=not-converged ... found 0`；`goal gate AC-908 --json` ⇒ fail，同型 cause。
- 新 criterion 在**当前离线树**上逐字运行 ⇒ exit 0（`PASS: computeDispatchExclusion is the single, pure, ...`）；
  与 fixture 内 baseline 一致。⇒ 落地要做的是把这段文本写进 goal store，不需要改任何代码。
- 八臂负控制（fixture 内实测，arm → exit / 首行）：
  ```
  baseline          exit=0
  drop-delegation   exit=1  CAUSE=delegation-not-single
  second-producer   exit=1  CAUSE=not-converged (found 2)
  legacy-refetch    exit=1  CAUSE=not-converged (legacy 1)
  fold-backoff      exit=1  CAUSE=scope-crept
  hollow-pure       exit=1  CAUSE=not-deriving-both-inputs
  late-compute      exit=1  CAUSE=not-converged (before readyPoolCheck)
  no-df / no-wp     exit=3  NOT-EVALUATED
  ```
- 接受侧与 attribution：`sh -n` exit 0；`sh -c`（dash）exit 0；`evaluateCriterionAttribution` ⇒ `{evaluated:true,bare:[]}`。
- 重构与时间线：`b97468d69` 2026-10-11T02:46:49+08:00（原判据绿）；`f19a95371` 2026-10-22T03:20:48+08:00
  （WorkerPool 接管读面，`isBackedOff` 同时迁入 `worker-pool.ts`）。ledger：AC-359 在 2026-10-22 后仅 2026-12-04 起
  的 7 条 fail（其余 87 条在此前）；AC-908 的末次 pass = 2026-10-21。
- AC-908 运行时长：`driver-filters.test.mjs` 93 pass / 3.83s；`worker-driver.test.mjs` 155 pass / 56.33s；
  合计 60.16s > `DEFAULT_ACCEPTANCE_TIMEOUT_MS`=60000ms ⇒ 单独立案时须同时决定 per-record `timeoutMs`。

**落地轮读数（2026-12-05，worktree `/data/home/yale/work/quay-worktrees/gap-ac359-criterion-carrier-stale-workerpool-delegation`）**：

- **AC1（生产载体）**：`goal write AC-359 --criterion "$(cat criterion)" --expect "$(cat expect)"` ⇒ `wrote AC-359`（store 自动提交
  `982fcef01 goals: AC-359 field:criterion,expect by cli:2647700`）；读回 criterion 与写入文本逐字一致（仅差一个文件尾换行，
  `$(cat)` 已剥离）；`goal gate AC-359 --root . --json` **连跑两次均 `"verdict":"pass"`、exit 0**（`treeSha=7ab4c2c2…`）。
- **AC2（接受侧）**：对读回文本 `sh -n` ⇒ exit 0；`sh -c`（`/bin/sh`→dash）⇒ exit 0 并打印 `PASS: …`；
  `evaluateCriterionAttribution(<stored>)` ⇒ `{"evaluated":true,"bare":[]}`。
- **AC3（八臂负控制，/tmp 新 `git init -b develop` fixture，`cp -a` 逐臂只改一处，跑读回的同一 criterion 文本）**：
  ```
  baseline          exit=0  PASS: computeDispatchExclusion is the single, pure, round-start source …
  drop-delegation   exit=1  CAUSE=delegation-not-single (found 0)
  second-producer   exit=1  CAUSE=not-converged (found 2)
  legacy-refetch    exit=1  CAUSE=not-converged (inFlightTasks() 1 time)
  fold-backoff      exit=1  CAUSE=scope-crept
  hollow-pure       exit=1  CAUSE=not-deriving-both-inputs
  late-compute      exit=1  CAUSE=not-converged (computed BEFORE readyPoolCheck)
  no-df             exit=3  NOT-EVALUATED: plugin/scripts/driver-filters.ts …
  no-wp             exit=3  NOT-EVALUATED: plugin/scripts/worker-pool.ts …
  ```
  ⛔ 未改主检出代码、未用 `git checkout` 恢复（全部在 `/tmp` fixture 副本上）。
- **AC4（没有削弱）**：`git diff c4dd611da HEAD -- goals/AC-359-*.md` ⇒ 36 insertions / 12 deletions；原
  `CAUSE=not-single-definition|scope-crept|not-pure|nongoal-moved|out-of-scope-edit|structural-scan-red` 六词表计数 = **9 行**，
  `exit 3` 计数 = **4**。`oos=$(git diff --name-only develop...HEAD -- …)` 行 **0 次出现在 diff** 中（`git diff … | grep -c '^[-+].*oos='` = 0），
  且与写入前逐字相同（`diff` 无输出）。
  **⚠️ 落地轮发现并处理的一处规格/载体不一致**：任务体 AC1 给的 criterion 快照里 `oos` pathspec 仍写
  `packages/quay/src/goal-store.ts`（已删 shim），但 store 里该行早在立案前 1 小时已被 `761971b84`（2026-12-04 23:19:53，
  「重锚 24 条 goal 记录的 goal-store 地址（AC-911 删除 src-root shim 后未扫 goal criterion）」）改为现存的
  `packages/quay/src/core/goal-store.ts`。若逐字照抄 AC1 快照会把 pathspec 退回死地址（等于让本 guard 停止保护真的 store 文件，
  与 AC4「逐字未改」及去重段「本任务逐字保留该 pathspec 行」相反）。⇒ 落地按任务意图**保留现存 live 行逐字不动**，
  只写入 AC1 的其余新增谓词（producer/ordering/bound/reads + not-deriving-both-inputs + 3-way symbol 存在性 + `+1200` 窗口）；
  本任务未做第三份 shim 重锚（留给 `gap-ac174-*` / `gap-ac188-*`）。
- **AC5（provenance）**：写入前后 `origin` 均 `"用户 2026-10-11 批准三轨①"`；`status=achieved`、`goal=GOAL-036` 未变；
  `git log -1 --format='%h %s' -- goals/AC-359-*.md` ⇒ `982fcef01 goals: AC-359 field:criterion,expect by cli:2647700`。
- **AC6**：本 Finding 保留 AC-908 同谓词实测（fail, found 0）与 `3.83s + 56.33s ≈ 60.16s > 60000ms` 读数；
  `grep -c '56.33s' tasks/gap-ac359-criterion-carrier-stale-workerpool-delegation.md` = 3。
- **AC7**：`task-schema-check.ts` ⇒ `1 total, 0 pass, 1 N/A-legacy, 0 fail`、exit 0；`task check --json`（status=ready 走
  execute->done）识别 `acTotal=7`；同源 shape judge `artifactsComplete(body)` ⇒ `complete:true, missing:[]`（native done 面
  不投影 `missing` 字段，故 `missing:[]` 取自共享判定核本身）。

## ADR-007 dark axis

该轴仍暗，理由：本任务只改 goal store 中一条 AC 的 `criterion`/`expect` 文本（判据语义与载体选择），
不改任何模块依赖图、包边界或 import 边，`L_D`/`L_G` 不变；被断言的生产代码（`driver-filters.ts` /
`worker-driver.ts` / `worker-pool.ts`）一行不改。

## Touches

- `goals/AC-359-结构护栏-computedispatchexclusion-是-inflight-retryexhausted-的唯一纯.md`
- `tasks/gap-ac359-criterion-carrier-stale-workerpool-delegation.md`
