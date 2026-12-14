// fan-in/validated-candidate.ts — the LOCK-OUTSIDE verification record + LOCK-INSIDE compare-and-swap
// contract for the develop-target mechanical fan-in
// (tasks/gap-fanin-validated-candidate-outside-global-lock).
//
// THE PROBLEM THIS MODULE EXISTS FOR. The mechanical fan-in used to hold the GLOBAL fan-in lock
// (`<git-common-dir>/fan-in.lock`, events in `.quay/fan-in-lock-events.jsonl`) across the WHOLE
// merge→checks→suite→ff段. The full suite is the ~20-minute part, so a global correctness lock was
// held for the entire verification and every other task's landing queued behind it. The verification
// does NOT need the global lock: it runs against an ISOLATED CANDIDATE (the task's own worktree
// branch, which already merged the merge target). Only the final ref move needs it.
//
// THE SPLIT (this task's DoD, verbatim): "所有 pre-landing gate 在锁外针对精确 candidate 运行，锁内只做
// ref 一致性校验及已验证对象的原子快进".
//
//   ┌ LOCK OUTSIDE ──────────────────────────────────────────────┐
//   │ baseSha   = <mergeTarget> tip AT candidate construction     │  ← the CAS expected value
//   │ merge the target into the task worktree, run EVERY           │
//   │ pre-landing gate + the full suite against that tree, then    │
//   │ candidateSha = the worktree tip the gates+suite actually ran │  ← the CAS target object
//   │ append `validated-candidate` to the ledger                  │
//   └─────────────────────────────────────────────────────────────┘
//   ┌ LOCK INSIDE (global fan-in lock + the ms-scale merge lock) ─┐
//   │ CAS: <mergeTarget> tip === baseSha ?                        │
//   │   no  ⇒ candidate INVALID: refuse, append                    │
//   │         `candidate-invalidated`, land NOTHING                │
//   │   yes ⇒ ff <mergeTarget> to EXACTLY candidateSha (no        │
//   │         re-merge, no reuse of the old verification for a     │
//   │         DIFFERENT tree), append `candidate-landed`           │
//   └─────────────────────────────────────────────────────────────┘
//
// WHY THE RECORD IS LOAD-BEARING (not observability). The landing gate refuses to fast-forward
// unless the ledger carries a VALIDATED record matching (task, baseSha, candidateSha). That is what
// makes "only a candidate whose own pre-landing checks passed may be landed" checkable rather than
// asserted — and it is why a record that cannot be written is a REFUSAL, not a warning (hard rule
// 3/3b: a missing record must never be readable as "validated").
//
// EVIDENCE ON FAILURE (AC4). A refused/invalidated landing does NOT delete the candidate: the
// ledger keeps the `validated-candidate` + `candidate-invalidated` pair (each with the observed tip),
// and the worktree/branch stay where they are — the retry needs that evidence, and the only
// un-retryable failure is one whose唯一 evidence was cleaned up.

import fs from "node:fs";
import path from "node:path";

/** The repo-relative ledger carrier (gitignored, declared in docs/carrier-registry.json). One JSONL
 *  line per event; append-only. Events: `validated-candidate` | `candidate-invalidated` |
 *  `candidate-landed`. */
export const CANDIDATE_LEDGER_REL = ".quay/fan-in-validated-candidates.jsonl";

/** The identity of a candidate that has PASSED every pre-landing gate (the object the lock-inside
 *  compare-and-swap is allowed to fast-forward the merge target to). */
export interface ValidatedCandidate {
  /** the task whose fan-in built the candidate. */
  task: string;
  /** the branch the candidate would be landed into (`develop` for the develop-target path). */
  mergeTarget: string;
  /** the merge-target tip the candidate was built FROM — the ONLY value the lock-inside CAS accepts
   *  as "the target has not moved since verification". */
  baseSha: string;
  /** the exact commit every pre-landing gate (and the suite certificate) ran against, and the exact
   *  commit the merge target must become. ⛔ Not a branch name: a branch can move after verification. */
  candidateSha: string;
  /** the commit the full suite actually observed (the certificate's `suite_head`); null when the run
   *  reused a previous green (doc-only delta) or never ran a suite. */
  suiteHead?: string | null;
  /** the worktree the checks ran in (diagnostic: retained on a refused landing). */
  worktree?: string | null;
  /** the dispatch runId (diagnostic only — ⛔ never part of the CAS identity). */
  runId?: string | null;
  /** why this candidate exists / how it was verified. For the inert-base-advance recovery
   *  (`fan-in/ff-merge.ts`) the landed candidate is a RE-MERGE of the verified tree with an inert
   *  merge-target advance, so the record must say so instead of looking like an ordinary
   *  verification of a fresh commit. */
  reason?: string | null;
}

/** One ledger line. `event` discriminates; `ts`/`epoch` are the record's own time. */
export interface CandidateLedgerRecord extends ValidatedCandidate {
  event: string;
  ts: string;
  epoch: number;
  /** carried by `candidate-invalidated`: the merge-target tip OBSERVED at CAS time. */
  observedTip?: string | null;
  /** carried by `candidate-invalidated` / `candidate-landed`: why the verdict was reached. */
  reason?: string | null;
  /** carried by `candidate-landed`: the merge target's tip AFTER the ff (must equal candidateSha). */
  landedSha?: string | null;
}

