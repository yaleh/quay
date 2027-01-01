---
id: gap-report-failed-run-obligation-repair-handoff
title: 失败 report run 的恢复交接：Q8 义务、既有修复归属与原回复重判由 meta 实际消费
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  acceptance: node scripts/analysis/report-failed-run-repair-handoff.mjs --check
depends_on: []
---
## Proposal

用户本会话明确立案：将已有的“失败 run → Q8 义务 → 既有修复 owner → 原回复重判结果”接起来，并证明结果被既有机制实际消费，不只留在交互会话。先完成一个真实失败事件的零模型小闭环，不建新 driver、不建设自动付费重试器。

真实案例为 `rep-20270101T135653Z-cab602`：run.json 保留 phase=failed；当次原回复 counts.task=4，unitTaskCount=4、corpusTaskCount=10，被 answer-count-contradicts-frozen 拒绝。既有 `.quay/gap-domain-history-counts-drop-refs/replay-u000.json` 记有 compact/v5 / c23ca3a9d6 下同一回复 replayOk=true；这只是人工重放的历史见证（该文件带注释，不冒充可直接 JSON.parse 的纯 JSON），不是新机制消费证据。原始 attempt、冻结请求、rawHash 和现有 report reader 可复用；不得再次花费生成回复。新任务交付的是关联、重判交接和真实消费者，不重写 codec。

<!-- dedup-ref --> 与 `gap-domain-history-q8-offline-readiness`（done）区分：它已保全被拒回复的原始字节，本任务复用 analyzer-attempts reader，不再造 raw/cache。与 `gap-report-promotion-single-rule` 区分：失败不得发布/latest 的既有语义不变。与 `run-recovery.ts` 的 running+死executor 恢复、quarantine 以及 `obligation-ledger.ts` 的轮次义务不同：本任务处理 terminal failed 的评估责任交接。已有 meta collect/digest/round 是接线承载框架，目前并不假定已有 report-failed 消费者。全 store 按 failed-run/run-repair/cab602/repair owner 查重未见同机制 open；粒度机件检查无共享 Touches peer，按独立可验收机制单列。10条Touches粒度检查evaluated=true、peers=[]；唯一mentions非声明重叠。

## Plan

1. 在现有 report 读面上增加最小 typed link/projection：失败 run/attempt 的稳定身份、冻结输入和原回复 hash → 原评估 task/AC 义务 → 既有 repair owner 与修复 revision → 零模型重判结果及下一步。词汇归既有 run-store/types.ts；复用 run-manifest/analyzer-attempts/layout 和现有哈希、原子写、任务 authority reader，不复制解析器，不让 run-store 反向 import report-service/plugin 而闭环。关联声明唯一落在任务 `extra.report_repair_links`，运行结果只投影/追加事实，不再维护第二份 task status。owner 以真实 ABI task 或具证据的既有执行者身份绑定；未找到就是 owner-unresolved，不编造 owner，不重复立源缺陷任务。
2. 候选实现阶段如需给原评估登记专属 extra，只通过任务 ABI：先读最新状态及完整 extra，保留 acceptance/全部既有键，立即重读、expectedStatus CAS 写后回读，遇并发变化停止重取，不覆盖其正文。整个任务不改原评估的 body/AC/DoD/status/goal_ac，不重排依赖。当前立案本身只新增本任务，不登记或改动 Q8。
3. 通过既有 driver-runtime Core 导入面，把 reportRepair 读数及处置接进 meta 的真实 collectReadings、变化摘要和持久 round/Fact。修复归属就绪或 revision 改变后，用固定、受控的零模型重判入口消费同一 raw reply+当次冻结 unit 输入；不执行 extra 内任意 shell，不使用当前全语料冒充当次 unit，不依赖 /tmp 临时脚本。重判器使用现有 shipping codec/replay 能力，不另写解码或替模型改答案。meta 能读取明确状态与下一步；引用坏、owner 未知、修复未就绪、重判失败、重判通过、待人/授权、载体不可读均可区分。重判通过不等于 Q8 已通过。
4. 按稳定 run/attempt/input/raw/obligation/repair-revision 身份幂等；重复扫描、进程重启不重复修复派发、不重跑模型、不刷同一建议。保留原 phase=failed、原始回复、所有历史拒绝与用量、latest、停车和授权事实。只读检查命令 `scripts/analysis/report-failed-run-repair-handoff.mjs --check` 从真实关联、重判载体和既有 meta 消费记录重新核对，不写入、不重判生成证据、不发调用。
5. 在本任务实现代码存在之后，针对本机真实 cab602 载体和合法关联，通过既有消费者实际路径完成至少一次有界零模型消费，并让新的独立进程重新读取关系、重判结果和下一步；不得靠本聊天、作者回填 consumed=true 或仅 fixture 注入。可用候选实现执行已有单轮/收集入口，记录 implementation commit、命令、输入 hash、消费者轮次与观测时间，不要求合并之后才能开始，不启动第二套 resident。持久生产消费者记录必须来自实现后的时间窗。缺载体/权限须如实保持未完成，不以合成正控顶替。

