// serve-live-format.ts — the pure formatters /live and the dashboard share.
//
// WHY THIS MODULE EXISTS (gap-routine-architecture-analysis-god-package-serve-fanout-556): these
// three functions used to live in `pages/serve-live.ts`, and `view/serve-dashboard.ts` imported
// them from there. That one import closed a directory cycle — `serve/view` → `serve/pages` →
// `serve/view` (plus the sibling `view` → `io` / `view` → `feat` back-edges) — which AC-916's
// standing guard (`packages/quay/test/directory-cycle.test.mjs`) rejects. The formatters are
// presentation helpers with no page-handler state, so they belong in the leaf `view` package:
// moving them here makes `view` import NOTHING from the other serve subpackages and the graph
// acyclic again. Behaviour and exports are byte-for-byte unchanged; only the carrier moved.

import type { SuiteStateView } from "../../observation.ts";
import { pad2 } from "../../pad.ts";

// gap-routine-semantic-dedup-scan-hhmm-formatter-x3: the ONE HH:MM (and HH:MM:SS) wall-clock
// formatter for the serve layer. Three sibling render functions in `serve-live-cell.ts` each carried
// a byte-identical `hhmm` closure (`pad2(d.getHours()) + ":" + pad2(d.getMinutes())`), and
// `serve-tests.ts` / `serve-git.ts` re-spelled the same three-component body inline. They now import
// these. `pad2` itself is the core leaf `../../pad.ts`, so this module still imports nothing from
// the other serve subpackages (the acyclicity reason this module exists — see the header above).
//
// ⛔ The `sparklineSvg` copy in `serve-dashboard.ts` is deliberately NOT folded in: that function's
// source is serialized via `Function.prototype.toString()` into the browser, so it must stay
// self-contained (no closure over module-level helpers) — `../../pad.ts:10-13`.
export function hhmm(t: number): string {
  const d = new Date(t);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** HH:MM:SS — the second-resolution sibling of `hhmm`, used by the tests-page tooltips/axis ticks
 *  and the git page's full timestamp. Same one-implementation rule. */
export function hhmmss(t: number): string {
  const d = new Date(t);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

// gap-webui-long-range-timeline-window-24h-7d-30d AC4: the ONE timeline axis-tick formatter, shared
// by every timeline SVG (`renderTimelineBarSvg` — dashboard G/H AND /tests — plus the live gantt and
// the legacy swimlane). It is the counterpart of the ceiling: the window can now span 720h, and two
// ends of a 30d bar both reading "14:05" is not a reading.
//
//   windowHours <= 24  → `HH:MM` (the wall-clock tick the bars have always carried)
//   windowHours  > 24  → `M/D`, and `YYYY/M/D` when the tick's year differs from the window end's —
//                        the year is only shown where it is needed to disambiguate, so a window that
//                        straddles New Year reads `12/28 · 1/3` … `2026/12/28 · 1/3`.
//
// `nowMs` (the window END, i.e. the instant the right-hand label sits at) is an explicit parameter
// with a `Date.now()` default: the year test is a comparison against the window's own end, NOT
// against the wall clock, so a pinned-clock test and a live page agree. Pure — no Date.now() is read
// when the caller passes it.
export function timelineAxisLabel(t: number, windowHours: number, nowMs: number = Date.now()): string {
  if (!(windowHours > 24)) return hhmm(t);
  const d = new Date(t);
  const monthDay = `${d.getMonth() + 1}/${d.getDate()}`;
  return d.getFullYear() === new Date(nowMs).getFullYear() ? monthDay : `${d.getFullYear()}/${monthDay}`;
}

// gap-webui-live-implcomplete-state-render: the impl-complete boundary (implCompletedAtMs) splits an
// in-flight run into implementing (null) vs awaiting-land (non-null). The awaiting-land duration is
// now − implCompletedAtMs, where "now" is the observation instant ALREADY embedded in the snapshot
// (minutes = (now − startedAtMs)/60000) — so the render stays a pure function of LiveResult, with no
// Date.now() inside it (deterministic and testable against a fixed nowMs).
export function awaitingLandMs(t: { startedAtMs: number; minutes: number; implCompletedAtMs: number | null }): number | null {
  if (t.implCompletedAtMs == null) return null;
  const nowMs = t.startedAtMs + t.minutes * 60_000;
  return Math.max(0, nowMs - t.implCompletedAtMs);
}

export function formatAwaitingDuration(ms: number | null): string {
  if (ms == null) return "—";
  const totalMin = Math.floor(ms / 60_000);
  if (totalMin < 1) return "<1m";
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h}h` : `${h}h${m}m`;
}

/** fan-in 阶段的套件状态后缀（full-suite-state.json — gap-live-fan-in-execution-phase-two-axis）：
 *  ` · suite green` 之类；无 suite 状态时为 ""（诚实无标注，不伪造「suite 在跑」）。 */
export function suiteSuffix(suite: SuiteStateView | null): string {
  if (suite == null || suite.state == null) return "";
  return ` · suite ${suite.state}`;
}
