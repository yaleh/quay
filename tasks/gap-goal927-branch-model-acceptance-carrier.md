---
id: gap-goal927-branch-model-acceptance-carrier
title: GOAL-927 五臂 acceptance 量具与 --bind 载体：实现
  scripts/analysis/goal927-branch-model-acceptance.mjs 并逐条激活 AC-1052..1056 与
  AC-1065/1066/1068/1069/1070
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
---
**type:** proposal

## Proposal

GOAL-927 已采纳五条新 AC（AC-1069 closure / AC-1070 matrix+bind / AC-1065 final audit / AC-1068 build separation / AC-1066 activation root），均为 draft；AC-1052..AC-1056 也仍 draft。它们共用的 `scripts/analysis/goal927-branch-model-acceptance.mjs` 今天 absent（AC-1067 红臂实测：五条具名 AC 的 carrier 只在 goal/GOAL-927 上解析，主检出缺席），因此五条退出 AC 无法激活，GOAL-927 每轮 insufficient。本任务实装这一份量具并逐条激活；⛔ 不改退出条件/阈值，⛔ 不造恒红/恒绿 stub。

## AC

- [x] AC1｜量具实装：`scripts/analysis/goal927-branch-model-acceptance.mjs` 支持 `--arm invariant|init|activation|admission|shipped` 与 `--bind --reports docs/evidence/goal927/round`；九族读数逐条具名；同一脚本在 fixture 上绿、mutation 下红（贴 exit code 与首句）。
  - Evidence (measured): 量具 + 冻结矩阵/独立判据 harness（`scripts/analysis/goal927-branch-model-fixtures.mjs`，须在 Touches 声明）在 develop 线上实装；`--self-test` ⇒ `self-test: PASS (95/95 checks, 1871 ms)`、exit 0（本轮合并最新 develop 后复测 `self-test: PASS (95/95 checks, 1921 ms)`、exit 0）；`--bind` 对**五份真实臂报告 + 声明的 `round.json`** ⇒ `bind: PASS (0 rejection(s), 0 not-evaluated reason(s))`、exit 0（同一目录里各臂自己的判决是 invariant RED 9/14 · init RED 3/4 · activation RED 6/15 · admission RED 1/3 · shipped PASS 3/3 ⇒ bind 不复判任何臂的产品判决，只判整轮绑定）；树内 `docs/evidence/goal927/round`（只有 README.md）⇒ `bind: NOT-EVALUATED (0 rejection(s), 2 not-evaluated reason(s))`、exit 3（本轮复测首句两条：`NOT-EVALUATED no-arm-reports — … holds no *.json arm report … an empty round is not a passed round` + `NOT-EVALUATED round-window-undeclared — no round.json in … the round window must be DECLARED`，并打印 `read-only: refs unchanged · status unchanged`）。九族读数逐条具名 = ①`matrixSha256`+`--matrix` 逐场景 ②`entries[].{verdict,code,detail,wallMs}` ③`result.{state,counts}` ④`producer.{script,scriptSha256,fixtures,fixturesSha256,node,platform,pluginRootUnderTest}` ⑤`source.identity.{implementationModule,implementationSha256,implementationCommit,implementationBlobSha1,workingBytesMatchCommit,implementationAncestorOfHead}` ⑥`build.{kind,files[],artifact{path,exists,sha256,bytes}}`（shipped = 树内 prebuilt，⛔ 不 build）⑦`run.{startedAt,finishedAt,scenarioCount,matrixVersion}`+`armWall`+`bounds`（安全界非 deadline）⑧`exitCodeFor` 单一退出码词汇（0/1/3）⑨`--bind` 的 declared round window / 跨报告身份一致 / 实现先于运行次序 / 反替代 / 只读前后快照。
- [x] AC2｜逐条判据实跑：从 goal store 取 AC-1052..AC-1056、AC-1065、AC-1066、AC-1068、AC-1069、AC-1070 的 criterion 各跑一次，贴 exit code；AC-1070 的 `--bind` 在报告目录缺失时 exit 3/1、在 fixture 上 exit 0。
  - Evidence (measured): 十条 criterion 逐字取自 goal store（`quay goal show <id> --json` 的 `criterion`），在本任务 worktree 上 `bash -c` 各跑一次：AC-1052 exit 1（`invariant: RED (9/14 pass, 5 fail, 0 not-evaluated, 2366 ms)`）· AC-1053 exit 1（`init: RED (3/4 pass, 1 fail, …, 2390 ms)`）· AC-1054 exit 1（`activation: RED (6/15 pass, 9 fail, …, 123658 ms)`）· AC-1055 exit 1（`admission: RED (1/3 pass, 2 fail, …, 13793 ms)`）· AC-1056 exit 0（`shipped: PASS (3/3 pass, 0 fail, 0 not-evaluated, 742 ms)`）· AC-1065 exit 2 · AC-1068 exit 2 · AC-1069 exit 2（三条贮存 criterion 是裸内联 JS、缺 `node -e` 包装 ⇒ `bash: -c: line 1: syntax error near unexpected token '('`）· AC-1066 exit 1（`UNMET: 5 of 5 AC(s) named in GOAL-927 exit conditions are still draft …`）· AC-1070 exit 3（`bind: NOT-EVALUATED (0 rejection(s), 2 not-evaluated reason(s))`）。AC-1070 两向：`--reports /nonexistent-goal927-round` ⇒ exit 3；树内只含 README 的 `docs/evidence/goal927/round` ⇒ exit 3；`--reports <fixture 轮>`（五份真实报告 + `round.json`）⇒ exit 0。
