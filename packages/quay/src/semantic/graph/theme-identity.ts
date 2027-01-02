// theme-identity.ts — PEC-004: a STABLE identity for a theme, plus the merge/split lineage that
// explains every change of that identity.
//
// ── WHAT THIS IS (and what it is NOT) ───────────────────────────────────────────────────────────
// A theme's DISPLAY name (its `key`, its `title`) is written by a model on every report run, so it
// drifts: the same subject comes back under a rewritten key, or two subjects come back under one
// name. If the identity were the name, every rerun would look like a brand-new subject and the
// cockpit could neither go back in time nor follow one subject's evolution.
// So identity here is derived from ANCHORS — verifiable references to things that do not depend on
// how the model phrased the theme this run: task ids, commit shas, and evidence sections. The name
// is carried as a DISPLAY alias, never as an input to the id.
//
// It is NOT a second task system, NOT a model judge, and NOT a graph database: it reads the theme
// nodes of the PEC-003 graph store (through `themeAnchorProjections`) and owns one small JSON
// ledger that remembers which anchors belong to which id.
//
// ── THE FIVE PROPERTIES THIS MODULE OWNS (each measurable, each has a test) ───────────────────
// 1. THE ID DOES NOT READ THE NAME — `themeIdentityIdFor(anchors)` is a digest over the CANONICAL
//    ANCHOR SET only. Rerunning the same input, or rewriting every theme key/title, leaves every id
//    unchanged (`renamed` events record the rewrite). If the name leaked into the id, property 2
//    would be unsatisfiable, which is why the test mutates the names and asserts the ids.
// 2. REAL CHANGE IS ONLY A MERGE/SPLIT — when two previous subjects become one theme, or one becomes
//    two, the ledger appends `merged_into` / `split_from` events naming both sides. Nothing else
//    moves an identity: a theme that merely gains a task keeps its id (`anchors_extended`).
// 3. UNCONFIRMABLE IS `unresolved` — an observation whose anchors only PARTIALLY overlap a previous
//    identity (neither contains the other), or that is claimed by two different identities, is
//    reported as `unresolved` WITH the candidate identities and their anchors. It is NOT silently
//    given a fresh id: a "looks the same" new subject is exactly the drift this task prevents.
//    (硬规则 3b: "cannot tell" must not be spelled the same way as "identified".)
// 4. THE LINEAGE IS REPLAYABLE FROM THE LEDGER — `replayThemeLineage` rebuilds every identity from
//    the event journal ALONE and refuses (not-evaluated) when the rebuilt state disagrees with the
//    stored one. Every event carries the original `evidenceRefs` it cites, so a merge can be audited
//    back to the task sections that caused it.
// 5. NO EVIDENCE ⇒ `proposed`, NEVER `anchored` — a theme that arrives with no task/section anchors
//    gets a PROVISIONAL id derived from its declared key, is labelled `proposed`, and is documented
//    as not stable. It may not borrow the authority of an anchored identity.
//
// ── WHY A SEPARATE LEDGER FILE (not a field in graph-store.json) ──────────────────────────────
// The graph store's rows are content-derived and idempotent by natural key: ingest the same slice
// twice and the file converges. An identity ALLOCATOR is the opposite — it is stateful, because an
// id must survive an anchor being added (`anchors_extended`), which a pure content hash cannot do.
// Embedding an allocator inside the content-derived store would make re-ingest order-dependent, so
// the ledger lives beside it: `.quay/semantic-graph/theme-identities.json`.
//
// ── LAYERING ──────────────────────────────────────────────────────────────────────────────────
// `semantic/` siblings only (`graph-store.ts` for the store projection + evidence union,
// `graph-contract.ts` for the `Coverage`/`GraphEvidenceRef` vocabulary) plus kernel leaves
// (`sha256.ts`, `plain-record.ts`). No `plugin/**` import, no model call, no backend.

import fs from "node:fs";
import path from "node:path";

import { sha256Hex } from "../../kernel/sha256.ts";
import { isPlainRecord as isPlainObject } from "../../kernel/plain-record.ts";
import { themeAnchorProjections, unionEvidenceRefs } from "./graph-store.ts";
import type { Coverage, GraphEvidenceRef } from "./contract/graph-contract.ts";
import type { GraphStoreFile, ThemeAnchorProjection } from "./graph-store.ts";

// ── LAYOUT + VERSIONS ────────────────────────────────────────────────────────────────────────

/** The on-disk shape version of the LEDGER (independent of the graph store's own version: the two
 *  files evolve for different reasons and a bump of one must not strand the other). */
export const THEME_IDENTITY_SCHEMA_VERSION = "quay-pec-theme-identity/v1";

/** ONE definition of where the ledger lives, relative to a workspace root. */
export const THEME_IDENTITY_LAYOUT = {
  dir: path.join(".quay", "semantic-graph"),
  ledgerFile: path.join(".quay", "semantic-graph", "theme-identities.json"),
} as const;

/** Journal cap. Only STATE-CHANGING events are journaled (an unchanged observation writes nothing),
 *  so this cap is generous in practice. When it is hit, the OLDEST events are dropped and
 *  `eventsTruncated` is set — and `replayThemeLineage` then returns `not-evaluated` instead of
 *  pretending the surviving suffix is the whole lineage (硬规则 3b: a truncated journal cannot be
 *  replayed, and "cannot replay" must not read as "replayed fine"). */
export const MAX_THEME_EVENTS = 400;

/** Resolve the ledger file for a workspace root. Callers must not hand-build this path. */
export function themeIdentityFileFor(root: string): string {
  return path.join(root, THEME_IDENTITY_LAYOUT.ledgerFile);
}

// ── VOCABULARY (closed sets; each is checked for completeness by the PEC-004 arms) ────────────

/** The kind of thing an anchor points at. All three are references a reader can go and check.
 *  `section` is `"<taskId>#<section name>"` — deliberately WITHOUT the line span: a body edit
 *  shifts line numbers, so a line span is a snapshot detail, not an identity anchor. */
export const THEME_ANCHOR_KINDS = ["task", "commit", "section"] as const;
export type ThemeAnchorKind = (typeof THEME_ANCHOR_KINDS)[number];

/** What an identity is allowed to claim about itself.
 *  `anchored`   — matched/created on a non-empty anchor set; this id does not move when names do.
 *  `proposed`   — NO anchors; a provisional id derived from the declared key. Not stable, and the
 *                 documentation must say so (DoD 3).
 *  `unresolved` — an OBSERVATION state, never an identity state: the observation is listed in the
 *                 ledger's `unresolved[]` with candidates and NO id is allocated. */
export const THEME_IDENTITY_STATES = ["anchored", "proposed", "unresolved"] as const;
export type ThemeIdentityState = (typeof THEME_IDENTITY_STATES)[number];

/** Every event kind the journal can carry. `unchanged` is deliberately ABSENT: an observation that
 *  moves nothing writes nothing (otherwise the journal would be dominated by no-ops and the cap
 *  above would silently truncate the events that matter). */
export const THEME_EVENT_KINDS = [
  "created",
  "renamed",
  "anchors_extended",
  "anchors_retired",
  "merged_into",
  "split_from",
  "retired",
  "unresolved",
  "resolved",
] as const;
export type ThemeEventKind = (typeof THEME_EVENT_KINDS)[number];

/** Ledger read states — an enumeration, never a boolean (硬规则 3). `unsupported-version` is
 *  distinct from `unreadable` because the fix differs: the first needs a migration, the second a
 *  human. Neither is `absent`: the data is there and we cannot read it. */
export const THEME_IDENTITY_READ_STATES = ["ok", "absent", "unreadable", "unsupported-version"] as const;
export type ThemeIdentityReadState = (typeof THEME_IDENTITY_READ_STATES)[number];

