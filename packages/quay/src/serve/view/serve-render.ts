// serve-render.ts — page chrome and small utilities for quay serve: site nav, language switch,
// identity card, buildHref/pagination, and the shared table shell.
// Split from serve-handlers.ts (gap-serve-handlers-split-by-concern). The HTML/markdown
// primitives live in ./markdown.ts and the CSS theme entries in ./styles.ts (extracted by
// gap-routine-architecture-analysis-god-package-serve-view-render-mixed-concerns-131); both are
// re-exported below, so every page keeps its single `../view/serve-render.ts` import.
//
// IMPORTANT: This file MUST NOT import from ./serve.ts (would create circular import).

import { readFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolvePluginRoot } from "../../core/plugin-root.ts";
import type { ProviderClient } from "../../provider-client.ts";
import { DEFAULT_LANG, LANGS, type Lang } from "./serve-lang.ts";
import { SERVE_BINDING_FALLBACK } from "./serve-binding.ts";
// AC-289: the label dictionary is imported for the render functions here and re-exported for pages,
// for the SAME reason `htmlLangTag` is (above) — a page's consumption stays one line against the
// module it already imports from, and no page ever re-reads the dictionary.
import {
  navLabelsFor,
  navLabel,
  pageNameFor,
  chromeLabel,
  dashboardLabelsFor,
  LANG_NAMES,
  LANG_SWITCHER_GROUP,
  LANG_SWITCH_ARIA,
  type NavKey,
} from "./serve-i18n.ts";

// gap-ac288-webui-lang-switch-mechanism: pages consume the language mechanism from ONE import —
// `htmlLangTag` (the `<html lang="…">` opening tag) is re-exported here so a page's consumption is
// a single line (`${htmlLangTag(lang)}<head>`) against a module it already imports from, never a
// second parse of `?lang=` / the cookie. The resolver itself lives in serve-lang.ts; the dispatcher
// is its only caller. AC-289's label dictionary (serve-i18n.ts) rides the same seam.
export { htmlLangTag, DEFAULT_LANG, type Lang, type LangSource, type LangResolution } from "./serve-lang.ts";
export { navLabel, navLabelsFor, pageNameFor, NAV_KEYS, NAV_LABELS, type NavKey } from "./serve-i18n.ts";

// ⚠️ The two live-state discriminator texts (`LIVE_STATE_RUNNING_UNWIRED_LABEL` /
// `LIVE_STATE_NOT_RUNNING_LABEL`, "在跑但未接遥测" / "未在运行") used to live HERE. They are DELETED
// (gap-webui-live-body-copy-en-zh, 2026-09-18): a page-specific Chinese string in a module EVERY page
// imports was exactly the drift the body-copy series removes, and /live — the single consumer this
// module's own comment named — now resolves the words through serve-i18n.ts ROW 19
// (`liveStateRunningUnwired` / `liveStateNotRunning`), whose zh column is byte-equal to the two
// literals that stood here. ⛔ Reintroducing a page's copy as a shared constant is the regression;
// the dictionary is where a page's words belong.


// ── Extracted siblings, re-exported on the same seam ────────────────────────
// The HTML primitives (html / escapeHtml) and the markdown renderer live in ./markdown.ts; the
// four CSS theme entries live in ./styles.ts. Re-exported here for the SAME reason `htmlLangTag`
// and the label dictionary are (above): a page's consumption stays one line against the module it
// already imports from. Direction is ONE-WAY (serve-render → siblings); a sibling importing back
// from here would be a value cycle.
import { html, escapeHtml } from "./markdown.ts";
export { html, escapeHtml, renderMarkdown, inlineMarkdown, linkifyEntities, type RenderMarkdownOpts } from "./markdown.ts";
export { pageStyles, modernistStyles, detailStyles, shellStyles } from "./styles.ts";

// gap-webui-list-table-no-overflow-container: the shared data-table shell. Wrap a (possibly wide)
// list-page table element in a `.table-wrap` scroll container so it scrolls INSIDE its container
// instead of widening the page — the one shell every data-dense list page routes through, so a wide
// table is handled by a single mechanism rather than per-page width tuning. `inner` is the
// already-built table markup; pass the page's own table HTML through verbatim.
export function tableWrap(inner: string): string {
  return `<div class="table-wrap">${inner}</div>`;
}

// QX-028 (experiment 4, iteration 7) first defined the heading-stripped search
// index here; QX-041 (SH-003) added the inFence carve-out to THIS copy only —
// the drift sh-005 chased afterwards. The ONE definition is now the shared
// product-layer leaf ./search-index.ts (Core, not this renderer): the helper is
// not rendering logic and three other surfaces need it. Re-exported here so
// serve-task.ts and serve-handlers.ts's `export *` keep their import path.
export { stripHeadings } from "../../search-index.ts";

