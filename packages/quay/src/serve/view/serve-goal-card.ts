// serve-goal-card.ts — the dashboard goalCard + its AC-rollup predicate, extracted from
// serve-dashboard.ts as its own per-domain module
// (gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card).
//
// ⚠️ Sibling, not serve/view/cards/goal.ts — see serve-tests-card.ts's header for the directory-cycle
// reason (AC-916 guard is a DIRECTORY graph; a child dir would close a 2-dir SCC). One-way direction:
// this module never imports serve-dashboard.ts. `AC_ROLLUP_IN_DOMAIN_STATUSES` / `isAcRollupCounted`
// are still re-exported by serve-dashboard.ts for the /goal Goals-tab rollup (one 口径, two surfaces).

import type { GoalRecord } from "../../abi.ts";
import { DEFAULT_GOAL_CAP, DEFAULT_GOAL_STALE_MS } from "../../core/goal-policy.ts";
import { DEFAULT_LANG, escapeHtml, html, type Lang } from "./serve-render.ts";
import { dashboardLabelsFor, fillLabel } from "./serve-i18n.ts";

// ── goal card (G8 / AC-179 / gap-dashboard-goal-card-provider-backed) ────────────────────────────
// The dashboard goalCard — a self-contained render of the ACTIVE GOAL set: per-goal AC progress
// (AC 达成 x/y), the three-state staleness marker (fresh/stale/NOT-EVALUATED), and the I1′ summary
// (activeCount / cap). Goal DATA comes through the Provider ABI (`client.goalList()` — see
// handleDashboard), NEVER a direct goal-store import (AC3): the card derives everything it shows from
// the `GoalRecord[]` the provider returned, mirroring goal-store's own derived quantities
// (isGoalAchieved / checkStaleness) without touching the store.
//
// The two policy scalars (cap, staleMs) are NOT goal data — they are workspace policy from
// `.quay/config.yml`'s `goals:` section. ⛔ AC3 forbids importing the STORE here (goal data must
// come through the ABI), but it does not forbid sharing a LEAF: `core/goal-policy.ts` owns the
// duration grammar, the default pair and the config read, and BOTH this card and the store import
// it (gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard — the copy that used
// to live here was byte-identical to the store's and drifted as a "mirror" by construction).
// `readGoalPolicy` stays re-exported by serve-dashboard.ts, so the dashboard module's public surface
// is unchanged.

/** I3 staleness for ONE active GOAL, DERIVED from its ACs' `evidence.at` max — the SAME derivation
 *  goal-store.checkStaleness uses. Three named states, never a fresh/stale binary: zero ACs (or no
 *  evidence.at anywhere) ⇒ "NOT-EVALUATED" — judging an unevaluated goal "fresh" would record a
 *  never-measured object as healthy (hard rule 3b). */
function goalStaleness(goalId: string, goals: GoalRecord[], staleMs: number, nowMs: number): "fresh" | "stale" | "NOT-EVALUATED" {
  let lastProgressAt: number | undefined;
  for (const ac of goals) {
    if (String(ac.goal ?? "") !== goalId) continue;
    const ev = ac.evidence as { at?: unknown } | undefined;
    if (ev && typeof ev.at === "string") {
      const t = Date.parse(ev.at);
      if (!Number.isNaN(t) && (lastProgressAt === undefined || t > lastProgressAt)) lastProgressAt = t;
    }
  }
  if (lastProgressAt === undefined) return "NOT-EVALUATED";
  return nowMs - lastProgressAt > staleMs ? "stale" : "fresh";
}