## Acceptance Criteria

- [x] `node scripts/analysis/report-failed-run-repair-handoff.mjs --check` exit 0，逐段核对真实 cab602 失败、Q8/AC-1108 义务、可核既有 repair owner/revision 和同一原回复的零模型重判，输出各段绑定与枚举状态；声明、文件存在或历史 replayOk=true 单独不能满足。删除/脱绑任一段、篡改 rawHash、用全语料10替代当次unit4，均具名非通过。
- [x] 同一 `--check` 读取实现后真实 meta 消费载体，至少一条新 round/Fact 逐项绑定上述真实事件、implementation revision、输入 hash、重判结果和下一步；关闭该新消费接线时，真实记录要求不成立并非通过。无 fixture/注入 seam 的真实案例仍可核；不得用自身回显或作者手填 consumed 字段替代消费者输出。
- [x] `bash scripts/test.sh plugin/test/report-failed-run-repair-handoff.test.mjs` exit 0 且 tests>0，覆盖修复未就绪/owner未知/源载体缺失或不可读/重判拒绝/重判通过/仍待人或授权；合法 unit4 正控通过，故意错误计数或错误作用域仍拒绝。新进程在无父会话内存条件下重读并得出相同实质状态和 nextAction；重复扫描不新增模型/worker 调用，也不重复创建同一修复承载。link缺失、载体不可读、owner未解析与完整有效关联的取值不同形。
- [x] 上述测试和 `--check` 分开证明：phase=failed 的 terminal 事件被本链消费，running+死executor 的 interruption/quarantine 仍由原路径判断；needs-human 与明确用户停车不被自动恢复；未完成/未评估与通过不混同。关闭新 link consumer 时 cab602 不再被消费，但旧中断恢复与停车读面正控不变。
- [x] `--check` 核对实际执行前后原 run.json、attempt/raw、冻结输入、latest 及原评估 body/AC/status 字节/字段不变（关联声明的专属 extra 变更单独列出并保留其余 extra）；全过程零新模型/付费/诊断调用，无发布、无原 run 复活或改成功。测试以调用陷阱、私有副本及非空反例证明这些边界，不以恒零自报证明。

## Definition of Done

真实 cab602 事件已有可核关联、既有修复归属、基于原输入/原回复的重判，以及实现后来自既有 meta 路径的实际消费记录；独立进程可以在原交互会话退出后恢复该链并输出下一步。工程消费与研究/产品质量验收严格分开，不声称整个 Q8 完成。任务体写明代码身份、源/结果 hash、实际命令/退出码、消费轮次、时间窗和正反控制；仅有新 schema、登记行、fixture 绿或会话笔记不算 done。缺实际消费证据则保持未完成，不单方加外部豁免。

## Boundaries

不新增 Goal/AC，不挂靠或放宽 GOAL-933 离线实验，不增加 driver kind、调度循环、模型网关或费用系统；不改 Q8/Goal 验收和依赖，不自动解停任何 needs-human，不把 repair done/重判通过当新调用授权，不重发付费请求，不覆盖历史失败或移动 latest。若下一步确需人裁定/费用授权，只产生绑定到原义务的明确等待项，保留既有人工入口。本任务没有 Q8 完成前置；未来“manager 外部执行归属统一登记”不是本片交付，不在这里顺手扩建。

## Touches

- packages/quay/src/report/run-store/types.ts
- packages/quay/src/report/run-store/run-repair-links.ts (new)
- plugin/scripts/driver-runtime.ts
- plugin/scripts/meta-driver.ts
- plugin/probes/meta-driver.md
- plugin/test/report-failed-run-repair-handoff.test.mjs (new)
- scripts/analysis/report-failed-run-repair-handoff.mjs (new)
- docs/evidence/report-failed-run-repair-handoff.json (new)
- tasks/gap-domain-history-real-project-evaluation.md
- tasks/gap-report-failed-run-obligation-repair-handoff.md

## Verification notes

立案时所有 AC 未勾，验收脚本/实现尚未交付；这不是已执行或已消费的声明。原始回复和冻结数据留在既有授权 runtime 载体，只提交脱敏引用/hash/摘要，不提交私有正文、原始模型思维或秘密。实现时如需额外源码文件，先通过 ABI 明确补 Touches 并核并发 owner，不能擅自改 source codec 或报告发布路径。

