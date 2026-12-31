// task-schema.mjs — the ONE canonical definition of a quay task's authoring schema (canonical-task-schema unit B1). The validator IS the schema: this module exports pure,
// side-effect-free check functions consumed by BOTH the standalone CLI (task-schema-check.mjs)
// and it0-dod-check.mjs (which imports extractSection from here so section-parsing is shared, not
// forked). There is exactly ONE definition of "schema-conformant" — checkTask() below. This header
// block-comment is the human-readable, generated-FROM-code view of that schema; if the comment and
// the code ever disagree, THE CODE WINS (the comment is regenerable, never a second authoritative
// source doc).
//
// ── Schema view (7 assertions, evaluated only on tasks bearing the marker) ────────────────────────
//
//   Marker (grandfather boundary, FORWARD-ONLY): a task is schema-applicable iff its frontmatter
//   carries `extra.schema: "v1"`. Unmarked tasks (all pre-existing legacy tasks) are reported
//   EXPLICITLY as N/A-legacy — never silently skipped. The marker is stamped by the authoring
//   sources (/quay-directive, OUTER-LOOP SELECT) going forward; no retroactive backfill. The
//   boundary is set by AUTHORSHIP, uniform across directive and milestone-candidate kinds (unlike
//   it0-dod-check.mjs Clause 8's milestone-number>=40 cutover, which only works for milestone-
//   labelled tasks). These are two INDEPENDENT gates by design — see the divergence note below.
//
//   Kind (label-aware): `labels:` contains "directive" → directive; contains "milestone-candidate"
//   → milestone-candidate; else → "other" (treated milestone-strict, fail-closed). ADRs are NOT a
//   task kind — they are a first-class quay object with their own store/validator
//   (packages/quay-native/src/adr-store.js); this validator only ever sees tasks.
//
//   A1 checkProposal          — `## Proposal` present and non-placeholder (real approach text).
//   A2 checkPlan(kind)        — directive: `## Plan` MAY be absent (PASS); if present, well-formed
//                               (`N/A — <reason>` OR a resolving docs/plans/*.md path).
//                               milestone-candidate/other: `## Plan` MUST be present AND well-formed.
//   A3 checkAcceptanceChecklist — `## Acceptance Criteria` present as a GFM checklist (>=1 `- [ ]`/
//                               `- [x]` box), not prose.
//   A4 checkDodChecklist      — `## Definition of Done` present as a GFM checklist referencing the
//                               standard DoD clauses, not prose.
//   A5 checkResolution        — forbids the two concrete Resolution DEFECTS, not the heading itself:
//                               (a) >1 `## Resolution` heading; (b) empty/placeholder body (only
//                               HTML comments / whitespace); (c) bare status-mirror (a lone
//                               `outcome: applied|deferred|pending|rejected` with no evidence). A
//                               not-yet-resolved task with NO `## Resolution` PASSES; a legitimately
//                               resolved task that folds real evidence under `## Resolution` PASSES.
//                               (Decided FIX #5 wording — do NOT "tighten" into a blanket ban.)
//   A6 checkNoScaffolding     — forbids dual-source projection scaffolding: (a) a body line that
//                               STARTS with `Source: `experiments/`; (b) a frontmatter `extra.dirFile`
//                               key (parsed, not grepped); (c) a body `Status mirror:` line whose
//                               whole value is a status word. False-positive-safe: DIR-009/010's
//                               mid-prose / line-wrapped mentions of "Source"/"Status mirror"/"dirFile"
//                               do NOT fire (verified against tasks/DIR-009.md:231, DIR-010.md:121,
//                               and the DIR-028 prose "dirFile" mentions).
//   A7 checkDirectiveSections — directive-kind ONLY: `## Finding` AND `## Requested action` MUST
//                               both be present (required by the /quay-directive authoring template).
//                               milestone-candidate/other: assertion is skipped (PASS vacuously).
//   A9 checkContractSyntax     — REPORT-ONLY (never a FAIL). If a `## Contract` section is present,
//                               its six keys (measure|band|invariant|invoke|control|resume) must be
//                               well-formed: `n/a: <reason>` is a legal value for every key, a blank
//                               value is not; measure/band must declare a NAME; invoke must be a
//                               backtick command. Absent section = INFO (the pre-ratchet baseline).
//                               The five consumer judgments (AC↔measure ref, measure command+field,
//                               invoke verbatim evidence, defect→control, blank-value) live in
//                               task-contract-check.ts — the syntax is defined HERE, shared there.
//   A10 checkDispatchReview    — REPORT-ONLY. `## Dispatch review` format: `reviewer:` (outer|none),
//                               `at:` (ISO), `changed:` (逐条；无则「无」). `reviewer: none` is legal.
//                               Missing section → finding (not a FAIL); malformed → finding.
//
//   NON-GOAL — semantic emptiness: A structural gate cannot detect a syntactically valid but
//   meaningless checklist item (a `- [ ]` box with ≥40 chars of boilerplate passes A3/A4). Closing
//   that gap is irreducibly a human/DoD-audit concern — the DoD audit's job, not this structural
//   gate's. This is an explicit, accepted limitation, NOT an oversight.
//
//   Verdict: applicable && no failures → "PASS"; applicable && >=1 failure → "FAIL"; !applicable →
//   "N/A-legacy" (results = []). Every task produces EXACTLY ONE of {PASS, FAIL, N/A-legacy} — no
//   silent-skip path exists anywhere.
//
//   Boundary-divergence note (B3): the authoring sources stamp `extra.schema:"v1"`. it0-dod-check.mjs
//   Clause 8 still gates on `milestone:M<N>`>=40. These are two INTENTIONALLY-independent boundaries
//   (a marker-based one covering both kinds, a milestone-number one for milestone tasks) — NOT two
//   copies of the assertion logic (checkTask is the single definition; Clause 8 shares only
//   extractSection). A file can be Clause-8-applicable but schema-N/A, or vice-versa; that is
//   accepted, documented here, and does not fork the checks.

const STATUS_WORDS = "pending|resolved|deferred|applied|rejected";

// ── extractSection — SINGLE-SOURCE at the kernel ─────────────────────────────────────────────────
// Task gap-routine-semantic-dedup-scan-extract-section-byte-identical:
// the depth-aware `## Heading` slicer used to exist as this body AND a
// byte-identical twin in packages/quay/src/task-parsing.ts, kept in step only by
// plugin/test/task-parsing-parity.test.mjs. The one definition now lives at
// `packages/quay/src/kernel/extract-section.ts`; this module re-exports it, so every mechanism-layer
// consumer (it0-dod-check / task-status-drift-check / select-tests-for-touches /
// regenerate-backlog-view / ready-pool-check) and the product store resolve the SAME function
// object. Same reduction the sibling `countAcCheckboxes` took in
// task gap-three-pure-judges-kernel-single-def (see its note below). The literal-heading contract
// (escaped `heading`, so `Plan (draft)` matches its own line and an unbalanced `(` cannot throw —
// task gap-extract-section-heading-interpolated-unescaped-into-regexp) is documented at the kernel.
// ⚠ `export { x } from "…"` binds only the EXPORT TABLE, not a local name — and this module CALLS
// extractSection internally (parseTask / checkTouchesPostContent / …). So import for the local
// binding, then re-export the same object (memory: export-alias-binds-the-export-table-not-module-
// scope).
import { extractSection } from "../../packages/quay/src/kernel/extract-section.ts";
export { extractSection };

// ── parseFrontmatterCompletely — SINGLE-SOURCE at the kernel ────────────────────────────────────
// Task gap-routine-semantic-dedup-scan-parse-frontmatter-completely: the complete YAML frontmatter
// parser used to exist as this body AND a byte-identical twin in
// `packages/quay/src/task-parsing.ts`, kept in step only by
// plugin/test/task-parsing-parity.test.mjs. The one definition — `(parseYaml(raw) ?? {})` plus the
// canonical `TaskFrontmatter` schema doc — now lives at
// `packages/quay/src/kernel/frontmatter.ts`; this module imports it (for its OWN readers: parseTask /
// readDependsOn / readGoalAc / statusFromFrontmatter) and re-exports the SAME function object, so
// every mechanism-layer consumer and the product store resolve one definition. Same reduction the
// sibling `extractSection` and `countAcCheckboxes` took (see their notes above/below).