export const THEME_IDENTITY_ERROR_CODES = [
  "THEME_ANCHOR_INVALID",
  "THEME_LEDGER_FILE_UNREADABLE",
  "THEME_LEDGER_NOT_JSON",
  "THEME_LEDGER_NOT_OBJECT",
  "THEME_LEDGER_FIELD_MISSING",
  "THEME_LEDGER_FIELD_WRONG_TYPE",
  "THEME_LEDGER_VERSION_UNSUPPORTED",
  "THEME_LEDGER_TRUNCATED",
  "THEME_OBSERVATION_INVALID",
  "THEME_DECISION_INVALID",
  "THEME_WRITE_FAILED",
] as const;
export type ThemeIdentityErrorCode = (typeof THEME_IDENTITY_ERROR_CODES)[number];

export interface ThemeIdentityIssue {
  code: ThemeIdentityErrorCode;
  /** Dotted path into the ledger, or `""` for the file. */
  path: string;
  message: string;
}

export class ThemeIdentityError extends Error {
  readonly code: ThemeIdentityErrorCode;
  readonly detail: string | null;
  constructor(code: ThemeIdentityErrorCode, message: string, detail: string | null = null) {
    super(`${code}: ${message}`);
    this.name = "ThemeIdentityError";
    this.code = code;
    this.detail = detail;
  }
}

// ── TYPES ────────────────────────────────────────────────────────────────────────────────────

/** One theme as the graph store holds it, in the form identity resolution consumes. `anchors` are
 *  canonical tokens (`task:<id>`, `commit:<sha>`, `section:<taskId>#<section>`). */
export interface ThemeObservation {
  /** The store node id (`theme:<id>`) — used for deterministic ordering and for diagnostics only. */
  themeNodeId: string;
  /** The model's declared key THIS run. Display only: it is never an id input. */
  key: string | null;
  title: string | null;
  anchors: string[];
  evidenceRefs: GraphEvidenceRef[];
  coverage: Coverage;
  /** Open questions about this theme (missing anchors, partial source coverage). */
  unknown: string[];
}

export interface ThemeAlias {
  key: string | null;
  title: string | null;
  at: string;
}

/** A persisted identity. `anchors` is the ONLY field the id is derived from; everything else is
 *  either citation (`evidenceRefs`), display (`displayKey`/`displayTitle`/`aliases`), or honesty
 *  about coverage (`coverage`/`unknown`). */
export interface ThemeIdentityRecord {
  id: string;
  state: "anchored" | "proposed";
  anchors: string[];
  displayKey: string | null;
  displayTitle: string | null;
  aliases: ThemeAlias[];
  evidenceRefs: GraphEvidenceRef[];
  coverage: Coverage;
  unknown: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  retired: boolean;
  retiredAt: string | null;
}

/** An observation that could not be identified. It carries NO id on purpose: allocating one would
 *  be the silent-new-subject failure. `candidates` are the previous identities whose anchors
 *  overlapped, each with its anchors, so a human (or a later decision) can resolve it. */
export interface UnresolvedThemeObservation {
  anchors: string[];
  displayKey: string | null;
  displayTitle: string | null;
  reason: string;
  candidates: Array<{ id: string; anchors: string[]; retired: boolean }>;
  overlappingAnchors: string[];
  evidenceRefs: GraphEvidenceRef[];
  at: string;
}

/** One journal row. Every row carries the original evidence it cites (AC4: the lineage must be
 *  auditable back to the task sections that caused it). */
export interface ThemeIdentityEvent {
  eventId: string;
  seq: number;
  at: string;
  kind: ThemeEventKind;
  /** The identity the event is ABOUT (successor / subject), or null for `unresolved`. */
  themeId: string | null;
  /** Predecessor identities: merge inputs, a split's parent, or the retired identity. */
  from: string[];
  /** Canonical anchors at the moment of the event. */
  anchors: string[];
  /** The state the subject identity has AFTER this event (null when no identity is involved). */
  state: "anchored" | "proposed" | null;
  evidenceRefs: GraphEvidenceRef[];
  note: string;
}

export interface ThemeIdentityLedger {
  schemaVersion: typeof THEME_IDENTITY_SCHEMA_VERSION;
  workspaceScope: string;
  createdAt: string;
  updatedAt: string;
  runCount: number;
  identities: Record<string, ThemeIdentityRecord>;
  unresolved: UnresolvedThemeObservation[];
  events: ThemeIdentityEvent[];
  eventsTruncated: boolean;
  nextSeq: number;
}

export interface ThemeIdentityReading {
  state: ThemeIdentityReadState;
  ledger: ThemeIdentityLedger | null;
  reason: string | null;
  issues: ThemeIdentityIssue[];
  filePath: string;
  declaredVersion: string | null;
}

export type CreateThemeLedgerOutcome =
  | { state: "created"; ledger: ThemeIdentityLedger; filePath: string }
  | { state: "exists"; reading: ThemeIdentityReading }
  | { state: "not-evaluated"; reason: string; issues: ThemeIdentityIssue[] };

export interface ThemeIdentityReadings {
  runCount: number;
  identityCount: number;
  anchoredCount: number;
  proposedCount: number;
  retiredCount: number;
  unresolvedCount: number;
  eventCount: number;
  eventsTruncated: boolean;
  eventKindCounts: Record<string, number>;
  identityIds: string[];
}

/** How an unresolved observation may be taken out of limbo. There are exactly two ways, and both
 *  are EXPLICIT: declare that this anchor set is a NEW subject, or attach it to an existing id.
 *  Without a decision an unresolved observation stays unresolved on every rerun — that is the
 *  intended behaviour (a machine must not quietly guess), and the escape hatch is recorded as a
 *  `resolved` event so the ledger shows who decided what. */
export type ThemeDecision = { anchors: readonly string[]; action: "create" } | { anchors: readonly string[]; action: "assign"; id: string };

export interface ResolveThemeIdentitiesInput {
  ledger: ThemeIdentityLedger;
  observations: readonly ThemeObservation[];
  decisions?: readonly ThemeDecision[];
  at?: string;
}

export type ResolveThemeIdentitiesOutcome =
  | {
      state: "resolved";
      ledger: ThemeIdentityLedger;
      /** Events appended by THIS call. */
      events: ThemeIdentityEvent[];
      unresolved: UnresolvedThemeObservation[];
      readings: ThemeIdentityReadings;
    }
  | { state: "not-evaluated"; reason: string; issues: ThemeIdentityIssue[] };

export interface LineageEdge {
  kind: "merged_into" | "split_from";
  from: string;
  to: string;
  at: string;
  evidenceRefs: GraphEvidenceRef[];
}

/** ⛔ The `Graph` prefix names the OWNER: `domain-history/identity.ts` declares a same-named
 *  `LineageReplay` over the subject-lineage journal (different fields, different journal), so an
 *  unprefixed name would bind to whichever sibling the reader happened to open
 *  (`plugin/scripts/semantic-cross-package-name-collision-check.ts` keeps that at 0). */
export interface GraphLineageReplay {
  state: "ok" | "not-evaluated";
  reason: string | null;
  /** id → what the journal says about it. `null` when the replay could not run. */
  identities: Record<string, { anchors: string[]; retired: boolean; state: "anchored" | "proposed" }> | null;
  edges: LineageEdge[];
  issues: ThemeIdentityIssue[];
}

// ── ANCHORS + ID DERIVATION ────────────────────────────────────────────────────────────────

const ANCHOR_TOKEN_RE = /^(task|commit|section):\S/;

/** Validate + canonicalise an anchor set: trimmed, de-duplicated, sorted. A malformed token throws —
 *  a caller that hands us `""` or a bare task id must not get a stable-looking id out of garbage. */
export function canonicalAnchors(anchors: readonly string[]): string[] {
  const out = new Set<string>();
  for (const raw of anchors) {
    if (typeof raw !== "string") throw new ThemeIdentityError("THEME_ANCHOR_INVALID", `anchor must be a string, got ${typeof raw}`);
    const token = raw.trim();
    if (!ANCHOR_TOKEN_RE.test(token)) {
      throw new ThemeIdentityError("THEME_ANCHOR_INVALID", `anchor ${JSON.stringify(raw)} is not "<task|commit|section>:<key>"`);
    }
    out.add(token);
  }
  return [...out].sort();
}

