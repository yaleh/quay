// serve-sys-card.ts — the dashboard sysCard + its sparkline renderer, extracted from
// serve-dashboard.ts as its own per-domain module
// (gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card).
//
// ⚠️ Sibling, not serve/view/cards/sys.ts — see serve-tests-card.ts's header for the directory-cycle
// reason (AC-916 guard is a DIRECTORY graph; a child dir would close a 2-dir SCC). One-way direction:
// this module never imports serve-dashboard.ts. `sparklineSvg` is still re-exported by
// serve-dashboard.ts, and its source is still Function#toString()-serialized into the refresh script
// (the documented HH:MM exception — now anchored to THIS file).

import type { SystemResult } from "../../observation.ts";
import { DEFAULT_LANG, escapeHtml, html, type Lang } from "./serve-render.ts";
import { dashboardLabelsFor } from "./serve-i18n.ts";

/** Pure, self-contained renderer for the `#sys-sparkline` SVG inner markup — legend (two colour
 *  swatches + names) + two polylines (cpu_stall / loadavg) + min/max/latest value labels + an optional
 *  loadavg threshold reference line + earliest/latest sample-time (hh:mm) labels.
 *  gap-dashboard-syscard-sparkline-legend-labels: Tufte's sparkline minimum is "pair with the most
 *  recent value, endpoints (min/max) marked" — the prior render was a bare min-max stretch with no
 *  numbers at all, which is why the card read as 「很难观察」.
 *
 *  ⚠️ This function's source is serialized via `Function.prototype.toString()` into the client-side
 *  inline script (see renderDashboardCardRefreshScript). KEEP IT UNTYPED AND SELF-CONTAINED: no
 *  TypeScript type annotations (strip-types would blank them into whitespace) and no closure over
 *  module-level helpers (the browser has none) — pad2/escapeHtml/etc. must NOT be referenced here.
 *  It returns only SVG markup whose text content is hard-coded literals or `String(number)` output,
 *  so no HTML escaping is required. */
