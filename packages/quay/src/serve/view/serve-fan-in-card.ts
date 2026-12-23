// serve-fan-in-card.ts — the dashboard fan-in card (list + segmented timeline), extracted from
// serve-dashboard.ts as its own per-domain module
// (gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card).
//
// ⚠️ Sibling, not serve/view/cards/fan-in.ts — see serve-tests-card.ts's header for the directory-cycle
// reason (AC-916 guard is a DIRECTORY graph; a child dir would close a 2-dir SCC). One-way direction:
// this module never imports serve-dashboard.ts.

import { readWorkerOutcomeRecords, type WorkerOutcomeRecord } from "../../observation.ts";
import { DEFAULT_LANG, escapeHtml, html, relativeTime, type Lang } from "./serve-render.ts";
import { dashboardLabelsFor, fillLabel } from "./serve-i18n.ts";
import { renderFanInCell } from "./serve-fan-in-cell.ts";
import { DEFAULT_TIMELINE_HOURS, fanInOutcomeColorToken, renderTimelineBarSvg } from "./serve-live-cell.ts";

/** The dashboard fan-in card — cross-task mechanical fan-in summary (list + segmented bar), added by
 *  gap-dashboard-fanin-panel-and-timeline-bars H. Unlike /task/<id>'s Runs block (filtered by ONE task),
 *  this aggregates EVERY worker-outcome record carrying a mechanical_fan_in result, sorted by
 *  lock-acquire time (desc), reusing renderFanInCell for each row (no second field-join). */
export function renderFanInCard(
  root: string | undefined,
  opts: { hours?: number; nowMs?: number; lang?: Lang } = {},
): string {
  const records = root != null ? readWorkerOutcomeRecords(root) : [];
  return renderFanInCardFromRecords(records, opts);
}

/** Pure card-body renderer (the AC4/AC5 test seam): list + timeline bar from an already-read records
 *  array, so the sort / null-filter / segment-count logic is unit-testable on a fixed array without a
 *  disk fixture. */
export function renderFanInCardFromRecords(
  records: WorkerOutcomeRecord[],
  opts: { hours?: number; nowMs?: number; lang?: Lang } = {},
): string {
  const L = dashboardLabelsFor(opts.lang);
  const nowMs = opts.nowMs ?? Date.now();
  const hours = opts.hours ?? DEFAULT_TIMELINE_HOURS;
  const fanIns = records.filter((r) => r.mechanical_fan_in != null);

  // Sort key (seconds): lockAcquireEpoch, falling back to the carrier's ts. Shared by the list sort
  // AND the window-end anchor below so both read the SAME "latest" ordering (single source, no drift).
  const keySec = (r: WorkerOutcomeRecord): number => {
    const mfi = r.mechanical_fan_in!;
    return mfi.lockAcquireEpoch != null
      ? mfi.lockAcquireEpoch
      : r.ts != null
        ? Date.parse(r.ts) / 1000
        : NaN;
  };

  const rows = fanIns
    .map((r) => ({ r, key: keySec(r) }))
    .sort((a, b) => {
      const an = Number.isFinite(a.key) ? a.key : -Infinity;
      const bn = Number.isFinite(b.key) ? b.key : -Infinity;
      return bn - an;
    })
    .slice(0, 5)
    .map(({ r, key }, i) => {
      // gap-dashboard-fanin-timestamp-timeline-anchor 缺陷1: each row ALSO renders its acquire time
      // (relativeTime over the sort key, seconds → ms) — the same F-fix idiom testsCard uses.
      // renderFanInCell never carries a timestamp (it is a /task/<id> cell; that page has its own
      // time column), so the card adds the sub-row itself. Absent key → no sub-row (absent-field
      // contract, never a "—").
      const tsLine = Number.isFinite(key)
        ? html`<div style="color:var(--color-neutral-700)">${relativeTime(key * 1000)}</div>`
        : "";
      return html`<div style="${i > 0 ? "border-top:1px solid var(--color-divider);padding-top:6px;" : ""}display:flex;flex-direction:column;gap:2px;font-size:0.75rem;line-height:1.4">
        <a href="/task/${encodeURIComponent(r.task ?? "")}" title="${escapeHtml(r.task ?? "")}" style="color:var(--color-text);text-decoration:none;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(r.task ?? "?")}</a>
        <div style="color:var(--color-neutral-700)">${renderFanInCell(r.task ?? "", r, { showReason: false, layout: "inline" })}</div>
        ${tsLine}
      </div>`;
    });
  const list = rows.length > 0
    ? html`<div style="display:flex;flex-direction:column;gap:4px">${rows.join("")}</div>`
    : html`<p style="margin:0;font-size:0.8rem;opacity:0.8">${escapeHtml(L.noFanInRecords)}</p>`;

  const segments = fanIns.map((r) => {
    const mfi = r.mechanical_fan_in!;
    return {
      startMs: mfi.lockAcquireEpoch != null ? mfi.lockAcquireEpoch * 1000 : NaN,
      endMs: mfi.lockReleaseEpoch != null ? mfi.lockReleaseEpoch * 1000 : NaN,
      colorVar: fanInOutcomeColorToken(mfi.outcome),
    };
  });
  // gap-dashboard-fanin-timestamp-timeline-anchor 缺陷2 (H): window end = the latest fan-in's own end
  // (lockReleaseEpoch, falling back to the same record's lockAcquireEpoch), NOT the wall-clock now.
  // Same "latest" ordering as the list (keySec). No usable record → fall back to nowMs (never NaN).
  let windowEndMs: number | null = null;
  let latestKey = -Infinity;
  for (const r of fanIns) {
    const k = keySec(r);
    if (!Number.isFinite(k) || k <= latestKey) continue;
    latestKey = k;
    const mfi = r.mechanical_fan_in!;
    const endSec = mfi.lockReleaseEpoch ?? mfi.lockAcquireEpoch;
    if (endSec != null && Number.isFinite(endSec)) windowEndMs = endSec * 1000;
  }
  const bar = renderTimelineBarSvg(segments, hours, windowEndMs ?? nowMs, opts.lang);

  return html`<div id="fanin-card" style="background:var(--color-surface);padding:1rem;display:flex;flex-direction:column;gap:6px">
    <div style="font-size:0.7rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--color-neutral-700)">Fan-in</div>
    <p style="margin:0;font-size:0.8rem;opacity:0.8">${escapeHtml(fillLabel(L.recentFanIns, { n: rows.length }))}</p>
    ${bar}
    ${list}
  </div>`;
}

/**
 * Truncated reason summary for the dashboard's 「最近提交」 git card. Keeps the recognisable
 * 「读失败」 prefix (a fixed literal other subsystems treat as the unreadable-vs-empty discriminator)
 * and appends a bounded, HTML-escaped reason so the specific cause (e.g. a deleted worktree path)
 * is visible rather than collapsed to three characters. gap-git-history-lane-identity-and-row-layout-overlap.
 */
export function gitReadFailureSummary(reason: string | null | undefined, lang: Lang = DEFAULT_LANG): string {
  const L = dashboardLabelsFor(lang);
  const r = String(reason ?? "").replace(/\s+/g, " ").trim();
  const cap = r.length > 160 ? `${r.slice(0, 157)}…` : r;
  return cap ? fillLabel(L.gitReadFailedWithReason, { reason: escapeHtml(cap) }) : L.readFailed;
}
