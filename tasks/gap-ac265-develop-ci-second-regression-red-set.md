---
id: gap-ac265-develop-ci-second-regression-red-set
title: AC-265 第二次回归：develop CI 自 2026-11-06 起零 decisive 绿，当前红集 7 个文件（1 条真树 + 5 条
  CI 宿主 + 1 条级联）；上一次宿主可移植修复已落地但未覆盖
status: ready
labels:
  - gap
  - defect
  - delivery-critical
  - priority:p1
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-265
---
## Finding

**AC-265（GOAL-020 退出条件①，`long-term: true`）本轮重新求值 exit 1；两次独立测量给出同一结论。**

- 本轮直接重跑 criterion（2026-12-16，即本任务立案前的第二次测量）：`CAUSE=still-red — 548 decisive develop CI runs after 2026-12-07T04:59:50Z, none with conclusion=success`，exit 1。
- 上一次读数（`goal_get AC-265` 的 evidence，2026-12-14T02:39:18.496Z）：`CAUSE=still-red — 452 decisive develop CI runs after 2026-12-07T04:59:50Z, none with conclusion=success`。
- 载体自算（`.quay/ci-runs.jsonl`，4497 行；`branch=develop ∧ workflow∈{CI,ci.yml}` 行 4271；success 合计 521）：**develop 最后一次 CI decisive 绿是 run `42191994822`（2026-11-06T09:02:20Z，testFiles=965）**，此后全红。窗口后 548 条 decisive（success|failure；cancelled 按设计不计）里 success = **0**。
- 窗口起点 `2026-12-07T04:59:50Z` = `git log -1 --format=%ct -- plugin/scripts/ci-runs-collect.ts`（提交 `8ab3034ce`）。**锚点前移不是失败原因**——即便把窗口放宽到 11-06 之后，develop CI 仍零绿；要修的是 CI 红，不是判据锚点。

### 当前红集（run `49746909257`，2026-12-16T07:47:08Z，headSha `ad9e659826`，branch=develop）

`gh run view 49746909257 --log-failed` 里 `__PERFILE__ … passed=false` 共 **7** 个文件（`grep -c` = 7）。⚠️ 下表是本轮读数；执行时**必须重新取证**，⛔ 不要照抄。

| 文件 | CI 断言 | 本机今天实测（同一 develop 树；`author == develop`，0 分歧） | 判定 |
|---|---|---|---|
| `plugin/test/select-tests-for-touches.test.mjs` | AC3 `--scan-scope-audit`: `unclassified: 1` | **复现**：`select-tests-for-touches.ts --scan-scope-audit` → `unclassified (first 1): plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`；`FAIL: declared (47) + exempt (4) != detected (52)` | 真树缺陷 |
| `plugin/test/build-memory-scope-contract.test.mjs` | `'object' !== 'number'`（`:265`） | 8/8 pass | CI 宿主 |
| `plugin/test/direct-to-develop-bypass-check.test.mjs` | 期望 NOT-EVALUATED exit 3，实得 exit 0 + `evaluated:true reason=no-direct-commits-in-range` | 81/81 pass | CI 宿主（fresh clone 的 reflog 不完整） |
| `plugin/test/suite-two-slot-canary.test.mjs` | AC3 `ENOENT … .git/full-suite.lock` | 2/2 pass | CI 宿主（运行时序） |
| `plugin/test/agy-stage1-adapter.test.mjs` | E7 `the self-check must pass on a complete install` | 46/46 pass | CI 宿主 |
| `plugin/test/runner-grouping-list-groups-s03.test.mjs` | AC3 `scan-scope audit must be clean`（与第 1 行同根） | 1/1 pass | 归因待重取 |
| `plugin/test/checker-mutation-check.test.mjs` | 恢复后仍红的 checker：`profiles-role-coverage-check` / `test-group-downgrade-check` / `version-consistency-check` | 未整文件复跑（CI 上 123s）；`test-group-downgrade-check.ts` 本机 **PASS**（`files=1174`） | 级联 / 待重取 |