export function sparklineSvg(history, loadThreshold, thresholdLabel) {
  var W = 300, H = 120, P = 4;
  var plotTop = 24, plotBottom = 100;

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function hhmm(ms) {
    var d = new Date(ms);
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }
  function num(v) { return String(v); }
  function finite(v) { return typeof v === "number" && isFinite(v); }
  function xAt(i, n) { return P + (i / (n - 1)) * (W - 2 * P); }
  function yAt(v, min, max) { return plotBottom - ((v - min) / (max - min)) * (plotBottom - plotTop); }

  // Per-series min/max over the FINITE values only (a null probe draws nothing, never a fake 0).
  function stats(vals) {
    var min = Infinity, max = -Infinity, minIdx = -1, maxIdx = -1, latestIdx = -1, j, v;
    for (j = 0; j < vals.length; j++) {
      v = vals[j];
      if (!finite(v)) continue;
      latestIdx = j;
      if (v < min) { min = v; minIdx = j; }
      if (v > max) { max = v; maxIdx = j; }
    }
    if (!isFinite(min)) return null;
    return { min: min, max: max, minIdx: minIdx, maxIdx: maxIdx, latestIdx: latestIdx };
  }
  function polyline(vals, scaleMin, scaleMax) {
    var pts = [], j, v;
    for (j = 0; j < vals.length; j++) {
      v = vals[j];
      if (!finite(v)) continue;
      pts.push(xAt(j, vals.length).toFixed(1) + "," + yAt(v, scaleMin, scaleMax).toFixed(1));
    }
    return pts.join(" ");
  }
  function seriesMarkup(vals, s, scaleMin, scaleMax, color, labelOffset) {
    var m = [];
    var lx = xAt(s.latestIdx, vals.length);
    var ly = yAt(vals[s.latestIdx], scaleMin, scaleMax);
    var minx = xAt(s.minIdx, vals.length), miny = yAt(s.min, scaleMin, scaleMax);
    var maxx = xAt(s.maxIdx, vals.length), maxy = yAt(s.max, scaleMin, scaleMax);
    m.push('<polyline class="load-svg-line" style="stroke:var(' + color + ')" points="' + polyline(vals, scaleMin, scaleMax) + '"></polyline>');
    // latest value — the right-end circle + value text Tufte requires.
    m.push('<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="2.5" fill="var(' + color + ')"></circle>');
    m.push('<text x="' + (lx - 5).toFixed(1) + '" y="' + (ly - 5 + labelOffset).toFixed(1) + '" font-size="8" fill="var(--color-neutral-600)" text-anchor="end">' + num(vals[s.latestIdx]) + '</text>');
    // min/max marks — the endpoints/extremes Tufte calls out.
    m.push('<circle cx="' + minx.toFixed(1) + '" cy="' + miny.toFixed(1) + '" r="1.5" fill="var(' + color + ')"></circle>');
    m.push('<text x="' + minx.toFixed(1) + '" y="' + (miny - 5 + labelOffset).toFixed(1) + '" font-size="8" fill="var(--color-neutral-600)" text-anchor="middle">' + num(s.min) + '</text>');
    m.push('<circle cx="' + maxx.toFixed(1) + '" cy="' + maxy.toFixed(1) + '" r="1.5" fill="var(' + color + ')"></circle>');
    m.push('<text x="' + maxx.toFixed(1) + '" y="' + (maxy - 5 + labelOffset).toFixed(1) + '" font-size="8" fill="var(--color-neutral-600)" text-anchor="middle">' + num(s.max) + '</text>');
    return m.join("");
  }

  // Legend — static, rendered even before the first poll so the two series are identifiable at once.
  // Colors reuse the SAME tokens the two polylines already use (cpu_stall = .load-svg-line default
  // --color-accent-600, loadavg = --color-positive-700), not a new palette.
  var out = [];
  out.push('<rect x="' + P + '" y="7" width="12" height="3" fill="var(--color-accent-600)"></rect>');
  out.push('<text x="' + (P + 17) + '" y="13" font-size="9" fill="var(--color-neutral-700)">cpu_stall</text>');
  out.push('<rect x="' + (P + 82) + '" y="7" width="12" height="3" fill="var(--color-positive-700)"></rect>');
  out.push('<text x="' + (P + 99) + '" y="13" font-size="9" fill="var(--color-neutral-700)">loadavg</text>');

  if (history.length >= 2) {
    var cpus = [], loads = [], i;
    for (i = 0; i < history.length; i++) {
      cpus.push(history[i].cpu);
      loads.push(history[i].load);
    }
    var cpu = stats(cpus);
    var load = stats(loads);

    if (cpu) {
      var cpuMin = cpu.min, cpuMax = cpu.max;
      if (cpuMax === cpuMin) cpuMax = cpuMin + 1;
      out.push(seriesMarkup(cpus, cpu, cpuMin, cpuMax, "--color-accent-600", 0));
    }
    if (load) {
      // Loadavg keeps its own pure min-max scale — the trend must stay readable even when the overload
      // threshold (nproc × loadOverFactor, e.g. 32) sits far above the observed loadavg (e.g. ~3).
      var loadMin = load.min, loadMax = load.max;
      if (loadMax === loadMin) loadMax = loadMin + 1;
      out.push(seriesMarkup(loads, load, loadMin, loadMax, "--color-positive-700", 10));
      // Threshold reference line (loadavg only) — drawn only when loadThreshold is present AND load
      // data exists (a null threshold draws nothing, never a fabricated default). Clamped to the plot
      // so a threshold far outside the observed range shows as an edge line rather than crushing the
      // data into a sliver.
      if (finite(loadThreshold)) {
        var ty = yAt(loadThreshold, loadMin, loadMax);
        var lineY = Math.min(plotBottom, Math.max(plotTop, ty));
        var labelY = lineY - 3;
        if (labelY < plotTop + 8) labelY = lineY + 9;
        out.push('<line class="spark-threshold" x1="' + P + '" x2="' + (W - P) + '" y1="' + lineY.toFixed(1) + '" y2="' + lineY.toFixed(1) + '" stroke="var(--color-neutral-400)" stroke-dasharray="3 3"></line>');
        // gap-webui-dashboard-body-copy-en-zh: the threshold word comes in as a PARAMETER, not from
        // a module-level dictionary — this function's source is serialized into the client script
        // (Function#toString) and the browser has no dictionary to look one up in. The caller passes
        // an already-resolved template carrying `{value}`; an absent one degrades to the bare number
        // (never to an English word chosen on the client's behalf).
        var thrTpl = (thresholdLabel == null) ? "{value}" : String(thresholdLabel);
        out.push('<text x="' + (W - P) + '" y="' + labelY.toFixed(1) + '" font-size="8" fill="var(--color-neutral-500)" text-anchor="end">' + thrTpl.replace("{value}", num(loadThreshold)) + '</text>');
      }
    }

    // Earliest/latest sample time (hh:mm) — history now records ts (sysRaw.ts, the server epoch-ms).
    var firstTs = null, lastTs = null;
    for (i = 0; i < history.length; i++) {
      if (finite(history[i].ts)) { if (firstTs === null) firstTs = history[i].ts; lastTs = history[i].ts; }
    }
    if (firstTs !== null && lastTs !== null) {
      out.push('<text x="' + P + '" y="' + (H - 6) + '" font-size="8" fill="var(--color-neutral-500)">' + hhmm(firstTs) + '</text>');
      out.push('<text x="' + (W - P) + '" y="' + (H - 6) + '" font-size="8" fill="var(--color-neutral-500)" text-anchor="end">' + hhmm(lastTs) + '</text>');
    }
  }

  return out.join("");
}

