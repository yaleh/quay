#!/usr/bin/env node
// scripts/analysis/domain-history-compact-pilot-produce.mjs — the PRODUCER half of the compact
// answer contract's bounded real-model pilot (task gap-domain-history-compact-answer-pilot;
// GOAL-932 / AC-1108).
//
// ── WHAT THIS IS, AND WHAT IT IS NOT ──────────────────────────────────────────────────────────
// The compact answer contract (`quay-domain-history-task-prompt/v5`, codec `…/compact/v1`,
// reference catalog v1) landed OFFLINE in gap-domain-history-compact-answer-contract. Whether the
// CURRENT configured model can actually answer under it is a SEPARATE, PAID question. This script
// answers it for a SMALL, declared, failure-bearing slice of each authorized project.
//
// ⛔ It is not the criterion. `domain-history-compact-pilot.mjs --check` is the read-only checker;
//    it never calls a model and never writes evidence. Keeping the two files apart is what makes
//    「the checker was run」 distinguishable from 「the checker produced its own input」
//    (硬规则 4 推论三).
//
// ── THE THREE MODES (a preflight is not a launch) ────────────────────────────────────────────
//   (default) --preflight   collect → freeze → plan with ZERO model calls. Writes one
//                           `preflight.json` per workspace: the declared slice, the derived
//                           shard count (one unit + one synthesis, or a NAMED refusal), the
//                           catalog tokens, the token estimates and the resolved producer.
//   --launch                THE PAID ACT. Executes exactly the declared shards through the
//                           SHIPPING report runtime (`prepareReportRun`/`executeReportRun`), then
//                           records the run manifest, the accepted AND rejected raw replies, the
//                           public CLI readings, the replay and the source-store delta.
//                           `--preflight --launch` is a contradiction refused by name.
//   --assemble --out <f>    reads the campaign bundles + reviewer records and writes the evidence
//                           document. ⛔ It launches nothing.
//
// ── WHAT IT REFUSES TO DO ───────────────────────────────────────────────────────────────────
//  · ⛔ No profile/provider/model change: each workspace's OWN `.quay/profiles.yml` role
//    (`report-synthesizer`) and its own declared served model are used and RECORDED.
//  · ⛔ No retry: the run is prepared with `retries: 0`, so a second identical attempt cannot be
//    spent to manufacture a better reading. A rejected reply stays rejected.
//  · ⛔ No silent re-launch: a workspace that already carries a campaign bundle is refused unless
//    `--relaunch-reason "<why>"` is given — a worker retry must RECHECK the paid campaign, not
//    buy a second one.
//  · ⛔ No budget widening: the shipping planner budget (60k/8k) is used. If a slice does not fit,
//    the slice is REDUCED (and the reduction recorded) — never the budget silently raised.
//  · ⛔ No source-store mutation: every reading is taken before/after and the delta is recorded
//    (`changedFiles` must be empty); only `<root>/.quay/**` receives artifacts.
//
// Exit codes: 0 = every named campaign produced its declared reading; 1 = a named step failed;
// 2 = usage error; 3 = not-evaluated (a declared workspace/root is absent on this host).
//
// Usage:
//   node scripts/analysis/domain-history-compact-pilot-produce.mjs [--only <id>[,<id>]]
//        [--preflight | --launch] [--relaunch-reason <text>] [--root <dir>] [--out <file>]

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const CLI = path.join(ROOT, "packages", "quay", "bin", "quay.ts");
const PLUGIN_ROOT = path.join(ROOT, "plugin");
const KIND = "domain-history";
const BUNDLE_DIRNAME = "domain-history-compact-pilot";

const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

// ── THE DECLARED PILOT SCOPE ─────────────────────────────────────────────────────────────────
// Every field is an ANALYSIS INPUT and is copied verbatim into the evidence. The three slices are
// the RETAINED Q8 rejected units' own task ids (Plan 1) — not a cherry-picked easy example: each
// workspace carries ONE of the three measured failure shapes, taken from the shard whose reply the
// shipping validator actually refused on 2026-12-30.
const SPECS = [
  {
    id: "wesep-js",
    root: "/home/yale/work/wesep-js",
    role: "principal-requested-corpus",
    failureShape: {
      kind: "chinese-near-match-heading",
      observedAs: "a copied section heading (`Rhf`) that matched no frozen heading — the model TRANSCRIBED a citation instead of selecting one",
      originRunId: "rep-20261230T192641Z-01f85e",
      originShardId: "task:units:u002-cac5818cc6c1",
      originRefusalCode: "answer-missing-ref",
    },
    selectedTaskIds: [
      "gap-goal002-deterministic-output-ac",
      "gap-goal003-exit-conditions-section",
      "gap-goal004-cli-scriptability-ac",
      "gap-goal005-demo-e2e-playable-wav-ac",
    ],
    note: "the exact unit the Q8 attempt answered with an unfrozen heading; its bodies are Chinese-heading heavy (退出条件 / 裁定记录 / 背景 / 范围 / 非目标)",
  },
  {
    id: "plantuml-js",
    root: "/home/yale/work/plantuml-js",
    role: "real-small-project",
    failureShape: {
      kind: "evidence-placement",
      observedAs: "a citation placed at task level instead of under `development.evidence` — the answer SHAPE was wrong, the reading may not have been",
      originRunId: "rep-20261230T192847Z-a67bc5",
      originShardId: "task:units:u000-7ce1947e031a",
      originRefusalCode: "answer-shape-invalid",
    },
    selectedTaskIds: ["M1-001", "M2-002", "M3-003", "gap-build-clean-dist-and-harness-metrics-path"],
    note: "the exact unit the Q8 attempt answered with a mis-placed citation object",
  },
  {
    id: "quay",
    root: "/data/home/yale/work/quay",
    role: "larger-quay-diagnostic-slice",
    failureShape: {
      kind: "unbalanced-json",
      observedAs: "the reply itself ended before its JSON closed (answer-truncated) on the unit whose tasks carry the longest bodies",
      originRunId: "rep-20261230T192314Z-af67f2",
      originShardId: "task:units:u002-3ea385ed3f5a",
      originRefusalCode: "answer-truncated",
    },
    selectedTaskIds: ["gap-domain-history-shared-report-runtime", "gap-domain-history-task-theme-synthesis"],
    note: "the exact unit the Q8 attempt truncated on — the two longest GOAL-932 cohort tasks",
  },
];

/** The one synthesis shard every workspace's slice adds to its single unit: the declared design is
 *  ONE unit + ONE synthesis = 2 logical calls per workspace, 6 in total. */
const DECLARED_UNIT_COUNT = 1;
const DECLARED_SYNTHESIS_COUNT = 1;

const ARGS = process.argv.slice(2);
const flagValue = (name) => {
  const at = ARGS.indexOf(name);
  return at === -1 ? null : ARGS[at + 1] ?? null;
};
const ONLY = (() => {
  const raw = flagValue("--only");
  return raw === null ? null : new Set(raw.split(",").map((value) => value.trim()).filter(Boolean));
})();
const PREFLIGHT = ARGS.includes("--preflight");
const LAUNCH = ARGS.includes("--launch");
const ASSEMBLE = ARGS.includes("--assemble");
const RELAUNCH_REASON = flagValue("--relaunch-reason");
const ROOT_OVERRIDE = flagValue("--root");
const OUT = flagValue("--out");

if (ARGS.includes("--help") || ARGS.includes("-h")) {
  process.stderr.write(
    "usage: node scripts/analysis/domain-history-compact-pilot-produce.mjs [--only <id>[,<id>]] [--preflight | --launch] [--assemble --out <file>] [--relaunch-reason <text>] [--root <dir>]\n",
  );
  process.exit(0);
}
if (PREFLIGHT && LAUNCH) {
  process.stderr.write("preflight-cannot-launch: --preflight records the zero-model plan; --launch spends model calls. They are different acts and cannot be one invocation.\n");
  process.exit(2);
}
if (ASSEMBLE && (LAUNCH || PREFLIGHT)) {
  process.stderr.write("assemble-cannot-launch: --assemble reads existing bundles; it neither plans nor spends.\n");
  process.exit(2);
}
if (ASSEMBLE && OUT === null) {
  process.stderr.write("assemble-needs-out: --assemble requires --out <file> (the evidence document it writes).\n");
  process.exit(2);
}

// ── helpers ─────────────────────────────────────────────────────────────────────────────────
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file);
}

/** A content address over a directory's *.md files. A directory that does not exist reads
 *  `absent` — 「not evaluated」, never 「empty therefore unchanged」 (硬规则 6). */
