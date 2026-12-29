---
id: gap-meta-module-type
title: Declare the module type for plugin/ scripts so node stops emitting
  MODULE_TYPELESS_PACKAGE_JSON into every consumer's parsed output
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
Every `node --experimental-strip-types plugin/scripts/*.ts` run prints `MODULE_TYPELESS_PACKAGE_JSON ... Reparsing as ES module` because no package.json in the path (plugin/ has none; the workspace root declares no "type") declares these files' module type, so the warning lands on stderr and any caller that merges 2>&1 into a JSON parse dies — ~35 sessions across six actionRecordFailures signatures (identity-replication-check.ts 11+4, worker-driver.ts 7+5, task-granularity-advice.ts 5, source-text-lib.ts 3/24 counts) — while four test files now paper over it with a hand-rolled `NODE_NOISE`/`stripNodeNoise` regex, i.e. the symptom has been fixed per caller and never at its source.

本轮读数（actionRecordFailures.state）= `"crossed"`，采于 2026-12-29T10:17:56Z，由 meta-driver 机械采集。
涉及机制关键词：`module-type`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `sh -c 'e=$(mktemp); node --experimental-strip-types -e "import(\"./plugin/scripts/source-text-lib.ts\").then(()=>process.exit(0))" 2>"$e" >/dev/null; if grep -q MODULE_TYPELESS_PACKAGE_JSON "$e"; then echo "STILL EMITS MODULE_TYPELESS_PACKAGE_JSON:"; head -3 "$e"; rm -f "$e"; exit 1; fi; if grep -Eq "ERR_MODULE_NOT_FOUND|Cannot use import statement|ERR_REQUIRE_ESM" "$e"; then echo "the module-type declaration broke loading:"; head -3 "$e"; rm -f "$e"; exit 1; fi; rm -f "$e"; exit 0'` ⇒ Loading any plugin/scripts/*.ts module under node --experimental-strip-types emits zero MODULE_TYPELESS_PACKAGE_JSON lines on stderr and still loads — the declaration is at the source, so consumers no longer need to strip or choke on the warning.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/package.json`
- `package.json`
- `tasks/gap-meta-module-type.md`

## 验证记录

实现：新增 `plugin/package.json` = `{"name":"quay-plugin","private":true,"type":"module"}`。它是 `plugin/scripts/**` 的最近 package scope（node 按最近的 package.json 判定 module type），因此声明落在**源**上，而不是逐个调用者的 stderr 过滤上；该文件随 plugin 树一起被 `plugin/sync.sh --install-user-scope` / 分销安装带到其它工作区（那里没有本仓 root package.json），所以修的是类不是实例。根 `package.json` 未改动：`scripts/**` 不属本 finding 范围，且全仓 `"type":"module"` 会重判每个 `.js` 的语义（本仓无 CJS `.js`，但那是另一个决定，不在此任务里搭车）。

判据实跑（工作树 `/home/yale/work/quay-worktrees/gap-meta-module-type`，commit fe0496f64）：
- 正臂：AC 命令原样执行 ⇒ exit 0，stderr 0 字节（改前同一命令 stderr 产出 1 条 MODULE_TYPELESS_PACKAGE_JSON 及 Reparsing 两行）。
- 负臂（判据能取假）：临时移除 `plugin/package.json` 后同一 import 命令 ⇒ stderr 出现 `MODULE_TYPELESS_PACKAGE_JSON`（1 行，已 head 取证）⇒ 判据会红；恢复文件后复归 0。
- 类检查（硬规则 5b：不只看被判据点名的那一个）：`identity-replication-check` / `worker-driver` / `task-granularity-advice` / `source-text-lib` / `anti-drift-touches-check` / `registry-bare-filename-scan` / `task-contract-check` / `ready-pool-check` / `dispatch-record` 九个 `plugin/scripts/*.ts` 入口逐个以 `--help` 运行，`MODULE_TYPELESS` 命中数均为 0。
- 未破坏其它模块形态：`plugin/scripts/*.mjs`、`plugin/scripts/*.cjs` 各跑一次均 exit 0；从仓外 cwd（/tmp）以绝对路径 import 同一 .ts 亦零 warning（package scope 解析走 realpath，与 cwd 无关）。
- worker-driver `--verify-run`：`{"classification":"green","mustFix":[],"baselineRed":[],"failures":[]}`（scoped gate `scripts/test.sh --for-task gap-meta-module-type --allow-thin`，exitCode 0）。

## ADR-007 暗轴（L_D / L_G）
- L_G archguard: cycles=0, maxScc=1
  - scope `global`（label `quay (typescript)`），package 粒度，`evaluated: true`，`cycles: []`
  - 读数来源快照 generatedAt 2026-12-07T01:55:03Z，早于 HEAD 9b2b1cf41（archguard 自报 stale）；本次改动只新增 1 个 manifest 文件、不增删任何 import/依赖边，因此该读数的结构前提未变，但按证据纪律如实标注陈旧。
- L_D: files=1, code_lines=0, doc_lines=0（仅新增 plugin/package.json 4 行；无新增模块、无新增依赖边，代码:文档比不变）
