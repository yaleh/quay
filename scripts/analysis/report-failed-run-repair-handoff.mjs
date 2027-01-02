#!/usr/bin/env node
// scripts/analysis/report-failed-run-repair-handoff.mjs — THE FAILED-RUN REPAIR HANDOFF's criterion
// (task gap-report-failed-run-obligation-repair-handoff)
//
// ── WHAT THIS ANSWERS ────────────────────────────────────────────────────────────────────────
// 「一个真实的失败 report run —— 它留下的 Q8 义务、既有修复的归属与版本、以及同一原回复在修复
//   编解码器下的零模型重判结果 —— 是否被【既有 meta 消费路径】真正接过去，并且能被一个新进程
//   在没有任何父会话记忆的条件下重新读出？」
//
// Every arm READS a real carrier and RE-RUNS the shipping judge over the SAME bytes. ⛔ No arm
// accepts a declaration, a file's existence, a historical hand-replay (`replay-u000.json`), an
// author-typed `consumed: true`, or this file's own echo:
//
//   LINK          a declaration exists for the run and parses; ⛔ 「declared」 alone never satisfies
//                 the obligation arm below it. Its detail also carries the SECOND half of the
//                 readiness axis — `repairInTree`: is the declared repair revision already an
//                 ancestor of HEAD (`true` / `false` / `null` = could not decide)? A codec mismatch
//                 means 「land it」 only when that answer is `false`; a repair that is ALREADY here
//                 cannot be made true by landing it again (gap-meta-evaluatereportrepairlink)
//   EVENT         the run is TERMINAL FAILED and the attempt carrier holds the COMPLETE refused
//                 bytes: the record's own digest re-derives, `rawHash` re-hashes `rawText`, and the
//                 attempt's `inputHash` is the one the run's accepted PLAN dispatched
//   OBLIGATION    the declared obligation is a REAL task whose `goal_ac` is the declared AC
//   OWNER         the declared repair owner RESOLVES against a carrier: an ABI task in the store, or
//                 a commit that exists AND touches the repaired codec
//   SCOPE         the unit's own membership is RE-DERIVED from the frozen corpus (`planTaskUnits`),
//                 and its membership hash must re-derive the shard id's unit id. ⇒ 「unit 4 of
//                 corpus 10」 is a computed pair of numbers, and substituting the corpus for the unit
//                 breaks the hash — it does not merely disagree with a constant
//   REJUDGE       the SHIPPING codec re-judges the attempt's own `rawText` against the run's own
//                 frozen corpus + that unit's catalog: zero model calls, no new decode path
//   CONSUMPTION   the REAL meta round carrier (`.quay/meta-driver-round.jsonl`) holds at least one
//                 Fact, written AFTER this implementation's revision, that binds the run, that
//                 revision, the input hash, the re-judgment and the next action
//   IMMUTABILITY  the failed run.json, the attempt record, the frozen snapshot and the `latest`
//                 pointer are byte-identical to the recorded pre-execution baseline, and the
//                 obligation task's body/AC/DoD/status are unchanged
//   CONTROLS      four DEFECTS are injected in memory (unbound link, missing obligation segment,
//                 tampered rawHash, corpus-scope substituted for the unit scope); each must turn ITS
//                 OWN arm red with a NAMED non-pass. A criterion that cannot fail is not a measurement.
//
// ── EXIT CODES ──────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED (or an injected control did not go red).
//   2 = usage error.   3 = NOT-EVALUATED — a carrier this criterion needs is absent (no declaration,
//       no run, no snapshot). Nonzero on purpose: 「读不到输入」 must never aggregate to green (硬规则 3b).
//
// ── WHAT IT REFUSES TO DO ───────────────────────────────────────────────────────────────────
//  · ⛔ No model call, no network, no spend: the re-judgment is the shipping codec over bytes that
//    are already on disk.
//  · ⛔ It never writes a run, an attempt, a report or `latest`; ⛔ it never re-opens or re-succeeds
//    the failed run. `--emit` writes ONE projection carrier and nothing else.
//  · ⛔ It does not re-ask the model, does not rewrite the reply, and does not claim the obligation
//    is met: 「this reply reads correctly under the repaired codec」 is NOT 「Q8 passed」.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** WHERE THE CODE LIVES — this script's own checkout. The modules below are imported from HERE and
 *  nowhere else: a criterion that imported its judges from a different tree than the one being
 *  judged could not tell 「the repair shipped」 from 「some other checkout has it」. */
const CODE_ROOT = path.resolve(HERE, "..", "..");
/** WHERE THE CARRIERS LIVE. Defaults to `CODE_ROOT` (production: one tree). A task worktree passes
 *  `--root` to point the READ side at the real workspace while the JUDGES come from the worktree —
 *  which is exactly the reading 「does my implementation, run against production's real carriers,
 *  reproduce this chain?」. ⛔ It never widens what the script may WRITE: `--emit` writes one
 *  projection carrier under the given root's `.quay/` and nothing else. */
let ROOT = CODE_ROOT;
const load = (rel) => import(pathToFileURL(path.join(CODE_ROOT, rel)).href);

const LINKS = await load("packages/quay/src/report/run-store/run-repair-links.ts");
const RUNS = await load("packages/quay/src/report/run-store/run-manifest.ts");
const ATTEMPTS = await load("packages/quay/src/report/run-store/analyzer-attempts.ts");
const LAYOUT = await load("packages/quay/src/report/run-store/layout.ts");
const LATEST = await load("packages/quay/src/report/run-store/latest-pointer.ts");
const TP = await load("packages/quay/src/semantic/domain-history/task-prompts.ts");
const CA = await load("packages/quay/src/semantic/domain-history/compact-answer.ts");

