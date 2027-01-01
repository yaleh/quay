---
id: gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance
title: runPromote 只重读 status 就往下走：并发已被 driver 推进时，一次 todo→ready 调用被当成 ready→done
  执行，失败信息还点名调用方从未触发的 acceptance gate
status: ready
labels:
  - gap
  - defect
  - lifecycle
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**现象**（2027-01-01 12:52，求值根 `/data/home/yale/work/wesep-js`）：一个 agent 调 `lifecycle_promote` 想把新建的任务推一步（todo→ready），得到的是 `{ok:false, reason:"no acceptance command defined (set with `quay task edit <id> --acceptance '<cmd>'`)", to:null}`，并在 `.quay/gate-events.jsonl` 里留下一条 **acceptance** gate fail。它据此判断「同一 verb 在两条路径上要求不同」——这个判断是错的。真实时间线（`.quay/task-status-events.jsonl` + gate-events 对得上）：

```
12:51:56.616   gap-cascade-metric-corrections  create            todo            (actor cli:5901)
12:52:15.103   gap-cascade-metric-corrections  promote           todo → ready    (actor promotion-driver / ready-pool-check --apply, commit 53f14e8)
12:52:16.380   gap-cascade-metric-corrections  gate=acceptance   fail            (actor quay-cli ← 调用方的 lifecycle_promote)
```

相隔 1.277 秒。调用方调 promote 时任务**已经是 ready**，于是 `runPromote` 走的是 ready 分支（委托 `runComplete` → acceptance gate），不是它以为的 todo→ready（dod gate）。它引作反例的那次 `ok:true` 是同日 `12:34:57` 对另一个任务的 **todo→ready**（dod pass，payload `{"from":"todo","to":"ready"}`）——两条不是同一条 lifecycle 边。

**机制**：`packages/quay/src/gate/lifecycle.ts` 的 `runPromote` 先 `client.taskGet(id)`，然后 `assertTransition(task.status, "forward")` + `legalForward(task.status)`，**按当前读到的 status 决定走哪条边**；status=ready 时直接委托 `runComplete`。调用方没有任何办法声明「我想走的是哪一条边」。

**影响**：
- 返回的错误指向一个调用方从未触发的 gate（acceptance），无法与「真的在推进这条边」区分 ⇒ 读的人会把机制关系推错（本条提案就是这么来的）。
- 更坏但更窄的情形：若该任务**有** acceptance 且它通过，一次只想「推一步」的调用会直接把任务做到 done —— 不需要额外授权，因为 `runComplete` 本来就允许 ready→done。
- 发生次数：1 次，有载体可查（上面三条记录）。

**明确不在范围内**：ready→done 缺 acceptance 时拒绝，是**正确**的 fail-closed，不改。

## Plan

1. `runPromote` 增加「调用方意图」入口：可选 `expectStatus`。**缺省时既有行为逐字不变**。给了 `expectStatus` 且实际 status ≠ 它 ⇒ 返回独立取值 `ok:false, to:null`，reason 具名形如 `already-advanced: expected todo but actual ready (by promotion-driver, 2027-01-01T12:52:15.103Z)`，**不进入任何 gate**（⛔ 不与「门失败」同形，硬规则 3b）。
2. 表层：MCP `lifecycle_promote` 与 CLI `quay promote` 增可选 `expectedStatus`；不传 ⇒ 行为不变（默认不变式）。
3. 文案：当 promote 委托到 `runComplete`、且该任务没有 acceptance meter 时，reason 开头加一句具名说明（形如「this promote advanced past todo→ready because the task was already ready; completing requires an acceptance meter」），让报错说出「边被谁走掉了」。

### 实现时的两处裁定（AC 之间的一处张力，如实记下）

