---
id: gap-ci-unevaluable-guarders-input-or-exemption
title: gate-event-coverage-check 与 direct-to-develop-bypass-check 在 CI 上结构性恒为
  NOT-EVALUATED——要么给 CI 可得的输入，要么登记具名豁免并移出「已布防」清单
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**现象（直接量，2026-12-14，两次独立 run 各一条）**：
- run 49217579578 `:1705-1706` 与 run 49288369795 `:1299-1300` 都出现：
  `STATIC_CHECK_NOT_EVALUATED: gate-event-coverage-check`
  `STATIC_CHECK_NOT_EVALUATED: direct-to-develop-bypass-check`
- 本地同一 commit 上，`gate-event-coverage-check` **PASS**（窗口 2026-12-11..13 覆盖率 100%）、`direct-to-develop-bypass-check` 退出 **3**。

**为什么 CI 上恒不可评估**：
- `gate-event-coverage-check.ts` 头注释自述「载体读不到 / git 不可用 / 窗口内零落地 ⇒ exit 3 NOT-EVALUATED」，它读的是 `.quay/gate-events.jsonl`——该文件 **gitignored**，CI 的干净检出里不存在 ⇒ 结构性缺席。
- `direct-to-develop-bypass-check` 读 ref 历史（reflog / `rev-list` 分类）；CI 检出没有这些本地 ref 与 reflog ⇒ 同样落到第三态。

**问题不是「它们红了」，而是「它们什么都不说」**（硬规则 9：可见性 ≠ 执行）：两条 `STATIC_CHECK_NOT_EVALUATED` 每次 run 都出现、每次都被读者当噪声跳过。于是一个**从未在 CI 上真正评估过**的判据，与一个**评估过且合格**的判据在记录上同形——除非读者去读本地读数，而那正是没人做的事。

**上一条 run 已确认这不是退出码问题**：`tasks/gap-develop-ci-red-node20-floor-and-static-not-evaluated.md`（done）AC1 逐字证明三条 NOT_EVALUATED 是「自称的第三态、不是失败」。所以本条**不重开那个结论**，只处理「恒定失明」这一维。

<!-- dedup-ref -->
**去重核对**：`tasks/gap-develop-ci-red-node20-floor-and-static-not-evaluated.md`（done）确认第三态非致命，未处理失明。`tasks/gap-direct-to-develop-bypass-check-git-fixture-cost.md` 与 `…-per-commit-git-subprocess-cost.md`（均 done）是**性能**任务（子进程数与墙钟），不涉及「CI 上结构性不可评估」。`tasks/gap-complete-gateevent-coverage-has-a-residual-gap.md`（done）建的是覆盖率判据本身，其已知例外是**推导式** bootstrap cutoff，不是 CI 检出的缺席。`tasks/gap-ac69-malformed-record-exits-3-and-passes-the-static-gate.md`（done）确立「读不到 ⇒ 3」，本条接受该语义并追问：**既然 CI 上恒读不到，这条判据的「已布防」身份还成立吗？**

## Plan

1. **先分类**（⛔ 不预设哪一边对）：
   - `gate-event-coverage-check` 的对象是一条**历史事实**，而 CI 是干净检出 ⇒ 它**结构上不适合**在 CI 评估。⇒ 走「具名豁免」：在**声明面**（不是散落的注释）登记 `ciScope: not-applicable` + 一句 why + 本地/生产执行者是谁。
   - `direct-to-develop-bypass-check` 的对象是**该检出自己的 ref 历史**，CI 上本该可得 ⇒ 走「补输入」：让它在 `fetch-depth: 0` 的检出上可达（已有先例：`ci.yml:167-172` 的「Materialize the develop ref」步骤就是为同类问题加的）。
2. **「已布防」清单必须机械读取声明面**：登记后，`STATIC_CHECK_NOT_EVALUATED` 对这些具名项**不再逐次打印**（噪声源消失），但它们仍出现在一个「本 run 未评估清单」里（可审计）。⛔ 不得只是把打印删掉。
3. **反作弊**：一个未登记的 checker 落到 NOT-EVALUATED 时仍必须逐次打印（否则登记面就成了静音开关）。

