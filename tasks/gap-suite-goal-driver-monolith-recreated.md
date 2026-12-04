---
id: gap-suite-goal-driver-monolith-recreated
title: AC-279 回归：goal-driver.test.mjs 单体路径被 2026-11-07 重建立案，按功能边界重新拆分并删除原路径（含防复活机械闸）
status: ready
labels:
  - gap
  - defect
  - test-wall-clock
  - goal-driver
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-279
---
**type:** execution

## Proposal

**缺口（AC-279 的判据，直接量）**：`goals/AC-279-*.md` 的 criterion 逐字检查 15 个实测 >30 秒的测试文件是否仍在原路径。2026-12-04T22:15:20Z 的复审（goal store 的 evidence 字段）实测 `exit 1`：

```
CAUSE=offender-still-monolithic — 1/15 of the real-measured >30s-wall-clock test files still exist unchanged at their original path: plugin/test/goal-driver.test.mjs
```

2026-12-05 本机直接量复核：15 条里 14 条已消失，**唯 `plugin/test/goal-driver.test.mjs` 仍在**——864 行 / 49,479 字节 / 17 个 `test()`；隔离跑 `node --test plugin/test/goal-driver.test.mjs` 实测 `duration_ms 31067.16` / `WALL_MS=31.09 s`（本身已越过 30 秒门槛）。单测地板：⑫ 13.37 s、⑪ 5 例合计 ~11.8 s、⑩ 2.29 s、⑨ 1.52 s、⑤–⑧ ~1.5 s、①–④ <10 ms。

**为什么上一次的修复没有守住（必须写清，否则会第三次发生）**：

- 2026-09-17 的 `gap-suite-split-15-over-30s-test-files`（`ed35b14e7` 拆分 + `c2c78dbca` 真正删除）确实删掉了全部 15 个单体路径，判据当时 `exit 0`。
- 2026-11-07 01:14 +0800 提交 `862d29608`（任务 `gap-goal-driver-filing-throttle`）**重建**了 `plugin/test/goal-driver.test.mjs`（+420 行）。文件头逐字写着「本文件是**新增的一个小 shard**，沿用原路径的唯一理由是 本任务的 AC 逐字要求 `node --test plugin/test/goal-driver.test.mjs` 可跑」——即一条**局部任务的 AC 字面命令**压过了**跨目标的常驻判据**。
- 之后 `61149e542`（blocked 三态，+100）、`020179a02`（请求队列）、`88ec67d0d`（goal-next 持久度，+111）继续往同一路径追加，长到 864 行。
- 同轮的另一条任务 `gap-goal-driver-filing-ledger` 做对了：`docs/evidence/2026-11-06-goal-filing-ledger.md` §7 明确记录「AC1 原写 `node --test plugin/test/goal-driver.test.mjs`……在那条 AC 仍然生效的前提下重建这个路径会直接把 GOAL-022 打红」，因此改用 `goal-driver-s14.test.mjs`。⇒ **分片命名与工具链当时已具备，重建是局部选择，不是技术必需。**
- **根因**：AC-279 只有 goal 轮的 criterion 一个执行点，**没有任何提交期机械闸**阻止单体路径复活；两次 goal 轮之间（约 4 周）无人可查。若本任务只再删一次文件，同一个洞仍在。

<!-- dedup-ref -->
去重：本仓只有 `tasks/gap-suite-split-15-over-30s-test-files.md` 声明 `goal_ac: AC-279`，其状态为 `done`（不是 in-flight 重复）。本任务是它的**回归**，不是重复立案。

**当前文件的功能构成**（17 个用例跨 4 条独立任务，均只靠该文件跑）：

| 组 | 用例数 | 承载任务 | 本机实测 |
|---|---|---|---|
| ①–④ 节流判定面（冷却 / 去重 / 日上限 / 台账不可读 / 配置） | 5 | gap-goal-driver-filing-throttle | < 10 ms |
| ⑤–⑧ spawn pass 真跑 + `filing-throttled` 轮 fact | 4 | 同上 | ~1.5 s |
| ⑨ `goal-next` 投影 | 1 | gap-goal-next-projection | 1.52 s |
| ⑩ blocked 三态轮 fact | 1 | gap-goal-driver-blocked-taxonomy | 2.29 s |
| ⑪ 请求队列消费 | 5 | gap-goal-request-queue（GOAL-914 / AC-936） | ~11.8 s |
| ⑫ `goal-next` 持久度 / 升级 | 1 | gap-goal-next-unchanged-rounds-escalation | 13.37 s |

## Plan