/** The ONE external declaration this criterion is about. Named here, ⛔ never inferred: a criterion
 *  that silently picked 「whatever link happens to parse」 could not tell 「the real case is bound」
 *  from 「some other case is」. */
const REAL = {
  runId: "rep-20270101T135653Z-cab602",
  shardId: "task:units:u000-df80677fd887",
  /** The obligation the failed evaluation was serving (Q8 / GOAL-932). */
  obligationTaskId: "gap-domain-history-real-project-evaluation",
  obligationAc: "AC-1108",
};
const EVIDENCE_REL = path.join("docs", "evidence", "report-failed-run-repair-handoff.json");
const READING_REL = path.join(".quay", "reports", "report-repair-reading.json");
const META_ROUND_REL = path.join(".quay", "meta-driver-round.jsonl");

// ── tiny utilities ──────────────────────────────────────────────────────────────────────────
const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");
const sha256File = (file) => sha256(fs.readFileSync(file));
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const rel = (p) => path.relative(ROOT, p) || ".";

/** git runs in the CODE checkout, ⛔ never in the carrier root: the repair revision is a commit of
 *  the codebase being JUDGED, and that is `CODE_ROOT` (the tree whose modules this script loaded).
 *  Running it against `--root` would make the owner check depend on which directory happened to
 *  hold the carriers. */
function git(args) {
  const out = spawnSync("git", args, { cwd: CODE_ROOT, encoding: "utf8" });
  // ⚠️ `status` is carried ALONGSIDE `ok`: `merge-base --is-ancestor` answers with 0 (yes) / 1 (no) /
  // anything-else (could not decide), and folding that third value into `false` is how 「I could not
  // look」 becomes 「it is not there」 (硬规则 3b).
  return { status: typeof out.status === "number" ? out.status : null, ok: out.status === 0, stdout: (out.stdout ?? "").trim(), stderr: (out.stderr ?? "").trim() };
}

/** IS THE DECLARED REPAIR REVISION ALREADY AN ANCESTOR OF THIS TREE? — the SECOND half of the
 *  readiness predicate, and the one this criterion was missing. `merge-base --is-ancestor` has THREE
 *  outcomes, so this returns three: `true` / `false` / `null` (undecidable — the git call failed or
 *  the revision is not a commit in this repository). ⛔ `null` is never coerced to `false`: the
 *  evaluator uses `false` to say 「the repair is absent, land it」, and issuing that instruction for a
 *  tree nobody could look at is exactly the defect this arm exists to remove. */
function repairAncestry(revision) {
  if (typeof revision !== "string" || revision.trim() === "") {
    return { inTree: null, detail: "the declaration names no repair revision, so its ancestry in this tree cannot be decided" };
  }
  const out = git(["merge-base", "--is-ancestor", revision, "HEAD"]);
  if (out.status === 0) return { inTree: true, detail: `${revision} IS an ancestor of HEAD — the repair is already in this tree` };
  if (out.status === 1) return { inTree: false, detail: `${revision} is NOT an ancestor of HEAD — the repair is absent from this tree` };
  return { inTree: null, detail: `whether ${revision} is an ancestor of HEAD could not be decided (git ${out.status === null ? "did not run" : `exited ${out.status}`}: ${out.stderr || "no stderr"})` };
}

/** The tasks this store holds, by id. An unparseable frontmatter is RETURNED as unreadable (⛔ never
 *  skipped: a skipped task would make 「no such task」 and 「unreadable task」 the same answer). */
function readTaskStore(root) {
  const dir = path.join(root, "tasks");
  const out = new Map();
  let files;
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort(); } catch { return { ok: false, tasks: out, reason: "tasks-dir-unreadable" }; }
  for (const file of files) {
    const id = file.replace(/\.md$/, "");
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    const end = text.startsWith("---") ? text.indexOf("\n---", 3) : -1;
    const fmRaw = end > 0 ? text.slice(3, end) : "";
    const body = end > 0 ? text.slice(end + 4) : text;
    let fm;
    try { fm = parseYaml(fmRaw) ?? {}; } catch (e) { out.set(id, { id, unreadable: String(e.message), file, body }); continue; }
    out.set(id, { id, fm, file, body });
  }
  return { ok: true, tasks: out, reason: null };
}

// ── the segments (each read from a carrier; ⛔ none is taken from the declaration) ───────────

/** ① every declaration any task carries, with the task that carries it. */
function readDeclarations(root) {
  const store = readTaskStore(root);
  const declarations = [];
  for (const task of store.tasks.values()) {
    if (task.unreadable) continue;
    const extra = task.fm && typeof task.fm === "object" ? task.fm.extra : null;
    const parses = LINKS.parseReportRepairLinks(extra);
    if (parses.length > 0) declarations.push({ taskId: task.id, parses });
  }
  return declarations;
}

/** ② the run + the attempt, exactly as the run store reads them. */
function readAttemptOf(root, runId, shardId, attempt, execution) {
  if (attempt !== null && execution !== null) {
    return { read: ATTEMPTS.readAnalyzerAttempt(root, runId, shardId, attempt, execution), ref: { attempt, execution } };
  }
  // The link named none ⇒ use the FIRST recorded attempt, and SAY which one that is.
  const all = ATTEMPTS.listAnalyzerAttempts(root, runId).filter((entry) => entry.record !== null && entry.record.shardId === shardId);
  if (all.length === 0) return { read: { state: "absent", record: null, reason: null }, ref: null };
  const first = all[0].record;
  return { read: ATTEMPTS.readAnalyzerAttempt(root, runId, shardId, first.attempt, first.execution ?? 1), ref: { attempt: first.attempt, execution: first.execution ?? 1 } };
}