// QX-018 (experiment 4, iteration 4): relative-time helper for updatedAt display.
// Given a millisecond timestamp, returns a human-readable "X ago" string.
// Used on both the list page (updated column) and detail page (last updated meta).
// gap-routine-semantic-dedup-scan-relative-time-mirror: this and cli/flags.ts's
// relativeTimeCli were byte-identical bodies under two names; the ONE definition is
// now the shared product-layer leaf ./relative-time.ts (not rendering logic — the CLI
// needs it too). Re-exported here so serve-task.ts, serve-dashboard.ts, serve-live.ts,
// serve-goal.ts, serve-needs-human.ts and serve.ts keep their import path unchanged.
export { relativeTime } from "../../relative-time.ts";

// M26-adversarial-eval finding ADV-003: shared open-redirect guard for
// ?from= redirect targets, replacing the two previously-DIVERGING inline
// checks (GET /task/<id>'s backHref had startsWith("/") &&
// !startsWith("//"); the web action-buttons POST route's baseRedirect had
// only startsWith("/"), a real bypass closed by ADV-003 above — that POST
// route was later REMOVED wholesale by
// gap-web-action-buttons-unused-route-and-open-redirect-delete, so only the
// GET route's backHref uses this helper today). Also closes two further real
// bypasses the audit found neither inline check caught: a
// backslash immediately after the leading slash (e.g. "/\evil.com") and a
// literal-tab/control-char immediately after the leading slash (e.g.
// "/\t/evil.com") -- both are accepted by a naive startsWith("/") &&
// !startsWith("//") check, but the WHATWG URL spec (which real browsers
// implement) normalizes a leading backslash to a forward slash and treats
// a leading control character as insignificant whitespace BEFORE resolving
// the URL, so a browser actually navigates "/\evil.com" or "/\t/evil.com"
// to the external origin http://evil.com/ despite the string itself
// starting with a single "/" -- confirmed by direct WHATWG URL resolution
// (`new URL(v, base).host !== base.host`) during this audit. This helper
// rejects any candidate whose second character (after the leading "/") is
// "/", "\", or a C0 control character (which covers both confirmed bypass
// shapes and the general class they belong to), in addition to the
// original external-scheme and protocol-relative checks.
export function isSafeRelativeRedirect(v: string | null): boolean {
  if (!v || typeof v !== "string") return false;
  if (!v.startsWith("/")) return false;
  const second = v.charCodeAt(1);
  if (Number.isNaN(second)) return true; // v === "/" exactly
  if (second === 0x2f /* / */ || second === 0x5c /* \ */) return false;
  if (second <= 0x1f || second === 0x7f) return false; // C0 control chars incl. \t, \0
  return true;
}

// ── Utility functions (moved/extracted from startServer closures) ─────────────

// CB-006/CB-022 (M08-merge-recover): pagination constants moved here so
// serve-handlers.ts can use them in buildHref without circular import.
export const DEFAULT_PAGE_SIZE = 20;

// Build query param helper: merges prefix, status, sort, label, page, and q params.
// Previously a closure inside the GET / handler that closed over PAGE_SIZE and
// DEFAULT_PAGE_SIZE; now module-level with explicit pageSizeOverride and
// defaultPageSize args. The list route it builds links for lives at /tasks
// (gap-webui-root-should-show-dashboard: `/` is the dashboard landing page).
export function buildHref(
  status: string | null,
  sort: string | null,
  label: string | string[] | null,
  pg: number | null,
  prefix: string | null,
  q: string | null,
  pageSizeOverride: number,
  defaultPageSize: number,
): string {
  const params = new URLSearchParams();
  if (prefix) params.set("prefix", prefix);
  if (status) params.set("status", status);
  const labels = ([] as string[]).concat(label as string[]).filter(Boolean);
  for (const l of labels) params.append("label", l);
  if (sort) params.set("sort", sort);
  if (q) params.set("q", q);
  if (pg && pg > 1) params.set("page", String(pg));
  if (pageSizeOverride !== defaultPageSize) params.set("pageSize", String(pageSizeOverride));
  const qs = params.toString();
  // gap-webui-root-should-show-dashboard: `/` is now the dashboard landing page, so the task-list
  // route (and every filter/sort/page link built here) lives at `/tasks`.
  return qs ? `/tasks?${qs}` : "/tasks";
}

// ── Route handlers ────────────────────────────────────────────────────────────

export type Manifest = Awaited<ReturnType<ProviderClient["manifest"]>>;