function storeDigest(dir) {
  if (!fs.existsSync(dir)) return { state: "absent", dir, count: null, digest: null, files: {} };
  const files = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && entry.name.endsWith(".md")) files.push(absolute);
    }
  };
  walk(dir);
  const map = {};
  for (const file of files) map[path.relative(dir, file)] = sha256(fs.readFileSync(file));
  const rows = Object.entries(map).map(([rel, hash]) => `${rel}\u0000${hash}`).sort();
  return { state: "evaluated", dir, count: files.length, digest: sha256(rows.join("\n")), files: map };
}

function sourceStoreReading(before, after) {
  const changedFiles = [];
  for (const [label, b, a] of [
    ["tasks", before.tasks, after.tasks],
    ["goals", before.goals, after.goals],
  ]) {
    for (const rel of new Set([...Object.keys(b.files ?? {}), ...Object.keys(a.files ?? {})])) {
      if ((b.files ?? {})[rel] !== (a.files ?? {})[rel]) changedFiles.push(`${label}/${rel}`);
    }
  }
  return { tasksBefore: before.tasks, tasksAfter: after.tasks, goalsBefore: before.goals, goalsAfter: after.goals, changedFiles };
}

/** The boundary the pilot must POSTDATE: the commit that introduced the compact contract. Read
 *  from git (a reading), never from a constant someone could forget to move. */
function implementationBoundary(file) {
  const r = spawnSync("git", ["-C", ROOT, "log", "-1", "--format=%cI", "--", file], { encoding: "utf8" });
  if (r.status !== 0) return null;
  const at = String(r.stdout).trim();
  return at === "" ? null : at;
}

function gitHead() {
  const r = spawnSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" });
  return r.status === 0 ? String(r.stdout).trim() : null;
}

/** Run one PUBLIC CLI command and keep its verbatim stdout/stderr. */
function runCli(cwd, argv, { timeout = 1_800_000 } = {}) {
  const result = spawnSync(process.execPath, ["--no-warnings", CLI, ...argv], {
    cwd,
    encoding: "utf8",
    timeout,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, QUAY_PLUGIN_ROOT: PLUGIN_ROOT },
  });
  const stdout = String(result.stdout ?? "");
  const stderr = String(result.stderr ?? "");
  let json = null;
  try {
    json = JSON.parse(stdout);
  } catch {
    json = null;
  }
  return { argv, exit: result.status, signal: result.signal ?? null, stdout, stderr, json, stdoutSha256: sha256(stdout), stderrSha256: sha256(stderr) };
}

function recordCommand(bundleDir, name, executed) {
  const file = path.join(bundleDir, "public-commands", `${name}.json`);
  writeJson(file, {
    argv: [process.execPath, "--no-warnings", CLI, ...executed.argv],
    exit: executed.exit,
    signal: executed.signal,
    stdoutSha256: executed.stdoutSha256,
    stderrSha256: executed.stderrSha256,
    stdout: executed.stdout,
    stderr: executed.stderr,
  });
  return { name, file, sha256: sha256(fs.readFileSync(file)), argv: executed.argv, exit: executed.exit, stdoutSha256: executed.stdoutSha256 };
}

// ── the shipping modules (imported, never re-implemented) ───────────────────────────────────
const SNAP = await load("packages/quay/src/semantic/domain-history/snapshot.ts");
const CONTRACT = await load("packages/quay/src/semantic/domain-history/contract.ts");
const A = await load("packages/quay/src/semantic/domain-history/analyzer.ts");
const TA = await load("packages/quay/src/semantic/domain-history/task-analyzer.ts");
const TP = await load("packages/quay/src/semantic/domain-history/task-prompts.ts");
const CA = await load("packages/quay/src/semantic/domain-history/compact-answer.ts");
const TC = await load("packages/quay/src/semantic/domain-history/task-codec.ts");
const Q = await load("packages/quay/src/semantic/domain-history/query.ts");
const SVC = await load("packages/quay/src/report/report-service.ts");
const CS = await load("packages/quay/src/semantic/domain-history/collection-service.ts");
const RM = await load("packages/quay/src/report/run-store/run-manifest.ts");
const { resolveExtractionNamespace } = await load("packages/quay/src/report/report-namespace.ts");
const { parseCanonicalServedModel } = await load("packages/quay/src/semantic/canonical-namespace.ts");
const { DEFAULT_MODEL_LIMITS, REPORT_MODEL_ROLE } = await load("packages/quay/src/report/report-model-call.ts");
const { probeModelBinding } = await load("packages/quay/src/report/analyzer-execution-binding.ts");
const { resolveReportModelHostArgv } = await load("packages/quay/src/report/report-model-call.ts");
const { readAuthorityCarrier } = await load("packages/quay/src/report/report-snapshot.ts");
const { loadConfig } = await load("packages/quay/src/core/config.ts");
const { connectResolvedProvider } = await load("packages/quay/src/provider-connect.ts");

/** The sources whose BYTES define what a pilot run can mean. Recorded so the checker can prove the
 *  run was produced by THIS implementation (and that it POSTDATES the contract's landing). */
const IMPLEMENTATION_SOURCES = [
  "packages/quay/src/semantic/domain-history/compact-answer.ts",
  "packages/quay/src/semantic/domain-history/reference-catalog.ts",
  "packages/quay/src/semantic/domain-history/task-prompts.ts",
  "packages/quay/src/semantic/domain-history/task-codec.ts",
  "packages/quay/src/semantic/domain-history/task-analyzer.ts",
  "packages/quay/src/semantic/domain-history/analyzer.ts",
  "packages/quay/src/semantic/domain-history/collection-service.ts",
  "packages/quay/src/semantic/domain-history/snapshot.ts",
  "packages/quay/src/report/report-service.ts",
  "packages/quay/src/report/report-model-call.ts",
  "scripts/analysis/domain-history-compact-pilot-produce.mjs",
];
function implementationDigest() {
  const rows = IMPLEMENTATION_SOURCES.map((rel) => `${rel}\u0000${sha256(fs.readFileSync(path.join(ROOT, rel)))}`);
  return { digest: sha256(rows.join("\n")), files: IMPLEMENTATION_SOURCES.map((rel) => ({ file: rel, sha256: sha256(fs.readFileSync(path.join(ROOT, rel))) })) };
}

// ── the COMPACT per-run factory (the protocol axis, declared once) ──────────────────────────
// The shipping factory builds the LEGACY contract. The pilot needs the SAME generator with the
// compact answer protocol selected — the one thing that is different, declared here and nowhere
// else, so the evidence can name it. ⛔ No second decoder, no second planner: the factory calls the
// shipping `createTaskDomainAnalyzer` with `answerProtocol: "compact"`.
const COMPACT_FACTORY = {
  kind: TA.TASK_DOMAIN_ANALYZER_KIND,
  registrationId: TA.TASK_DOMAIN_ANALYZER_REGISTRATION_ID,
  create(source, options) {
    const artifact = source && typeof source === "object" ? source.domainSnapshot : null;
    if (artifact === null || artifact === undefined || typeof artifact !== "object") {
      return { ok: false, code: "source-required", subject: "task-domain-analyzer", reason: "the frozen source carries no approved authority-aware artifact — a compact pilot run binds its corpus to that artifact" };
    }
    const modelIdentity = typeof options?.modelIdentity === "string" && options.modelIdentity.trim() !== "" ? options.modelIdentity : null;
    return TA.createTaskDomainAnalyzer({
      snapshot: artifact,
      transport: "model",
      answerProtocol: "compact",
      ...(modelIdentity === null ? {} : { modelIdentity }),
    });
  },
};

function compactRegistry() {
  const registry = A.createAnalyzerAdapterRegistry();
  const registered = A.registerAnalyzerAdapterFactory(registry, COMPACT_FACTORY);
  if (registered.ok !== true) throw new Error(`compact registry: ${registered.code}: ${registered.reason}`);
  return registry;
}

