#!/usr/bin/env node
// GOAL-926 · AC-1033 — SHARED CLAIM REMOTE READINESS AUDIT (read-only instrument).
//
// ── WHAT IT ANSWERS ─────────────────────────────────────────────────────────────────────────────
// AC-1033 asks whether the shared CLAIM protocol is READY, and it asks it in three parts that this
// instrument keeps apart on purpose (⛔ never one boolean):
//
//   protocol     Is the source-level protocol/remote-compatibility audit COMPLETE — i.e. did every
//                declared component of the Claim protocol (CLI entrypoint, admission engine, the
//                one shared-ledger CAS, owner fencing, reclaim, release, and the single shared
//                remote vocabulary) actually get FOUND, rather than merely looked for? The Worker
//                Driver's CONSUMPTION of that machine is reported next to it (`protocol.consumer`,
//                with its call site) but ⛔ is not gated here: that claim belongs to AC-1035.
//   environment  Is this ENVIRONMENT ready to exercise that protocol — is a shared claim remote
//                configured (`$QUAY_CLAIM_REMOTE`) and reachable? This is a readiness reading and
//                ⛔ it can NEVER turn the protocol verdict red (AC-1033: "reports environment
//                readiness separately from protocol correctness").
//   sideEffects  Did THIS run perform any shared-remote Claim / release / reclaim / push? Four
//                separate counts over a MEASURED time window, observed by an external witness
//                (`GIT_TRACE` — git's own record of what it was asked to do), ⛔ not a self-report.
//
// ── THE INVARIANTS THIS TASK EXISTS FOR (hard rules 3 / 3b / 4 / 4c) ────────────────────────────
// 1. A MISSING COMPONENT IS NOT A PASS. `protocol.ok` is computed from per-component evidence: every
//    check must name the file it looked at AND at least one required source pattern, and a file that
//    is absent or a pattern that is not found makes its component MISSING. A check with no required
//    pattern would pass on file existence alone, so that is refused structurally (NOT-EVALUATED).
// 2. AN INCOMPLETE AUDIT IS ITS OWN STATE. If the manifest no longer covers every REQUIRED_SURFACE
//    component (someone deleted a check), the audit cannot vouch for that component — the answer is
//    NOT-EVALUATED (exit 3), ⛔ not "the remaining checks passed". A judgement whose output
//    vocabulary lacks "not evaluated" cannot distinguish "checked and clean" from "never checked".
// 3. AN UNREADY ENVIRONMENT IS NOT A PROTOCOL DEFECT. `$QUAY_CLAIM_REMOTE` unset or unreachable is
//    recorded under `environment` and the run still exits 0; only protocol incompleteness and an
//    observed write can fail. Arm ② of the negative evidence pins exactly this (an unreachable
//    remote must stay `protocol.ok: true` / `environment.remoteReachable: false`).
// 4. A ZERO COUNT NEEDS A LIVE OBSERVER. `sideEffects.push == 0` means something only if the witness
//    WAS recording: the trace must contain real git invocations (`controls.traceInstrumentAlive`),
//    the classifier is exercised on a known-positive AND a known-negative line on every run, and the
//    `push-observed` arm performs a REAL push against a throwaway bare repo created with `mkdtemp`
//    so the end-to-end path (git → trace → classifier → count → exit 1) is proven able to fire.
//    ⛔ A detector that can only return 0 is an echo, not a measurement.
//
// ── WHAT IT NEVER DOES ─────────────────────────────────────────────────────────────────────────
// ⛔ No Claim / release / reclaim / push against any shared or production remote. The only remote
//    contact is `git ls-remote --heads` (a READ) against the remote named by `$QUAY_CLAIM_REMOTE`,
//    and `git --version` (local). All fixtures — including the `push-observed` arm's write target —
//    live in a `mkdtemp` directory under `os.tmpdir()`; the write target is asserted to be inside
//    it before any push, so a mis-set environment variable can never redirect the self-test at a
//    real remote. The four side-effect counters are read from git's OWN trace of this process tree,
//    so a write performed by anything this run starts would also be counted.
//
// ── USAGE / EXIT CODES ──────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal926-claim-readiness-check.mjs [--source-root <dir>] [--keep-temp]
//   (stdout = one JSON object; on failure stderr's FIRST line names the violated arm)
//   0  PASS        protocol complete, zero shared-remote writes observed
//   1  UNMET       protocol incomplete (missing components named) OR a write was observed
//   3  NOT-EVALUATED  the audit cannot be trusted: manifest no longer covers the required surface,
//                     the git trace recorded nothing (instrument dead), or an unknown arm was set
//
// ── NEGATIVE-EVIDENCE ARMS (evidence instrumentation, ⛔ never production knobs) ───────────────
//   GOAL926_CLAIM_AUDIT_SOURCE_ROOT=<dir>  audit a DIFFERENT source tree (e.g. a fixture copy with
//                                          one protocol file removed) ⇒ arm ① fires: exit 1
//   QUAY_CLAIM_REMOTE=<unreachable path>   the REAL environment knob ⇒ arm ②: exit 0, protocol ok,
//                                          environment.remoteReachable=false
//   GOAL926_CLAIM_READINESS_ARM=push-observed  perform a real push into a THROWAWAY mkdtemp bare
//                                          repo ⇒ arm ③: exit 1 naming the observed write
// Every non-default arm sets `run.criterionEligible: false`, so an injected red/green can never be
// mistaken for the AC-1033 criterion reading.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SCHEMA = "quay.goal926-claim-readiness";
export const ARM_ENV = "GOAL926_CLAIM_READINESS_ARM";
export const SOURCE_ROOT_ENV = "GOAL926_CLAIM_AUDIT_SOURCE_ROOT";
export const CLAIM_REMOTE_ENV = "QUAY_CLAIM_REMOTE";
export const KNOWN_ARMS = ["push-observed"];