/** The dashboard sysCard — a self-contained render of the system-resource snapshot, extracted so the
 *  auto-refresh JSON endpoint can re-render it (id="sys-card") without the rest of the dashboard.
 *  Carries a `#sys-sparkline` SVG pre-populated with the legend (sparklineSvg([])); the client-side
 *  poll then fills the history lines + labels in-memory (gap-dashboard-visual-review-batch-fixes AC6 —
 *  the SERVER persists nothing). */
export function renderSysCard(sys: SystemResult, lang: Lang = DEFAULT_LANG): string {
  const L = dashboardLabelsFor(lang);
  const sysGo = sys.resourceGate.status === "ok" && sys.processBudget.status === "ok" &&
    sys.resourceGate.verdict === "GO" && sys.processBudget.verdict === "GO";
  return html`<div id="sys-card" style="background:var(--color-surface);padding:1rem;display:flex;flex-direction:column;gap:6px">
    <div style="font-size:0.7rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--color-neutral-700)">${escapeHtml(L.sysResources)}</div>
    <p style="margin:0;font-size:0.8rem;line-height:1.5">cpu_stall ${sys.resourceGate.cpuStallAvg10 != null ? escapeHtml(String(sys.resourceGate.cpuStallAvg10)) : "—"} · loadavg ${sys.resourceGate.loadAvg != null ? escapeHtml(String(sys.resourceGate.loadAvg)) : "—"}</p>
    <div style="font-weight:800;color:${sysGo ? "var(--color-positive-700)" : "var(--color-accent-800)"}">⇒ ${sysGo ? "GO" : sys.resourceGate.status === "ok" ? "WAIT" : escapeHtml(L.notWired)}</div>
    <svg id="sys-sparkline" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120" role="img" aria-label="${escapeHtml(L.sysSparklineAria)}" style="width:100%;height:120px;margin-top:4px">${sparklineSvg([], sys.resourceGate.loadThreshold, L.sparkThreshold)}</svg>
    <a href="/system" style="font-size:0.8rem;color:var(--color-accent);text-decoration:none;margin-top:auto">${escapeHtml(L.viewSystem)}</a>
  </div>`;
}