// gap-serve-task-list-dies-on-one-malformed-task: a task is "missing-id" when
// the provider surfaced no usable id (id absent or not a non-empty string) OR
// explicitly marked it malformed. quay-native falls back to the filename for
// the id and sets extra.malformed=["missing-id"] — fallback is NOT a fix, and
// the list page must surface it VISIBLY rather than crash (a single malformed
// task must never 500 the whole board — 3/588 = 0.5% malformed data took down
// 100% of the only graphical UI) and rather than silently dropping it (a
// silent drop would make "3 bad tasks" indistinguishable from "585 good tasks").
export function isMissingIdTask(t: { id?: unknown; title?: unknown; extra?: Record<string, unknown> }): boolean {
  return typeof t.id !== "string" || t.id.length === 0 ||
    (Array.isArray(t.extra?.malformed) && (t.extra!.malformed as string[]).includes("missing-id"));
}
// ── AC95: the six new design views (dashboard · system · manager · tests · sessions · architecture) ──
// Data access is quarantined in observation.ts; these handlers only render what it returns. Each
// handler is wrapped defensively so ANY unexpected throw degrades to a 200 page with an error note
// (never a 500), and every data source renders its own 未接入/无数据/读失败 state (AC3 — never blank/0).

// AC-289: this table carries nav KEYS only — the 15 view labels live in serve-i18n.ts's
// `NAV_LABELS`, which is their single source. A literal label here would be a SECOND copy that the
// zh dictionary could not reach: exactly the shape that left the nav English under `lang=zh`.
// The `labelKey` field names the GROUP heading's row in serve-i18n.ts's `CHROME_LABELS`
// (ROW 9) — it was a literal (核心/观测/记录/知识) until
// gap-webui-dashboard-body-copy-en-zh, whose `lang=en` baseline probe listed the four headings
// among the page's remaining Chinese. AC-289 had declared them out of its scope because they are
// not per-VIEW labels; they are still per-language copy, and they render inside the mobile menu's
// `<nav>` on every page, so the group heading now resolves through the shared dictionary like any
// other chrome word. ⛔ NOT a nav key: `navLabelsFor` cannot serve them, and folding them into
// `NAV_LABELS` would make a group heading look like a 16th view.
const SITE_NAV_GROUPS: Array<{ labelKey: string; items: NavKey[] }> = [
  { labelKey: "navGroupCore", items: ["dashboard", "tasks"] },
  { labelKey: "navGroupObserve", items: ["live", "board", "system", "manager", "needs-human"] },
  { labelKey: "navGroupRecords", items: ["journal", "git", "tests", "sessions"] },
  { labelKey: "navGroupKnowledge", items: ["adr", "goal", "doc", "architecture"] },
];

/** Exported (gap-webui-lang-switcher-control) so the test that enumerates "every route carries the
 *  language switcher" iterates THIS table rather than a second, hand-kept copy of it — and pins a
 *  literal 15-route roster that is asserted EQUAL to this table, so the enumeration cannot silently
 *  shrink to whatever the renderer happens to do (硬规则 4: the pin is the measurement, the table
 *  only the thing measured). */
export const SITE_NAV_ROUTES: Record<string, string> = {
  dashboard: "/dashboard", tasks: "/tasks", live: "/live", board: "/board", system: "/system",
  manager: "/manager", "needs-human": "/needs-human", journal: "/journal", git: "/git-history", tests: "/tests",
  sessions: "/sessions", adr: "/adr", goal: "/goal", doc: "/doc", architecture: "/architecture",
};

/** One nav item: the current page is a non-link span (red+bold via .nav-current), everything
 *  else an <a> to its route. All items render the same shape — no item carries a badge. */
function navItem(key: string, label: string, current: string, prefix: "nav-" | "mobile-menu-"): string {
  if (key === current) {
    return html`<span class="${prefix}item nav-current" aria-current="page">${escapeHtml(label)}</span>`;
  }
  return html`<a class="${prefix}item" href="${SITE_NAV_ROUTES[key]}">${escapeHtml(label)}</a>`;
}

/**
 * gap-webui-lang-switcher-control: the language switcher — the ONE clickable entry point into the
 * AC-288 mechanism.
 *
 * WHY THIS EXISTS AT ALL: AC-288 built the whole mechanism (`?lang=` → `resolveLang` →
 * `Set-Cookie` → `<html lang>`) and AC-289~303 wired it into all 15 pages' copy — but nothing in
 * any rendered page ever EMITTED a `?lang=` link, so the mechanism had no UI at all: a reader could
 * only reach it by hand-editing the URL. "The mechanism works" and "a user can operate it" are two
 * different properties, and only the first was landed. This function is the second: it renders the
 * link the browser can follow.
 *
 * ⛔ It implements NO language logic. It renders `?lang=<the other language>` and nothing else —
 * the server-side resolve/set-cookie half is AC-288's, already landed, and this function must not
 * grow a second copy of it (the render layer has no request object to resolve against, and a
 * "current = whatever this component thinks" arm would be a second source for a decision that
 * already has one).
 *
 * CURRENT LANGUAGE IS NOT A LINK TO ITSELF: the active entry renders as a non-link
 * `<span … aria-current="true">`, matching how `navItem` renders the current page — a link that
 * reloads the page you are already on is a dead affordance, and clicking it would additionally
 * re-write the `lang` cookie for no reason.
 *
 * `href="?lang=xx"` IS RELATIVE ON PURPOSE: a browser resolves it against the current pathname, so
 * the reader stays on the page they were reading. Known, accepted bound: a page that carries OTHER
 * query parameters (e.g. `/git-history?view=task`) loses them when the language is switched —
 * preserving the full query is deliberately out of this task's scope and is recorded as such in
 * AC6, rather than silently half-implemented here.
 *
 * `variant` only picks the placement class (`lang-switcher-nav` in the desktop header bar,
 * `lang-switcher-mobile` in the mobile header) — the markup, the labels and the two states are
 * identical, so the two chromes cannot drift into two different switchers.
 */