export interface CandidateCasVerdict {
  ok: boolean;
  /** false = the property could not be judged (an unreadable tip); ⛔ never folded into `ok`. */
  evaluated: boolean;
  reason: string;
}

export interface LedgerRead {
  /** THREE states (hard rule 3b): `absent` (no ledger yet) and `unreadable` (present but not
   *  parseable as records) are distinct from `ok` and from each other. */
  state: "ok" | "absent" | "unreadable";
  records: CandidateLedgerRecord[];
  /** lines that are not JSON objects (the file HAS content, part of it is not a record). */
  malformed: number;
  reason: string | null;
}

/** `<root>/.quay/fan-in-validated-candidates.jsonl` — THE path (single definition; consumers never
 *  re-spell it). */
export function candidateLedgerPath(root: string): string {
  return path.join(root, CANDIDATE_LEDGER_REL);
}

function isoOf(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function appendRecord(ledgerPath: string, rec: Record<string, unknown>, now: () => Date): { ok: boolean; reason: string | null } {
  try {
    fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
    fs.appendFileSync(ledgerPath, `${JSON.stringify(rec)}\n`);
    return { ok: true, reason: null };
  } catch (e) {
    return { ok: false, reason: (e as Error)?.message ?? String(e) };
  }
}

/**
 * Append the `validated-candidate` record — written LOCK-OUTSIDE, after every pre-landing gate passed
 * and before the landing lock is requested. A write failure is returned (⛔ not thrown, ⛔ not swallowed):
 * the caller must treat it as a refusal, because the landing gate will not find the record it needs.
 */
export function recordValidatedCandidate(
  ledgerPath: string,
  c: ValidatedCandidate,
  now: () => Date = () => new Date(),
): { ok: boolean; reason: string | null; epoch: number } {
  const d = now();
  const rec: CandidateLedgerRecord = {
    event: "validated-candidate",
    task: c.task,
    mergeTarget: c.mergeTarget,
    baseSha: c.baseSha,
    candidateSha: c.candidateSha,
    suiteHead: c.suiteHead ?? null,
    worktree: c.worktree ?? null,
    runId: c.runId ?? null,
    ...(c.reason ? { reason: c.reason } : {}),
    ts: isoOf(d),
    epoch: Math.floor(d.getTime() / 1000),
  };
  const w = appendRecord(ledgerPath, rec as unknown as Record<string, unknown>, now);
  return { ok: w.ok, reason: w.reason, epoch: rec.epoch };
}

/**
 * Append the `candidate-invalidated` record — the OLD candidate is dead: the merge target advanced
 * past the SHA the verification was built on, so its verification may NOT be reused for the new tip.
 * The next attempt must rebuild the candidate from the NEW tip and re-run the affected/all checks.
 */
export function markCandidateInvalidated(
  ledgerPath: string,
  args: {
    task: string;
    mergeTarget: string;
    baseSha: string;
    candidateSha: string;
    observedTip: string | null;
    reason: string;
    runId?: string | null;
    suiteHead?: string | null;
    worktree?: string | null;
  },
  now: () => Date = () => new Date(),
): { ok: boolean; reason: string | null } {
  const d = now();
  const rec: CandidateLedgerRecord = {
    event: "candidate-invalidated",
    task: args.task,
    mergeTarget: args.mergeTarget,
    baseSha: args.baseSha,
    candidateSha: args.candidateSha,
    suiteHead: args.suiteHead ?? null,
    worktree: args.worktree ?? null,
    runId: args.runId ?? null,
    observedTip: args.observedTip,
    reason: args.reason,
    ts: isoOf(d),
    epoch: Math.floor(d.getTime() / 1000),
  };
  return appendRecord(ledgerPath, rec as unknown as Record<string, unknown>, now);
}

/** Append the `candidate-landed` record — written INSIDE the lock, after the ff succeeded. Its
 *  `landedSha` is the reader's proof that the merge target became EXACTLY the verified candidate
 *  (⛔ never a different tree, and never a re-merge of the advanced target). */
export function recordCandidateLanded(
  ledgerPath: string,
  args: {
    task: string;
    mergeTarget: string;
    baseSha: string;
    candidateSha: string;
    landedSha: string | null;
    runId?: string | null;
    suiteHead?: string | null;
    worktree?: string | null;
  },
  now: () => Date = () => new Date(),
): { ok: boolean; reason: string | null } {
  const d = now();
  const rec: CandidateLedgerRecord = {
    event: "candidate-landed",
    task: args.task,
    mergeTarget: args.mergeTarget,
    baseSha: args.baseSha,
    candidateSha: args.candidateSha,
    landedSha: args.landedSha,
    suiteHead: args.suiteHead ?? null,
    worktree: args.worktree ?? null,
    runId: args.runId ?? null,
    ts: isoOf(d),
    epoch: Math.floor(d.getTime() / 1000),
  };
  return appendRecord(ledgerPath, rec as unknown as Record<string, unknown>, now);
}

/**
 * Read the ledger as a THREE-state carrier. `absent` (never written), `unreadable` (any read/parse
 * failure of the whole file) and `ok` (with `malformed` counting the individual non-record lines) are
 * three different facts — a boolean "does it exist" makes "no record" and "cannot read" the same
 * value, which is exactly the shape that lets a refusal read as a pass (hard rule 3b).
 */
export function readCandidateLedger(ledgerPath: string): LedgerRead {
  let text: string;
  try {
    text = fs.readFileSync(ledgerPath, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return { state: "absent", records: [], malformed: 0, reason: null };
    return { state: "unreadable", records: [], malformed: 0, reason: (e as Error)?.message ?? String(e) };
  }
  const records: CandidateLedgerRecord[] = [];
  let malformed = 0;
  for (const line of String(text).split("\n")) {
    const s = line.trim();
    if (!s) continue;
    let j: unknown;
    try { j = JSON.parse(s); } catch { malformed++; continue; }
    if (j === null || typeof j !== "object" || Array.isArray(j)) { malformed++; continue; }
    const r = j as CandidateLedgerRecord;
    if (typeof r.event !== "string" || typeof r.task !== "string") { malformed++; continue; }
    records.push(r);
  }
  return { state: "ok", records, malformed, reason: null };
}

/**
 * Find the `validated-candidate` record that authorizes exactly this landing: same task, same
 * merge-target base SHA AND same candidate SHA. ⛔ Every field participates — a concurrent unrelated
 * candidate (another task, another base, another candidate SHA) must never be admitted as "the"
 * current candidate.
 */
export function findValidatedCandidate(
  records: CandidateLedgerRecord[],
  key: { task: string; baseSha: string; candidateSha: string },
): CandidateLedgerRecord | null {
  let found: CandidateLedgerRecord | null = null;
  for (const r of records) {
    if (r.event !== "validated-candidate") continue;
    if (r.task !== key.task) continue;
    if (r.baseSha !== key.baseSha) continue;
    if (r.candidateSha !== key.candidateSha) continue;
    // last one wins: a re-verified identical candidate re-appends (same identity ⇒ same verdict)
    found = r;
  }
  return found;
}

/**
 * The task's MOST RECENT candidate event (file order = append order; the last matching line wins).
 * PURE.
 */
export function lastCandidateEvent(
  records: CandidateLedgerRecord[],
  task: string,
): CandidateLedgerRecord | null {
  let last: CandidateLedgerRecord | null = null;
  for (const r of records ?? []) {
    if (!r || r.task !== task) continue;
    last = r;
  }
  return last;
}

/**
 * Is the current attempt a STALE RETRY? True when the task's most recent candidate event is a
 * `candidate-invalidated` (or when a `validated-candidate` was recorded and then invalidated) and no
 * `candidate-landed` followed it: the earlier verification belongs to a DIFFERENT tree, so this attempt
 * must re-verify rather than reuse it (AC2 — "旧验证结果不能复用为通过"). PURE.
 */
export function candidateRetryAfterInvalidation(
  records: CandidateLedgerRecord[],
  task: string,
): boolean {
  return lastCandidateEvent(records, task)?.event === "candidate-invalidated";
}

/**
 * THE LOCK-INSIDE CHECK: may this validated candidate be fast-forwarded into the merge target?
 *
 * The ONLY two facts consulted are (a) the validated record — which encodes what the pre-landing
 * checks actually verified — and (b) the merge target's tip read INSIDE the lock. The candidate is
 * landable iff `observedTip === record.baseSha`: the target has not moved since the candidate was
 * built, so a fast-forward to `record.candidateSha` is both a pure ref move and a move to the tree
 * the gates/suite verified. Anything else is a STALE candidate: it must be invalidated and rebuilt
 * from the new tip — never re-merged on top of (that would land a tree no gate ever saw).
 *
 * PURE.
 */
export function checkCandidateCas(
  record: CandidateLedgerRecord | null,
  observedTip: string | null,
): CandidateCasVerdict {
  if (record === null) {
    // Refusal, and a JUDGED one: the ledger was read and carries no record for this candidate. A
    // candidate with no validation record must never land (硬规则 3b: "no record" ≠ "validated").
    return { ok: false, evaluated: true, reason: "no-matching-validated-candidate" };
  }
  if (typeof observedTip !== "string" || observedTip.length === 0) {
    // 缺值 = 未查 (hard rule 6): an unreadable tip cannot prove the target did not move ⇒ refuse,
    // and say `evaluated:false` so the refusal is attributable to a missing reading rather than to
    // a genuine advance.
    return { ok: false, evaluated: false, reason: "observed-tip-unreadable (NOT-EVALUATED)" };
  }
  if (observedTip === record.baseSha) {
    return { ok: true, evaluated: true, reason: "base-sha-unchanged" };
  }
  return {
    ok: false,
    evaluated: true,
    reason: `base-advanced: recorded ${record.baseSha} observed ${observedTip}`,
  };
}
