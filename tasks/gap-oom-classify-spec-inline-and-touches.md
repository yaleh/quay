---
id: gap-oom-classify-spec-inline-and-touches
title: oom-classify.ts 的 spec 是具名变量 ⇒ family-wide adoption 闸读不出 unknown
  模式；且该闸不在承载任务的 scoped gate 里
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
---
## Finding
实测（2026-12-11T05:48Z，承载任务 `gap-oom-fixture-unit-naming-and-classifier` 的 worktree `4458b999e`）：`node --no-warnings --experimental-strip-types --test plugin/test/gate-script-base-adoption.test.mjs` ⇒ 25/26，唯一红为 `AssertionError: could not read the spec object of these calls: oom-classify.ts:270`。`plugin/scripts/oom-classify.ts:269-282` 的 spec 已声明 `unknown: "reject"`，但 `:283` 的调用是 `baseParseArgs(argv, spec)`；`plugin/test/gate-script-base-adoption.test.mjs` 的 `specVerdicts` 只取实参里的第一个顶层对象字面量，具名绑定读不出 ⇒ 返回 `unevaluatable`（这是诚实的三态读数，不是假绿；但它把一种合法写法判红，并把整个承载任务硬红）。

同一 worktree 上 `node --experimental-strip-types ./plugin/scripts/select-tests-for-touches.ts --task gap-oom-fixture-unit-naming-and-classifier --root ./` 只选 5 个测试，**不含**该 adoption 测试 ⇒ worker 强制的 pre-merge scoped gate 绿、fan-in 全量 suite 才红。本轮代价 = 一个 worker 会话 + 一轮约 10 min 的 suite；`.quay/baseline-red-rounds.jsonl` 2026-12-11T05:52Z 的一条记录即该签名。

修法（不新建并行机制）：① 把 spec 对象字面量内联进 `baseParseArgs` 调用（保持 `unknown: "reject"`）；② 把 `plugin/test/gate-script-base-adoption.test.mjs` 写进承载任务的 `## Touches`，让 scoped gate 直接选中它。

协调约束：本 patch 属于承载任务的代码面。若承载任务仍在飞，应在其分支/worktree 上补提交，不另开并行分支；两任务同时改 `plugin/scripts/oom-classify.ts` 会产生双写冲突。

## AC
- [x] AC1（正臂，能取假）：`node --no-warnings --experimental-strip-types --test plugin/test/gate-script-base-adoption.test.mjs` ⇒ exit 0（26/26）；`grep -c 'unknown: "reject"' plugin/scripts/oom-classify.ts` = 1；`grep -c 'baseParseArgs(argv, spec)' plugin/scripts/oom-classify.ts` = 0。反例：把调用改回具名 `spec` ⇒ 同一测试重新红并报 `oom-classify.ts` 的 spec 不可读（实测两方向）。
- [x] AC2（Touches 落点）：`task_get` 读回 `gap-oom-fixture-unit-naming-and-classifier`，其 `## Touches` 含 `plugin/test/gate-script-base-adoption.test.mjs`；且 `git show develop:tasks/gap-oom-fixture-unit-naming-and-classifier.md` 可见同一条目。
- [x] AC3（scoped 选择读数）：`select-tests-for-touches.ts --task gap-oom-fixture-unit-naming-and-classifier --root <worktree>` 的输出包含 `plugin/test/gate-script-base-adoption.test.mjs`，并打印该次选择的总文件数；不含时同一条命令是负臂读数。

## DoD
- [x] 两处改动真实落地并由 fan-in 落到 develop：`git show develop:plugin/scripts/oom-classify.ts` 可见内联写法，`git show develop:tasks/gap-oom-fixture-unit-naming-and-classifier.md` 的 Touches 含该测试。
- [x] 本任务 worktree 内一次真实的 scoped-gate 运行：`bash scripts/test.sh --for-task gap-oom-fixture-unit-naming-and-classifier --allow-thin` 的输出包含并运行 `plugin/test/gate-script-base-adoption.test.mjs`，且该文件绿（exit 0）；读数取自本次运行，不依赖未来 suite 轮次。

## Touches
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/oom-classify.test.mjs
- plugin/scripts/oom-classify.ts
- tasks/gap-oom-fixture-unit-naming-and-classifier.md
- tasks/gap-oom-classify-spec-inline-and-touches.md

## Evidence

worktree `/home/yale/work/quay-worktrees/gap-oom-classify-spec-inline-and-touches`，2026-12-11。

### AC1 — 正臂 / 负臂（两方向实测）
- 正臂：`node --no-warnings --experimental-strip-types --test plugin/test/gate-script-base-adoption.test.mjs` ⇒ **exit 0**，`tests 26 / pass 26 / fail 0`。
- grep 仪器：`grep -c 'unknown: "reject"' plugin/scripts/oom-classify.ts` ⇒ **1**；`grep -c 'baseParseArgs(argv, spec)' plugin/scripts/oom-classify.ts` ⇒ **0**。
- 负臂（同一 worktree，把 `plugin/scripts/oom-classify.ts` 还原成承载分支的具名 `const spec` 版本）⇒ **exit 1**，`tests 26 / pass 25 / fail 1`，`AssertionError [ERR_ASSERTION]: could not read the spec object of these calls: oom-classify.ts:270`；还原内联写法后再次 **exit 0**（26/26）。