import { parseFrontmatterCompletely } from "../../packages/quay/src/kernel/frontmatter.ts";
export { parseFrontmatterCompletely };
// depends_on precedence (top level wins over the legacy extra.depends_on home) lives with the parser
// at the kernel leaf — the product store's view-model and this layer's parseTask/readDependsOn must
// not keep two copies of it (task gap-abi-task-view-model-omits-depends-on). The array shape is the
// contract of THIS layer's consumers (frontmatterDependsOn → [] for absent); the OrNull shape is the
// ABI view-model's (null = never declared).
import { frontmatterDependsOn } from "../../packages/quay/src/kernel/frontmatter.ts";
export { frontmatterDependsOn, frontmatterDependsOnOrNull } from "../../packages/quay/src/kernel/frontmatter.ts";
// The ONE array normalization (guard → map(String) → filter(Boolean)), reached from the kernel leaf
// instead of re-declared here: this module used to carry a byte-identical private copy of the same
// body (finding `as-string-array`, routine `semantic-dedup-scan`), i.e. an existing export restated.
import { asStringArray } from "../../packages/quay/src/kernel/frontmatter.ts";
export { asStringArray } from "../../packages/quay/src/kernel/frontmatter.ts";
// The ONE dependency-edge judge (done / superseded / blocking) — reached from the kernel leaf, NOT
// re-spelled here: `judgeLandsAfter` (the `lands_after` LANDING dimension) judges its prerequisites
// with the SAME three values the `depends_on` START dimension uses, so a retired prerequisite cannot
// mean one thing to the dispatch gate and another to the landing gate.
import { judgeDeps } from "../../packages/quay/src/kernel/frontmatter.ts";
export { judgeDeps } from "../../packages/quay/src/kernel/frontmatter.ts";
// The ONE regex-literal escaper (kernel leaf via the plugin shim) — replaces an inline escape body in
// the section-heading matcher (finding `escaperegexp-sweep-missed-two`, routine `semantic-dedup-scan`).
import { escapeRegExp } from "./regex-escape.ts";

// ── Projections — the ONE normalization the three readers share (they never re-parse the raw text). ──
export function frontmatterLabels(fm) {
  return asStringArray(fm.labels);
}

export function frontmatterExtra(fm) {
  const e = fm.extra;
  return e && typeof e === "object" && !Array.isArray(e) ? e : {};
}

// depends_on may sit at top level OR nested under extra (gap-readdepends-on-indented-extra-depends-on);
// top level wins when both are present (the canonical home, exposed by task_write's `depends_on` param).
// The rule itself is IMPORTED from the kernel (see the import block above) — this module re-exports it,
// never re-implements it: the native store's view-model reads the same function object.

// goal_ac is a single optional TOP-LEVEL scalar (task→AC linkage, G7). Unlike depends_on (an array of
// prerequisite ids), a task declares AT MOST ONE owning AC — so this is a string, not a list. Absent /
// empty / non-string ⇒ null (缺值 = 未查, 硬规则 6 — "no goal_ac" stays distinguishable from any concrete
// AC id). It is deliberately NOT read from `extra` (the depends_on legacy home) — the G7 field is
// top-level by design (per AC-178: nested-under-extra was the depends_on read-failure lesson).
export function frontmatterGoalAc(fm) {
  const s = fm && typeof fm === "object" && !Array.isArray(fm) ? fm.goal_ac : undefined;
  return typeof s === "string" && s.trim() !== "" ? s.trim() : null;
}

// ── frontmatterDeliveryCriticalSource — the `extra.deliveryCriticalSource` three-state projection
//    (gap-delivery-critical-source-distinction-outer-retired). ──
// The `delivery-critical` label now has TWO legal sources that were previously conflated into a single
// prose claim ("由 outer 按证据打，从不移除"): `evidence` (attached at filing/promotion by the promote
// gate's determination) and `adhoc` (attached by the manager under DIR-130's standing authorization for
// human-priority instructions). This projection makes "which source is THIS label" mechanically readable.
// It is an EXPLICIT THREE-STATE (hard rule 3b): the two concrete sources are returned verbatim, and
// everything else — absent (a legacy task that predates the field) OR an unparseable value — returns the
// DISTINCT `"unknown"` marker, never conflated with either concrete source. Mirrors frontmatterStatus's
// "缺值 = 未查" shape, but as a named third state (the label's absence of a source is a legitimate
// legacy condition, not an error).
export function frontmatterDeliveryCriticalSource(fm) {
  const s = frontmatterExtra(fm).deliveryCriticalSource;
  return s === "evidence" || s === "adhoc" ? s : "unknown";
}

// ── frontmatterStatus — the `status:` projection (same family as frontmatterLabels/frontmatterExtra/
//    frontmatterDependsOn; gap-task-status-parsing-reimplemented-13-sites). ──
// Projects the `status:` scalar from a PARSED frontmatter (the `fm` object the other projections take).
// Absent / empty / non-string ⇒ null (缺值 = 未查, 硬规则 6 — "no status" stays distinguishable from any
// concrete status word, never conflated with an empty string). The raw-text reader is readTaskStatusAtRef
// below, which routes through the single parser (parseFrontmatterCompletely) + THIS projection.
export function frontmatterStatus(fm) {
  const s = fm && typeof fm === "object" && !Array.isArray(fm) ? fm.status : undefined;
  return typeof s === "string" && s.trim() !== "" ? s.trim() : null;
}
//
// ── WRITE-OWNERSHIP SEPARATION (gap-task-file-develop-integration-drift-fan-in-conflicts, AC3) ────
// The frontmatter (which carries `status:`) is owned EXCLUSIVELY by the outer layer (status flips /
// records). The inner task agent only APPENDS body sections (AC checkbox ticks, Evidence, invoke
// records) — it never writes frontmatter. `appendBodySection` is the mechanical enforcement of
// "Evidence 追加，不整体覆盖" (Contract invariant evidence_append_not_overwrite = 1): it edits ONLY
// the body, leaving the frontmatter block byte-for-byte identical, and FAILS CLOSED if the file has
// no frontmatter (cannot guarantee write-ownership). Inner uses this (or the same body-only edit
// discipline) instead of a whole-file rewrite; a whole-file rewrite that changes the frontmatter is
// a write-ownership violation and a fan-in conflict source.
export function appendBodySection(fullText, heading, content) {
  const fmMatch = fullText.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!fmMatch) {
    return { ok: false, reason: "no frontmatter — write-ownership cannot be guaranteed" };
  }
  const frontmatterRaw = fmMatch[1];
  const body = fmMatch[2] ?? "";
  // Prefer appending to the END of an existing section of the same heading; otherwise create it at
  // the end of the body. Never touch the frontmatter block.
  const headingRe = new RegExp(`^##\\s+${escapeRegExp(heading)}\\s*$`, "m");
  let newBody;
  if (headingRe.test(body)) {
    // Section already exists → insert the content at the END of that section (true append: the
    // content lands after the section's current body, before the next heading or EOF).
    const idx = body.search(headingRe);
    const sectionStart = idx;
    const rest = body.slice(sectionStart);
    const nextHeadingRe = /^##\s/m;
    const nextMatch = rest.match(nextHeadingRe);
    // A heading line itself starts with ## — find the NEXT heading AFTER this section's own line.
    let contentEnd = body.length;
    if (nextMatch) {
      const afterOwnHeading = rest.indexOf("\n", 0);
      if (afterOwnHeading >= 0) {
        const nextInRest = rest.slice(afterOwnHeading + 1).match(nextHeadingRe);
        if (nextInRest) contentEnd = sectionStart + afterOwnHeading + 1 + nextInRest.index;
      }
    }
    const before = body.slice(0, contentEnd);
    const after = body.slice(contentEnd);
    // Ensure a blank line separates the appended content from the next heading (markdown hygiene).
    const sep = after.startsWith("\n") ? "" : "\n";
    newBody = `${before.replace(/\s+$/, "")}\n${content.replace(/\s+$/, "")}${sep}\n${after.replace(/^\n+/, "")}`;
  } else {
    const trimmed = body.replace(/\s+$/, "");
    newBody = trimmed ? `${trimmed}\n\n## ${heading}\n\n${content.replace(/\s+$/, "")}\n` : `## ${heading}\n\n${content.replace(/\s+$/, "")}\n`;
  }
  const out = `---\n${frontmatterRaw}\n---\n${newBody}`;
  return { ok: true, fullText: out, frontmatterUnchanged: true };
}

// ── parseTask — delegate to parseFrontmatterCompletely. ──────────────────────────────────────────
// Splits on the first two `---` fences, then reads the COMPLETE frontmatter via the single parser and
// projects the { labels, extra, depends_on } view the schema checks consume. (parseTask only ever READS
// frontmatter; the write-ownership separation above is unchanged — the outer layer owns frontmatter writes.)
// Supported `extra` structures: scalar values AND nested lists/maps (e.g. `extra.depends_on: [a, b]`,
// `extra.meta: { k: v }`). Nested structures round-trip faithfully as arrays/objects — never flattened
// to scalar strings (gap-parseTask-nested-extra-support).
// gap-abi-missing-commit-delete-dependson-primitives: parseTask now ALSO surfaces `depends_on`
// directly (via frontmatterDependsOn — top-level field first, legacy extra-nested form as fallback),
// so consumers no longer need the `extra` escape hatch. readDependsOn() remains for the raw
// frontmatter-string form; both delegate to the same single parser.
export function parseTask(fullText) {
  const fmMatch = fullText.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!fmMatch) {
    return { labels: [], extra: {}, depends_on: [], frontmatterRaw: "", body: fullText };
  }
  const frontmatterRaw = fmMatch[1];
  const body = fmMatch[2];
  const complete = parseFrontmatterCompletely(frontmatterRaw);
  return {
    labels: frontmatterLabels(complete),
    extra: frontmatterExtra(complete),
    depends_on: frontmatterDependsOn(complete),
    goal_ac: frontmatterGoalAc(complete),
    frontmatterRaw,
    body,
  };
}