/** Convenience constructors so callers never hand-format a token. */
export function taskAnchor(taskId: string): string {
  return canonicalAnchors([`task:${taskId}`])[0];
}
export function commitAnchor(sha: string): string {
  return canonicalAnchors([`commit:${sha}`])[0];
}
/** `section` anchors name the task and the section NAME only — never the line span (see the header). */
export function sectionAnchor(taskId: string, section: string): string {
  return canonicalAnchors([`section:${taskId}#${section}`])[0];
}

/**
 * THE identity derivation. Its ONLY input is the anchor set — this is the mechanical form of AC2
 * ("the id does not change when the model rewrites the theme name"): the name is not in scope here,
 * so it cannot influence the result. Two anchor sets that differ in ANY member produce different
 * ids; the same set in any order produces the same id.
 */
export function themeIdentityIdFor(anchors: readonly string[]): string {
  const canonical = canonicalAnchors(anchors);
  if (canonical.length === 0) {
    throw new ThemeIdentityError("THEME_ANCHOR_INVALID", "an anchored identity needs at least one anchor (a theme with no anchors is `proposed`)");
  }
  return "theme-id:" + sha256Hex(canonical.join("\n")).slice(0, 16);
}

/** The PROVISIONAL id for an anchorless theme: derived from the declared key, prefixed so nobody can
 *  mistake it for an anchored id, and documented as unstable (a rename yields a different id — which
 *  is the honest outcome when there is nothing to anchor to). */
export function provisionalIdentityIdFor(key: string): string {
  const trimmed = String(key ?? "").trim();
  if (trimmed === "") throw new ThemeIdentityError("THEME_ANCHOR_INVALID", "a proposed identity needs a non-empty declared key");
  return "theme-key:" + sha256Hex(trimmed).slice(0, 16);
}

// ── OBSERVATIONS FROM THE STORE ─────────────────────────────────────────────────────────────

/**
 * Map the PEC-003 store's theme projections onto observations. The mapping is deliberately DUMB:
 * task ids become `task:` anchors, cited sections become `section:` anchors, and a theme that ends
 * up with neither is `unknown`-annotated (which is what makes it `proposed` downstream). No name is
 * read into an anchor — the names are carried as display fields only.
 */
export function observationsFromStore(store: GraphStoreFile): ThemeObservation[] {
  // `themeAnchorProjections` is the single definition of "which relations/refs belong to a theme";
  // it lives in `graph-store.ts` so this module never re-implements the store's own knowledge.
  return observationsFromProjections(themeAnchorProjections(store));
}

export function observationsFromProjections(projections: readonly ThemeAnchorProjection[]): ThemeObservation[] {
  const out: ThemeObservation[] = [];
  for (const projection of projections) {
    const anchors: string[] = [];
    for (const taskId of projection.taskIds) anchors.push(`task:${taskId}`);
    for (const sectionKey of projection.sectionKeys) anchors.push(`section:${sectionKey}`);
    const canonical = canonicalAnchors(anchors);
    const unknown: string[] = projection.unknown.map((item) => `${item.aspect}: ${item.reason}`);
    if (canonical.length === 0) {
      unknown.push(
        "no anchors: this theme cites no task id and no evidence section, so its identity cannot be tied to anything verifiable (state will be `proposed`, not `anchored`)",
      );
    }
    out.push({
      themeNodeId: projection.themeNodeId,
      key: projection.key,
      title: projection.title,
      anchors: canonical,
      evidenceRefs: projection.evidenceRefs,
      coverage: projection.coverage,
      unknown,
    });
  }
  // Deterministic order: the resolver's decisions must not depend on object iteration order.
  return out.sort((a, b) => a.themeNodeId.localeCompare(b.themeNodeId));
}

// ── LEDGER CREATE / READ / WRITE ────────────────────────────────────────────────────────────

