// task-self-touch.ts — THE SINGLE self-touch / `## Touches` section judge.
//
// ── THE DEFECT THIS CLOSES (probe 2, 2026-12-12) ────────────────────────────────────────────────
// The same task body produced TWO different verdicts:
//   · `task_check` (native store `check()`, author->ready) said `ok:true`;
//   · `ready-pool-check` (promotion gate) said `selfTouchOk:false` and intercepted
//     `self-touch-missing-c8`.
// The self-touch predicate lived only in `plugin/scripts/touches-orthogonality-check.ts`; the
// product-layer `packages/quay-native/src/store.ts` never called it, and the `## Touches` section /
// tag readers lived in `plugin/scripts/touches-parser.ts`. Both judges are supposed to read the
// SAME declaration, so the predicate now lives here — a domain leaf both layers may import:
//   · `packages/quay-native/src/store.ts` (product judge, `task_check`);
//   · `plugin/scripts/touches-parser.ts` → `touches-orthogonality-check.ts` → `ready-pool-check.ts`
//     (methodology judge).
//
// ── WHY `domain/` ────────────────────────────────────────────────────────────────────────────────
// A `packages/**` → `plugin/**` edge is a reverse edge the import-graph ratchet counts. This module
// therefore carries the readers itself and imports ONLY its sibling `domain/touches-annotation.ts`
// (the ONE annotation/quote normalizer). `touches-parser.ts` re-exports these functions instead of
// carrying a second body; `task_check` calls `selfTouchCheck` directly. `domain-layer.test.mjs` P2
// allows domain → domain/kernel; P3 forbids kernel → domain. No cycle is introduced.
//
// The selection rule for `## Touches` is intentionally the measured one from
// `touches-parser.ts` (gap-touches-parser-early-subheading-latch-hides-declaration): an EXACT
// `Touches` heading wins, otherwise the highest level; the section ends at the next heading of ANY
// depth. Moving it here is a MOVE, not a rewrite — the parser parity test stays the golden.
//
// Consumers of the SECTION LOCATOR below (all read this one function object, never a copy):
//   · `plugin/scripts/touches-parser.ts` (re-export → the methodology judges);
//   · `domain/task-dedup.ts` (concept dedup);
//   · `observation/blocking.ts` (Core's cross-task blocking display) — adopted by
//     gap-routine-semantic-dedup-scan-extract-touches-section-two-rules, whose finding measured the
//     two rules diverging on 5 of 3518 store bodies (the local latch read ZERO entries there).

import { normalizeTouchEntry, stripTouchQuotes, splitTouchEntryAlternatives } from "./touches-annotation.ts";

/** Labels whose tasks are not dispatchable work: `fixture` (gate demos) and `ac` (AC records).
 *  The ready-pool already excludes both; `task_check` must not fail a task the pool never judges. */
export const NON_DISPATCHABLE_LABELS = ["fixture", "ac"] as const;

export type TouchTag = "new" | "delete" | null;

export type TouchEntry = { path: string; tag: TouchTag };

export type TouchesSectionReading = {
  hasSection: boolean;
  section: string;
  heading: string | null;
  startLine: number | null;
  level: number | null;
};

/** Structural-tag reader: `(new)` / `(delete)` / `(deleted)` → the tag; anything else → null. */
function tagFromAnnotation(text: unknown): TouchTag {
  const a = String(text ?? "").trim().toLowerCase();
  if (a === "new") return "new";
  if (a === "delete" || a === "deleted") return "delete";
  return null;
}

/**
 * Read the structural tag off ONE Touches entry (bullet marker already removed).
 *
 * FIRST the common end-anchored form `path (new)`; then, when the line terminates with a full-width
 * annotation (）， not )）, the ASCII (…) sits BEFORE it — `` path/x.ts (new)（描述） `` — the
 * end-anchored match cannot see it. Match the last ASCII (…) that precedes a （ to recover it. The
 * PATH is unaffected (the annotation strip removes both); only the tag is recovered.
 */
export function touchTagOf(entry: unknown): TouchTag {
  const e = stripTouchQuotes(String(entry ?? ""));
  const tag = tagFromAnnotation(e.match(/\s*\(([^)]*)\)\s*$/)?.[1]);
  if (tag) return tag;
  return tagFromAnnotation(e.match(/\s*\(([^)]*)\)\s*[（]/)?.[1]);
}

/** Parse a `## Touches` section into `{path, tag}` entries. The post-marker path half is the
 *  kernel/domain `normalizeTouchEntry` — the SAME five steps `parseTouchEntries` runs. */
export function parseTouchEntriesWithTags(touchesSection: string | null | undefined): TouchEntry[] {
  if (!touchesSection) return [];
  const out: TouchEntry[] = [];
  for (const raw of String(touchesSection).split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^[-*]\s+(.+)$/);
    if (!m) continue;
    let entry = m[1].trim();
    // Surrounding quotes/backticks first — so a `path (new)` tag is visible.
    entry = stripTouchQuotes(entry);
    const tag = touchTagOf(entry);
    const path = normalizeTouchEntry(entry);
    if (!path) continue;
    // ONE bullet may declare MORE THAN ONE path — `A 或 B` names two real alternatives, and both are
    // declarations (see splitTouchEntryAlternatives). Expanding here (rather than in the paths-only
    // reader) is what keeps the tag-aware and the paths-only readers in PARITY: every downstream
    // judge sees the same path LIST. Both alternatives inherit the line's tag — a `(new)` on an
    // alternatives bullet describes the entry, and there is no per-alternative spelling.
    for (const p of splitTouchEntryAlternatives(path)) out.push({ path: p, tag });
  }
  return out;
}

