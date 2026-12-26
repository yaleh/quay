// serve-tests-card.ts — the dashboard testsCard, extracted from serve-dashboard.ts as its own
// per-domain module (gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card).
//
// ⚠️ WHY A SIBLING OF serve-dashboard.ts AND NOT serve/view/cards/tests.ts (the finding's suggested
// path): the directory-cycle guard (packages/quay/test/directory-cycle.test.mjs, AC-916) is a graph
// over DIRECTORIES, so a `cards/` child directory would close a 2-directory SCC — serve-dashboard.ts
// imports the card, and the card imports serve-render.ts / serve-i18n.ts / serve-live-cell.ts, which
// all live in serve/view/. The same constraint is recorded next to the existing leaf
// (serve/view/i18n/lang.ts). The one-way direction this task asserts is therefore the MODULE-level
// parent→child direction: this module never imports serve-dashboard.ts.

import type { CurrentSuiteRun, TestsResult } from "../../observation.ts";
import { escapeHtml, html, relativeTime, type Lang } from "./serve-render.ts";
import { dashboardLabelsFor, fillLabel } from "./serve-i18n.ts";
import { DEFAULT_TIMELINE_HOURS, formatDurationMs, formatSuiteElapsed, renderTimelineBarSvg, stateColorToken } from "./serve-live-cell.ts";

// gap-webui-dashboard-tests-card-latest-round-no-live-signal: the card prefers the LIVE running signal
// (full-suite-state.json state=running, no ledger row yet) over tests.runs[0] (the latest COMPLETED
// round); labels a gate-blocked round (pass=0/tests=0 by construction) for what it is instead of a bare
// "pass 0/0". gap-dashboard-cards-layout-and-livecard-swimlane removed the once-added 近N轮 strip; the
// per-round colour + hover info now lives on the round-number chip in the recent-run list below.

/** The dashboard testsCard — a self-contained render of the suite state (live-running signal / latest
 *  completed round / recent-rounds strip), factored out for the auto-refresh endpoint. `id="tests-card"`
 *  is the DOM node the auto-refresh script swaps. */