同一 run 的 `scripts/test.sh --group product,engine --list-files` 在 CI 上 **exit 1**，stderr 逐字 `FAIL: 5 un-reasoned @test-group downgrade(s)`，命中的是 `399e1e2`（2026-09-08）与 `a0f43dd`（2026-08-25）两个**baseline 之前的旧提交**；而**本机同一检查 PASS**（`1174` glob 文件 vs CI 的 `1175`）。⇒ 守卫在 CI 上**重扫了 enforcement baseline 之前的历史债务**，正是它自己头注释（`test-group-downgrade-check.ts:14`「historical debt is never re-scanned」）禁止的形态；根因指向 `baseTarget` 快照读取在 CI 上退化成空集（`presenceAndGroupsAtRev` 的 `git grep <rev>` 未取到 ⇒ 所有当前 target 文件都成了候选）。⛔ 按硬规则 3b，**读取失败不得与「无违规」共用同一个值**。

### 本轮重取证（2026-12-16，worker；⛔ 上表读数已过期，以本节为准）

**最新完成的 develop failure run = `49752241711`（headSha `85e50097b`，08:20:20Z）。** `gh run view 49752241711 --log-failed` 的 `__PERFILE__ … passed=false` 去重后是 **5 个文件**（上表的 7 个里有 2 个已不在本 run：`runner-grouping-list-groups-s03` 与 `checker-mutation-check`；它们的失败在本次读数中不存在，**不照抄**）：

| 文件 | 本 run 的 CI 断言 | 本机同一树实测 | 判定 |
|---|---|---|---|
| `plugin/test/select-tests-for-touches.test.mjs` | AC3 `--scan-scope-audit`（`unclassified: 1`） | **复现**，见 AC3 | 真树缺陷（本轮已修） |
| `plugin/test/build-memory-scope-contract.test.mjs` | `Expected values to be strictly equal` → `:265` `typeof memoryMaxBytes === 'number'` 得 `object`（null） | 8/8 pass | CI 宿主：cgroup `memory.max` 读不到，而记录仍自称 `readingsEvaluated:true` |
| `plugin/test/direct-to-develop-bypass-check.test.mjs` | 期望 NOT-EVALUATED exit 3，实得 exit 0（`evaluated:true`，`no-direct-commits-in-range`） | 81/81 pass | CI 宿主：fresh clone 的 reflog 形（`clone: from`）已被词汇表识别 ⇒ 该 host 能判定 |
| `plugin/test/suite-two-slot-canary.test.mjs` | AC3 `ENOENT … .git/full-suite.lock` | 2/2 pass | CI 宿主：锁文件时序 |
| `plugin/test/agy-stage1-adapter.test.mjs` | E7 `the self-check must pass on a complete install` | 46/46 pass | CI 宿主：完整安装自检 |

`select-tests-for-touches` 的失败在 `runner-grouping-list-groups-s03` 里的同根形态（`--list-files` exit 1）本 run **不再出现**：`test-group-downgrade-check` 在本 run 三次调用**全部 PASS**（`baseline 8ea050c7, 1174 glob file(s)`）。

**⛔ 上一版 Finding 的根因判断是错的，此处更正。** 旧文写「5 条命中全部来自 baseline 之前的旧提交 ⇒ 历史重扫」。实测（本机同一 commit `ad9e659826`）：

- `DEFAULT_BASELINE = 8ea050c7` 的提交日期是 **2026-08-20**；`a0f43dd` 是 **2026-08-25**、`399e1e2` 是 **2026-09-08** ⇒ **两者都在 `baseline..HEAD` 区间内**，被扫到是**合法**的，不是历史重扫。
- 拦住它们的从来不是区间，而是 `!baseTarget.has(f)`（「baseline 已是 target ⇒ 历史债务，不再重扫」）。实测这 4 个文件在 **baseline 与 HEAD 都是 target**：`quay-init.test.mjs` = serial/serial、`quay-init-tmux-detection.test.mjs` = lowconc/lowconc、`runner-grouping-flags-only.test.mjs` = serial/serial、`select-tests-for-touches.test.mjs` = serial/serial。
- ⇒ **直接原因**：CI 上那次 `baseTarget` 快照读取退化（`presenceAndGroupsAtRev` 的 batched `git grep <baseline>` 失败/读不到），旧代码把「读不到」折成「空 group map」⇒ 每个 present 文件回落 `engine` ⇒ `baseTarget` 为空 ⇒ 过滤失效 ⇒ 4 个文件的 5 条 `[committed]` 全部成为候选。这是**硬规则 3b 的读取失败与合格同形**，不是判据区间的错。
- 同一 commit 本机 `1174` 文件 PASS、CI `1175` 文件 FAIL ⇒ 差异是**宿主状态的读取**，不是树。本轮修法见 AC5。

### 为什么上一次修法没有保住（这是 AC-265 的第二次失败）

