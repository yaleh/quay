---
id: gap-ac1087-carrier-derivation-version-invalidation
title: AC-1087：修好的 kill 谓词修不到旧谓词已折进载体的假 kill —— 载体是 resume-only
  且无派生版本，AC-1112（1.2ms 的 capability 拒绝）与 AC-927 的 killCount
  永久留存，谓词落地后判据仍红（须加派生版本失效 + 真台账重折）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
depends_on:
  - gap-meta-applygoaleventtocalibration
goal_ac: AC-1087
---
## Proposal

AC-1087 的判据在本检出**仍红**，但这次的红不是「谓词写错了」——谓词已经在一个在飞任务里修好了，**却修不到旧谓词已经折进载体的历史数据上**。本轮实测（2026-12-30 06:43 +0800，本检出 `--root .`，不是转述）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json
EXIT=1
{"acRecords":432,"measured":173,"judged":188,"undeclaredKill":1,"over60":0,
 "bad":["AC-1112 was killed at the gate bound (criterion-capability-unevaluable: criterion refused BEFORE execution — it is not) and declares no timeoutMs"],
 "violations":[{"id":"AC-1112","arm":"undeclared-kill","file":"AC-1112-a-record-whose-criterion-spawns-a-child-process-must-be-refu.md"}],
 "producedBy":"goal-store:append-hook","ledgerBytesScanned":319519137,
 "carrierUpdatedAt":"2026-12-29T22:30:26.981Z","unreadableRecords":[],"orphanEntries":0}