export function renderTestsCard(
  tests: TestsResult,
  suiteRun: CurrentSuiteRun | null,
  opts: { hours?: number; nowMs?: number; lang?: Lang } = {},
): string {
  const L = dashboardLabelsFor(opts.lang);
  const nowMs = opts.nowMs ?? Date.now();
  const hours = opts.hours ?? DEFAULT_TIMELINE_HOURS;
  const latestRun = tests.runs[0] ?? null;
  const suiteRunning = suiteRun && suiteRun.state === "running" ? suiteRun : null;
  const gateBlocked = latestRun != null && latestRun.tests === 0 && latestRun.pass === 0 && (latestRun.reason === "gate-failed" || latestRun.gate != null);
  const statusLine = suiteRunning
    ? html`<span style="color:var(--color-accent-700)">${escapeHtml(L.running)}</span>`
    : escapeHtml(latestRun ? (latestRun.state ?? "—") : L.notWired);
  const elapsed = suiteRunning ? formatSuiteElapsed(suiteRunning.startedAt, Date.now()) : null;
  const detailLine = suiteRunning
    ? `${fillLabel(L.suiteRunningElapsed, { elapsed: elapsed ?? "—" })}${suiteRunning.runner ? ` · runner ${escapeHtml(suiteRunning.runner)}` : ""}${suiteRunning.scope ? ` · scope ${escapeHtml(suiteRunning.scope)}` : ""}`
    : latestRun
      ? (gateBlocked
        ? (latestRun.gate
          ? fillLabel(L.gateNotPassedNamed, { gate: latestRun.gate })
          : L.gateNotPassedUnnamed)
        : `pass ${latestRun.pass ?? "—"}/${latestRun.tests ?? "—"}`)
      : (tests.reason ? escapeHtml(tests.reason) : L.noVerificationRounds);
  const recentRuns = tests.runs.slice(0, 5);
  // gap-dashboard-cards-layout-and-livecard-swimlane AC1: the hover-only colour strip is gone — the
  // default-visible list below already renders the same recentRuns, so the strip was zero information
  // without a hover. Its per-round colour + hover info now lives on the round-number chip.
  // gap-dashboard-visual-review-batch-fixes AC4: a default-visible, readable per-round list (round · state
  // · pass X/Y · duration) below, so a recent result is legible without hover.
  // gap-dashboard-fanin-panel-and-timeline-bars F: each row ALSO appends its startedAt (via relativeTime)
  // and buckets — absent fields render NO sub-item (the absent-field contract, never a "—").
  const recentList = recentRuns.filter((r) => r.state !== "running").map((r) => {
    const rGateBlocked = r.tests === 0 && r.pass === 0 && (r.reason === "gate-failed" || r.gate != null);
    const rDetail = rGateBlocked ? fillLabel(L.roundGateNotRun, { gate: r.gate ?? "?" }) : `pass ${r.pass ?? "—"}/${r.tests ?? "—"}`;
    const rDur = r.durationMs != null ? formatDurationMs(r.durationMs) : "—";
    const startedMs = r.startedAt != null ? Date.parse(r.startedAt) : NaN;
    const startedLine = Number.isFinite(startedMs)
      ? html`<div style="color:var(--color-neutral-700)">${relativeTime(startedMs)}</div>`
      : "";
    const bucketsLine = r.buckets != null && r.buckets !== ""
      ? html`<div style="color:var(--color-neutral-700)">bucket ${escapeHtml(r.buckets)}</div>`
      : "";
    return html`<div style="display:flex;flex-direction:column;gap:2px;font-size:0.72rem;line-height:1.4">
      <div style="display:flex;justify-content:space-between;gap:0.5rem">
        <span style="flex:none;display:flex;align-items:center;gap:0.35rem">
          <span title="${escapeHtml(`#${r.round ?? "?"} ${r.state ?? "—"} · ${rDetail}`)}" style="background:var(${stateColorToken(r.state)});color:#fff;padding:1px 6px;border-radius:3px;font-weight:700">#${r.round ?? "?"}</span>
          <span style="color:var(--color-neutral-700)">${escapeHtml(r.state ?? "—")}</span>
        </span>
        <span style="color:var(--color-neutral-700)">${rDetail} · ${rDur}</span>
      </div>
      ${startedLine}
      ${bucketsLine}
    </div>`;
  }).join("");
  // gap-dashboard-fanin-panel-and-timeline-bars G: past-N-hours segmented timeline below the list —
  // input is the FULL `tests.runs` history (not just the 5-row strip), one segment per round whose
  // [startedAt, startedAt+durationMs] both parse; colour by state (the card's own ternary).
  const timelineSegments = tests.runs.map((r) => {
    const startMs = r.startedAt != null ? Date.parse(r.startedAt) : NaN;
    const endMs = Number.isFinite(startMs) && r.durationMs != null ? startMs + r.durationMs : NaN;
    return { startMs, endMs, colorVar: stateColorToken(r.state) };
  });
  // gap-dashboard-fanin-timestamp-timeline-anchor 缺陷2 (G): the bar's window end is the card's OWN
  // last test end time (startedAt + durationMs of the latest round with BOTH parseable), NOT the
  // wall-clock now — a stalled loop still renders the bar anchored to the most recent real event.
  // No usable round → fall back to nowMs (never NaN).
  let windowEndMs: number | null = null;
  for (const r of tests.runs) {
    const startMs = r.startedAt != null ? Date.parse(r.startedAt) : NaN;
    if (!Number.isFinite(startMs) || r.durationMs == null) continue;
    const endMs = startMs + r.durationMs;
    if (windowEndMs == null || endMs > windowEndMs) windowEndMs = endMs;
  }
  const timelineBar = renderTimelineBarSvg(timelineSegments, hours, windowEndMs ?? nowMs, opts.lang);
  return html`<div id="tests-card" style="background:var(--color-surface);padding:1rem;display:flex;flex-direction:column;gap:6px">
    <div style="font-size:0.7rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--color-neutral-700)">${escapeHtml(L.tests)}</div>
    <div style="font-weight:800">${statusLine}</div>
    <p style="margin:0;font-size:0.8rem;opacity:0.8">${detailLine}</p>
    ${timelineBar}
    ${recentList.length > 0 ? html`<div style="display:flex;flex-direction:column;gap:2px">${recentList}</div>` : ""}
    <a href="/tests" style="font-size:0.8rem;color:var(--color-accent);text-decoration:none;margin-top:auto">${escapeHtml(L.viewTests)}</a>
  </div>`;
}