/** gap-dashboard-goal-card-ac-denominator-includes-superseded-retired: which AC records still hang on
 *  their goal's accounting, i.e. belong in the 「AC 达成 x/y」 denominator.
 *
 *  Measured cost (2026-09-16): GOAL-020 carries 10 attached criteria, 3 of them `superseded` ⇒ the
 *  card read 「6/10」 and the reader concluded "4 ACs left" (10−6), when only AC-274 was genuinely
 *  open — the 3 superseded ones were already ruled done-with. The true reading is 「6/7」.
 *
 *  ⛔ NOT a `!== "superseded"` check. `retired` is equally real in this store (7 criterion records at
 *  the time of writing) with the SAME "已退场" semantics; excluding only the status that happened to
 *  trigger the report would leave the identical misreading on every goal carrying a retired AC.
 *
 *  ⛔ This deliberately REPLICATES an existing 口径 rather than inventing one. The canonical in-domain
 *  set is `plugin/scripts/goal-driver.ts` `inScopeAcsOf` = `{active, achieved, needs-human}`, and for
 *  good reasons this display surface must not diverge from:
 *   - `draft` is OUT. A draft AC is a written-down proposal awaiting a HUMAN activation (裁定 3:
 *     激活是人的动作) — it is not yet in force, so it is not outstanding work the goal is judged by.
 *     It is also the ordinary state of a goal's ACs right after birth (the store's own birth path is
 *     `file the AC(s) as draft → create GOAL as draft → flip the GOAL to active` — AC-FIRST since
 *     2026-09-17: the write face refuses a GOAL born into {draft, active} with zero ACs, the full
 *     scope of the invariant AC-217, so the AC that names a not-yet-existing GOAL is what makes the
 *     first write legal). Consequence, accepted
 *     and recorded here rather than left to be discovered: a goal whose ACs are all still draft
 *     renders 「0/0」, the same as a goal with no criteria — telling "3 proposals await a ruling" apart
 *     from "nothing here" is a separate concern with its own carrier (the /goal draft banner), not
 *     something to solve by re-defining the denominator.
 *   - `needs-human` is IN — 人 2026-09-09 裁定 2, precisely because a needs-human AC that is not
 *     counted becomes indistinguishable from a draft one ("既不挡 GOAL 达成、也不计缺口，等于白加一个
 *     状态").
 *  ⚠️ 口径分叉会重演「draft 三头不占」 — the driver's own comment's warning. The card's X/Y must agree
 *  with the mechanism's achievement judgment, otherwise a goal can read 「2/3」 on the dashboard while
 *  the loop already considers it achieved.
 *
 *  An unrecognised/absent status is OUT (positive membership, matching `inScopeAcsOf`'s own
 *  `status === "active" || ...` shape). ⚠️ That means a NEW status added to `GOAL_STATUSES` would
 *  silently default to out-of-domain — the same shape this task exists to fix. The guard is the
 *  exhaustiveness test in `gap-dashboard-goal-card-ac-denominator-includes-superseded-retired.test.mjs`:
 *  every ABI status must be classified explicitly, so adding a 7th forces a decision here. */
export const AC_ROLLUP_IN_DOMAIN_STATUSES: ReadonlySet<string> = new Set(["active", "achieved", "needs-human"]);

/** Is this record in its goal's AC-达成 accounting (⇒ belongs in the denominator)?
 *  The single source for the rule: the dashboard goal card AND the /goal Goals-tab rollup column both
 *  call it, so the two surfaces cannot drift into different 口径. */
export function isAcRollupCounted(status: unknown): boolean {
  return AC_ROLLUP_IN_DOMAIN_STATUSES.has(typeof status === "string" ? status : "");
}

/** The dashboard goalCard. Pure render over the already-read `goals` array (GOAL + AC records as
 *  returned by `client.goalList()`); `cap`/`staleMs`/`nowMs` are injectable for deterministic tests.
 *  Renders an explicit empty state when there are no ACTIVE goals (AC4: the card shows 空态 rather
 *  than disappearing when a goal-less provider degrades goalList to []). */