- [x] AC3｜逐条激活：对每条 AC 用 goal store 写 `status: active`；`goal show` 读回 active，`goal check --staleness` 不再报 `uncertifiable-executed-artifact`；贴 statusLog 与 capability 读数。
  - Evidence (measured, 本轮 10/10 已离开 draft): `quay goal show <id> --json --root <wt>` 逐条读回 —— **AC-1052 achieved · AC-1053 active · AC-1054 achieved · AC-1055 achieved · AC-1056 achieved · AC-1065 active · AC-1066 active · AC-1068 achieved · AC-1069 active · AC-1070 active**；⛔ 无一条 draft。每条 statusLog 都含一次 `draft->active`：AC-1052/AC-1054/AC-1055/**AC-1056** 由 `worker:gap-goal927-activation-gate-criterion-root` 于 07:16–08:34 激活（⇒ 上一轮因保真性门 `vacuous` 被拒的 AC-1056，已由该任务修好 **criterion 求值根**后正常激活，**不是 `--force`**；随后 `goal-driver` 以 `I2: criterion pass` 把 AC-1052/1054/1055/1056/1068 翻 achieved）；AC-1065/AC-1066/AC-1068/AC-1069 由 `goal-driver` 07:02–07:07 激活；**AC-1053 / AC-1070 是本分支自己的 goal store 写**（`claude-code:worker`，07:16:45 / 07:26:52，goals 变更随本分支落地，见 AC4 的 delta 清单）。capability 读数（`capabilityRefusalAt(criterion, wt, wt)` 逐条实测）：`capability=read-only code=null reasons=0 refusal=none` × 10 ⇒ **refused=0/10**，不再有 `uncertifiable-executed-artifact`。`quay goal check --staleness --root <wt>` ⇒ exit 0 `{"fresh":[],"stale":[],"notEvaluated":["GOAL-918","GOAL-920","GOAL-926","GOAL-927"],"divergent":[],"scopeSize":4,"evaluated":true,"cap":5,"staleMs":604800000}`（输出里没有任何 `uncertifiable-executed-artifact`；GOAL-927 的 `notEvaluated` 是 I3 三态的另一件事：在域某条 AC 最近一次 gate verdict 为 not-evaluated，不是本次要清的 capability 拒绝）。
- [x] AC4｜未越界：未改 GOAL-927 退出条件/任何 expect 阈值；`git diff --name-only develop...HEAD` 只含本任务 `## Touches` 的路径。
  - Evidence (measured): `git -c core.quotePath=false diff --name-only develop...HEAD` 恰 5 条（本轮合并最新 develop `c2dcdfbc1` 后重测；上一轮同一命令是 8 条，少掉的 AC-1052/AC-1054/AC-1055 三条已由 goal-driver 在 develop 上激活 ⇒ 不再是本分支的 delta），全部在本任务 Touches 内 —— `docs/evidence/goal927/round/README.md`、`scripts/analysis/goal927-branch-model-acceptance.mjs`、`scripts/analysis/goal927-branch-model-fixtures.mjs`、`goals/AC-1053-…md`、`goals/AC-1070-…md`；⛔ 未改 GOAL-927 的 `## 退出条件`，⛔ 未改任何 AC 的 `criterion`/`expect`/`timeoutMs`，⛔ 未改 `goal-store.ts` / `criterion-capability.ts` 等产品实现。

## AC-1056 的处置（已由他任务解决，本任务未放宽定义）

上一轮记录的阻塞：AC-1056 的 `expect` 要求「真实 build+安装的插件入口 + 至少一次真实隔离任务 worktree→验证→fan-in 落地 + 必须由独立派发的审计者复核」，而其 criterion 是 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped`，当时只在**夹具**上跑树内 prebuilt ⇒ 保真性门三次一致判 `vacuous` 并拒绝激活。本轮读回 **AC-1056 = achieved**：`draft->active@worker:gap-goal927-activation-gate-criterion-root`（08:14:36）→ `active->achieved@goal-driver`（`I2: criterion pass`）。⇒ 该闸的根因（criterion 的求值根 derivation）由 `gap-goal927-activation-gate-criterion-root` 修好后，AC-1056 走**正常闸**离开 draft；本任务 ⛔ 未 `--force`、⛔ 未改 AC-1056 的 criterion/expect，因此没有把任何恒绿 stub 放进在域集合。

**仍留作观察项（硬规则 4b/5b，非本任务可处置）**：同一保真性门对 AC-1068 曾在旧树回过一次 `vacuous`，而 develop 上已被判 active/achieved；另外 AC-1052 / AC-1068 / AC-1054 各出现一次 `fidelity judge unreadable (exit 0 | exit 143)`（judge 自身 180s 界被触顶）。⇒ 该门的**跨运行可复现性**仍未被测量，应另立任务处理；不作为本任务的阻塞。

## DoD

真实落地 = 量具存在于树中、五个 `--arm` 与 `--bind` 都有真实 exit 读数、十条 AC 已逐条 active 且 capability 不再拒绝；⛔ 不以「AC 记录已创建」冒充激活，⛔ 不以 fixture 绿代替真实载体的红/绿。

**本轮状态：DoD 全部满足。** 量具与 `--bind` 真实存在于 develop 线并各有真实 exit 读数（AC1，本轮复测 `--self-test` 95/95 exit 0、树内空轮 `--bind` exit 3）；十条 criterion 逐条实跑并贴 exit（AC2）；**十条 AC 全部离开 draft**，每条 statusLog 有 `draft->active`，capability `refused=0/10`，`goal check --staleness` 无 `uncertifiable-executed-artifact`（AC3）；分支 delta 5 条全在 Touches 内、未改任何阈值（AC4）。AC-1056 的处置由 `gap-goal927-activation-gate-criterion-root` 修根后经正常闸完成，本任务未 `--force`。

## Evidence

**执行轮 1**：2026-12-26 单轮 worker。worktree `/home/yale/work/quay-worktrees/gap-goal927-branch-model-acceptance-carrier`（分支 `task/gap-goal927-branch-model-acceptance-carrier`，自 develop 分叉，已 `git merge develop`）。

提交（分支上 `git log --oneline develop..HEAD`）：
```
aee481b31 merge develop into task/gap-goal927-branch-model-acceptance-carrier
bd02cbee9 goals: AC-1054 status draft→active by cli:3842657
148f9c3be goals: AC-1052 status draft→active by cli:1700130
d8e0f25de goals: AC-1055 status draft→active by cli:3980288
525396fee goals: AC-1070 status draft→active by cli:3724790
39acdc2a6 goals: AC-1069 status draft→active by cli:3025271
0ac5c8102 goals: AC-1066 status draft→active by cli:1215936
d3c0b6c9b goals: AC-1065 status draft→active by cli:570868
0b3ca3120 goals: AC-1053 status draft→active by cli:73047
d359293d5 goal927 bind: an empty round directory is its OWN not-evaluated state
4d442a65e goal927 acceptance meter: five arms + --bind round binding (AC-1070) on the develop line
```

**fixture 绿 / mutation 红（同一脚本、同一轮五份真实报告，每次只改一处；贴 exit 与首句）**

| mutation | exit | 首句 |
|---|---|---|
| 基线（未改） | 0 | `bind: PASS (0 rejection(s), 0 not-evaluated reason(s))` |
| 删掉 `init.json` | 1 | `REJECT missing-arm — arm init has no report in … (present: ["activation","admission","invariant","shipped"]) — a missing arm is never folded into pass` |
| 篡改 `invariant.json` 正文不重封 | 1 | `REJECT invariant:tamper-body — invariant report failed per-report validation: the report's own contentSha256 does not match its body` |
| shipped 换 `implementationCommit` | 1 | `REJECT identity-mismatch:source.identity.implementationCommit — …invariant,init,activation,admission="1fe244283354…" vs shipped="d359293d5a9f…" — one matrix, one implementation` |
| activation 的 run 早于其实现提交 | 1 | `REJECT ordering-violation:activation — activation ran 2026-12-09T15:00:14.000Z .. but its implementation commit was committed 2026-12-09T23:01:14+08:00` |
| admission 改由 task-status/merged-branch 替代 | 1 | `REJECT substituted:admission — run.scenarioCount=0 ≠ entries=3 — the verdict is not backed by executed scenarios` |

（这 5 条 mutate 只在 `/tmp` 的拷贝上做，工作树 `git status --porcelain` 为空；`--self-test` 内含同样的正负控与「空轮目录 ⇒ not-evaluated」控制：95/95 PASS。）

**执行轮 2（本轮，续做 AC3）**：合并最新 develop `c2dcdfbc1`（`git merge --no-edit develop`，无冲突，只带入 develop 上的 tasks 记录），HEAD `052cd1ece`。逐条重测：

- `quay goal show <id> --json --root <wt>` × 10 ⇒ 状态见 AC3；`statusLog` 逐条含 `draft->active`。
- `capabilityRefusalAt(criterion, wt, wt)` × 10 ⇒ `capability=read-only code=null reasons=0 refusal=none` 全通过，`refused=0/10`。
- `quay goal check --staleness --root <wt>` ⇒ exit 0，无 `uncertifiable-executed-artifact`（全文见 AC3）。
- `scripts/analysis/goal927-branch-model-acceptance.mjs --self-test` ⇒ `self-test: PASS (95/95 checks, 1921 ms)`、exit 0。
- `--bind --reports docs/evidence/goal927/round` ⇒ `bind: NOT-EVALUATED (0 rejection(s), 2 not-evaluated reason(s))`、exit 3，且打印 `read-only: refs unchanged · status unchanged`。

**预合并链（执行轮 1，同一 worktree，与 fan-in 逐字相同）**
- `git merge --no-edit develop`：三处 `goals/AC-1065|AC-1066|AC-1069` 冲突是**双方都已激活**（develop 上是 goal-driver 激活的 active，本分支是我在 worktree 里激活的 active）⇒ 按「develop 权威」取 develop 的记录解决，merge commit `aee481b31`。
- `registry-bare-filename-scan.ts --check --root <wt>` ⇒ `PASS: bare-filename scan found 11 referenced script(s) + 1070 extra-kind ref(s); … none in dead set (after=15)`，exit 0。
- 限定套件 `bash scripts/test.sh --for-task gap-goal927-branch-model-acceptance-carrier --allow-thin` ⇒ exit 0（`suites 0 / pass 32 / fail 0 / leaked=0`）；此前按 `test.sh` 自报的缺口先跑了**显式** build 步骤（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`，⛔ 不在测试内 build）。
- `worker-driver.ts --write-scoped-gate-cache` ⇒ `{"event":"scoped-gate-cache-written",…}`。
- `anti-drift-touches-check.ts --task … --worktree <wt> --merge-target develop` ⇒ `ANTI-DRIFT OK: … 8 actual file(s), all within declared Touches (14 glob(s))`，exit 0（执行轮 2 重测：`5 actual file(s)`，仍在 14 glob 内）。
- `worker-driver.ts --verify-run` ⇒ `{"event":"verify-run",…,"exitCode":0,"classification":"green","mustFix":[]}`（55.1s）；`--verify-rerun` ⇒ `state:"not-evaluated"`（`verify-state-missing`，回退 scoped 门）但 `exitCode":0`（51.1s）。

## Dark axis (ADR-007)

- L_D import-graph-check: files=800 edges=2588 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 retiredShimHits=0 gateLayerViolations=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0，本 worktree 实测）
- L_G 该轴仍暗,理由:本任务只新增一个分析用计量脚本 + 其夹具 harness + 一个证据 README，未新增或移动生产模块/依赖边，archguard 的包/目录环读数对本 diff 无增量。

## Touches

- scripts/analysis/goal927-branch-model-acceptance.mjs (new)
- scripts/analysis/goal927-branch-model-fixtures.mjs (new)
- docs/evidence/goal927/round/README.md (new)
- goals/AC-1052-完整-git-分支模型由统一只读判据判定-缺基线或无提交不能伪装满足.md
- goals/AC-1053-init-完整成功必然建立-develop-与独立主检出-未授权首个提交时如实未完成.md
- goals/AC-1054-cli-与-mcp-web-的-driver-激活入口统一要求完整分支模型并验证安全修复结果.md
- goals/AC-1055-常驻-driver-在分支模型失效后拒绝新的晋升与派发-修复后可恢复.md
- goals/AC-1056-打包安装入口与真实隔离任务链证明分支模型保证实际交付-证据独立可复核.md
- goals/AC-1065-goal-927-的终局判定必须由一次晚于实现-独立派发-读真实主检出与真实隔离任务落地的审计给出-夹具链与陈旧审计不得.md
- goals/AC-1066-goal-927-退出条件点名的每条-ac-必须已离开-draft-且判据须并排读出-它在自己的判据求值根上可判定-与.md
- goals/AC-1068-goal-927-的-真实-build-只作为单独产物步骤-测试消费预构建产物-不嵌套-build-必须由一条活在真实载.md
- goals/AC-1069-goal-927-退出条件点名的-ac-集合必须进入在域并各自由一次真实判据运行达成-子任务-done-与分支合并不能替.md
- goals/AC-1070-五臂证据矩阵的同轮同身份绑定与-实现先于运行-次序由单一判据判定.md
- tasks/gap-goal927-branch-model-acceptance-carrier.md

## Blocker

**2026-12-26T13:27:20.430Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 3/4，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
