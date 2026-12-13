---
id: gap-fan-in-lock-recheck-worktree-absent-already-landed
title: fan-in 持锁后复核 worktree：缺失且 merge target 上任务已 done ⇒ landed-already；未 done
  ⇒ worktree-absent（消除 ENOENT 红步与重复 suite）
status: ready
labels:
  - gap
  - defect
  - fan-in
  - driver
parent: null
children: []
extra: {}
depends_on:
  - gap-orphan-already-landed-third-state-and-outcome-timestamps
---
## Finding

**双 fan-in 的 ENOENT 红步**：2026-12-13 的 `gap-routine-semantic-dedup-scan-parseargv-six-contracts`，一次 fan-in 在 13:51:15Z 起等锁 13 分钟、13:51:40Z merge-develop 成功后于 14:07:26Z 完成 flip/ff/cleanup；另一次同名 fan-in 在 14:07:52Z 拿到锁时 worktree 已被 cleanup 删除，`merge-develop` exit 128：`fatal: cannot change to '/data/home/yale/work/quay-worktrees/gap-routine-semantic-dedup-scan-parseargv-six-contracts': No such file or directory`；14:10:56Z 又重复一次。

`plugin/scripts/worker-fan-in.ts:3965`（`acquire-fan-in-lock`）与 `:4345`（`merge-develop`）之间没有 worktree/已落地复核；锁等待实测可达 10–25 分钟，足以让赢家把 worktree 清掉。后果是红色 step、重复 suite 尝试与台账噪声（不是任务失败，但会误导 triage）。

**成本**：约 1 小时。

### 改法

在 `acquire-fan-in-lock` 成功之后、`merge-develop` 之前加复核：

- `fs.existsSync(worktree) === false` 时，读 `fetchTaskStatusAtRef(root, mergeTarget, task)`（`plugin/scripts/task-schema.ts` 已有单一实现）：
  - status === `done` ⇒ 返回独立 verdict `landed-already`，带 `landedSha = git rev-parse <mergeTarget>`，不跑 suite、不写红色 step；
  - 其它/读不出 ⇒ `fail("worktree-absent", {reason})`，reason 点名 worktree 与 status（读不出写 not-evaluated）。
- 正常路径（worktree 存在）逐字不变；cleanup 与 release-lock 不动。

### 负控制（若判据为假则结果不同）

- worktree 存在 ⇒ 走原 `merge-develop` 路径，suite 照跑。
- worktree 缺失 + task 非 done/读不出 ⇒ `worktree-absent`，不得判 `landed-already`，也不得判 suite-red。
- merge target 为 goal 分支时同样用 `resolveTaskMergeTarget`，不得硬编码 develop。

### 验证读数

- 夹具：锁被占 + 等锁期间 worktree 被删除 + task done ⇒ step trace 中无 `merge-develop`、verdict=`landed-already`；不出现 `exit 128`。
- 负控制夹具：worktree 缺失 + task ready ⇒ `worktree-absent`（贴 reason）。
- `node --test plugin/test/worker-driver-fan-in-s06.test.mjs` 贴 tests/pass/fail。

#### 落地实现（2026-12-13，本 worktree 实跑）

词表：`export type MechanicalFanInOutcome = "landed" | "landed-already" | "red";`（`plugin/scripts/worker-fan-in.ts`）
——`landed-already` 是**独立取值**，另配 `isLandedFanInOutcome()` 单一谓词供 driver 的落地判定 / `--mechanical-fan-in`
出口码 / `spawnMechanicalFanIn` 的输出解析共用（⛔ 不在各处再写 `outcome === "landed"`）；`worktree-absent` 是
`outcome:"red"` 下的**具名 step**（`verdict.step` / `step`），不是第四种 outcome。

**DoD 实数（同一夹具真跑两次 fan-in，第一次走完整链 flip/ff/cleanup，第二次排在同一把锁后面）**：

```
FIRST  RESULT: {"outcome":"landed","step":null,"landedSha":"b1bd0d3da4c8b5281f54c43bdbce75c4717a8297"}
SECOND RESULT: {"outcome":"landed-already","step":null,"landedSha":"b1bd0d3d…","suiteOutcome":null}
worktree exists after both: false
STEP TRACE second-run (.quay/fan-in-gap-mfh-second-run.log):
{"step":"acquire-fan-in-lock","exit":0,"wall_ms":3350,"ok":true}          ← 等锁 3350ms（赢家跑完整链）
{"step":"worktree-recheck","exit":0,"wall_ms":9,"ok":true,"verdict":"landed-already",
 "worktreePresent":false,"statusAtTarget":"done","mergeTarget":"develop","landedSha":"b1bd0d3d…"}
{"step":"release-fan-in-lock","exit":0,"wall_ms":4,"ok":true}
```