// ── THE INPUT SHAPE READINGS ────────────────────────────────────────────────────────────────
// Plan 2/AC2: the three observed failure shapes must be REPRESENTED BY THE INPUT, not removed by
// easy-sample selection. Three readings, all derived from the frozen material itself:
function inputShapeReadings(snapshot) {
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
  const nonAscii = /[^\x00-\x7f]/;
  const headings = [];
  const complex = [];
  for (const task of corpus.tasks) {
    for (const section of task.sections) {
      headings.push({ taskId: task.taskId, heading: section.heading, nonAscii: nonAscii.test(section.heading), hashed: section.excerptHash !== null });
    }
    complex.push({ taskId: task.taskId, bodyChars: typeof task.body === "string" ? task.body.length : null, sections: task.sections.length });
  }
  // A NEAR-MATCH pair: two DISTINCT frozen headings that agree after case folding and stripping
  // spaces/punctuation — the pair a transcriber can collapse (Q8's `Rhf` vs the frozen heading).
  const normalize = (heading) => heading.toLowerCase().replace(/[\s_\-—:：,，.。()（）[\]【】]/g, "");
  const pairs = [];
  const frozen = headings.filter((entry) => entry.hashed);
  for (let i = 0; i < frozen.length; i += 1) {
    for (let j = i + 1; j < frozen.length; j += 1) {
      if (frozen[i].heading === frozen[j].heading) continue;
      if (normalize(frozen[i].heading) !== normalize(frozen[j].heading)) continue;
      pairs.push({ a: frozen[i], b: frozen[j], normalized: normalize(frozen[i].heading) });
    }
  }
  const developmentSections = corpus.tasks
    .filter((task) => task.sections.some((section) => section.heading !== null && /development|实现|进展/i.test(section.heading)))
    .map((task) => task.taskId);
  return {
    tasks: corpus.tasks.length,
    frozenHeadings: frozen.length,
    nonAsciiHeadings: headings.filter((entry) => entry.hashed && entry.nonAscii).length,
    headings: headings.slice(0, 60),
    nearMatchPairs: pairs.slice(0, 10),
    developmentBearingTasks: developmentSections,
    complexity: complex.sort((a, b) => (b.bodyChars ?? 0) - (a.bodyChars ?? 0)),
  };
}