## Execution record — 2027-01-01/02

**同一次失败事件的四个分割面，全部从盘上重新推导，无一条来自本会话记忆。**

| 段 | 真实取值 |
|---|---|
| ① 事件 | run `rep-20270101T135653Z-cab602`，phase=`failed`，error code `answer-count-contradicts-frozen`；shard `task:units:u000-df80677fd887`，execution 2 / attempt 1 |
| ② 义务 | task `gap-domain-history-real-project-evaluation`，`goal_ac: AC-1108`，status `needs-human` |
| ③ owner | kind `branch-commit` `task/gap-domain-history-counts-drop-refs` @ `c23ca3a9d6d15f5d1387d978ea756ae320e584e8`（"a count is of the tasks the answer was ASKED about (codec compact/v5)"）——解析器核的是「该 commit 存在 且 触及 packages/quay/src/semantic/domain-history/」，⛔ 不是「声明里写了」 |
| ④ 重判 | 同一 11941 字节，inputHash `6fc52ecd836c9c298fa4f505024c7b780f1385c46891d27ee81ee4c23f7a9249`，rawHash `65c31b60…bc08f`；unitTaskCount=4 / corpusTaskCount=10 |

**SCOPE 是算出来的，不是常量**：unit id = `u<index>-<sha256(unitTaskIds.join("\n")).slice(0,12)>`，`planTaskUnits` 从冻结快照的 10 条 corpus 重排得到 4 条成员的 `df80677fd887`。⇒「用全语料 10 替代当次 unit 4」无法再推导出这个 id，控制臂具名 `unit-scope-substituted`，不是「与某个字面量不符」。

**实现身份**：`packages/quay/src/report/run-store/run-repair-links.ts`（新，纯函数状态机 + 词汇）、`scripts/analysis/report-failed-run-repair-handoff.mjs`（新，唯一判据）、`plugin/scripts/driver-runtime.ts#readReportRepairReading`（消费面）、`plugin/scripts/meta-driver.ts`（`collectReadings` + digest + round fact + `--report-repair-round`）。

**实际执行的命令 / 退出码 / 时间窗**（窗口全部在实现 commit 之后）：

| 命令 | 退出码 | 观测 |
|---|---|---|
| `node scripts/analysis/report-failed-run-repair-handoff.mjs --emit --root /data/home/yale/work/quay` | 0 | 写 `.quay/reports/report-repair-reading.json` |
| `node --no-warnings --experimental-strip-types plugin/scripts/meta-driver.ts --root /data/home/yale/work/quay --report-repair-round` | 0 | 轮记录 `.quay/meta-driver-round.jsonl`：round 0 / run_id `meta-1798818465900` / ts `2027-01-01T15:47:45.907Z` / fact name `meta-driver` state `verified` / `value.scope="report-repair-only"` |
| `node scripts/analysis/report-failed-run-repair-handoff.mjs --check --root /data/home/yale/work/quay` | 0 | 9/9 arms PASS |
| `bash scripts/test.sh --for-task gap-report-failed-run-obligation-repair-handoff --allow-thin` | 0 | 334 tests / 331 pass / 0 fail / 3 skipped（3 条真实载体臂在本 worktree 无 `.quay/reports` 时按名跳过，绝不静默绿） |

**正反控制**：`--check` 注入四个缺陷，各具名红 —— `link-unbound`→`link-missing`、`obligation-segment-dropped`→`link-invalid`、`rawhash-tampered`→`link-invalid`（点名两份不同字节）、`scope-substituted`→`unit-scope-substituted`。关闭消费接线时 `CONSUMPTION` 在该真实载体的私有副本上红且具名，其余七臂仍绿。

**⛔ 本片交付的是交接，不是 Q8**：本树 shipping codec 为 `compact/v3`，修复声明 `compact/v5` ⇒ 状态如实为 `repair-not-ready`，重判结果带 `attributable:false`（用 v3 判 v15 时代的字节不是关于该修复的判决），下一步 `land-repair-revision`。重判通过 ≠ Q8 通过；Q8 的 AC 一条未动。

## Round 2 — 上一轮的 suite 红是本任务自己的 delta，已修（2027-01-02）

上一轮 `step=suite` 退出未落地。驱动把两个红标为 `UNRELATED`（按「失败文件不在 Touches/其直接 import 不与 delta 相交」的一跳判据），**但两个红都是本任务新增代码造成的**，不是 develop 漂移：