export function renderLangSwitcher(current: Lang = DEFAULT_LANG, variant: "nav" | "mobile" = "nav"): string {
  const items = LANGS.map((target) => {
    const name = escapeHtml(LANG_NAMES[target]);
    const aria = escapeHtml(LANG_SWITCH_ARIA[current][target]);
    if (target === current) {
      return html`<span class="lang-switcher-item" aria-current="true" aria-label="${aria}">${name}</span>`;
    }
    return html`<a class="lang-switcher-item" href="?lang=${target}" aria-label="${aria}">${name}</a>`;
  }).join("");
  return html`<span class="lang-switcher lang-switcher-${variant}" role="group" aria-label="${escapeHtml(LANG_SWITCHER_GROUP[current])}">${items}</span>`;
}

/** Full 15-view site nav (the design's navGroupDefs) as the header bar. Rendered with the
 *  Modernist `.nav` / `.nav-brand` classes (the design system's "header bar",
 *  components/navigation.html): brand flush left, a vertical bar separating each of the four
 *  groups, the current page red+bold (sc-if mkItem: active → accent-700 + weight 800,
 *  inactive → text + weight 600). The `.site-nav` strip sits OUTSIDE
 *  <main> (an independent full-width bar) and is hidden on mobile — its links live in the
 *  hamburger menu (renderMobileMenu). */
/** AC4 (gap-webui-a11y-focus-ring-and-token-contrast-unvalidated): skip-link — the first
 *  keyboard tab stop on every page, jumping straight to <main id="main">. Emitted as the FIRST
 *  element of the site nav so every page that renders renderSiteNav gets it with zero per-page
 *  churn; the .skip-link class (pageStyles) keeps it visually hidden until :focus. */
export function renderSkipLink(lang: Lang = DEFAULT_LANG): string {
  return html`<a class="skip-link" href="#main">${escapeHtml(chromeLabel("skipToMain", lang))}</a>`;
}

export function renderSiteNav(current: string, lang: Lang = DEFAULT_LANG): string {
  const labels = navLabelsFor(lang);
  return html`${renderSkipLink(lang)}<nav class="site-nav" aria-label="Site navigation">
    <div class="nav">
      <span class="nav-brand">Quay</span>
      ${SITE_NAV_GROUPS.map((g) => html`<span class="nav-group">${
        g.items.map((key) => navItem(key, labels[key], current, "nav-")).join("")
      }</span>`).join("")}
      ${renderLangSwitcher(lang, "nav")}
    </div>
  </nav>`;
}

/** Mobile full-screen menu content (the sc-if design's isMobile form): the SAME navGroupDefs
 *  as the desktop bar, but as block links under per-group section labels. */
function renderMobileMenu(current: string, lang: Lang = DEFAULT_LANG): string {
  const labels = navLabelsFor(lang);
  return SITE_NAV_GROUPS.map((g) => html`<div class="mobile-menu-group">
    <div class="mobile-menu-group-label">${escapeHtml(chromeLabel(g.labelKey, lang))}</div>
    ${g.items.map((key) => navItem(key, labels[key], current, "mobile-menu-")).join("")}
  </div>`).join("");
}

/**
 * AC96: mobile-only chrome — a hamburger header + a checkbox-toggled full-screen nav menu.
 * This is the server-rendered equivalent of the sc-if design's isMobile form's `mobileMenuOpen`
 * state: the hidden checkbox's `:checked` state shows the menu (pure CSS, zero client JS — the
 * AC4 invariant). The wrapper is `display: none` on desktop (>600px), so it has zero desktop
 * cost; on mobile the header is sticky and the menu carries the FULL 15-view site nav so the
 * hamburger is the "go anywhere" affordance the design provides. Page label shown at right.
 */