**落地形态（实现摘要，2026-12-14）**：
- **分类结论修正了一处前提**：`direct-to-develop-bypass-check` 在干净检出上**不是**「没有输入」，而是**输入读不懂**。`git clone` 为被检出分支写的唯一一条 reflog 条目是 `clone: from <src>`（探针实测），CI 的 materialize 步骤写 `branch: Created from refs/remotes/origin/develop`；旧 `classifyReflogAction` 前者判 unknown、后者作为最老条目无前一条可配对 ⇒ 不产括注 ⇒ 整条 spine unclassifiable ⇒ exit 3。⇒ 走「补输入」：认这两个**创建**形，并让它们产 `{T, P: null}` 括注（创建之前该 ref 不存在，带入集 = T 的全部祖先；可证性：创建条目只会是 reflog 第一条，而 reflog 过期从最旧一端剪 ⇒ 创建条目在场即证明该 ref 的 reflog 自创建起完整）。
- **声明面** = `plugin/scripts/static-gate-ci-scope.txt`（`<checker>|<ciScope>|<why>|<executor>`，机器读、可 grep、单一正本），由 `plugin/scripts/checker-cost-lib.sh` 在运行时读取：已登记 item 落 NOT-EVALUATED ⇒ 不再逐次打印 `STATIC_CHECK_NOT_EVALUATED:`，改为进入本 run 的 `STATIC_GATE_NOT_EVALUATED_THIS_RUN:` 清单；未登记 item 照旧逐次打印（反作弊）。`run_static_checks` 每轮用 `static_ci_scope_dump` 把声明面读出来打印，名单不在代码/散文里复制。

## AC

- [x] AC1（能取假，direct-to-develop 半边）：在**模拟 CI 的干净检出**（例如 `git clone --depth 1` 到临时目录）上跑 `direct-to-develop-bypass-check`，改前 exit 3；补输入后 exit 0 或 1（**可评估**）。贴两次读数与所用检出命令。→ 检出：`git clone --no-local --branch develop --single-branch /data/home/yale/work/quay /tmp/ci-sim-before`（干净检出，develop reflog 仅一条 `clone: from …`）。**改前**（同一 clone、同一 commit，只把 checker 换回 develop 版）：`--baseline develop~100 --json` ⇒ **exit 3**，`reason: "unsupported-reflog-action: clone"`，`unclassifiableCommits: 100`。**改后**：同命令 ⇒ **exit 0**，`evaluated:true ok:true reason:"no-direct-commits-in-range"`，`classification.classified 100/100`，`refCreationBracketsTotal: 1`。CI materialize 形（`git branch develop refs/remotes/origin/develop`）同测：改前 exit 3（`unclassifiable-commits-in-range` 99/100），改后 exit 0（100/100）。负控：clone 之后在 develop 上**直接提交**代码面 ⇒ 仍 exit 1（创建括注结构上不能洗白真直投）。
- [x] AC2（能取假，gate-event 半边）：在同一个干净检出上跑 `gate-event-coverage-check`，断言它**仍然** exit 3（对象不可得是设计），且它的具名豁免**在声明面**可读到（`grep` 出那一行）。→ `node --experimental-strip-types plugin/scripts/gate-event-coverage-check.ts --root /tmp/ci-sim-before --days 1 --gate --no-block` ⇒ **exit 3**，`NOT-EVALUATED: 载体读不到（/tmp/ci-sim-before/.quay/gate-events.jsonl）——无法评估，⛔ 不判合格`（设计如此：对象是生产落地史，不是 CI 的代码 delta）。声明面：`grep -n '^gate-event-coverage-check|' plugin/scripts/static-gate-ci-scope.txt` ⇒ `gate-event-coverage-check|not-applicable|载体 <main_root>/.quay/gate-events.jsonl 是 gitignored 的主检出运行时状态…|ACTIVE HOST：run_static_checks 每轮以 --root $main_root --days 1 执行…`（why + 执行者同一行）。
- [x] AC3（反作弊负控制）：一个**未登记**的 checker 落到 NOT-EVALUATED 时仍打印 `STATIC_CHECK_NOT_EVALUATED: <name>`；一个**已登记**的不打印该行但出现在「本 run 未评估清单」里。贴两次输出。→ 用真 `checker-cost-lib.sh` + fixture 声明面（`declared-fixture|not-applicable|…`）跑四臂，逐字输出见 `## Evidence`：sync 臂 `STATIC_GATE_NOT_EVALUATED_THIS_RUN: declared-fixture ciScope=not-applicable` + `STATIC_CHECK_NOT_EVALUATED: undeclared-fixture`；parallel 臂（套件/作用域闸真实模式）`STATIC_GATE_NOT_EVALUATED_THIS_RUN: 1 declared item(s): declared-fixture (ciScope=not-applicable)` 且 undeclared 仍逐次打印；**反作弊臂**：声明面**不可读**时 `STATIC_CHECK_NOT_EVALUATED: declared-fixture` 照常打印（登记面坏了不会变成全局静音开关）。同一四臂另有载体：`plugin/test/static-gate-ci-scope.test.mjs`（5 tests，含 PURE 面格式校验与「direct-to-develop 未登记」负控）。
- [ ] AC4（生产载体）：改动落地后的下一次 develop CI run 的静态相位日志里，`STATIC_CHECK_NOT_EVALUATED` 的**未登记**项为 0（`gh run view <id> --log | grep 'STATIC_CHECK_NOT_EVALUATED'`），并贴出该 run id。→ **尚未读取**：本条的对象是**落地之后**才存在的那个 run（本任务落地前它不存在），⛔ 未读前不得视为已满足。落地后由主检出执行：`gh run list --branch develop --limit 1 --json databaseId` 取 id，再 `gh run view <id> --log | grep -E 'STATIC_(CHECK_NOT_EVALUATED|GATE_NOT_EVALUATED_THIS_RUN|GATE_CI_SCOPE_DECLARED)'` —— 期望：`STATIC_CHECK_NOT_EVALUATED:` 零命中（两条具名项均已有身份），且 `STATIC_GATE_CI_SCOPE_DECLARED: gate-event-coverage-check ciScope=not-applicable` 与 `STATIC_GATE_NOT_EVALUATED_THIS_RUN: … gate-event-coverage-check (ciScope=not-applicable)` 在场（可审计）。（待外部）
- [x] AC5（回归）：`node --test plugin/test/gate-event-coverage-check.test.mjs` 与 `plugin/test/direct-to-develop-bypass-check.test.mjs` 全绿。→ 实测：`gate-event-coverage-check.test.mjs` **19/19 pass**；`direct-to-develop-bypass-check.test.mjs` **81/81 pass**（含新增 4 条 clone/创建括注臂与 1 条 PURE 臂）；新增 `plugin/test/static-gate-ci-scope.test.mjs` **5/5 pass**；相邻套件 `scoped-static-checks.test.mjs` + `early-gate-boundary.test.mjs` **27/27 pass**。