/** ③ the owner: an ABI task in the store, or a commit that exists and touches the repaired codec. */
function resolveOwner(root, owner) {
  if (owner.kind === "abi-task") {
    const store = readTaskStore(root);
    const task = store.tasks.get(owner.id);
    if (task === undefined) return { state: "unresolved", kind: null, id: null, revision: null, detail: `no task ${owner.id} in this store` };
    if (task.unreadable) return { state: "unresolved", kind: null, id: null, revision: null, detail: `task ${owner.id} is unreadable: ${task.unreadable}` };
    const status = typeof task.fm.status === "string" ? task.fm.status : "unknown";
    return { state: "ok", kind: "abi-task", id: owner.id, revision: owner.revision, detail: `task ${owner.id} (status ${status})` };
  }
  // branch-commit: the commit must EXIST and must TOUCH the codec the repair moved. A commit id
  // alone proves nothing about who repaired what.
  const exists = git(["cat-file", "-e", `${owner.revision}^{commit}`]);
  if (!exists.ok) return { state: "unresolved", kind: null, id: null, revision: null, detail: `commit ${owner.revision} does not exist in this repository` };
  const changed = git(["show", "--name-only", "--format=", owner.revision]);
  const touchesCodec = changed.ok && changed.stdout.split("\n").some((f) => f.trim().startsWith("packages/quay/src/semantic/domain-history/"));
  if (!touchesCodec) return { state: "unresolved", kind: null, id: null, revision: null, detail: `commit ${owner.revision} touches no domain-history source, so it cannot own a codec repair` };
  const subject = git(["log", "-1", "--format=%s", owner.revision]).stdout;
  return { state: "ok", kind: "branch-commit", id: owner.id, revision: owner.revision, detail: `${owner.id} @ ${owner.revision.slice(0, 10)} — ${subject}` };
}

/** ④ THE SCOPE: re-derive the unit's membership from the FROZEN CORPUS, never from the reply.
 *  This is the arm that makes 「corpus 10 substituted for unit 4」 a NAMED non-pass: the unit id is
 *  `u<index>-<sha256(members.join("\n")).slice(0,12)>` (`planTaskUnits`), so a substituted member
 *  list cannot re-derive the shard id. */
function deriveUnitScope(root, run, attempt) {
  const snapshotId = (run.analyzer && run.analyzer.accepted && run.analyzer.accepted.snapshotId) || run.snapshotId;
  const source = run.analyzer && run.analyzer.accepted ? run.analyzer.accepted.source : null;
  const candidates = source === "domain-snapshot"
    ? [LAYOUT.domainSnapshotFilePath(root, snapshotId)]
    : [];
  candidates.push(path.join(LAYOUT.REPORT_LAYOUT.snapshotsDir, `${String(snapshotId).replace(/[^A-Za-z0-9._-]/g, "_")}.json`));
  let file = null;
  for (const candidate of candidates) { if (fs.existsSync(candidate)) { file = candidate; break; } }
  if (file === null) return { state: "absent", reason: `no frozen snapshot for ${snapshotId} (looked at ${candidates.map(rel).join(", ")})`.replaceAll(root + path.sep, "") };
  let snapshot;
  try { snapshot = readJson(file); } catch (e) { return { state: "unreadable", reason: `the frozen snapshot does not parse: ${e.message}` }; }
  const frozenAt = typeof snapshot.frozenAt === "string" ? snapshot.frozenAt : null;
  if (frozenAt === null) return { state: "unreadable", reason: "the frozen snapshot carries no frozenAt, so its corpus cannot be projected" };
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: frozenAt, interval: null });
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId));
  const unitId = TP.unitIdOfShard(attempt.shardId);
  const unit = units.find((candidate) => candidate.unitId === unitId) ?? null;
  if (unit === null) {
    return { state: "unbound", reason: `the shard ${attempt.shardId} names no unit of this corpus (units: ${units.map((u) => u.unitId).join(", ")})`, corpus };
  }
  const derived = `${String(unitId).split("-")[0]}-${sha256(unit.taskIds.join("\n")).slice(0, 12)}`;
  return {
    state: derived === unitId ? "ok" : "mismatch",
    file,
    snapshot,
    corpus,
    units,
    unit,
    unitId,
    derivedId: derived,
    unitTaskIds: unit.taskIds,
    unitTaskCount: unit.taskIds.length,
    corpusTaskCount: corpus.tasks.length,
    reason: derived === unitId ? null : `the unit's own membership hashes to ${derived}, not ${unitId} — the scope was substituted`,
  };
}

/** ⑤ THE ZERO-MODEL RE-JUDGMENT: the shipping codec over the attempt's own bytes, against the run's
 *  own frozen corpus and THAT unit's catalog. ⛔ No second decoder, ⛔ no rewrite of the answer. */
