---
id: gap-meta-coldstart-carrier-standby-routine-missing
title: 把已落地的 cold-start 载体生产者登记进 quality driver 例程表，让 AC-994 在生产根上被刷新
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-994
---
## Finding
AC-994 读 `.quay/report-goal-920-coldstart.json`。它的生产者 `plugin/scripts/coldstart-warmup-carrier.ts` 已落地且**实测可跑**（gap-meta-coldstart-warmup-carrier-2，2026-12-19：`--run --root .` 一次 ~55s 写出 `evaluated:true` 载体，AC-994 自己的判据在其上 exit 0；把生产臂改成「一轮抽干」⇒ 生产者 `evaluated:false` 且判据 exit 1；载体不在 ⇒ exit 3）。**但没有任何机件在生产 workspace 根上跑它**：

- `grep -c coldstart plugin/scripts/quality-gate-driver.ts` = **0** —— 而本工作区每条常驻产出者的既定落点就是该驱动的例程表：`report-refresh` 与 `throughput-ab-refresh` 都采用「某个 `goals/*.md` 判据读该载体 ⇒ default-on demand 装配（段缺席也装配，段只用于调参/kill switch）」的形态。
- 载体是**各 workspace 自己的**运行时态（现已 gitignored），worker 只能在**自己的工作树**里写它 ⇒ 「取测量」永远能在 worktree 里成功，而生产根永远读不到它。这正是 AC-994 divergence 连续 19 轮 not-evaluated 的机制一半。
- ⛔ 缺的不是生产者、不是测量、也不是第二个生产者（已被明确否决），而是把**已存在的**生产者登记进例程表的那一步。in-Touches 之外不要新建并行协议。

## Acceptance Criteria
- [x] `plugin/scripts/quality-gate-driver.ts` 的 `qualityGateRoutines(root, opts)` 在「某个 `goals/*.md` 判据读 `.quay/report-goal-920-coldstart.json`」的 workspace 上返回一条名为 `coldstart-carrier` 的例程，而在该判据缺席的 workspace 上**不**返回（两条臂都取到读数）；并有一次真实 run：该例程的 Fact 为 `state=verified`、该 workspace 根出现 `.quay/report-goal-920-coldstart.json` 且 `evaluated:true`（由生产者自己的 `readColdstartCarrier` 读回，⛔ 不是例程里重写的 JSON），且 run 后 `git status --porcelain` 为空（写出的路径必须已被 gitignore）⇒ 「生产根上有载体」由机制保证，不再依赖人手跑一次。
- [x] 生产者失败时例程记 `failed` + 生产者自己的 reason（`evaluated:false` / 非零退出 / 载体不可读），⛔ 不得记 `verified`（硬规则 3b：读不懂 ≠ 合格）。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假：把生产者换成 no-op 或让它失败时，第一条判据必须变红，而不是仍然 `verified`。
- [x] 例程只**消费** `plugin/scripts/coldstart-warmup-carrier.ts`（不重写协议、不新增第二个生产者），并把它自己的实测成本（一次 run ~55s、2 次真模型调用）写进 interval 的推导，⛔ 不设凭空的魔数。

## Evidence

**实现落点**：`plugin/scripts/coldstart-carrier-routine.ts`（Layer-1b 例程；唯一写载体的调用是生产者自己的 `runColdstartCarrier`，本模块只写 `.quay/routine-last-run.json` 持久窗口）+ `quality-gate-driver.ts` 第二十类（`main()` 装配后注入，函数本身不读配置；`loop.coldstart_carrier:` 段只用于调参/kill switch）。