function isoNow(at?: string): string {
  return at ?? new Date().toISOString();
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function failedCoverage(scope: string, reason: string): Coverage {
  return { state: "none", scope, includedSources: [], excludedSources: [], note: reason };
}

export function createThemeIdentityLedger(options: {
  root: string;
  workspaceScope: string;
  at?: string;
  /** Replace an existing ledger. Refused by default: the ledger holds the allocation history. */
  overwrite?: boolean;
}): CreateThemeLedgerOutcome {
  const root = options.root;
  const filePath = themeIdentityFileFor(root);
  const existing = readThemeIdentityLedger(root);
  if (existing.state === "ok" && !options.overwrite) return { state: "exists", reading: existing };
  if (existing.state !== "ok" && existing.state !== "absent") {
    return { state: "not-evaluated", reason: existing.reason ?? existing.state, issues: existing.issues };
  }
  const at = isoNow(options.at);
  const ledger: ThemeIdentityLedger = {
    schemaVersion: THEME_IDENTITY_SCHEMA_VERSION,
    workspaceScope: options.workspaceScope,
    createdAt: at,
    updatedAt: at,
    runCount: 0,
    identities: {},
    unresolved: [],
    events: [],
    eventsTruncated: false,
    nextSeq: 1,
  };
  writeThemeIdentityLedger(root, ledger, at);
  return { state: "created", ledger, filePath };
}

/** Canonical file text: identity ids sorted, events in journal order, 2-space indent, trailing
 *  newline. Deterministic bytes make "the rerun produced the same ledger" a byte-level claim. */
export function serializeThemeIdentityLedger(ledger: ThemeIdentityLedger): string {
  const identities: Record<string, ThemeIdentityRecord> = {};
  for (const id of Object.keys(ledger.identities).sort()) identities[id] = ledger.identities[id];
  const ordered = {
    schemaVersion: ledger.schemaVersion,
    workspaceScope: ledger.workspaceScope,
    createdAt: ledger.createdAt,
    updatedAt: ledger.updatedAt,
    runCount: ledger.runCount,
    identities,
    unresolved: [...ledger.unresolved].sort((a, b) => a.anchors.join(",").localeCompare(b.anchors.join(","))),
    events: ledger.events,
    eventsTruncated: ledger.eventsTruncated,
    nextSeq: ledger.nextSeq,
  };
  return JSON.stringify(ordered, null, 2) + "\n";
}

/** Atomic write: a reader sees either the previous complete ledger or the new one. */
export function writeThemeIdentityLedger(
  root: string,
  ledger: ThemeIdentityLedger,
  at?: string,
): { filePath: string; bytes: number; digest: string } {
  const filePath = themeIdentityFileFor(root);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  ledger.updatedAt = isoNow(at ?? ledger.updatedAt);
  const text = serializeThemeIdentityLedger(ledger);
  const tmp = `${filePath}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    fs.writeFileSync(tmp, text, "utf8");
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* scratch file: a failed cleanup must not mask the write error */
    }
    throw new ThemeIdentityError("THEME_WRITE_FAILED", `could not write ${filePath}`, (err as Error)?.message ?? String(err));
  }
  return { filePath, bytes: Buffer.byteLength(text, "utf8"), digest: "sha256:" + sha256Hex(text) };
}

/** Read the ledger. NEVER creates and never repairs: an unreadable ledger is `unreadable` with the
 *  issues attached, not an empty ledger (an empty ledger would silently re-allocate every id). */
export function readThemeIdentityLedger(root: string): ThemeIdentityReading {
  const filePath = themeIdentityFileFor(root);
  const base = { filePath, declaredVersion: null as string | null };
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return { ...base, state: "absent", ledger: null, reason: `no ledger at ${filePath}`, issues: [] };
    return {
      ...base,
      state: "unreadable",
      ledger: null,
      reason: `could not read ${filePath}: ${(err as Error)?.message ?? String(err)}`,
      issues: [{ code: "THEME_LEDGER_FILE_UNREADABLE", path: "", message: String((err as Error)?.message ?? err) }],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return {
      ...base,
      state: "unreadable",
      ledger: null,
      reason: `${filePath} is not valid JSON`,
      issues: [{ code: "THEME_LEDGER_NOT_JSON", path: "", message: (err as Error)?.message ?? String(err) }],
    };
  }
  if (!isPlainObject(parsed)) {
    return {
      ...base,
      state: "unreadable",
      ledger: null,
      reason: `${filePath} does not contain an object`,
      issues: [{ code: "THEME_LEDGER_NOT_OBJECT", path: "", message: `expected an object, got ${parsed === null ? "null" : typeof parsed}` }],
    };
  }
  const declared = parsed.schemaVersion;
  if (typeof declared !== "string" || declared === "") {
    return {
      ...base,
      state: "unreadable",
      ledger: null,
      reason: `${filePath} declares no schemaVersion`,
      issues: [{ code: "THEME_LEDGER_FIELD_MISSING", path: "schemaVersion", message: "required non-empty string" }],
    };
  }
  base.declaredVersion = declared;
  if (declared !== THEME_IDENTITY_SCHEMA_VERSION) {
    return {
      ...base,
      state: "unsupported-version",
      ledger: null,
      reason: `ledger schema version ${JSON.stringify(declared)} has no registered migration to ${THEME_IDENTITY_SCHEMA_VERSION}`,
      issues: [
        {
          code: "THEME_LEDGER_VERSION_UNSUPPORTED",
          path: "schemaVersion",
          message: `no migration from ${JSON.stringify(declared)} to ${JSON.stringify(THEME_IDENTITY_SCHEMA_VERSION)}`,
        },
      ],
    };
  }
  const issues = validateThemeIdentityLedger(parsed);
  if (issues.length > 0) {
    return {
      ...base,
      state: "unreadable",
      ledger: null,
      reason: `${filePath} failed structural validation (${issues.length} issue(s)); first: ${issues[0].code}@${issues[0].path}`,
      issues,
    };
  }
  return { ...base, state: "ok", ledger: parsed as unknown as ThemeIdentityLedger, reason: null, issues: [] };
}

/** Structural validation. Deliberately shallow about the EVENT payloads (those are judged by
 *  `replayThemeLineage`, which is the judge that can actually tell a consistent history from an
 *  inconsistent one) and strict about the fields whose absence would corrupt allocation. */
export function validateThemeIdentityLedger(file: Record<string, unknown>): ThemeIdentityIssue[] {
  const issues: ThemeIdentityIssue[] = [];
  const need = (key: string, kind: "string" | "object" | "array" | "number" | "boolean"): void => {
    const value = file[key];
    if (!(key in file)) {
      issues.push({ code: "THEME_LEDGER_FIELD_MISSING", path: key, message: "required field is absent" });
      return;
    }
    const actual = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
    if (actual !== kind) issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: key, message: `expected ${kind}, got ${actual}` });
  };
  need("workspaceScope", "string");
  need("createdAt", "string");
  need("updatedAt", "string");
  need("runCount", "number");
  need("identities", "object");
  need("unresolved", "array");
  need("events", "array");
  need("nextSeq", "number");
  if (typeof file.eventsTruncated !== "boolean") {
    issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: "eventsTruncated", message: "expected boolean" });
  }
  if (issues.length > 0) return issues;

  const identities = file.identities as Record<string, unknown>;
  for (const [id, record] of Object.entries(identities)) {
    if (!isPlainObject(record)) {
      issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `identities.${id}`, message: "expected an object" });
      continue;
    }
    if (record.id !== id) {
      issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `identities.${id}.id`, message: `map key ${JSON.stringify(id)} disagrees with record id ${JSON.stringify(record.id)}` });
    }
    if (record.state !== "anchored" && record.state !== "proposed") {
      issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `identities.${id}.state`, message: `expected "anchored" | "proposed", got ${JSON.stringify(record.state)}` });
    }
    if (!Array.isArray(record.anchors)) {
      issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `identities.${id}.anchors`, message: "expected an array of anchor tokens" });
    }
    if (typeof record.retired !== "boolean") {
      issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `identities.${id}.retired`, message: "expected boolean" });
    }
  }
  for (const [i, entry] of (file.events as unknown[]).entries()) {
    if (!isPlainObject(entry)) {
      issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `events[${i}]`, message: "expected an object" });
      continue;
    }
    if (typeof entry.seq !== "number") issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `events[${i}].seq`, message: "expected number" });
    if (!(THEME_EVENT_KINDS as readonly string[]).includes(entry.kind as string)) {
      issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `events[${i}].kind`, message: `unregistered event kind ${JSON.stringify(entry.kind)}` });
    }
    if (!Array.isArray(entry.anchors)) issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `events[${i}].anchors`, message: "expected an array" });
  }
  return issues;
}

// ── RESOLUTION (the identity allocator) ────────────────────────────────────────────────────

type ClaimKind = "exact" | "absorb" | "piece" | "partial" | "new" | "proposed" | "unresolved" | "decision-create" | "decision-assign";

interface Claim {
  kind: ClaimKind;
  prevIds: string[];
  reason: string | null;
}

const subsetOf = (small: readonly string[], big: readonly string[]): boolean => small.every((token) => big.includes(token));
const setEquals = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && subsetOf(a, b);

function overlapsOf(a: readonly string[], b: readonly string[]): string[] {
  return a.filter((token) => b.includes(token));
}

/**
 * Resolve this run's observations against the persisted ledger.
 *
 * The matching rule is CONTAINMENT, not a similarity threshold — there is no "overlap ≥ 0.7" knob,
 * because such a number would be an arbitrary constant that no reading in this repo justifies
 * (硬规则 4 推论). Containment either holds or it does not:
 *   · identical anchor sets                 → the same identity (display change = `renamed`)
 *   · previous ⊂ current                    → the identity gained anchors (`anchors_extended`), or,
 *                                             when it swallows ≥2 identities, a `merged_into`
 *   · current ⊂ previous, one successor     → the identity lost anchors (`anchors_retired`)
 *   · current ⊂ previous, ≥2 disjoint pieces → `split_from` (the parent is retired)
 *   · partial overlap / claimed twice       → `unresolved` with candidates (AC3)
 *   · no overlap at all                     → a genuinely new identity (`created`)
 */
export function resolveThemeIdentities(input: ResolveThemeIdentitiesInput): ResolveThemeIdentitiesOutcome {
  const issues: ThemeIdentityIssue[] = [];
  if (!input || !isPlainObject(input.ledger as unknown) || (input.ledger as unknown as Record<string, unknown>).schemaVersion !== THEME_IDENTITY_SCHEMA_VERSION) {
    return {
      state: "not-evaluated",
      reason: `ledger schemaVersion is not ${THEME_IDENTITY_SCHEMA_VERSION}`,
      issues: [{ code: "THEME_LEDGER_VERSION_UNSUPPORTED", path: "schemaVersion", message: "resolveThemeIdentities needs a current-version ledger" }],
    };
  }
  const at = isoNow(input.at);
  const next: ThemeIdentityLedger = cloneJson(input.ledger);
  const previousUnresolved = next.unresolved.map((entry) => ({ anchors: [...entry.anchors], reason: entry.reason }));

  // ── normalise + validate the observations (a malformed anchor set is a CALLER error) ────────
  const observations: ThemeObservation[] = [];
  const seenNodes = new Set<string>();
  for (const [index, raw] of (input.observations ?? []).entries()) {
    if (!raw || typeof raw.themeNodeId !== "string" || raw.themeNodeId === "") {
      issues.push({ code: "THEME_OBSERVATION_INVALID", path: `observations[${index}]`, message: "themeNodeId must be a non-empty string" });
      continue;
    }
    if (seenNodes.has(raw.themeNodeId)) {
      issues.push({ code: "THEME_OBSERVATION_INVALID", path: `observations[${index}]`, message: `${JSON.stringify(raw.themeNodeId)} is observed twice — one node cannot be two themes` });
      continue;
    }
    seenNodes.add(raw.themeNodeId);
    let anchors: string[];
    try {
      anchors = canonicalAnchors(raw.anchors ?? []);
    } catch (err) {
      issues.push({ code: "THEME_ANCHOR_INVALID", path: `observations[${index}].anchors`, message: (err as Error)?.message ?? String(err) });
      continue;
    }
    observations.push({
      themeNodeId: raw.themeNodeId,
      key: typeof raw.key === "string" && raw.key !== "" ? raw.key : null,
      title: typeof raw.title === "string" && raw.title !== "" ? raw.title : null,
      anchors,
      evidenceRefs: Array.isArray(raw.evidenceRefs) ? raw.evidenceRefs : [],
      coverage: raw.coverage ?? failedCoverage(raw.themeNodeId, "no coverage was supplied with this observation"),
      unknown: Array.isArray(raw.unknown) ? raw.unknown.filter((entry): entry is string => typeof entry === "string") : [],
    });
  }

  // ── decisions: explicit ways out of `unresolved` ───────────────────────────────────────────
  const decisions = new Map<string, ThemeDecision>();
  for (const [index, decision] of (input.decisions ?? []).entries()) {
    let anchors: string[];
    try {
      anchors = canonicalAnchors(decision?.anchors ?? []);
    } catch (err) {
      issues.push({ code: "THEME_DECISION_INVALID", path: `decisions[${index}].anchors`, message: (err as Error)?.message ?? String(err) });
      continue;
    }
    if (anchors.length === 0) {
      issues.push({ code: "THEME_DECISION_INVALID", path: `decisions[${index}]`, message: "a decision needs a non-empty anchor set" });
      continue;
    }
    // Read the discriminant through a widened view: under `strict:false` TypeScript collapses the
    // second half of a chained narrowing to `never`, so the two checks are made on one widened value.
    const action = (decision as { action?: unknown }).action;
    if (action !== "assign" && action !== "create") {
      issues.push({ code: "THEME_DECISION_INVALID", path: `decisions[${index}].action`, message: `expected "assign" | "create", got ${JSON.stringify(action)}` });
      continue;
    }
    const assignedId = (decision as { id?: unknown }).id;
    if (action === "assign" && (typeof assignedId !== "string" || !(assignedId in next.identities))) {
      issues.push({ code: "THEME_DECISION_INVALID", path: `decisions[${index}].id`, message: `assign target ${JSON.stringify(assignedId)} is not a known identity` });
      continue;
    }
    decisions.set(anchors.join(","), decision);
  }
  if (issues.length > 0) return { state: "not-evaluated", reason: `${issues.length} invalid input(s); first: ${issues[0].code}@${issues[0].path}`, issues };

  observations.sort((a, b) => a.themeNodeId.localeCompare(b.themeNodeId));

  // ── pass 1: classify every observation against the PRE-RUN identities ────────────────────
  const pre = Object.values(next.identities).map((record) => ({ id: record.id, anchors: [...record.anchors], retired: record.retired, state: record.state }));
  const preById = new Map(pre.map((entry) => [entry.id, entry]));
  const claims: Claim[] = observations.map((observation) => classify(observation, pre, decisions));

  // ── pass 2: ambiguity — an identity claimed by more than one observation is unresolved ───
  const owners = new Map<string, number[]>();
  claims.forEach((claim, index) => {
    if (claim.kind !== "exact" && claim.kind !== "absorb" && claim.kind !== "decision-assign") return;
    for (const id of claim.prevIds) {
      const list = owners.get(id) ?? [];
      list.push(index);
      owners.set(id, list);
    }
  });
  const doublyClaimed = new Map<number, string[]>();
  for (const [id, indices] of owners.entries()) {
    if (indices.length < 2) continue;
    for (const index of indices) {
      const list = doublyClaimed.get(index) ?? [];
      list.push(id);
      doublyClaimed.set(index, list);
    }
  }
  for (const [index, ids] of doublyClaimed.entries()) {
    claims[index] = {
      kind: "unresolved",
      prevIds: ids,
      reason: `${ids.length} previous identit${ids.length === 1 ? "y" : "ies"} (${ids.join(", ")}) ${ids.length === 1 ? "is" : "are"} claimed by more than one theme in this run — refusing to pick one`,
    };
  }

  // ── pass 3: a piece whose parent is claimed elsewhere cannot be a split ──────────────────
  claims.forEach((claim, index) => {
    if (claim.kind !== "piece") return;
    const parent = claim.prevIds[0];
    const parentOwner = owners.get(parent) ?? [];
    if (parentOwner.some((owner) => owner !== index)) {
      claims[index] = {
        kind: "unresolved",
        prevIds: [parent],
        reason: `this theme's anchors are a subset of ${parent}, but ${parent} is also claimed by another theme in this run — a subset is not a split on its own`,
      };
    }
  });

  // ── pass 4: group the surviving piece claims per parent and decide split vs. shrink ──────
  const piecesByParent = new Map<string, number[]>();
  claims.forEach((claim, index) => {
    if (claim.kind !== "piece") return;
    const list = piecesByParent.get(claim.prevIds[0]) ?? [];
    list.push(index);
    piecesByParent.set(claim.prevIds[0], list);
  });
  const splitChildren = new Map<string, number[]>(); // parent id → observation indices
  const shrunk = new Map<number, string>(); // observation index → parent id
  for (const [parentId, indices] of piecesByParent.entries()) {
    if (indices.length === 1) {
      shrunk.set(indices[0], parentId);
      continue;
    }
    // ≥2 pieces: a real split only if the pieces are pairwise DISJOINT. Overlapping pieces would
    // mean the same anchor belongs to two successors, which cannot be a partition.
    let disjoint = true;
    for (let i = 0; i < indices.length; i += 1) {
      for (let j = i + 1; j < indices.length; j += 1) {
        if (overlapsOf(observations[indices[i]].anchors, observations[indices[j]].anchors).length > 0) disjoint = false;
      }
    }
    if (disjoint) {
      splitChildren.set(parentId, indices);
    } else {
      for (const index of indices) {
        claims[index] = {
          kind: "unresolved",
          prevIds: [parentId],
          reason: `this theme and another theme are both subsets of ${parentId} AND share an anchor — overlapping pieces are not a split, so neither can claim the identity`,
        };
      }
    }
  }

  // ── pass 5: apply, appending one journal row per state change ────────────────────────────
  const newEvents: ThemeIdentityEvent[] = [];
  const consumed = new Set<string>();
  const appendEvent = (event: Omit<ThemeIdentityEvent, "eventId" | "seq">): ThemeIdentityEvent => {
    const seq = next.nextSeq;
    next.nextSeq += 1;
    const row: ThemeIdentityEvent = { ...event, seq, eventId: `theme-event:${seq}-${sha256Hex(`${seq}|${event.kind}|${event.themeId ?? "-"}|${at}`).slice(0, 8)}` };
    next.events.push(row);
    if (next.events.length > MAX_THEME_EVENTS) {
      next.events = next.events.slice(-MAX_THEME_EVENTS);
      next.eventsTruncated = true;
    }
    newEvents.push(row);
    return row;
  };

  const writeRecord = (
    observation: ThemeObservation,
    id: string,
    state: "anchored" | "proposed",
    aliased: boolean,
  ): ThemeIdentityRecord => {
    const existing = next.identities[id];
    const record: ThemeIdentityRecord = existing ?? {
      id,
      state,
      anchors: [],
      displayKey: null,
      displayTitle: null,
      aliases: [],
      evidenceRefs: [],
      coverage: failedCoverage(observation.themeNodeId, "no reading yet"),
      unknown: [],
      firstSeenAt: at,
      lastSeenAt: at,
      retired: false,
      retiredAt: null,
    };
    record.state = state;
    record.anchors = [...observation.anchors];
    if (aliased && (record.displayKey !== observation.key || record.displayTitle !== observation.title)) {
      record.aliases.push({ key: record.displayKey, title: record.displayTitle, at });
    }
    record.displayKey = observation.key;
    record.displayTitle = observation.title;
    record.evidenceRefs = unionEvidenceRefs(record.evidenceRefs, observation.evidenceRefs);
    record.coverage = observation.coverage;
    record.unknown = [...observation.unknown];
    record.lastSeenAt = at;
    record.retired = false;
    record.retiredAt = null;
    next.identities[id] = record;
    return record;
  };

  const retire = (id: string, note: string, eventKind: ThemeEventKind = "retired", from: string[] = []): void => {
    const record = next.identities[id];
    if (!record) return;
    record.retired = true;
    record.retiredAt = at;
    appendEvent({
      at,
      kind: eventKind,
      themeId: id,
      from,
      anchors: [...record.anchors],
      state: record.state,
      evidenceRefs: [...record.evidenceRefs],
      note,
    });
  };

  const unresolvedEntries: UnresolvedThemeObservation[] = [];

  observations.forEach((observation, index) => {
    const claim = claims[index];
    if (claim.kind === "unresolved" || claim.kind === "partial") {
      const candidates = claim.prevIds
        .map((id) => preById.get(id))
        .filter((entry): entry is { id: string; anchors: string[]; retired: boolean; state: "anchored" | "proposed" } => entry !== undefined)
        .map((entry) => ({ id: entry.id, anchors: [...entry.anchors], retired: entry.retired }));
      const overlapping = [...new Set(candidates.flatMap((candidate) => overlapsOf(observation.anchors, candidate.anchors)))].sort();
      const reason =
        claim.reason ??
        `this theme's anchors partially overlap ${candidates.length} previous identit${candidates.length === 1 ? "y" : "ies"} (${candidates
          .map((candidate) => candidate.id)
          .join(", ")}) but contain none of them and are contained by none — neither a rename, an extension, a shrink, a merge nor a split`;
      const entry: UnresolvedThemeObservation = {
        anchors: [...observation.anchors],
        displayKey: observation.key,
        displayTitle: observation.title,
        reason,
        candidates,
        overlappingAnchors: overlapping,
        evidenceRefs: observation.evidenceRefs,
        at,
      };
      unresolvedEntries.push(entry);
      // Journal an `unresolved` row only when it is NEW (or changed) — a recurring unresolved theme
      // must not spam the cap, and "still unresolved for the same reason" needs no second row.
      const previous = previousUnresolved.find((entry2) => entry2.anchors.join(",") === entry.anchors.join(","));
      if (!previous || previous.reason !== entry.reason) {
        appendEvent({
          at,
          kind: "unresolved",
          themeId: null,
          from: candidates.map((candidate) => candidate.id),
          anchors: [...entry.anchors],
          state: null,
          evidenceRefs: observation.evidenceRefs,
          note: reason,
        });
      }
      return;
    }

    if (claim.kind === "proposed" || (claim.kind === "decision-create" && observation.anchors.length === 0)) {
      if (!observation.key) {
        const entry: UnresolvedThemeObservation = {
          anchors: [],
          displayKey: null,
          displayTitle: observation.title,
          reason: "this theme has neither anchors nor a declared key — there is nothing to identify it by, not even provisionally",
          candidates: [],
          overlappingAnchors: [],
          evidenceRefs: observation.evidenceRefs,
          at,
        };
        unresolvedEntries.push(entry);
        appendEvent({ at, kind: "unresolved", themeId: null, from: [], anchors: [], state: null, evidenceRefs: observation.evidenceRefs, note: entry.reason });
        return;
      }
      const id = provisionalIdentityIdFor(observation.key);
      const existed = Boolean(next.identities[id]);
      consumed.add(id);
      writeRecord(observation, id, "proposed", existed);
      if (existed) return;
      appendEvent({
        at,
        kind: "created",
        themeId: id,
        from: [],
        anchors: [],
        state: "proposed",
        evidenceRefs: observation.evidenceRefs,
        note: "no anchors: a PROVISIONAL identity derived from the declared key. It is not stable — a renamed key yields a different id (the documentation says so; nothing here may claim otherwise)",
      });
      return;
    }

    if (claim.kind === "decision-assign") {
      const id = claim.prevIds[0];
      consumed.add(id);
      writeRecord(observation, id, "anchored", true);
      appendEvent({
        at,
        kind: "resolved",
        themeId: id,
        from: [],
        anchors: [...observation.anchors],
        state: "anchored",
        evidenceRefs: observation.evidenceRefs,
        note: "resolved by an explicit decision (assign): a human declared that these anchors belong to this identity",
      });
      return;
    }

    if (claim.kind === "new" || claim.kind === "decision-create") {
      const id = themeIdentityIdFor(observation.anchors);
      writeRecord(observation, id, "anchored", false);
      appendEvent({
        at,
        kind: "created",
        themeId: id,
        from: [],
        anchors: [...observation.anchors],
        state: "anchored",
        evidenceRefs: observation.evidenceRefs,
        note:
          claim.kind === "decision-create"
            ? "resolved by an explicit decision (create): these anchors overlap an existing identity, and a human declared them a NEW subject"
            : "no previous identity shares an anchor with this theme",
      });
      return;
    }

    if (shrunk.has(index)) {
      const parentId = shrunk.get(index) as string;
      consumed.add(parentId);
      const previousRecord = next.identities[parentId];
      const removed = previousRecord ? previousRecord.anchors.filter((token) => !observation.anchors.includes(token)) : [];
      writeRecord(observation, parentId, "anchored", true);
      appendEvent({
        at,
        kind: "anchors_retired",
        themeId: parentId,
        from: [],
        anchors: [...observation.anchors],
        state: "anchored",
        evidenceRefs: observation.evidenceRefs,
        note: `${removed.length} anchor(s) were dropped without appearing in another theme: ${removed.join(", ")}`,
      });
      return;
    }

    if (splitChildren.has(claim.prevIds[0] ?? "")) {
      // handled by the per-parent split pass below
      return;
    }

    if (claim.kind === "exact" || claim.kind === "absorb") {
      const predecessors = claim.prevIds;
      const exact = predecessors.find((id) => setEquals(preById.get(id)?.anchors ?? [], observation.anchors));
      const successorId = predecessors.length === 1 ? predecessors[0] : exact ?? themeIdentityIdFor(observation.anchors);
      // Capture the BEFORE state: `writeRecord` mutates this very record, so anything read after it
      // would be the new value and the `renamed`/`re-appeared` notes would be self-fulfilling.
      const previousRecord = next.identities[successorId] as ThemeIdentityRecord | undefined;
      const beforeKey = previousRecord ? previousRecord.displayKey : null;
      const beforeTitle = previousRecord ? previousRecord.displayTitle : null;
      const wasRetired = Boolean(previousRecord && previousRecord.retired);
      const retiredAtBefore = previousRecord ? previousRecord.retiredAt : null;
      const displayChanged = Boolean(previousRecord) && (beforeKey !== observation.key || beforeTitle !== observation.title);
      const anchorsChanged = Boolean(previousRecord) && !setEquals(previousRecord.anchors, observation.anchors);

      for (const predecessorId of predecessors) {
        consumed.add(predecessorId);
        if (predecessorId === successorId) continue;
        // Marked retired WITHOUT its own `retired` row: the `merged_into` rows below are the journal
        // of this transition, and one transition must not produce two competing explanations.
        const record = next.identities[predecessorId];
        if (record) {
          record.retired = true;
          record.retiredAt = at;
        }
      }

      writeRecord(observation, successorId, "anchored", displayChanged);

      if (wasRetired) {
        appendEvent({
          at,
          kind: "resolved",
          themeId: successorId,
          from: [],
          anchors: [...observation.anchors],
          state: "anchored",
          evidenceRefs: observation.evidenceRefs,
          note: `the identity re-appeared after being retired at ${retiredAtBefore ?? "an earlier run"}; the id is KEPT — a subject that comes back is the same subject`,
        });
      }
      if (predecessors.length > 1) {
        for (const predecessorId of predecessors) {
          appendEvent({
            at,
            kind: "merged_into",
            themeId: successorId,
            from: [predecessorId],
            anchors: [...observation.anchors],
            state: "anchored",
            evidenceRefs: unionEvidenceRefs(next.identities[predecessorId]?.evidenceRefs ?? [], observation.evidenceRefs),
            note: `${predecessorId} is entirely contained in this theme: the two subjects are now one. Lineage: ${predecessorId} → ${successorId}`,
          });
        }
      } else if (anchorsChanged) {
        const added = observation.anchors.filter((token) => !(preById.get(successorId)?.anchors ?? []).includes(token));
        appendEvent({
          at,
          kind: "anchors_extended",
          themeId: successorId,
          from: [],
          anchors: [...observation.anchors],
          state: "anchored",
          evidenceRefs: observation.evidenceRefs,
          note: `${added.length} anchor(s) added: ${added.join(", ")} (the identity is unchanged — an extension is not a rename)`,
        });
      }
      if (displayChanged) {
        appendEvent({
          at,
          kind: "renamed",
          themeId: successorId,
          from: [],
          anchors: [...observation.anchors],
          state: "anchored",
          evidenceRefs: observation.evidenceRefs,
          note: `display changed (key ${JSON.stringify(beforeKey)} → ${JSON.stringify(observation.key)}, title ${JSON.stringify(beforeTitle)} → ${JSON.stringify(
            observation.title,
          )}) with the anchors unchanged`,
        });
      }
    }
  });

  // ── pass 6: split children (a new id per piece, one `split_from` row each) ──────────────
  for (const [parentId, indices] of splitChildren.entries()) {
    consumed.add(parentId);
    const parentRecord = next.identities[parentId];
    const children: string[] = [];
    for (const index of indices) {
      const observation = observations[index];
      const id = themeIdentityIdFor(observation.anchors);
      children.push(id);
      writeRecord(observation, id, "anchored", false);
      appendEvent({
        at,
        kind: "split_from",
        themeId: id,
        from: [parentId],
        anchors: [...observation.anchors],
        state: "anchored",
        evidenceRefs: unionEvidenceRefs(parentRecord?.evidenceRefs ?? [], observation.evidenceRefs),
        note: `a disjoint piece of ${parentId}: the subject split. Lineage: ${parentId} → ${id}`,
      });
    }
    if (parentRecord) {
      const union = new Set(indices.flatMap((index) => observations[index].anchors));
      const dropped = parentRecord.anchors.filter((token) => !union.has(token));
      retire(
        parentId,
        `superseded by a split into ${children.length} theme(s) (${children.join(", ")})${
          dropped.length > 0 ? `; ${dropped.length} anchor(s) were claimed by no piece: ${dropped.join(", ")}` : ""
        }`,
        "retired",
        children,
      );
    }
    consumed.add(parentId);
  }

  // ── pass 7: identities nothing is observing any more are RETIRED (never silently deleted) ──
  // An identity that an UNRESOLVED observation names as a candidate is NOT retired: its fate is
  // undecided, and reporting "nothing carries these anchors" while two themes are literally arguing
  // over them would be a false statement (硬规则 3b).
  const contested = new Set(unresolvedEntries.flatMap((entry) => entry.candidates.map((candidate) => candidate.id)));
  for (const entry of pre) {
    if (entry.retired) continue;
    if (consumed.has(entry.id)) continue;
    if (splitChildren.has(entry.id)) continue;
    if (contested.has(entry.id)) continue;
    retire(entry.id, "no theme in this run carries this identity's anchors (the subject disappeared or its anchors moved)");
  }

  // ── pass 8: rebuild the unresolved list for THIS run, deterministically ─────────────────
  unresolvedEntries.sort((a, b) => a.anchors.join(",").localeCompare(b.anchors.join(",")));
  next.unresolved = unresolvedEntries;
  next.updatedAt = at;
  next.runCount += 1;

  return {
    state: "resolved",
    ledger: next,
    events: newEvents,
    unresolved: unresolvedEntries,
    readings: themeIdentityReadings(next),
  };
}