export function renderMobileChrome(current: string, pageLabel: string, lang: Lang = DEFAULT_LANG): string {
  return html`<div class="mobile-chrome">
    <input type="checkbox" id="mobile-menu-toggle" class="mobile-menu-toggle-input" aria-hidden="true">
    <header class="mobile-header">
      <label for="mobile-menu-toggle" class="mobile-menu-burger" aria-label="Toggle navigation">
        <span></span><span></span><span></span>
      </label>
      <span class="mobile-header-title">Quay</span>
      <span class="mobile-header-page">${escapeHtml(pageLabel)}</span>
      ${renderLangSwitcher(lang, "mobile")}
    </header>
    <nav class="mobile-menu" aria-label="Site navigation">
      ${renderMobileMenu(current, lang)}
    </nav>
  </div>`;
}

// gap-webui-goal-detail-no-entity-links (AC4): the three entity detail pages (/goal /adr /doc)
// each render a "back to the list" link as the FIRST element of <main> — previously none of them
// had any way back to their list (main a[href="/goal"] did not exist). One shared helper, one
// href each, so the affordance stays consistent and is never re-invented per page.
export function renderBackLink(href: string, lang: Lang = DEFAULT_LANG): string {
  // ROW 9's `backLink` row. ⚠️ `lang` DEFAULTS to `DEFAULT_LANG` (= en), so a caller that omits it
  // renders English — which is why every caller passes its own request's language rather than
  // relying on the default: an un-passed language is indistinguishable from a wired one (硬规则 3b),
  // and the failure it hides here is a `?lang=zh` page rendering an English back link.
  return html`<p class="meta"><a class="back-link" href="${href}">${chromeLabel("backLink", lang)}</a></p>`;
}

// ── Small shared helpers used by multiple domain handlers ────────────────────

/** Zero-pad to two digits (shared by /git-history timestamps and /tests timeline labels).
 *
 *  gap-routine-semantic-dedup-scan-pad2: the ONE definition moved to the core-layer leaf
 *  ../../pad.ts — observation.ts (Core) needs the same helper and must not import the view
 *  layer, so the leaf is the only home both layers can reach. This module keeps exporting the
 *  name, so every existing `from "./serve-render.ts"` importer (serve-git.ts, serve-tests.ts,
 *  serve-dashboard.ts) is unchanged. It is a re-export only: no module-scope reference here. */
export { pad2 } from "../../pad.ts";

/** Observation-state note — "未接入/无数据" for empty, "读失败" for error, "" for ok.
 *
 *  gap-verification-round-empty-state-lumps-three-distinct-causes: an empty source is not always the
 *  same FACT. Two causes are recognized and rendered with DIFFERENT labels, because the reader's next
 *  action differs:
 *    - `empty-no-writer`           — nothing in this workspace can write the source. The label must
 *                                    NOT imply 「等一轮就有了」 (no number of rounds will help); the
 *                                    `reason` names the wiring entry instead.
 *    - `empty-writer-zero-records` — a writer is wired and has simply produced nothing yet. This is
 *                                    the ONLY one of the two where 「等一轮」 is true.
 *  `error` (present-but-unreadable ⇒ 「读失败」) is unchanged and stays distinguishable from both —
 *  the DEGRADATION CONTRACT in observation.ts's header is not relaxed.
 *
 *  The legacy catch-all `empty` is kept for the other observation sources (whose absence has a single
 *  cause); it renders as before so no other page's copy moves. */
export function obsNote(status: string, reason: string | null): string {
  if (status === "ok") return "";
  if (status === "empty-no-writer") return html`<p class="meta"><strong>未接入/无数据</strong> — ${escapeHtml(reason || "")}</p>`;
  if (status === "empty-writer-zero-records") return html`<p class="meta"><strong>已接入/暂无记录</strong> — ${escapeHtml(reason || "")}</p>`;
  if (status === "empty") return html`<p class="meta"><strong>未接入/无数据</strong> — ${escapeHtml(reason || "")}</p>`;
  return html`<p class="meta"><strong>读失败</strong> — ${escapeHtml(reason || "")}</p>`;
}

// ── Host / project identity — the SINGLE source of truth for every page <title> ──────────────
//
// gap-web-ui-pages-carry-no-host-project-identity. Every page used to hard-write its own
// generic <title> ("Dashboard", "Docs", "ADRs", …). Two quay webs open at once — the NORMAL
// multi-machine / multi-project shape — therefore rendered IDENTICAL tab labels, and the browser
// tab is the only page identifier whenever the page is not the visible one. Detail pages were
// fine (their <title> carries the entity id); the overview pages were not, because nothing on
// them named the project.
//
// The fix is deliberately NOT "concatenate a project name at each of the 16 page sites" — that
// is 16 copies of one policy and they drift (the task's DoD forbids exactly that shape). Instead:
//
//   • serveIdentity()  — the ONLY place the identity is ASSEMBLED (project root, machine, bind
//                        address, the two plugin versions, the branch model);
//   • pageTitle()      — the ONLY place the identity is FORMATTED into a title;
//   • projectLabel()   — the ONLY place the project's display name is derived;
//   • renderIdentityCard() — the ONLY place the identity fields are rendered as markup.
//
// The mechanical half of that claim is a source-level invariant test (serve.test.mjs, AC4): no
// serve-*.ts file other than THIS one may reference an identity field, so the policy cannot be
// re-implemented per page without turning that test red.