// ── THE ORIGIN READING (how today's input differs from the rejected one) ───────────────────
function originReading(spec) {
  const runtimeRoot = path.join(spec.root, ".quay");
  const runDir = path.join(runtimeRoot, "reports", "runs", spec.failureShape.originRunId);
  const reading = {
    runId: spec.failureShape.originRunId,
    shardId: spec.failureShape.originShardId,
    runDir,
    present: fs.existsSync(runDir),
    manifestFile: path.join(runDir, "run.json"),
    snapshotId: null,
    originTaskIds: null,
    attempts: [],
    rawTextHashes: [],
  };
  if (!fs.existsSync(path.join(runDir, "run.json"))) return reading;
  const manifest = readJson(path.join(runDir, "run.json"));
  reading.snapshotId = manifest.snapshotId ?? null;
  const attemptsDir = path.join(runDir, "analyzer-attempts");
  for (const name of fs.existsSync(attemptsDir) ? fs.readdirSync(attemptsDir).sort() : []) {
    if (!name.endsWith(".json")) continue;
    const attempt = readJson(path.join(attemptsDir, name));
    if (attempt.shardId !== spec.failureShape.originShardId) continue;
    // The ORIGIN task ids are read out of the rejected reply's own bytes when the reply parses —
    // never from a remembered list. A reply that does not parse leaves them unknown (硬规则 3b).
    let taskIds = null;
    try {
      const payload = JSON.parse(String(attempt.rawText ?? ""));
      if (Array.isArray(payload?.tasks)) taskIds = payload.tasks.map((task) => task?.taskId ?? null).filter((id) => typeof id === "string");
    } catch {
      taskIds = null;
    }
    if (taskIds !== null && reading.originTaskIds === null) reading.originTaskIds = taskIds;
    // WHAT THE MODEL CLAIMED, taken from the refusal's own bytes: the transcription the shipping
    // validator refused. It is a READING of the origin (never a remembered string).
    const claimed = typeof attempt.refusal?.reason === "string" ? /heading\s+"([^"]+)"/.exec(attempt.refusal.reason) : null;
    reading.attempts.push({
      file: path.join(attemptsDir, name),
      name,
      execution: attempt.execution ?? null,
      attempt: attempt.attempt ?? null,
      outcome: attempt.outcome ?? null,
      refusalCode: attempt.refusal?.code ?? null,
      refusalReason: attempt.refusal?.reason ?? null,
      claimedHeading: claimed === null ? null : claimed[1],
      rawHash: attempt.rawHash ?? null,
      rawChars: attempt.rawChars ?? null,
      taskIds,
    });
    reading.rawTextHashes.push({ file: path.join(attemptsDir, name), rawHash: attempt.rawHash ?? null, rawChars: attempt.rawChars ?? null });
  }
  // The origin snapshot is still on disk: compare the SAME task ids' frozen row hashes with today's
  // slice, so 「how the input differs」 is a reading rather than a claim.
  const originSnapshotFile = reading.snapshotId === null
    ? null
    : path.join(runtimeRoot, "reports", "snapshots", "domain", `${String(reading.snapshotId).replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
  if (originSnapshotFile !== null && fs.existsSync(originSnapshotFile)) {
    const originSnapshot = readJson(originSnapshotFile);
    reading.originSnapshotFile = originSnapshotFile;
    reading.originRows = Object.fromEntries((originSnapshot.tasks ?? []).map((task) => [task.taskId, task.recordHash ?? null]));
  } else {
    reading.originSnapshotFile = null;
    reading.originRows = null;
  }
  return reading;
}

// ── THE REPLAY READING (a pure derivation over disk) ───────────────────────────────────────
/** Re-decode EVERY retained raw reply through the SHIPPING compact codec and compare the result
 *  with the run's own SHARD CACHE payload digest. ⛔ Zero model calls, zero writes; the catalog is
 *  REBUILT from the frozen snapshot so a drifted mapping shows up as a mismatch rather than a pass. */
function deriveReplay({ root, snapshot, inputHash, planFingerprint, attempts, contractIdentity = null }) {
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt ?? null, interval: null });
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId));
  const synthesisCatalog = CA.synthesisCatalogOf(corpus, inputHash);
  const shardsDir = path.join(root, ".quay", "reports", "analyzers", KIND, "shards");
  const cacheByShard = new Map();
  if (fs.existsSync(shardsDir)) {
    for (const name of fs.readdirSync(shardsDir).sort()) {
      if (!name.endsWith(".json")) continue;
      let record;
      try {
        record = readJson(path.join(shardsDir, name));
      } catch {
        continue;
      }
      if (record === null || typeof record !== "object" || typeof record.shardId !== "string") continue;
      const identity = record.identity ?? {};
      if (inputHash !== null && identity.inputHash !== undefined && identity.inputHash !== inputHash) continue;
      if (planFingerprint !== null && identity.planFingerprint !== undefined && identity.planFingerprint !== planFingerprint) continue;
      cacheByShard.set(record.shardId, { file: path.join(shardsDir, name), digest: record.digest ?? null, rawHash: record.rawHash ?? null });
    }
  }
  const replay = { attemptsOnDisk: attempts.length, shardsOnDisk: cacheByShard.size, replayed: 0, matching: 0, mismatches: [], refusals: 0, missingCache: [], modelCalls: 0, byShard: [] };
  for (const attempt of attempts) {
    const record_ = readJson(attempt.file);
    const text = String(record_.rawText ?? "");
    const shardId = record_.shardId;
    let decoded;
    if (typeof shardId === "string" && shardId.startsWith(TP.TASK_UNIT_SHARD_PREFIX)) {
      const unitId = TP.unitIdOfShard(shardId);
      const unit = units.find((candidate) => candidate.unitId === unitId) ?? null;
      const catalog = unit === null ? null : CA.unitCatalogOf(corpus, unit, inputHash);
      decoded = unit === null || catalog === null
        ? { ok: false, code: "unknown-shard-unit", reason: `no planned unit ${unitId}` }
        : CA.decodeCompactUnitAnswer({ shardId, unit, corpus, catalog, text });
    } else if (shardId === TP.TASK_SYNTHESIS_SHARD_ID) {
      const answered = [];
      for (const unit of units) {
        const unitShard = `${TP.TASK_UNIT_SHARD_PREFIX}${unit.unitId}`;
        const other = attempts.find((candidate) => candidate.shardId === unitShard && candidate.outcome === "accepted");
        if (other === undefined) continue;
        const unitCatalog = CA.unitCatalogOf(corpus, unit, inputHash);
        const unitDecoded = CA.decodeCompactUnitAnswer({ shardId: unitShard, unit, corpus, catalog: unitCatalog, text: String(readJson(other.file).rawText ?? "") });
        if (unitDecoded.ok) answered.push({ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: unitDecoded.value });
      }
      decoded = CA.decodeCompactSynthesisAnswer({ shardId, corpus, catalog: synthesisCatalog, units: answered, text });
    } else {
      decoded = { ok: false, code: "unknown-shard", reason: `unrecognized shard id ${JSON.stringify(shardId)}` };
    }
    const entry = { file: attempt.file, name: path.basename(attempt.file), shardId, attempt: attempt.attempt, outcome: attempt.outcome, rawHash: attempt.rawHash };
    if (!decoded.ok) {
      entry.replayed = "refused";
      entry.code = decoded.code;
      replay.refusals += 1;
      replay.byShard.push(entry);
      continue;
    }
    replay.replayed += 1;
    const replayedDigest = TC.payloadDigest(decoded.value);
    const cached = cacheByShard.get(shardId) ?? null;
    entry.replayed = "decoded";
    entry.digest = replayedDigest;
    entry.cacheFile = cached === null ? null : cached.file;
    entry.storedDigest = cached === null ? null : cached.digest;
    if (cached === null) replay.missingCache.push({ shardId, file: attempt.file });
    else if (cached.digest === replayedDigest) replay.matching += 1;
    else replay.mismatches.push({ shardId, file: attempt.file, stored: cached.digest, replayed: replayedDigest });
    replay.byShard.push(entry);
  }
  // ── WHICH CONTRACT IDENTITY DID THIS REPLAY RUN UNDER? ────────────────────────────────────
  // The replay ALWAYS runs through the code that is on disk NOW. When the campaign was recorded
  // under an OLDER identity (the retained paid pilot was: prompt v5 / codec compact/v1), the same
  // bytes decode under a contract the model never saw — Plan 8 of this task. That is a NEW
  // DIAGNOSTIC READING (it can show the repair reaches the recorded defect). It is ⛔ never a
  // retroactive paid pass, and the recording keeps BOTH identities side by side.
  const shipping = shippingIdentity();
  const recorded = contractIdentity === null
    ? null
    : { promptVersion: contractIdentity.promptVersion ?? null, codecVersion: contractIdentity.codecVersion ?? null, catalogVersion: contractIdentity.catalogVersion ?? null };
  replay.identity = {
    recorded,
    shipping,
    sameIdentity: recorded !== null && recorded.promptVersion === shipping.promptVersion && recorded.codecVersion === shipping.codecVersion,
    note: "the replay always runs through the SHIPPING codec; a campaign recorded under an older identity is re-decoded under a contract the model never saw, so its reading is diagnostic and never a paid pass",
  };
  return replay;
}

/** The contract identity the code on disk speaks — read from the shipping modules, never a constant. */
function shippingIdentity() {
  return {
    promptVersion: CA.COMPACT_PROMPT_VERSION,
    codecVersion: CA.COMPACT_CODEC_VERSION,
    catalogVersion: CA.COMPACT_CATALOG_SCHEMA_VERSION,
  };
}

// ── PRESERVED HISTORY: a prior paid campaign survives the repair ────────────────────────────
/** Plan 8 of this task: before paying again, the RETAINED failure is replayed under EXPLICIT
 *  historical and repaired contract identities. The historical reading (its raw reply, its raw
 *  hash, its recorded refusal, its independent adverse review) is preserved verbatim; the repaired
 *  replay is recorded as a NEW diagnostic reading and is flagged `countsAsPaidPass: false` so no
 *  reader can mistake it for a retroactive pass. */
function preservedHistory(specs) {
  const out = [];
  for (const spec of specs) {
    const launches = listBundles(spec.root).filter((entry) => entry.kind === "campaign");
    // launches[0] is the workspace's CURRENT campaign; everything older is history.
    for (const entry of launches.slice(1)) {
      const bundle = entry.bundle;
      const current = shippingIdentity();
      const recordedIdentity = {
        promptVersion: bundle.protocol?.promptVersion ?? null,
        codecVersion: bundle.protocol?.codecVersion ?? null,
        catalogVersion: bundle.protocol?.catalogVersion ?? null,
      };
      const attempts = (Array.isArray(bundle.attempts) ? bundle.attempts : []).map((attempt) => {
        const file = String(attempt.file ?? "");
        const record = file !== "" && fs.existsSync(file) ? readJson(file) : null;
        return {
          name: path.basename(file),
          file,
          shardId: attempt.shardId ?? null,
          rawHash: attempt.rawHash ?? null,
          // RE-DERIVED from the bytes on disk, ⛔ never copied from the older record.
          rawSha256: record === null ? null : sha256(String(record.rawText ?? "")),
          rawChars: attempt.rawChars ?? null,
          recordedOutcome: attempt.outcome ?? null,
          recordedRefusal: attempt.refusal === null || attempt.refusal === undefined ? null : { code: attempt.refusal.code ?? null, reason: attempt.refusal.reason ?? null },
        };
      });
      let replay = null;
      const snapshotFile = bundle.snapshot?.file ?? null;
      if (snapshotFile !== null && fs.existsSync(snapshotFile) && Array.isArray(bundle.attempts) && bundle.attempts.length > 0) {
        try {
          const derived = deriveReplay({
            root: spec.root,
            snapshot: readJson(snapshotFile),
            inputHash: bundle.protocol?.inputHash ?? null,
            planFingerprint: bundle.protocol?.planFingerprint ?? null,
            attempts: bundle.attempts,
            contractIdentity: bundle.protocol ?? null,
          });
          replay = {
            identity: derived.identity,
            replayed: derived.replayed,
            refusals: derived.refusals,
            missingCache: derived.missingCache ?? [],
            byShard: (derived.byShard ?? []).map((shard) => ({ name: shard.name, shardId: shard.shardId, replayed: shard.replayed, code: shard.code ?? null, digest: shard.digest ?? null })),
          };
        } catch (e) {
          replay = { error: `the repaired replay could not be derived: ${(e && e.message) || String(e)}` };
        }
      }
      const reviewFile = path.join(entry.dir, "review.json");
      out.push({
        id: spec.id,
        root: spec.root,
        bundleDir: entry.dir,
        runId: bundle.run?.runId ?? null,
        kind: bundle.kind ?? null,
        startedAt: bundle.startedAt ?? null,
        snapshotFile,
        contractIdentity: recordedIdentity,
        currentIdentity: current,
        sameIdentity: recordedIdentity.promptVersion === current.promptVersion && recordedIdentity.codecVersion === current.codecVersion,
        countsAsPaidPass: false,
        attempts,
        replayUnderCurrentIdentity: replay,
        reviewFile,
        review: fs.existsSync(reviewFile) ? readJson(reviewFile) : null,
        statement: "This is the RETAINED historical failure. Its raw reply, its raw hash, its recorded refusal and its independent adverse review are preserved verbatim. The replay beside it runs under the CURRENT (repaired) contract identity and is a NEW diagnostic reading: it does NOT retroactively pass the paid pilot.",
      });
    }
  }
  return out;
}

// ── ONE CAMPAIGN ────────────────────────────────────────────────────────────────────────────
const BUDGET = { ...A.DOMAIN_PLANNER_BUDGET }; // THE SHIPPING PROTECTION — never widened here.
const LIMITS = { ...DEFAULT_MODEL_LIMITS, retries: 0 }; // retries=0 is a DECLARED pilot control.

async function campaign(spec, { launch }) {
  const t0 = Date.now();
  const root = spec.root;
  const tasksDir = path.join(root, "tasks");
  const goalsDir = path.join(root, "goals");
  const runtimeRoot = path.join(root, ".quay");
  const claimsLatestFile = path.join(runtimeRoot, "reports", "latest.json");
  const claimsLatestBefore = fs.existsSync(claimsLatestFile) ? sha256(fs.readFileSync(claimsLatestFile)) : null;
  const sourceBefore = { tasks: storeDigest(tasksDir), goals: storeDigest(goalsDir) };

  const cfg = loadConfig(root);
  const connected = await connectResolvedProvider(cfg, undefined);
  let rows;
  try {
    rows = await connected.client.taskList({ includeBody: true });
  } finally {
    await connected.client.close?.();
  }
  const allIds = rows.tasks.map((task) => String(task.id));
  const missing = spec.selectedTaskIds.filter((id) => !allIds.includes(id));
  if (missing.length > 0) {
    throw new Error(`${spec.id}: the declared slice names task(s) this store does not hold: ${missing.join(", ")} — a substituted slice would be a different experiment, not a smaller one`);
  }
  const carrier = readAuthorityCarrier(tasksDir, allIds);

  const registry = compactRegistry();
  const request = { ...SNAP.DEFAULT_SNAPSHOT_REQUEST, mode: "roots", roots: [...spec.selectedTaskIds], exclude: [], includeDependencies: false, depth: null };
  const generated = CS.prepareDomainGeneration(registry, {
    root,
    provider: cfg.providers && cfg.providers.native ? "native" : null,
    tasks: rows.tasks,
    malformed: rows.malformed ?? [],
    carrier,
    request,
    reading: { pages: rows.paged ? rows.totalPages ?? null : 1, total: rows.total ?? rows.tasks.length, paged: rows.paged === true },
    tasksDir,
    budget: { ...BUDGET },
  });
  if (!generated.ok) throw new Error(`${spec.id}: ${generated.stage} refused: ${generated.code}: ${generated.reason}`);

  const frozen = { ok: true, snapshot: generated.snapshot };
  const claimsPlan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, claimsPlan);
  if (!bound.ok) throw new Error(`${spec.id}: the Q2 plan did not bind: ${bound.code}: ${bound.reason}`);
  let snapshot = bound.snapshot;
  // An ALREADY-INSTALLED approved input is authoritative (a second freeze of unchanged content is a
  // different document under the same address). Reuse it and DISCLOSE the reuse.
  const installPath = path.join(runtimeRoot, "reports", "snapshots", "domain", `${snapshot.snapshotId.replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
  let approvedInput = { source: "fresh", installedFile: installPath };
  if (fs.existsSync(installPath)) {
    const installed = readJson(installPath);
    const verified = SNAP.verifyDomainHistorySnapshot(installed, { plan: SNAP.planFromFrozenSnapshot(installed, { root }) });
    if (installed?.snapshotId !== snapshot.snapshotId || installed?.manifestHash !== snapshot.manifestHash || verified.state !== "ok") {
      throw new Error(`${spec.id}: the installed approved input at ${installPath} does not match/re-derive (${installed?.snapshotId}/${installed?.manifestHash} vs ${snapshot.snapshotId}/${snapshot.manifestHash}, ${verified.state})`);
    }
    snapshot = installed;
    approvedInput = { source: "reused-installed", installedFile: installPath };
  }

  const source = SVC.domainSnapshotFrozenSource(snapshot);
  const planned = generated.plan;
  const adapter = A.resolveAnalyzerAdapter(registry, KIND, source, null);
  if (adapter.ok !== true) throw new Error(`${spec.id}: the compact adapter did not resolve: ${adapter.code}: ${adapter.reason}`);
  const build = adapter.value.buildFrozenInput(source);
  if (build.ok !== true) throw new Error(`${spec.id}: frozen input refused: ${build.code}: ${build.reason}`);
  const inputHash = build.value.inputHash;

  // ── the declared plan + zero-model estimates ──────────────────────────────────────────────
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId));
  const shape = inputShapeReadings(snapshot);
  const origin = originReading(spec);
  // THE TRANSCRIPTION READING: every heading the ORIGIN reply claimed, and whether this slice's
  // frozen set contains it. `presentInFrozenSet: false` is the shape Q8 was refused on.
  shape.originClaimedHeadings = [...new Set((origin.attempts ?? []).map((attempt) => attempt.claimedHeading).filter((heading) => typeof heading === "string"))].map((heading) => ({
    heading,
    presentInFrozenSet: shape.headings.some((entry) => entry.heading === heading),
    frozenHeadingsSharingText: shape.headings.filter((entry) => entry.heading.includes(heading) || heading.includes(entry.heading)).map((entry) => entry.heading),
  }));
  const catalogs = [];
  for (const unit of units) {
    const catalog = unit && unit.taskIds.length > 0 ? CA.unitCatalogOf(corpus, unit, inputHash) : null;
    catalogs.push({ unitId: unit?.unitId ?? null, refs: catalog === null ? null : { tag: catalog.tag, digest: catalog.digest, tasks: catalog.tasks.length, sections: catalog.sections.length, facts: catalog.facts.length } });
  }
  const synthesisCatalog = CA.synthesisCatalogOf(corpus, inputHash);
  const shardEstimates = planned.shards.map((shard) => {
    let promptChars = null;
    try {
      promptChars = adapter.value.promptFor(shard, build.value).length;
    } catch {
      promptChars = null;
    }
    return {
      shardId: shard.shardId,
      kind: shard.kind,
      level: shard.level,
      promptHash: shard.promptHash,
      estimatedInputTokens: shard.estimatedInputTokens,
      estimatedOutputTokens: shard.estimatedOutputTokens,
      promptChars,
    };
  });

  const modelConfig = (() => {
    const canonical = parseCanonicalServedModel(cfg.config, cfg.configPath);
    // THE RESOLVED PRODUCER (role → launcher argv → digest), asked of the SAME host that will make
    // the calls — ⛔ never inferred from the profile file by this script.
    const host = resolveReportModelHostArgv();
    const modelBinding = probeModelBinding({ root, role: REPORT_MODEL_ROLE, hostArgv: host.argv, hostUnavailableReason: host.reason });
    const declaredModel = canonical.source === "declared" ? canonical.servedModel : null;
    const resolution = resolveExtractionNamespace(root, declaredModel === null ? undefined : { servedModel: declaredModel });
    // The namespace's `servedModel` is the model that will ACTUALLY answer: the declared value when
    // the workspace declares one, otherwise the resolved producer's own model. ⛔ This is a READING
    // of the configured producer, not a profile/model change — when the producer resolves to null
    // (a launcher that decides its own model) the field keeps the resolved namespace value.
    const servedModel = declaredModel ?? (typeof modelBinding?.model === "string" ? modelBinding.model : null);
    return {
      declaredServedModel: declaredModel,
      declarationSource: canonical.source,
      namespaceState: resolution.state,
      namespaceBasis: declaredModel !== null ? "workspace-declaration" : servedModel !== null ? "resolved-producer" : "namespace-resolution",
      namespace: { ...resolution.namespace, ...(servedModel === null ? {} : { servedModel }) },
      role: REPORT_MODEL_ROLE,
      limits: { ...LIMITS },
      modelBinding,
    };
  })();

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const bundleDir = path.join(runtimeRoot, BUNDLE_DIRNAME, `${spec.id}-${stamp}`);
  fs.mkdirSync(path.join(bundleDir, "public-commands"), { recursive: true });
  const snapshotFile = path.join(bundleDir, "snapshot.json");
  writeJson(snapshotFile, snapshot);
  const planFile = path.join(bundleDir, "plan.json");
  writeJson(planFile, planned);
  const handoffFile = path.join(bundleDir, "handoff.json");
  writeJson(handoffFile, { snapshot, plan: planned });

  const base = {
    id: spec.id,
    role: spec.role,
    note: spec.note,
    root,
    bundleDir,
    failureShape: spec.failureShape,
    origin,
    declaredSlice: { mode: "roots", roots: [...spec.selectedTaskIds], resolved: corpus.tasks.map((task) => task.taskId) },
    shape,
    snapshot: {
      snapshotId: snapshot.snapshotId,
      manifestHash: snapshot.manifestHash,
      frozenAt: snapshot.frozenAt ?? null,
      schema: snapshot.schema,
      tasks: snapshot.tasks.length,
      rows: Object.fromEntries(snapshot.tasks.map((task) => [task.taskId, task.recordHash ?? null])),
      authority: snapshot.manifest.authority ?? null,
      file: snapshotFile,
      planFile,
      handoffFile,
    },
    approvedInput,
    facts: { mode: generated.facts === null ? "task-only" : "factful", factsHash: generated.facts?.factsHash ?? null, families: generated.factFamilies },
    protocol: {
      promptVersion: adapter.value.promptVersion,
      codecVersion: adapter.value.codecVersion,
      producerVersion: adapter.value.producerVersion,
      catalogVersion: CA.COMPACT_CATALOG_SCHEMA_VERSION,
      catalog: catalogs,
      synthesisCatalog: { tag: synthesisCatalog.tag, digest: synthesisCatalog.digest, sections: synthesisCatalog.sections.length },
      inputHash,
      planFingerprint: planned.fingerprint,
    },
    modelConfig,
    budget: { accepted: { ...BUDGET }, shipping: { ...A.DOMAIN_PLANNER_BUDGET }, widened: false },
    declaredDesign: {
      unitShards: DECLARED_UNIT_COUNT,
      synthesisShards: DECLARED_SYNTHESIS_COUNT,
      logicalShards: DECLARED_UNIT_COUNT + DECLARED_SYNTHESIS_COUNT,
      retries: LIMITS.retries,
      planShardIds: planned.shards.map((shard) => shard.shardId),
      planShardCount: planned.shards.length,
      estimates: shardEstimates,
      estimateTotals: {
        estimatedInputTokens: planned.estimatedTokens ?? null,
        compactPromptTokens: shardEstimates.reduce((sum, shard) => sum + (shard.estimatedInputTokens ?? 0), 0),
      },
    },
    implementation: implementationDigest(),
    gitHead: gitHead(),
    startedAt: new Date().toISOString(),
  };

  // ── THE ZERO-MODEL BOUNDARY (the default) ─────────────────────────────────────────────────
  if (!launch) {
    const after = { tasks: storeDigest(tasksDir), goals: storeDigest(goalsDir) };
    const bundle = {
      ...base,
      kind: "preflight",
      preflight: {
        modelCalls: 0,
        evaluated: true,
        launchAuthorized: false,
        protection: {
          budget: { ...BUDGET },
          limits: { ...LIMITS },
          retries: LIMITS.retries,
          role: REPORT_MODEL_ROLE,
          note: "the shipping planner budget and the declared retries=0 are the protection this preflight was accepted under",
        },
        note: "THE ZERO-MODEL PREFLIGHT: collect → freeze → plan under the compact protocol. No model call, no run minted, no pointer touched.",
      },
      sourceStore: sourceStoreReading(sourceBefore, after),
      elapsedMs: Date.now() - t0,
    };
    writeJson(path.join(bundleDir, "preflight.json"), bundle);
    return bundle;
  }

  // ── THE PAID RUN ─────────────────────────────────────────────────────────────────────────
  const runsDir = path.join(runtimeRoot, "reports", "runs");
  const runsBefore = new Set(fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : []);
  const domainLatestFile = path.join(runtimeRoot, "reports", "analyzers", KIND, "latest.json");
  const domainLatestBefore = fs.existsSync(domainLatestFile) ? sha256(fs.readFileSync(domainLatestFile)) : null;
  const synthesisPlan = { source: "model", role: REPORT_MODEL_ROLE, limits: { ...LIMITS } };
  const commands = [];
  let prepared;
  try {
    prepared = SVC.prepareReportRun({
      root,
      tasks: rows.tasks,
      malformed: rows.malformed ?? [],
      provider: cfg.providers && cfg.providers.native ? "native" : null,
      namespace: modelConfig.namespace,
      synthesis: synthesisPlan,
      analyzerKind: KIND,
      analyzerAdapters: registry,
      analyzerBudget: { ...BUDGET },
      domainHandoff: {
        snapshot,
        plan: planned,
        reference: { ref: snapshot.manifest.authority?.ref ?? null, refSha: snapshot.manifest.authority?.refSha ?? null },
        protection: SVC.domainSnapshotProtection(snapshot),
      },
    });
  } catch (e) {
    const bundle = { ...base, kind: "prepare-refused", refusal: { message: (e && e.message) || String(e), code: e?.code ?? null, subject: e?.subject ?? null }, elapsedMs: Date.now() - t0 };
    writeJson(path.join(bundleDir, "bundle.json"), bundle);
    return bundle;
  }
  const runId = prepared.runId;
  const executed = await SVC.executeReportRun({ root, runId, analyzerAdapters: registry });
  const runsAfter = fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : [];
  const createdRuns = runsAfter.filter((name) => !runsBefore.has(name));

  // ── read the run BACK FROM DISK (never from the objects the runtime returned) ─────────────
  const runDir = path.join(runsDir, runId);
  const manifestFile = path.join(runDir, "run.json");
  const manifest = fs.existsSync(manifestFile) ? readJson(manifestFile) : null;
  const artifactFile = path.join(runDir, "analyzer-report.json");
  const artifactExists = fs.existsSync(artifactFile);
  const artifact = artifactExists ? readJson(artifactFile) : null;
  const artifactBytes = artifactExists ? fs.readFileSync(artifactFile) : null;
  const attemptsDir = path.join(runDir, "analyzer-attempts");
  const attempts = [];
  for (const name of fs.existsSync(attemptsDir) ? fs.readdirSync(attemptsDir).sort() : []) {
    if (!name.endsWith(".json")) continue;
    const record = readJson(path.join(attemptsDir, name));
    attempts.push({
      file: path.join(attemptsDir, name),
      sha256: sha256(fs.readFileSync(path.join(attemptsDir, name))),
      shardId: record.shardId ?? null,
      shardKind: record.shardKind ?? null,
      execution: record.execution ?? null,
      attempt: record.attempt ?? null,
      outcome: record.outcome ?? null,
      terminal: record.terminal ?? null,
      transport: record.transport ?? null,
      rawHash: record.rawHash ?? null,
      rawChars: record.rawChars ?? null,
      refusal: record.refusal ? { code: record.refusal.code ?? null, subject: record.refusal.subject ?? null, reason: record.refusal.reason ?? null } : null,
      usage: record.usage ?? null,
      producer: record.producer ?? null,
      startedAt: record.startedAt ?? null,
      endedAt: record.endedAt ?? null,
    });
  }

  // ── THE PUBLIC READ COMMANDS (each recorded verbatim) ─────────────────────────────────────
  const record = (name, result) => {
    const entry = recordCommand(bundleDir, name, result);
    commands.push(entry);
    return result;
  };
  const status = record("status", runCli(root, ["report", "status", "--run", runId, "--root", root, "--json"]));
  const show = record("show", runCli(root, ["report", "show", "--kind", KIND, "--run", runId, "--root", root, "--json"]));
  const validate = record("validate", runCli(root, ["report", "validate", "--kind", KIND, "--run", runId, "--root", root, "--json"]));
  const QUERY_KINDS = ["task", "theme", "member", "relation", "development", "open-item", "fact", "evidence"];
  const queryReadings = {};
  for (const queryKind of QUERY_KINDS) {
    const result = record(`query-${queryKind}`, runCli(root, ["report", "query", "--kind", KIND, "--query", queryKind, "--all", "--run", runId, "--root", root, "--json"]));
    queryReadings[queryKind] = { exit: result.exit, state: result.json?.state ?? null, total: result.json?.total ?? null, returned: result.json?.returned ?? null, totalBasis: result.json?.totalBasis ?? null };
  }

  // ── REPLAY every recorded raw reply through the SHIPPING compact codec (zero new calls) ───
  // The stored answer this is compared against is the RUN'S SHARD CACHE record (`payload`+`digest`),
  // ⛔ never the attempt carrier's own document digest: those are two different readings, and only
  // the shard cache holds the payload the run actually published.
  const replay = deriveReplay({ root, snapshot, inputHash, planFingerprint: planned.fingerprint, attempts, contractIdentity: base.protocol });

  // ── citation + coverage readings, from the SHIPPING readers ───────────────────────────────
  const citations = (() => {
    if (artifact === null) return { refs: 0, verified: 0, state: "no-artifact" };
    const frozenSource = Q.frozenEvidenceSourceOf(snapshot);
    const { refs } = Q.evidenceRefsOf(artifact);
    let verified = 0;
    for (const ref of refs) {
      if (Q.readDomainEvidence({ report: artifact, evidenceId: ref.evidenceId, frozen: frozenSource }).state === "verified") verified += 1;
    }
    return { refs: refs.length, verified, state: refs.length === verified ? "verified" : "mismatch" };
  })();

  const sourceAfter = { tasks: storeDigest(tasksDir), goals: storeDigest(goalsDir) };
  const claimsLatestAfter = fs.existsSync(claimsLatestFile) ? sha256(fs.readFileSync(claimsLatestFile)) : null;
  const domainLatestAfter = fs.existsSync(domainLatestFile) ? sha256(fs.readFileSync(domainLatestFile)) : null;
  const pointer = fs.existsSync(domainLatestFile) ? readJson(domainLatestFile) : null;

  const preflight = {
    modelCalls: 0,
    evaluated: true,
    launchAuthorized: true,
    protection: {
      budget: { ...BUDGET },
      limits: { ...LIMITS },
      retries: LIMITS.retries,
      role: REPORT_MODEL_ROLE,
      note: "the shipping planner budget and the declared retries=0 are the protection this plan was ACCEPTED under; collect → freeze → plan ran BEFORE the run was minted",
    },
    note: "THE ZERO-MODEL PREFLIGHT OF THIS CAMPAIGN: the same derive-before-spend reading the `--preflight` mode writes, recorded on the campaign that was then authorized to spend.",
  };
  writeJson(path.join(bundleDir, "preflight.json"), { ...base, kind: "preflight", preflight, sourceStore: sourceStoreReading(sourceBefore, { tasks: storeDigest(tasksDir), goals: storeDigest(goalsDir) }), elapsedMs: Date.now() - t0 });

  const bundle = {
    ...base,
    preflight,
    kind: artifactExists ? "published" : "refused-run",
    run: {
      runId,
      dir: runDir,
      manifestFile,
      manifestSha256: fs.existsSync(manifestFile) ? sha256(fs.readFileSync(manifestFile)) : null,
      phase: manifest?.phase ?? null,
      error: manifest?.error ?? executed.error ?? null,
      createdAt: manifest?.createdAt ?? null,
      durationMs: manifest?.durationMs ?? null,
      namespace: manifest?.namespace ?? null,
      synthesis: manifest?.synthesis ?? null,
      transport: manifest?.analyzer?.transport ?? null,
      modelBinding: manifest?.analyzer?.modelBinding ?? null,
      cacheIdentity: manifest?.analyzer?.cacheIdentity ?? null,
      cacheability: manifest?.analyzer?.cacheability ?? null,
      plan: manifest?.analyzer?.plan ?? null,
      frozenInput: manifest?.analyzer?.frozenInput ?? null,
      progress: manifest?.progress ?? null,
      usage: manifest?.usage ?? null,
      provenance: manifest?.provenance ?? null,
      publication: manifest?.analyzer?.publication ?? null,
      refusal: manifest?.analyzer?.refusal ?? null,
      modelCalls: Array.isArray(manifest?.modelCalls) ? manifest.modelCalls.length : 0,
      modelCallRecords: (manifest?.modelCalls ?? []).map((call) => ({
        callId: call.callId ?? null,
        kind: call.kind ?? null,
        ok: call.ok ?? null,
        terminal: call.terminal ?? null,
        attempts: call.attempts ?? null,
        servedModel: call.servedModel ?? null,
        declaredModel: call.declaredModel ?? null,
        usage: call.usage ?? null,
        reused: call.reused ?? null,
      })),
      createdRuns,
    },
    attempts,
    report: artifact === null
      ? null
      : {
          file: artifactFile,
          sha256: sha256(artifactBytes),
          reportId: artifact.identity?.reportId ?? null,
          reportHash: artifact.identity?.reportHash ?? null,
          sourceHash: artifact.identity?.sourceHash ?? null,
          analysis: artifact.analysis ?? null,
          counts: Object.fromEntries(
            ["taskSemantics", "themes", "relations", "developments", "openItems", "evidenceRefs"].map((key) => [key, Array.isArray(artifact[key]?.items) ? artifact[key].items.length : null]),
          ),
          validated: CONTRACT.validateDomainReport(artifact).ok === true,
          contractIssues: CONTRACT.validateDomainReport(artifact).ok === true ? [] : CONTRACT.validateDomainReport(artifact).issues.slice(0, 10),
          coverage: (artifact.coverage ?? []).map((row) => ({ family: row.source, state: row.state, recordCount: row.recordCount })),
        },
    pointer: pointer === null ? null : { file: domainLatestFile, sha256: domainLatestAfter, runId: pointer.runId ?? null, reportId: pointer.reportId ?? null },
    pointerBefore: { file: domainLatestFile, sha256: domainLatestBefore },
    commands,
    queryReadings,
    replay,
    citations,
    sourceStore: sourceStoreReading(sourceBefore, sourceAfter),
    sourceUnchanged: sourceBefore.tasks.digest === sourceAfter.tasks.digest && sourceBefore.goals.digest === sourceAfter.goals.digest,
    claimsLatest: { file: claimsLatestFile, before: claimsLatestBefore, after: claimsLatestAfter, unchanged: claimsLatestBefore === claimsLatestAfter },
    usage: manifest?.usage ?? null,
    elapsedMs: Date.now() - t0,
  };
  writeJson(path.join(bundleDir, "bundle.json"), bundle);
  process.stdout.write(JSON.stringify({ id: spec.id, kind: bundle.kind, runId, bundle: path.join(bundleDir, "bundle.json"), modelCalls: bundle.run.modelCalls, phase: bundle.run.phase }) + "\n");
  return bundle;
}