/** Classify one observation against a set of identities. See `resolveThemeIdentities` for the
 *  containment table this implements; there is no numeric similarity threshold anywhere. */
function classifyAgainst(
  observation: ThemeObservation,
  pre: ReadonlyArray<{ id: string; anchors: string[]; retired: boolean; state: "anchored" | "proposed" }>,
): Claim {
  const anchors = observation.anchors;
  const exact = pre.filter((entry) => setEquals(entry.anchors, anchors));
  const absorbs = pre.filter((entry) => entry.anchors.length > 0 && entry.anchors.length < anchors.length && subsetOf(entry.anchors, anchors));
  const pieces = pre.filter((entry) => anchors.length < entry.anchors.length && subsetOf(anchors, entry.anchors));
  const touching = pre.filter((entry) => overlapsOf(entry.anchors, anchors).length > 0);

  if (absorbs.length > 0) {
    // The observation swallows ≥1 older identity. If one of the exact matches is among the
    // predecessors, that one keeps its id (the others are absorbed into it) — the most stable choice.
    const predecessors = [...new Set([...absorbs.map((entry) => entry.id), ...exact.map((entry) => entry.id)])];
    return { kind: "absorb", prevIds: predecessors.sort(), reason: null };
  }
  if (exact.length === 1) return { kind: "exact", prevIds: [exact[0].id], reason: null };
  if (exact.length > 1) {
    return {
      kind: "unresolved",
      prevIds: exact.map((entry) => entry.id).sort(),
      reason: `${exact.length} previous identities carry exactly this anchor set (${exact
        .map((entry) => entry.id)
        .join(", ")}) — a duplicated anchor set cannot name one subject`,
    };
  }
  if (pieces.length === 1) return { kind: "piece", prevIds: [pieces[0].id], reason: null };
  if (pieces.length > 1) {
    return {
      kind: "unresolved",
      prevIds: pieces.map((entry) => entry.id).sort(),
      reason: `this theme's anchors are a subset of ${pieces.length} different identities (${pieces
        .map((entry) => entry.id)
        .join(", ")}) — which parent it splits from cannot be told`,
    };
  }
  if (touching.length > 0) {
    return {
      kind: "partial",
      prevIds: touching.map((entry) => entry.id).sort(),
      reason: null,
    };
  }
  return { kind: "new", prevIds: [], reason: null };
}

