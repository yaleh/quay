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

## AC（draft）
- [ ] `sh -c 'e=$(mktemp); node --experimental-strip-types -e "import(\"./plugin/scripts/source-text-lib.ts\").then(()=>process.exit(0))" 2>"$e" >/dev/null; if grep -q MODULE_TYPELESS_PACKAGE_JSON "$e"; then echo "STILL EMITS MODULE_TYPELESS_PACKAGE_JSON:"; head -3 "$e"; rm -f "$e"; exit 1; fi; if grep -Eq "ERR_MODULE_NOT_FOUND|Cannot use import statement|ERR_REQUIRE_ESM" "$e"; then echo "the module-type declaration broke loading:"; head -3 "$e"; rm -f "$e"; exit 1; fi; rm -f "$e"; exit 0'` ⇒ Loading any plugin/scripts/*.ts module under node --experimental-strip-types emits zero MODULE_TYPELESS_PACKAGE_JSON lines on stderr and still loads — the declaration is at the source, so consumers no longer need to strip or choke on the warning.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/package.json`
- `package.json`
- `tasks/gap-meta-module-type.md`