**B1 先量后拆**：已量（上表；隔离 `node --test` 的 per-test 读数 + 文件总时长 31.09 s）。分片数由「每片 <30 秒」倒推：⑫ 单测 13.37 s、⑪ 5 测合计 ~11.8 s 是两条独立地板 ⇒ 至少 5 片，不是对半切。

**B2 抽共享夹具（单一来源）**：把文件内的 `seededSpawn` / `ledgerAt` / `gapOf` / `spawnPass` / `tmpdir` / `seedRequest` / `seedGoalFixture` / `roundOpts` / `seedHistoryRounds` 上收到既有 `plugin/test/helpers/goal-driver-harness.mjs`（扩展，⛔ 不新建第二份 harness，⛔ 分片之间不互相 import）。

**B3 按被测机制拆**（⛔ 不按行数切）：
- `goal-driver-s15.test.mjs` — ①–④ 节流判定面（纯函数 + 配置）
- `goal-driver-s16.test.mjs` — ⑤–⑧ spawn pass 真跑 + `filing-throttled` 轮 fact
- `goal-driver-s17.test.mjs` — ⑨ + ⑫ `goal-next` 行（投影 + 持久度升级）
- `goal-driver-s18.test.mjs` — ⑩ blocked 三态轮 fact
- `goal-driver-s19.test.mjs` — ⑪ 请求队列消费（5 例）
- **原路径必须删除**（判据是 `[ -f ]`；在原路径留一个残余小文件同样红）。

**B4 旧路径的自我引用必须改**：`goal-driver-s01..s13` 的文件头都写着 `// Run: node --test plugin/test/goal-driver.test.mjs`——路径删掉后这 13 条都指向一个不存在的文件，必须各自改成自己的文件名（硬规则 5b：修好 X ≠ X 只在那一处）。

**B5 登记义务**：每个新分片 `// @test-group serial`（继承源文件泳道）+ 字面 `import { test } from "node:test"`；用正规入口重生成 `docs/analysis/test-file-baseline.txt`：`bash plugin/scripts/test-file-snapshot.sh --repo-relative snapshot docs/analysis/test-file-baseline.txt`。

**B6 防复活机械闸（本任务的第二半，⛔ 不是可选项）**：把「拆分族不得复活单体」做成可执行判据——对 canonical glob 里的每个 `<dir>/<stem>-sNN.test.mjs`，断言 `<dir>/<stem>.test.mjs` **不在** canonical 集合里。**单一来源**：从 `scripts/test.sh --list-files`（`glob=(...)` 行）解析，⛔ 不手抄 15 条 offender 清单（那会变成第二份会漂移的正本）。首选落点 = 既有 `plugin/scripts/test-framework-policy-check.ts` 的新规则（它已解析 canonical glob，且已在 `run_static_checks` 里；新增独立脚本要付 capability-catalog + outline + laydown 三处登记）。两方向自检：pre-fix 树 / 夹具（单体在场）⇒ `exit 1` 且点名 `plugin/test/goal-driver.test.mjs`；拆分完成后的工作树（单体已删）⇒ `exit 0`。

**B7 收口**：全量 `bash scripts/test.sh` 一次取 `__PERFILE__ duration_ms=`；再逐字真跑 AC-279 的 criterion。

## AC