第二次的 step trace 里**没有** `merge-develop`、**没有** `exit 128`、**没有** suite 步（对照：第一次的 trace 有
`merge-develop` → … → `cleanup` → `release-fan-in-lock` 全链）。

**负控制实数（worktree 缺失 + mergeTarget 上 status=ready）**：

```
RESULT: {"outcome":"red","step":"worktree-absent","verdict":{"step":"worktree-absent","verdict":"failed",
 "exitCode":null,"summary":"worktree absent at fan-in start: /tmp/mechfanin-evidence-absent-…/wt
 (task status at develop: ready)"},"suiteOutcome":null}
{"step":"worktree-recheck","exit":1,"ok":false,"verdict":"worktree-absent","worktreePresent":false,
 "statusAtTarget":"ready","mergeTarget":"develop","reason":"worktree absent at fan-in start: … (task status at develop: ready)"}
```

status 读不出（`git show develop:tasks/<id>.md` 失败）⇒ 同上红步，reason 写 `not-evaluated`（⛔ 缺值不得当 done）。

**测试读数**：`node --test plugin/test/worker-driver-fan-in-s06.test.mjs` ⇒ `# tests 15 / # pass 15 / # fail 0`
（新增 4 个：事故回放 / 非 done / 状态读不出 / worktree 在位路径逐字不变）。

**AC4 读数**：`bash scripts/test.sh --for-task gap-fan-in-lock-recheck-worktree-absent-already-landed --allow-thin`
⇒ **exit 0**，`# tests 180 / # pass 179 / # fail 0 / # skipped 1`；其中新增的 4 个用例全绿：

```
✔ AC1/AC3 … 事故回放：等锁期间 worktree 被删 + mergeTarget 上已 done ⇒ landed-already，⛔ 无 merge-develop / ⛔ 无 exit 128 / ⛔ 不跑 suite (93.3ms)
✔ AC2 (负控制) — worktree 缺失 + mergeTarget 上非 done ⇒ worktree-absent（⛔ 不得判 landed-already、⛔ 不得判 suite 红） (73.5ms)
✔ AC2 (负控制) — status 读不出 ⇒ worktree-absent 的 reason 写 not-evaluated（⛔ 缺值不得当 done） (82.8ms)
✔ AC2 (负控制) — worktree 在位 ⇒ 原路径逐字不变（⛔ 即使 mergeTarget 上 status=done 也不提前判 landed-already） (50.7ms)
```

**生产入口读数（fresh 进程 = driver 实际用的那条路）**：`worker-driver.ts --mechanical-fan-in --task gap-mfh
--worktree <已删> --root <repo> --json`（夹具任务在 develop 上已 done）⇒

```
EXIT: 0
OUTCOME: landed-already | step: null | landedSha: 45e8066f5ce790f655f1849612a0aaa4c494f18e
```

即：出口码按「是否已落地」给 0（`isLandedFanInOutcome`），而 stdout 里写下的仍是**原始取值** `landed-already`
（⛔ 不被折成 `landed`，⛔ 不被 `spawnMechanicalFanIn` 的输出解析判成 `parse-mechanical-fan-in`）。

## AC

- [x] AC1 持锁后复核 worktree，产出 `landed-already` / `worktree-absent` 两个独立 verdict。
- [x] AC2 负控制：worktree 缺失 + 非 done 不得 `landed-already`；worktree 存在路径逐字不变。
- [x] AC3 事故回放：双 fan-in 夹具的第二次不再产生 `merge-develop exit 128`（贴 step trace）。
- [x] AC4 `scripts/test.sh --for-task gap-fan-in-lock-recheck-worktree-absent-already-landed` exit 0。

## DoD

REAL LANDING：在同一夹具上实际跑两次 fan-in（第二次等锁期间删 worktree），第二次以 `landed-already` 或 `worktree-absent` 收敛，且 step trace 无 ENOENT。

- [x] AC1–AC4 通过并贴读数。
- [x] 新增 verdict 不并入既有词表（不得把 `landed-already` 写成 `landed`，硬规则 3b）。

## ADR-007 暗轴读数

- L_G archguard(package scope): cycles=0 maxScc=1
  （出处 `archguard_detect_cycles projectRoot=/data/home/yale/work/quay`，scope `b4f87b21`，`evaluated:true`；
  该快照 generatedAt 2026-12-13T13:56Z 早于 HEAD ⇒ 自带 stale 标注。本任务只在 `worker-fan-in.ts` 加一个
  持锁后复核分支 + 一个导出谓词，未新增模块、未新增跨包依赖边。）

## Touches

- tasks/gap-fan-in-lock-recheck-worktree-absent-already-landed.md
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver-fan-in-s06.test.mjs