/** Classify one observation against the pre-run identities.
 *
 *  LIVING IDENTITIES TAKE PRECEDENCE OVER DEAD ONES: the observation is matched against the active
 *  identities first, and only when nothing alive relates to its anchors at all is a RETIRED identity
 *  considered (a subject that disappears and returns reclaims its id). Without that order, an
 *  un-merge would be reported as "the two old ids came back" instead of the `split_from` it actually
 *  is, and the lineage would stop explaining the change. */
function classify(
  observation: ThemeObservation,
  pre: ReadonlyArray<{ id: string; anchors: string[]; retired: boolean; state: "anchored" | "proposed" }>,
  decisions: ReadonlyMap<string, ThemeDecision>,
): Claim {
  const decision = decisions.get(observation.anchors.join(","));
  if (decision) {
    if (decision.action === "assign") return { kind: "decision-assign", prevIds: [decision.id], reason: null };
    return { kind: "decision-create", prevIds: [], reason: null };
  }

  if (observation.anchors.length === 0) {
    return observation.key ? { kind: "proposed", prevIds: [], reason: null } : { kind: "unresolved", prevIds: [], reason: "no anchors and no declared key" };
  }

  const active = classifyAgainst(
    observation,
    pre.filter((entry) => !entry.retired),
  );
  if (active.kind !== "new") return active;
  return classifyAgainst(
    observation,
    pre.filter((entry) => entry.retired),
  );
}