- **AC3 的文案臂与 AC2/DoD 的「缺省路径逐字不变」冲突**：同一个 meterless+ready fixture，若无条件加那句说明，AC2 的 diff 就不为空、DoD 的「缺省路径行为差异为 0」就不成立。判据按两边都成立的读法落地——**说明只在调用方声明了意图（传了 `expectStatus` 且与实际一致）时加**：「哪条边被走了」这个问题只有声明了意图的调用方才存在；不声明的调用方保留原句**逐字不变**。AC3 的读数见下（声明 `expectedStatus=ready` 的同一 fixture）。
- **验收取值加了一个机器可读的判别位** `outcome:"already-advanced"`（`PromoteResult` 可选字段，仅此路径出现）：`ok:false + to:null` 与「门失败」同形，只靠 reason 前缀区分要靠调用方解析散文（硬规则 3）。

## AC

- [x] **复现臂**：fixture 里 status 已 ready，调 `runPromote({expectStatus:"todo"})` ⇒ 返回 `already-advanced`（含 actor 与时刻），且 **gate-events 里新增条数为 0**（证明它没进 acceptance gate）。

  读数（fixture 先用真实写入器 `appendTaskStatusEvent` 把 driver 的 todo→ready 落到 `<root>/.quay/task-status-events.jsonl`，因此 reason 里的 actor/时刻是**读出来的**，不是拼出来的）：
  ```
  ### AC1 repro: status=ready, expectStatus=todo, driver carrier present
  result: {"ok":false,"reason":"already-advanced: expected todo but actual ready (by ready-pool-check --apply, 2027-01-01T12:52:15.103Z)","to":null,"exitCode":1,"outcome":"already-advanced"}
  statusAfter: ready
  gateEvents: [] (count=0)
  ```
  套件内固定（`packages/quay/test/lifecycle-promote-expect-status.test.mjs`，9/9 pass）：
  `✔ AC1: expectStatus=todo on an already-advanced (ready) task ⇒ already-advanced, naming the actor and instant, with ZERO gate events`
  `✔ AC1: the guard also fires when the task is past the expected status entirely (done) — an answer, not an illegal-transition throw`
  `✔ AC1: a MATCHING expectStatus does not change behaviour — todo→ready still runs the dod gate and writes`
  `✔ AC1: an unreadable/absent carrier yields NO parenthetical rather than a guessed actor`
  端到端（真 CLI，非单元接缝）：
  ```
  $ quay promote LC-ES --expected-status todo          # LC-ES 状态已是 ready
  already-advanced: expected todo but actual ready     # exit 1，无 acceptance gate 事件
  ```

- [x] **不变臂**：同一 fixture，不传 `expectStatus` ⇒ 与改前逐字一致（贴改前/改后两次输出，diff 为空）。

  做法：同一 fixture（status=ready、无 acceptance meter、不传 `expectStatus`）分别跑 **develop 版的 `gate/lifecycle.ts`** 与 **本 worktree 版**，比整份结果 JSON + 状态 + gate 事件：
  ```
  $ git checkout develop -- packages/quay/src/gate/lifecycle.ts && node --experimental-strip-types /tmp/ac2-diff.mjs <develop 版路径> > before.json
  $ <恢复本 worktree 版>                                    && node --experimental-strip-types /tmp/ac2-diff.mjs <worktree 版路径> > after.json
  $ diff before.json after.json
  DIFF EMPTY (exit 0)
  ```
  两次输出逐字相同（各自 1 条 `acceptance:fail`、`to:null`、status 仍 ready）：
  ```
  {"result":{"ok":false,"reason":"no acceptance command defined (set with `quay task edit <id> --acceptance '<cmd>'`)","exitCode":1,"to":null},"statusAfter":"ready","events":[{"gate":"acceptance","verdict":"fail","actor":"quay-cli"}]}
  ```
  套件内固定：`✔ AC2: the SAME fixture without expectStatus is byte-identical — the delegated failure is runComplete's own, verbatim`（断言 `viaPromote.reason === runComplete(...).reason`，且 `outcome` 缺席）。