### AC2 — Touches 落点
- `task_get gap-oom-fixture-unit-naming-and-classifier` 读回：`## Touches` 第一条即 `plugin/test/gate-script-base-adoption.test.mjs`（经 Provider ABI 的 `task edit --body-file` 写入，非手改）。
- `git show develop:tasks/gap-oom-fixture-unit-naming-and-classifier.md | grep -n gate-script-base-adoption` ⇒ `96:- plugin/test/gate-script-base-adoption.test.mjs`。

### AC3 — scoped 选择读数
- `node --experimental-strip-types ./plugin/scripts/select-tests-for-touches.ts --task gap-oom-fixture-unit-naming-and-classifier --root ./` ⇒ `task gap-oom-fixture-unit-naming-and-classifier: 5 test file(s)`，列表含 `plugin/test/gate-script-base-adoption.test.mjs`（其余 4 个：driver-anchor-memory-envelope / full-suite-runner-cgroup / full-suite-runner-oom-policy / host-resource-adapter）。
- 负臂：改动前该选择列表**不含** adoption 测试（本任务 Finding 的实测；见 `.quay/baseline-red-rounds.jsonl` 2026-12-11T05:52Z）。

### DoD — 本 worktree 的一次真实 scoped-gate 运行
`bash scripts/test.sh --for-task gap-oom-fixture-unit-naming-and-classifier --allow-thin` ⇒ **exit 0**，`tests 167 / pass 166 / fail 0 / skipped 1 / duration_ms 74328`；输出中 `plugin/test/gate-script-base-adoption.test.mjs` 的用例全绿（`✔ every baseParseArgs spec in plugin/scripts DECLARES its unknown-arg mode (family-wide)` 等），静态检查 `capability-catalog` 亦绿（`summary: 453 scripts | 453 declared | 0 unclassified | 446 ship`）。读数取自本次运行，不依赖未来 suite 轮次。

### 本分支带入的、承载任务尚未落地的文件（声明理由）
`oom-classify.ts` 只在承载分支上存在（develop 无此文件），而本任务 AC1/DoD 直接对它取值 ⇒ 本分支把它**连同其单测与 catalog 声明**一起带入（三处都在承载任务的 Touches 内，非新面）：
- `plugin/scripts/oom-classify.ts` — 内联 spec（本任务正题）；
- `plugin/test/oom-classify.test.mjs` — 该文件的直接单测（16/16 绿，钉住内联后行为不变）；
- `plugin/scripts/capability-catalog-declarations.json` — 无这 6 条声明时 `scripts/test.sh` 的静态检查 fail-closed（实测 `STATIC_CHECK_FAILED: capability-catalog exit=1`）。

## ADR-007 dark axis

该轴仍暗,理由:本次只把既有 spec 对象字面量内联进 baseParseArgs 调用（并带入该 leaf 脚本的单测与 catalog 声明），未新增或删除任何模块之间的依赖边，L_D/L_G 结构对本次改动无信息量。

## Parked

## Unpark

- **unpark 检查（只读、可直接跑）**：`git cat-file -e develop:plugin/scripts/oom-classify.ts && echo unparked` —— 输出 `unparked`（承载任务的脚本已到 develop）表示本任务重新可执行，或已被承载任务的落地覆盖；届时删掉上面的 `**PARKED` 行，按 AC1/AC2/AC3 复核。

## Blocker

**2026-12-11T07:03:10.590Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=flip-done: expected status 'ready' or 'done', got "todo"
- run_id：wk-prod-anchor
- session_id：a87e9509-73c5-4934-926a-6507272a7d4b

## 人的裁定

**2026-12-12 — 人（本会话）裁定：工作已由承载任务落地覆盖，按 covered 关闭（⛔ 不 unpack 重派）。**

- 实测（本会话只读）：`git show develop:plugin/scripts/oom-classify.ts` 的 `main()` 已是内联对象字面量（`baseParseArgs(argv, { …, unknown: "reject" })`）；`node --no-warnings --experimental-strip-types --test plugin/test/gate-script-base-adoption.test.mjs` = **29/29 pass**；承载任务 `gap-oom-fixture-unit-naming-and-classifier` status=done；本任务 AC1–AC3 与两条 DoD 已全勾。
- 2026-12-11 的 park 原因是承载脚本只在未落地分支上；`git cat-file -e develop:plugin/scripts/oom-classify.ts` 今天 exit 0 ⇒ 条件消失。
- 落败立场（DoD 2）：「本任务不能独立落地、需在承载任务分支补提交」这一前提已被承载任务落地覆盖。