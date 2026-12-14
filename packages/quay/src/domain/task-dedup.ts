// task-dedup.ts — the PURE nearest-neighbour matcher behind `task_write`'s CREATE preflight.
//
// ── THE INCIDENT THIS EXISTS FOR (2026-12-13) ──────────────────────────────────────────────────
// `gap-quay-suite-provider-home-isolation` was CREATED at 12:55:07Z and marked `superseded` 21
// seconds later: it duplicated `gap-suite-child-provider-home-isolation`, which had been filed at
// 12:36:13Z, promoted at 12:36:48Z, was IN FLIGHT at the time, and was already cited by another
// task's Evidence. The author wrote the task before reading the Evidence. Re-filing leaves a
// permanent `superseded` record (81 of them in this store) and costs a human/agent correction.
//
// The `quay-file-task` dedup step was PROMPT-LEVEL, so "write first, read later" bypassed it. This
// module is the mechanical half: a pure scorer a provider can run over its OWN store snapshot
// BEFORE writing, so the response can NAME the nearest existing tasks. It deliberately computes
// nothing itself — no fs, no store, no side effects — so the provider owns the snapshot and the
// carrier, and the judgment is unit-testable in isolation.
//
// ── SIGNALS (all symmetric, all 0..1) ─────────────────────────────────────────────────────────
//   · Touches Jaccard      — the declared file sets overlap. Strongest: two tasks editing the same
//                            files are usually the same work. Uses the SAME section/entry parsers
//                            as every other Touches reader (`task-self-touch.ts` +
//                            `touches-annotation.ts`), never a second copy (硬规则 5b).
//   · Title token Dice     — meaningful (lowercase alphanumeric, ≥2 chars, stopword-filtered)
//                            token overlap. Dice rather than Jaccard because titles differ in
//                            length a lot: the incident pair shares 5 of 9/11 tokens, which
//                            Jaccard scores 0.33 and Dice 0.50 — still one signal, but visible.
//   · Shared-label IDF     — a shared label counts in proportion to how RARE it is across the
//                            snapshot. `gap` sits on almost every task in this store and carries
//                            no information; a shared `task-store`/`abi` label does. The
//                            saturating `sharedIdf / (sharedIdf + 1)` maps "no shared label" to 0
//                            and "several rare labels shared" toward 1.
//
// ⛔ LABELS ALONE CAN NEVER CROSS THE THRESHOLD: their whole weight (0.10) is below
// `DEDUP_MIN_SCORE`, so a match needs at least a title or Touches signal. That is what keeps
// "both are gap/defect tasks" from warning on every unrelated filing.
//
// The scorer is ADVISORY by design: the caller emits warnings and a trace line, never a block
// (the task's "警告，不阻断，不新增前置"). A false positive costs one line of text; a false
// negative costs the incident above.

import { extractTouchesSection } from "./task-self-touch.ts";
import { parseTouchBulletPaths } from "./touches-annotation.ts";

/** The slice of a task this matcher reads — the Provider's view-model subset. */
export interface DedupTaskLike {
  id: string;
  title?: string | null;
  body?: string | null;
  labels?: readonly string[] | null;
}

/** One scored neighbour. `score` is 0..1 (rounded to 3 dp); `reason` names the contributing
 *  signals with their own readings, so a warning can say WHY a task was named. */
export interface NearestTaskMatch {
  id: string;
  score: number;
  reason: string;
}

/** A neighbour must reach this weighted score to be reported. Labels alone (max 0.10) cannot. */
export const DEDUP_MIN_SCORE = 0.15;

/** Signal weights. They sum to 1 so `score` stays in 0..1. */
export const DEDUP_WEIGHTS = Object.freeze({ touches: 0.55, title: 0.35, labels: 0.1 });

/** Tokens too generic to discriminate: English glue words plus `gap`/`task`, which prefix or label
 *  most tasks in this store. The list is deliberately small — a missed stopword costs a weak
 *  signal, whereas dropping a meaningful token costs a true positive. */
const TITLE_STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "into", "is", "it",
  "no", "not", "of", "on", "or", "the", "to", "with",
  "gap", "task", "tasks",
]);

/** A task's declared `## Touches` paths (annotations stripped) — via the ONE shared readers. */
export function touchesOf(task: DedupTaskLike): string[] {
  const body = String(task?.body ?? "");
  if (!body) return [];
  const { hasSection, section } = extractTouchesSection(body);
  if (!hasSection) return [];
  return parseTouchBulletPaths(section);
}