export function renderGoalCard(
  goals: GoalRecord[],
  opts: { cap?: number; staleMs?: number; nowMs?: number; lang?: Lang } = {},
): string {
  const L = dashboardLabelsFor(opts.lang);
  const nowMs = opts.nowMs ?? Date.now();
  const cap = opts.cap ?? DEFAULT_GOAL_CAP;
  const staleMs = opts.staleMs ?? DEFAULT_GOAL_STALE_MS;
  const activeGoals = goals.filter((g) => g.kind === "goal" && g.status === "active");
  const activeCount = activeGoals.length;

  // gap-dashboard-status-tag-badges: the three-state marker was bare inline color text
  // (color:var(--color-*);font-weight:700) with no background/border, so it blended into the body
  // copy on scan. The existing .tag soft-badge components (never consumed before) give it a
  // background + padding. The per-state colors are the SAME calibrated tokens the inline style used
  // (gap-webui-a11y-focus-ring-and-token-contrast-unvalidated: fresh → positive-700, stale →
  // accent-800, NOT-EVALUATED → neutral-700 at 5.83:1) — now carried by .tag-positive/.tag-accent/
  // .tag-neutral rather than inline.
  const stalenessClass = (s: "fresh" | "stale" | "NOT-EVALUATED"): string =>
    s === "fresh" ? "tag-positive" : s === "stale" ? "tag-accent" : "tag-neutral";

  const rows = activeGoals.map((g) => {
    const gid = String(g.id);
    // Denominator = the goal's ACs that are still IN its accounting, via `isAcRollupCounted`
    // (`{active, achieved, needs-human}` — the same in-domain 口径 goal-driver's `inScopeAcsOf` uses;
    // see the predicate's doc for the measured GOAL-020 「6/10」 misreading and for why `draft`
    // `superseded`/`retired` are out). Both the plain text AND the bar percentage below read this ONE
    // value, so the 口径 cannot split between them.
    const acs = goals.filter((r) => String(r.goal ?? "") === gid && isAcRollupCounted(r.status));
    const achieved = acs.filter((r) => r.status === "achieved").length;
    const state = goalStaleness(gid, goals, staleMs, nowMs);
    // gap-dashboard-goal-card-ac-progress-bar: 「AC 达成 x/y」旁加一条 mini 进度条——复用
    // renderTaskCard bar() 的 `width:{pct}%` 分段条手法，不引入新组件/新依赖。acs.length === 0
    // 时不渲染进度条（只保留纯文本），避免除零产生 NaN/Infinity 宽度；纯文本读者/无障碍场景仍可读。
    // 填充色复用既有 token --color-positive-700（同 staleness 的 fresh 态），不引入新十六进制色值。
    const acBar = acs.length > 0
      ? html`<div style="height:4px;width:100%;background:var(--color-neutral-200);border-radius:999px;overflow:hidden;margin-top:3px"><div style="width:${((achieved / acs.length) * 100).toFixed(1)}%;height:100%;background:var(--color-positive-700)"></div></div>`
      : "";
    return html`<div style="display:flex;flex-direction:column;gap:2px;font-size:0.78rem;line-height:1.4">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:0.5rem;flex-wrap:wrap">
        <a href="/goal/${encodeURIComponent(gid)}" style="color:var(--color-text);text-decoration:none;flex:none">${escapeHtml(gid)}</a>
        <span class="tag ${stalenessClass(state)}" style="flex:none">${escapeHtml(state)}</span>
      </div>
      <div style="color:var(--color-text);font-size:0.75rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(String(g.title ?? ""))}</div>
      <div style="color:var(--color-neutral-700)">${escapeHtml(fillLabel(L.acAchieved, { achieved, total: acs.length }))}${acBar}</div>
    </div>`;
  }).join("");

  const emptyState = activeGoals.length === 0
    ? html`<p style="margin:0;font-size:0.8rem;opacity:0.8">${escapeHtml(L.noActiveGoal)}</p>`
    : "";

  return html`<div id="goal-card" style="background:var(--color-surface);padding:1rem;display:flex;flex-direction:column;gap:6px">
    <div style="font-size:0.7rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--color-neutral-700)">${escapeHtml(L.stageGoals)}</div>
    <div style="font-weight:800">active ${activeCount} / cap ${cap}</div>
    ${emptyState}
    ${rows}
    <a href="/goal" style="font-size:0.8rem;color:var(--color-accent);text-decoration:none;margin-top:auto">${escapeHtml(L.viewGoals)}</a>
  </div>`;
}