`tasks/gap-ci-suite-host-parity-root-container.md`（`goal_ac: AC-265`，2026-12-14 12:46 翻 done）落地了 `a86d6aa1f "test: make the suite host-portable (root + cgroup envelope)"`，但它的 **AC1 / AC2 / AC3 三条全部带 `（待外部）` 且未勾**——`done` 只意味着代码合并。今天（修复落地后 2 天）的 CI 仍红在 `plugin/test/build-memory-scope-contract.test.mjs`，**那正是它表格里点名的文件之一**，断言形态也一样（`:265` 期望 `'number'`，CI 得 `'object'`）。⇒ 宿主可移植化没有覆盖这条臂，而「等一条绿 run」的外部腿从未跑完。

⚠️ 同 GOAL 的另一条先例 `tasks/gap-develop-ci-first-decisive-green.md`（2026-09-15 done）的 AC5/DoD 同样逐字留着 `（待外部）`。**两次 done 都不等于本保证成立**：本任务的 done 只能由生产载体里的一条真实 green run 承载。

<!-- dedup-ref -->去重与粒度：`goal_ac: AC-265` 的既有任务 4 条（`gap-develop-ci-first-decisive-green` / `gap-ci-runs-collect-gh-fallback-defeats-unavailable-test` / `gap-dashboard-driver-status-card-ci-red` / `gap-ci-suite-host-parity-root-container`）**全部 done**，按机制应新立而非重复；`task-granularity-advice.ts` 对本任务草稿 Touches 返回 `peers: []` / `mentions: []` ⇒ 判定 **separate**（与当前 4 条 open ready 任务无 Touches 交集）。

## Requested action

1. **先重新取证**（⛔ 不照抄上表）：取最新一条完成的 develop failure run，`gh run view <id> --log-failed`，列出每个 `__PERFILE__ … passed=false` 文件与 ✕ 断言；逐行对照本机复跑（同一 develop 树）。若本机出现 `PREBUILT_DIST_STALE`（exit 3），先按 `scripts/test.sh` 头注释重建 dist 再跑——**那是本机假红，不是树红**（本轮 `select-tests-for-touches` 的 AC10/AC11 正是此形态）。
2. **真树缺陷**：`plugin/scripts/scan-scope-declarations.json` 补 `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`（commit `19d5269e6` 引入）的声明或 exempt —— 按该文件自己的两条轴判定它究竟是不是 scan-type，⛔ 不用「塞进 declared」把语义问题糊过去；同时处理 `declared-but-not-detected: plugin/test/list-script-basenames-single-source.test.mjs`。
3. **CI 宿主臂**（表中第 2/3/4/5 行）：逐条改成在 CI 宿主上也能取真的判据（root 容器 + 64GiB / 32-cpuset cgroup、fresh clone 的 reflog 不完整、`.git/full-suite.lock` 的时序），复用仓库已有 root-aware / cgroup-aware / isolated-HOME 先例。每条必须给**两臂**：precondition 缺席 ⇒ 具名 `not-evaluated`/skip（与「合格」**不同取值**）；precondition 在场 ⇒ 对一个人为注入的回归仍能取假。⛔ 不删测试文件、不缩 `scripts/test.sh` 的 glob、不把断言删空。
4. **降级守卫的读取退化**（`plugin/scripts/test-group-downgrade-check.ts`）：baseline 快照读不出来时返回**独立取值**（NOT-EVALUATED，exit 3），⛔ 不与「0 违规」共用出口；并查明 CI 上那次 `baseTarget` 为空的直接原因（候选：`git grep <rev>` 在 root/容器下非 0；`canonicalTestFiles` 多出的第 1175 个文件）。那 5 条 `[committed]` 命中全部来自 baseline 之前的提交 ⇒ 是**历史重扫**，不是真违规。
5. **`checker-mutation-check` 的 3 条「恢复后仍红」**：先分清哪条是第 4 条的级联、哪条是 checker 自身真红（本机 `test-group-downgrade-check` PASS 是负控制起点），逐条归因；⛔ 不许把 mutation 例外的名字加进白名单来换绿。
6. **触发并核实一条真实 develop run**：修复落到 develop 后 `gh run watch <id>` / 轮询直到有一条 completed 的 decisive run；被后续 push 顶替的 cancelled 不算（按设计不计），必要时重触发。
7. **不许靠少跑测试换绿**：绿 run 的 `__GROUP__ … files=N` ≥ **紧邻前一次** decisive run 的同读数；`git diff --diff-filter=DR --name-only <base>...HEAD -- '*.test.mjs'` 与 `git diff <base>...HEAD -- scripts/test.sh` 都必须为空。
8. **收尾**：任务体只经 ABI 写；落地提交只含本任务文件与本任务代码；改动文件补进 `
**本轮执行状态（2026-12-16，worker）**：AC1 / AC2 / AC4① 仍 `（待外部）`——它们只能由「本任务落地后的 develop 真实 run」承载，本轮不可能自证；AC4 的②（本机两臂）也未完成：`build-memory-scope-contract` 的 `memoryMaxBytes=null` 而记录仍自称 `readingsEvaluated:true` 是**生产者**的 3b 缺陷（未改），`suite-two-slot-canary` 的锁时序与 `agy-stage1-adapter` 的完整安装自检同样未改，`direct-to-develop-bypass-check` 的那条断言读的是「本机 reflog 已被 gc」这一宿主状态（fresh clone 下该前提不成立）。⛔ 因此本任务**不得**被翻成 done：绿 run 与宿主臂两读数都还缺。

该轴仍暗,理由:本轮只改两处读取纪律与一条声明数据（未新增/移动模块、未新增 import 边），L_D/L_G 结构不变且未重跑 archguard——不以「看起来没动」冒充读数。

## Touches`（若新增 `plugin/scripts/*.ts`，同时登记 capability-catalog declarations + outline + laydown）。