| 检测器 | 具名红（来自 suite 日志） | 根因 | 修复 |
|---|---|---|---|
| `packages/quay/test/kernel-record-narrow.test.mjs` ①b | `actual: ['packages/quay/src/report/run-store/run-repair-links.ts:84 isRecord(value)']` | 新模块 `run-repair-links.ts` 又手写了一份 plain-object narrowing | 改为 `import { isPlainRecord } from "../../kernel/plain-record.ts"`，删除本地声明（5 处调用点同布局） |
| `packages/quay/test/kernel-finite-number.test.mjs` ① | `got 2: ["packages/quay/src/kernel/finite-number.ts","plugin/scripts/driver-runtime.ts"]` | 新增的 `readReportRepairReading` 里内联了 `num` 箭头（同一谓词的第二份实现） | 改为 `import { finiteNumberOrNull as num } from "../../packages/quay/src/kernel/finite-number.ts"` |

**两个红都不是「检测器太严」**：每一处都是同一谓词的第二份实现，而这两个检测器存在的唯一理由就是抓这种回落。`UNRELATED` 判据在这里失效，是因为它按「失败文件是否在 delta 里」判，而这两个检测器**扫描全生产树**、把违规点名在被扫描侧（`run-repair-links.ts` / `driver-runtime.ts` 都在 Touches 内）。

修复 commit `2fd9e28a6f`。验证：`node --no-warnings --experimental-strip-types --test packages/quay/test/kernel-record-narrow.test.mjs packages/quay/test/kernel-finite-number.test.mjs` ⇒ **12/12 pass**（①/①b 全绿）。

**本轮重跑（全部在本轮修复之后）**：

| 命令 | 退出码 | 观测 |
|---|---|---|
| 上述两个 kernel 检测器 | 0 | 12 tests / 12 pass / 0 fail |
| `node scripts/analysis/report-failed-run-repair-handoff.mjs --check --root /data/home/yale/work/quay` | 0 | **9/9 arms PASS**（修复后重跑，结论未变：`rep-20270101T135653Z-cab602 → repair-not-ready (next: land-repair-revision)`） |
| `anti-drift-touches-check.ts --merge-target develop` | 0 | `8 actual file(s), all within declared Touches (10 glob(s))` |
| `registry-bare-filename-scan.ts --check` | 0 | `none in dead set (after=15)` |
| `bash scripts/test.sh --for-task … --allow-thin`（merge develop 后的树） | 0 | 334 tests / 331 pass / **0 fail** / 3 skipped（3 条真实载体臂按名跳过；`__skip__` 原因是本 worktree 无 `.quay/reports`，非静默绿） |

**一条过程更正**：本轮第一次 scoped 门把 stdout 重定向进了 worktree 内的 `.quay/`，而 `scripts/test.sh` 的 `refresh-worktree-quay` 会重建该目录 ⇒ 日志被剪掉，只剩退出码。按硬规则 3b（读不懂输入不得与合格同形）不接受「只有退出码没有读数」，改为把日志写到 worktree 之外后**重跑**；上表的 334/331 来自那次可读的重跑，不是对第一次退出码的事后追认。

**未做的事（如实）**：`--check` 与语料无关的七个臂之外，`plugin/test/report-failed-run-repair-handoff.test.mjs` 里 3 条「REAL cab602」臂在 worktree 内始终按名 skip —— 真实载体的证据来自对 `/data/home/yale/work/quay` 的 `--check`（9/9），不是来自这三条 skip 的臂。

## ADR-007 dark-axis record

- L_D directory-cycle: cycles=0（`packages/quay/test/directory-cycle.test.mjs` 13/13 arms，含「zero cycles ⇔ exit 0」与「re-injected SCC 被 arm 1 抓到」两支）——新模块 `run-repair-links.ts` 只 import `./types.ts` / `./analyzer-attempts.ts` / kernel 叶子 `../../kernel/plain-record.ts`（叶子，无出边），`report/run-store` 仍是叶子。
- L_G archguard: 该轴仍暗,理由:本片只在既有 `report/run-store` 内新增一个纯函数叶子模块并把它的读数接到既有 driver/meta 面，未新增或拆分包、未改动任何 package 边界，god-package 读数不由本片产生，故本轮不取该轴读数

## Blocker

**2027-01-01T16:53:59.505Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: a private copy of the plain-object narrowing came back — import { isPlainRecord, recordOrNull } from the kernel leaf instead [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/kernel-record-narrow.test.mjs,packages/quay/test/kernel-record-narrow.test.mjs,packages/quay/test/kernel-finite-number.test.mjs,packages/quay/test/kernel-finite-number.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：86b03377-d014-454b-990a-71998f05e32a
- **本轮处置（2027-01-02）**：上条红已定位并修复（见「Round 2」），两个 kernel 检测器 12/12 绿、scoped 门 0 fail。本条保留为历史记录，不改写成「从未发生」。