// ── ASSEMBLE: bundles + reviewer records → the evidence document ────────────────────────────
/** Every bundle a workspace carries, newest first within each kind. */
function listBundles(root) {
  const dir = path.join(root, ".quay", BUNDLE_DIRNAME);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const entryDir = path.join(dir, name);
    if (!fs.existsSync(entryDir)) continue;
    for (const [file, kind] of [["bundle.json", "campaign"], ["preflight.json", "preflight"]]) {
      const file_ = path.join(entryDir, file);
      if (fs.existsSync(file_)) out.push({ dir: entryDir, file: file_, kind, bundle: readJson(file_) });
    }
  }
  out.sort((a, b) => String(b.bundle.startedAt ?? "").localeCompare(String(a.bundle.startedAt ?? "")));
  return out;
}

function latestBundle(root) {
  const bundles = listBundles(root);
  if (bundles.length === 0) return null;
  // A LAUNCH bundle wins over a preflight bundle: the launch IS the campaign.
  return bundles.find((entry) => entry.kind === "campaign") ?? bundles[0];
}

function assemble(specs) {
  const campaigns = [];
  for (const spec of specs) {
    const bundles = listBundles(spec.root);
    const launch = bundles.find((entry) => entry.kind === "campaign") ?? null;
    const found = launch ?? bundles[0] ?? null;
    if (found === null) {
      campaigns.push({ id: spec.id, root: spec.root, kind: "absent", note: "no campaign bundle exists in this workspace — the paid pilot for it never ran" });
      continue;
    }
    // ── THE PREFLIGHT that precedes this campaign ──────────────────────────────────────────
    // The preflight is the ZERO-MODEL reading recorded BEFORE the spend. It is accepted only when
    // its own stamp precedes the campaign's, so 「a preflight exists」 cannot be satisfied by a
    // record written afterwards.
    const campaignStartedAt = String(found.bundle.startedAt ?? "");
    const preflightSource = found.bundle.preflight !== undefined && found.bundle.preflight !== null
      ? { source: "campaign-bundle", preflight: found.bundle.preflight }
      : (() => {
          const earlier = bundles.filter((entry) => entry.kind === "preflight" && String(entry.bundle.startedAt ?? "") <= campaignStartedAt);
          const newest = earlier.sort((a, b) => String(b.bundle.startedAt ?? "").localeCompare(String(a.bundle.startedAt ?? "")))[0] ?? null;
          return newest === null ? null : { source: "preflight-bundle", bundleDir: newest.dir, preflight: newest.bundle.preflight };
        })();
    const reviewFile = path.join(found.dir, "review.json");
    const review = fs.existsSync(reviewFile) ? readJson(reviewFile) : null;
    // ── THE REPLAY IS RE-DERIVED AT ASSEMBLY TIME ────────────────────────────────────────────
    // It is a pure reading over disk (shipping codec + the run's own shard cache), so re-deriving it
    // here keeps the evidence honest even when the producer's own reading was taken by an earlier
    // version of this script. ⛔ It makes no model call and writes nothing.
    let replay = found.bundle.replay ?? null;
    if (found.bundle.kind !== "preflight" && found.bundle.snapshot?.file !== undefined && fs.existsSync(found.bundle.snapshot.file) && Array.isArray(found.bundle.attempts) && found.bundle.attempts.length > 0) {
      try {
        replay = deriveReplay({
          root: found.bundle.root,
          snapshot: readJson(found.bundle.snapshot.file),
          inputHash: found.bundle.protocol?.inputHash ?? null,
          planFingerprint: found.bundle.protocol?.planFingerprint ?? null,
          attempts: found.bundle.attempts,
          contractIdentity: found.bundle.protocol ?? null,
        });
      } catch (e) {
        replay = { error: `replay could not be re-derived at assembly: ${(e && e.message) || String(e)}` };
      }
    }
    // ── ORIGIN ATTEMPT PATH NORMALIZATION ───────────────────────────────────────────────────
    // A bundle written before the producer recorded absolute paths names only the attempt FILE. The
    // run directory IS recorded, so the address is re-derived from (runDir, name) — never guessed,
    // and the checker re-hashes whatever it finds there.
    const origin = found.bundle.origin ?? null;
    const originAttempts = (origin?.attempts ?? []).map((attempt) => ({
      ...attempt,
      name: attempt.name ?? path.basename(String(attempt.file ?? "")),
      file: path.isAbsolute(String(attempt.file ?? "")) ? attempt.file : path.join(String(origin?.runDir ?? ""), "analyzer-attempts", path.basename(String(attempt.file ?? ""))),
    }));
    const normalizedOrigin = origin === null ? null : { ...origin, attempts: originAttempts };
    campaigns.push({
      ...found.bundle,
      origin: normalizedOrigin,
      replay,
      preflight: preflightSource === null ? null : preflightSource.preflight,
      preflightSource: preflightSource === null ? null : preflightSource.source,
      preflightBundleDir: preflightSource === null ? null : (preflightSource.bundleDir ?? found.dir),
      reviewFile,
      review,
    });
  }
  // ── THE DOCUMENT-LEVEL REVIEW RECORD ──────────────────────────────────────────────────────
  // Every campaign must be reviewed by the SAME independent reviewer for the document to carry ONE
  // named judgement; a campaign without a review leaves the document's record incomplete (⛔ an
  // absent reviewer is not 「reviewed」).
  const reviews = campaigns.filter((entry) => entry.review !== null && entry.review !== undefined);
  const reviewers = [...new Set(reviews.map((entry) => entry.review.reviewedBy))];
  const documentReview = reviews.length === 0
    ? null
    : {
        reviewedBy: reviewers.length === 1 ? reviewers[0] : `multiple: ${reviewers.join(", ")}`,
        producedBy: reviews[0].review.producedBy ?? null,
        reviewedAt: reviews.map((entry) => entry.review.reviewedAt).filter(Boolean).sort().slice(-1)[0] ?? null,
        method: reviews[0].review.method ?? null,
        reviewedCampaigns: reviews.map((entry) => entry.id),
        samples: reviews.flatMap((entry) => (Array.isArray(entry.review.samples) ? entry.review.samples : []).map((sample) => ({ campaign: entry.id, ...sample }))),
        refusalAssessments: Object.fromEntries(reviews.filter((entry) => entry.review.refusalAssessment !== undefined).map((entry) => [entry.id, entry.review.refusalAssessment])),
      };
  // ── THE OTHER-KIND POINTER READING (before/after, per campaign) ────────────────────────────
  const pointerReadings = campaigns
    .filter((entry) => entry.claimsLatest !== undefined)
    .map((entry) => ({ id: entry.id, file: entry.claimsLatest.file, before: entry.claimsLatest.before, after: entry.claimsLatest.after }));
  const pointerUnchanged = pointerReadings.every((reading) => reading.before === reading.after);
  const boundaryFile = "packages/quay/src/semantic/domain-history/compact-answer.ts";
  const publishedCount = campaigns.filter((entry) => entry.kind === "published").length;
  const evidence = {
    schema: "quay-domain-history-compact-pilot/v1",
    task: "gap-domain-history-compact-answer-pilot",
    goalAc: "AC-1108",
    goal: "GOAL-932",
    kind: "small-diagnostic-pilot",
    statement: "A SMALL diagnostic pilot of the compact answer contract on three declared workspaces. It is NOT the full Q8 corpus and NOT Q9 release acceptance; a pass here admits the separately queued full Q8 stage and nothing more.",
    generatedAt: new Date().toISOString(),
    implementation: {
      protocol: "compact",
      promptVersion: CA.COMPACT_PROMPT_VERSION,
      codecVersion: CA.COMPACT_CODEC_VERSION,
      catalogVersion: CA.COMPACT_CATALOG_SCHEMA_VERSION,
      boundary: { file: boundaryFile, landedAt: implementationBoundary(boundaryFile) },
      sources: implementationDigest().files,
      digest: implementationDigest().digest,
      gitHead: gitHead(),
    },
    scope: {
      workspaces: specs.map((spec) => ({ id: spec.id, root: spec.root, role: spec.role, failureShape: spec.failureShape, selectedTaskIds: spec.selectedTaskIds })),
      design: { unitShardsPerWorkspace: DECLARED_UNIT_COUNT, synthesisShardsPerWorkspace: DECLARED_SYNTHESIS_COUNT, logicalShardsPerWorkspace: DECLARED_UNIT_COUNT + DECLARED_SYNTHESIS_COUNT, logicalShardsTotal: specs.length * (DECLARED_UNIT_COUNT + DECLARED_SYNTHESIS_COUNT) },
      retries: LIMITS.retries,
      budget: { ...BUDGET },
      modelRole: REPORT_MODEL_ROLE,
      modelLimits: { ...LIMITS },
      note: "one unit plus its synthesis per workspace is a six-logical-call DIAGNOSTIC, not a global cap and not a quality threshold",
    },
    campaigns,
    // ── THE PRESERVED HISTORICAL FAILURE (Plan 8) ─────────────────────────────────────────
    // Every PAID campaign this workspace carries that is no longer its current one. Its raw reply,
    // hash, recorded refusal and independent adverse review survive; its replay under the CURRENT
    // identity is a new diagnostic reading, flagged so it can never be read as a retroactive pass.
    history: preservedHistory(specs),
    review: documentReview,
    preservedOtherKindLatest: { file: campaigns.find((entry) => entry.claimsLatest !== undefined)?.claimsLatest?.file ?? null, readings: pointerReadings, unchanged: pointerReadings.length > 0 ? pointerUnchanged : null },
    result: {
      published: publishedCount,
      refused: campaigns.filter((entry) => entry.kind === "refused-run" || entry.kind === "prepare-refused").length,
      absent: campaigns.filter((entry) => entry.kind === "absent").length,
    },
    limitations: [
      "This is a SMALL diagnostic pilot: one unit plus one synthesis per workspace, over the retained Q8 rejected units only — NOT the full corpus, NOT Q8, and NOT Q9 release acceptance.",
      "A published pilot admits the separately queued FULL Q8 stage only; it says nothing about tasks outside the selected slices or about the larger Quay store.",
      "The runs use each workspace's OWN configured role/model; a different profile or model is a different experiment and is not covered by this reading.",
      "The model compliance measured here is behavioural: a run can be published and still carry a semantically wrong reading, which is why the independent review samples are recorded beside it.",
      "A refused campaign keeps the pilot unfinished: the raw reply and its named refusal are retained, and NO post-hoc correction of the model's claims is made.",
    ],
  };
  if (publishedCount < campaigns.length) {
    evidence.limitations.unshift("At least one declared workspace did NOT publish: the pilot is FAILED/unfinished, and the full Q8 stage is NOT admitted by this evidence.");
  }
  writeJson(path.resolve(ROOT, OUT), evidence);
  process.stdout.write(JSON.stringify({ assembled: path.resolve(ROOT, OUT), campaigns: campaigns.map((entry) => ({ id: entry.id ?? null, kind: entry.kind })) }) + "\n");
}

