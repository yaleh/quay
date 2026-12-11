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
---
## Finding
实测（2026-12-11T05:48Z，承载任务 `gap-oom-fixture-unit-naming-and-classifier` 的 worktree `4458b999e`）：`node --no-warnings --experimental-strip-types --test plugin/test/gate-script-base-adoption.test.mjs` ⇒ 25/26，唯一红为 `AssertionError: could not read the spec object of these calls: oom-classify.ts:270`。`plugin/scripts/oom-classify.ts:269-282` 的 spec 已声明 `unknown: "reject"`，但 `:283` 的调用是 `baseParseArgs(argv, spec)`；`plugin/test/gate-script-base-adoption.test.mjs` 的 `specVerdicts` 只取实参里的第一个顶层对象字面量，具名绑定读不出 ⇒ 返回 `unevaluatable`（这是诚实的三态读数，不是假绿；但它把一种合法写法判红，并把整个承载任务硬红）。

同一 worktree 上 `node --experimental-strip-types ./plugin/scripts/select-tests-for-touches.ts --task gap-oom-fixture-unit-naming-and-classifier --root ./` 只选 5 个测试，**不含**该 adoption 测试 ⇒ worker 强制的 pre-merge scoped gate 绿、fan-in 全量 suite 才红。本轮代价 = 一个 worker 会话 + 一轮约 10 min 的 suite；`.quay/baseline-red-rounds.jsonl` 2026-12-11T05:52Z 的一条记录即该签名。

修法（不新建并行机制）：① 把 spec 对象字面量内联进 `baseParseArgs` 调用（保持 `unknown: "reject"`）；② 把 `plugin/test/gate-script-base-adoption.test.mjs` 写进承载任务的 `## Touches`，让 scoped gate 直接选中它。

协调约束：本 patch 属于承载任务的代码面。若承载任务仍在飞，应在其分支/worktree 上补提交，不另开并行分支；两任务同时改 `plugin/scripts/oom-classify.ts` 会产生双写冲突。

## AC
- [ ] AC1（正臂，能取假）：`node --no-warnings --experimental-strip-types --test plugin/test/gate-script-base-adoption.test.mjs` ⇒ exit 0（26/26）；`grep -c 'unknown: "reject"' plugin/scripts/oom-classify.ts` = 1；`grep -c 'baseParseArgs(argv, spec)' plugin/scripts/oom-classify.ts` = 0。反例：把调用改回具名 `spec` ⇒ 同一测试重新红并报 `oom-classify.ts` 的 spec 不可读（实测两方向）。
- [ ] AC2（Touches 落点）：`task_get` 读回 `gap-oom-fixture-unit-naming-and-classifier`，其 `## Touches` 含 `plugin/test/gate-script-base-adoption.test.mjs`；且 `git show develop:tasks/gap-oom-fixture-unit-naming-and-classifier.md` 可见同一条目。
- [ ] AC3（scoped 选择读数）：`select-tests-for-touches.ts --task gap-oom-fixture-unit-naming-and-classifier --root <worktree>` 的输出包含 `plugin/test/gate-script-base-adoption.test.mjs`，并打印该次选择的总文件数；不含时同一条命令是负臂读数。

## DoD
- [ ] 两处改动真实落地并由 fan-in 落到 develop：`git show develop:plugin/scripts/oom-classify.ts` 可见内联写法，`git show develop:tasks/gap-oom-fixture-unit-naming-and-classifier.md` 的 Touches 含该测试。
- [ ] 本任务 worktree 内一次真实的 scoped-gate 运行：`bash scripts/test.sh --for-task gap-oom-fixture-unit-naming-and-classifier --allow-thin` 的输出包含并运行 `plugin/test/gate-script-base-adoption.test.mjs`，且该文件绿（exit 0）；读数取自本次运行，不依赖未来 suite 轮次。

## Touches
- plugin/scripts/oom-classify.ts
- tasks/gap-oom-fixture-unit-naming-and-classifier.md
- tasks/gap-oom-classify-spec-inline-and-touches.md