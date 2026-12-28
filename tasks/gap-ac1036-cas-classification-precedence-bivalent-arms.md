---
id: gap-ac1036-cas-classification-precedence-bivalent-arms
title: AC-1036 criterion 仍不是树的函数：CAS 分类的判定序把已决拒绝降级成
  ambiguous，载体里同一谓词的兄弟断言点仍是二值（AC3/AC9 未随 AC4 改成三态+回读）
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1036
---
**type:** proposal

## Proposal

**结论**：AC-1036 的 criterion（`node --test plugin/test/claim-fenced-landing.test.mjs`）今天**仍然不是树的函数**——同一 `treeSha` 既绿又红，而且上一轮的修复只修到被报出来的那一个断言点。

**台账读数**（`.quay/gate-events.jsonl`，`item_id":"AC-1036"`，共 1099 条）：`pass 1008` / `fail 2` / `not-evaluated 89`。两次红：

| 时间 (UTC) | treeSha | 读数 |
|---|---|---|
| 2026-12-22T15:50:16.553Z | `61f4081d…` | `fail`（`claim-fenced-landing.test.mjs:450:12`，`actual:'ambiguous'` vs `expected:'contended'`） |
| 2026-12-28T21:58:10.874Z | `1f349e41140cf6e04cb07081e97b8b01151d6be3` | `fail`（`ERR_ASSERTION actual:'ambiguous' expected:'contended'`） |

而**同一棵 `1f349e41…`** 在 2026-12-28T22:09:44.482Z 判 `pass`；驱动侧最新 `goal-round` 的 `criteria[AC-1036].verdict` 仍写 `"fail"`、`reason` 就是 21:58 那一条 ⇒ 驱动侧的红来自一次**同树重跑会变绿**的读数。执行侧对照：本轮在 `/data/home/yale/work/quay-worktrees/goal-GOAL-926`（HEAD tree = `1f349e41…`，与红的那次同一个 treeSha）串行 10 次 + 并发 24 次 = **34/34 绿** ⇒ 该红不是"按需可复现"，只能靠**结构**消除，不能靠连跑概率自证。

**上一轮为什么没修住（硬规则 5b：修完一个实例要扫其余适用点）**：`gap-ac1036-landing-carrier-ambiguous-cas-third-state`（done）把 `ambiguous`（CAS 传输未知）从"围栏失败"改成"可核对的第三态"，但补丁**只落在 AC4 那一处**，而且是就地内联（`plugin/test/claim-fenced-landing.test.mjs:469-477`：`if (recA.cas === "ambiguous") { reconciledLedger = ledgerRefOid(w); assert.ok([revA, preAttemptLedger].includes(reconciledLedger), …) }`），没有抽成共享判定。于是**同一谓词的兄弟断言点原地未动**：

- AC3 `:405-406`：`assert.equal(rec.verdict, "contended", …)` / `assert.equal(rec.cas, "contended", …)` —— 同一个 ledger-CAS 边界，仍是二值；
- AC9 `:753-757`：`assert.equal(classifyPushResult({ status: push.status, … }), "contended", …)` —— 真实 `--force-with-lease` 拒绝的分类，仍是二值。

"修好一处就收工"正是这条缺陷成簇的原因：同一个三元谓词在判据文件里被三个臂各写了一遍。

**机制面（假说，见下方诚实边界）**：`classifyPushResult`（`plugin/scripts/claim-task.ts:391-400`）**先**测 `AMBIGUOUS_RE`、**再**测 `CONTENDED_RE`，最后**兜底 `return "ambiguous"`**。注释给的理由（"一次 hang 可能同时带两条短语，故先测歧义"）对"只有中断"成立，对"服务器已经印出对本 ref 的拒绝"不成立：`! [rejected] … (stale info)` 一旦出现，**"这次 CAS 落没落地"已经被服务器回答了**（没有落地），此刻任何传输噪声都不该把它降级成"不知道"。兜底一支更宽：**任何未被正则逐字认识的 push 输出都会变成 `ambiguous`** ⇒ 任何要求 `"contended"` 的断言都会红，而树没变。

⚠️ **诚实边界（硬规则 4④：能解释现象 ≠ 已检验结论）**：上面是**假说**。判别它所需的读数——那次红里 `classifyPushResult` 实际吃到的原始 push 文本——**今天拿不到**：`casWriteLedger`（`claim-task.ts:1052-1059`）把 `git push --porcelain` 的 stdout/stderr 直接喂进分类器后**只返回判定值，原文被丢弃**，gate 事件只留下截断的栈尾（`5592 chars of stdout omitted`）。⇒ 本任务的第一件产物**不是改语义，而是让下一次红自带解释**（AC1/AC2）；语义收窄放 AC3，且**两个方向在同一臂内同时钉死**（已决拒绝＋噪声 ⇒ `contended`；纯噪声 ⇒ `ambiguous`），⛔ 不是把 `ambiguous` 一律当合格。

