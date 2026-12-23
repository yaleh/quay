// serve-task-card.ts — the dashboard taskCard (task-ledger summary), extracted from serve-dashboard.ts
// as its own per-domain module
// (gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card).
//
// ⚠️ Sibling, not serve/view/cards/task.ts — see serve-tests-card.ts's header for the directory-cycle
// reason (AC-916 guard is a DIRECTORY graph; a child dir would close a 2-dir SCC). One-way direction:
// this module never imports serve-dashboard.ts.

import { TASK_STATUS } from "../../abi.ts";
import type { TaskSummary } from "../store/snapshot-store.ts";
import { DEFAULT_LANG, escapeHtml, html, relativeTime, type Lang } from "./serve-render.ts";
import { dashboardLabelsFor, fillLabel } from "./serve-i18n.ts";

/** The dashboard taskCard — a self-contained render of the task-ledger summary (id="task-card"):
 *  status-count bar + per-status mini lists for the three NON-terminal states (ready/todo/needs-human);
 *  done/superseded stay pure counts. Extracted so the auto-refresh endpoint can re-render it.
 *
 *  gap-dashboard-taskcard-multistatus-minitable: the taskCard's single mixed "最近更新（非 done）" list
 *  could not answer "what is currently needs-human?" without a full /tasks?status=… round-trip (48h
 *  access log: 78 cross-status /tasks hits in one hour). Replace it with per-status mini lists for the
 *  three NON-terminal states; N=3, updatedAt descending, still /task/<id> links — grouped in-memory from
 *  the already-fetched task-summary array (no new provider read, no new network round-trip).
 *
 *  gap-dashboard-visual-review-batch-fixes AC3: the per-status group heading is a background pill with
 *  font-weight 700, while each row's task id is font-weight 500 (accent colour dropped) — so the grouping
 *  dimension (which used to be the weakest line) reads stronger than the id. */
export function renderTaskCard(
  tasks: TaskSummary[],
  lang: Lang = DEFAULT_LANG,
): string {
  const L = dashboardLabelsFor(lang);
  const counts = new Map<string, number>();
  for (const t of tasks) {
    const s = typeof t.status === "string" ? t.status : "unknown";
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  const statuses = [TASK_STATUS.DONE, TASK_STATUS.READY, TASK_STATUS.TODO, TASK_STATUS.NEEDS_HUMAN, TASK_STATUS.SUPERSEDED];
  const total = tasks.length;
  const bar = (s: string): string => {
    const c = counts.get(s) ?? 0;
    const pct = total > 0 ? (c / total) * 100 : 0;
    return html`<div style="width:${pct.toFixed(1)}%;background:${s === TASK_STATUS.DONE ? "var(--color-text)" : s === TASK_STATUS.NEEDS_HUMAN ? "var(--color-accent)" : "var(--color-neutral-400)"}" title="${escapeHtml(s)} ${c}"></div>`;
  };
  // 人裁定 2026-09-14：3 → 10。三个非终态（ready/todo/needs-human）各自的「最近更新」预览列表原先
  // 截断在 3 条，对小任务量项目（三态合计常年在个位数）经常静默截断本该完整可见的任务。
  // 范围明确限定为这一个常量：不引入自适应阈值、不新增「+N 更多」提示——`renderLiveCard` 的
  // `live.inFlight.slice(0, 3)` 已有该溢出徽标（gap-dashboard-livecard-minilist-overflow-indicator），
  // 这处不一致是真的、已记录在案，留待以后单独立案，不在本任务内顺带处理。
  const MINI_LIST_N = 10;
  const miniStatuses: readonly string[] = [TASK_STATUS.READY, TASK_STATUS.TODO, TASK_STATUS.NEEDS_HUMAN];
  const miniList = (s: string): string => {
    const rows = tasks
      .filter((t) => t.status === s && typeof (t as { updatedAt?: unknown }).updatedAt === "number")
      .sort((a, b) => ((b as { updatedAt?: unknown }).updatedAt as number) - ((a as { updatedAt?: unknown }).updatedAt as number))
      .slice(0, MINI_LIST_N);
    if (rows.length === 0) return "";
    return html`<div style="border-top:1px solid var(--color-divider);margin-top:2px;padding-top:8px;display:flex;flex-direction:column;gap:6px">
      <div style="align-self:flex-start;font-size:0.7rem;font-weight:700;color:var(--color-text);background:var(--color-neutral-200);padding:2px 8px;border-radius:999px">${escapeHtml(fillLabel(L.miniListHeader, { status: s, n: MINI_LIST_N }))}</div>
      ${rows.map((t, i) => {
        const sep = i > 0 ? "border-top:1px solid var(--color-divider);padding-top:6px;" : "";
        const updatedAt = (t as { updatedAt?: unknown }).updatedAt as number;
        return html`<div style="${sep}display:flex;flex-direction:column;gap:2px">
        <a href="/task/${encodeURIComponent(String(t.id))}" style="color:var(--color-neutral-700);text-decoration:none;font-size:0.75rem;font-weight:500">${escapeHtml(String(t.id))}</a>
        <div style="color:var(--color-text);font-size:0.75rem">${escapeHtml(String(t.title ?? ""))}</div>
        <div style="color:var(--color-neutral-700);font-size:0.7rem">${relativeTime(updatedAt)}</div>
      </div>`;
      }).join("")}
    </div>`;
  };

  return html`<div id="task-card" style="background:var(--color-surface);padding:1rem;display:flex;flex-direction:column;gap:6px">
    <div style="font-size:0.7rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--color-neutral-700)">${escapeHtml(L.taskLedger)}</div>
    <div style="display:flex;height:14px;width:100%;overflow:hidden">${statuses.map(bar).join("")}</div>
    <div style="display:flex;gap:0.75rem;font-size:0.75rem;flex-wrap:wrap;color:var(--color-neutral-700)">
      ${statuses.map((s) => html`<span><b>${counts.get(s) ?? 0}</b> ${escapeHtml(s)}</span>`).join("")}
    </div>
    ${miniStatuses.map(miniList).join("")}
    <a href="/tasks" style="font-size:0.8rem;color:var(--color-accent);text-decoration:none;margin-top:auto">${escapeHtml(L.viewTaskList)}</a>
  </div>`;
}
