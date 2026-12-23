// serve-dashboard.ts — /dashboard route handler + task-summary cache, split from serve-handlers.ts.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { ProviderClient } from "../../provider-client.ts";
import { readLive, readSystem, readManagerLight, readTests, readTestsNonBlocking, readGitHistory, readCurrentSuiteRun, readWorkerOutcomeRecords, yieldToEventLoop, DEFAULT_DRIVER_CAP, type LiveResult, type SystemResult, type ManagerResult, type TestsResult, type GitHistoryResult, type CurrentSuiteRun, type WorkerOutcomeRecord } from "../../observation.ts";
import type { GoalRecord } from "../../abi.ts";
import { DEFAULT_LANG, type Lang, type Manifest, type ServeIdentity, type ServePageCfg } from "./serve-render.ts";
import { html, escapeHtml, pageStyles, modernistStyles, renderSiteNav, renderMobileChrome, pageTitle, renderIdentityCard, htmlLangTag, pageNameFor } from "./serve-render.ts";
// gap-webui-dashboard-body-copy-en-zh: the page's BODY copy resolves through serve-i18n.ts's
// DASHBOARD_LABELS (ROW 5~8) — the same ONE-dictionary seam the nav/page chrome already uses.
// `dashboardLabelsFor(lang)` is taken ONCE per render (each card takes its own table), never
// re-read per label.
import { dashboardLabelsFor, fillLabel } from "./serve-i18n.ts";
// The state cluster that used to be seven module-level Maps + a `let` step hook + five free
// `clearXxx()` / `setXxxStepHook()` functions now lives in ONE class instance
// (gap-dashboard-snapshot-store-encapsulate-state). This module is a CONSUMER — it declares no
// module-level mutable state of its own.
import { dashboardSnapshotStore, type DashboardSnapshot, type RebuildPolicy, type TaskSummary } from "../store/snapshot-store.ts";
export { dashboardSnapshotStore };
export type { DashboardSnapshot, TaskSummary } from "../store/snapshot-store.ts";

// ── /dashboard ─────────────────────────────────────────────────────────────────────────────────────

import {
  DEFAULT_TIMELINE_HOURS,
  renderLiveCard,
  renderTimelineHourLinks,
  timelineHoursFromRequest,
} from "./serve-live-cell.ts";
export {
  DEFAULT_TIMELINE_HOURS,
  FIXED_GANTT_LANES,
  MAX_TIMELINE_HOURS,
  TIMELINE_HOUR_TIERS,
  formatDurationMs,
  formatSuiteElapsed,
  mergeLiveAndHistoryIntervals,
  packLanes,
  parseTimelineHours,
  renderLiveCard,
  renderLiveGanttSvg,
  renderLiveSwimlaneSvg,
  renderTimelineBarSvg,
  renderTimelineHourLinks,
  stateColorToken,
  timelineTierLabel,
  type LiveGanttInterval,
} from "./serve-live-cell.ts";

// ── per-domain dashboard card modules ────────────────────────────────────────────────────────────
// The card renderers have been extracted one-per-domain out of THIS file
// (gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card). This module
// is the PARENT: it imports the cards and re-exports them, so every existing importer (and the
// serve-handlers barrel) sees a byte-identical public surface. The dependency is one-way — no card
// module imports serve-dashboard.ts.
//
// ⚠️ The modules are SIBLINGS (serve/view/serve-*-card.ts), not serve/view/cards/<domain>.ts as the
// finding suggested: the AC-916 directory-cycle guard is a graph over DIRECTORIES, so a child dir
// would close a 2-directory SCC (serve-dashboard imports the card, the card imports serve/view's
// render/i18n/live-cell primitives). Same constraint the existing leaf serve/view/i18n/lang.ts
// records. The direction asserted here is the MODULE-level parent→child one, verified by grep.
import { renderTestsCard } from "./serve-tests-card.ts";
import { renderSysCard, sparklineSvg } from "./serve-sys-card.ts";
import { renderMgrCard } from "./serve-mgr-card.ts";
import { renderTaskCard } from "./serve-task-card.ts";
import { renderGoalCard, AC_ROLLUP_IN_DOMAIN_STATUSES, isAcRollupCounted } from "./serve-goal-card.ts";
import { renderFanInCard, renderFanInCardFromRecords, gitReadFailureSummary } from "./serve-fan-in-card.ts";
// The two policy scalars + reader are still re-exported from THIS module for the /goal Goals-tab
// rollup and goal-policy tests; the goal card imports the same leaf, never this module.
import { readGoalPolicy } from "../../core/goal-policy.ts";
export { renderTestsCard };
export { renderSysCard, sparklineSvg };
export { renderMgrCard };
export { renderTaskCard };
export { renderGoalCard, AC_ROLLUP_IN_DOMAIN_STATUSES, isAcRollupCounted };
export { renderFanInCard, renderFanInCardFromRecords, gitReadFailureSummary };
export { readGoalPolicy } from "../../core/goal-policy.ts";


// ── liveCard/testsCard auto-refresh (gap-dashboard-testscard-livecard-auto-refresh) ─────────────────
//
// The two cards above are a request-time snapshot; a tab left open shows stale state until a manual
// reload. This adds a light, LOCAL auto-refresh: an inline script polls the /dashboard/cards JSON
// endpoint (which re-renders ONLY those two cards) and swaps each card's own DOM node — never
// location.reload. The period is aligned with TASK_SUMMARY_CACHE_TTL_MS (30s) so the client does not
// poll faster than the backend's own freshness; polling pauses while the tab is hidden.
//
// ── WHY THIS STAYS POLLING (gap-webui-dashboard-cards-poll-cost-eval, 2026-09-17) ──────────────────
// DECISION: keep the 30 s poll; do NOT move to ETag/304 or SSE/WebSocket. Measured, not assumed:
//   • This endpoint was 66–78% of ALL requests in a rolling 7-day window — but that is a SHARE of a
//     tiny denominator (the whole server served only ~6.8k requests in the same window). The rate is what
//     the decision turns on: ~4.5k polls = ~0.007 req/s, ~19 ms of server time each (measured TTFB)
//     ≈ 12 s of CPU per day.
//   • The server's own cost is NOT this endpoint. A 120 s window in which exactly ONE poll arrived
//     still burned 53.8 s CPU (44.9% of a core) — background tick work, not request handling. The 30 s
//     snapshot-rebuild tick (startDashboardSnapshotRefresh) is one measured contributor: its two
//     mechanism shell-outs cost ~1.8 s of SUBPROCESS CPU per rebuild (7.36 s of reaped-child CPU over
//     4 rebuilds). The remaining self-CPU was not attributed per-tick — this decision does not need
//     that breakdown, because the direction is settled by the reverse control below. Optimising the
//     poll would cut REQUESTS without cutting SERVER COST. Corroborated by a controlled burst at
//     ~1.4 req/s — ~190× the observed rate — which did NOT raise self-CPU measurably over an idle
//     window of equal background work (0.347 vs 0.387 s/s; the difference is within noise).
//   • ETag/304 is structurally unavailable here, not merely unimplemented: the payload is
//     non-deterministic between two polls (the liveCard gantt's x/width derive from wall-clock `now`,
//     testsCard carries "55m ago"→"56m ago", sysRaw.ts is a live sample stamp) — verified: two live
//     probes 4 s apart differed, with only 5 of 8 keys (~52% of bytes) byte-stable. A whole-payload
//     validator therefore NEVER matches, so adding one would be a dead mechanism that reads as an
//     optimisation. `Cache-Control: no-store` is also deliberate here (a stale card is exactly what
//     this endpoint exists to fix). Per-card validators would work, but that is a new
//     request/response protocol for a 0.007 req/s load.
//   • SSE/WebSocket would trade that rate for a socket held open per viewer plus heartbeat/reconnect/
//     buffering surface — more mechanism, no measured benefit. /live is NOT a reusable precedent: it
//     has no push at all (serve-live.ts renders a plain page; zero <script>/EventSource in src).
//   • Freshness is already optimal: this period matches the server's own
//     DASHBOARD_SNAPSHOT_REFRESH_MS (30 s), so polling faster cannot yield fresher data, and a hidden
//     tab already skips the poll.
// ⟳ RE-EVALUATE when the resident-viewer count V stops being negligible. The cost is linear per
//   viewer: a tab open 8 h/day makes ~960 polls/day ≈ 31 MB/day at today's 32.6 KB payload, so
//   V≈30 ⇒ ~1 GB/day — the point at which per-card conditional responses (the ~52% byte-stable
//   keys) start to earn their complexity. Re-measure from `.quay/quay-access.log` path frequency
//   plus this endpoint's TTFB.