## Evidence

**AC1 —— 干净检出（`/tmp/ci-sim-before`，`git clone --no-local --branch develop --single-branch <repo> <dst>`）**
```
# 改前（checker = develop 版，同一 clone / 同一 commit）
$ node --experimental-strip-types plugin/scripts/direct-to-develop-bypass-check.ts --root /tmp/ci-sim-before --baseline develop~100 --json
EXIT=3   evaluated=false   reason="unsupported-reflog-action: clone"   unclassifiableCommits=100

# 改后（本任务的 checker）
$ node --experimental-strip-types plugin/scripts/direct-to-develop-bypass-check.ts --root /tmp/ci-sim-before --baseline develop~100 --json
EXIT=0   evaluated=true ok=true reason="no-direct-commits-in-range"
classification: classified=100 total=100 · refCreationBracketsTotal=1 · bracketReadFailuresTotal=0

# CI materialize 形（clone 后 `git branch -D develop && git branch develop refs/remotes/origin/develop`）
reflog: baf5fd5ad…	branch: Created from refs/remotes/origin/develop
改前: EXIT=3  reason="unclassifiable-commits-in-range"  unclassifiable=99
改后: EXIT=0  evaluated=true ok=true  classified=100/100  refCreationBracketsTotal=1

# 负控：clone 之后在 develop 上直接提交 plugin/test/x.test.mjs
改后: EXIT=1  reason="direct-commit-bypasses-fan-in"（创建括注不洗白真直投；unclassifiable=0）
```