// ── readDependsOn — delegate to parseFrontmatterCompletely. ──────────────────────────────────────
// The `depends_on:` relation edge for prerequisites (tasks/gap-prerequisite-gates-prose-invisible-to-
// mechanisms). Mirrors the `children:` list shape: flow `depends_on: [a, b]` OR block `depends_on:\n
// - a`; either form may sit at column 0 OR indented under `extra:` (gap-readdepends-on-indented-extra-
// depends-on). A prerequisite expressed ONLY as prose (a `[[task-id]]` wikilink in a "Do not dispatch
// until … lands / 前置" paragraph) is invisible to the mechanism paths — this field is the
// machine-readable home for it. Delegates to the single parser (frontmatterDependsOn reads top-level
// first, then the legacy extra-nested form).
export function readDependsOn(frontmatterRaw) {
  return frontmatterDependsOn(parseFrontmatterCompletely(frontmatterRaw));
}

// ── readGoalAc — the `goal_ac:` raw-frontmatter reader (mirrors readDependsOn). ────────────────────
// Delegates to the single parser (parseFrontmatterCompletely) + the single projection
// (frontmatterGoalAc). null = the task declares no goal AC (缺值 = 未查, 硬规则 6 — distinguishable
// from a concrete AC id, never conflated with an empty string).
export function readGoalAc(frontmatterRaw) {
  return frontmatterGoalAc(parseFrontmatterCompletely(frontmatterRaw));
}

// ── frontmatterLandsAfter / readLandsAfter / judgeLandsAfter — the `lands_after:` LANDING- ─────────
//    prerequisite edge (task gap-depends-on-landing-prerequisite-dimension).
//
// THE DEFECT THIS CLOSES: `depends_on` carries TWO different questions in ONE field — "may this task
// START now?" (dispatch prerequisite) and "may this task's result be MERGED / called done?" (landing
// prerequisite). Because the dispatch gate reads the only relation there is, it must take the STRICTER
// of the two, so every "only the landing needs it" edge serialises a chain that could have run wide.
// measured 2026-12-31 on the 9-node `gap-progress-path-*` sub-DAG / 24 edges: 17 true-start edges,
// 4 LANDING-only edges, 3 redundant — and those 4 landing-only edges squeezed a DAG of width 2 down to
// a dispatched width of 1 (`temporal-corpus ∥ policy-adapters` collapsed to a sequence).
//
// ⛔ WHY THOSE 4 EDGES CANNOT SIMPLY BE DELETED: the constraint is real, it just binds later — the
// adapters do not READ the independent reference, they must PROVE at acceptance time that candidates
// cannot reach it. Dropping the edge would make 「尚未隔离」 and 「参考根本不存在」 the same observation
// (硬规则 3b): a negative control that passes for the wrong reason. The fix is therefore to give the
// landing half its OWN relation, never to widen the hole.
//
// THE THREE STATES (硬规则 3b — 读不懂 must not share a shape with 合格):
//   absent    — the field is not declared (or is null). No landing constraint. This is the ONLY state
//               that means "nothing to wait for".
//   declared  — an ARRAY of non-empty id strings (possibly empty: `lands_after: []` declares the
//               relation and constrains nothing — behaviorally identical to `absent`, per AC4).
//   malformed — the key is present but is NOT an array of non-empty strings (a scalar, a map, a list
//               carrying a non-string). A value this layer cannot READ must never be reported as
//               "no constraint": that would turn a typo into a silently-dropped prerequisite.
export type LandsAfterReading =
  | { status: "absent"; ids: string[]; malformed: null }
  | { status: "declared"; ids: string[]; malformed: null }
  | { status: "malformed"; ids: string[]; malformed: string };

/** Project the `lands_after:` LANDING-prerequisite edge from a PARSED frontmatter.
 *  Top-level only — unlike `depends_on` there is NO legacy nested home to fall back to: this field
 *  was born after the top-level rule, so a nested declaration is not "an old spelling", it is an
 *  unreadable value (⇒ `malformed`, fail-closed). */
export function frontmatterLandsAfter(fm): LandsAfterReading {
  const record = fm && typeof fm === "object" && !Array.isArray(fm) ? (fm as Record<string, unknown>) : {};
  const v = record.lands_after;
  if (v === undefined || v === null) {
    // A NESTED `extra: { lands_after: [...] }` is NOT an old spelling of this field (the field was
    // born after the top-level rule) — it is a declaration this reader cannot honour. Reporting it as
    // `absent` would turn a mis-placed relation into "no landing constraint at all", the exact silent
    // degradation this whole entry point fails closed against. It is surfaced as `malformed` instead.
    const nested = record.extra && typeof record.extra === "object" && !Array.isArray(record.extra)
      ? (record.extra as Record<string, unknown>).lands_after
      : undefined;
    if (nested !== undefined && nested !== null) {
      return {
        status: "malformed",
        ids: [],
        malformed: "lands_after is nested under extra — it is a TOP-LEVEL relation (move it to column 0)",
      };
    }
    return { status: "absent", ids: [], malformed: null };
  }
  if (!Array.isArray(v)) {
    const kind = Array.isArray(v) ? "array" : typeof v === "object" ? "map" : typeof v;
    return { status: "malformed", ids: [], malformed: `lands_after is a ${kind}, not a list of task ids` };
  }
  const ids: string[] = [];
  for (const [i, entry] of v.entries()) {
    if (typeof entry !== "string" || entry.trim() === "") {
      return { status: "malformed", ids: [], malformed: `lands_after[${i}] is not a non-empty task id` };
    }
    ids.push(entry.trim());
  }
  return { status: "declared", ids, malformed: null };
}

/** The `lands_after:` raw-frontmatter reader (mirrors readDependsOn / readGoalAc). */
export function readLandsAfter(frontmatterRaw): LandsAfterReading {
  return frontmatterLandsAfter(parseFrontmatterCompletely(frontmatterRaw));
}

/** A whole-`lands_after` judgment — the SAME three-value dependency judge the start-side relation
 *  uses (`judgeDeps`: done / superseded / blocking), plus the `malformed` arm the start side has no
 *  equivalent for. One judge, two dimensions: a retired prerequisite (`superseded`) does not block a
 *  landing for exactly the reason it does not block a dispatch, and an UNREADABLE one
 *  (missing id ⇒ `statusOf` returns null) blocks both (fail-closed).
 *
 *  ⚠️ `ready` here answers ONLY the landing question. It is NOT a dispatch verdict — a caller that
 *  gates START on this ordering has re-created the very conflation this field exists to remove. */
export interface LandingPrereqReadiness {
  /** The relation's own state — `absent` / `declared` / `malformed` (never a bare boolean). */
  status: "absent" | "declared" | "malformed";
  /** The declared ids, verbatim. */
  landsAfter: string[];
  /** False when the value is unreadable OR any prerequisite has not landed. */
  ready: boolean;
  /** Prerequisites that already landed. */
  doneLands: string[];
  /** Prerequisites retired by a human ruling (terminal; does NOT block, ⛔ not `done`). */
  supersededLands: string[];
  /** Prerequisites still open / unreadable — the fail-closed set. */
  blockingLands: string[];
  /** Why this relation cannot be satisfied right now; null when `ready`. */
  malformed: string | null;
  /** One-line, name-the-prerequisite reason; null when `ready`. */
  reason: string | null;
}

/** Judge a `lands_after` reading against a status source. `statusOf` returns the prerequisite's
 *  status word, or null when it cannot be read (⛔ a dependency whose status is unreadable is NOT
 *  satisfied — 缺值 = 未查, 硬规则 6). Empty ids (absent OR `lands_after: []`) ⇒ ready, both alike. */
export function judgeLandsAfter(
  reading: LandsAfterReading,
  statusOf: (taskId: string) => string | null,
): LandingPrereqReadiness {
  const judged = judgeDeps(reading.ids, statusOf);
  const malformed = reading.malformed;
  const ready = malformed === null && judged.ready;
  const reason = malformed !== null
    ? `lands_after unreadable (${malformed}) — a value this layer cannot read is ⛔ not "no constraint"`
    : judged.blockingDeps.length > 0
      ? `lands_after prerequisite(s) have not landed: ${judged.blockingDeps.join(", ")}`
      : null;
  return {
    status: reading.status,
    landsAfter: reading.ids,
    ready,
    doneLands: judged.doneDeps,
    supersededLands: judged.supersededDeps,
    blockingLands: judged.blockingDeps,
    malformed,
    reason,
  };
}