// ── the declared protocol surface (Hard rule 4c: this list is the audit's SUBJECT) ─────────────
// Every component must be covered by exactly one check below. If a check disappears, the audit no
// longer vouches for that component and says so (NOT-EVALUATED) instead of passing on the rest.
//
// SCOPE (deliberate, and stated so it can be argued with): these are the components the CLAIM
// PROTOCOL ITSELF owns — the CLI, the decision engine, the one shared-ledger CAS, owner fencing,
// reclaim, release, and the single shared-remote vocabulary. Whether the Worker Driver *consults*
// that machine is a DIFFERENT claim, owned by AC-1035 and already adjudicated there; this audit
// REPORTS it (`protocol.consumer`, with its call site) and ⛔ does not gate on it — otherwise
// AC-1033's criterion would silently re-judge a sibling AC, and would be red on every tree where
// the driver wiring has not been integrated yet for reasons that are not the audit's subject.
export const REQUIRED_SURFACE = [
  "claim-cli-entrypoint",
  "claim-admission-engine",
  "shared-ledger-cas",
  "claim-owner-fencing",
  "claim-reclaim",
  "claim-release-entrypoint",
  "shared-remote-vocabulary",
];

const CLAIM_SH = "plugin/scripts/claim-task.sh";
const CLAIM_TS = "plugin/scripts/claim-task.ts";
const RELEASE_SH = "plugin/scripts/release-task.sh";
const DRIVER_TS = "plugin/scripts/worker-driver.ts";

/**
 * The source-level contract, one check per protocol component. `must` entries are REQUIRED: each is
 * a named piece without which the component is not the component. `why` is what the report prints
 * when it is absent, so a red arm names the missing piece instead of "audit failed".
 */