## Acceptance Criteria

- [ ] **AC1（真交付：develop 有一次 decisive 绿且 AC-265 exit 0）**：在 `git log -1 --format=%ct -- plugin/scripts/ci-runs-collect.ts` 之后，`.quay/ci-runs.jsonl` 中存在 `branch=develop`、`workflow∈{CI,ci.yml}`、`conclusion=success` 的 run 且其 `testFiles ≥` 紧邻前一次 decisive run 的 `testFiles`；逐字重跑 AC-265 的 criterion 得 **exit 0**，贴出全文与该 runId。（只能在本任务落地并触发 CI 之后满足）（待外部）
- [ ] **AC2（⛔ 绿不是少跑测试换的）**：贴 green run 与紧邻前一次 decisive run 的两个 `__GROUP__ … files=N` 整数（green ≥ 前一次）；`git diff --diff-filter=DR --name-only <base>...HEAD -- '*.test.mjs'` 与 `git diff <base>...HEAD -- scripts/test.sh` 均为空。（依赖同一条尚未产生的 green run）（待外部）
- [x] **AC3（真树红修掉，且判据能取假）**：`node --experimental-strip-types plugin/scripts/select-tests-for-touches.ts --scan-scope-audit` exit 0 且输出 `unclassified: 0`；负控制：临时放入一个未声明的 scan-type 测试文件 ⇒ 同一命令 exit 非 0 并指名它（两臂读数都贴）。**本轮两臂读数**：正臂（真实生产树）`detected 52 / declared 47 / exempt 5 / unclassified 0` + `OK: every scan-type test is declared or exempt`，**exit 0**；负臂（临时放入 `plugin/test/zz-negative-control-scan-type.test.mjs`，其代码为 `readdirSync(path.resolve(__dirname, "..", "scripts"))`，未声明）⇒ 同一命令 **exit 1**，`unclassified (first 1): plugin/test/zz-negative-control-scan-type.test.mjs`，`FAIL: declared (47) + exempt (5) != detected (53)`；该文件在负臂运行后立即删除（`git status --short plugin/test/` 为空）。**判定走 exemption 轴而非 declared**：该测试只按 `AC-986-` 前缀查**一条** goals 记录，不对 goals/ 的存量断言族性质——新增一个 goal 文件不会让它红，故 declared 轴会错误地宣称「新增 goals 文件必须选中我」。`declared-but-not-detected: list-script-basenames-single-source.test.mjs` 是该 JSON `_comment` 与 audit 头注释写明的 informational（委托 `listScriptBasenames` 的家族扫描，detector 看不见），不计入 FAIL 算术。
- [ ] **AC4（CI 宿主臂逐条两臂可归因）**：对 Finding 表里每一条 CI-only 红给出 ①该文件在**真实 CI 日志**里 `passed=true` 的行；②本机两臂读数（precondition 缺席 ⇒ 具名 not-evaluated/skip 且与该臂合格取值不同；precondition 在场 ⇒ 对人为回归仍 fail）。（①真实 CI 行要等落地后的 develop run）（待外部）
- [x] **AC5（守卫读取退化为独立取值）**：构造「baseline 快照不可读」，证明 `test-group-downgrade-check.ts` 返回 NOT-EVALUATED（exit 3）而非 0 违规；给出 CI 上那 5 条历史重扫命中的直接原因；`bash scripts/test.sh --group product,engine --list-files` 在修复后的取数环境下 exit 0。**本轮三腿读数**：①**真实 argv / 生产量**：`node --experimental-strip-types plugin/scripts/test-group-downgrade-check.ts --root <真实 checkout> --json` 在真实树上打印 `files=1174`、`evaluated=true`、`violations=[]`，**exit 0**；②**构造臂（真实 object store，非 fixture 替身）**：临时 git 仓内 HEAD 有自己的 blob、删除 **baseline 的 blob** 后，修前代码（`git show HEAD:plugin/scripts/test-group-downgrade-check.ts` 落地成临时副本运行）**exit 0**（假 PASS = 旧行为），修后代码 **exit 3** 并打印 `NOT-EVALUATED: … git grep <base> exited 1: error: '<base>:plugin/test/f.test.mjs': unable to read <oid>`；③`bash scripts/test.sh --group product,engine --list-files` **实跑 exit 0**（1045 行、`tmp-root-telemetry … leaked=0`）。**CI 上那 5 条的直接原因**：`baseTarget` 快照读取退化 ⇒ 硬规则 3b 的「读不到」被折成「空 group map」⇒ 过滤失效（详见上节更正：那 5 条不是历史重扫，两个提交都在 baseline 之后）。**修法**：`gitFilesAtRev` / `presenceAndGroupsAtRev` / `targetTokenCommits` 三处读取各自返回 `{value, readable, reason}`；`git grep` 的 exit 1 只在**没有** `fatal:`/`error:` 诊断时才算「无匹配」（读不到 blob 时 git 同样 exit 1 但带 `error: … unable to read`）；任一快照不可读 ⇒ `evaluated:false` + 指名失败的读，CLI exit 3。自检：`--selftest` 13/13、`checker-mutation-cases/test-group-downgrade-check.sh` exit 0、真实树仍 PASS。
- [x] **AC6（门与登记）**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac265-develop-ci-second-regression-red-set.md` exit 0；`bash scripts/test.sh --for-task gap-ac265-develop-ci-second-regression-red-set` exit 0（若红于 `PREBUILT_DIST_STALE`，先按 `scripts/test.sh` 头注释重建 dist 再跑，并在证据里注明）；`## Touches` 覆盖实际改动。**本轮读数**：①`task-schema-check` ⇒ `N/A legacy (no schema marker)`、`0 pass, 1 N/A-legacy, 0 fail`、**exit 0**；②scoped 门 **exit 0**——首次跑得 `PREBUILT_DIST_MISSING`（exit 3，非测试红），按头注释在 worktree 内跑 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`（exit 0）后重跑至绿；③抗漂移 `anti-drift-touches-check --merge-target develop` = `3 actual file(s), all within declared Touches (10 glob(s))`，`registry-bare-filename-scan --check` exit 0（dead set none，after=15）。