**范围与非目标**：只改 `plugin/scripts/claim-task.ts` 与 `plugin/test/claim-fenced-landing.test.mjs`（＋本任务文件）。⛔ 不改 criterion 文本本身；⛔ 不放宽负臂；⛔ 不改 witness 记录 schema；⛔ 不动 `ff-merge.ts` / `worker-fan-in.ts` 的落地面；⛔ 不调 `--stale-after`。

**基线（否则会在错误的树上编辑）**：修复必须落在 **AC 被判的那棵树**——`goal/GOAL-926`（tree `1f349e41140cf6e04cb07081e97b8b01151d6be3`，evaluationRoot `/data/home/yale/work/quay-worktrees/goal-GOAL-926`）。⛔ **不要从 `develop` 起**：`develop` 上的 `plugin/test/claim-fenced-landing.test.mjs` 是 **134 行 base 载体**（它断言 `consuming === []`，即"围栏还没接线"，绿得没有信息量），且 `packages/quay/src/fan-in/claim-landing-fence.ts` 在 `develop` 上**不存在** —— 从 develop 起只会编辑另一个文件、复现不到本缺陷。做法：`git merge goal/GOAL-926`（上一轮同款先例即 `base = goal/GOAL-926` ＋ catch-up merge develop），动手前用 `wc -l plugin/test/claim-fenced-landing.test.mjs` 确认拿到的是 **828 行**那一版。

<!-- dedup-ref --> 关联但独立、不构成前置：`gap-ac1036-fan-in-landing-claim-generation-fence`（done，落地围栏本体）、`gap-ac1036-landing-carrier-ambiguous-cas-third-state`（done，只改了 AC4 一处）—— 两张都是"已完成但 criterion 仍红"的证据，不是本卡的重复。

## AC

- [x] AC1 — 分类器的**原文可追**：`claim-task.ts` 的 CAS 写出路径把 `git push --porcelain` 的原始 stdout/stderr 交给调用方（例如 `authorizeClaimLanding({ …, onOutcome })`；缺省不改现有返回契约）。判据：`grep -c 'onOutcome' plugin/scripts/claim-task.ts` ≥ 2（定义 + 调用），且 `node --test --test-name-pattern='AC12' plugin/test/claim-fenced-landing.test.mjs` 退出 0。
- [x] AC2 — **红要自带解释**：新臂 `AC12` 在一次注入式 `ambiguous` 运行里用 `t.diagnostic("cas-text=" + …)` 打出分类器实际吃到的原文。判据：`node --test plugin/test/claim-fenced-landing.test.mjs 2>&1 | grep -c 'cas-text='` ≥ 1，且 `grep -E 'cas-text=.+'`（同一份输出）命中——空值不算。
- [x] AC3 — **有序判定双向钉死**（生产侧，一条臂两向）：新臂 `AC10` 先断言输入文本同时含 `[rejected]` 与一处 `AMBIGUOUS_RE` 命中短语（否则两条断言在测同一输入），再断言 ①混合文本 ⇒ `"contended"`；②纯噪声（无拒绝标记）⇒ `"ambiguous"`。判据：`node --test --test-name-pattern='AC10' plugin/test/claim-fenced-landing.test.mjs` 退出 0。
- [x] AC4 — **载体里不再有第二个二值点**：AC3/AC4 的 CAS 判定走**同一个共享辅助** `assertCasOutcome(...)`（执行者按此名实现，便于本卡逐字可查）。判据①：`grep -c '^function assertCasOutcome' plugin/test/claim-fenced-landing.test.mjs` = 1；判据②：`grep -c 'assertCasOutcome(' …` ≥ 3（定义 + 两个臂）；判据③（**位置判定**，非关键词）：`grep -n '"contended"' … | cut -d: -f1` 的**每个**行号都落在判据①那一行的函数体区间内（区间用 `awk` 判，命令与输出贴进证据）。
- [x] AC5 — **对账不是放行**：共享辅助对"回读显示我方确实写过（tip 不是任何事前观测值）"的合成输入必须抛错。判据：新臂 `AC11` 用 `assert.throws` 钉住两向（写过 ⇒ 抛；没写过 ⇒ 不抛），`node --test --test-name-pattern='AC11' plugin/test/claim-fenced-landing.test.mjs` 退出 0。
- [x] AC6 — **负臂仍能红**（⛔ 不许因本轮改动变绿）：`QUAY_CLAIM_LANDING_NEGATIVE_ARM=1 node --test plugin/test/claim-fenced-landing.test.mjs` 退出**非 0**。
- [x] AC7 — **criterion 本体稳定读数**：`node --test plugin/test/claim-fenced-landing.test.mjs` 连跑 20 次，20/20 退出 0 且每次 `fail 0`；证据里记下 `tests N / pass N`（N ≥ 13，含新增 AC10/AC11/AC12）。
- [x] AC8 — **既有两支不回退**：`classifyPushResult` 的 `applied`（status 0）与 `definite-failure` 两支仍各有断言，且真实 stale-lease 臂仍绿：`node --test --test-name-pattern='AC9' plugin/test/claim-fenced-landing.test.mjs` 退出 0。