**AC3 —— 四臂（真 `plugin/scripts/checker-cost-lib.sh`，fixture 声明面 `declared-fixture|not-applicable|…`）**
```
--- sync: declared then undeclared ---
STATIC_GATE_NOT_EVALUATED_THIS_RUN: declared-fixture ciScope=not-applicable
STATIC_CHECK_NOT_EVALUATED: undeclared-fixture
--- parallel (the mode the suite/scoped gate run) ---
STATIC_CHECK_NOT_EVALUATED: undeclared-fixture
checker-cost-lib: 1 checker(s) NOT-EVALUATED (third state, not a failure): undeclared-fixture
STATIC_GATE_NOT_EVALUATED_THIS_RUN: 1 declared item(s): declared-fixture (ciScope=not-applicable)
--- anti-cheat: surface unreadable => nothing is silenced ---
STATIC_CHECK_NOT_EVALUATED: declared-fixture
```

**声明面（单一正本，`run_static_checks` 每轮由 `static_ci_scope_dump` 机械读出）**
```
$ bash -c 'export CHECKER_COST_FILE=/tmp/x.jsonl; source plugin/scripts/checker-cost-lib.sh; static_ci_scope_dump'
STATIC_GATE_CI_SCOPE_DECLARED: gate-event-coverage-check ciScope=not-applicable
STATIC_GATE_CI_SCOPE_SURFACE: 1 declaration(s) read from …/plugin/scripts/static-gate-ci-scope.txt
```

**AC1 负控的 fixture 曾不 hermetic（2026-12-15，fan-in suite 实测根因，已修）**
首次落地的 suite 把本条判成 `task-introduced-red`：`plugin/test/direct-to-develop-bypass-check.test.mjs`
的「clone 之后直接提交 ⇒ 必须 RED」变红。复现后根因**不在 checker**，在**夹具**：
`git clone` 不复制源仓的 local config，而 `makeCleanClone` 的源仓身份只写在 `src` 里 ⇒ 宿主没有
global identity 时 clone 内的 `git commit` 以 128 失败；`gitCmd` 不看退出码 ⇒ 负控实际测的是
**未提交的干净 clone**，`refCreationBrackets` 于是覆盖整条窗、exit 0、断言必红。
（干净 HOME 下复现的 JSON 与 suite 日志逐字段同形：`refCreationBrackets[0].introducedTotal=2`、
`classified=1/1`、`reason="no-direct-commits-in-range"`。）
**修法**：身份写进 clone 的 local config；`add`/`commit`/reflog 三步各自断言，使「夹具没跑成」
与「判定错」在记录上可区分（硬规则 3b 镜像）。
**改后读数**：`HOME=<空目录> node --test --test-reporter=tap plugin/test/direct-to-develop-bypass-check.test.mjs`
⇒ `# tests 81 / # pass 81 / # fail 0`（即失效条件仍然存在时全绿）。
**能取假（变异检验）**：把创建括注错钉成**最新** reflog tip，**且**把 `directSet` 优先级挪到括注之后
⇒ 该负控变红（其余臂同期红 5 条）；回滚后 81/81 绿。⇒ 它不是回声。

## DoD

两条判据各自有了**如实的身份**：一条补上 CI 可得的输入并真的在 CI 上评估，一条在声明面登记为 CI 不适用并附 why 与执行者；「已布防」清单由声明面机械派生而不是靠读者记得；AC1–AC5 全勾且各附实测读数。

## Dark axis（ADR-007）

该轴仍暗,理由:本次 delta 只改 plugin/scripts 下的两个 checker、一个声明文本与两个测试文件，未新增或移动任何跨包 import 边（L_D 的依赖结构面不因本次 delta 改变），也未新增聚合模块（L_G 的 god-module 面无变化）；且未为本 delta 重跑 ArchGuard ⇒ 记为未测量，而不是编一个读数。

## Touches

- tasks/gap-ci-unevaluable-guarders-input-or-exemption.md
- plugin/scripts/gate-event-coverage-check.ts
- plugin/scripts/direct-to-develop-bypass-check.ts
- plugin/scripts/runner-static-gate.ts
- plugin/scripts/checker-cost-lib.sh
- plugin/scripts/static-gate-ci-scope.txt
- .github/workflows/ci.yml
- plugin/test/gate-event-coverage-check.test.mjs
- plugin/test/direct-to-develop-bypass-check.test.mjs
- plugin/test/static-gate-ci-scope.test.mjs


## Blocker

**2026-12-14T15:55:16.032Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: clone 之后的真直投必须 RED（⛔ 创建括注不得把它洗成 fan-in）: { [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/direct-to-develop-bypass-check.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：c0bdeaef-a8b3-44c0-a765-f9f3b2846d93