```

载体里 AC-1112 的条目：`maxDurationMs=1.204442`、`durationSamples=4`、`killCount=4`、`lastKillReason="criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: plugin/test/goal-ac-timeoutms-admission.test.mjs (does not resolve …)"`。**1.2ms 不可能是 60000ms 界的击杀**；那条 reason 里唯一的 "timeout" 记号来自它自己 criterion 的文件名 `goal-ac-timeoutms-admission.test.mjs` —— 判定器拿无锚子串 `/timeout|SIGKILL|spawn/i` 去匹配**被回显的任意 criterion 文本**，是硬规则 2（按位置判定，不按关键词）的典型违例。

### 上一轮的修为什么没让这条 AC 变真（两条实测，⛔ 不是推理）

谓词本身已经在 **`gap-meta-applygoaleventtocalibration`**（`goal_ac: AC-1087`，status `ready`）里改成 cause-first / 表头锚定并提交在 worktree `/data/home/yale/work/quay-worktrees/gap-meta-applygoaleventtocalibration` @ `f14d69608`「fix(goal-ac-cost-calibration): decide a gate-bound kill structurally, not by keyword」（worktree clean、领先 develop 2 个提交、`ps` 查无存活 `quay-task-worker`、代码尚未进 develop）。**本任务不重实现那个谓词。** 关键是：即使它落地，判据仍然红 ——

- **E2（谓词已修 + 载体原样）**：拿 worktree 里**已修好的** checker 读**生产载体原件**（临时根 + `goals/` symlink + 载体副本）⇒ `EXIT=1`、`undeclaredKill:1`、仍点名 AC-1112。
- **E1（谓词已修 + 重折载体）**：同一份已修代码，对**真台账副本**（319,553,460 字节）冷跑 `openAcCostCalibration`（2.48s、184 entries）⇒ AC-1112 `killCount:0`、AC-927 `killCount:0`，checker `EXIT=0`、`undeclaredKill:0`、`over60:0`。

⇒ **改对谓词是必要不充分的**。载体是 resume-only 派生状态：`openAcCostCalibration` 只在 `loaded.ledgerBytesScanned <= size` 时续读（`goal-ac-cost-calibration.ts:457`），**从不重折已折过的字节**；`GOAL_AC_COST_CALIBRATION_SCHEMA` 是常量，谓词变更**不触发任何失效**。而 `killCount` 单调 ⇒ 旧谓词写下的假 kill 永久留存，除非有人手工删掉整个载体。doc 注释里那句「the carrier is DERIVED — the next `openAcCostCalibration` re-folds every byte the failed write left behind」只对**续读点之后**的字节成立，对已经折过的不成立。

**同一缺陷的第二个实例（当前被掩盖）**：AC-927 条目 `killCount=52`、`maxDurationMs=2054.5`，其 `lastKillReason` 同样是 capability 拒绝；它之所以没报红，是因为上一轮按那个假 kill 给它声明了 `timeoutMs: 60000`。⇒ 上一轮那 19 条声明里至少这一条是**被假 kill 逼出来的纸面声明**；E1 重折后它 `killCount` 归 0 而 `maxDurationMs` 不变（约 2054），说明清掉的是误判、不是耗时读数。

这是 AC-1087 要消灭的「静默摆动」的**镜像形态**：仪器被修正了，却清不掉旧仪器已经写下的读数。所以本任务补的是**载体的派生版本**，不是谓词。

<!-- dedup-ref --> 关联但不重复（合并候选判定 = **separate**）：`gap-meta-applygoaleventtocalibration`（在飞 `ready`）拥有**折叠期判定谓词**；本任务拥有**派生状态的可失效性**（载体带派生版本、谓词变更触发整段重折、生产载体按真实台账重建）。两者验收独立且各自可假：它的判据只跑纯 fold 函数（`cal={acs:{}}` 两条样本），我的判据读**真实载体 + 真实台账**。`task-granularity-advice.ts --root . --touches packages/quay/src/core/goal-ac-cost-calibration.ts` 返回 `peers:[{id:"gap-meta-applygoaleventtocalibration",status:"ready",sharedFiles:["packages/quay/src/core/goal-ac-cost-calibration.ts"]}]` ⇒ 共享同一模块，故 `depends_on` 它（谓词必须先落地，否则重折仍会把 AC-1112 折成 kill），但**不并入**：它的 AC/DoD 已勾且 worktree clean/已提交，改它的 scope 会与调度器赛跑并作废已产出的证据。测试文件刻意另开 `plugin/test/goal-ac-cost-calibration-derivation.test.mjs`，把与它的 Touches 重叠面压到只剩那一个模块。

## Plan

1. **给载体一个派生版本**（`packages/quay/src/core/goal-ac-cost-calibration.ts`，与 fold 函数同一模块同一提交）：新增 `GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION`，写进载体字段 `derivation`。⛔ 不与 `schema` 混用：schema 回答「这是不是这个载体」，derivation 回答「这份载体的字节是哪一版谓词折出来的」；混用会让既有的 `foreign-schema` 四态臂开始谎报（硬规则 3b）。
2. **版本落后即整段重折**：`openAcCostCalibration` 在 `loaded.derivation !== DERIVATION_VERSION` 时走**既有**冷重建路径（从 0 起、复用已有 checkpoint/可中断语义），⛔ 不新造第二条重折路径。版本相同 ⇒ 仍按 `ledgerBytesScanned` 续读，**增量 O(1) 不得退化成每轮全扫**（AC4 的负臂钉住这一点）。
3. **谓词版本纪律**：在 fold 函数旁写明「`isGoalAcCostKill` 语义一改，必须 bump `DERIVATION_VERSION`」，并让常驻测试把这个配对钉住（改语义不 bump ⇒ 红）。建议形状：把 `isGoalAcCostKill` 的源码摘要（或一组固定 reason 的判定向量摘要）按版本登记在测试里，谓词一改而版本未变 ⇒ 摘要比对失配。
4. **先落地谓词（⛔ 不重实现）**：`grep -c isGoalAcCostKill packages/quay/src/core/goal-ac-cost-calibration.ts`；若为 0，把 `f14d69608` 的改动并入（cherry-pick 或等价 rebase），**逐字沿用**它已实测过的 cause-first + 表头锚定实现，不重写判定语义。
5. **真实生产载体重建**：让生产载体 `derivation` 落后（或移除载体），经真实生产路径 `node --experimental-strip-types packages/quay/bin/quay.ts goal check --stale-pass --sweep --budget 0 --root .` 重建；核 AC-1112 / AC-927 的 `killCount` 归 0。若 dist 落后于源码（`PREBUILT_DIST_STALE`），先在 worktree 内做真实 build 后复跑，⛔ 不放宽门。
6. **反例**：载体副本 `derivation` 改小且保留 AC-1112 假 kill 条目 ⇒ 重折后归 0；同版本副本再追加 1 行无关事件 ⇒ 只折那 1 行。

## AC

- [x] 1. 主判据（生产面）：`node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json` ⇒ **exit 0**，且 JSON 里 `undeclaredKill:0`、`over60:0`、`bad:[]`、`producedBy` 非空；必须 `--root .` 读本检出的真 `goals/` 与真 `.quay/gate-events.jsonl`（⛔ 不接受 fixture 根，⛔ 不接受手改的载体 JSON）；贴命令与完整 JSON。
- [x] 2. 载体带派生版本：`grep -c 'GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION' packages/quay/src/core/goal-ac-cost-calibration.ts` ≥ 2（定义 + 判等使用点），且 `node -e 'const c=require("./.quay/goal-ac-cost-calibration.json");console.log(JSON.stringify({derivation:c.derivation,schema:c.schema,producedBy:c.producedBy}))'` 的 `derivation` 等于该常量；贴 grep 计数 + 载体三字段。
- [x] 3. 失效臂（正）：复制生产载体到临时根，把副本 `derivation` 改小**并保留** AC-1112 的假 kill 条目 ⇒ 调 `openAcCostCalibration` 后该副本里 AC-1112 的 `killCount` 为 0、`producedBy` 变成 `goal-store:ledger-rebuild`；贴 before/after 两份条目 JSON（before 必须实测 `killCount>0`，否则本臂是空转）。
- [x] 4. 续读臂（负，增量没被退化）：取一份 `derivation` **相同**的载体副本，向其 `gate-events.jsonl` 追加 1 条新 id 的 goal 行（带 `durationMs`）⇒ `openAcCostCalibration` 后 `Object.keys(cal.acs).length` 恰好 +1，且 `cal.ledgerBytesScanned` 等于新文件字节数；贴追加前后条目数、`ledgerBytesScanned` 与文件 size。⛔ 若这一臂需要整段重扫才通过，说明失效判据写错（把 O(1) 增量退化成每轮全扫）。
- [x] 5. 谓词版本纪律可取假：把 `isGoalAcCostKill` 退回无锚子串语义 `/timeout|SIGKILL|spawn/i` 而**不**改 `DERIVATION_VERSION` ⇒ `node --no-warnings --experimental-strip-types --test plugin/test/goal-ac-cost-calibration-derivation.test.mjs` **exit 非 0**；随后恢复谓词并把 `DERIVATION_VERSION` +1、同步登记新的摘要/向量 ⇒ exit 0；贴两次 exit code 与失败臂的断言文本。
- [x] 6. 假 kill 已从生产载体清零且真实耗时未被误删：生产载体里 AC-1112 与 AC-927 均 `killCount:0` 且 `lastKillReason` 为空串，同时 AC-927 的 `maxDurationMs` 仍在 2000–2100ms 区间（≈2054，未被顺手删掉）；贴两份条目 JSON。
- [x] 7. 判据未被放宽：本任务的改动不触碰 `goals/AC-1087-*.md`（`git diff <merge-base>...HEAD --name-only -- goals/` 不含该文件），且 `grep -c '60%' goals/AC-1087-*.md` ≥ 4、`grep -c 'no timeoutMs' goals/AC-1087-*.md` ≥ 1、`grep -c 'goal-ac-cost-calibration' goals/AC-1087-*.md` ≥ 1；贴 diff 路径清单与三条 grep 计数。
- [x] 8. 门与泳道：`bash scripts/test.sh --for-task gap-ac1087-carrier-derivation-version-invalidation --allow-thin` ⇒ exit 0，且运行日志里出现 `plugin/test/goal-ac-cost-calibration-derivation.test.mjs` 的**实际执行行**（证明新测试被收进泳道，而不是只躺在盘上）；贴 exit code 与该行。

## DoD

- 判据在本检出 `--root .` exit 0，且这个绿是**测量**：AC3（版本落后 ⇒ 重折）与 AC4（版本相同 ⇒ 续读）互为负控制，任一臂回归都会以「假 kill 回来」或「每轮全扫」的形式变红 —— 不是「我跑了一次绿了」。
- 生产载体由**真实生产路径**（`goal check --stale-pass --sweep --budget 0` + 真台账）重建并读回，⛔ 不是手改 JSON、不是 fixture 注入（DIR-026 Reading A：载体由真实生产路径写出、被检查器读回；fixture 链必要不充分）。
- 派生版本机制存在且是唯一入口：谓词语义变更必须 bump，常驻测试可假（AC5 两次反向读数在案）。
- `goals/AC-1087-*.md` 的 criterion 未被放宽：diff 为空，且两条臂的 60% / 无 timeoutMs 文字仍在。
- 全量门不因此变红，新测试被 `scripts/test.sh` 收进泳道。

## Evidence

全部读数 2026-12-30（+0800），worktree `/home/yale/work/quay-worktrees/gap-ac1087-carrier-derivation-version-invalidation` @ 实现提交 `8781f97af`，生产面读的是本检出 `--root .`。

**AC1 — 生产判据**

```
$ cd /data/home/yale/work/quay && node --no-warnings --experimental-strip-types plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json
EXIT=0
{
  "acRecords": 432, "measured": 174, "judged": 184,
  "undeclaredKill": 0, "over60": 0, "bad": [], "violations": [],
  "producedBy": "goal-store:ledger-rebuild",
  "ledgerBytesScanned": 319658045,
  "carrierUpdatedAt": "2026-12-29T23:09:35.589Z",
  "unreadableRecords": [], "orphanEntries": 0
}
```

**AC2 — 载体派生版本**

```
$ grep -c 'GOAL_AC_COST_CALIBRATION_DERIVATION_VERSION' packages/quay/src/core/goal-ac-cost-calibration.ts   # (worktree source)
6
$ node -e 'const c=require("./.quay/goal-ac-cost-calibration.json");console.log(JSON.stringify({derivation:c.derivation,schema:c.schema,producedBy:c.producedBy}))'
{"derivation":1,"schema":1,"producedBy":"goal-store:ledger-rebuild"}
```

**AC3 — 失效臂（生产载体副本 + 生产台账 symlink；`derivation` 0）**

```
before.acs[AC-1112] = {"maxDurationMs":1.2044420000001992,"durationSamples":6,"killCount":6,"lastKillReason":"criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: plugin/test/goal-ac-timeoutms-admis","lastKillAt":"2026-12-29T22:51:39.988Z","declaredTimeoutMsAtKill":null,"updatedAt":"2026-12-29T22:51:39.988Z"}
after.acs[AC-1112]  = {"maxDurationMs":1.2044420000001992,"durationSamples":7,"killCount":0,"lastKillReason":"","lastKillAt":null,"declaredTimeoutMsAtKill":null,"updatedAt":"2026-12-29T23:08:06.637Z"}
after producedBy    = "goal-store:ledger-rebuild" derivation = 1
after on-disk       = {"maxDurationMs":1.2044420000001992,"durationSamples":7,"killCount":0,...}
```

**AC4 — 续读臂（生产载体副本 + 截到 `ledgerBytesScanned` 的真台账副本 + 1 条新 id 行）**

```
entries before = 184  after = 185  delta = 1
ledgerBytesScanned = 319658279  ledger size = 319658279  equal = true
AC-9999 entry = {"maxDurationMs":42.5,"durationSamples":1,"killCount":0,...}
already-folded real kill (AC-1054) killCount = 41 -> 41   (a full re-scan would have doubled it)
carrier meta = {"derivation":1,"producedBy":"goal-store:ledger-rebuild"}
```

**AC5 — 谓词↔版本配对，两次反向读数**

```
# 谓词退回 /timeout|SIGKILL|spawn/i 且不改 DERIVATION_VERSION
EXIT=1
AssertionError: vector "cause:timeout": the predicate answered the wrong way (registered for derivation 1: true)
  (AC3 两条臂同时转红：the false kill must be gone — a corrected predicate has to be able to retract its predecessor's monotone reading)
# 恢复谓词 + DERIVATION_VERSION 2 + 登记同一组向量
EXIT=0   (pass 6 / fail 0)
# 复原为最终状态（版本 1、语义不变）
EXIT=0   (pass 6 / fail 0)
```

**AC6 — 生产载体清零且真实耗时保留**（重建命令 `goal check --stale-pass --sweep --budget 0 --root /data/home/yale/work/quay`，真实生产路径、真台账，11.99s）

```
AC-1112 = {"maxDurationMs":1.2044420000001992,"durationSamples":7,"killCount":0,"lastKillReason":"","lastKillAt":null,"declaredTimeoutMsAtKill":null,"updatedAt":"2026-12-29T23:08:06.637Z"}
AC-927  = {"maxDurationMs":2054.536871,"durationSamples":422,"killCount":0,"lastKillReason":"","lastKillAt":null,"declaredTimeoutMsAtKill":null,"updatedAt":"2026-12-29T22:58:30.348Z"}
meta    = {"derivation":1,"schema":1,"producedBy":"goal-store:ledger-rebuild","ledgerBytesScanned":319658045,"entries":184}
# 重折只清误判、没有顺手删真 kill：重建后载体仍有 23 个 killCount>0 的 AC（如 AC-1054=41、AC-338=7）
```

**AC7 — 判据未被放宽**

```
$ git diff <merge-base>...HEAD --name-only -- goals/     → (空)
$ grep -c '60%' goals/AC-1087-*.md                       → 4
$ grep -c 'no timeoutMs' goals/AC-1087-*.md              → 1
$ grep -c 'goal-ac-cost-calibration' goals/AC-1087-*.md  → 2
```

**AC8 — 门与泳道**

```
$ bash scripts/test.sh --for-task gap-ac1087-carrier-derivation-version-invalidation --allow-thin
EXIT=0
✔ AC3 — a stale derivation (no stamp at all (version-less legacy carrier)) RETRACTS the false kill and keeps the real duration (2.507481ms)
✔ AC4 — a current carrier resumes: exactly ONE new entry, and no already-folded kill is counted twice
✔ AC5 — the kill predicate's semantics match the registry entry for the CURRENT derivation version
ℹ tests 79 / pass 79 / fail 0
```

## Touches

- packages/quay/src/core/goal-ac-cost-calibration.ts
- packages/quay/src/core/goal-store-types.ts
- plugin/test/goal-ac-cost-calibration-derivation.test.mjs
- tasks/gap-ac1087-carrier-derivation-version-invalidation.md

## 暗轴（ADR-007）

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=840 edges=2787 kernelViolations=0（`plugin/scripts/import-graph-check.ts --root .`，PASS；与 headBaseline 相同，0 新增 import、0 新增/删除模块）
- L_G 该轴仍暗,理由:archguard 不在本机 PATH（archguard-runner 头注释自陈），本轮不作数值声明

## Blocker

**2026-12-29T23:43:53.308Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: error: Your local changes to the following files would be overwritten by merge:
  packages/quay/src/cli/report.ts packages/quay/src/report/report-map-reduce.ts packages/quay/src/report/report-run-store.ts packages/quay/src/report/report-service.ts packages/quay/src/report/report-snapshot.ts packages/quay/src/report/run-store/latest-pointer.ts packages/quay/src/report/run-store/layout.ts packages/quay/src/report/run-store/model-shards.ts packages/quay/src/report/run-store/run-manifest.ts packages/quay/src/report/run-store/types.ts packages/quay/src/semantic/carrier-types.ts packages/quay/src/semantic/domain-history/analyzer.ts packages/quay/src/semantic/domain-history/snapshot.ts plugin/test/domain-history-runtime.test.mjs scripts/analysis/domain-history-runtime.mjs tasks/gap-domain-history-shared-report-runtime.md
<stdin>:1885: new blank line at EOF.
+
warning: 1 line adds whitespace errors.
Merge with strategy ort failed.
- run_id：wk-prod-anchor