/** Auto-refresh period for the dashboard liveCard/testsCard (ms). Configurable here; the test pins the
 *  value domain [30s, 60s] (AC2). Aligned with TASK_SUMMARY_CACHE_TTL_MS so the client never polls
 *  faster than the backend refresh. */
export const DASHBOARD_CARD_REFRESH_MS = 30_000;

/** The inline auto-refresh <script> injected into the dashboard page. Pure — returns a string, so a
 *  unit test can grep it for setInterval/fetch/visibilityState and prove no location.reload (AC1/AC3). */
export function renderDashboardCardRefreshScript(lang: Lang = DEFAULT_LANG, hours: number = DEFAULT_TIMELINE_HOURS): string {
  // The sparkline's threshold word is resolved SERVER-side and embedded as a literal: the client
  // re-renders the sparkline from in-memory history (sparklineSvg is serialized into this script),
  // so without this the redraw would drop back to a language it cannot know (gap-webui-dashboard-
  // body-copy-en-zh). JSON.stringify (not a raw `"${…}"`) so a label containing a quote or a
  // backslash cannot break out of the string literal it is being written into.
  return `<script>
(function () {
  var REFRESH_MS = ${DASHBOARD_CARD_REFRESH_MS};
  var SYS_HISTORY_MAX = 60;
  var sysHistory = [];
  var THRESHOLD_LABEL = ${JSON.stringify(dashboardLabelsFor(lang).sparkThreshold)};
  var loadThreshold = null;

  // The sparkline renderer (legend + two polylines + min/max/latest labels + optional threshold
  // reference line + time-span labels) is embedded from the shared pure function in serve-sys-card.ts
  // via Function#toString — the browser runs the SAME code the unit tests exercise (no drift).
  var sparklineSvg = ${sparklineSvg.toString()};

  // Redraw the in-memory history into #sys-sparkline. The history lives ONLY in this closure — a
  // page reload / tab close clears it (the known trade-off of the zero-persistence simplification).
  function redrawSparkline() {
    var svg = document.getElementById("sys-sparkline");
    if (!svg) { return; }
    svg.innerHTML = sparklineSvg(sysHistory, loadThreshold, THRESHOLD_LABEL);
  }

  var refresh = function () {
    if (document.visibilityState !== "visible") { return; }
    // gap-webui-long-range-timeline-window-24h-7d-30d AC6: the window is resolved ONCE — server-side,
    // by parseTimelineHours under MAX_TIMELINE_HOURS — and BAKED into the poll URL. A page opened as
    // ?hours=720 therefore keeps polling 720: the 30s swap can never quietly fall back to the default
    // 3, and the cards and the bars cannot end up reading different windows. (The URL used to be
    // rebuilt from window.location.search, i.e. the raw param was parsed a SECOND time here — the
    // page's own window and the poll's window were two independent parses of the same input.)
    fetch("/dashboard/cards?hours=${hours}", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
      .then(function (d) {
        var live = document.getElementById("live-card");
        if (live && typeof d.liveCard === "string") { live.innerHTML = d.liveCard; }
        var tests = document.getElementById("tests-card");
        if (tests && typeof d.testsCard === "string") { tests.innerHTML = d.testsCard; }
        var sys = document.getElementById("sys-card");
        if (sys && typeof d.sysCard === "string") { sys.innerHTML = d.sysCard; }
        var mgr = document.getElementById("mgr-card");
        if (mgr && typeof d.mgrCard === "string") { mgr.innerHTML = d.mgrCard; }
        var task = document.getElementById("task-card");
        if (task && typeof d.taskCard === "string") { task.innerHTML = d.taskCard; }
        var goal = document.getElementById("goal-card");
        if (goal && typeof d.goalCard === "string") { goal.innerHTML = d.goalCard; }
        var fanin = document.getElementById("fanin-card");
        if (fanin && typeof d.faninCard === "string") { fanin.innerHTML = d.faninCard; }
        if (d.sysRaw && typeof d.sysRaw === "object") {
          var cpu = typeof d.sysRaw.cpuStallAvg10 === "number" ? d.sysRaw.cpuStallAvg10 : null;
          var load = typeof d.sysRaw.loadAvg === "number" ? d.sysRaw.loadAvg : null;
          loadThreshold = typeof d.sysRaw.loadThreshold === "number" ? d.sysRaw.loadThreshold : null;
          if (cpu != null || load != null) {
            sysHistory.push({ cpu: cpu, load: load, ts: d.sysRaw.ts });
            if (sysHistory.length > SYS_HISTORY_MAX) { sysHistory = sysHistory.slice(sysHistory.length - SYS_HISTORY_MAX); }
            redrawSparkline();
          }
        }
      })
      .catch(function () { /* fetch failed — skip this round, retry next */ });
  };
  setInterval(refresh, REFRESH_MS);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") { refresh(); }
  });
})();
</script>`;
}

// ── Dashboard card grid (gap-dashboard-grid-autofit-columns-vs-card-count) ───────────────────────
// The three dashboard grids used to inline `repeat(auto-fit, minmax(240px, 1fr))`: the column count
// was derived from the CONTAINER WIDTH, with no constraint linking it to the card count. At the
// production <main> width (870px) floor(870/240) = 3 columns, so the 4-card 「工作进展」 row wrapped
// its 4th card onto a 2nd row and left 2 empty slots that showed the container's --color-divider
// background as a large dark void — the divider colour is meant to show only through the 2px gaps,
// never as an empty-slot fill. Binding the column count to the CARD count (gridColumns(n) →
// repeat(n, minmax(0,1fr))) makes columns == cards at every width, so a row can never have an empty
// slot. The ≤600px media query in dashboardGridStyles collapses the grid to a single column to
// preserve the vertical stacking auto-fit used to give mobile (a 4-card row must not squeeze to
// ~90px/card at 390px).

/** Column template bound to the card count: n cards → n columns. `minmax(0,1fr)` lets each column
 *  shrink below its content min-width (grid items default to min-width:auto, which would overflow
 *  with long unbreakable content like the monospace 最近提交 card). */
export function gridColumns(cardCount: number): string {
  return `repeat(${cardCount}, minmax(0, 1fr))`;
}

/** Render one dashboard card-grid row: column count bound to cards.length (0 empty slots at any
 *  viewport) — the falsifiable inverse of the old always-3-column auto-fit template. */