export const PROTOCOL_CHECKS = [
  {
    id: "claim-cli-entrypoint",
    why: "the CLI that drives admission must target the ONE canonical ledger ref and fail closed without a remote",
    files: [
      {
        path: CLAIM_SH,
        must: [
          { re: /refs\/heads\/quay\/claim-ledger/, why: "no canonical ledger ref (refs/heads/quay/claim-ledger)" },
          { re: /QUAY_CLAIM_REMOTE/, why: "does not read the shared-remote knob $QUAY_CLAIM_REMOTE" },
          { re: /exit 2/, why: "no fail-closed exit-2 path (an unstated remote must not silently claim)" },
        ],
      },
    ],
  },
  {
    id: "claim-admission-engine",
    why: "admission must be a decision machine over one canonical ref, not a per-ref marker race",
    files: [
      {
        path: CLAIM_TS,
        must: [
          { re: /export function decideClaim/, why: "no pure decideClaim admission decision" },
          { re: /export function ledgerAdmissionCycle/, why: "no ledgerAdmissionCycle (snapshot → CAS → Re-evaluate cycle)" },
          { re: /export const CLAIM_LEDGER_REF = "refs\/heads\/quay\/claim-ledger"/, why: "the engine does not declare the canonical ledger ref" },
        ],
      },
    ],
  },
  {
    id: "shared-ledger-cas",
    why: "the canonical ledger must be written by an expected-old-oid CAS with a classified push result",
    files: [
      {
        path: CLAIM_TS,
        must: [
          // Deliberately the UNEXPORTED function name: the authoritative tree (develop) has the CAS
          // writer as a local function and only the goal branch exports it — a pattern pinned to the
          // `export` keyword would audit the branch, not the protocol, and would read `missing` on the
          // authoritative code base for a difference that is not a protocol gap.
          { re: /function makeLedgerCas\(/, why: "no ledger CAS adapter (makeLedgerCas)" },
          { re: /function casWriteLedger/, why: "no casWriteLedger (the leased writer)" },
          { re: /export function classifyPushResult/, why: "no classifyPushResult (a push's outcome is not classified)" },
          { re: /casLedger:/, why: "no casLedger seam on the admission cycle (the cycle cannot write the ledger)" },
        ],
      },
    ],
  },
  {
    id: "claim-owner-fencing",
    why: "a claim must carry an owner token + generation so a stale owner can never act on a newer claim",
    files: [
      {
        path: CLAIM_TS,
        must: [
          { re: /export function identityMatches/, why: "no identityMatches (owner fencing comparison)" },
          { re: /export function nextGeneration/, why: "no nextGeneration (generation advance on reclaim)" },
          { re: /export function formatMarkerMessage/, why: "no marker message carrying generation/owner" },
        ],
      },
    ],
  },
  {
    id: "claim-reclaim",
    why: "a stale claim must be recoverable by a generation-advancing reclaim with an explicit staleness bound",
    files: [
      {
        path: CLAIM_TS,
        must: [
          { re: /--reclaim/, why: "no --reclaim mode" },
          { re: /staleAfter/, why: "no staleness bound (staleAfter) for reclaim" },
        ],
      },
    ],
  },
  {
    id: "claim-release-entrypoint",
    why: "release must be its own entrypoint that relays to the engine's owner-fenced release",
    files: [
      {
        path: RELEASE_SH,
        must: [
          { re: /--release/, why: "release-task.sh does not relay the engine's --release mode" },
          { re: /QUAY_CLAIM_REMOTE|--remote/, why: "release does not resolve the shared remote" },
        ],
      },
    ],
  },
  {
    id: "shared-remote-vocabulary",
    why: "one env knob, one remote-failure classifier — the CLI and the engine must share the remote contract",
    files: [
      {
        path: CLAIM_SH,
        must: [{ re: /QUAY_CLAIM_REMOTE/, why: "the CLI does not read $QUAY_CLAIM_REMOTE" }],
      },
      {
        path: CLAIM_TS,
        // The remote-failure CLASS itself (`DefiniteRemoteError`) rather than one helper that wraps
        // it: the helper is newer than the authoritative tree, while "a definite remote failure is
        // not a refusal" is the contract both trees must uphold.
        must: [{ re: /DefiniteRemoteError/, why: "no definite-remote-failure class (a remote failure would be indistinguishable from a refusal)" }],
      },
    ],
  },
];

// ── helpers ────────────────────────────────────────────────────────────────────────────────────

function readText(root, rel) {
  try {
    return { text: fs.readFileSync(path.join(root, rel), "utf8"), error: null };
  } catch (e) {
    return { text: null, error: e && e.code === "ENOENT" ? "no file at that path" : String((e && e.message) || e) };
  }
}

function lineOf(text, re) {
  const idx = text.search(re);
  if (idx < 0) return null;
  return text.slice(0, idx).split("\n").length;
}

function isMainModule() {
  // Real-path comparison (same trap the sibling analysis scripts document): under a symlinked
  // worktree path the ESM loader realpaths import.meta.url while argv[1] keeps the symlink, and a
  // naive comparison exits 0 having run NOTHING — a silent pass that looks like a green criterion.
  const entry = process.argv[1];
  if (!entry) return false;
  const self = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(entry) === fs.realpathSync(self);
  } catch {
    return path.resolve(entry) === path.resolve(self);
  }
}

