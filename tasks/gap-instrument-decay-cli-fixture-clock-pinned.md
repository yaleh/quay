---
id: gap-instrument-decay-cli-fixture-clock-pinned
title: Pin instrument-decay CLI fixture time without disabling wall-clock expiry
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

The `instrument-decay-check.test.mjs` CLI fixture is time-dependent: its fixture `RECENT` is `2026-09-04T12:00:00.000Z`, while manifest adjudications use `reviewAfter=2026-11-22T00:00:00.000Z`. `runChecker(dir, extra)` passes `--root` but not `--now`, so the CLI uses wall-clock time and now expires the fixture adjudications; the named `--json` test exits 1 (actual 1, expected 0 at line 1128). Pin fixture CLI invocations to `RECENT` or an explicit injected `--now`, while preserving a separate wall-clock expiration control.

<!-- dedup-ref --> Related but distinct: `gap-instrument-decay-fan-in-step-trace-adjudications-expired` covers refreshing production MANIFEST adjudications and their evidence. This task only fixes test-fixture clock dependence and ensures production wall-clock expiry remains active; it must not edit that existing task or production detector code.

## AC

- [x] Update the test helper so fixture CLI invocations pass a deterministic `--now` matching `RECENT` (or an equivalent explicit injected time). Then `bash scripts/test.sh --group engine plugin/test/instrument-decay-check.test.mjs` exits 0 under the current host clock, including the case `CLI --json — 裁定在机器面上：decayedCount 不含它们，adjudicated[] 独立可见`. — 证据：`runChecker` 缺省注入 `--now = NOW_MS (2026-10-23T00:00:00.000Z)`（与直接调 `analyzeCarrier` 的判定时刻同一个；`RECENT` 本身不可用，实测会落在闭区间静默 [OLD→MID] 结束后 24h 内，把 8 条裁定翻成 `idleWindowExplained`）；`bash scripts/test.sh --group engine plugin/test/instrument-decay-check.test.mjs` exit 0，76/76 pass，含该点名用例。
- [x] Add a positive/negative control that invokes the CLI **without** `--now` on a fixture whose adjudication has a permanently past `reviewAfter` (for example `2020-01-01T00:00:00.000Z`) and asserts wall-clock expiry remains active: `decayedCount > 0` and process exit code 1. The pinned fixture helper must not make production expiry inert. — 证据：新用例 `CLI 负控制 — 不给 --now：墙钟走过 reviewAfter ⇒ 裁定回到 decayed[]、exit 1`；经 `runCheckerUnpinned`（传 `--now` 即抛错）调用，断言 exit 1、`decayedCount == 8`（= `ADJUDICATED_GROUPS` 全集回到 `decayed[]`）、`adjudicatedCount == 0`、detail 点名 `expired at … — re-review it`，并以钉死臂 `decayedCount == 0` 作对照。裁定日期取生产 MANIFEST 的直接量（CLI 无描述符注入入口且本任务不改生产代码），前提断言把它显式化：宿主时钟早于该日期时用例显式红而不静默绿。变异探针：把 `analyzeAll` 的缺省 `nowMs` 改钉死 ⇒ 本用例变红（实测 `decayedCount:0, adjudicatedCount:8`），探针已还原、生产文件零 diff。

## DoD

Both AC arms pass: deterministic fixture CLI runs stay green under the current host clock, and an unpinned CLI invocation still detects a genuinely past adjudication with nonzero `decayedCount` and exit 1. No production code in `plugin/scripts/instrument-decay-check.ts` is changed (`git diff --stat plugin/scripts/` 为空), and the reported full-suite fixture failure no longer blocks the suite.

## Dark axis (ADR-007)

该轴仍暗,理由:本任务只改测试夹具（钉死 CLI 判定时刻 + 一条负控制），未新增/删除模块或 import 边，L_D/L_G 的结构读数不可能被这次改动推动，故本轮不单独取结构读数。

## Touches

- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-cli-fixture-clock-pinned.md

## Blocker

**2026-12-04T19:01:14.565Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=spawn-mechanical-fan-in: fresh mechanical fan-in process failed: (node:2269259) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay/plugin/scripts/worker-driver.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /data/home/yale/work/quay/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)

- run_id：wk-prod-anchor
- session_id：6deebcf4-1690-4bc2-bed8-54f98fdec031