// ── readFrontField — the ONE raw-frontmatter single-field reader
//    (gap-routine-semantic-dedup-scan-read-front-field-divergent). ──
// Formerly two hand-kept twins in ready-pool-check.ts and slot-refill.ts, differing only in whether the
// field name was escaped before interpolation into the regex — slot-refill interpolated it RAW,
// ready-pool-check escaped it (its copy carried the comment pointing at the extractSection rule,
// gap-extract-section-heading-interpolated-unescaped-into-regexp). Both now resolve to THIS single
// definition: the key IS escaped (the same metacharacter-literal rule as extractSection), so a field
// name containing regex metacharacters is matched literally. All current callers pass plain field names
// (`status` / `role` / `parent`), so escaping is a no-op for them — the merge removes the divergence,
// not their behavior.
export function readFrontField(frontmatterRaw, key) {
  const m = frontmatterRaw.match(new RegExp(`^${escapeRegExp(key)}:\\s*(\\S+)`, "m"));
  return m ? m[1].replace(/^["']|["']$/g, "") : null;
}

// ── readTaskStatusAtRef / fetchTaskStatusAtRef — the ONE status-at-a-ref reader (sync + async variant),
//    gap-task-status-parsing-reimplemented-13-sites. ──
// Formerly VERBATIM-COPIED 3× (driver-filters.ts, ready-pool-check.ts, worker-driver.ts async) with zero
// shared import — ready-pool-check.ts even acknowledged "worker-driver.ts's async readTaskStatusAtRef is
// the same judgment". Reads `<ref>:tasks/<taskId>.md` via `git show`, then projects `status:` through the
// single parser (parseFrontmatterCompletely) + single projection (frontmatterStatus) — there is no second
// status reader to drift out of sync. null when the ref/path is absent, git fails, or the frontmatter is
// unreadable (缺值 = 未查, 硬规则 6 — "no status" stays distinguishable from any concrete status word).
import { execFile, execFileSync } from "node:child_process";

/** The ONE status projection over a raw task file — shared with the batched dependency prefetch
 *  (ready-pool-check primes the memo from `readTaskFilesAtRefBatch`'s raw blobs through THIS, so the
 *  primed answers and the single `git show` answers cannot disagree). */
export function statusFromTaskFileRaw(raw) {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fmMatch) return null;
  return frontmatterStatus(parseFrontmatterCompletely(fmMatch[1]));
}

// ── CONTENT-ADDRESSED MEMO (gap-ready-pool-apply-zero-promotion-fixed-overhead C2) ────────────────
//
// THE MEASURED DEFECT (2026-12-18, same-input sandbox, 3,582 task files): `ready-pool-check --apply`
// paid 2.55 s with `applied_promotions=0`, while the read-only `--json` paid 0.14 s. The spy counted
// 7,169 `git show <ref>:tasks/<id>.md` spawns, the same path repeated up to 1,085 times — every
// answer was already known and re-spawned.
//
// WHY THE CACHE KEY IS THE RESOLVED OID, NOT THE REF NAME: a ref's content MOVES inside one process
// (a promotion commits; the semantic sync commits). A name-keyed memo answers the second call with
// the tree the ref had at the FIRST call — the exact trap already documented next to ready-pool-check's
// ref-tree veto (`ready-pool-check.ts` "⛔ The set is NOT memoized at module scope, and NOT keyed by
// the ref NAME"). The oid IS the content identity, so `(root, refOid, taskId)` can never serve a
// status from a different tree.
//
// ── Why a SNAPSHOT instead of a name→oid cache ─────────────────────────────────────────────────────
// Resolving the oid costs one `rev-parse`. Paying it per read would trade 1 spawn for 2, so callers
// that read MANY statuses in one pass open a snapshot (`beginTaskStatusRefSnapshot`): the ref is
// pinned to the oid it had when the pass started, and every read inside the pass is free. The window
// must be one in which the ref provably cannot move — `analyzeTasks` (pure derivation; its writes
// happen after) and `collectStatusAlignments` (read-only scan before the merge). Both close it in a
// `finally`. Outside a snapshot each read pays its own `rev-parse`: still SOUND (never stale), just
// not amortized.
const REF_OID_SNAPSHOT = new Map<string, string | null>(); // `${root}\0${ref}` → pinned oid
const TASK_STATUS_MEMO = new Map<string, string | null>(); // `${root}\0${refOid}\0${taskId}` → status
// Bound on the memo: a resident driver (worker-driver) can see many ref oids over days. The cap is an
// ENTRY COUNT (not a clock/byte literal — hard rule 4 推论二): on overflow the whole map is dropped,
// which costs re-reads and can never serve a wrong answer.
const TASK_STATUS_MEMO_MAX_ENTRIES = 200_000;

const TASK_STATUS_STATS = {
  calls: 0,        // status reads of `tasks/<id>.md` at a resolved ref (hits + misses; BOTH entry points)
  hits: 0,         // answered from the memo (zero git spawn)
  misses: 0,       // had to read the blob
  unresolved: 0,   // the ref itself did not resolve (⇒ null, never a fabricated status)
  refSpawns: 0,    // `git rev-parse` spawned to resolve a ref
  readSpawns: 0,   // `git show` spawned to read a task file
  batchIds: 0,     // task ids primed in ONE `git cat-file --batch` (0 spawns per id)
};

function refOidCacheKey(root, ref) {
  return `${root}\u0000${ref}`;
}

function statusMemoKey(root, oid, taskId) {
  return `${root}\u0000${oid}\u0000${taskId}`;
}

/** Resolve `ref` to its object id — ONE `git rev-parse --verify`, unless the ref is pinned by an open
 *  snapshot (zero spawns). null when the ref does not resolve (读不懂 ⇒ null, ⛔ never a status word). */
export function resolveTaskStatusRefOid(root, ref) {
  const key = refOidCacheKey(root, ref);
  if (REF_OID_SNAPSHOT.has(key)) return REF_OID_SNAPSHOT.get(key);
  TASK_STATUS_STATS.refSpawns += 1;
  try {
    const out = execFileSync("git", ["-C", root, "rev-parse", "--verify", ref], {
      timeout: 30_000,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

/** Pin `refs` to the oid they carry NOW, for the duration of one read-only pass. Reads inside the
 *  pass resolve the ref with zero spawns; the pin is `(root, ref)`, while the CONTENT memo key stays
 *  `(root, refOid, taskId)` — a move after the pass is therefore observed, never hidden. */
export function beginTaskStatusRefSnapshot(root, refs) {
  for (const ref of refs) {
    if (!ref) continue;
    const key = refOidCacheKey(root, ref);
    if (REF_OID_SNAPSHOT.has(key)) continue;
    REF_OID_SNAPSHOT.set(key, resolveTaskStatusRefOid(root, ref));
  }
}

/** Drop this root's pins (in a `finally` — a pin outliving its pass is the one way this memo could
 *  answer from a tree the caller has since moved). */
export function endTaskStatusRefSnapshot(root) {
  const prefix = `${root}\u0000`;
  for (const key of REF_OID_SNAPSHOT.keys()) if (key.startsWith(prefix)) REF_OID_SNAPSHOT.delete(key);
}

/** Drop every memo entry (and pin) for `root`, or for every root when omitted. Only needed when a
 *  caller moves refs while a snapshot is open; the content memo itself is oid-keyed and cannot go
 *  stale. */
export function invalidateTaskStatusAtRefCache(root = null) {
  if (root === null) {
    REF_OID_SNAPSHOT.clear();
    TASK_STATUS_MEMO.clear();
    return;
  }
  endTaskStatusRefSnapshot(root);
  const prefix = `${root}\u0000`;
  for (const key of TASK_STATUS_MEMO.keys()) if (key.startsWith(prefix)) TASK_STATUS_MEMO.delete(key);
}

function memoizeStatus(key, status) {
  if (TASK_STATUS_MEMO.size >= TASK_STATUS_MEMO_MAX_ENTRIES) TASK_STATUS_MEMO.clear();
  TASK_STATUS_MEMO.set(key, status);
}

/** Read `tasks/<taskId>.md` at an ALREADY-RESOLVED oid (the content-addressed half of
 *  `readTaskStatusAtRef`). Batch-priming callers use this directly so a whole dependency set costs
 *  ONE `git cat-file --batch` instead of one `git show` per dependency. */
export function readTaskStatusAtOid(root, oid, taskId) {
  if (oid === null || oid === undefined) return null;
  TASK_STATUS_STATS.calls += 1;
  const key = statusMemoKey(root, oid, taskId);
  if (TASK_STATUS_MEMO.has(key)) {
    TASK_STATUS_STATS.hits += 1;
    return TASK_STATUS_MEMO.get(key);
  }
  TASK_STATUS_STATS.misses += 1;
  TASK_STATUS_STATS.readSpawns += 1;
  let raw;
  try {
    raw = execFileSync("git", ["-C", root, "show", `${oid}:tasks/${taskId}.md`], {
      timeout: 30_000,
      stdio: ["ignore", "pipe", "ignore"],
    }).toString("utf8");
  } catch {
    memoizeStatus(key, null);
    return null;
  }
  const status = statusFromTaskFileRaw(raw);
  memoizeStatus(key, status);
  return status;
}

/** Prime the memo from a batched read: `entries` are `[taskId, status]` pairs whose statuses the
 *  caller obtained in ONE `git cat-file --batch` (ready-pool-check's `readTaskFilesAtRefBatch`).
 *  A missing id MUST be primed as null — that is the "absent at this ref" answer, and priming it
 *  keeps the per-dep fallback from spawning a doomed `git show`. Returns the count primed, or 0 when
 *  the ref does not resolve (nothing is stored — ⛔ never a fabricated answer). */
export function primeTaskStatusAtRefCache(root, ref, entries) {
  const oid = resolveTaskStatusRefOid(root, ref);
  if (oid === null) return 0;
  let primed = 0;
  for (const [taskId, status] of entries) {
    memoizeStatus(statusMemoKey(root, oid, taskId), status ?? null);
    primed += 1;
  }
  TASK_STATUS_STATS.batchIds += primed;
  return primed;
}

/** The readings the A/B carrier (`.quay/ready-pool-apply-overhead-ab.json`) consumes: how many status
 *  reads were answered, how many of them cost a spawn, and how many `rev-parse` / `show` spawns the
 *  reader paid. Pure counter read — recording it never changes behavior. */
export function taskStatusAtRefStats() {
  return { ...TASK_STATUS_STATS, gitSpawns: TASK_STATUS_STATS.refSpawns + TASK_STATUS_STATS.readSpawns };
}

/** Test seam: zero the counters without touching the memo. */
export function resetTaskStatusAtRefStats() {
  for (const key of Object.keys(TASK_STATUS_STATS)) TASK_STATUS_STATS[key] = 0;
}

export function readTaskStatusAtRef(root, ref, taskId) {
  const oid = resolveTaskStatusRefOid(root, ref);
  if (oid === null) {
    TASK_STATUS_STATS.unresolved += 1;
    return null;
  }
  return readTaskStatusAtOid(root, oid, taskId);
}

// Async variant of readTaskStatusAtRef (same judgment, promise form) — worker-driver's resident loop
// calls this (its former private async reader of the same name); the loop must NOT block on
// execFileSync (AC4).
export async function fetchTaskStatusAtRef(root, ref, taskId) {
  let raw;
  try {
    raw = await new Promise((resolve, reject) => {
      execFile("git", ["-C", root, "show", `${ref}:tasks/${taskId}.md`], { timeout: 30_000, encoding: "utf8" }, (err, stdout) => {
        if (err) return reject(err);
        resolve(stdout);
      });
    });
  } catch {
    return null;
  }
  return statusFromTaskFileRaw(raw);
}

// ── Marker read (canonical grandfather boundary). ─────────────────────────────────────────────────
export function hasSchemaMarker(task) {
  return task.extra && task.extra.schema === "v1";
}

// ── Kind classification (label-aware). ────────────────────────────────────────────────────────────
// DIR-122: `gap` is checked BEFORE `milestone-candidate` because a well-formed gap/defect task
// commonly carries BOTH labels (e.g. `labels: [gap, defect, milestone-candidate]`) once it's
// SELECTed for a milestone — the lighter, gap-proportionate assertion set must still apply to it,
// not the heavier milestone-candidate one (which would wrongly demand a full `## Proposal`).
export function classifyKind(task) {
  const labels = task.labels || [];
  if (labels.includes("directive")) return "directive";
  if (labels.includes("gap")) return "gap";
  if (labels.includes("milestone-candidate")) return "milestone-candidate";
  return "other";
}

// NOTE: ADRs are NOT tasks and are NOT validated here. They are a first-class quay
// object kind (packages/quay-native/src/adr-store.js — decision lifecycle, its own
// store under adr/), reached via the Provider ABI. An earlier stopgap added a
// `kind=adr` branch to THIS task validator (ADRs-as-label:adr-tasks); that conflation
// was retired when the first-class ADR kind landed (E1). Do not re-add it — an ADR
// is never a task.

// ── Assertion A1: Proposal present and non-placeholder. ───────────────────────────────────────────
export function checkProposal(task) {
  const sec = extractSection(task.body, "Proposal");
  if (sec === null) {
    return { ok: false, code: "proposal-missing", message: "no '## Proposal' section found in the task body" };
  }
  const trimmed = sec.trim();
  const placeholderRe = /^\s*(TBD|TODO|N\/A|xxx|\.\.\.)?\s*$/i;
  if (placeholderRe.test(trimmed) || trimmed.length < 40) {
    return { ok: false, code: "proposal-placeholder", message: "'## Proposal' is empty/placeholder-only (needs real approach text, not a stub)" };
  }
  return { ok: true, code: "proposal-present", message: `'## Proposal' present (${trimmed.length} chars)` };
}

// ── Assertion A2: Plan requirement (label-aware). ─────────────────────────────────────────────────
// Well-formedness (naRe + docs/plans path) reuses it0-dod-check.mjs Clause 8's exact rule.
export function checkPlan(task, kind) {
  const sec = extractSection(task.body, "Plan");
  if (sec === null) {
    if (kind === "directive" || kind === "gap") {
      return { ok: true, code: "plan-absent-ok", message: `'## Plan' absent — allowed for kind=${kind}` };
    }
    return { ok: false, code: "plan-required-for-milestone", message: `'## Plan' required for kind=${kind} but not found` };
  }
  const body = sec.trim();
  const naRe = /^\s*N\/A\s*[—\-:]\s*\S+/i;
  const planPathMatches = [...body.matchAll(/docs\/plans\/[A-Za-z0-9._\/-]*\.md/g)].map((m) => m[0]);
  if (planPathMatches.length > 0 || naRe.test(body)) {
    return { ok: true, code: "plan-wellformed", message: "'## Plan' well-formed (N/A-with-reason or docs/plans/*.md ref)" };
  }
  return { ok: false, code: "plan-malformed", message: "'## Plan' present but neither 'N/A — <reason>' nor a docs/plans/*.md reference" };
}

// ── Assertion A3: Acceptance Criteria is a GFM checklist. ─────────────────────────────────────────
// Reuses it0-dod-check.mjs Clause 0's exact checklist-box regexes (box detection, not prose).
const UNCHECKED_BOX_RE = /^\s*[-*]\s+\[\s\]\s+(\S.*)$/;
const CHECKED_BOX_RE = /^\s*[-*]\s+\[[xX]\]\s+(\S.*)$/;

// Exported (DIR-117 iteration-2 item 3): milestone-preparation-check.ts's structural Plan
// validation reuses this SAME box-counting logic to derive a task's real AC-item count — never a
// second, drift-prone reimplementation of the checklist-box regexes.
export function countBoxes(sectionBody) {
  const lines = sectionBody.split(/\r?\n/);
  const unchecked = lines.filter((l) => UNCHECKED_BOX_RE.test(l)).length;
  const checked = lines.filter((l) => CHECKED_BOX_RE.test(l)).length;
  return { unchecked, checked, total: unchecked + checked };
}

// ── AC checkbox matching — SINGLE-SOURCE (gap-ac-checkbox-counting-four-counters-drifted) ────────
// "数任务体里的 AC/DoD 复选框" 这个判定曾有 4 个零共享 import 的独立实现（countAcCheckboxes /
// checkedAcCount / readAcCheckState / task-ac-carryover-check 的勾选提取），并已产生行为分歧：
// countAcCheckboxes 把 `- [~]`（部分完成）计入 total 但算未勾，而 worker-driver 的 readAcCheckState
// 正则完全看不见 `[~]` ⇒ 同一任务文件在两个计数器下得到不同 total。此函数是复选框匹配的单一实现，
// 其余 3 处（stale-ready-audit / worker-driver / task-ac-carryover-check）与 task-status-drift-check
// 的重导出全部改为调用它；`[~]` 语义以此为准（计入 total、算未勾）。
//
// 与 packages/quay/src/task-parsing.ts 的 product 层共用同一实现：唯一真身在
// `packages/quay/src/kernel/ac-checkbox-count.ts`（task gap-three-pure-judges-kernel-single-def, AC-909），
// 本文件在此 re-export 它，所以 `./task-schema.ts` 的既有 import 面（stale-ready-audit /
// worker-driver / task-ac-carryover-check / task-status-drift-check / slot-refill / ready-pool-check）
// 全部不变。机制层可以静态 import `packages/quay/src/**` —— build-plugin-dist 的
// `coreSrcAliasPlugin` 会按后缀把 specifier 重指向真实 Core 源树并 INLINE 进 `dist/*.js`（先例：
// ready-pool-check.ts 静态 import kernel/task-shape-artifacts.ts 并随 dist 出货）。此前「机制层到不了
// packages/ 源树」的说法已过期，不是事实。
export { countAcCheckboxes } from "../../packages/quay/src/kernel/ac-checkbox-count.ts";

export function checkAcceptanceChecklist(task) {
  const sec = extractSection(task.body, "Acceptance Criteria");
  if (sec === null) {
    return { ok: false, code: "ac-missing", message: "no '## Acceptance Criteria' section found" };
  }
  const { total } = countBoxes(sec);
  if (total === 0) {
    return { ok: false, code: "ac-not-checklist", message: "'## Acceptance Criteria' is prose, not a GFM checklist (needs >=1 `- [ ]`/`- [x]` box)" };
  }
  return { ok: true, code: "ac-checklist", message: `'## Acceptance Criteria' is a checklist (${total} box(es))` };
}

// ── Assertion A4: Definition of Done is a GFM checklist referencing the standard clauses. ─────────
export function checkDodChecklist(task) {
  const sec = extractSection(task.body, "Definition of Done");
  if (sec === null) {
    return { ok: false, code: "dod-missing", message: "no '## Definition of Done' section found" };
  }
  const { total } = countBoxes(sec);
  if (total === 0) {
    return { ok: false, code: "dod-not-checklist", message: "'## Definition of Done' is prose, not a GFM checklist (needs >=1 `- [ ]`/`- [x]` box)" };
  }
  const dodRefRe = /(standard|inherited-core|five clauses|clause\s*[0-9]|meta-enforcer)/i;
  if (!dodRefRe.test(sec)) {
    return { ok: false, code: "dod-no-standard-ref", message: "'## Definition of Done' does not reference the standard DoD (inherited-core / the standard clauses)" };
  }
  return { ok: true, code: "dod-checklist", message: `'## Definition of Done' is a checklist referencing the standard (${total} box(es))` };
}

// ── Assertion A5: Resolution — forbids dup / empty-placeholder / bare-status-mirror shapes. ───────
export function checkResolution(task) {
  const body = task.body;
  const headingCount = (body.match(/^##\s+Resolution\s*$/gim) || []).length;
  if (headingCount > 1) {
    return { ok: false, code: "resolution-duplicate", message: `${headingCount} '## Resolution' headings found (exactly one, or none, allowed)` };
  }
  if (headingCount === 0) {
    return { ok: true, code: "resolution-absent-ok", message: "no '## Resolution' section (not-yet-resolved is fine)" };
  }
  const sec = extractSection(body, "Resolution") || "";
  const stripped = sec.replace(/<!--[\s\S]*?-->/g, "").trim();
  if (stripped.length === 0) {
    return { ok: false, code: "resolution-empty", message: "'## Resolution' is empty/placeholder-only (an empty stub like `<!-- filled at close -->` is forbidden)" };
  }
  // Bare status-mirror: a lone `outcome: <status>` (optionally as a `-` bullet) with no substantive
  // evidence. Strip the leading outcome token; if <40 non-ws chars remain AND no evidence keyword
  // anywhere in the section, it is a bare status mirror.
  const outcomeRe = new RegExp(`^\\s*-?\\s*outcome:\\s*(${STATUS_WORDS})\\b`, "im");
  if (outcomeRe.test(stripped)) {
    const withoutOutcome = stripped.replace(outcomeRe, "").replace(/[-\s]/g, "");
    const hasEvidence = /\b(evidence|audit|diffstat|net\s*-?\d|round-trip|verified|renders?|commit|PR-\d|log|GateEvent)\b/i.test(stripped);
    if (withoutOutcome.length < 40 && !hasEvidence) {
      return { ok: false, code: "resolution-status-mirror", message: "'## Resolution' is a bare status mirror (a lone `outcome: <status>` with no evidence) — evidence belongs in `## Execution record` or folded into a real Resolution" };
    }
  }
  return { ok: true, code: "resolution-wellformed", message: "'## Resolution' present with substantive content" };
}

// ── Assertion A6: No projection scaffolding (false-positive-safe). ───────────────────────────────
const SOURCE_SCAFFOLD_RE = /^Source:\s*`experiments\//m;
// Status-mirror scaffolding: a WHOLE line that is `Status mirror:` followed only by a status word
// (optionally back-ticked). This is the robust form (plan-check must-fix 1): it does NOT fire on
// DIR-009.md:231 (`Status mirror: ` body line). Design the`) or DIR-010.md:121 (`Status mirror: `
// is stuck at `pending` while...`), whose lines end in prose, not a lone status word.
const STATUS_MIRROR_RE = new RegExp(`^Status mirror:\\s*\`?(${STATUS_WORDS})\`?\\s*$`, "im");

export function checkNoScaffolding(task) {
  const hits = [];
  const srcMatch = task.body.match(SOURCE_SCAFFOLD_RE);
  if (srcMatch) hits.push({ code: "scaffolding-source-line", what: `leading Source-line: "${srcMatch[0].trim()}…"` });
  if (task.extra && typeof task.extra.dirFile !== "undefined") {
    hits.push({ code: "scaffolding-dirfile", what: `frontmatter extra.dirFile: "${task.extra.dirFile}"` });
  }
  const smMatch = task.body.match(STATUS_MIRROR_RE);
  if (smMatch) hits.push({ code: "scaffolding-status-mirror", what: `Status-mirror line: "${smMatch[0].trim()}"` });

  if (hits.length === 0) {
    return { ok: true, code: "no-scaffolding", message: "no projection scaffolding (no Source: line, no extra.dirFile, no Status mirror: line)" };
  }
  // Report the first hit's code but name ALL that fired in the message.
  return { ok: false, code: hits[0].code, message: `projection scaffolding present — ${hits.map((h) => h.what).join("; ")}` };
}

// ── Assertion A7: Directive sections — Finding + Requested action required for directive kind. ────
// The /quay-directive authoring template mandates both `## Finding` and `## Requested action`.
// For milestone-candidate/other kinds, this assertion is vacuously skipped (returns ok:true).
export function checkDirectiveSections(task, kind) {
  if (kind !== "directive") {
    return { ok: true, code: "directive-sections-na", message: `kind=${kind}: A7 directive-sections check not applicable` };
  }
  const findingSec = extractSection(task.body, "Finding");
  const requestedSec = extractSection(task.body, "Requested action");
  const missing = [];
  if (findingSec === null) missing.push("'## Finding'");
  if (requestedSec === null) missing.push("'## Requested action'");
  if (missing.length > 0) {
    return { ok: false, code: "directive-sections-missing", message: `directive task is missing required section(s): ${missing.join(", ")} (required by the /quay-directive authoring template)` };
  }
  return { ok: true, code: "directive-sections-present", message: "'## Finding' and '## Requested action' both present" };
}

// ── Assertion set B (kind=gap only, DIR-122): a lightweight tier proportionate to a gap task's
// typical size. `## Finding` plays the role `## Proposal` plays for directives (problem framing +
// root cause — already the de facto convention every well-formed gap task follows); `## Requested
// action` plays the role a Proposal's "chosen mechanism" plays. No dual-author/adjudication/
// multi-round Plan-check machinery — that stays DIR-117's directive-class domain.
import { checkWiringCoverage } from "./wiring-coverage-check.ts";

// The role each required gap section plays, and what a substantive body for it must contain.
// Kept per-section (not derived from the heading) because these are the only two strings that
// legitimately differ between the checks — everything else is shared in ONE body below.
const GAP_SECTION_HINTS = {
  "Finding": {
    missing: "plays the role '## Proposal' plays for directives — problem framing + root cause",
    placeholder: "needs real problem framing + root cause, not a stub",
  },
  "Requested action": {
    missing: "plays the role a Proposal's chosen mechanism plays",
    placeholder: "needs a real chosen mechanism, not a stub",
  },
};

// SINGLE BODY for both gap-tier section-presence checks. `section` is the `## ` heading to
// extract, `codePrefix` the assertion-code stem (`<prefix>-missing|placeholder|present`); the
// per-section role wording comes from GAP_SECTION_HINTS. Extracted from two byte-identical
// checks that differed only in heading + code prefix (archguard dup 0bdbac73a819ef6f) — both
// exports below are thin wrappers, and every code/message they return is unchanged.
export function checkRequiredSection(task, section, codePrefix) {
  const hints = GAP_SECTION_HINTS[section];
  if (!hints) throw new Error(`checkRequiredSection: no hints registered for section '${section}'`);
  const sec = extractSection(task.body, section);
  if (sec === null) {
    return { ok: false, code: `${codePrefix}-missing`, message: `no '## ${section}' section found (${hints.missing})` };
  }
  const trimmed = sec.trim();
  if (trimmed.length < 40) {
    return { ok: false, code: `${codePrefix}-placeholder`, message: `'## ${section}' is empty/placeholder-only (${hints.placeholder})` };
  }
  return { ok: true, code: `${codePrefix}-present`, message: `'## ${section}' present (${trimmed.length} chars)` };
}

export function checkGapFinding(task) {
  return checkRequiredSection(task, "Finding", "gap-finding");
}

export function checkGapRequestedAction(task) {
  return checkRequiredSection(task, "Requested action", "gap-requested-action");
}

// Mechanism-claim wiring coverage, applied to `## Requested action` (the gap-task analogue of
// DIR-117's `## Proposal`-side check) — SAME underlying implementation
// (wiring-coverage-check.ts), different source section, per DIR-122's own AC ("does not weaken or
// duplicate DIR-117's check — the two share the same underlying concept/implementation applied to
// different sections").
export function checkGapWiringCoverage(task) {
  const requestedAction = extractSection(task.body, "Requested action") || "";
  const ac = extractSection(task.body, "Acceptance Criteria") || "";
  return checkWiringCoverage(requestedAction, ac);
}

// ── Assertion A8: Touches declaration — must be present & well-formed on execution-type tasks. ──────
// Import isOverbroadDeclaration from the single-source module (ADR-004).
import { isOverbroadDeclaration } from "./touches-orthogonality-check.ts";
// SINGLE-SOURCE (gap-task-body-has-n-parsers-and-no-authority): the ONE Touches bullet parser.
// The validator's glob extraction delegates here too — there is no separate inline parse.
import { parseTouchEntries } from "./touches-parser.ts";
// The judgement's CODE is named in ONE place (the kernel's JUDGEMENT table, rendered by
// `quay task create --help`) — this validator emits it by reference instead of re-typing the
// literal, so the code a task file fails on and the code the help documents cannot drift
// (task gap-touches-judgement-codes-author-surface).
import { TOUCHES_JUDGEMENT_CODE_OVERBROAD } from "../../packages/quay/src/domain/touches-annotation.ts";

// TYPE_EXEC_RE matches a `type: execution` line in the charter body (same regex as
// concurrent-batch-scheduler.ts's parseCandidate, for determinism).
const TYPE_EXEC_RE = /^\s*\*{0,2}type\*{0,2}\s*:\s*\*{0,2}\s*`?execution`?/im;

export function checkTouches(task, kind) {
  // Read type from body text (charter convention: `type: execution`).
  const isExec = TYPE_EXEC_RE.test(task.body);
  const sec = extractSection(task.body, "Touches");
  if (!isExec) {
    // DIR-113 item 2: a milestone-candidate task (not a charter — charters use `isExec` above)
    // with NEITHER a manually-declared NOR an auto-derived `## Touches` section gets a SOFT
    // (warn, non-blocking) note — select-preflight.ts's pre-charter orthogonality pass (DIR-113
    // item 3) has nothing to work with for this candidate until one exists. Both manual and
    // auto-derived declarations render the same `## Touches` heading (auto-derived is
    // distinguished only by an "(auto-derived, unverified…)" annotation in the body, per
    // derive-touches-heuristic.ts's renderTouchesSection) — so "heading absent" correctly covers
    // "neither kind present" without needing to parse the annotation.
    if ((kind === "milestone-candidate" || kind === "gap") && sec === null) {
      return {
        ok: true,
        code: "touches-absent-milestone-candidate",
        message: `INFO: ${kind} task has no '## Touches' (manual or auto-derived) — the pre-charter orthogonality scheduler has no hint for this candidate and will treat it conservatively`,
      };
    }
    // Non-execution types (learning, methodology, discovery, etc.): skip vacuously.
    return { ok: true, code: "touches-na", message: "type is not execution — ## Touches check not applicable" };
  }
  if (sec === null) {
    // INFO only — execution-type task without ## Touches can still run serial.
    return { ok: true, code: "touches-absent-info", message: "INFO: type:execution but no '## Touches' section — task can run serial but CANNOT be batched concurrently" };
  }
  // Parse glob lines from the ## Touches section (bullet list: `- <glob>` or `* <glob>`).
  // SINGLE-SOURCE: parseTouchEntries is the ONE shared Touches bullet parser — the validator does
  // NOT carry its own copy. The old inline parse only stripped backticks when BOTH ends were
  // backticked, so `` - `foo.ts` (new) `` stayed a single weird glob `"`foo.ts` (new)"`; the shared
  // parser strips quotes/backticks before AND after the trailing "(…)" annotation strip.
  const globs = parseTouchEntries(sec);
  if (globs.length === 0) {
    return { ok: false, code: "touches-empty", message: "## Touches section is present but has zero non-empty glob lines — ill-formed (add concrete paths or remove the section)", globs };
  }
  // Validate each glob: no overbroad declarations.
  const overbroad = globs.filter((g) => isOverbroadDeclaration(g));
  if (overbroad.length > 0) {
    return { ok: false, code: TOUCHES_JUDGEMENT_CODE_OVERBROAD, message: `## Touches has overbroad glob(s): ${overbroad.map((g) => `"${g}"`).join(", ")} — need >=2 concrete leading path segments before any wildcard, or an exact path`, globs };
  }
  // Validate no empty-expansion globs (globs ending in `/` with no wildcard resolve to nothing).
  const dubious = globs.filter((g) => g.endsWith("/") && !/[?*]/.test(g));
  if (dubious.length > 0) {
    return { ok: false, code: "touches-dubious", message: `## Touches has dubious glob(s): ${dubious.map((g) => `"${g}"`).join(", ")} — trailing-slash without wildcard may expand to nothing (likely a typo)`, globs };
  }
  return { ok: true, code: "touches-wellformed", message: `## Touches well-formed with ${globs.length} glob(s)`, globs };
}

// ── Assertion A11 (REPORT-ONLY): no non-bullet content inside `## Touches` ──────────────────────────
// DIR-124-F1's claim, softened to report-only this window (AC6, gap-task-body-has-n-parsers-and-
// no-authority): content inside the `## Touches` section that is NOT a bullet entry (prose,
// grounded facts, an illustrative fenced block, a stray horizontal rule) sits where a Touches
// parser will either ignore it or — worse — misread it as a Touches entry. repo-ground-truth.md
// §3 already grounds the fact: "Content appended AFTER `## Touches` is parsed as Touches entries
// and can trip touches-overbroad — grounded facts must live in `## Finding`, never after
// `## Touches`." This check REPORTS such content (a finding, never a FAIL); blocking is deferred
// to the next window, with the shrink-only violator list (plugin/touches-post-content-violators.txt)
// as the ratchet baseline.
export function checkTouchesPostContent(task) {
  const sec = extractSection(task.body, "Touches");
  const findings = [];
  if (sec === null) {
    return { ok: true, code: "touches-post-content-na", message: "no '## Touches' section — post-content check not applicable", findings };
  }
  const bad = [];
  for (const raw of sec.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[-*]\s+/.test(line)) continue;   // a Touches bullet
    if (/^#{1,6}\s/.test(line)) continue;  // a (nested) heading
    bad.push(line);
  }
  if (bad.length > 0) {
    findings.push({
      code: "touches-post-content",
      what: `non-bullet content inside '## Touches': ${bad.map((l) => JSON.stringify(l.length > 60 ? `${l.slice(0, 60)}…` : l)).join(", ")} — grounded facts/prose belong in '## Finding', never after '## Touches'`,
    });
  }
  return {
    ok: true,
    code: bad.length > 0 ? "touches-post-content-report" : "touches-post-content-clean",
    message: bad.length > 0 ? `INFO: '## Touches' has ${bad.length} non-bullet content line(s) — see findings (report-only this window)` : "no non-bullet content inside '## Touches'",
    findings,
  };
}

// ── extractSectionFenceAware — like extractSection, but ignores headings INSIDE fenced code blocks. ──
// Needed for ## Contract / ## Dispatch review: a task body may illustrate the format inside a ``` fence
// (the gap-dispatch-gate task's own Chosen mechanism does) and that MUST NOT be read as a real section.
// A real section's heading sits at column 0 outside any fence; the resource-awareness task's real
// ## Contract has its ENTRIES fenced but its heading outside — both cases are handled here.
// Same literal-heading rule as extractSection above (hard rule 5b sibling — the identical
// `new RegExp(\`^(##+)\\s*${heading}\\s*$\`)` interpolation lived here too): `heading` is escaped so a
// metacharacter-bearing (or unbalanced) heading cannot be read as a pattern. No-op for the plain
// literals current callers pass.
export function extractSectionFenceAware(fullText, heading) {
  const headingLineRe = new RegExp(`^(##+)\\s*${escapeRegExp(heading)}\\s*$`, "im");
  const lines = fullText.split(/\r?\n/);
  let inFence = false;
  let startIdx = -1;
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { inFence = !inFence; continue; }
    if (!inFence) {
      const m = lines[i].match(headingLineRe);
      if (m) { startIdx = i; depth = m[1].length; break; }
    }
  }
  if (startIdx === -1) return null;
  const out = [];
  inFence = false;
  const stopRe = new RegExp(`^#{1,${depth}}\\s`);
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) { inFence = !inFence; out.push(lines[i]); continue; }
    if (!inFence && stopRe.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join("\n");
}

// ── Assertions A9/A10: ## Contract + ## Dispatch review (gap-dispatch-gate-has-no-checklist-and-no-trace) ──
// The dispatch gate's five verbal questions become a machine-readable `## Contract` block written at
// task-creation time. Six keys, each traceable to a real dispatch intervention (2026-08-02/03); the
// key set is NOT extended beyond that evidence (ADR-021: don't mechanize strategy without evidence).
// `n/a: <reason>` is a legal value for EVERY key; a blank value is not (blank is indistinguishable
// from "never thought about it" — same principle as `reviewer: none`). The syntax is DEFINED here
// (the schema), but ENFORCEMENT is REPORT-ONLY in the initial ratchet — a malformed contract is a
// finding, never a schema FAIL (the dispatch gate must not block; the violation list can only shrink;
// see task-contract-check.ts for the consumer-side judgments).
export const CONTRACT_KEYS = ["measure", "band", "invariant", "invoke", "control", "resume"];

// Strip a trailing `# comment` only outside backtick spans (a `#` inside `…` is part of the command).
export function stripCommentOutsideBackticks(raw) {
  const parts = raw.split("`");
  const out = parts.map((seg, i) => (i % 2 === 1 ? seg : seg.replace(/\s+#.*$/, "")));
  return out.join("`").trim();
}

// Parse the `## Contract` section into structured entries. The showcase format wraps the entries in a
// fenced code block (gap-no-resource-awareness-heavy-ops-run-blind.md); both fenced and bare lines are
// accepted. A trailing `# comment` is stripped. Each entry: { key, name, value, na, naReason, raw }.
//   - measure/band/invariant: `KEY <name> = <value>` (invariant MAY be a bare statement without `=`).
//   - invoke/control/resume: `KEY <value>` (invoke MUST be a backtick command).
//   - every key: `KEY n/a: <reason>` is legal.
export function parseContract(body) {
  const sec = extractSectionFenceAware(body, "Contract");
  if (sec === null) return { present: false, entries: [] };
  let text = sec.trim();
  const fenceMatch = text.match(/^```[A-Za-z0-9_-]*\r?\n([\s\S]*?)\r?\n```\s*$/);
  if (fenceMatch) text = fenceMatch[1];
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw) continue;
    if (/^#/.test(raw)) continue; // comment-only line
    // Strip a trailing `# comment` ONLY when the `#` is outside a backtick span — a `#` inside a
    // backtick command (e.g. `echo a # b`, `grep '#pragma'`) is part of the command, not a comment.
    const noComment = stripCommentOutsideBackticks(raw);
    const m = noComment.match(/^(measure|band|invariant|invoke|control|resume)\s+(.+)$/);
    if (!m) {
      entries.push({ key: null, name: null, value: null, na: false, naReason: null, raw });
      continue;
    }
    const key = m[1];
    const rest = m[2].trim();
    // `n/a: <reason>` (or `n/a：<reason>`) is the legal empty-form. A colon-less bare `n/a` is treated
    // the same. The reason may be EMPTY — an `n/a` with no reason is indistinguishable from
    // "never thought about it", so na:true + empty naReason lets checkContractSyntax report it.
    const naMatch = rest.match(/^n\/a\s*[:：]?\s*(.*)$/i);
    if (naMatch) {
      entries.push({ key, name: null, value: null, na: true, naReason: naMatch[1].trim(), raw });
      continue;
    }
    if (key === "measure" || key === "band" || key === "invariant") {
      const eq = rest.indexOf("=");
      if (eq >= 0) {
        entries.push({ key, name: rest.slice(0, eq).trim(), value: rest.slice(eq + 1).trim(), na: false, naReason: null, raw });
      } else {
        entries.push({ key, name: null, value: rest, na: false, naReason: null, raw });
      }
    } else {
      entries.push({ key, name: null, value: rest, na: false, naReason: null, raw });
    }
  }
  return { present: true, entries };
}

// Syntax check for the `## Contract` section (A9). REPORT-ONLY: `ok` is always true; every problem is
// a finding. A missing section is an INFO finding (the pre-ratchet baseline — most of the store has
// none yet). Present-but-malformed is reported, never a FAIL.
export function checkContractSyntax(task) {
  const { present, entries } = parseContract(task.body);
  const findings = [];
  if (!present) {
    return {
      ok: true,
      code: "contract-absent-info",
      message: "INFO: no '## Contract' section — add one for a machine-readable goal↔code contract (measure/band/invariant/invoke/control/resume; `n/a: <reason>` legal, blank not)",
      findings: [],
    };
  }
  for (const e of entries) {
    if (e.key === null) {
      findings.push({ code: "contract-line-unknown", what: `line does not start with a known key (${CONTRACT_KEYS.join("|")}): "${e.raw}"` });
      continue;
    }
    if (e.na) {
      if (!e.naReason) {
        findings.push({ code: "contract-empty-value", what: `"${e.key}" present but empty — write a value or "n/a: <reason>" (blank is indistinguishable from never thought about it)` });
      }
      continue;
    }
    if (e.value === null || e.value === "") {
      findings.push({ code: "contract-empty-value", what: `"${e.key}" present but empty — write a value or "n/a: <reason>"` });
      continue;
    }
    if ((e.key === "measure" || e.key === "band") && !e.name) {
      findings.push({ code: "contract-measure-no-name", what: `"${e.key}" must declare a NAME (referenced by AC items): "${e.raw}"` });
    }
    if (e.key === "invoke" && !/`/.test(e.value)) {
      findings.push({ code: "contract-invoke-not-command", what: `"invoke" must be a backtick command: "${e.raw}"` });
    }
  }
  return { ok: true, code: "contract-syntax", message: `'## Contract' present (${entries.length} entry/entries)`, findings };
}

// Format check for the `## Dispatch review` section (A10). REPORT-ONLY. `reviewer: none` is legal —
// not every task needs a gate, but "no gate" must be a recorded choice. Missing section → finding.
// Format:
//   ## Dispatch review
//   reviewer: outer | none
//   at: <ISO>
//   changed: <逐条改动，无则「无」>
export function checkDispatchReview(task) {
  const sec = extractSectionFenceAware(task.body, "Dispatch review");
  const findings = [];
  if (sec === null) {
    return {
      ok: true,
      code: "dispatch-review-absent-info",
      message: "INFO: no '## Dispatch review' section — record who reviewed the dispatch and what changed (reviewer: outer|none; at: <ISO>; changed: <list> or 无)",
      findings: [{ code: "dispatch-review-missing", what: "no '## Dispatch review' section" }],
    };
  }
  const lines = sec.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^#/.test(l));
  const valOf = (line, re) => (line && line.match(re) ? line.replace(re, "").trim() : "");
  const reviewer = valOf(lines.find((l) => /^reviewer\s*[:：]/.test(l)), /^reviewer\s*[:：]\s*/);
  const at = valOf(lines.find((l) => /^at\s*[:：]/.test(l)), /^at\s*[:：]\s*/);
  const changed = valOf(lines.find((l) => /^changed\s*[:：]/.test(l)), /^changed\s*[:：]\s*/);
  if (!reviewer) {
    findings.push({ code: "dispatch-review-malformed", what: "'## Dispatch review' is missing a non-empty `reviewer:` line (reviewer: outer | none)" });
  } else if (!/^(outer|none|human|inner)$/.test(reviewer)) {
    // AC3 defines the reviewer as outer|none; other actor values are not part of the gate format.
    findings.push({ code: "dispatch-review-malformed", what: `'## Dispatch review' reviewer must be one of outer|none|human|inner, got "${reviewer}"` });
  }
  if (!at) {
    findings.push({ code: "dispatch-review-malformed", what: "'## Dispatch review' is missing a non-empty `at:` line (ISO timestamp)" });
  } else if (!/^\d{4}-\d{2}-\d{2}/.test(at)) {
    findings.push({ code: "dispatch-review-malformed", what: `'## Dispatch review' at: must be an ISO-like date (YYYY-MM-DD…), got "${at}"` });
  }
  if (!changed) {
    findings.push({ code: "dispatch-review-malformed", what: "'## Dispatch review' is missing a non-empty `changed:` line (逐条改动；无则写「无」)" });
  }
  return { ok: true, code: "dispatch-review-present", message: "'## Dispatch review' present", findings };
}

// ── checkTask — the SINGLE entry point both callers use. ──────────────────────────────────────────
export function checkTask(fullText) {
  const task = parseTask(fullText);
  const marker = hasSchemaMarker(task);
  const kind = classifyKind(task);
  if (!marker) {
    return { marker: false, kind, applicable: false, results: [], verdict: "N/A-legacy", failures: [], warnings: [], findings: [] };
  }
  // DIR-122: kind=gap runs the lightweight tier (checkGapFinding/checkGapRequestedAction/
  // checkGapWiringCoverage in place of checkProposal/checkDirectiveSections) — a proportionately
  // smaller assertion set than directive/milestone-candidate/other, not the SAME set relaxed.
  // A9/A10 (Contract syntax + Dispatch review format) are REPORT-ONLY — they join the results but are
  // ok:true by construction and only contribute `findings`, never a FAIL (the dispatch gate must not
  // block; the violation list can only shrink).
  const contract = checkContractSyntax(task);
  const dispatchReview = checkDispatchReview(task);
  const touchesPostContent = checkTouchesPostContent(task);
  const results = kind === "gap"
    ? [
        checkGapFinding(task),
        checkPlan(task, kind),
        checkAcceptanceChecklist(task),
        checkDodChecklist(task),
        checkResolution(task),
        checkNoScaffolding(task),
        checkGapRequestedAction(task),
        checkGapWiringCoverage(task),
        checkTouches(task, kind),
        touchesPostContent,
        contract,
        dispatchReview,
      ]
    : [
        checkProposal(task),
        checkPlan(task, kind),
        checkAcceptanceChecklist(task),
        checkDodChecklist(task),
        checkResolution(task),
        checkNoScaffolding(task),
        checkDirectiveSections(task, kind),
        checkTouches(task, kind),
        touchesPostContent,
        contract,
        dispatchReview,
      ];
  const failures = results.filter((r) => !r.ok);
  const warnings = results.filter((r) => r.code === "touches-absent-info" || r.code === "touches-absent-milestone-candidate");
  const findings = [...contract.findings, ...dispatchReview.findings, ...touchesPostContent.findings];
  return {
    marker: true,
    kind,
    applicable: true,
    results,
    failures,
    warnings,
    findings,
    verdict: failures.length === 0 ? "PASS" : "FAIL",
  };
}