/** The branch model, read from the workspace's config + git. Each field is `null` when
 *  unresolvable — "could not read" is a DISTINCT value from "read, and there is none" (硬规则 3b). */
export interface BranchModel {
  /** The repo's default branch (`origin/HEAD`), or null. */
  default: string | null;
  /** The branch the workspace checkout is on (quay's doc/author branch), or null. */
  doc: string | null;
  /** The landing baseline (`loop.merge_target`, falling back to `loop.fork_baseline`), or null. */
  landingBaseline: string | null;
}

/** Everything a page needs to say WHICH project/machine it is showing. */
export interface ServeIdentity {
  /** Human-facing project name — the basename of the workspace root (never a fabricated value). */
  projectName: string;
  /** The FULL workspace root path — the only quantity that distinguishes two copies of one project. */
  projectRoot: string;
  /** The bind host the server was started with (`--host`). */
  host: string;
  /** The ACTUAL listening port (resolved after `listen`, so `--port 0` reports the real one). */
  port: number;
  /** `os.hostname()` — the machine. */
  hostname: string;
  /** The delivered quay plugin's version. null = not resolvable — NOT "equal to the laid one". */
  deliveredPluginVersion: string | null;
  /** The project plugin link's version (`<root>/.quay/plugin/.claude-plugin/plugin.json`). null =
   *  absent — NOT "equal to the delivered one". */
  initPluginVersion: string | null;
  branches: BranchModel;
}

/** The `cfg` every page handler receives: the workspace root plus the resolved identity.
 *  Handlers written before this addition keep working — `identity` is optional, and a page that
 *  finds it absent renders the explicit 「未接入项目身份」 label rather than an anonymous title. */
export interface ServePageCfg {
  workspaceRoot: string;
  identity?: ServeIdentity | null;
  /** The language this REQUEST resolved to, resolved exactly once by the dispatcher
   *  (`handleAllRoutes`) and carried here as a per-request copy. A page renders `${htmlLangTag(lang)}`
   *  and nothing else — it must never re-read `?lang=` or the cookie (a second parse is a second
   *  decision table). Absent ⇒ `DEFAULT_LANG` (a page rendered by a caller that predates this field,
   *  e.g. a direct `renderXPage()` unit test, stays `en` rather than becoming undefined-rendered). */
  lang?: Lang;
}

/** Longest project label the <title> will carry before the project name is the thing that gives. */
export const PROJECT_LABEL_MAX = 32;

/** Tiny deterministic digest (FNV-1a, 8 hex chars) — used ONLY to keep a TRUNCATED project label
 *  distinct. Truncating to a shared prefix would otherwise make two long-named roots collide, and
 *  collapsing two projects into one tab label is the exact defect this module exists to remove. */