**AC1 · 真实 run（在 task worktree 根，2026-12-19T16:47:49Z）**
- 命令：`node --no-warnings --experimental-strip-types plugin/scripts/coldstart-carrier-routine.ts --root . --json` ⇒ **exit 0**，wall **74.9s**（生产者本体 ~55s + fixture/report）。
- Fact：`state=verified`、`action=refreshed`、`evaluated=true`、`producerSha=27cd4a58a4775cb53015712dbd0a884142c14528`、`intervalMinutesDeclared=1440`、`carrierState=ok`。
- 回读走生产者自己的 reader：`node … coldstart-warmup-carrier.ts --read --root . --json` ⇒ exit 0、`state=ok`、`evaluated=true`、`producerBinding.producedBy=coldstart-warmup-carrier`、`intervalMinutes=1440`。
- run 后 `git status --porcelain` **行数 = 0**（载体 `.quay/report-goal-920-coldstart.json` 与 fixture 树 `.quay/coldstart/` 已在 `.gitignore` 声明；两者都先经 `git check-ignore -q` 逐条核实）。
- AC-994 自己的判据（从 `goals/AC-994-goal-920-cold-start-warmup-carrier-multi-workspace-resumable.md` frontmatter 读出、`spawnSync(shell)` 在 worktree 根执行，⛔ 不在此处重打）：**exit 0**；stdout 回显 `batchSize=10`、`concurrencyTested=[4,8,16]`、`production.callSource=claude-launcher`、`warmup.complete=true`、`fairnessVerified=true`、`restartVerified=true`。

**AC1 · 装配两臂 + 反例**（`plugin/test/coldstart-carrier-routine.test.mjs`，13/13 pass，~0.7s）
- 有 tracked demand ⇒ `qualityGateRoutines` 表里出现 `coldstart-carrier`（interval 1440m）；无 demand ⇒ `routine=null` 且表里没有该条。
- 只在 `origin` 段落提及载体路径 ⇒ 仍 `absent`（按位置判定，不按关键词）。
- 判据缺席的 workspace 上承载根保持 absent ⇒ 正例的写入可归因于本例程。

**AC2 · 失败不是合格**（同一测试文件的四条臂，全部 `failed`、⛔ 无一条 `verified`）
- 真实生产者的 `evaluated:false` 臂（**无 seam**，走默认调用路径，只关掉它的两条重臂）⇒ Fact `failed`，且 reason **包含文档里原样的生产者 reason**（逐字比对 `readColdstartCarrier(root).carrier.reason`）。
- no-op（`written:false`，生产者自己的 NOT-EVALUATED 臂 / CLI exit 3）⇒ `failed`，reason 带该 error。
- 生产者抛错 ⇒ `failed` + 该 error；持久窗口仍被推进（attempt 已记账）。
- 载体 absent / 非 JSON / **错 schema**（`evaluated:true` 但 `schema` 不是生产者的）⇒ 分别 `failed:…ABSENT` / `failed:…unreadable` / `failed:…unreadable`。错 schema 臂是「判读走生产者 reader 而非本地 `JSON.parse`」的直接证据。

**DoD1 · 判据能取假**：上一条即反例面——把生产者换成 no-op 或让它失败，第一条判据变 `failed`，载体不会被当作已满足；四条臂都断言 `state !== "verified"`。

**DoD2 · 只消费、成本进推导**：`PRODUCER_REPO_REL` 与生产者的 `COLDSTART_PRODUCER_REL`、`CARRIER_REL` 与 `COLDSTART_CARRIER_FILE` 由测试 arm H 逐一对齐（⛔ 无第二份字面量）；interval 推导写在模块头注释：一次 run 实测 ~55s（本轮端到端 74.9s）+ **2 次真模型调用** ⇒ 缺省 1440m（≤2 calls/天）、floor 60m（floor 上即 48 calls/天、~60min wall/天），⛔ 无凭空魔数。

**其它读数**：`bash plugin/scripts/capability-catalog.sh --summary` ⇒ `494 scripts | 494 declared | 0 unclassified`，exit 0（新脚本已登记 6 张表）。

**ADR-007 暗轴读数（改动后在本 worktree 实测）**
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G archguard-runner: scopes=6 entitySccCount=0 directoryCycleCount=0（`ARCHGUARD_RUNNER_CLI=/data/home/yale/work/archguard/dist/cli/index.js node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 0「PASS — no dependency cycles in any scope」）

## Touches
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/test/coldstart-carrier-routine.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `.gitignore`
- `tasks/gap-meta-coldstart-carrier-standby-routine-missing.md`

## Blocker

**2026-12-19T17:22:58.896Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: Auto-merging .gitignore
CONFLICT (content): Merge conflict in .gitignore
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
- session_id：9ac435b4-d746-4b75-ab6c-87ebeb76d2f9