export function renderCardGrid(cards: string[], opts: { marginBottom?: boolean } = {}): string {
  const margin = opts.marginBottom ? "margin-bottom:1.5rem;" : "";
  return html`<div class="dash-grid" style="display:grid;grid-template-columns:${gridColumns(cards.length)};gap:2px;background:var(--color-divider);border:1px solid var(--color-divider);${margin}">${cards.join("")}</div>`;
}

/** The dashboard's top row is asymmetric BY DESIGN (gap-dashboard-top-row-asymmetric-columns) and
 *  does NOT reuse gridColumns()/renderCardGrid() — those stay card-count-bound and equal-width for
 *  the 工作进展 / 变更记录 rows. The 循环脉搏 card is by far the tallest of the three (a long in-flight
 *  task description wraps to ~8 lines at the old 287px column width, driving the row height), while
 *  系统资源 and DRIVER are short and were ~45%/~48% blank when stretch-aligned to the live card's
 *  height. A fixed 3fr:2fr two-column split widens the live card (fewer wrapped lines) and stacks the
 *  two short cards in the right column, collapsing two large voids into one smaller one. It keeps the
 *  .dash-grid class so the ≤600px single-column media query still collapses it (both grid items become
 *  full-width rows; the right column's flex stack is unaffected). */
export function renderTopRow(liveCard: string, sysCard: string, mgrCard: string): string {
  return html`<div class="dash-grid" style="display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:2px;background:var(--color-divider);border:1px solid var(--color-divider);margin-bottom:1.5rem;">${liveCard}<div style="display:flex;flex-direction:column;gap:2px">${sysCard}${mgrCard}</div></div>`;
}

/** The 工作进展 row is paired into two equal-width columns BY DESIGN (gap-dashboard-workprogress-row-paired-columns)
 *  and does NOT reuse gridColumns()/renderCardGrid() — those stay card-count-bound for the 变更记录 row
 *  (and the pure helpers), while this row now carries exactly 2 grid items (two flex stacks) instead of
 *  4 cards. The four cards are all unbounded dynamic lists whose natural heights drift with content (the
 *  task ledger alone was measured at 966–1684px), so stretch-aligning four equal-width columns to the
 *  tallest card left the 阶段目标 card ~88% and the tests card ~71% blank. Exhaustive pairing measured the
 *  (任务台账速览 + 阶段目标 | 测试 + FAN-IN) split at 1232px vs 1261px at 433px half-width — 2.3% apart, the
 *  most balanced of the four pairings, and semantically coherent (left = progress board, right =
 *  verification pipeline). Left column stacks goalCard above taskCard (阶段目标 上, 任务台账速览 下 — per the
 *  human's specified order), right column stacks testsCard above fanCard (测试 上, FAN-IN 下 — the original
 *  left-to-right 阶段目标→测试→FAN-IN order with 测试 moved above FAN-IN). This pairing is the most
 *  imbalance-resistant of the four, NOT a guarantee of permanent zero-whitespace. Keeps the .dash-grid
 *  class so the ≤600px single-column media query still collapses it (each column becomes a full-width
 *  row; the inner flex stacks are unaffected). */
export function renderWorkProgressRow(goalCard: string, taskCard: string, testsCard: string, fanCard: string): string {
  // gap-webui-dashboard-tasks-display-polish ③: two changes, and BOTH are needed — either alone is a
  // no-op, which is why they are one edit:
  //
  // (a) `align-items:start` — stop the grid from stretching the shorter column's flex stack to the
  //     row height (CSS Grid's default is `stretch`). This is what the reported defect names.
  // (b) the divider colour moves OFF the container and ONTO the two column stacks. With (a) alone
  //     the void would look EXACTLY the same: a grid row is as tall as its TALLEST item whatever
  //     `align-items` says, so the container's own background still paints the whole row box —
  //     including the region the short column no longer covers. It was that full-bleed
  //     `--color-divider` fill showing through the gap that read as "卡片没渲染完/挂了". Painting the
  //     divider on the column stacks instead keeps every intra-column 2px separator (the stacks are
  //     still `gap:2px` over the divider colour) while leaving the container transparent, so the
  //     uncovered area is page background — ordinary empty space, not a dark rectangle.
  //
  // The container keeps `gap:2px` + `border:1px solid var(--color-divider)` unchanged (the row's
  // outer outline and the 2px column gutter), so this stays the same .dash-grid shape the ≤600px
  // single-column media query collapses. The 变更记录 row / renderCardGrid() are untouched: their
  // cards are direct grid items with no stacked-column wrapper, so they have no short-column void to
  // begin with. renderTopRow() is likewise left alone (it is not in this task's scope and its own
  // right-column void is a separate, already-recorded open item), so the two rows differ in this one
  // respect until that one is taken up.
  return html`<div class="dash-grid" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start;gap:2px;background:transparent;border:1px solid var(--color-divider);margin-bottom:1.5rem;"><div style="display:flex;flex-direction:column;gap:2px;background:var(--color-divider)">${goalCard}${taskCard}</div><div style="display:flex;flex-direction:column;gap:2px;background:var(--color-divider)">${testsCard}${fanCard}</div></div>`;
}

/** The .dash-grid sheet: the ≤600px single-column collapse. Split from the inline style because a
 *  media query cannot live in a style attribute. The `!important` is required to beat the inline
 *  `grid-template-columns` (inline styles outrank class selectors — this is the standard override
 *  for an inline-style + media-query combination). gap-dashboard-cards-layout-and-livecard-swimlane
 *  AC7: the column is `minmax(0,1fr)` — a bare `1fr` has an implicit `auto` minimum (the content's
 *  min-content width), so a single long unbreakable in-flight row pushed the whole page to
 *  `scrollWidth ≈ 4× the viewport` on mobile. `minmax(0,1fr)` clamps that minimum to 0 exactly like
 *  the desktop `gridColumns()` template. */
export const dashboardGridStyles = `<style>
  @media (max-width:600px) {
    .dash-grid { grid-template-columns:minmax(0,1fr) !important; }
  }
</style>`;