## Touches

- plugin/scripts/claim-task.ts
- plugin/test/claim-fenced-landing.test.mjs
- tasks/gap-ac1036-cas-classification-precedence-bivalent-arms.md

## DoD

1. 分类器与载体的改动提交在 `task/gap-ac1036-cas-classification-precedence-bivalent-arms` 上，**父提交含 `goal/GOAL-926`（tree `1f349e4110…`）**，提交信息写明该 treeSha；提交后 `wc -l plugin/test/claim-fenced-landing.test.mjs` 必须是 ≥ 828 行那一版（⛔ 不是 develop 的 134 行 base 版）。
2. 真实落地：改动经 driver 机械 fan-in 回到 `goal/GOAL-926`，随后该树上 `evaluationRoot = /data/home/yale/work/quay-worktrees/goal-GOAL-926` 的 AC-1036 gate 事件出现 `verdict:"pass"`；且此后**任何**同树红都带 `cas-text=` 与回读值，不再只写 `actual:'ambiguous' expected:'contended'`。这两个读数由下一轮 gate 承载，本卡不把它们写进证据。
3. 诚实边界（⛔ 必须写进证据节，不许改写成"已证明不再红"）：`develop` 上的载体仍是 134 行 base 版、`claim-landing-fence.ts` 在 develop 上不存在 ⇒ 本次修复的证据只存在于 `goal/GOAL-926`（pre-merge 阶段），不代表 develop 已验证；且 AC10/AC11/AC12 覆盖的是**注入式**输入，一次真实红里分类器到底吃到什么，仍要等第一份 `cas-text=` 读数。
4. ADR-007 暗轴：改动只落在测试与一个纯函数的判定序上，`import-graph-check.ts` / `anti-drift-touches-check.ts` 在任务 HEAD 上保持 PASS（读数贴进证据，不写 prose 结论）。

## Evidence

**基线与提交**（worktree `/data/home/yale/work/quay-worktrees/gap-ac1036-cas-classification-precedence-bivalent-arms`）

- 起点 `goal/GOAL-926` = `d72807fde`，tree = `1f349e41140cf6e04cb07081e97b8b01151d6be3`；动手前 `wc -l plugin/test/claim-fenced-landing.test.mjs` = **828**（不是 develop 的 134 行 base 版），`packages/quay/src/fan-in/claim-landing-fence.ts` 存在。
- `9506502d2` 实现（父 = `d72807fde`，提交信息写明 tree `1f349e4110…`）；`e3975e30f` catch-up merge develop（两处冲突：`plugin/scripts/meta-driver.ts` 注释取并集，`plugin/test/meta-driver.test.mjs` 标题取 develop 措辞）；`3e0314b3f` 给 AC9 补钉 `definite-failure` 支。提交后 `wc -l` = **1044**（≥ 828 那一版）。

**AC 逐条读数**

