// serve-mgr-card.ts — the dashboard mgrCard (per-driver-kind alive status), extracted from
// serve-dashboard.ts as its own per-domain module
// (gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card).
//
// ⚠️ Sibling, not serve/view/cards/mgr.ts — see serve-tests-card.ts's header for the directory-cycle
// reason (AC-916 guard is a DIRECTORY graph; a child dir would close a 2-dir SCC). One-way direction:
// this module never imports serve-dashboard.ts.

import type { DriverKindReading, ManagerResult } from "../../observation.ts";
import { DEFAULT_LANG, escapeHtml, html, relativeTime, type Lang } from "./serve-render.ts";
import { dashboardLabelsFor, fillLabel } from "./serve-i18n.ts";

/** The dashboard mgrCard — a self-contained render of every resident driver kind's alive status
 *  (id="mgr-card"). gap-dashboard-driver-status-card: the retired Manager/Outer/Inner probe is no
 *  longer read here; the card renders all KNOWN_KINDS driver alive status + last-record relative
 *  time from the in-process driver-status reading (readDriverStatus in observation.ts — the kind list
 *  arrives INSIDE the reading array, so this card never needs to know the kind list itself). When a
 *  pid file is absent the row reads 「未运行」 — never a bare undefined/NaN/empty (CLAUDE.md 硬规则
 *  3b/4b). A retired kind (outer) renders 「未运行」 rather than being silently omitted — honest
 *  absence, not a hidden hole (AC7). When the whole reading is absent/empty (dashboard error
 *  fallback / product install without the driver kernel), the card reads 「Driver 状态未接入」 — the
 *  honest empty state, not a fabricated per-kind row. */
export function renderMgrCard(mgr: ManagerResult, lang: Lang = DEFAULT_LANG): string {
  const L = dashboardLabelsFor(lang);
  const rows = mgr.drivers ?? [];
  return html`<div id="mgr-card" style="background:var(--color-surface);padding:1rem;display:flex;flex-direction:column;gap:6px">
    <div style="font-size:0.7rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--color-neutral-700)">Driver</div>
    ${rows.length > 0 ? rows.map((d) => renderDriverStatusRow(d, lang)).join("") : html`<div style="margin:0;font-size:0.8rem;line-height:1.5">${escapeHtml(L.driverStatusNotWired)}</div>`}
    <a href="/manager" style="font-size:0.8rem;color:var(--color-accent);text-decoration:none;margin-top:auto">${escapeHtml(L.viewManager)}</a>
  </div>`;
}

/** Render one driver kind's alive-status row: `<kind>: <运行中|未运行> · 末条记录 <relativeTime>`.
 *  A dead reading renders 「未运行」, never `undefined`/`NaN`/empty (absent-field contract, hard rules
 *  3b/4b). */
function renderDriverStatusRow(d: Pick<DriverKindReading, "kind" | "running" | "lastTs">, lang: Lang = DEFAULT_LANG): string {
  const L = dashboardLabelsFor(lang);
  const aliveText = d.running === true ? L.running : L.driverNotRunning;
  const lastMs = d.lastTs ? Date.parse(d.lastTs) : Number.NaN;
  const lastText = Number.isFinite(lastMs) ? relativeTime(lastMs) : "—";
  return html`<div style="margin:0;font-size:0.8rem;line-height:1.5"><b>${escapeHtml(d.kind)}</b>: ${escapeHtml(aliveText)} · ${escapeHtml(fillLabel(L.driverLastRecord, { time: lastText }))}</div>`;
}