## Definition of Done

**REAL LANDING（DIR-026 Reading A）**：交付物不是「本机套件绿了」，而是生产载体 `.quay/ci-runs.jsonl` 里有一条 **develop CI `success`**，且 AC-265 的 criterion 在该载体上 **exit 0**；必须点名该 run 的 `runId`，并给出它与紧邻前一次 decisive run 的 `testFiles` 对比。fixture / 手工 append / 注入数据不算（硬规则 4 推论三）。同时 `git diff --diff-filter=DR --name-only <base>...HEAD -- '*.test.mjs'` 为空——没有靠删/改名测试换绿。

## Touches

- `plugin/scripts/scan-scope-declarations.json`
- `plugin/scripts/test-group-downgrade-check.ts`
- `plugin/test/select-tests-for-touches.test.mjs`
- `plugin/test/helpers/runner-grouping-list-groups-harness.mjs`
- `plugin/test/build-memory-scope-contract.test.mjs`
- `plugin/test/direct-to-develop-bypass-check.test.mjs`
- `plugin/test/suite-two-slot-canary.test.mjs`
- `plugin/test/agy-stage1-adapter.test.mjs`
- `plugin/test/checker-mutation-check.test.mjs`
- `tasks/gap-ac265-develop-ci-second-regression-red-set.md`