- **AC1**：`grep -c 'onOutcome' plugin/scripts/claim-task.ts` = **7**（`casWriteLedger` 形参 + 其调用 + `authorizeClaimLanding` 形参 + 转发等）；`node --test --test-name-pattern='AC12' plugin/test/claim-fenced-landing.test.mjs` → tests 1 / pass 1 / fail 0，**exit 0**。
- **AC2**：`node --test plugin/test/claim-fenced-landing.test.mjs 2>&1 | grep -c 'cas-text='` = **1**，且非空。实际读数：`cas-text="To /tmp/claimfence-ac12-outcome-text-…/shared.git\n!\t18bf642e…:refs/heads/quay/claim-ledger\t[remote rejected] (pre-receive hook declined)\nDone\n\nremote: RPC failed; the remote end hung up unexpectedly\nerror: failed to push some refs to '…'\n" cas=ambiguous status=1 expectedRevision=…`（`onOutcome` 由真实 `authorizeClaimLanding` 发出，不是 fixture 拼的字符串）。
- **AC3**：`node --test --test-name-pattern='AC10' …` → pass 1 / fail 0，**exit 0**。臂内自控（证明一段输入同时带两套词表，两条断言不是同一输入）：`AC10 mixed=contended contendedMarker=true ambiguousMarker=true | noise=ambiguous contendedMarker=false ambiguousMarker=true`。
- **AC4**：判据① `grep -c '^function assertCasOutcome' plugin/test/claim-fenced-landing.test.mjs` = **1**；判据② `grep -c 'assertCasOutcome(' …` = **13**；判据③ 位置判定：函数体区间 `awk`（`start=$(grep -n '^function assertCasOutcome' | cut -d: -f1)`；`awk -v s=$start 'NR>s && /^}/{print NR; exit}'`）= **[308,338]**，`grep -n '"contended"' … | cut -d: -f1` = **309 316 317 325 326**，**区间外命中 = 0**。
- **AC5**：`node --test --test-name-pattern='AC11' …` → pass 1 / fail 0，**exit 0**；两向各一：回读 `writtenByUs`（事前未观测的 tip）⇒ `assert.throws(… /proof the CAS WROTE|reconciled by read-back/)`；回读 `preAttempt` tip ⇒ 不抛，返回 `{ cas:"ambiguous", readBack:<preAttempt>, decidedNoWrite:true }`。
- **AC6**：`QUAY_CLAIM_LANDING_NEGATIVE_ARM=1 node --test plugin/test/claim-fenced-landing.test.mjs` **exit 1**（tests 13 / pass 9 / fail 4）。
- **AC7**：最终树连跑 20 次 = **20/20 exit 0**，每次 `tests 13 / pass 13 / fail 0`（实现提交 `9506502d2` 树上另有一次 20/20 同读数）。
- **AC8**：`node --test --test-name-pattern='AC9' …` → pass 1 / fail 0，**exit 0**；同一臂内三支各有断言：`status:0` ⇒ `applied`（控制项）、`fatal: unable to access … Could not resolve host` ⇒ `definite-failure`（且 `CONTENDED_RE` 不命中）、真实 `--force-with-lease` 拒绝 ⇒ decided refusal。

**DoD 4 读数**（在任务 HEAD 上跑）

- `plugin/scripts/import-graph-check.ts`：`PASS — valueSccs=0 ≤ 0, typeSccs=0 ≤ 0, reverseEdges=0 ≤ 0`（headBaseline 同值），`kernelChecked=true violations=0`、`retiredShimsChecked=true retiredShimHits=0`、`gateLayerChecked=true gateLayerViolations=0`，exit 0。
- `plugin/scripts/registry-bare-filename-scan.ts --check`：`PASS: … none in dead set (after=15)`，exit 0（不是 exit 3 的 not-evaluated）。
- `plugin/scripts/anti-drift-touches-check.ts --task gap-ac1036-cas-classification-precedence-bivalent-arms --merge-target goal/GOAL-926`：`ANTI-DRIFT OK … 2 actual file(s), all within declared Touches (3 glob(s))`，exit 0。
- ADR-007 暗轴读数：`- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0`

**诚实边界（DoD 3，⛔ 不得读成"已证明不再红"）**

- `develop` 上的 `plugin/test/claim-fenced-landing.test.mjs` 仍是 **134 行 base 版**、`packages/quay/src/fan-in/claim-landing-fence.ts` 在 develop 上**不存在** ⇒ 本卡证据只存在于 `goal/GOAL-926` 这条线（pre-merge 阶段），**不代表 develop 已验证**。
- AC10/AC11/AC12 覆盖的是**注入式**输入：AC12 的 `ambiguous` 由 bare remote 的 `pre-receive` 钩子打印传输词并拒绝更新注入，不是真实网络中断；AC10 的两段文本是构造的；AC11 是合成回读值。一次**真实**红里分类器到底吃到什么，仍要等第一份来自生产路径的 `cas-text=` 读数。
- 因此本卡的结论是**结构性的**：该取值不再由措辞混合决定（判定序换了方向 + 三个臂共用同一判定），而不是"连跑 20 次证明不会红"。20/20 是回归基线，不是因果证据。

## Blocker

**2026-12-28T23:31:18.392Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: the mutation must actually change the status line (else this arm would be a no-op) [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-926 baseline red set: added=plugin/test/supersede-mirror-carrier.test.mjs,plugin/test/supersede-mirror-carrier.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：65dfc210-17d1-44b7-9b77-31f6f7b7063a

## Needs-Human

**执行 2026-12-28T23:31:18.784Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：step=suite: AssertionError [ERR_ASSERTION]: the mutation must actually change the status line (else this arm would be a no-op) [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-926 baseline red set: added=plugin/test/supersede-mirror-carrier.test.mjs,plugin/test/supersede-mirror-carrier.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：65dfc210-17d1-44b7-9b77-31f6f7b7063a
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-ac1036-cas-classification-precedence-bivalent-arms~wk-prod-anchor~1798499735401-21cc9f.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-ac1036-cas-classification-precedence-bivalent-arms-wk-prod-anchor.log