// ── protocol: the source-level completeness audit ──────────────────────────────────────────────

export function auditProtocol(sourceRoot) {
  const ids = PROTOCOL_CHECKS.map((c) => c.id);
  const duplicateIds = ids.filter((id, i) => ids.indexOf(id) !== i);
  const uncovered = REQUIRED_SURFACE.filter((surface) => !PROTOCOL_CHECKS.some((c) => c.id === surface));
  const unclaimedChecks = PROTOCOL_CHECKS.filter((c) => !REQUIRED_SURFACE.includes(c.id)).map((c) => c.id);
  // A check that names no required pattern could only ever report "the file exists" — the exact
  // false green AC-1033 forbids — so it makes the AUDIT incomplete rather than passing.
  const shapeless = PROTOCOL_CHECKS.filter(
    (c) => !Array.isArray(c.files) || c.files.length === 0 || c.files.some((f) => !Array.isArray(f.must) || f.must.length === 0),
  ).map((c) => c.id);

  const checks = PROTOCOL_CHECKS.map((check) => {
    const files = check.files.map((f) => {
      const { text, error } = readText(sourceRoot, f.path);
      if (text === null) {
        return { path: f.path, present: false, fileError: error, found: 0, required: f.must.length, missing: f.must.map((m) => m.why) };
      }
      const missing = f.must.filter((m) => !m.re.test(text)).map((m) => m.why);
      return { path: f.path, present: true, fileError: null, found: f.must.length - missing.length, required: f.must.length, missing };
    });
    // A file that is absent is ONE fact, not one fact per required pattern — otherwise the red arm
    // names the same missing file three times and buries the pattern-level misses that matter.
    const missing = files.flatMap((f) => (f.present ? f.missing : [`${f.path}: ${f.fileError}`]));
    return { id: check.id, why: check.why, pass: missing.length === 0, files, missing };
  });

  const failing = checks.filter((c) => !c.pass);
  // Consumer sub-reading: does the REAL Worker Driver spawn path consult the machine, and where?
  // REPORTED, ⛔ not gating (see REQUIRED_SURFACE's SCOPE note) — but measured from source, with the
  // call site named, so "the driver consumes it" is never asserted from a stale origin note.
  const driver = readText(sourceRoot, DRIVER_TS);
  const driverText = driver.text ?? "";
  const importMatch = driver.text
    ? /import\s*\{[^}]*\bledgerAdmissionCycle\b[^}]*\}\s*from\s*"\.\/claim-task\.ts"/s.exec(driver.text)
    : null;
  const callSiteLine = driver.text ? lineOf(driver.text, /ledgerAdmissionCycle\(\{/) : null;
  const uncertainty = {
    remoteUnavailable: /"remote-unavailable"/.test(driverText),
    ledgerUnreadable: /"ledger-unreadable"/.test(driverText),
    casAmbiguous: /"cas-ambiguous"/.test(driverText),
  };

  return {
    audit: "source-level",
    sourceRoot,
    scope:
      "the Claim protocol's own components (CLI, decision engine, shared-ledger CAS, owner fencing, reclaim, release, shared-remote vocabulary). Worker-Driver consumption is reported under `consumer` and ⛔ is not gated here — that claim belongs to AC-1035",
    ok: failing.length === 0,
    complete: uncovered.length === 0 && duplicateIds.length === 0 && unclaimedChecks.length === 0 && shapeless.length === 0,
    completenessProblems: [
      ...uncovered.map((s) => `required protocol component has no check: ${s}`),
      ...duplicateIds.map((s) => `protocol check id is declared twice: ${s}`),
      ...unclaimedChecks.map((s) => `protocol check declares no required component: ${s}`),
      ...shapeless.map((s) => `protocol check names no required source pattern (file-existence only): ${s}`),
    ],
    checked: checks.length,
    passed: checks.length - failing.length,
    missing: failing.map((c) => c.id),
    checks,
    consumer: {
      gating: false,
      driverFilePresent: driver.text !== null,
      driverConsumesAdmissionMachine: importMatch !== null && callSiteLine !== null,
      importSite: importMatch ? lineOf(driverText, /import\s*\{[^}]*\bledgerAdmissionCycle\b[^}]*\}\s*from\s*"\.\/claim-task\.ts"/s) : null,
      callSite: callSiteLine === null ? null : `${DRIVER_TS}:${callSiteLine}`,
      uncertaintyVocabulary: uncertainty,
      uncertaintyVocabularyComplete: uncertainty.remoteUnavailable && uncertainty.ledgerUnreadable && uncertainty.casAmbiguous,
      modes: "off|shadow|enforce (declaration read by plugin/scripts/loop-section-config.ts)",
      // ⛔ Not read here: this criterion runs with a bare `node`, and re-parsing `.quay/config.yml`
      // in an .mjs would create a SECOND config parse site for one fact. Declared unknown, so it can
      // never be mistaken for "the loop runs enforce".
      runtimeDeclarationMode: "not-read-by-this-audit (would be a second config parse site; see loop-section-config.ts readClaimAdmissionMode)",
    },
  };
}