// ── LINEAGE REPLAY ────────────────────────────────────────────────────────────────────────

/**
 * Rebuild every identity from the EVENT JOURNAL ALONE (AC4: "the merge/split lineage is replayable
 * from the store"). The replay deliberately does not read `ledger.identities`; it re-derives them
 * and then compares, so the comparison is a measurement, not an echo:
 *   · a journal that disagrees with the stored identities → `not-evaluated` with the disagreement;
 *   · a truncated journal → `not-evaluated` (the surviving suffix is not the history);
 *   · an event whose payload is unreadable → `not-evaluated`.
 */
export function replayThemeLineage(ledger: ThemeIdentityLedger): GraphLineageReplay {
  const issues: ThemeIdentityIssue[] = [];
  if (!ledger || ledger.schemaVersion !== THEME_IDENTITY_SCHEMA_VERSION) {
    return {
      state: "not-evaluated",
      reason: `ledger schemaVersion is not ${THEME_IDENTITY_SCHEMA_VERSION}`,
      identities: null,
      edges: [],
      issues: [{ code: "THEME_LEDGER_VERSION_UNSUPPORTED", path: "schemaVersion", message: "cannot replay a ledger from another shape version" }],
    };
  }
  if (ledger.eventsTruncated) {
    return {
      state: "not-evaluated",
      reason: `the event journal was truncated at ${MAX_THEME_EVENTS} rows — the surviving suffix is not the lineage`,
      identities: null,
      edges: [],
      issues: [{ code: "THEME_LEDGER_TRUNCATED", path: "events", message: `eventsTruncated=true (cap ${MAX_THEME_EVENTS})` }],
    };
  }

  const rebuilt: Record<string, { anchors: string[]; retired: boolean; state: "anchored" | "proposed" }> = {};
  const edges: LineageEdge[] = [];
  const events = [...ledger.events].sort((a, b) => a.seq - b.seq);
  let lastSeq = 0;
  for (const [index, event] of events.entries()) {
    if (typeof event.seq !== "number" || event.seq <= lastSeq) {
      issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `events[${index}].seq`, message: `seq must strictly increase (got ${event.seq} after ${lastSeq})` });
      continue;
    }
    lastSeq = event.seq;
    const anchors = Array.isArray(event.anchors) ? [...event.anchors] : [];
    const state = event.state === "proposed" ? "proposed" : "anchored";
    switch (event.kind) {
      case "created": {
        if (!event.themeId) {
          issues.push({ code: "THEME_LEDGER_FIELD_MISSING", path: `events[${index}].themeId`, message: "a `created` event must name the identity" });
          break;
        }
        rebuilt[event.themeId] = { anchors, retired: false, state };
        break;
      }
      case "resolved":
      case "anchors_extended":
      case "anchors_retired": {
        if (!event.themeId || !rebuilt[event.themeId]) {
          issues.push({ code: "THEME_LEDGER_FIELD_MISSING", path: `events[${index}].themeId`, message: `a \`${event.kind}\` event must name an identity the journal already created` });
          break;
        }
        rebuilt[event.themeId] = { anchors, retired: false, state };
        break;
      }
      case "renamed": {
        if (!event.themeId || !rebuilt[event.themeId]) {
          issues.push({ code: "THEME_LEDGER_FIELD_MISSING", path: `events[${index}].themeId`, message: "a `renamed` event must name an existing identity" });
        }
        break;
      }
      case "merged_into": {
        if (!event.themeId) {
          issues.push({ code: "THEME_LEDGER_FIELD_MISSING", path: `events[${index}].themeId`, message: "a `merged_into` event must name the successor" });
          break;
        }
        for (const predecessor of event.from) {
          if (rebuilt[predecessor]) rebuilt[predecessor].retired = true;
          edges.push({ kind: "merged_into", from: predecessor, to: event.themeId, at: event.at, evidenceRefs: event.evidenceRefs ?? [] });
        }
        // The successor may already exist (a merge into an exact match); its anchors are the union.
        rebuilt[event.themeId] = { anchors: rebuilt[event.themeId] ? [...new Set([...rebuilt[event.themeId].anchors, ...anchors])].sort() : anchors, retired: false, state };
        break;
      }
      case "split_from": {
        if (!event.themeId || event.from.length === 0) {
          issues.push({ code: "THEME_LEDGER_FIELD_MISSING", path: `events[${index}]`, message: "a `split_from` event must name the child and the parent" });
          break;
        }
        rebuilt[event.themeId] = { anchors, retired: false, state };
        edges.push({ kind: "split_from", from: event.from[0], to: event.themeId, at: event.at, evidenceRefs: event.evidenceRefs ?? [] });
        break;
      }
      case "retired": {
        if (!event.themeId || !rebuilt[event.themeId]) {
          issues.push({ code: "THEME_LEDGER_FIELD_MISSING", path: `events[${index}].themeId`, message: "a `retired` event must name an existing identity" });
          break;
        }
        rebuilt[event.themeId].retired = true;
        break;
      }
      case "unresolved": {
        break; // an unresolved observation creates nothing: there is no identity to rebuild
      }
      default: {
        issues.push({ code: "THEME_LEDGER_FIELD_WRONG_TYPE", path: `events[${index}].kind`, message: `unregistered event kind ${JSON.stringify(event.kind)}` });
      }
    }
  }
  if (issues.length > 0) {
    return { state: "not-evaluated", reason: `${issues.length} unreplayable event(s); first: ${issues[0].code}@${issues[0].path}`, identities: null, edges, issues };
  }

  // Compare the rebuilt state with the stored one. A disagreement means the journal is not the
  // history of the ledger — exactly the case where replaying would produce a confident wrong answer.
  const storedIds = Object.keys(ledger.identities).sort();
  const rebuiltIds = Object.keys(rebuilt).sort();
  const missing = storedIds.filter((id) => !rebuiltIds.includes(id));
  const extra = rebuiltIds.filter((id) => !storedIds.includes(id));
  if (missing.length > 0) issues.push({ code: "THEME_LEDGER_TRUNCATED", path: "identities", message: `identity(ies) with no creating event: ${missing.join(", ")}` });
  if (extra.length > 0) issues.push({ code: "THEME_LEDGER_TRUNCATED", path: "events", message: `event(s) create identity(ies) the ledger does not hold: ${extra.join(", ")}` });
  for (const id of storedIds) {
    const stored = ledger.identities[id];
    const replayed = rebuilt[id];
    if (!replayed) continue;
    if (!setEquals(canonicalAnchors(stored.anchors), canonicalAnchors(replayed.anchors))) {
      issues.push({ code: "THEME_LEDGER_TRUNCATED", path: `identities.${id}.anchors`, message: `journal says ${JSON.stringify(replayed.anchors)} but the ledger says ${JSON.stringify(stored.anchors)}` });
    }
    if (Boolean(stored.retired) !== Boolean(replayed.retired)) {
      issues.push({ code: "THEME_LEDGER_TRUNCATED", path: `identities.${id}.retired`, message: `journal says retired=${replayed.retired} but the ledger says retired=${Boolean(stored.retired)}` });
    }
  }
  if (issues.length > 0) {
    return { state: "not-evaluated", reason: `the journal does not reproduce the ledger (${issues.length} disagreement(s))`, identities: null, edges, issues };
  }
  return { state: "ok", reason: null, identities: rebuilt, edges, issues: [] };
}