- [ ] AC1（判据本体，能取假）：AC-279 的 criterion **逐字真跑** ⇒ `exit 0`。取法（与 goal driver 同形）：`createGoalStore(<主检出>/goals).get("AC-279")` 取 `criterion`，`runAcceptance({command: criterion, cwd: <worktree>})`；贴命令 + 完整输出 + 退出码。⛔ 不是「另写一份等价谓词跑绿」。
- [ ] AC2（负控制——证明 AC1 的绿不是判据恒绿）：在临时副本里重建 15 条中的任意一条路径（`mkdir -p` 后建空文件即可，criterion 只查存在性）⇒ 用**同一条** criterion 跑 ⇒ `exit 1` 且输出含 `CAUSE=offender-still-monolithic`；删掉该文件再跑 ⇒ `exit 0`。两条读数并排贴出。
- [ ] AC3（不删测试换时间 + 不重复跑）：17 个 `test("…")` 名字的 before 集合与全部新分片的 after 并集**逐字相等**（0 missing、0 重复）；贴 before/after 两个数。⛔ 任一名字在整套 suite 里出现两次 ⇒ 假。
- [ ] AC4（反退化闸）：**每个**新分片实测墙钟 <30000 ms。权威读数 = 全量 `bash scripts/test.sh` 的 `__PERFILE__ duration_ms=`（开发期可先用隔离 `node --test <file>` 的 wall 替代，证据里标明用的是哪一种）；贴最慢 5 条（文件名 + ms）+ 该次运行的 `nproc`。⛔ 任一分片 ≥30000 ms ⇒ 假。
- [ ] AC5（登记义务）：`grep -L '^// @test-group' <全部新分片>` 输出为空；`bash plugin/scripts/test-file-snapshot.sh --repo-relative check docs/analysis/test-file-baseline.txt` ⇒ `exit 0`；`bash plugin/scripts/test-framework-policy-check.sh <worktree>` ⇒ `exit 0`（贴输出）。
- [ ] AC6（既有不回归）：`bash scripts/test.sh` 全量一次 ⇒ `fail 0` 且 `cancelled 0`，贴载体路径（`.quay/full-suite-state.json` 或该次 `.quay/full-suite-*.log`）与摘要行；另 `bash scripts/test.sh --for-task gap-suite-goal-driver-monolith-recreated` ⇒ `exit 0`。⛔ 任一红 / 取消 ⇒ 假。
- [ ] AC7（防复活闸，两方向）：B6 的机械闸存在且已接进 `run_static_checks`；在**单体在场的树 / 夹具**上 `exit 1` 且点名 `plugin/test/goal-driver.test.mjs`，在**拆分完成后的工作树**上 `exit 0`；贴两条读数 + 证明不变量取自 canonical glob（⛔ 不是手抄清单）。落在既有 checker 上时，贴其 `--selftest` 与单测的两方向读数。
- [ ] AC8（硬规则 5b 活引用清扫）：`grep -rn 'goal-driver\.test\.mjs'`（排除 `.git/`、`.quay/`、`.claude/`、`node_modules/`）后，**代码注释与活文档里 0 条**指向已删除路径；剩余命中只允许是：①历史证据文档（`docs/evidence/`）、②`tasks/` + `goals/` 记录、③`plugin/fixtures/` 里抓取的转录夹具、④本闸的负控制夹具。贴命中总数 + 分类清单；`goal-driver-s01..s13` 的头注释必须各自指向自己。

## DoD

**真实落地**（不是「文件改了名」也不是「测试还在」）：`plugin/test/goal-driver.test.mjs` 在 **develop** 上不存在；17 个用例活在各后继分片里，一条不少、一条不重复；一次**真全量 suite** 证明每个分片 <30 s；AC-279 的 criterion 对落地后的树逐字 `exit 0`；并且**提交期**就有一条机械闸能在单体复活时把提交打红（AC7 两方向读数在案）。AC1–AC8 全勾，八条证据都贴**原始读数**（命令 + 输出），不是结论转述。

## Evidence

（执行者填：每条读数落 `.quay/` 未跟踪文件并在本节点名路径；AC1 的 criterion 文本要贴 sha256 + 字节数。本轮立案前已取到的基线读数：文件 864 行 / 49,479 字节 / 17 tests / `duration_ms 31067.16` / `WALL_MS=31.09 s`。）

## Touches

- plugin/test/goal-driver.test.mjs (delete)
- plugin/test/goal-driver-s15.test.mjs (new)
- plugin/test/goal-driver-s16.test.mjs (new)
- plugin/test/goal-driver-s17.test.mjs (new)
- plugin/test/goal-driver-s18.test.mjs (new)
- plugin/test/goal-driver-s19.test.mjs (new)
- plugin/test/helpers/goal-driver-harness.mjs
- plugin/test/goal-driver-s01.test.mjs
- plugin/test/goal-driver-s02.test.mjs
- plugin/test/goal-driver-s03.test.mjs
- plugin/test/goal-driver-s04.test.mjs
- plugin/test/goal-driver-s05.test.mjs
- plugin/test/goal-driver-s06.test.mjs
- plugin/test/goal-driver-s07.test.mjs
- plugin/test/goal-driver-s08.test.mjs
- plugin/test/goal-driver-s09.test.mjs
- plugin/test/goal-driver-s10.test.mjs
- plugin/test/goal-driver-s11.test.mjs
- plugin/test/goal-driver-s12.test.mjs
- plugin/test/goal-driver-s13.test.mjs
- plugin/scripts/test-framework-policy-check.ts
- plugin/test/test-framework-policy-check.test.mjs
- plugin/scripts/capability-catalog-declarations.json
- docs/analysis/test-file-baseline.txt
- packages/quay/test/goal-request.test.mjs
- packages/quay/src/driver-vocab.ts
- packages/quay/src/cli/driver.ts
- plugin/scripts/driver-runtime.ts
- plugin/scripts/meta-driver.ts
- plugin/test/goal-sufficiency-semantic-covered.test.mjs
- plugin/test/goal-sufficiency-gate.test.mjs
- plugin/test/goal-sufficiency-not-evaluated.test.mjs
- plugin/test/packaging-hygiene-check.test.mjs
- tasks/gap-suite-goal-driver-monolith-recreated.md（自身）