export function renderDashboardPage(
  d: {
    live: LiveResult;
    sys: SystemResult;
    mgr: ManagerResult;
    tests: TestsResult;
    suiteRun: CurrentSuiteRun | null;
    history: GitHistoryResult;
    tasks: TaskSummary[];
    goals?: GoalRecord[];
  },
  opts: { workspaceRoot?: string; hours?: number; nowMs?: number; identity?: ServeIdentity | null; workerOutcomes?: WorkerOutcomeRecord[]; lang?: Lang } = {},
): string {
  const L = dashboardLabelsFor(opts.lang);
  const nowMs = opts.nowMs ?? Date.now();
  const hours = opts.hours ?? DEFAULT_TIMELINE_HOURS;
  // gap-dashboard-live-swimlane-fixed-lane-gantt-timeline: read the worker-outcome history ONCE and
  // feed it to BOTH the liveCard gantt and the fan-in card (same data source, no second I/O path).
  // gap-ac179-criterion-cold-miss-30s-ttl-always-expired: a caller holding a snapshot passes the
  // already-read records in, so the request path performs NO reader I/O (the disk read stays on the
  // background rebuild). Absent ⇒ read here, i.e. the legacy in-request behaviour, unchanged.
  const workerOutcomes = opts.workerOutcomes ?? (opts.workspaceRoot != null ? readWorkerOutcomeRecords(opts.workspaceRoot) : []);
  const liveCard = renderLiveCard(d.live, nowMs, d.tasks, workerOutcomes, hours, opts.lang);
  const sysCard = renderSysCard(d.sys, opts.lang);
  const mgrCard = renderMgrCard(d.mgr, opts.lang);
  const taskCard = renderTaskCard(d.tasks, opts.lang);
  const testsCard = renderTestsCard(d.tests, d.suiteRun, { hours, nowMs, lang: opts.lang });
  const fanInCard = renderFanInCardFromRecords(workerOutcomes, { hours, nowMs, lang: opts.lang });
  const { cap, staleMs } = readGoalPolicy(opts.workspaceRoot);
  const goalCard = renderGoalCard(d.goals ?? [], { cap, staleMs, nowMs, lang: opts.lang });

  const recentCommits = d.history.status === "ok"
    ? d.history.commits.slice(0, 3).map((c) => `${c.hash.slice(0, 7)} ${c.subject}`).join("<br>")
    : (d.history.status === "empty" ? escapeHtml(L.noCommits) : gitReadFailureSummary(d.history.reason, opts.lang));
  const commitsCard = html`<div style="background:var(--color-surface);padding:1rem;display:flex;flex-direction:column;gap:8px">
    <div style="font-size:0.7rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--color-neutral-700)">${escapeHtml(L.recentCommits)}</div>
    <p style="margin:0;font-size:0.8rem;line-height:1.6;font-family:ui-monospace,monospace">${recentCommits}</p>
    <a href="/journal" style="font-size:0.8rem;color:var(--color-accent);text-decoration:none;margin-top:auto">${escapeHtml(L.viewJournal)}</a>
  </div>`;
  const gitHistoryCard = html`<div style="background:var(--color-surface);padding:1rem;display:flex;flex-direction:column;gap:8px">
    <div style="font-size:0.7rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--color-neutral-700)">Git History</div>
    <p style="margin:0;font-size:0.8rem">${escapeHtml(L.gitHistoryTimelineBody)}</p>
    <a href="/git-history" style="font-size:0.8rem;color:var(--color-accent);text-decoration:none;margin-top:auto">${escapeHtml(L.viewGitHistory)}</a>
  </div>`;

  // gap-dashboard-fanin-panel-and-timeline-bars (window presets): a small set of page-reload links that
  // set the shared G/H timeline window. The refresh script carries the current ?hours= into its own
  // /dashboard/cards poll, so a preset change survives the 30s auto-refresh without the bars jumping.
  // gap-webui-long-range-timeline-window-24h-7d-30d: the tier list is the ONE shared
  // `TIMELINE_HOUR_TIERS` (7 tiers, 1h…30d) — /tests renders the same list off the same helper.
  const hourLinks = renderTimelineHourLinks("/dashboard", hours);

  // gap-ac288-webui-lang-switch-mechanism: the language tag comes from the dispatcher-resolved
  // `opts.lang` (undefined ⇒ DEFAULT_LANG `en`, so the direct-render unit tests that predate this
  // field are unchanged). This is the whole per-page cost of consuming the mechanism — one line.
  return html`<!doctype html>
    ${htmlLangTag(opts.lang)}<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${escapeHtml(L.metaDescription)}">${modernistStyles()}${pageStyles()}${dashboardGridStyles}<title>${pageTitle("Dashboard", opts.identity, opts.lang)}</title></head>
    <body>${renderMobileChrome("dashboard", "dashboard", opts.lang)}${renderSiteNav("dashboard", opts.lang)}<main id="main">
      <h1>${pageNameFor("Dashboard", opts.lang)}</h1>
      <p class="meta">${escapeHtml(L.subtitle)}</p>
      <p class="meta">${escapeHtml(fillLabel(L.timelineWindow, { hours }))}${hourLinks}</p>
      ${opts.identity ? renderIdentityCard(opts.identity, opts.lang) : ""}
      ${renderTopRow(liveCard, sysCard, mgrCard)}
      <h2>${escapeHtml(L.workProgress)}</h2>
      ${renderWorkProgressRow(goalCard, taskCard, testsCard, fanInCard)}
      <h2>${escapeHtml(L.changeLog)}</h2>
      ${renderCardGrid([commitsCard, gitHistoryCard])}
    </main>${renderDashboardCardRefreshScript(opts.lang, hours)}</body></html>`;
}

/** Build the `/dashboard/cards` JSON payload object (before `JSON.stringify`), extracted so the AC3
 *  registration-completeness check can read the REAL payload keys rather than a hand-copied list — a
 *  card added here but missing from the page render or the swap script is caught by comparing the
 *  three sets (gap-dashboard-fanin-card-not-in-auto-refresh), never by remembering to update a fixture. */
export function buildCardsPayload(args: {
  live: LiveResult;
  sys: SystemResult;
  mgr: ManagerResult;
  tests: TestsResult;
  suiteRun: CurrentSuiteRun | null;
  tasks: TaskSummary[];
  goals: GoalRecord[];
  workspaceRoot: string;
  hours: number;
  cap: number;
  staleMs: number;
  /** Pre-read worker-outcome history (a snapshot caller passes it in so this path does no reader
   *  I/O). Absent ⇒ read from disk here — the legacy in-request behaviour, unchanged. */
  workerOutcomes?: WorkerOutcomeRecord[];
  /** The language THIS request resolved to. ⚠️ Not optional-with-a-default at the CALL SITE: the
   *  cards this payload re-renders are swapped over the ALREADY-RENDERED page every 30 s, so a
   *  mixed-up language here would flip a zh page's cards to English a few seconds after load —
   *  a defect no single-response probe can see (the page's own HTML is correct). */
  lang: Lang;
}): Record<string, unknown> {
  const { live, sys, mgr, tests, suiteRun, tasks, goals, workspaceRoot, hours, cap, staleMs, lang } = args;
  // gap-dashboard-live-swimlane-fixed-lane-gantt-timeline: same single-read worker-outcome history fed
  // to both the liveCard gantt and the fan-in card (the /dashboard/cards auto-refresh path).
  const workerOutcomes = args.workerOutcomes ?? (workspaceRoot != null ? readWorkerOutcomeRecords(workspaceRoot) : []);
  return {
    liveCard: renderLiveCard(live, Date.now(), tasks, workerOutcomes, hours, lang),
    testsCard: renderTestsCard(tests, suiteRun, { hours, lang }),
    sysCard: renderSysCard(sys, lang),
    mgrCard: renderMgrCard(mgr, lang),
    taskCard: renderTaskCard(tasks, lang),
    goalCard: renderGoalCard(goals, { cap, staleMs, lang }),
    faninCard: renderFanInCardFromRecords(workerOutcomes, { hours, lang }),
    sysRaw: {
      cpuStallAvg10: sys.resourceGate.cpuStallAvg10,
      loadAvg: sys.resourceGate.loadAvg,
      loadThreshold: sys.resourceGate.loadThreshold,
      ts: Date.now(),
    },
  };
}

/** Registration-completeness check (gap-dashboard-fanin-card-not-in-auto-refresh AC3 — 防复发):
 *  every card the page renders as `id="*-card"` must ALSO appear as a `/dashboard/cards` payload key
 *  (mapped `xxxCard` → `xxx-card`) AND as a `getElementById("*-card")` swap target in the auto-refresh
 *  script. A card on only one side is a wiring gap (renders but never refreshes, or a swap target with
 *  no payload). Pure — returns a result object instead of throwing, so a unit test can assert `ok` AND
 *  inspect the per-side diff. The negative control (a page with one extra card ⇒ ok:false) is what
 *  makes this a measurement rather than a恒真恒等式 (hard rule 4). */