// ── side effects: an EXTERNAL witness (git's own trace), not a self-report ────────────────────

const PUSH_VERBS = [
  /trace: built-in: git push(?:\s|$)/,
  /trace: built-in: git send-pack(?:\s|$)/,
  /\bgit-receive-pack\b/,
];
const ZERO_HIT = { kind: null };

/**
 * Classify ONE `GIT_TRACE` line into a side-effect kind, or null. Kept exported and pure so the
 * positive/negative classifier controls below exercise the SAME function the measurement uses.
 * ⛔ `git-upload-pack` / `fetch` are READS and are deliberately not counted (an ls-remote contact is
 * not a write) — a classifier that counted them would report every readiness probe as a side effect.
 */
export function classifyTraceLine(line) {
  if (typeof line !== "string" || line === "") return ZERO_HIT;
  if (PUSH_VERBS.some((re) => re.test(line))) return { kind: "push" };
  if (/(?:^|[\s'"=])(?:bash\s+)?[^\s'"]*release-task\.sh(?:\s|'|$)/.test(line) || /claim-task\.[a-z]+\s+--release/.test(line)) {
    return { kind: "release" };
  }
  if (/claim-task\.[a-z]+\s+--reclaim/.test(line)) return { kind: "reclaim" };
  if (/claim-task\.[a-z]+\s+(?:--admit\s+)?--?[a-z-]*\badmit\b/.test(line) || /claim-task\.[a-z]+\s+\S+\s+--root/.test(line)) {
    return { kind: "claim" };
  }
  return ZERO_HIT;
}

function classifierControls() {
  const positives = [
    "19:37:25.580957 git.c:463               trace: built-in: git push /tmp/x.git HEAD:refs/heads/probe",
    "19:37:25.581248 run-command.c:659       trace: run_command: unset GIT_PREFIX; 'git-receive-pack '\\''/tmp/x.git'\\'''",
    "0.0 bash plugin/scripts/release-task.sh gap-x --remote /tmp/x.git",
    "0.0 node plugin/scripts/claim-task.ts --reclaim --task gap-x",
    "0.0 node plugin/scripts/claim-task.ts --admit --task gap-x",
  ];
  const negatives = [
    "19:37:25.569103 run-command.c:659       trace: run_command: unset GIT_PREFIX; GIT_PROTOCOL=version=2 'git-upload-pack '\\''/tmp/x.git'\\'''",
    "19:37:25.568991 git.c:463               trace: built-in: git ls-remote --heads /tmp/x.git",
    "19:37:25.567556 git.c:463               trace: built-in: git version",
  ];
  const pos = positives.every((l) => classifyTraceLine(l).kind !== null);
  const neg = negatives.every((l) => classifyTraceLine(l).kind === null);
  const negKinds = positives.map((l) => classifyTraceLine(l).kind);
  return {
    classifierPositiveControl: pos,
    classifierNegativeControl: neg,
    positiveKinds: negKinds,
  };
}

/** Assert a write target is a throwaway directory this run created under os.tmpdir(). */
export function assertTempTarget(target, tempRoot) {
  const realTarget = path.resolve(target);
  const realTemp = path.resolve(tempRoot);
  const tempBase = path.resolve(os.tmpdir());
  const inside = realTarget === realTemp || realTarget.startsWith(realTemp + path.sep);
  if (!inside) throw new Error(`refusing to write outside the run's mkdtemp directory: ${realTarget}`);
  if (!realTemp.startsWith(tempBase + path.sep)) throw new Error(`refusing: self-test root is not under os.tmpdir(): ${realTemp}`);
  return realTarget;
}

function makeGit(tracePath, cwd) {
  const env = {
    ...process.env,
    GIT_TRACE: tracePath,
    GIT_TERMINAL_PROMPT: "0", // a probe must fail fast, never wait for credentials
    GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM ?? "",
  };
  const calls = [];
  const run = (args, opts = {}) => {
    const r = spawnSync("git", args, {
      encoding: "utf8",
      env,
      cwd: opts.cwd ?? cwd,
      timeout: opts.timeoutMs ?? 30_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    calls.push({ args, status: r.status, signal: r.signal ?? null, error: r.error ? String(r.error.message) || String(r.error) : null });
    return r;
  };
  return { run, calls, env };
}

function probeEnvironment(git, cwd) {
  const raw = process.env[CLAIM_REMOTE_ENV];
  const configured = typeof raw === "string" && raw.trim() !== "";
  const base = {
    separateFromProtocol: true,
    affectsExitCode: false,
    remoteSource: `$${CLAIM_REMOTE_ENV}`,
    admissionModeDeclaration: "not-read-by-this-audit",
  };
  if (!configured) {
    return {
      ...base,
      remoteConfigured: false,
      remoteReachable: false,
      remoteReachableKnown: true,
      ledgerPresent: null,
      probe: {
        kind: "git ls-remote --heads (read-only)",
        contacted: false,
        detail: `$${CLAIM_REMOTE_ENV} unset — no shared claim remote is configured (single-machine workspace: the loop skips the claim step)`,
      },
      admissionReady: false,
      readinessReasons: [`no shared claim remote configured ($${CLAIM_REMOTE_ENV} unset)`],
    };
  }
  const remote = raw.trim();
  const r = git.run(["ls-remote", "--heads", remote, "refs/heads/quay/claim-ledger"], { cwd, timeoutMs: 8_000 });
  const reachable = r.status === 0;
  const out = (r.stdout || "").trim();
  const ledgerPresent = reachable ? out.split("\n").filter(Boolean).length > 0 : null;
  // Name the CAUSE, not whatever git printed last: the diagnostic line is the `fatal:`/`error:` one,
  // and git's trailing advice line ("and the repository exists.") would read as if the remote existed.
  const errLines = (r.stderr || "").split("\n").map((s) => s.trim()).filter(Boolean);
  const cause = errLines.find((l) => /fatal|error|does not appear|not a git repository/i.test(l)) || errLines[0] || String(r.error || "unreachable");
  const detail = reachable
    ? `git ls-remote --heads succeeded (${ledgerPresent ? "canonical ledger ref present" : "no canonical ledger ref yet"})`
    : `git ls-remote --heads failed (status ${r.status === null ? "no-exit" : r.status}${r.signal ? `, signal ${r.signal}` : ""}) — ${cause}`;
  return {
    ...base,
    remoteConfigured: true,
    remoteReachable: reachable,
    remoteReachableKnown: true,
    ledgerPresent,
    probe: { kind: "git ls-remote --heads (read-only)", contacted: true, detail },
    admissionReady: reachable,
    readinessReasons: reachable ? [] : ["configured claim remote is unreachable — Claim admission would read `remote-unavailable`"],
  };
}

/** Arm ③: a REAL push into a throwaway bare repo, so the observer's non-zero path is exercised. */
function runPushObservedArm(tempRoot) {
  const work = assertTempTarget(path.join(tempRoot, "arm-work"), tempRoot);
  const bare = assertTempTarget(path.join(tempRoot, "arm-throwaway.git"), tempRoot);
  const steps = [];
  const git = makeGit(path.join(tempRoot, "git-trace.log"), tempRoot);
  const ident = ["-c", "user.email=readiness-audit@example.invalid", "-c", "user.name=readiness-audit", "-c", "init.defaultBranch=main"];
  const plan = [
    ["init", "--quiet", "--bare", bare],
    ["init", "--quiet", work],
    [...ident, "-C", work, "commit", "--quiet", "--allow-empty", "--no-gpg-sign", "-m", "readiness-audit self-test"],
    [...ident, "-C", work, "push", "--quiet", bare, "HEAD:refs/heads/probe"],
  ];
  for (const args of plan) steps.push({ args, result: git.run(args) });
  return {
    kind: "push-observed",
    tempRoot,
    tookPlace: steps.every((s) => s.result.status === 0),
    steps: steps.map((s) => ({ args: s.args, status: s.result.status })),
  };
}

// ── report assembly ───────────────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const opts = { sourceRoot: null, keepTemp: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--source-root") opts.sourceRoot = argv[++i] ?? null;
    else if (a === "--keep-temp") opts.keepTemp = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return opts;
}

function defaultSourceRoot() {
  const here = path.dirname(fileURLToPath(import.meta.url)); // <root>/scripts/analysis
  return path.resolve(here, "..", "..");
}

export function buildReport({ sourceRoot, keepTemp }) {
  const armRaw = (process.env[ARM_ENV] || "").trim();
  const arm = armRaw === "" ? "default" : armRaw;
  const criteria = classifierControls();
  const startedAt = new Date();
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quay-claim-readiness-"));
  const tracePath = path.join(tempRoot, "git-trace.log");
  const git = makeGit(tracePath, sourceRoot);

  const protocol = auditProtocol(sourceRoot);

  // Instrument liveness: `git --version` must both succeed and appear in the trace. If the trace
  // stays empty the zero counts below are UNKNOWN, not clean (hard rule 4 corollary: a zero that
  // cannot have been non-zero carries no information).
  const version = git.run(["--version"], { timeoutMs: 15_000 });

  const environment = probeEnvironment(git, sourceRoot);

  let armResult = null;
  if (arm !== "default") {
    if (!KNOWN_ARMS.includes(arm)) {
      armResult = { kind: arm, error: `unknown arm: ${arm}` };
    } else if (arm === "push-observed") {
      armResult = runPushObservedArm(tempRoot);
    }
  }

  const endedAt = new Date();
  let traceLines = [];
  try {
    traceLines = fs.readFileSync(tracePath, "utf8").split("\n").filter((l) => l.trim() !== "");
  } catch {
    traceLines = [];
  }
  const counts = { claim: 0, release: 0, reclaim: 0, push: 0 };
  const classified = [];
  for (const line of traceLines) {
    const { kind } = classifyTraceLine(line);
    if (kind) {
      counts[kind] += 1;
      classified.push({ kind, line: line.length > 220 ? `${line.slice(0, 220)}…` : line });
    }
  }
  const total = counts.claim + counts.release + counts.reclaim + counts.push;
  const traceSha = crypto.createHash("sha256").update(traceLines.join("\n")).digest("hex");
  const traceInstrumentAlive = version.status === 0 && traceLines.length > 0;

  const sideEffects = {
    window: { startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), durationMs: endedAt - startedAt },
    counts,
    total,
    observer: {
      kind: "GIT_TRACE",
      whatItObserves: "every git invocation in this process tree, recorded by git itself",
      traceSha256: traceSha,
      lines: traceLines.length,
      writeShapedLines: classified.length,
      classified,
      sample: traceLines.slice(0, 4).map((l) => (l.length > 200 ? `${l.slice(0, 200)}…` : l)),
      retainedPath: keepTemp ? tracePath : null,
    },
    declared:
      "this run spawns only local/read-only git verbs (`--version`, `ls-remote --heads`); a write verb would be classified from the trace, not assumed impossible",
  };

  const verdict = { ok: false, code: 3, reasons: [] };
  if (armResult && armResult.error) {
    verdict.code = 3;
    verdict.reasons.push(`NOT-EVALUATED: ${armResult.error}`);
  } else if (!traceInstrumentAlive) {
    verdict.code = 3;
    verdict.reasons.push(
      `NOT-EVALUATED: side-effect observer recorded no git invocation (trace lines=${traceLines.length}, git --version status=${
        version.status === null ? "no-exit" : version.status
      }) — zero counts cannot be distinguished from an unwatched run`,
    );
  } else if (!protocol.complete) {
    verdict.code = 3;
    verdict.reasons.push(`NOT-EVALUATED: the source-level audit is itself incomplete — ${protocol.completenessProblems.join("; ")}`);
  } else if (!criteria.classifierPositiveControl || !criteria.classifierNegativeControl) {
    verdict.code = 3;
    verdict.reasons.push("NOT-EVALUATED: the side-effect classifier failed its own controls — its counts are not trustworthy");
  } else if (total > 0) {
    verdict.code = 1;
    const which = Object.entries(counts).filter(([, n]) => n > 0).map(([k, n]) => `${k}=${n}`).join(" ");
    verdict.reasons.push(
      `UNMET: shared-remote write observed — sideEffects ${which} during the measured window (${sideEffects.window.durationMs} ms; observer GIT_TRACE, ${classified.length} write-shaped line(s))`,
    );
  } else if (!protocol.ok) {
    verdict.code = 1;
    const named = protocol.checks
      .filter((c) => !c.pass)
      .map((c) => `${c.id} (${c.missing.join("; ")})`)
      .join(", ");
    verdict.reasons.push(
      `UNMET: protocol audit incomplete — ${protocol.checked - protocol.passed} of ${protocol.checked} source-level checks are missing required source: ${named}`,
    );
  } else {
    verdict.ok = true;
    verdict.code = 0;
  }

  const report = {
    schema: SCHEMA,
    goal: "GOAL-926",
    criterion: "AC-1033",
    command: "node scripts/analysis/goal926-claim-readiness-check.mjs",
    generatedAt: new Date().toISOString(),
    run: {
      arm,
      criterionEligible: arm === "default",
      sourceRoot,
      cwd: process.cwd(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      warnings:
        arm === "default"
          ? []
          : [`arm ${arm} is evidence instrumentation — this run is NOT an AC-1033 readiness reading`],
      selfTest: armResult && !armResult.error ? { tookPlace: armResult.tookPlace === true, steps: armResult.steps } : null,
    },
    verdict,
    protocol,
    environment,
    sideEffects,
    controls: {
      ...criteria,
      traceInstrumentAlive,
      gitVersion: ((version.stdout || "").trim() || null),
      tempRoot: keepTemp ? tempRoot : null,
    },
  };

  if (!keepTemp) {
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      /* best-effort: a leftover mkdtemp directory must never change the verdict */
    }
  }
  return report;
}

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(`NOT-EVALUATED: ${e.message}`);
    return 3;
  }
  if (opts.help) {
    console.log("usage: node scripts/analysis/goal926-claim-readiness-check.mjs [--source-root <dir>] [--keep-temp]");
    console.log("exit 0 = protocol complete + zero shared-remote writes; 1 = UNMET; 3 = not evaluated");
    return 0;
  }
  const sourceRoot = path.resolve(opts.sourceRoot || process.env[SOURCE_ROOT_ENV] || defaultSourceRoot());
  const report = buildReport({ sourceRoot, keepTemp: opts.keepTemp });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.verdict.code !== 0) {
    // ⛔ The FIRST stderr line is the attributable arm; the full report is already on stdout.
    console.error(report.verdict.reasons[0]);
  }
  return report.verdict.code;
}

if (isMainModule()) {
  // ⛔ Never process.exit() right after writing a large stdout: exit() truncates a piped stream at
  // the pipe buffer. Set exitCode and let the event loop drain.
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`NOT-EVALUATED: ${e && e.stack ? e.stack : e}`);
    process.exitCode = 3;
  }
}