/**
 * Locate the `## Touches` section of a full task/charter body.
 *
 * SELECTION RULE (measured): an EXACT `Touches` heading wins (earliest); otherwise the HIGHEST
 * level (`#` fewest), earliest among ties. The section ends at the next heading of ANY depth —
 * loosening this was measured and rejected (the repo's `### Finding：…` notes carry prose bullets
 * that would be read as declared paths).
 */
export function extractTouchesSection(fullText: string): TouchesSectionReading {
  const lines = String(fullText).split(/\r?\n/);
  const candidates: Array<{ line: number; level: number; text: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const heading = lines[i].trimEnd().match(/^(#{1,6})\s+(.*)$/);
    if (!heading) continue;
    const text = heading[2].trim();
    if (/^touches\b/i.test(text)) candidates.push({ line: i, level: heading[1].length, text });
  }
  if (candidates.length === 0) {
    return { hasSection: false, section: "", heading: null, startLine: null, level: null };
  }
  const exact = candidates.filter((c) => c.text.toLowerCase() === "touches");
  const chosen = exact.length
    ? exact[0]
    : candidates.slice().sort((a, b) => a.level - b.level || a.line - b.line)[0];
  const out: string[] = [];
  for (let i = chosen.line + 1; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (/^#{1,6}\s+/.test(line)) break; // the next heading of ANY depth ends the section
    out.push(line);
  }
  return {
    hasSection: true,
    section: out.join("\n"),
    heading: chosen.text,
    startLine: chosen.line + 1,
    level: chosen.level,
  };
}

/** Frontmatter `role` field (raw value, null when absent) — the compound self-touch exemption's
 *  single read. `role: compound` is the explicit aggregation marker; it is also what
 *  `ready-pool-check.ts`'s `isCompoundTask` reads (frontmatter, NOT the derived `Task.role`). */
export function frontmatterRole(taskBody: string): string | null {
  const m = String(taskBody || "").match(/^role:\s*["']?([^\s"']+)/m);
  return m ? m[1] : null;
}

/** The task's own `tasks/<id>.md` entry, or null when `## Touches` has no such path. */
export function selfTouchEntry(taskBody: string, taskId: string): TouchEntry | null {
  const { hasSection, section } = extractTouchesSection(taskBody);
  if (!hasSection) return null;
  const expected = `tasks/${taskId}.md`;
  return parseTouchEntriesWithTags(section).find((e) => e.path === expected) ?? null;
}

export type SelfTouchReading = {
  ok: boolean;
  expected: string;
  entry: TouchEntry | null;
  compound: boolean;
};

/**
 * `{ ok, expected, entry, compound }` — ok: true iff the task's Touches contains `tasks/<id>.md`
 * and that entry does not carry `(new)`. A `role: compound` aggregate returns `ok:false` +
 * `compound:true`; consumers must NOT count it as a missing self-touch. The optional `role`
 * argument lets the product store pass the frontmatter role it already parsed; when omitted the
 * function reads the full body (which includes frontmatter) exactly as the plugin always did.
 */
export function selfTouchCheck(
  taskBody: string,
  taskId: string,
  role?: string | null,
): SelfTouchReading {
  const expected = `tasks/${taskId}.md`;
  const entry = selfTouchEntry(taskBody, taskId);
  const ok = entry !== null && entry.tag !== "new";
  const compound = (role ?? frontmatterRole(taskBody)) === "compound";
  return { ok, expected, entry, compound };
}

/**
 * The ONE failure reason shared by `task_check` and the task_write warning. Returns null when the
 * task is fine OR when it is a compound aggregate (not a violation). The stable token
 * `self-touch-missing-c8` is the promotion gate's code; keep it first so a caller can match either
 * the token or the full sentence.
 */
export function selfTouchFailure(
  taskBody: string,
  taskId: string,
  role?: string | null,
): string | null {
  const check = selfTouchCheck(taskBody, taskId, role);
  if (check.ok || check.compound) return null;
  const { hasSection } = extractTouchesSection(taskBody);
  if (!hasSection) {
    return `self-touch-missing-c8: ## Touches section is missing; declare ${check.expected}`;
  }
  if (!check.entry) {
    return `self-touch-missing-c8: ${check.expected} is not declared in ## Touches`;
  }
  return `self-touch-missing-c8: ${check.expected} must not be tagged (new)`;
}

/** True when any label is a non-dispatchable kind (`fixture`, `ac`). The product store has parsed
 *  labels already; the raw-frontmatter reader below is the plugin's entry point. */
export function isNonDispatchableLabels(labels: readonly string[]): boolean {
  return labels.some((label) => (NON_DISPATCHABLE_LABELS as readonly string[]).includes(label));
}

/** True when the task frontmatter declares a non-dispatchable label (block list or flow list). */
export function isFixtureTask(raw: string): boolean {
  const fm = String(raw).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return false;
  const flow = fm[1].match(/^labels:\s*\[([^\]]*)\]\s*$/m);
  if (flow) {
    return flow[1]
      .split(",")
      .some((v) => (NON_DISPATCHABLE_LABELS as readonly string[]).includes(v.trim().replace(/^["']|["']$/g, "")));
  }
  const lines = fm[1].split(/\r?\n/);
  const idx = lines.findIndex((l) => /^labels:\s*$/.test(l));
  if (idx < 0) return false;
  for (let i = idx + 1; i < lines.length; i++) {
    const m = lines[i].match(/^\s+-\s+(.+?)\s*$/);
    if (m) {
      if ((NON_DISPATCHABLE_LABELS as readonly string[]).includes(m[1].replace(/^["']|["']$/g, ""))) return true;
    } else if (/^\S/.test(lines[i])) break; // next top-level key ends the list
  }
  return false;
}