export interface CardRegistrationDiff {
  ok: boolean;
  pageCards: string[];
  payloadCards: string[];
  scriptCards: string[];
  pageOnly: string[];
  payloadOnly: string[];
  scriptOnly: string[];
}

export function checkCardRegistrationCompleteness(
  pageHtml: string,
  payload: Record<string, unknown>,
  refreshScript: string,
): CardRegistrationDiff {
  const uniq = (xs: string[]): string[] => Array.from(new Set(xs)).sort();
  const pageCards = uniq(Array.from(pageHtml.matchAll(/id="([a-z-]+-card)"/g), (m) => m[1]));
  // Drop non-card keys (sysRaw) by requiring the `xxxCard` suffix, then map camelCase → kebab-case.
  const payloadCards = uniq(
    Object.keys(payload)
      .filter((k) => k.endsWith("Card"))
      .map((k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)),
  );
  const scriptCards = uniq(Array.from(refreshScript.matchAll(/getElementById\("([a-z-]+-card)"\)/g), (m) => m[1]));
  // "Unique to a side" = present there but missing from at least one of the other two. The OR form
  // (not the intersection) guarantees a non-empty diff whenever ok is false — the AND form would
  // return empty lists on a partial mismatch and masquerade a gap as "everything accounted for"
  // (hard rule 3b).
  const pageOnly = pageCards.filter((c) => !payloadCards.includes(c) || !scriptCards.includes(c));
  const payloadOnly = payloadCards.filter((c) => !pageCards.includes(c) || !scriptCards.includes(c));
  const scriptOnly = scriptCards.filter((c) => !pageCards.includes(c) || !payloadCards.includes(c));
  const eq = (a: string[], b: string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
  return {
    ok: eq(pageCards, payloadCards) && eq(payloadCards, scriptCards),
    pageCards,
    payloadCards,
    scriptCards,
    pageOnly,
    payloadOnly,
    scriptOnly,
  };
}

// ── Task-summary short-TTL cache (dashboard display surface only) ────────────────────────────────
// gap-webui-dashboard-load-time-optimization AC3: the dashboard's taskCard shows only STATUS COUNTS
// + the 5 most-recently-updated non-done tasks, yet the pre-cache path called
// client.taskList({includeBody:false}) on EVERY /dashboard load — a full walkTasks() over the task
// store (listIds() → get() per id = readFileSync + statSync + YAML.parse). Measured ~89ms warm /
// ~640ms cold on the live store, plus the MCP subprocess round-trip. This cache (the poolMetricsCache
// 范式 in observation.ts: 30s TTL, keyed by workspaceRoot so two served workspaces never share a
// board) holds the whole frontmatter-only array the summary is derived from — on a hit,
// client.taskList is never called, so the provider's walkTasks never executes (the AC3 mechanical
// check). A 30s TTL bounds staleness: the dashboard is a display snapshot; the task store itself
// (which the promotion-driver writes on todo→ready) is always read fresh, never through this cache.
export const TASK_SUMMARY_CACHE_TTL_MS = 30_000;

/** Dashboard task-summary source: client.taskList({includeBody:false}), short-TTL-cached per
 *  workspace root. On a hit the provider is not contacted, so its walkTasks() does not run (the AC3
 *  mechanical check). A failed read is NOT cached — the next load retries instead of pinning the
 *  error for the whole TTL (same fail-open policy as poolMetricsCache).
 *
 *  AC136 (gap-ac136-web-truth-source-follows-driver): the task ledger's truth source is the task
 *  store itself (tasks/*.md frontmatter) — the SAME store the promotion-driver writes on todo→ready.
 *  So a driver-completed promotion is reflected here (status count + 最近更新) within the 30s TTL,
 *  with no separate carrier read needed: reading client.taskList IS reading the driver's write
 *  target (口径一致). */
export async function readTaskSummary(
  root: string,
  client: ProviderClient,
): Promise<TaskSummary[]> {
  const hit = dashboardSnapshotStore.taskSummary(root, TASK_SUMMARY_CACHE_TTL_MS);
  if (hit != null) return hit;
  const r = await client.taskList({ includeBody: false });
  const tasks = r.tasks ?? [];
  dashboardSnapshotStore.cacheTaskSummary(root, tasks);
  return tasks;
}

// ── Dashboard live snapshot cache (gap-webui-dashboard-regressed-to-12-60s-past-two-done-tasks) ──
// The dashboard's liveCard renders taskId / phase / elapsed / title — elapsed is re-derived at render
// time from each in-flight task's FIXED startedAtMs (renderLiveCard passes a fresh nowMs), so caching
// the readLive RESULT for 30s does NOT freeze the displayed elapsed. The cache only skips re-running
// readLive's own expensive I/O (workflow-events read, worker carrier reads, /proc scan, per-task
// develop-ref status reads). computeBlocking is OFF: the liveCard never renders blocks/blockedBy, so
// the full task-store scan (the cost that grows with the store) is skipped entirely. Keyed by root
// (the same per-root bucket discipline as the task-summary cache).
export const DASHBOARD_LIVE_CACHE_TTL_MS = 30_000;

/** The dashboard's readLive: short-TTL-cached, computeBlocking disabled. A cache hit returns the SAME
 *  LiveResult object without re-running readLive's I/O; on a miss it runs readLive once (no task-store
 *  scan) and caches it for the TTL. */
function readDashboardLive(root: string): LiveResult {
  const hit = dashboardSnapshotStore.live(root, DASHBOARD_LIVE_CACHE_TTL_MS);
  if (hit != null) return hit;
  const live = readLive(root, { computeBlocking: false });
  dashboardSnapshotStore.cacheLive(root, live);
  return live;
}

// gap-webui-dashboard-regressed-to-12-60s-past-two-done-tasks: readSystem / readManagerLight are the
// dashboard's last two UN-cached probes — they shell out to the resource gate, the process budget and
// the loop-driver check on EVERY render (~2s combined, host-load-dependent), which is what pushes a warm
// dashboard past the 5s budget when a 15s background-refresh tick collides. The dashboard is a display
// snapshot with a 30s auto-refresh (DASHBOARD_CARD_REFRESH_MS), so these two probes get the SAME 30s
// snapshot cache as readLive/taskSummary — a cache hit returns the resolved value with zero subprocess
// spawns. Only SUCCESSFUL reads are cached (a failed probe is re-run next request, same fail-open
// policy as poolMetricsCache). The /system and /manager DETAIL pages keep calling the uncached readers,
// so a human opening those pages still gets a fresh reading.
async function readDashboardSystem(root: string): Promise<SystemResult> {
  const hit = dashboardSnapshotStore.system(root, DASHBOARD_LIVE_CACHE_TTL_MS);
  if (hit != null) return hit;
  const value = await readSystem(root);
  dashboardSnapshotStore.cacheSystem(root, value);
  return value;
}

async function readDashboardManagerLight(root: string): Promise<ManagerResult> {
  const hit = dashboardSnapshotStore.managerLight(root, DASHBOARD_LIVE_CACHE_TTL_MS);
  if (hit != null) return hit;
  const value = await readManagerLight(root);
  dashboardSnapshotStore.cacheManagerLight(root, value);
  return value;
}

// ── Dashboard SNAPSHOT + background rebuild (gap-ac179-criterion-cold-miss-30s-ttl-always-expired) ─
//
// WHY THIS EXISTS. Every reader `/dashboard` needs is 30s-TTL cached, and the dashboard's own browser
// auto-refresh polls at 30s — so on the *steady* path the caches look warm. The AC-179 goal criterion
// is not on that path: it is a goal-sweep that re-runs **once per hour**. Two requests an hour is
// structurally outside EVERY 30s TTL, so each re-run is a guaranteed COLD miss and pays the full build
// inside the request: measured on the live store, 19.17 s cold vs 1.61 s warm, against the criterion's
// fixed `curl --max-time 10`. The failure is intermittent (660 passes then one fail), which is the
// worst shape — an intermittent fail is indistinguishable from a real defect in the ledger.
//
// ⊢ The fix cannot be "a longer TTL" (the first request is always cold) and cannot be a bigger
// `--max-time` (a constant that depends on the host load will always flip back — hard rule 4
// corollary 2). The required property is ONE: **the request path must not carry the build cost.**
// So the build moves to a background tick and requests read a snapshot.
//
// ⊢ Why a snapshot and not merely "warm the caches": with warm caches a request is still coupled to
// the TTL — one expired reader and the request pays that reader. A snapshot is a value the request
// path reads unconditionally, so the request cost no longer depends on when the last refresh ran.
//
// ⊢ Why the rebuild is COOPERATIVE (awaits `yieldToEventLoop` between readers, and parses the 70 MB
// verification ledger through `readTestsNonBlocking`): the sync readers block the event loop
// (`readLive` alone spends ~0.6 s in `spawnSync`; a sync parse of the ledger is ~1.6 s). A single
// blocking rebuild would stall every concurrent request — `/health` included — which is exactly what
// AC4 forbids. Each blocking reader therefore gets its OWN macrotask, so the longest a concurrent
// request can wait is ONE reader, never their sum.

/** Snapshot refresh period (ms). Matches the readers' own 30s TTL and the dashboard's 30s client
 *  auto-refresh, so the snapshot is never staler than the page's existing freshness contract. */
export const DASHBOARD_SNAPSHOT_REFRESH_MS = 30_000;

/** Kill switch for the whole mechanism. Setting it to "1" makes BOTH the tick and the request-path
 *  snapshot lookup inert, so `/dashboard` falls back to the legacy in-request build — the negative
 *  control that proves the fix (and not the host) is what makes the criterion's first request fast. */
export const DASHBOARD_SNAPSHOT_DISABLED_ENV = "QUAY_DASHBOARD_SNAPSHOT_DISABLED";

// `DashboardSnapshot` (the shape EVERYTHING below produces/consumes, and the value type of
// `dashboardSnapshotStore`) is declared in snapshot-store.ts and re-exported above — its declaration
// moved with the store that owns it, so the dependency stays one-way.
//
// ⊢ `goals` IS snapshotted, and the reason is a MEASUREMENT that contradicts the plan's estimate. The
// plan budgeted `client.goalList()` at ~6 ms (a direct-import reading) and therefore allowed it to
// stay on the request path. Through the real Provider ABI it is an MCP round-trip over the live goal
// store: measured 987 ms on this workspace, and on a loaded host the whole `/dashboard` request
// reached 7.3 s — i.e. the residual was itself a host-dependent constant of exactly the kind this
// task exists to remove (hard rule 4 corollary 2). Rendering, by contrast, measured 36 ms for the
// whole page (`renderDashboardPage`, 1686 rounds + 1909 outcomes + 2138 tasks).
//
// ⊢ `goals` was also the ONLY field with no TTL cache on the request path, so snapshotting it is the
// one place this change *adds* staleness (bounded by DASHBOARD_SNAPSHOT_REFRESH_MS, the same bound
// every other card already had). The card still renders REAL data — an active GOAL's achieved/total
// AC count and its fresh/stale/NOT-EVALUATED marker — just up to one tick old, which is exactly the
// contract the dashboard's other cards have always had.

/** True when the snapshot mechanism is switched off (see DASHBOARD_SNAPSHOT_DISABLED_ENV). Read at
 *  CALL time, not at module load, so a test can flip it per test. */
export function dashboardSnapshotDisabled(): boolean {
  return process.env[DASHBOARD_SNAPSHOT_DISABLED_ENV] === "1";
}

/** The snapshot for `root`, or null when none has been built yet. **Sync and non-building** — this is
 *  the request path's whole lookup, and it never awaits, so a request can never be made to wait for a
 *  rebuild (AC3). */
export function peekDashboardSnapshot(root: string): DashboardSnapshot | null {
  if (dashboardSnapshotDisabled()) return null;
  return dashboardSnapshotStore.snapshot(root);
}

/** True while a rebuild for `root` is in flight — the read AC3/AC4's measurement needs (a direct
 *  reading of the mechanism's own state, not an inference from a timestamp). */
export function isDashboardSnapshotRebuilding(root: string): boolean {
  return dashboardSnapshotStore.isRebuilding(root);
}

/** Await the rebuild for `root`, if any (test seam — the request path never does this).
 *
 *  When a follow-up is queued it is preferred over the running build: the follow-up resolves strictly
 *  after the incumbent (it is chained onto it), so awaiting it is the reading that means "the store
 *  is reflected now" rather than "that older build finished". */
export function awaitDashboardSnapshotRebuild(root: string): Promise<void> {
  return dashboardSnapshotStore.awaitRebuild(root);
}

/** True when a follow-up rebuild is queued for `root` (an explicit `rebuildNow()` arrived while a
 *  build was in flight). Distinct from `isDashboardSnapshotRebuilding`, which reports the build that
 *  is RUNNING — together they are the honest reading of the two waits this mechanism can be in. */
export function isDashboardSnapshotFollowUpQueued(root: string): boolean {
  return dashboardSnapshotStore.isFollowUpQueued(root);
}

const EMPTY_LIVE: LiveResult = { status: "error", reason: "internal", inFlight: [], concurrencyCap: DEFAULT_DRIVER_CAP, cpuPressure: null, liveState: null, liveExplanation: null, activity: null };
const EMPTY_SYS: SystemResult = { status: "error", reason: "internal", resourceGate: { status: "error", reason: null, cpuStallAvg10: null, cpuStallAvg300: null, memAvailMb: null, loadAvg: null, nproc: null, nodeProcs: null, verdict: null, loadThreshold: null, loadOverFactor: null }, processBudget: { status: "error", reason: null, totalBudget: null, inUse: null, available: null, verdict: null } };
const EMPTY_MGR: ManagerResult = { status: "error", reason: "internal", loopDriver: { status: "error", reason: null, verdict: null, exitCode: null, detail: null }, liveness: { status: "error", reason: null, sessions: [] }, observers: { status: "error", reason: null, rows: [] }, pool: { status: "error", reason: null, pool: null, floor: null, deficit: null, cap: null, lastPromoted: [] }, version: null, developLead: null };
const EMPTY_HISTORY: GitHistoryResult = { status: "error", reason: "internal", commits: [], head: null, heads: {}, mainlineHead: null };

/** Build one snapshot. Cooperative by construction: the async probes are started FIRST (their
 *  shell-outs run in the OS while the sync steps below yield), each blocking reader gets its own
 *  macrotask, and the 70 MB ledger goes through the sliced/yielding reader. Never throws — a reader
 *  that fails yields the same honest error shape the request path already used.
 *
 *  `onInterim` is called with a COMPLETE-ENOUGH snapshot BEFORE waiting on the two shell-out probes
 *  (readDashboardSystem / readDashboardManagerLight — the long pole: measured 7 s + 1.9 s idle, and
 *  tens of seconds under host load). Without it, a process that was just started has NO snapshot for
 *  as long as that pole takes, and every request in that window falls back to the legacy in-request
 *  build — measured: on a loaded host the very first criterion-shaped request after a restart hit
 *  the 10 s cap. Which is the same intermittent failure this task exists to remove, just moved to
 *  the restart window. With it, the cold window costs the cheap readers only. */
export async function buildDashboardSnapshot(
  root: string,
  client: ProviderClient,
  { onInterim, previous }: { onInterim?: (snap: DashboardSnapshot) => void; previous?: DashboardSnapshot | null } = {},
): Promise<DashboardSnapshot> {
  // The long pole: two mechanism shell-outs. Started first so they run in the OS while everything
  // below yields between its blocking readers.
  const slowProbes = Promise.all([
    readDashboardSystem(root).catch(() => EMPTY_SYS),
    readDashboardManagerLight(root).catch(() => EMPTY_MGR),
  ]);
  // Provider round-trips (~1.5 s combined through the real ABI) — also started up front.
  const fastProbes = Promise.all([
    readTaskSummary(root, client).catch(() => [] as TaskSummary[]),
    client.goalList().catch(() => [] as GoalRecord[]),
  ]);

  await yieldToEventLoop();
  await dashboardSnapshotStore.step();
  let tests: TestsResult;
  try { tests = await readTestsNonBlocking(root); } catch { tests = { status: "error", reason: "internal", runs: [] }; }

  await yieldToEventLoop();
  await dashboardSnapshotStore.step();
  let live: LiveResult;
  try { live = readDashboardLive(root); } catch { live = EMPTY_LIVE; }

  await yieldToEventLoop();
  await dashboardSnapshotStore.step();
  // These three are cheap (measured ~0.11 s / ~0.05 s / ~0.001 s) — one macrotask each would add
  // scheduling overhead for no blocking win, so they share one.
  let history: GitHistoryResult;
  try { history = readGitHistory(root); } catch { history = EMPTY_HISTORY; }
  let suiteRun: CurrentSuiteRun | null;
  try { suiteRun = readCurrentSuiteRun(root); } catch { suiteRun = null; }
  let workerOutcomes: WorkerOutcomeRecord[] = [];
  try { workerOutcomes = readWorkerOutcomeRecords(root); } catch { workerOutcomes = []; }

  const [tasks, goals] = await fastProbes;
  // Complete-enough: every card except the two shell-out ones is renderable. Their readings are
  // carried over from `previous` when there is one (a refresh must never regress a card that is
  // already populated); on a true cold start they are the honest "not read yet" shapes, which is
  // transient — the same build replaces this snapshot a few seconds later.
  onInterim?.({
    builtAt: Date.now(),
    live,
    sys: previous?.sys ?? EMPTY_SYS,
    mgr: previous?.mgr ?? EMPTY_MGR,
    tests, suiteRun, history, tasks, goals, workerOutcomes,
  });

  const [sys, mgr] = await slowProbes;
  return { builtAt: Date.now(), live, sys, mgr, tests, suiteRun, history, tasks, goals, workerOutcomes };
}

/** Start the background rebuild tick for `root`. Runs one build immediately (the cold build lives
 *  HERE, at startup, not in a request — the same shape as startDevelopRefBackgroundRefresh), then
 *  re-builds every `intervalMs`. The interval is unref'd so it never keeps the process alive.
 *
 *  Rebuilds never stack: while one is in flight the next tick is skipped (a slow store must not
 *  queue up work that all lands at once) and explicit callers coalesce onto a single follow-up (see
 *  `RebuildPolicy`). A FAILED rebuild keeps the previous snapshot rather than blanking the page — a
 *  stale dashboard is honest, an empty one would be a fabricated absence.
 *
 *  Both policies, the follow-up coalescing and the in-flight marker's own `.delete()` are the store's
 *  (`dashboardSnapshotStore.followUp`), so the rebuild lifecycle has ONE owner instead of living
 *  half in a module-level Map and half in this closure. */
export function startDashboardSnapshotRefresh(
  root: string,
  client: ProviderClient,
  { intervalMs = DASHBOARD_SNAPSHOT_REFRESH_MS }: { intervalMs?: number } = {},
): { stop: () => void; rebuildNow: () => Promise<void> } {
  if (dashboardSnapshotDisabled()) return { stop: () => {}, rebuildNow: () => Promise.resolve() };
  // The complete-enough snapshot is installed ONLY when there is nothing to serve yet. On a refresh
  // the incumbent snapshot is strictly better (it already carries the shell-out cards), so an
  // interim would only ever downgrade it.
  const build = (): Promise<DashboardSnapshot> => buildDashboardSnapshot(root, client, {
    onInterim: (snap) => { dashboardSnapshotStore.publishInterim(root, snap); },
  });
  const rebuild = (policy: RebuildPolicy): Promise<void> => dashboardSnapshotStore.followUp(root, policy, build);
  // `stop()` retires the INTERVAL only — `rebuildNow()` stays live, because an on-demand rebuild is
  // exactly what a caller (or a test that has retired the tick to make its fixture deterministic)
  // wants and it is never implicit.
  void rebuild("skip"); // the cold build — at startup, off the request path
  let handle: ReturnType<typeof setInterval> | null = setInterval(() => { void rebuild("skip"); }, intervalMs);
  (handle as unknown as { unref?: () => void }).unref?.();
  return {
    stop: () => { if (handle != null) { clearInterval(handle); handle = null; } },
    rebuildNow: () => rebuild("after"),
  };
}

export async function handleDashboard(
  req: IncomingMessage,
  res: ServerResponse,
  client: ProviderClient,
  manifest: Manifest,
  cfg: ServePageCfg,
): Promise<void> {
  // gap-ac179-criterion-cold-miss-30s-ttl-always-expired: the SNAPSHOT is the request path. It is a
  // sync map lookup — no reader runs here, so the response cost is bounded by the render alone and
  // is independent of every reader's TTL and of the host's load. A rebuild in flight does not touch
  // this path at all: the previous snapshot is served (AC3), and when the mechanism is switched off
  // (DASHBOARD_SNAPSHOT_DISABLED_ENV) `peekDashboardSnapshot` returns null and the legacy in-request
  // build below runs unchanged — the negative control.
  const snapshot = peekDashboardSnapshot(cfg.workspaceRoot);
  if (snapshot != null) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderDashboardPage(
      { live: snapshot.live, sys: snapshot.sys, mgr: snapshot.mgr, tests: snapshot.tests, suiteRun: snapshot.suiteRun, history: snapshot.history, tasks: snapshot.tasks, goals: snapshot.goals },
      { workspaceRoot: cfg.workspaceRoot, hours: timelineHoursFromRequest(req), identity: cfg.identity, workerOutcomes: snapshot.workerOutcomes, lang: cfg.lang },
    ));
    return;
  }
  // gap-webui-dashboard-regressed-to-12-60s-past-two-done-tasks: the async probe group is started
  // FIRST — its shell-script subprocesses (resource-gate / process-budget / loop-driver-check) run in
  // the OS while the three sync readers below do their (now cached / bounded) work on the main thread.
  // readLive runs with computeBlocking:false (see readDashboardLive): the liveCard never renders
  // blocks/blockedBy, so the full task-store scan (computeInFlightBlocking) is skipped — the one cost
  // that grows monotonically with the task store, and the recurrence root this task fixes.
  const asyncProbes = Promise.all([
    readDashboardSystem(cfg.workspaceRoot).catch(() => ({
      status: "error" as const, reason: "internal", resourceGate: { status: "error" as const, reason: null, cpuStallAvg10: null, cpuStallAvg300: null, memAvailMb: null, loadAvg: null, nproc: null, nodeProcs: null, verdict: null, loadThreshold: null, loadOverFactor: null }, processBudget: { status: "error" as const, reason: null, totalBudget: null, inUse: null, available: null, verdict: null },
    })),
    readDashboardManagerLight(cfg.workspaceRoot).catch(() => ({
      status: "error" as const, reason: "internal", loopDriver: { status: "error" as const, reason: null, verdict: null, exitCode: null, detail: null }, liveness: { status: "error" as const, reason: null, sessions: [] }, observers: { status: "error" as const, reason: null, rows: [] }, pool: { status: "error" as const, reason: null, pool: null, floor: null, deficit: null, cap: null, lastPromoted: [] }, version: null, developLead: null,
    })),
    readTaskSummary(cfg.workspaceRoot, client).catch(() => [] as TaskSummary[]),
    client.goalList().catch(() => [] as GoalRecord[]),
  ]);
  let live: LiveResult;
  try { live = readDashboardLive(cfg.workspaceRoot); } catch {
    live = { status: "error", reason: "internal", inFlight: [], concurrencyCap: DEFAULT_DRIVER_CAP, cpuPressure: null, liveState: null, liveExplanation: null, activity: null };
  }
  let tests: TestsResult;
  try { tests = readTests(cfg.workspaceRoot); } catch {
    tests = { status: "error", reason: "internal", runs: [] };
  }
  let suiteRun: CurrentSuiteRun | null;
  try { suiteRun = readCurrentSuiteRun(cfg.workspaceRoot); } catch { suiteRun = null; }
  let history: GitHistoryResult;
  try { history = readGitHistory(cfg.workspaceRoot); } catch {
    history = { status: "error", reason: "internal", commits: [], head: null, heads: {}, mainlineHead: null };
  }
  const [sys, mgr, tasks, goals] = await asyncProbes;
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  const hours = timelineHoursFromRequest(req);
  res.end(renderDashboardPage({ live, sys, mgr, tests, suiteRun, history, tasks, goals }, { workspaceRoot: cfg.workspaceRoot, hours, identity: cfg.identity, lang: cfg.lang }));
}