// ── main ────────────────────────────────────────────────────────────────────────────────────
const specs = SPECS.filter((spec) => ONLY === null || ONLY.has(spec.id));
if (specs.length === 0) {
  process.stderr.write(`no declared pilot spec matches --only ${JSON.stringify([...(ONLY ?? [])].join(","))}\n`);
  process.exit(2);
}
if (ASSEMBLE) {
  assemble(specs);
  process.exit(0);
}
if (ROOT_OVERRIDE !== null) {
  process.stderr.write("root-override-refused: the pilot's declared workspaces are the experiment's own input; a single --root would silently change the scope (use a declared spec instead).\n");
  process.exit(2);
}

const missingRoots = specs.filter((spec) => !fs.existsSync(path.join(spec.root, ".quay", "config.yml")));
if (missingRoots.length > 0) {
  for (const spec of missingRoots) process.stderr.write(`not-evaluated: ${spec.id}: ${spec.root} carries no .quay/config.yml on this host\n`);
  process.exit(3);
}

if (LAUNCH) {
  // A PAID CAMPAIGN IS NOT SILENTLY REBOUGHT (Plan 5): an existing bundle must be named.
  const existing = specs.filter((spec) => latestBundle(spec.root) !== null);
  if (existing.length > 0 && (RELAUNCH_REASON === null || RELAUNCH_REASON.trim().length < 12)) {
    process.stderr.write(
      `relaunch-refused: ${existing.map((spec) => spec.id).join(", ")} already carr${existing.length === 1 ? "ies" : "y"} a campaign bundle. A failed paid campaign is NOT automatically relaunched — recheck/replay the existing evidence, or pass --relaunch-reason "<why a new paid campaign is required>" (>=12 chars).`,
    );
    process.exit(1);
  }
}

let failures = 0;
for (const spec of specs) {
  try {
    const bundle = await campaign(spec, { launch: LAUNCH });
    if (LAUNCH) {
      process.stdout.write(`${spec.id}: ${bundle.kind}${bundle.kind === "published" ? "" : ` (${bundle.run?.phase ?? bundle.refusal?.code ?? "?"})`} — ${bundle.bundleDir}\n`);
      if (bundle.kind !== "published") failures += 1;
    } else {
      process.stdout.write(`${spec.id}: preflight ${bundle.protocol.planFingerprint.slice(0, 16)}… shards=${bundle.declaredDesign.planShardCount} logical=${bundle.declaredDesign.logicalShards} tokens≈${bundle.declaredDesign.estimateTotals.compactPromptTokens} — ${bundle.bundleDir}\n`);
    }
  } catch (e) {
    failures += 1;
    process.stderr.write(`${spec.id}: FAILED — ${(e && e.stack) || String(e)}\n`);
  }
}
process.exit(failures > 0 ? 1 : 0);