/** Meaningful lowercase title tokens (alphanumeric runs ≥2 chars, stopwords dropped). */
export function titleTokens(title: string | null | undefined): string[] {
  const seen = new Set<string>();
  for (const raw of String(title ?? "").toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 2 || TITLE_STOPWORDS.has(raw)) continue;
    seen.add(raw);
  }
  return [...seen];
}

function labelSet(task: DedupTaskLike): Set<string> {
  const out = new Set<string>();
  for (const raw of task?.labels ?? []) {
    const label = String(raw ?? "").trim().toLowerCase();
    if (label) out.add(label);
  }
  return out;
}

/** Jaccard similarity of two sets; 0 when either is empty (0/0 is NOT 1 — no evidence, no match). */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

/** Sørensen–Dice similarity of two sets; 0 when either is empty. */
export function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return (2 * inter) / (a.size + b.size);
}

/** Smoothed inverse document frequency: rare labels weigh more, ubiquitous ones approach 0. */
function inverseDocFreq(df: number, total: number): number {
  return Math.log(1 + (total + 1) / (df + 1));
}

/** Saturating shared-label score: 0 when no label is shared, approaching 1 as shared labels get
 *  both more numerous and rarer. */
function sharedLabelScore(candidateLabels: Set<string>, labelDocFreq: Map<string, number>, total: number): number {
  let sharedIdf = 0;
  for (const label of candidateLabels) {
    const df = labelDocFreq.get(label);
    if (df !== undefined) sharedIdf += inverseDocFreq(df, total);
  }
  return sharedIdf <= 0 ? 0 : sharedIdf / (sharedIdf + 1);
}

/**
 * Score `existing` against `candidate` and return the `topN` nearest neighbours at or above
 * `DEDUP_MIN_SCORE`, highest score first (ties broken by id for determinism).
 *
 * ⛔ The caller passes the PRE-WRITE snapshot: `candidate` is normally absent from `existing`
 * (that is what "create" means). The matcher does not consult any store of its own — it scores
 * exactly the array it is given — so a fixture can prove the result does not depend on the new
 * task already being on disk.
 */
export function nearestTasks(
  candidate: DedupTaskLike,
  existing: readonly DedupTaskLike[],
  topN = 3,
): NearestTaskMatch[] {
  const cap = Number.isFinite(topN) ? Math.max(0, Math.floor(topN)) : 3;
  if (cap === 0 || !candidate || typeof candidate.id !== "string") return [];

  const candidateTouches = new Set(touchesOf(candidate));
  const candidateTitle = new Set(titleTokens(candidate.title));
  const candidateLabels = labelSet(candidate);
  const total = existing.length;

  // Corpus statistics for the label signal — computed once, shared by every neighbour.
  const labelDocFreq = new Map<string, number>();
  for (const task of existing) {
    for (const label of labelSet(task)) {
      labelDocFreq.set(label, (labelDocFreq.get(label) ?? 0) + 1);
    }
  }

  const matches: NearestTaskMatch[] = [];
  for (const task of existing) {
    if (!task || typeof task.id !== "string" || task.id === candidate.id) continue;

    const touchJ = jaccard(candidateTouches, new Set(touchesOf(task)));
    const titleD = dice(candidateTitle, new Set(titleTokens(task.title)));
    const labelS = total === 0 ? 0 : sharedLabelScore(candidateLabels, labelDocFreq, total);

    const score =
      DEDUP_WEIGHTS.touches * touchJ +
      DEDUP_WEIGHTS.title * titleD +
      DEDUP_WEIGHTS.labels * labelS;
    if (score < DEDUP_MIN_SCORE) continue;

    const parts: string[] = [];
    if (touchJ > 0) parts.push(`touches overlap (jaccard ${touchJ.toFixed(2)})`);
    if (titleD > 0) parts.push(`title tokens overlap (dice ${titleD.toFixed(2)})`);
    if (labelS > 0) parts.push(`shared label(s) (${labelS.toFixed(2)})`);

    matches.push({
      id: task.id,
      score: Math.round(score * 1000) / 1000,
      reason: parts.length > 0 ? parts.join("; ") : "weighted score above threshold",
    });
  }

  matches.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return matches.slice(0, cap);
}