/** /dashboard/cards — the JSON data endpoint the dashboard auto-refresh script polls
 *  (gap-dashboard-testscard-livecard-auto-refresh, extended by gap-dashboard-visual-review-batch-fixes
 *  AC5/AC6). Re-renders the five live cards (live/tests/sys/mgr/task) as HTML fragments and returns
 *  them plus a `sysRaw` snapshot (cpu_stall/loadavg + server ts) for the client-side sparkline; the
 *  client swaps each card's own DOM node (never the whole page). `no-store` so the browser never serves
 *  a cached snapshot — a stale card is exactly what this endpoint exists to fix. Reads the same
 *  observation sources the dashboard page reads (but skips the git-history probe, which only the
 *  commits card needs). */
export async function handleDashboardCards(
  req: IncomingMessage,
  res: ServerResponse,
  client: ProviderClient,
  // gap-webui-dashboard-body-copy-en-zh: was `{ workspaceRoot: string }` — widened to the dispatcher's
  // per-request cfg so the re-rendered cards carry the SAME resolved language as the page that polls
  // for them (the dispatcher already passes `reqCfg`, i.e. a full ServePageCfg; only this annotation
  // was narrower than what it was handed).
  cfg: ServePageCfg,
): Promise<void> {
  // gap-ac179-criterion-cold-miss-30s-ttl-always-expired: this endpoint is polled by every open tab
  // every 30s, so it is the OTHER hot reader of the same build. It shares the snapshot with
  // /dashboard — one build, two faces — and therefore blocks the event loop no more than a map
  // lookup does. Absent (or the mechanism switched off) ⇒ the legacy in-request build below.
  const snapshot = peekDashboardSnapshot(cfg.workspaceRoot);
  if (snapshot != null) {
    const hours = timelineHoursFromRequest(req);
    const { cap, staleMs } = readGoalPolicy(cfg.workspaceRoot);
    const payload = JSON.stringify(buildCardsPayload({
      live: snapshot.live, sys: snapshot.sys, mgr: snapshot.mgr, tests: snapshot.tests, suiteRun: snapshot.suiteRun,
      tasks: snapshot.tasks, goals: snapshot.goals, workspaceRoot: cfg.workspaceRoot, hours, cap, staleMs,
      workerOutcomes: snapshot.workerOutcomes, lang: cfg.lang,
    }));
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(payload);
    return;
  }

  // gap-webui-dashboard-regressed-to-12-60s-past-two-done-tasks: same async-first + cached readLive
  // (computeBlocking:false) structure as handleDashboard — this endpoint is the 30s auto-refresh
  // poll, so it must NOT re-run the full task-store scan or the sync readers on every poll.
  const asyncProbes = Promise.all([
    readDashboardSystem(cfg.workspaceRoot).catch(() => ({
      status: "error" as const, reason: "internal", resourceGate: { status: "error" as const, reason: null, cpuStallAvg10: null, cpuStallAvg300: null, memAvailMb: null, loadAvg: null, nproc: null, nodeProcs: null, verdict: null, loadThreshold: null, loadOverFactor: null }, processBudget: { status: "error" as const, reason: null, totalBudget: null, inUse: null, available: null, verdict: null },
    })),
    readDashboardManagerLight(cfg.workspaceRoot).catch(() => ({
      status: "error" as const, reason: "internal", loopDriver: { status: "error" as const, reason: null, verdict: null, exitCode: null, detail: null }, liveness: { status: "error" as const, reason: null, sessions: [] }, observers: { status: "error" as const, reason: null, rows: [] }, pool: { status: "error" as const, reason: null, pool: null, floor: null, deficit: null, cap: null, lastPromoted: [] }, version: null, developLead: null,
    })),
    readTaskSummary(cfg.workspaceRoot, client).catch(() => [] as TaskSummary[]),
    client.goalList().catch(() => [] as GoalRecord[]),
  ]);
  let live: LiveResult;
  try { live = readDashboardLive(cfg.workspaceRoot); } catch {
    live = { status: "error", reason: "internal", inFlight: [], concurrencyCap: DEFAULT_DRIVER_CAP, cpuPressure: null, liveState: null, liveExplanation: null, activity: null };
  }
  let tests: TestsResult;
  try { tests = readTests(cfg.workspaceRoot); } catch {
    tests = { status: "error", reason: "internal", runs: [] };
  }
  let suiteRun: CurrentSuiteRun | null;
  try { suiteRun = readCurrentSuiteRun(cfg.workspaceRoot); } catch { suiteRun = null; }
  const [sys, mgr, tasks, goals] = await asyncProbes;
  const hours = timelineHoursFromRequest(req);
  const { cap, staleMs } = readGoalPolicy(cfg.workspaceRoot);
  const payload = JSON.stringify(buildCardsPayload({
    live, sys, mgr, tests, suiteRun, tasks, goals,
    workspaceRoot: cfg.workspaceRoot, hours, cap, staleMs, lang: cfg.lang,
  }));
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(payload);
}