function shortDigest(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * The project's display label for a title. Derived from the workspace root's basename (zero
 * config, always available), and — ONLY when that basename is too long for a tab — truncated
 * WITH a digest of the full root appended, so truncation can never merge two projects into one
 * label. The negative-control case (Plan step 5) is served by truncating the PROJECT and never
 * the page name: with the project first in the title, a tab that must clip clips the qualifier,
 * not the "which page am I on" token.
 */
export function projectLabel(id: Pick<ServeIdentity, "projectName" | "projectRoot">): string {
  const name = id.projectName;
  if (name.length <= PROJECT_LABEL_MAX) return name;
  return `${name.slice(0, PROJECT_LABEL_MAX - 10)}…${shortDigest(id.projectRoot)}`;
}

/**
 * THE single place a page <title> is composed. Every OVERVIEW page reaches its title through here.
 *
 * `pageName` is the page's own token — the page word the nav uses ("Dashboard", "Docs", "ADRs").
 * The DETAIL pages (`/task/<id>`, `/goal/<id>`, `/adr/<id>`, `/doc/<id>`, `/session/<id>`,
 * `/tests/file`, the send-result page) deliberately do NOT call this: their <title> IS the object
 * locator and is pinned to the bare entity id by existing contract tests (`<title>WUI-1</title>`),
 * a project prefix would push that id out of the tab's visible region (the Plan step 5 negative
 * control), and the id is the token you need to read when several tabs are open. Their project
 * context is carried by the nav/header plus the /dashboard identity card, and the AC4 invariant
 * test enforces that identity fields are readable ONLY inside this module — so a page cannot
 * re-introduce its own project string either.
 *
 * When `id` is null the title says so — it does NOT silently fall back to the bare page name,
 * because that output would be indistinguishable from a resolved single-project identity
 * (硬规则 3b: a judgment that cannot distinguish "checked and fine" from "never checked").
 *
 * `lang` (AC-289) resolves the page's own token through the label dictionary. It defaults to
 * `DEFAULT_LANG`, so the 22 call sites that predate it keep rendering their English token
 * byte-for-byte, and a `zh` request gets the page's own chrome translated — which is the
 * difference between "the shared nav bar switched" and "THIS page switched".
 */
export function pageTitle(pageName: string, id: ServeIdentity | null | undefined, lang: Lang = DEFAULT_LANG): string {
  const safe = escapeHtml(pageNameFor(pageName, lang));
  // A caller that never went through startServer (a direct render-function unit test, a future
  // handler that forgot to thread `cfg`) leaves `id` absent or malformed — both are "no identity
  // resolved", and both must render the same distinguishable label rather than an anonymous title
  // (or a TypeError from reading a field off a foreign object).
  if (!id || typeof id.projectName !== "string" || id.projectName.length === 0) {
    return `未接入项目身份 — ${safe}`;
  }
  return `${escapeHtml(projectLabel(id))} — ${safe}`;
}

/** Version-comparison verdict. `unknown` is its OWN state: a missing reading on either side is
 *  never reported as "consistent" (硬规则 3b — the failure this card exists to surface is
 *  precisely "the workspace's laid-down plugin is stale", which a null-blind comparison hides). */
export type PluginVersionState = "match" | "mismatch" | "unknown";

/** Pure comparator behind the dashboard's version row. */
export function pluginVersionState(delivered: string | null, laid: string | null): PluginVersionState {
  if (delivered === null || laid === null) return "unknown";
  return delivered === laid ? "match" : "mismatch";
}

/** The delivered quay plugin's version, discovered the same way the rest of Core discovers its
 *  own plugin tree (resolvePluginRoot walks up from THIS module, relocating out of a linked
 *  worktree). null when the plugin root or its plugin.json is unreadable. */
export function readDeliveredPluginVersion(): string | null {
  try {
    const root = resolvePluginRoot();
    if (!root) return null;
    const p = path.join(root, ".claude-plugin", "plugin.json");
    if (!existsSync(p)) return null;
    const v = JSON.parse(readFileSync(p, "utf8"))?.version;
    return typeof v === "string" && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

/** The version the project's plugin LINK names (`<root>/.quay/plugin/.claude-plugin/plugin.json`) —
 *  the plugin root the last `/quay:init` ran from. Derived from the link itself; there is no separate
 *  state record anymore (gap-project-quay-pointer-is-init-plugin-root-and-version-records-derive-from-it
 *  (E)). null when the link is absent / its target unreadable — an un-initialised workspace (or one
 *  whose plugin tree moved), which must NOT be reported as a version match. */
export function readPluginLinkVersion(workspaceRoot: string): string | null {
  try {
    const p = path.join(workspaceRoot, ".quay", "plugin", ".claude-plugin", "plugin.json");
    if (!existsSync(p)) return null;
    const v = JSON.parse(readFileSync(p, "utf8"))?.version;
    return typeof v === "string" && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

/** The workspace's branch model. `branchModel` is supplied by observation.ts (the only serve-path
 *  module allowed to know git); this function only assembles — it never shells out itself. */
export interface ServeIdentityInput {
  workspaceRoot: string;
  host?: string;
  port?: number;
  /** The `.quay/config.yml` `loop:` section (branch model source), or null. */
  loop?: { merge_target?: unknown; fork_baseline?: unknown } | null;
  /** Git-derived branch names, from observation.ts's readBranchModel(). */
  branchModel?: { default: string | null; doc: string | null } | null;
  /** Test seams — production passes none of these. */
  hostname?: string | null;
  deliveredPluginVersion?: string | null;
  initPluginVersion?: string | null;
}

/** THE one assembly point for the identity every page renders. Pure w.r.t. its inputs apart from
 *  the two version reads and os.hostname(), each of which is individually guarded. */
export function serveIdentity(input: ServeIdentityInput): ServeIdentity {
  const root = input.workspaceRoot;
  const loop = input.loop ?? null;
  const cfgBranch = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
  let hostname = input.hostname;
  if (hostname === undefined) {
    // os.hostname() can throw on a host with no resolvable name — an unresolvable reading, not an
    // empty machine name; the fallback is a LABEL that says so (硬规则 3b).
    try { hostname = os.hostname(); } catch { hostname = null; }
  }
  return {
    projectName: path.basename(root) || root,
    projectRoot: root,
    // The identity's address falls back to the SAME single definition point the binding resolves
    // through (serve-binding.ts) — ⛔ not a second pair of literals (gap-serve-binding-defaults-
    // three-copies-to-one-definition-point). serve.ts always passes a resolved host/port; this arm
    // is for a caller that renders an identity before a bind exists.
    host: input.host ?? SERVE_BINDING_FALLBACK.host,
    port: input.port ?? SERVE_BINDING_FALLBACK.port,
    hostname: hostname || "unknown-host",
    deliveredPluginVersion: input.deliveredPluginVersion !== undefined
      ? input.deliveredPluginVersion
      : readDeliveredPluginVersion(),
    initPluginVersion: input.initPluginVersion !== undefined
      ? input.initPluginVersion
      : readPluginLinkVersion(root),
    branches: {
      default: input.branchModel?.default ?? null,
      doc: input.branchModel?.doc ?? null,
      landingBaseline: cfgBranch(loop?.merge_target) ?? cfgBranch(loop?.fork_baseline) ?? null,
    },
  };
}

/** The dashboard identity card — project root, machine + bind address, the交付物-vs-laid plugin
 *  version pair (with a MECHANICALLY DETECTABLE mismatch marker) and the branch model. Rendered
 *  without an `id="…-card"` (so it never joins the auto-refresh registration contract: it is a
 *  static page-chrome card, like the commits/git-history cards beside it).
 *
 *  gap-webui-dashboard-body-copy-en-zh: every word of this card now resolves through
 *  `dashboardLabelsFor(lang)` — the card was the one piece of /dashboard body copy NOT reached by
 *  the AC-289~303 chrome work, because it is a card in the body rather than shell. `lang` defaults
 *  to `DEFAULT_LANG` for the direct-render callers that predate it, exactly like `pageNameFor` /
 *  `htmlLangTag`; the only production caller is `renderDashboardPage`, which passes its own. */
export function renderIdentityCard(id: ServeIdentity, lang: Lang = DEFAULT_LANG): string {
  const t = dashboardLabelsFor(lang);
  const state = pluginVersionState(id.deliveredPluginVersion, id.initPluginVersion);
  // The marker is the mechanical face of AC3: a single attribute whose value the mismatch state
  // (and ONLY it) turns to "mismatch" — greppable from a saved page, no visual judgment needed.
  const marker = `data-plugin-version-state="${state}"`;
  const fmt = (v: string | null): string => (v === null ? `<span class="meta">${escapeHtml(t.identityUnavailable)}</span>` : escapeHtml(v));
  // The mismatch row is styled with the SAME verdict classes the rest of the UI uses, so a
  // divergence reads as a verdict rather than as one more neutral metadata line.
  const verdictCls = state === "mismatch" ? "verdict-fail" : state === "match" ? "verdict-pass" : "meta";
  // The three verdict states stay three VALUES fed from three label rows — ⛔ not one row reworded
  // per branch, which is how the "no data" and "one side missing" states would collapse.
  const stateText = state === "mismatch"
    ? t.identityMismatch
    : state === "match"
      ? t.identityMatch
      : t.identityNotEvaluated;
  const br = id.branches;
  const branchVal = (v: string | null): string => (v === null ? `<span class="meta">${escapeHtml(t.identityUnavailable)}</span>` : `<code>${escapeHtml(v)}</code>`);
  return html`<div id="identity-panel" style="background:var(--color-surface);padding:1rem;display:flex;flex-direction:column;gap:8px">
    <div style="font-size:0.7rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--color-neutral-700)">${escapeHtml(t.identityTitle)}</div>
    <p style="margin:0;font-size:0.8rem;line-height:1.6">
      <strong>${escapeHtml(t.identityProjectRoot)}</strong>${escapeHtml(t.labelColon)}<code class="identity-project-root">${escapeHtml(id.projectRoot)}</code><br>
      <strong>${escapeHtml(t.identityHost)}</strong>${escapeHtml(t.labelColon)}<code class="identity-host">${escapeHtml(id.hostname)}</code>
      <strong>${escapeHtml(t.identityListen)}</strong>${escapeHtml(t.labelColon)}<code class="identity-addr">${escapeHtml(id.host)}:${id.port}</code>
    </p>
    <p style="margin:0;font-size:0.8rem;line-height:1.6" ${marker}>
      <strong>${escapeHtml(t.identityPluginVersion)}</strong>${escapeHtml(t.labelColon)}${escapeHtml(t.identityDelivered)} <code class="identity-plugin-version">${fmt(id.deliveredPluginVersion)}</code>
      ${escapeHtml(t.identityWorkspaceDisk)} <code class="identity-init-version">${fmt(id.initPluginVersion)}</code>
      · <span class="${verdictCls}">${escapeHtml(stateText)}</span>
    </p>
    <p style="margin:0;font-size:0.8rem;line-height:1.6">
      <strong>${escapeHtml(t.identityBranchModel)}</strong>${escapeHtml(t.labelColon)}default ${branchVal(br.default)} · doc-branch ${branchVal(br.doc)} · landing-baseline ${branchVal(br.landingBaseline)}
    </p>
  </div>`;
}