// ── READINGS ──────────────────────────────────────────────────────────────────────────────

export function themeIdentityReadings(ledger: ThemeIdentityLedger): ThemeIdentityReadings {
  const records = Object.values(ledger.identities);
  const eventKindCounts: Record<string, number> = {};
  for (const event of ledger.events) eventKindCounts[event.kind] = (eventKindCounts[event.kind] ?? 0) + 1;
  return {
    runCount: ledger.runCount,
    identityCount: records.length,
    anchoredCount: records.filter((record) => record.state === "anchored" && !record.retired).length,
    proposedCount: records.filter((record) => record.state === "proposed" && !record.retired).length,
    retiredCount: records.filter((record) => record.retired).length,
    unresolvedCount: ledger.unresolved.length,
    eventCount: ledger.events.length,
    eventsTruncated: ledger.eventsTruncated,
    eventKindCounts,
    identityIds: records.map((record) => record.id).sort(),
  };
}

/** The ids (and their anchors) an observation resolved to — the reading a caller quotes when it
 *  needs "which stable identity does this theme have", with `unresolved` kept as its own answer. */
export function identityOfObservation(
  ledger: ThemeIdentityLedger,
  observation: ThemeObservation,
): { state: "anchored" | "proposed" | "unresolved"; id: string | null; reason: string | null } {
  const anchors = canonicalAnchors(observation.anchors);
  if (anchors.length === 0) {
    if (observation.key) return { state: "proposed", id: provisionalIdentityIdFor(observation.key), reason: "no anchors — provisional id from the declared key" };
    return { state: "unresolved", id: null, reason: "no anchors and no declared key" };
  }
  const match = Object.values(ledger.identities).find((record) => setEquals(record.anchors, anchors));
  if (match) return { state: match.state, id: match.id, reason: null };
  const unresolved = ledger.unresolved.find((entry) => entry.anchors.join(",") === anchors.join(","));
  return { state: "unresolved", id: null, reason: unresolved?.reason ?? "no identity in the ledger carries exactly this anchor set" };
}