function rejudge(attempt, scope, declaredCodecVersion) {
  if (scope.state !== "ok") {
    return {
      outcome: "not-run", code: null, codecVersion: null, attributable: false,
      inputHash: attempt.inputHash ?? null, unitTaskCount: scope.unitTaskCount ?? null, corpusTaskCount: scope.corpusTaskCount ?? null,
      reason: `the unit scope could not be bound (${scope.state}: ${scope.reason})`,
    };
  }
  if (typeof attempt.rawText !== "string" || attempt.rawText === "") {
    return {
      outcome: "not-run", code: null, codecVersion: null, attributable: false,
      inputHash: attempt.inputHash ?? null, unitTaskCount: scope.unitTaskCount, corpusTaskCount: scope.corpusTaskCount,
      reason: "the attempt carrier holds no raw reply text, so there is nothing to re-judge",
    };
  }
  const codecVersion = CA.COMPACT_CODEC_VERSION;
  const attributable = codecVersion === declaredCodecVersion;
  // ⛔ The catalog is built with the attempt's OWN inputHash: a catalog from another input would
  // mint tokens for a prompt this reply was never shown.
  const catalog = CA.unitCatalogOf(scope.corpus, scope.unit, attempt.inputHash);
  const verdict = CA.decodeCompactUnitAnswer({
    shardId: attempt.shardId,
    unit: scope.unit,
    corpus: scope.corpus,
    catalog,
    text: attempt.rawText,
  });
  const base = {
    codecVersion, attributable,
    inputHash: attempt.inputHash ?? null,
    unitTaskCount: scope.unitTaskCount,
    corpusTaskCount: scope.corpusTaskCount,
  };
  if (verdict.ok === true) {
    return { ...base, outcome: "accepted", code: null, reason: `the shipping codec ${codecVersion} accepts the SAME ${attempt.rawChars ?? attempt.rawText.length} chars` };
  }
  return { ...base, outcome: "refused", code: verdict.code, reason: `${verdict.subject}: ${verdict.reason}` };
}

/** ⑥ the obligation task, as the store has it right now. */
function readObligation(root) {
  const store = readTaskStore(root);
  const task = store.tasks.get(REAL.obligationTaskId);
  if (task === undefined) return { exists: false, status: null, goalAc: null, unreadable: null };
  if (task.unreadable) return { exists: true, status: null, goalAc: null, unreadable: task.unreadable };
  return {
    exists: true,
    status: typeof task.fm.status === "string" ? task.fm.status : "unknown",
    goalAc: typeof task.fm.goal_ac === "string" ? task.fm.goal_ac : null,
    unreadable: null,
    bodyDigest: sha256(task.body),
    acDigest: sha256(extractSection(task.body, "## Acceptance Criteria") ?? ""),
    dodDigest: sha256(extractSection(task.body, "## Definition of Done") ?? ""),
  };
}