- [x] **文案臂**：任务无 acceptance 且 status=ready 时，委托到 `runComplete` 的失败 reason 含上面那句具名说明（贴输出）。

  读数（同一 meterless+ready fixture，调用方**声明** `expectedStatus=ready`）：
  ```
  ### AC3 copy: status=ready, no meter, expectStatus=ready (declared intent)
  result: {"ok":false,"reason":"promote walked ready→done, not todo→ready (you declared expectedStatus=ready; the task had already left todo); completing requires an acceptance meter — no acceptance command defined (set with `quay task edit <id> --acceptance '<cmd>'`)","exitCode":1,"to":null}
  statusAfter: ready
  gateEvents: ["acceptance:fail"] (count=1)
  ```
  门自己那句话被**追加**在后、没有被替换（meter 的 reason 是证据）。套件内固定：
  `✔ AC3: ready + no acceptance meter + declared intent ⇒ the failure reason NAMES the edge that was walked`
  `✔ AC3: the note is scoped to the meterless case — with a passing meter the same call completes and says nothing extra`

- [x] `node scripts/test.sh --for-task <本任务 id>` 通过，贴末 20 行。

  ```
  $ bash scripts/test.sh --for-task gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance --allow-thin
  EXIT=0
  ✔ M172 (DIR-108): the vendored dist bundle is a gitignored local build artifact (not git-tracked), and carries the createRequire banner (16.096744ms)
  ✔ M120: the stale raw bin/ + src/ vendor copies are gone (replaced by the bundle) (0.110317ms)
  ✔ M120: package-lock.json is gone and package.json is slimmed (no runtime dependencies) (0.167726ms)
  ✔ reads every present id, preserving INPUT order and the RAW file text (frontmatter included) (5.629789ms)
  ✔ a VANISHED id is skipped, not thrown — the set comes from caller bookkeeping, not the store (0.554281ms)
  ✔ an EMPTY id list and an ABSENT tasks dir both yield a measured empty result (0.468459ms)
  ✔ the reader body exists in EXACTLY one file — the canonical module (negative: a re-introduced copy fails) (66.765599ms)
  ✔ both consumers IMPORT the canonical reader and declare no local copy (1.602903ms)
  ℹ tests 99
  ℹ suites 0
  ℹ pass 99
  ℹ fail 0
  ℹ cancelled 0
  ℹ skipped 0
  ℹ todo 0
  ℹ duration_ms 3058.79195
  tmp-root-telemetry: root=/tmp/quay-suite-47975-xFSXAH created=4 reaped=4 leaked=0 evaluated=true
  ```
  本任务的测试文件在选中集里（`+ packages/quay/test/lifecycle-promote-expect-status.test.mjs`）。
  （首轮该门曾以 exit 3 `PREBUILT_DIST_STALE` NOT-EVALUATED 返回——那是构建产物过期，不是判据：补 `packages/*/build-dist.mjs` + `sync-vendor.sh --sync-dist` 后重跑得上面的读数。按硬规则 3b，exit 3 不当通过。）

## DoD

- 代码经 fan-in ff 落到 develop。
- 4 条 AC 的读数在任务体里（命令 + 输出），不是「已实现」。
- 不改 gate 判定本身；不放宽 acceptance 的 fail-closed 语义；`expectStatus` 缺省路径的行为差异为 0。

## Dark-axis record (ADR-007)

- L_G import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, gateLayerViolations=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root <worktree> --json` ⇒ `evaluated:true`, `verdict.ok:true`, files=884 edges=2948, exit 0，2027-01-01 本任务 worktree 实测，merge develop 之后）

本次改动只在既有 `gate/lifecycle.ts` / `cli/lifecycle.ts` / `mcp-handlers.ts` / `cli/help.ts` 上增加一个可选参数与其表层，**没有新增或移动模块、没有新增依赖边**——上面那条读数是这一断言的复跑命令，不是自证。

## Touches

- packages/quay/src/gate/lifecycle.ts
- packages/quay/src/cli/lifecycle.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/mcp-handlers.ts
- packages/quay/test/lifecycle-a1-transitions.test.mjs
- packages/quay/test/lifecycle-a2-complete-fail.test.mjs
- packages/quay/test/lifecycle-promote-expect-status.test.mjs
- tasks/gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance.md