function extractSection(body, heading) {
  const idx = body.indexOf(heading);
  if (idx < 0) return null;
  const rest = body.slice(idx + heading.length);
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** ⑦ a parking fact bound to the obligation, when one exists. `null` ⇔ none — and the CALLER decides
 *  what that means, ⛔ never a fabricated 「not parked」. */
function readParking(root) {
  const file = path.join(root, ".quay", "needs-human-parking-recheck.json");
  if (!fs.existsSync(file)) return null;
  let parsed;
  try { parsed = readJson(file); } catch { return null; }
  const rows = Array.isArray(parsed?.tasks) ? parsed.tasks : Array.isArray(parsed?.entries) ? parsed.entries : [];
  const hit = rows.find((entry) => String(entry?.id ?? entry?.taskId ?? "") === REAL.obligationTaskId);
  if (!hit) return null;
  // ⚠️ The carrier's OWN closed vocabulary decides what 「parked」 means; ⛔ this reader must not
  // invent a second one. Only `still-blocked` (a registered judge still fires) and
  // `no-registered-judge` (a human's reason no mechanical judge can re-evaluate) are a PARKING.
  // `parking-reason-stale` = the reason expired; `not-evaluated` = the carrier could not READ the
  // parking record. Reading the last one as 「parked」 is 硬规则 3b's defect in its most expensive
  // form: an unreadable record would silently park — or silence — the obligation forever.
  if (hit.state === "still-blocked" || hit.state === "no-registered-judge") {
    const stated = typeof hit.recordedReason === "string" && hit.recordedReason.trim() !== "" ? hit.recordedReason.trim() : String(hit.note ?? hit.state);
    return { reason: `${stated} (carrier state: ${hit.state})` };
  }
  return null;
}

// ── the reading (ONE evaluation, used by --emit, --check and the controls) ───────────────────

function computeReading(root, override = {}) {
  const declarations = override.declarations ?? readDeclarations(root);
  const found = LINKS.findReportRepairLink(declarations, REAL.runId, REAL.shardId);
  const linkInput = override.linkInput !== undefined
    ? override.linkInput
    : found === null ? undefined : serializeLinkParse(found.parse);

  const run = override.run ?? RUNS.readRun(root, REAL.runId);
  const parsedLink = LINKS.parseReportRepairLink(linkInput);
  const link = parsedLink.link;

  let attemptRead = { state: "absent", record: null, reason: null };
  let attemptRef = null;
  if (link !== null) {
    const got = readAttemptOf(root, REAL.runId, link.shardId, link.attempt, link.execution);
    attemptRead = override.attemptRead ?? got.read;
    attemptRef = got.ref;
  }
  const attempt = attemptRead.record;

  const owner = override.owner !== undefined
    ? override.owner
    : link === null ? null : resolveOwner(root, link.owner);

  const obligation = readObligation(root);

  let scope = { state: "absent", reason: "the link does not parse, so no shard was named" };
  let judgement = null;
  if (link !== null && attempt !== null && run.state === "ok" && run.run !== null) {
    scope = override.scope ?? deriveUnitScope(root, run.run, attempt);
    // A control may replace the SCOPE (that is how 「corpus substituted for the unit」 is injected).
    judgement = rejudge(attempt, scope, link.repair.codecVersion);
  }

  const parked = override.parked !== undefined ? override.parked : readParking(root);
  const shipped = CA.COMPACT_CODEC_VERSION;
  // THE READINESS AXIS'S SECOND HALF (gap-meta-evaluatereportrepairlink). Read off the DECLARATION —
  // `link.owner.revision` is the commit the repair was made at — and ⛔ never defaulted: three
  // outcomes (in the tree / not in the tree / could not be decided) because the evaluator issues a
  // different instruction for each.
  const ancestry = link === null
    ? { inTree: null, detail: "no link parses, so no repair revision was named" }
    : (override.ancestry ?? repairAncestry(link.owner.revision));
  const rev = git(["rev-parse", "HEAD"]);

  const reading = LINKS.evaluateReportRepairLink({
    link: linkInput,
    run,
    attemptRead,
    attemptRef,
    owner,
    obligationStatus: obligation.status,
    shippedCodecVersion: shipped,
    repairRevisionInTree: ancestry.inTree,
    rejudge: judgement,
    parked,
    implementationRevision: rev.ok ? rev.stdout : null,
    now: new Date().toISOString(),
  });
  return { reading, link, attempt, attemptRef, scope, judgement, obligation, owner, run, shipped, ancestry };
}

/** Re-materialise a parsed link so the pure evaluator can re-parse it (ONE parse path, ⛔ not two). */
function serializeLinkParse(parse) {
  return parse.link === null ? { schema: "quay-report-repair-link/v1", __invalid: parse.reason } : parse.link;
}

// ── the meta consumption carrier (the reader side of AC2) ──────────────────────────────────

function readMetaConsumption(root, implRevision) {
  const file = path.join(root, META_ROUND_REL);
  if (!fs.existsSync(file)) return { state: "absent", facts: 0, binding: null, reason: "the meta round carrier does not exist" };
  const lines = fs.readFileSync(file, "utf8").split("\n");
  // ⚠️ The lower bound is EACH RECORD'S OWN implementation revision, ⛔ not the CURRENT HEAD's commit
  // time. A later, unrelated commit (a doc update) would otherwise move the bound past a round that
  // legitimately consumed the implementation, and the record it is judging would 「detach」 from a
  // fact that is still true. What must hold is: the round was written AFTER the revision it NAMES.
  const committedAt = new Map();
  const commitTimeOf = (rev) => {
    if (typeof rev !== "string" || !/^[0-9a-f]{7,40}$/.test(rev)) return null;
    if (committedAt.has(rev)) return committedAt.get(rev);
    const at = git(["show", "-s", "--format=%cI", rev]);
    const value = at.ok && at.stdout !== "" && Number.isFinite(Date.parse(at.stdout)) ? Date.parse(at.stdout) : null;
    committedAt.set(rev, value);
    return value;
  };
  const matches = [];
  for (const line of lines) {
    if (line.trim() === "") continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    const ts = typeof record?.ts === "string" ? Date.parse(record.ts) : NaN;
    if (!Number.isFinite(ts)) continue;
    for (const fact of Array.isArray(record.facts) ? record.facts : []) {
      const value = fact && typeof fact === "object" ? fact.value : null;
      const block = value && typeof value === "object" ? value.reportRepair : null;
      if (!block || typeof block !== "object") continue;
      const bound = commitTimeOf(block.implementationRevision);
      // A round that names no real revision, or was written BEFORE the revision it names, cannot
      // have consumed that implementation — it is not a consumption record at all.
      if (bound === null || ts < bound) continue;
      matches.push({ ts: record.ts, round: record.round ?? null, fact: fact.name ?? null, block });
    }
  }
  if (matches.length === 0) {
    return { state: "absent", facts: 0, binding: null, reason: `no meta round carries a value.reportRepair written after the implementation revision it names (HEAD is ${implRevision ?? "unresolved"})` };
  }
  const last = matches[matches.length - 1];
  return { state: "ok", facts: matches.length, binding: last, reason: null };
}

/** Does one consumed Fact bind ALL FIVE things the criterion requires? */
function consumptionBindingProblems(binding, implRevision, reading) {
  const problems = [];
  const block = binding?.block ?? {};
  if (block.runId !== REAL.runId) problems.push(`value.reportRepair.runId is ${JSON.stringify(block.runId)}, not ${JSON.stringify(REAL.runId)}`);
  // The consumed Fact must name a revision that CONTAINS this implementation. Requiring equality with
  // the CURRENT HEAD would make the binding break on any later, unrelated commit (a doc fix would
  // 「detach」 a record that is still true), so the relation checked is ANCESTRY — which is falsifiable
  // in exactly the way that matters: a revision that does not contain the implementation is refused.
  const recorded = block.implementationRevision;
  if (typeof recorded !== "string" || !/^[0-9a-f]{7,40}$/.test(recorded)) {
    problems.push(`value.reportRepair.implementationRevision is ${JSON.stringify(recorded)}, not a commit id`);
  } else if (typeof implRevision === "string") {
    const ancestor = git(["merge-base", "--is-ancestor", recorded, implRevision]);
    if (!ancestor.ok) problems.push(`value.reportRepair.implementationRevision ${recorded.slice(0, 10)} does not contain this implementation (${implRevision.slice(0, 10)})`);
  }
  const inputHash = reading.segments?.event?.inputHash ?? null;
  if (inputHash === null || block.inputHash !== inputHash) problems.push(`value.reportRepair.inputHash is ${JSON.stringify(block.inputHash)}, not the attempt's ${JSON.stringify(inputHash)}`);
  const outcome = reading.segments?.rejudge?.outcome ?? null;
  if (block.rejudgeOutcome !== outcome) problems.push(`value.reportRepair.rejudgeOutcome is ${JSON.stringify(block.rejudgeOutcome)}, not ${JSON.stringify(outcome)}`);
  const kind = reading.nextAction?.kind ?? null;
  if (block.nextAction !== kind) problems.push(`value.reportRepair.nextAction is ${JSON.stringify(block.nextAction)}, not ${JSON.stringify(kind)}`);
  if (block.state !== reading.state) problems.push(`value.reportRepair.state is ${JSON.stringify(block.state)}, not the re-derived ${JSON.stringify(reading.state)}`);
  return problems;
}

// ── the criterion ──────────────────────────────────────────────────────────────────────────

const arms = [];
const arm = (name, state, reason, detail) => { arms.push({ name, state, reason: reason ?? null, detail: detail ?? null }); };

/** The PRE-EXECUTION baseline lives in the committed evidence doc — i.e. in the CODE checkout, not in
 *  the workspace being observed. Reading it from the workspace would let the observed state author its
 *  own baseline, which is the 「自身回显」 this criterion refuses. */
function baselineFor() {
  const file = path.join(CODE_ROOT, EVIDENCE_REL);
  if (!fs.existsSync(file)) return null;
  try { return readJson(file).baseline ?? null; } catch { return null; }
}

function checkImmutability(root, baseline) {
  if (baseline === null) return { state: "failed", reason: `no baseline is recorded in ${EVIDENCE_REL}` };
  const problems = [];
  const compare = (label, file, expected) => {
    if (typeof expected !== "string") { problems.push(`${label}: the baseline records no digest`); return; }
    if (!fs.existsSync(file)) { problems.push(`${label}: ${rel(file)} is gone`); return; }
    const actual = sha256File(file);
    if (actual !== expected) problems.push(`${label}: ${rel(file)} changed (${expected.slice(0, 12)} → ${actual.slice(0, 12)})`);
  };
  // ⛔ `runFilePath` ALREADY returns a root-joined path — joining it again would look for
  //   `<root>/<root>/.quay/…` and report the (real) carrier as 「gone」.
  compare("run", LAYOUT.runFilePath(root, REAL.runId), baseline.runJson);
  if (baseline.attemptFile) compare("attempt", path.join(root, baseline.attemptFile), baseline.attempt);
  if (baseline.snapshotFile) compare("snapshot", path.join(root, baseline.snapshotFile), baseline.snapshot);
  if (baseline.latestFile) compare("latest", path.join(root, baseline.latestFile), baseline.latest);

  const obligation = readObligation(root);
  if (typeof baseline.obligationAc !== "string" || obligation.acDigest !== baseline.obligationAc) problems.push("the obligation task's Acceptance Criteria section changed");
  if (typeof baseline.obligationDod !== "string" || obligation.dodDigest !== baseline.obligationDod) problems.push("the obligation task's Definition of Done section changed");
  if (baseline.obligationStatus !== null && obligation.status !== baseline.obligationStatus) problems.push(`the obligation task's status changed (${baseline.obligationStatus} → ${obligation.status})`);

  return problems.length === 0 ? { state: "ok", reason: null } : { state: "failed", reason: problems.join("; ") };
}

function runCheck() {
  const computed = computeReading(ROOT);
  const { reading, link, attempt, scope, obligation, owner } = computed;
  const implRevision = reading.implementationRevision;

  // ── LINK ─────────────────────────────────────────────────────────────────────────────────
  const linkState = reading.state === "link-missing" || reading.state === "link-invalid" ? reading.state : "ok";
  arm("LINK", linkState === "ok" ? "ok" : "failed", linkState === "ok" ? null : `${linkState}: ${reading.reason}`, link === null ? null : { runId: link.runId, shardId: link.shardId, obligation: link.obligation, owner: link.owner, repair: link.repair, repairInTree: computed.ancestry.inTree, ancestryDetail: computed.ancestry.detail });

  // ── EVENT ────────────────────────────────────────────────────────────────────────────────
  const eventProblems = [];
  if (reading.segments.event === null) eventProblems.push("no event segment was bound");
  else {
    if (reading.segments.event.phase !== "failed") eventProblems.push(`the run's phase is ${JSON.stringify(reading.segments.event.phase)}, not "failed"`);
    if (reading.segments.event.errorCode === null) eventProblems.push("the run records no named refusal code");
    if (attempt === null || typeof attempt.rawText !== "string" || attempt.rawHash !== sha256(attempt.rawText)) eventProblems.push("the attempt's rawText does not hash to its own rawHash");
    const run = computed.run.state === "ok" ? computed.run.run : null;
    const planned = run && run.analyzer && run.analyzer.plan ? run.analyzer.plan.shards.find((s) => s.shardId === REAL.shardId) : null;
    if (!planned) eventProblems.push(`the run's accepted plan carries no shard ${REAL.shardId}`);
    else if (planned.inputHash !== reading.segments.event.inputHash) eventProblems.push(`the plan's inputHash ${planned.inputHash.slice(0, 12)} is not the attempt's ${String(reading.segments.event.inputHash).slice(0, 12)}`);
  }
  arm("EVENT", eventProblems.length === 0 ? "ok" : "failed", eventProblems.join("; ") || null, reading.segments.event);

  // ── OBLIGATION ───────────────────────────────────────────────────────────────────────────
  const obligationProblems = [];
  if (!obligation.exists) obligationProblems.push(`no task ${REAL.obligationTaskId} in this store`);
  if (obligation.unreadable) obligationProblems.push(`task ${REAL.obligationTaskId} is unreadable: ${obligation.unreadable}`);
  if (obligation.goalAc !== REAL.obligationAc) obligationProblems.push(`task ${REAL.obligationTaskId} declares goal_ac ${JSON.stringify(obligation.goalAc)}, not ${JSON.stringify(REAL.obligationAc)}`);
  if (link !== null && link.obligation.taskId !== REAL.obligationTaskId) obligationProblems.push(`the link names obligation ${link.obligation.taskId}`);
  arm("OBLIGATION", obligationProblems.length === 0 ? "ok" : "failed", obligationProblems.join("; ") || null, { taskId: REAL.obligationTaskId, ac: REAL.obligationAc, status: obligation.status, resolution: owner?.detail ?? null });

  // ── OWNER ────────────────────────────────────────────────────────────────────────────────
  arm("OWNER", owner !== null && owner.state === "ok" ? "ok" : "failed", owner === null ? "the owner check did not run" : owner.state === "ok" ? null : owner.detail, owner);

  // ── SCOPE ────────────────────────────────────────────────────────────────────────────────
  const scopeProblems = [];
  if (scope.state !== "ok") scopeProblems.push(`${scope.state}: ${scope.reason}`);
  else {
    if (scope.derivedId !== scope.unitId) scopeProblems.push(`the unit's membership hashes to ${scope.derivedId}, not ${scope.unitId}`);
    if (!(scope.unitTaskCount < scope.corpusTaskCount)) scopeProblems.push(`the unit's ${scope.unitTaskCount} task(s) are not a proper subset of the corpus's ${scope.corpusTaskCount} — a unit-scoped verdict is then vacuous`);
    if (scope.unit.taskIds.some((id) => !scope.corpus.byId.has(id))) scopeProblems.push("the unit names a task the frozen corpus does not hold");
  }
  arm("SCOPE", scopeProblems.length === 0 ? "ok" : "failed", scopeProblems.join("; ") || null, scope.state === "ok" ? { unitId: scope.unitId, unitTaskCount: scope.unitTaskCount, corpusTaskCount: scope.corpusTaskCount, unitTaskIds: scope.unitTaskIds, derivedId: scope.derivedId } : { state: scope.state });

  // ── REJUDGE ──────────────────────────────────────────────────────────────────────────────
  const rejudgeProblems = [];
  const judgement = reading.segments.rejudge;
  if (judgement === null) rejudgeProblems.push("no re-judgment was produced");
  else {
    if (judgement.outcome === "not-run") rejudgeProblems.push(`not-run: ${judgement.reason}`);
    if (judgement.inputHash !== reading.segments.event?.inputHash) rejudgeProblems.push("the re-judgment was made against a different input hash than the attempt's");
    if (judgement.unitTaskCount === null || judgement.corpusTaskCount === null) rejudgeProblems.push("the re-judgment does not record the scope it judged at");
  }
  arm("REJUDGE", rejudgeProblems.length === 0 ? "ok" : "failed", rejudgeProblems.join("; ") || null, judgement);

  // ── CONSUMPTION ──────────────────────────────────────────────────────────────────────────
  const consumption = readMetaConsumption(ROOT, implRevision);
  const consumptionProblems = [];
  if (consumption.state !== "ok") consumptionProblems.push(consumption.reason);
  else {
    // The consumed Fact must agree with what the CURRENT code derives. A Fact that agrees only with
    // itself (author-typed) would disagree with a re-derivation from the carriers.
    for (const problem of consumptionBindingProblems(consumption.binding, implRevision, reading)) consumptionProblems.push(problem);
  }
  arm("CONSUMPTION", consumptionProblems.length === 0 ? "ok" : "failed", consumptionProblems.join("; ") || null, { facts: consumption.facts, binding: consumption.binding ?? null });

  // ── IMMUTABILITY ─────────────────────────────────────────────────────────────────────────
  const immutability = checkImmutability(ROOT, baselineFor());
  arm("IMMUTABILITY", immutability.state, immutability.reason, null);

  // ── CONTROLS: four injected defects, each must go red BY ITS OWN NAME ────────────────────
  const controlResults = [];
  const expectState = (name, inputs, expected) => {
    const { reading: produced } = computeReading(ROOT, inputs);
    const ok = produced.state === expected;
    controlResults.push({ name, expected, observed: produced.state, ok, reason: produced.reason });
  };
  // (1) the declaration is removed entirely
  expectState("link-unbound", { linkInput: undefined, declarations: [] }, "link-missing");
  // (2) a required SEGMENT is dropped from the declaration (the obligation)
  expectState("obligation-segment-dropped", {
    linkInput: link === null ? undefined : { ...link, obligation: { taskId: "", ac: "" } },
  }, "link-invalid");
  // (3) the rawHash is tampered with (the bytes are no longer the ones the link names)
  expectState("rawhash-tampered", {
    linkInput: link === null ? undefined : { ...link, rawHash: "0".repeat(64) },
  }, "link-invalid");
  // (4) the CORPUS is substituted for the UNIT's scope
  const substituted = (() => {
    if (scope.state !== "ok") return scope;
    const corpusIds = scope.corpus.tasks.map((task) => task.taskId);
    const fakeUnit = { unitId: scope.unitId, shardId: scope.unit.shardId, taskIds: corpusIds };
    const derived = `${String(scope.unitId).split("-")[0]}-${sha256(corpusIds.join("\n")).slice(0, 12)}`;
    return { ...scope, unit: fakeUnit, unitTaskIds: corpusIds, unitTaskCount: corpusIds.length, derivedId: derived, state: derived === scope.unitId ? "ok" : "mismatch", reason: derived === scope.unitId ? null : `the unit's own membership hashes to ${derived}, not ${scope.unitId} — the scope was substituted` };
  })();
  {
    const scopeArm = (() => {
      const problems = [];
      if (substituted.state !== "ok") problems.push(`unit-scope-substituted: ${substituted.reason}`);
      else problems.push("the substituted corpus scope still re-derived the unit id — the scope guard is vacuous");
      return problems;
    })();
    controlResults.push({ name: "scope-substituted", expected: "named-non-pass", observed: scopeArm.length === 0 ? "pass" : `unit-scope-substituted: ${substituted.reason}`, ok: substituted.state !== "ok", reason: scopeArm.join("; ") });
  }
  // (5) THE READINESS AXIS MUST BE TWO MEASUREMENTS, NOT ONE (gap-meta-evaluatereportrepairlink).
  //     A codec mismatch is forced with a version this tree cannot ship, so this control does not
  //     decay when the real declaration is eventually re-anchored. The SAME mismatch must then read:
  //     `repair-superseded` when the repair revision is already an ancestor of HEAD,
  //     `repair-not-ready` when it is not, and `repair-readiness-undecidable` when the ancestry could
  //     not be decided. If those three ever collapse back into one value, this control goes red by
  //     name — which is the whole point: a landed repair must never carry 「land it」 as its action.
  {
    const mismatched = link === null ? undefined : { ...link, repair: { ...link.repair, codecVersion: "quay-domain-history-task-codec/compact/__not-shipped-by-any-tree__" } };
    const axis = [
      { name: "readiness-in-tree", ancestry: { inTree: true, detail: "injected by the criterion" }, expected: "repair-superseded", next: "redeclare-link" },
      { name: "readiness-absent", ancestry: { inTree: false, detail: "injected by the criterion" }, expected: "repair-not-ready", next: "land-repair-revision" },
      { name: "readiness-undecidable", ancestry: { inTree: null, detail: "injected by the criterion" }, expected: "repair-readiness-undecidable", next: "measure-repair-readiness" },
    ];
    const observed = axis.map((entry) => {
      if (mismatched === undefined) return { ...entry, observed: "no-link-to-control", next: null, ok: false, reason: "the link did not parse, so the readiness axis cannot be controlled at all" };
      const produced = computeReading(ROOT, { linkInput: mismatched, ancestry: entry.ancestry }).reading;
      const next = produced.nextAction.kind;
      // BOTH halves are pinned: the state AND its instruction. 「a landed repair that is told to
      // land」 is the defect, so equality of the state alone would not be enough to catch it.
      return { ...entry, observed: produced.state, next, ok: produced.state === entry.expected && next === entry.next, reason: produced.reason };
    });
    controlResults.push({
      name: "readiness-axis",
      expected: "three distinct readiness states (repair-superseded / repair-not-ready / repair-readiness-undecidable)",
      observed: observed.map((entry) => `${entry.name}=${entry.observed} (next ${entry.next ?? "none"})`).join(", "),
      ok: observed.every((entry) => entry.ok),
      reason: observed.filter((entry) => !entry.ok).map((entry) => `${entry.name}: expected ${entry.expected}, observed ${entry.observed} with next ${entry.next ?? "none"}`).join("; "),
    });
  }
  arm("CONTROLS", controlResults.every((c) => c.ok) ? "ok" : "failed", controlResults.filter((c) => !c.ok).map((c) => `${c.name}: expected ${c.expected}, observed ${c.observed}`).join("; ") || null, controlResults);

  const failed = arms.filter((a) => a.state === "failed");
  const notEvaluated = arms.filter((a) => a.state === "not-evaluated");
  const exitCode = failed.length > 0 ? 1 : notEvaluated.length > 0 ? 3 : 0;
  return { reading, arms, exitCode, implRevision };
}

function emitReading() {
  const { reading } = computeReading(ROOT);
  const file = path.join(ROOT, READING_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const carrier = {
    schema: "quay-report-repair-reading-carrier/v1",
    note: "PROJECTION of the failed-run repair handoff, written by scripts/analysis/report-failed-run-repair-handoff.mjs --emit. ⛔ It is not a second source of truth: every field is re-derived from carriers by --check, and a consumer that reads this file is reading a projection.",
    reading,
  };
  fs.writeFileSync(file, JSON.stringify(carrier, null, 2) + "\n", "utf8");
  return { file, reading };
}

// ── main ───────────────────────────────────────────────────────────────────────────────────

function main(argv) {
  const args = argv.slice(2);
  const rootAt = args.indexOf("--root");
  if (rootAt >= 0) {
    const value = args[rootAt + 1];
    if (!value || value.startsWith("--")) {
      process.stdout.write("usage: --root requires a path\n");
      return 2;
    }
    ROOT = path.resolve(value);
    if (!fs.existsSync(path.join(ROOT, "tasks"))) {
      process.stdout.write(`report-failed-run-repair-handoff: --root ${ROOT} is not a quay workspace (no tasks/)\n`);
      return 2;
    }
  }
  const json = args.includes("--json");
  if (args.includes("--emit")) {
    const { file, reading } = emitReading();
    if (json) process.stdout.write(JSON.stringify(reading, null, 2) + "\n");
    else process.stdout.write(`report-failed-run-repair-handoff: wrote ${path.relative(ROOT, file)} — state=${reading.state}, next=${reading.nextAction.kind}\n`);
    return 0;
  }
  if (!args.includes("--check")) {
    process.stdout.write("usage: node scripts/analysis/report-failed-run-repair-handoff.mjs --check [--json]\n       node scripts/analysis/report-failed-run-repair-handoff.mjs --emit [--json]\n");
    return 2;
  }
  const result = runCheck();
  if (json) {
    process.stdout.write(JSON.stringify({ state: result.reading.state, nextAction: result.reading.nextAction, arms: result.arms, reading: result.reading }, null, 2) + "\n");
    return result.exitCode;
  }
  const passed = result.arms.filter((a) => a.state === "ok").length;
  for (const a of result.arms) {
    process.stdout.write(`  [${a.state === "ok" ? "PASS" : a.state.toUpperCase()}] ${a.name}${a.reason ? ` — ${a.reason}` : ""}\n`);
  }
  process.stdout.write(`report-failed-run-repair-handoff: ${passed}/${result.arms.length} arms passed; run ${REAL.runId} → ${result.reading.state} (next: ${result.reading.nextAction.kind})\n`);
  if (result.exitCode !== 0) process.stdout.write(`  ${result.reading.nextAction.detail}\n`);
  return result.exitCode;
}

process.exitCode = main(process.argv);
