#!/usr/bin/env node
// scripts/analysis/domain-history-snapshot.mjs — AC-1102's criterion
// (GOAL-932 Q2; task gap-domain-history-authority-aware-snapshot).
//
// ── WHAT THIS ANSWERS, AND HOW IT ANSWERS IT ────────────────────────────────────────────────────
// 「这份领域历史的冻结输入，真的冻结了它声称冻结的东西吗 —— 而且是一份能被独立重算的输入？」
// Every arm below imports the SHIPPING modules and RUNS them. Nothing here is asserted from prose:
//
//   IMPORT      the owning modules import (a deleted/renamed implementation is a NAMED failure,
//               ⛔ never a green 「文件不在」);
//   SURFACE     the required functions exist AND discriminate — `verifyDomainHistorySnapshot({})`
//               must be INVALID (not ok) while the artifact this run PRODUCES must verify `ok`;
//               an absent input must read `not-evaluated`, not `ok` and not `invalid` (硬规则 3b);
//   PRODUCE     an ISOLATED, configured native workspace (a real `git init`, a declared
//               `loop.merge_target`, a working tree that DIVERGES from that ref) is read through the
//               REAL Provider connection (`connectResolvedProvider` → MCP `task_list`), frozen by the
//               shipping builder, planned from the frozen rows only, and BOUND. The snapshot + plan
//               are then WRITTEN to the workspace and READ BACK FROM DISK — the criterion validates
//               the artifact a later stage would consume, not an object this script kept in memory;
//   REPLAY      the manifest hash, the snapshot id, every row's record hash and the plan fingerprint
//               are RECOMPUTED here from their documented inputs and compared to the stored values
//               (a hash nobody can re-derive is a declaration, not a check);
//   TAMPER      eight named forgeries of the ARTIFACT ON DISK must each be DETECTED by a named
//               verification code (body byte, section hash, cited span, authority provenance,
//               selected root, snapshot id, plan fingerprint, plan/manifest binding) — while the
//               untampered copy remains the negative control that must PASS;
//   EXECUTE     an unchanged source re-reads to the SAME content address (`execute-frozen`, the
//               FROZEN rows); one edited body is a named `source-changed` refusal demanding an
//               explicit replan; the replan yields a NEW snapshot id and the OLD plan fingerprint is
//               refused by it (⛔ never an in-place refreeze);
//   COVERAGE    `absent` / `unimported` / `unsupported` / `read-failed` / `truncated` /
//               `evaluated-zero` are six DIFFERENT documents: an empty corpus is evaluated-zero, an
//               unconnected family is unimported with NO count, a malformed task file is TRUNCATED
//               with the omission counted, and the capability document still advertises NO collector;
//   REFUTE      the three Q2 counterexamples the parent recorded — provider provenance invented as
//               worktree/ref, an enumeration certified complete against the transport's own count,
//               and an UNREAD `depends_on` silently expanded as an empty edge list — each with a
//               positive control (the corrected reading) AND a detection arm (the old behaviour,
//               re-asserted in a hash-consistent forgery, is refused by a named code);
//   ANTIROLLBACK the legacy claims snapshot/schema/latest/default are unchanged, and the domain
//               modules' import edges — RESOLVED to real paths, comments masked — reach neither
//               the report LAYER (the directory `packages/quay/src/report/`; the required count is
//               0, because the dependency runs report → semantic/domain-history) nor the report
//               service, the model host or the plugin layer; and the carrier SHAPE is still
//               SOURCED from the semantic leaf `semantic/carrier-types.ts` rather than fabricated
//               locally.  The arm carries its OWN injected controls, so the verdict is not a
//               restatement of the tree: the old `../../report/report-snapshot.ts` edge must be
//               named red, a locally-fabricated carrier shape must be named red, and a specifier
//               that cannot be resolved must read as UNREADABLE — never as 「clean」 (硬规则 3b).
//
// ── EXIT CODES ─────────────────────────────────────────────────────────────────────────────────
//   0 = every arm PASSED.   1 = at least one arm FAILED.   2 = usage error.
//   3 = NOT-EVALUATED — an input this criterion needs is absent (no writable temp root, no `git`,
//       no provider connection, a module that will not import). Nonzero on purpose: 「读不到输入」
//       must never aggregate to green (硬规则 3b).
//
// ── WHAT IT REFUSES TO DO ──────────────────────────────────────────────────────────────────────
//  · ⛔ It never trusts a stored hash: every hash is recomputed by the shipping function it names.
//  · ⛔ It never writes inside the repository: all artifacts live in a `mkdtemp` workspace it created
//       and removes (self-checked by asserting the temp root is under `os.tmpdir()`).
//  · ⛔ It never makes a model call and never starts a run: `run`/`publish` stay `unsupported` in the
//       capability document it re-reads (Q2 is the INPUT slice; the runtime is Q3/Q4).
//  · ⛔ It never reports a count it did not print a sample for (硬规则 2): each arm prints the ids,
//       codes or hashes it actually saw.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const DOMAIN_DIR = path.join(ROOT, "packages", "quay", "src", "semantic", "domain-history");
const NATIVE_BIN = path.join(ROOT, "packages", "quay-native", "bin", "quay-native.ts");
const NATIVE_PROVIDER_DIR = path.dirname(NATIVE_BIN);

const ARGS = process.argv.slice(2);
const WANT_JSON = ARGS.includes("--json");
if (!ARGS.includes("--check")) {
  console.error("usage: node scripts/analysis/domain-history-snapshot.mjs --check [--json]");
  process.exit(2);
}
for (const arg of ARGS) {
  if (arg !== "--check" && arg !== "--json") {
    console.error(`unknown argument ${JSON.stringify(arg)}`);
    console.error("usage: node scripts/analysis/domain-history-snapshot.mjs --check [--json]");
    process.exit(2);
  }
}

/** One arm's reading. `state` is an ENUM: pass | fail | not-evaluated (⛔ no boolean). */
const arms = [];
const record = (arm, state, detail, extra = {}) => arms.push({ arm, state, detail, ...extra });
const pass = (arm, detail, extra = {}) => record(arm, "pass", detail, extra);
const fail = (arm, code, detail) => record(arm, "fail", `${code}: ${detail}`, { code });
const notEvaluated = (arm, code, detail) => record(arm, "not-evaluated", `${code}: ${detail}`, { code });

const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const { sha256Hex } = await load("packages/quay/src/kernel/sha256.ts");
const { createStore } = await load("packages/quay-native/src/store.ts");
const { buildNonCodeMask } = await load("plugin/scripts/checker-lib.ts");

// ── ARM: IMPORT ─────────────────────────────────────────────────────────────────────────────
let snapshotModule;
let contractModule;
let capabilitiesModule;
let planModule;
let carrierModule;
try {
  snapshotModule = await load("packages/quay/src/semantic/domain-history/snapshot.ts");
  contractModule = await load("packages/quay/src/semantic/domain-history/contract.ts");
  capabilitiesModule = await load("packages/quay/src/semantic/domain-history/capabilities.ts");
  planModule = await load("packages/quay/src/semantic/report-plan.ts");
  carrierModule = await load("packages/quay/src/report/report-snapshot.ts");
  pass("IMPORT", "snapshot / contract / capabilities / report-plan / report-snapshot imported from the shipping tree");
} catch (err) {
  fail("IMPORT", "IMPLEMENTATION-UNREADABLE", `${(err && err.message) || String(err)} — a missing or unreadable implementation is a named failure, never a zero reading`);
  output();
}

// ── ARM: SURFACE ────────────────────────────────────────────────────────────────────────────
const REQUIRED = [
  ["snapshot.ts", snapshotModule, ["freezeDomainHistorySnapshot", "verifyDomainHistorySnapshot", "resolveCorpusSelection", "planFromFrozenSnapshot", "bindPlanToSnapshot", "resolveExecution", "computeManifestHash", "computeSnapshotId", "computeTaskRecordHash", "manifestHashInput", "inspectTaskLocator", "inspectTaskFileLocator", "scanSections"]],
  ["contract.ts", contractModule, ["validateCorpusSelection", "validateSourceCoverage", "validateTaskSemanticsItem"]],
  ["report-plan.ts", planModule, ["readTaskSnapshot", "buildReportPlanDocument", "reportPlanFingerprint", "reportPlanFingerprintInput"]],
  ["report-snapshot.ts", carrierModule, ["readAuthorityCarrier", "freezeTaskReading", "computeSnapshotId"]],
];
{
  const missing = [];
  for (const [file, mod, names] of REQUIRED) {
    for (const name of names) if (typeof mod?.[name] !== "function") missing.push(`${file}:${name}`);
  }
  const garbage = snapshotModule.verifyDomainHistorySnapshot({});
  const absent = snapshotModule.verifyDomainHistorySnapshot(undefined);
  if (missing.length > 0) {
    fail("SURFACE", "IMPLEMENTATION-SURFACE-MISSING", `missing callable export(s): ${missing.join(", ")}`);
  } else if (garbage.state !== "invalid" || garbage.issues.length === 0) {
    fail("SURFACE", "VALIDATOR-NOT-DISCRIMINATING", `verifyDomainHistorySnapshot({}) read ${JSON.stringify(garbage.state)} with ${garbage.issues.length} issue(s) — an accept-everything verifier cannot be evidence for anything`);
  } else if (absent.state !== "not-evaluated") {
    fail("SURFACE", "NOT-EVALUATED-COLLAPSED", `verifyDomainHistorySnapshot(undefined) read ${JSON.stringify(absent.state)} — 「没有输入」 must be its own state, not a pass and not a judgement`);
  } else {
    pass(
      "SURFACE",
      `${REQUIRED.reduce((n, r) => n + r[2].length, 0)} required exports callable; '{}' → invalid with ${garbage.issues.length} named code(s) (sample: ${garbage.issues.slice(0, 2).map((i) => i.code).join(",")}); undefined → not-evaluated`,
    );
  }
}

// ── the isolated workspace this criterion builds and drives ───────────────────────────────────
const created = [];
function makeTempDir(tag) {
  const base = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(base, `quay-dh-snapshot-${tag}-`));
  const real = fs.realpathSync.native(dir);
  if (!real.startsWith(base + path.sep)) throw new Error(`refusing to work outside os.tmpdir(): ${real}`);
  created.push(real);
  return real;
}
function cleanup() {
  for (const dir of created.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best-effort: the temp dir is disposable by construction */
    }
  }
}

function git(cwd, ...args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

const long = (label) => `${label}: a sentence long enough to clear the artifact floor, written only for this criterion.`;
const bodyOf = (marker) =>
  [
    "## Proposal", `${marker} proposal — the analysis input this snapshot freezes.`,
    "", "## Plan", `${marker} plan — the zero-model plan reads THIS text only.`,
    "", "## Acceptance Criteria", `${marker} acceptance — one criterion, stated once.`,
    "", "## Definition of Done", `${marker} done — the real landing condition.`,
    "",
  ].join("\n");
const REF_BODY = bodyOf("ref");
const WORKTREE_BODY = bodyOf("worktree");

function taskText(id, { status = "ready", title = `${id} title`, labels = ["gap"], dependsOn = null, goalAc = null, body = REF_BODY } = {}) {
  const lines = ["---", `id: ${id}`, `title: ${title}`, `status: ${status}`, `labels: [${labels.join(", ")}]`];
  if (dependsOn !== null) lines.push(`depends_on: [${dependsOn.join(", ")}]`);
  if (goalAc !== null) lines.push(`goal_ac: ${goalAc}`);
  lines.push("---", body);
  return lines.join("\n");
}

function writeTask(tasksDir, id, fields = {}) {
  fs.writeFileSync(path.join(tasksDir, `${id}.md`), taskText(id, fields), "utf8");
}

/**
 * The workspace: a REAL git repo on `develop` with `loop.merge_target: develop`, three committed
 * tasks, and a working tree that diverges from the ref on `status`, `body` and `labels'.
 */
function buildWorkspace() {
  const root = makeTempDir("ws");
  const tasksDir = path.join(root, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${NATIVE_PROVIDER_DIR.replaceAll("\\", "\\\\")}"`,
      `    tasks_dir: "${tasksDir.replaceAll("\\", "\\\\")}"`,
      `    mcp_entry: ["node", "${NATIVE_BIN.replaceAll("\\", "\\\\")}", "mcp"]`,
      "    env:",
      `      QUAY_NATIVE_TASKS_DIR: "${tasksDir.replaceAll("\\", "\\\\")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );
  git(root, "init", "-q", "-b", "develop");
  git(root, "config", "user.email", "criterion@example.test");
  git(root, "config", "user.name", "domain-history criterion");
  writeTask(tasksDir, "DH-1", { status: "ready", labels: ["gap"], goalAc: "AC-1102", body: REF_BODY });
  writeTask(tasksDir, "DH-2", { status: "ready", labels: ["gap"], dependsOn: ["DH-1"], body: REF_BODY });
  writeTask(tasksDir, "DH-3", { status: "ready", labels: ["gap"], body: REF_BODY });
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "seed: the ref carrier");
  // The working tree now diverges: status is ref-authoritative, so ONLY the ref's `ready` may be
  // frozen as the status; the body here is the worktree's carrier.
  writeTask(tasksDir, "DH-1", { status: "done", labels: ["gap", "worktree-only"], goalAc: "AC-1102", body: WORKTREE_BODY });
  return { root, tasksDir };
}

// ── ARM: PRODUCE (real Provider connection → freeze → plan → bind → write → read back) ──────
let produced = null;
const workspace = (() => {
  try {
    if (!fs.existsSync(NATIVE_BIN)) return null;
    return buildWorkspace();
  } catch (err) {
    notEvaluated("PRODUCE", "WORKSPACE-UNAVAILABLE", `${(err && err.message) || String(err)} — no isolated git workspace could be created, so no artifact could be produced`);
    return null;
  }
})();

if (workspace) {
  let client = null;
  try {
    const { loadConfig } = await load("packages/quay/src/core/config.ts");
    const { connectResolvedProvider } = await load("packages/quay/src/provider-connect.ts");
    const cfg = loadConfig(workspace.root);
    const connected = await connectResolvedProvider(cfg, undefined);
    client = connected.client;
    const rows = await client.taskList({ includeBody: true });
    const ids = rows.tasks.map((task) => String(task.id));
    const carrier = carrierModule.readAuthorityCarrier(workspace.tasksDir, ids);
    const frozen = snapshotModule.freezeDomainHistorySnapshot({
      root: workspace.root,
      provider: "native",
      tasks: rows.tasks,
      malformed: rows.malformed ?? [],
      carrier,
      request: { ...snapshotModule.DEFAULT_SNAPSHOT_REQUEST, mode: "all-tasks" },
      reading: { pages: rows.paged ? rows.totalPages ?? null : 1, total: rows.total ?? rows.tasks.length, paged: rows.paged === true },
      tasksDir: workspace.tasksDir,
    });
    if (!frozen.ok) {
      fail("PRODUCE", "FREEZE-REFUSED", `${frozen.code}: ${frozen.reason}`);
    } else {
      const snapshot = frozen.snapshot;
      const plan = snapshotModule.planFromFrozenSnapshot(snapshot, { root: workspace.root });
      const bound = snapshotModule.bindPlanToSnapshot(snapshot, plan);
      if (!bound.ok) {
        fail("PRODUCE", "PLAN-BIND-FAILED", `${bound.code}: ${bound.reason} ${bound.mismatches.slice(0, 3).join("; ")}`);
      } else {
        const artifactsDir = path.join(workspace.root, ".quay", "domain-history");
        fs.mkdirSync(artifactsDir, { recursive: true });
        const snapshotFile = path.join(artifactsDir, "snapshot.json");
        const planFile = path.join(artifactsDir, "plan.json");
        fs.writeFileSync(snapshotFile, JSON.stringify(bound.snapshot, null, 2) + "\n", "utf8");
        fs.writeFileSync(planFile, JSON.stringify(plan, null, 2) + "\n", "utf8");
        // READ BACK FROM DISK: everything below judges the artifact, not the in-memory object.
        const diskSnapshot = JSON.parse(fs.readFileSync(snapshotFile, "utf8"));
        const diskPlan = JSON.parse(fs.readFileSync(planFile, "utf8"));
        produced = { snapshot: diskSnapshot, plan: diskPlan, fingerprint: bound.fingerprint, files: { snapshotFile, planFile } };

        const verified = snapshotModule.verifyDomainHistorySnapshot(diskSnapshot, { plan: diskPlan });
        const problems = [];
        if (verified.state !== "ok") problems.push(`verify read ${verified.state}: ${verified.issues.slice(0, 3).map((i) => `${i.code}@${i.path}`).join(",")}`);
        // REPLAY: recompute the hashes from their documented inputs.
        const recomputedManifest = snapshotModule.computeManifestHash(diskSnapshot.manifest);
        if (recomputedManifest !== diskSnapshot.manifestHash) problems.push(`manifest hash replays to ${recomputedManifest.slice(0, 12)}… but the artifact names ${String(diskSnapshot.manifestHash).slice(0, 12)}…`);
        const recomputedId = snapshotModule.computeSnapshotId({ manifestHash: recomputedManifest, tasks: diskSnapshot.tasks });
        if (recomputedId !== diskSnapshot.snapshotId) problems.push(`the rows replay to ${recomputedId.slice(0, 18)}… but the artifact names ${String(diskSnapshot.snapshotId).slice(0, 18)}…`);
        const recomputedPlan = planModule.reportPlanFingerprint(diskPlan);
        if (recomputedPlan.ok !== true) problems.push(`the plan fingerprint refuses to replay: ${recomputedPlan.code}: ${recomputedPlan.reason}`);
        else if (recomputedPlan.fingerprint !== produced.fingerprint) problems.push(`the plan replays to ${recomputedPlan.fingerprint.slice(0, 12)}… but the binding names ${produced.fingerprint.slice(0, 12)}…`);
        // The authority split is visible in the artifact itself.
        const dh1 = diskSnapshot.tasks.find((task) => task.taskId === "DH-1");
        if (dh1?.status?.authority !== "ref") problems.push(`DH-1 status authority is ${JSON.stringify(dh1?.status?.authority)} — the merge-target ref is the status authority`);
        if (dh1?.status?.value !== "ready") problems.push(`DH-1 status value is ${JSON.stringify(dh1?.status?.value)} — the WORKTREE's "done" must not win`);
        if (dh1?.body?.authority !== "worktree") problems.push(`DH-1 body authority is ${JSON.stringify(dh1?.body?.authority)} — the body lives in the working tree`);
        if (dh1?.body?.value !== WORKTREE_BODY) problems.push("DH-1 body is not the working tree's body");
        if (dh1?.status?.refVsWorktree !== "disagree") problems.push(`DH-1 status refVsWorktree is ${JSON.stringify(dh1?.status?.refVsWorktree)} — the two carriers DISAGREE and the artifact must say so`);
        const refSha = git(workspace.root, "rev-parse", "develop");
        if (diskSnapshot.manifest.authority.refSha !== refSha) problems.push(`authority.refSha is ${String(diskSnapshot.manifest.authority.refSha).slice(0, 12)}…, the ref is at ${refSha.slice(0, 12)}…`);
        // Every frozen span slices its OWN body at the offsets it names, and the hashes hash the slice.
        let spanChecked = 0;
        for (const task of diskSnapshot.tasks) {
          for (const section of task.sections) {
            for (const span of [section.headingSpan, section.contentSpan]) {
              if (span === null) continue;
              const slice = task.body.value.slice(span.start, span.end);
              spanChecked += 1;
              if (slice !== span.excerpt) problems.push(`span ${span.start}..${span.end} of ${task.taskId} does not slice its cited excerpt`);
              if (span.rawHash !== sha256Hex(slice) || span.excerptHash !== sha256Hex(slice)) problems.push(`span ${span.start}..${span.end} of ${task.taskId} carries a hash that is not of its own bytes`);
            }
          }
        }
        if (diskSnapshot.tasks.length !== 3) problems.push(`the corpus carries ${diskSnapshot.tasks.length} task(s), expected 3`);
        if (problems.length > 0) {
          fail("PRODUCE", "PRODUCED-ARTIFACT-INVALID", problems.join("; "));
        } else {
          pass(
            "PRODUCE",
            `real Provider read ${ids.length} id(s) (readFrom=${JSON.stringify(rows.tasks.find((r) => String(r.id) === "DH-1")?.readFrom)}); artifact written to ${path.relative(workspace.root, produced.files.snapshotFile)} + plan.json and re-read from disk; verify=ok; manifest=${String(diskSnapshot.manifestHash).slice(0, 12)}… snapshot=${String(diskSnapshot.snapshotId).slice(0, 18)}… plan=${produced.fingerprint.slice(0, 12)}…; ${spanChecked} raw span(s) slice their own body`,
          );
        }
      }
    }
  } catch (err) {
    fail("PRODUCE", "PROVIDER-OR-FREEZE-THREW", `${(err && err.message) || String(err)}`);
  } finally {
    if (client) {
      try {
        await client.close();
      } catch {
        /* the connection is disposable; its close failure is not an arm */
      }
    }
  }
}

// ── ARM: TAMPER (named forgeries of the artifact ON DISK must be DETECTED) ──────────────────
if (!produced) {
  notEvaluated("TAMPER", "NO-ARTIFACT", "no artifact was produced, so no forgery can be judged against one");
} else {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const tamperedFile = path.join(path.dirname(produced.files.snapshotFile), "snapshot.tampered.json");
  const cases = [
    [
      "a changed body byte",
      (doc) => {
        doc.tasks[0].body.value = doc.tasks[0].body.value.replace("worktree", "WORKTREE");
      },
      ["body-hash-mismatch", "record-hash-mismatch", "span-excerpt-mismatch"],
    ],
    [
      "a changed section hash",
      (doc) => {
        const section = doc.tasks[0].sections.find((s) => s.state === "present");
        section.contentHash = "0".repeat(64);
      },
      ["section-hash-mismatch", "record-hash-mismatch"],
    ],
    [
      "a dropped cited span",
      (doc) => {
        const section = doc.tasks[0].sections.find((s) => s.state === "present");
        section.contentSpan = null;
      },
      ["span-missing", "record-hash-mismatch"],
    ],
    [
      "a re-labelled authority provenance",
      (doc) => {
        doc.tasks[0].status.authority = "worktree";
        doc.tasks[0].status.carrier = "worktree";
      },
      ["record-hash-mismatch"],
    ],
    [
      "a swapped selected root",
      (doc) => {
        doc.manifest.selection.roots = ["DH-2"];
        doc.manifest.selection.mode = "roots";
      },
      ["manifest-hash-mismatch", "snapshot-id-mismatch", "selection-freeze-mismatch"],
    ],
    [
      "a rewritten snapshot id",
      (doc) => {
        doc.snapshotId = "dh-snap:" + "f".repeat(64);
      },
      ["snapshot-id-mismatch"],
    ],
    [
      "a foreign plan fingerprint",
      (doc) => {
        doc.planFingerprint = "fp:" + "e".repeat(64);
        doc.planBinding.planFingerprint = "fp:" + "e".repeat(64);
      },
      ["plan-fingerprint-mismatch"],
    ],
    [
      "a plan bound to another manifest",
      (doc) => {
        doc.planBinding.manifestHash = "a".repeat(64);
      },
      ["plan-binding-invalid"],
    ],
  ];
  const missed = [];
  const seen = [];
  for (const [label, mutate, expected] of cases) {
    const doc = clone(produced.snapshot);
    mutate(doc);
    fs.writeFileSync(tamperedFile, JSON.stringify(doc, null, 2) + "\n", "utf8");
    const verdict = snapshotModule.verifyDomainHistorySnapshot(JSON.parse(fs.readFileSync(tamperedFile, "utf8")), { plan: produced.plan });
    const codes = [...new Set(verdict.issues.map((issue) => issue.code))];
    const hit = expected.some((code) => codes.includes(code));
    seen.push(`${label}→${codes.slice(0, 2).join("+") || "NO CODE"}`);
    if (verdict.state !== "invalid" || !hit) missed.push(`${label}: state=${verdict.state} codes=${JSON.stringify(codes.slice(0, 4))} (expected one of ${expected.join(",")})`);
  }
  fs.rmSync(tamperedFile, { force: true });
  const control = snapshotModule.verifyDomainHistorySnapshot(JSON.parse(fs.readFileSync(produced.files.snapshotFile, "utf8")), { plan: produced.plan });
  if (missed.length > 0) fail("TAMPER", "TAMPER-UNDETECTED", missed.join("; "));
  else if (control.state !== "ok") fail("TAMPER", "NEGATIVE-CONTROL-RED", "the UNtampered artifact does not verify — the tamper arm cannot distinguish forgery from a broken baseline");
  else pass("TAMPER", `${cases.length} forgery/forgeries detected by named codes (${seen.join("; ")}); the untampered artifact remains ok (negative control)`);
}

// ── ARM: EXECUTE (frozen plan, named refusal on change, explicit replan) ────────────────────
if (!produced || !workspace) {
  notEvaluated("EXECUTE", "NO-ARTIFACT", "no artifact was produced, so execution cannot be judged");
} else {
  try {
    const readLive = () => {
      const { tasks, malformed } = createStore(workspace.tasksDir).listWithMalformed({});
      const carrier = carrierModule.readAuthorityCarrier(workspace.tasksDir, tasks.map((task) => String(task.id)));
      return { tasks, malformed, carrier };
    };
    const accepted = produced.snapshot;
    const unchanged = snapshotModule.resolveExecution({
      root: workspace.root,
      accepted,
      planFingerprint: produced.fingerprint,
      current: readLive(),
      tasksDir: workspace.tasksDir,
    });
    const problems = [];
    if (unchanged.state !== "execute-frozen") problems.push(`an unchanged source read ${unchanged.state}${unchanged.code ? ` (${unchanged.code})` : ""}`);
    else {
      const identical = JSON.stringify(unchanged.tasks.map((t) => [t.taskId, t.recordHash])) === JSON.stringify(accepted.tasks.map((t) => [t.taskId, t.recordHash]));
      if (!identical) problems.push("execution did not receive the ACCEPTED frozen rows");
    }
    writeTask(workspace.tasksDir, "DH-3", { status: "ready", labels: ["gap"], body: bodyOf("edited") });
    const rejected = snapshotModule.resolveExecution({
      root: workspace.root,
      accepted,
      planFingerprint: produced.fingerprint,
      current: readLive(),
      tasksDir: workspace.tasksDir,
    });
    if (rejected.state !== "rejected" || rejected.code !== "source-changed") problems.push(`an edited source read ${rejected.state}/${rejected.code ?? ""}`);
    else if (!rejected.changes.some((change) => change.taskId === "DH-3" && change.kind === "field-changed" && change.field === "body")) problems.push(`the refusal did not name DH-3's body change: ${JSON.stringify(rejected.changes)}`);
    const replanned = snapshotModule.resolveExecution({
      root: workspace.root,
      accepted,
      planFingerprint: produced.fingerprint,
      current: readLive(),
      tasksDir: workspace.tasksDir,
      onSourceChange: "replan",
    });
    if (replanned.state !== "replanned") problems.push(`an explicit replan read ${replanned.state}/${replanned.code ?? ""}`);
    else {
      if (replanned.snapshot.snapshotId === accepted.snapshotId) problems.push("the replanned snapshot reuses the accepted id — an in-place refreeze masquerading as a new artifact");
      const stalePlan = snapshotModule.bindPlanToSnapshot(replanned.snapshot, produced.plan);
      if (stalePlan.ok !== false || stalePlan.code !== "plan-source-mismatch") problems.push(`the OLD plan bound to the NEW snapshot as ${stalePlan.ok ? "ok" : stalePlan.code} — a source change must invalidate the plan`);
      const reuse = snapshotModule.resolveExecution({
        root: workspace.root,
        accepted: replanned.snapshot,
        planFingerprint: produced.fingerprint,
        current: readLive(),
        tasksDir: workspace.tasksDir,
      });
      if (reuse.state !== "rejected" || reuse.code !== "plan-not-bound") problems.push(`executing a NEW snapshot with the OLD fingerprint read ${reuse.state}/${reuse.code ?? ""}`);
    }
    if (problems.length > 0) fail("EXECUTE", "EXECUTION-POLICY-BROKEN", problems.join("; "));
    else pass("EXECUTE", `unchanged → execute-frozen with the accepted rows; one body edit → source-changed naming DH-3:body; replan → ${String(replanned.snapshot.snapshotId).slice(0, 18)}… (≠ ${String(accepted.snapshotId).slice(0, 18)}…) and the old plan is refused by the new snapshot`);
  } catch (err) {
    fail("EXECUTE", "EXECUTION-THREW", `${(err && err.message) || String(err)}`);
  }
}

// ── ARM: COVERAGE (six states, none collapsing; no collector advertised) ────────────────────
if (!workspace) {
  notEvaluated("COVERAGE", "NO-WORKSPACE", "no workspace exists to read coverage from");
} else {
  try {
    const problems = [];
    const emptyDir = path.join(makeTempDir("empty"), "tasks");
    fs.mkdirSync(emptyDir, { recursive: true });
    const emptyCarrier = carrierModule.readAuthorityCarrier(emptyDir, []);
    const empty = snapshotModule.freezeDomainHistorySnapshot({
      root: path.dirname(emptyDir),
      provider: "native",
      tasks: [],
      malformed: [],
      carrier: emptyCarrier,
      request: { ...snapshotModule.DEFAULT_SNAPSHOT_REQUEST, mode: "all-tasks" },
      tasksDir: emptyDir,
    });
    if (!empty.ok) problems.push(`the empty corpus was refused (${empty.code}: ${empty.reason}) — an empty store is an evaluated reading, not a failure`);
    else {
      const taskCoverage = empty.snapshot.manifest.sources.find((s) => s.source === "task");
      if (taskCoverage.state !== "evaluated-zero" || taskCoverage.recordCount !== 0) problems.push(`the empty corpus reads ${taskCoverage.state}/${taskCoverage.recordCount}, expected evaluated-zero/0`);
      for (const family of empty.snapshot.manifest.sources.filter((s) => s.source !== "task")) {
        if (family.state !== "unimported") problems.push(`${family.source} reads ${family.state}, expected unimported`);
        if (family.recordCount !== null) problems.push(`${family.source} carries recordCount ${family.recordCount} — 未采集 不得携带一个计数值`);
      }
      const verified = snapshotModule.verifyDomainHistorySnapshot(empty.snapshot);
      if (verified.state !== "ok") problems.push(`the empty-corpus artifact does not verify: ${verified.issues.slice(0, 3).map((i) => i.code).join(",")}`);
    }
    // TRUNCATED: one malformed file makes the reading PARTIAL, and the omission is counted.
    const partialDir = path.join(makeTempDir("partial"), "tasks");
    fs.mkdirSync(partialDir, { recursive: true });
    writeTask(partialDir, "DH-1", { status: "ready", body: REF_BODY });
    fs.writeFileSync(path.join(partialDir, "DH-BAD.md"), "---\nthis: [is not: valid\n---\nbody\n", "utf8");
    const partialCarrier = carrierModule.readAuthorityCarrier(partialDir, ["DH-1"]);
    const partial = snapshotModule.freezeDomainHistorySnapshot({
      root: path.dirname(partialDir),
      provider: "native",
      tasks: [{ id: "DH-1", title: "DH-1 title", status: "ready", labels: ["gap"], depends_on: null, body: REF_BODY }],
      malformed: [{ file: "DH-BAD.md", error: "YAMLException: bad frontmatter" }],
      carrier: partialCarrier,
      request: { ...snapshotModule.DEFAULT_SNAPSHOT_REQUEST, mode: "all-tasks" },
      tasksDir: partialDir,
    });
    if (!partial.ok) problems.push(`the partial reading was refused (${partial.code}) — a partial read is a reading with a stated omission`);
    else {
      const coverage = partial.snapshot.manifest.sources.find((s) => s.source === "task");
      if (coverage.state !== "truncated" || coverage.omitted !== 1) problems.push(`the partial reading is ${coverage.state}/${coverage.omitted}, expected truncated/1`);
      if (partial.snapshot.manifest.complete !== false) problems.push("the partial reading is advertised as COMPLETE");
      if (!coverage.diagnostics.some((d) => d.includes("DH-BAD"))) problems.push("the malformed file is not named in the coverage diagnostics");
    }
    // READ FAILED: rows with no bodies are a READ FAILURE, not an empty corpus.
    const bodiless = snapshotModule.freezeDomainHistorySnapshot({
      root: makeTempDir("bodiless"),
      provider: "native",
      tasks: [{ id: "DH-1", title: "t", status: "ready", labels: [], depends_on: null, body: "" }],
      malformed: [],
      carrier: null,
      request: { ...snapshotModule.DEFAULT_SNAPSHOT_REQUEST, mode: "all-tasks" },
      tasksDir: null,
    });
    if (bodiless.ok || bodiless.code !== "provider-read-failed") problems.push(`a body-less provider read ${bodiless.ok ? "a snapshot" : bodiless.code}, expected provider-read-failed`);
    // The capability document still advertises NO collector (this slice is inputs, not a generator).
    const capabilities = capabilitiesModule.buildCapabilitiesDocument();
    if (!capabilities.ok) problems.push(`the capability probe refused: ${capabilities.code}`);
    else {
      const domain = capabilities.document.kinds.find((kind) => kind.kind === "domain-history");
      const run = domain?.operations.find((op) => op.operation === "run");
      const publish = domain?.operations.find((op) => op.operation === "publish");
      if (run?.state !== "unsupported") problems.push(`domain-history run advertises ${run?.state} — the runtime is Q3/Q4`);
      if (publish?.state !== "unsupported") problems.push(`domain-history publish advertises ${publish?.state}`);
      const evaluatedSources = domain?.sources.filter((s) => String(s.state).startsWith("evaluated")) ?? [];
      if (evaluatedSources.length !== 0) problems.push(`${evaluatedSources.length} source(s) advertise an evaluated collector: ${evaluatedSources.map((s) => s.source).join(",")}`);
    }
    if (problems.length > 0) fail("COVERAGE", "COVERAGE-STATE-COLLAPSED", problems.join("; "));
    else pass("COVERAGE", `empty→evaluated-zero/0; five families→unimported/null count; one malformed file→truncated/omitted=1 and complete=false; body-less provider→provider-read-failed; capability run/publish=unsupported with 0 evaluated sources`);
  } catch (err) {
    fail("COVERAGE", "COVERAGE-THREW", `${(err && err.message) || String(err)}`);
  }
}

// ── ARM: REFUTE (the three Q2 counterexamples the parent recorded, each with a detection arm) ─
// These are NOT new requirements: they are the provenance / provider-read-completeness / closure
// requirements this task already carried, exercised on the inputs the earlier revision got wrong.
// Every arm below is FALSIFIABLE: the positive reading must hold AND a forged artifact that
// re-asserts the old behaviour must be refused by a named code.
{
  const problems = [];
  const providerRow = (id, extra = {}) => ({ id, title: `${id} title`, status: "ready", labels: ["gap"], depends_on: null, goal_ac: null, body: REF_BODY, ...extra });
  const probe = (rows, request, reading) =>
    snapshotModule.freezeDomainHistorySnapshot({
      root: makeTempDir("refute"),
      provider: "github",
      tasks: rows,
      malformed: [],
      carrier: null,
      request: { ...snapshotModule.DEFAULT_SNAPSHOT_REQUEST, ...request },
      reading,
      tasksDir: null,
    });
  const codesOf = (verdict) => [...new Set(verdict.issues.map((issue) => issue.code))];

  try {
    // ① PROVIDER PROVENANCE — a provider with no filesystem surface must not be labelled
    //    worktree/ref.
    const frozen = probe([providerRow("PR-1")], { mode: "all-tasks" });
    if (!frozen.ok) {
      problems.push(`the provider-only freeze was refused (${frozen.code}: ${frozen.reason})`);
    } else {
      const row = frozen.snapshot.tasks[0];
      if (row.status.carrier !== "provider-abi" || row.status.authority !== "collector" || row.status.state !== "provider") {
        problems.push(`a provider-only status was attributed to ${JSON.stringify([row.status.authority, row.status.carrier, row.status.state])} — the Provider view-model is a DERIVED reading, never 「the working tree」`);
      }
      const summary = frozen.snapshot.manifest.authority.byField.find((entry) => entry.field === "status");
      if (summary?.authority !== "collector" || summary?.carrier !== "provider-abi") problems.push(`the summary attributes status to ${JSON.stringify(summary)} while the row read it from the Provider view-model`);
      const policy = frozen.snapshot.manifest.authority.policy?.byField?.find((entry) => entry.field === "status");
      if (policy?.authority !== "ref" || policy?.carrier !== "merge-target-ref") problems.push(`the DECLARED policy no longer says status←ref (${JSON.stringify(policy)}) — the policy must stay visible beside the measurement`);
      const control = snapshotModule.verifyDomainHistorySnapshot(JSON.parse(JSON.stringify(frozen.snapshot)));
      if (control.state !== "ok") problems.push(`the provider-only artifact does not verify: ${control.issues.slice(0, 2).map((i) => i.code).join(",")}`);
      // Detection: re-label the summary as ref and re-hash the manifest — still refused by name.
      const forged = JSON.parse(JSON.stringify(frozen.snapshot));
      forged.manifest.authority.byField = forged.manifest.authority.byField.map((entry) => (entry.field === "status" ? { ...entry, authority: "ref", carrier: "merge-target-ref" } : entry));
      forged.manifestHash = snapshotModule.computeManifestHash(forged.manifest);
      forged.snapshotId = snapshotModule.computeSnapshotId({ manifestHash: forged.manifestHash, tasks: forged.tasks });
      const codes = codesOf(snapshotModule.verifyDomainHistorySnapshot(forged));
      if (!codes.includes("authority-summary-disagrees-with-rows")) problems.push(`a summary claiming ref provenance over provider rows was NOT refused by name (codes: ${JSON.stringify(codes)})`);
    }

    // ② ENUMERATION — the transport's own count contradicts the rows it handed over.
    const mismatched = probe([providerRow("PR-1")], { mode: "all-tasks" }, { pages: 1, total: 2, paged: false });
    if (!mismatched.ok) {
      problems.push(`the mismatched enumeration was refused outright (${mismatched.code}) — it is a READING of an incomplete corpus, not an unreadable input`);
    } else {
      const manifest = mismatched.snapshot.manifest;
      if (manifest.providerRead.enumeration !== "incomplete") problems.push(`a transport reporting total=2 for 1 received row reads ${JSON.stringify(manifest.providerRead.enumeration)}`);
      if (manifest.complete !== false) problems.push("a corpus missing a row the transport counted is advertised COMPLETE");
      if (!manifest.diagnostics.some((d) => d.startsWith("provider-read:enumeration-incomplete") && d.includes("total=2"))) problems.push("the contradiction is not named in the diagnostics");
      const consistent = probe([providerRow("PR-1")], { mode: "all-tasks" }, { pages: 1, total: 1, paged: false });
      if (!consistent.ok || consistent.snapshot.manifest.complete !== true) problems.push("the CONSISTENT control (total=1, received=1) no longer reads complete — the refusal is not discriminating");
      const unknownTotal = probe([providerRow("PR-1")], { mode: "all-tasks" }, { pages: 1, total: null, paged: false });
      if (!unknownTotal.ok || unknownTotal.snapshot.manifest.providerRead.enumeration !== "not-reported") problems.push("an unreported total must read not-reported (neither complete nor a failure)");
      // Detection: certify the mismatched artifact as complete, hash-consistently.
      const forged = JSON.parse(JSON.stringify(mismatched.snapshot));
      forged.manifest.complete = true;
      forged.manifestHash = snapshotModule.computeManifestHash(forged.manifest);
      forged.snapshotId = snapshotModule.computeSnapshotId({ manifestHash: forged.manifestHash, tasks: forged.tasks });
      const codes = codesOf(snapshotModule.verifyDomainHistorySnapshot(forged));
      if (!codes.includes("provider-read-incomplete-certified-complete")) problems.push(`a hash-consistent but incomplete corpus certified as complete was NOT refused (codes: ${JSON.stringify(codes)})`);
    }

    // ③ CLOSURE — an unread `depends_on` cannot prove a closure; a DECLARED `[]` can.
    const unprovable = probe([providerRow("PR-1")], { mode: "closure", roots: ["PR-1"], includeDependencies: true, depth: null });
    if (unprovable.ok || unprovable.code !== "closure-unprovable") {
      problems.push(`closure over a row with NO readable depends_on resolved ${unprovable.ok ? `${unprovable.snapshot.tasks.length} task(s)` : unprovable.code} — 「没读到」 must not become 「没有依赖」`);
    }
    const explicitEmpty = probe([providerRow("PR-1", { depends_on: [] })], { mode: "closure", roots: ["PR-1"], includeDependencies: true, depth: null });
    if (!explicitEmpty.ok) {
      problems.push(`closure over an EXPLICIT depends_on=[] was refused (${explicitEmpty.code}) — a declared empty list IS a reading`);
    } else if (explicitEmpty.snapshot.manifest.complete !== true || explicitEmpty.snapshot.manifest.selection.resolvedIds.length !== 1) {
      problems.push("the explicit-empty positive control did not read as a complete one-task closure");
    }
    const depthLimited = probe([providerRow("PR-1", { depends_on: ["PR-2"] }), providerRow("PR-2")], { mode: "closure", roots: ["PR-1"], includeDependencies: true, depth: 1 });
    if (!depthLimited.ok) {
      problems.push(`a declared depth=1 closure was refused (${depthLimited.code}) — the unread edges lie OUTSIDE the requested closure`);
    } else if (!depthLimited.snapshot.manifest.diagnostics.some((d) => d.startsWith("closure-edge-unknown-at-depth-limit=1"))) {
      problems.push("the depth-limited closure does not NAME the node whose edges were not read");
    }
    // The native positive control: an absent depends_on in a real task FILE is a known empty list.
    const nativeDir = path.join(makeTempDir("refute-native"), "tasks");
    fs.mkdirSync(nativeDir, { recursive: true });
    fs.writeFileSync(path.join(nativeDir, "PR-N1.md"), taskText("PR-N1", { depends_on: null }), "utf8");
    const nativeCarrier = carrierModule.readAuthorityCarrier(nativeDir, ["PR-N1"]);
    const native = snapshotModule.freezeDomainHistorySnapshot({
      root: path.dirname(nativeDir),
      provider: "native",
      tasks: [{ id: "PR-N1", title: "PR-N1 title", status: "ready", labels: ["gap"], depends_on: null, body: REF_BODY }],
      malformed: [],
      carrier: nativeCarrier,
      request: { ...snapshotModule.DEFAULT_SNAPSHOT_REQUEST, mode: "closure", roots: ["PR-N1"], includeDependencies: true, depth: null },
      tasksDir: nativeDir,
    });
    if (!native.ok) problems.push(`the native file-carrier closure was refused (${native.code}) — an absent depends_on in a real task file IS a readable empty edge list`);
    if (problems.length > 0) fail("REFUTE", "Q2-COUNTEREXAMPLE-STILL-OPEN", problems.join("; "));
    else pass("REFUTE", "provider rows read collector/provider-abi (summary re-derived, ref-policy kept); total≠received reads incomplete/complete=false and a certified-complete forgery is refused; unread depends_on refuses closure while explicit [] and a declared depth pass");
  } catch (err) {
    fail("REFUTE", "REFUTE-THREW", `${(err && err.message) || String(err)}`);
  }
}

// ── ARM: ANTIROLLBACK + DEPENDENCY DIRECTION ────────────────────────────────────────────────
{
  const problems = [];
  if (contractModule.DEFAULT_ANALYSIS_KIND !== "report-claims") problems.push(`DEFAULT_ANALYSIS_KIND=${contractModule.DEFAULT_ANALYSIS_KIND}`);
  if (contractModule.ANALYSIS_KINDS[0] !== "report-claims") problems.push(`ANALYSIS_KINDS[0]=${contractModule.ANALYSIS_KINDS[0]}`);
  if (carrierModule.REPORT_SNAPSHOT_SCHEMA !== "quay-report-snapshot/v1") problems.push(`REPORT_SNAPSHOT_SCHEMA=${carrierModule.REPORT_SNAPSHOT_SCHEMA}`);
  if (carrierModule.REPORT_LAYOUT.latestFile !== path.join(".quay", "reports", "latest.json")) problems.push(`latestFile=${carrierModule.REPORT_LAYOUT.latestFile}`);
  const legacy = carrierModule.freezeTaskReading(
    { tasks: [{ id: "L-1", title: "t", status: "ready", labels: ["gap"], depends_on: null, body: REF_BODY }], malformed: [], provider: "native" },
    { root: ROOT, now: () => new Date("2026-12-30T00:00:00Z") },
  );
  if (!carrierModule.isIntactSnapshot(legacy)) problems.push("the legacy claims snapshot no longer passes its own integrity check");
  if (legacy.snapshotId !== carrierModule.computeSnapshotId({ provider: "native", tasks: legacy.tasks, malformed: [] })) problems.push("the legacy claims snapshot id no longer replays from its rows");

  // ── the dependency-direction reading ─────────────────────────────────────────────────────────
  // POSITION judgement, not text matching (硬规则 2): a specifier is RESOLVED against the importing
  // module's own directory, and the RESOLVED FILE is asked which DIRECTORY it lands in.  A
  // substring test on "/report/" cannot answer that question — it reads the semantic-leaf import
  // `../report-plan.ts` (→ `packages/quay/src/semantic/report-plan.ts`) as a report-layer edge,
  // while the old `../../report/report-snapshot.ts` was the only edge it happened to catch.  The
  // report LAYER is the directory `packages/quay/src/report/`; the domain slice must reach it ZERO
  // times, because the dependency runs report → semantic/domain-history (a type edge back into
  // `report/` closes a directory cycle — guard: `packages/quay/test/directory-cycle.test.mjs`).
  const REPORT_LAYER_DIR = path.join(ROOT, "packages", "quay", "src", "report");
  const CARRIER_SHAPE_LEAF = path.join(ROOT, "packages", "quay", "src", "semantic", "carrier-types.ts");
  const realpathOrNull = (target) => {
    try {
      return fs.realpathSync.native(target);
    } catch {
      return null;
    }
  };
  const REPORT_LAYER_REAL = realpathOrNull(REPORT_LAYER_DIR);
  const CARRIER_SHAPE_REAL = realpathOrNull(CARRIER_SHAPE_LEAF);
  const inReportLayer = (resolved) => {
    if (!resolved || REPORT_LAYER_REAL === null) return false;
    const rel = path.relative(REPORT_LAYER_REAL, resolved);
    return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
  };
  /** Resolve a relative specifier the way the loader would (extension candidates included).
   *  `exists:false` is its OWN value — an unresolvable specifier is an UNREADABLE input, never
   *  evidence of a clean direction (硬规则 3b). */
  const resolveSpecifier = (fromFile, spec) => {
    // A bare/node: specifier is not a relative path in the src tree — it can neither land in the
    // report layer nor be "unresolved", so it reads as resolved-with-no-position.
    if (!spec.startsWith(".")) return { resolved: null, exists: true };
    const base = path.resolve(path.dirname(fromFile), spec);
    for (const candidate of [base, `${base}.ts`, `${base}.js`, `${base}.mjs`, path.join(base, "index.ts")]) {
      const real = realpathOrNull(candidate);
      if (real === null) continue;
      try {
        if (fs.statSync(real).isFile()) return { resolved: real, exists: true };
      } catch {
        /* a directory / dangling link is simply not this candidate */
      }
    }
    return { resolved: base, exists: false };
  };
  /** Every static import edge of the given module sources. `buildNonCodeMask` models comments AND
   *  string literals, so prose (this very module's header has one) cannot be read as an edge and a
   *  `/**` inside a doc-comment cannot swallow the import lines below it. */
  const readEdges = (entries) => {
    const edges = [];
    const unreadable = [];
    for (const entry of entries) {
      const mask = buildNonCodeMask(entry.source);
      for (const match of entry.source.matchAll(/import\s+(?:type\s+)?([^;]*?)\s*from\s+"([^"]+)"/g)) {
        if (mask[match.index ?? 0] !== 0) continue;
        const clause = match[1].replace(/\s+/g, " ").trim();
        const spec = match[2];
        const resolved = resolveSpecifier(path.join(DOMAIN_DIR, entry.file), spec);
        const edge = {
          file: entry.file,
          spec,
          clause,
          resolvedPath: resolved.resolved,
          resolvedRel: resolved.resolved === null ? null : path.relative(ROOT, resolved.resolved).split(path.sep).join("/"),
          exists: resolved.exists,
          reportLayer: resolved.exists && inReportLayer(resolved.resolved),
        };
        edges.push(edge);
        if (!resolved.exists) unreadable.push(`${entry.file}→${spec}`);
      }
    }
    return { edges, unreadable };
  };
  /** The POSITIVE arm: the carrier SHAPE must be REUSED from the semantic leaf. Returns the named
   *  problem, or `null` when satisfied — so the injected control below can ask the SAME judge. */
  const carrierShapeProblem = (edges) => {
    if (CARRIER_SHAPE_REAL === null) return `the carrier SHAPE leaf ${path.relative(ROOT, CARRIER_SHAPE_LEAF)} is missing — the SHAPE has no source to be reused from`;
    const carrierEdges = edges.filter((edge) => edge.file === "snapshot.ts" && edge.exists && edge.resolvedPath === CARRIER_SHAPE_REAL);
    if (carrierEdges.length !== 1) {
      return `snapshot.ts does not source the carrier SHAPE from the semantic leaf ${path.relative(ROOT, CARRIER_SHAPE_LEAF)} (edges: ${JSON.stringify(edges.filter((edge) => edge.file === "snapshot.ts" && /carrier/.test(edge.spec)).map((edge) => edge.spec))}) — a locally fabricated carrier shape must not pass as reuse`;
    }
    if (!/\bAuthorityCarrier\b/.test(carrierEdges[0].clause)) {
      return `snapshot.ts imports ${JSON.stringify(carrierEdges[0].spec)} but takes no carrier SHAPE from it (clause: ${JSON.stringify(carrierEdges[0].clause)}) — the SHAPE, not just the path, must be reused`;
    }
    return null;
  };

  const files = fs.readdirSync(DOMAIN_DIR).filter((file) => file.endsWith(".ts")).sort();
  const realEntries = files.map((file) => ({ file, source: fs.readFileSync(path.join(DOMAIN_DIR, file), "utf8") }));
  const { edges, unreadable } = readEdges(realEntries);
  const importsSeen = edges.map((edge) => `${edge.file}→${edge.spec}`);

  // The five NAMED forbidden targets stay a list of their own (their specifiers are absolute from
  // the domain directory, so the raw spec IS the position; ⛔ never remove an item).
  const forbidden = [/^\.\.\/\.\.\/report\/report-service/, /^\.\.\/\.\.\/report\/report-model-call/, /report-model-host/, /^\.\.\/\.\.\/\.\.\/plugin\//, /^\.\.\/\.\.\/\.\.\/experiments\//];
  for (const edge of edges) {
    if (forbidden.some((re) => re.test(edge.spec))) problems.push(`${edge.file} imports ${edge.spec} (forbidden direction: the domain slice must not reach the report service, the model host or the plugin layer)`);
  }
  for (const required of ["contract.ts", "registry.ts", "capabilities.ts", "snapshot.ts"]) {
    if (!files.includes(required)) problems.push(`domain module ${required} is missing (the cohort's contract/registry/capability surface must stay)`);
  }

  // reading ① — edges into the report LAYER, counted by resolved path. 0 is the required value.
  const reportEdges = edges.filter((edge) => edge.reportLayer);
  if (reportEdges.length !== 0) {
    problems.push(`the domain slice reaches packages/quay/src/report/ through ${JSON.stringify(reportEdges.map((edge) => `${edge.file}→${edge.spec}`))} — 0 report-layer edge(s) is the invariant (report → semantic/domain-history is one-way)`);
  }
  if (unreadable.length > 0) {
    problems.push(`unresolvable specifier(s) ${JSON.stringify(unreadable)} — 「读不懂」must not read as 「方向干净」 (硬规则 3b)`);
  }
  // The path-not-substring control: `../report-plan.ts` must resolve OUTSIDE the report layer.
  const planEdge = edges.find((edge) => edge.spec === "../report-plan.ts");
  if (!planEdge) problems.push("`../report-plan.ts` is no longer imported by any domain module — this arm's path-vs-substring control would have no subject (a verdict on nothing)");
  else if (planEdge.reportLayer) problems.push(`../report-plan.ts resolved to ${planEdge.resolvedRel} and was judged a report-layer edge — the predicate is matching text, not the resolved path`);
  else if (planEdge.resolvedRel !== "packages/quay/src/semantic/report-plan.ts") problems.push(`../report-plan.ts resolved to ${planEdge.resolvedRel}, not packages/quay/src/semantic/report-plan.ts — the path reading itself is broken`);

  // reading ② — the carrier SHAPE's source.
  const carrierProblem = carrierShapeProblem(edges);
  if (carrierProblem !== null) problems.push(carrierProblem);
  const carrierEdge = edges.find((edge) => edge.file === "snapshot.ts" && edge.exists && edge.resolvedPath === CARRIER_SHAPE_REAL) ?? null;

  // ── the arm's OWN injected controls (the same 手法 as the other arms in this file) ────────────
  // Without these, the arm only restates the tree: any predicate that reports nothing would still
  // read PASS. Each control mutates a COPY of a domain module in memory, and the SAME judge must
  // NAME the forged edge. The un-injected tree is the negative control of the same judge.
  const mutateCopy = (file, edit) => realEntries.map((entry) => (entry.file === file ? { file, source: edit(entry.source) } : entry));
  const OLD_REPORT_EDGE = "../../report/report-snapshot.ts";
  const injectedReport = readEdges(mutateCopy("snapshot.ts", (source) => `import { readAuthorityCarrier } from "${OLD_REPORT_EDGE}";\n${source}`));
  // The control is scoped to the module it MUTATED (`snapshot.ts`): a probe COPY of that module
  // living in the tree carries the same specifier, so an unscoped match would count 2 and read a
  // working predicate as broken — a control that cries wolf hides the reading it exists to protect.
  const injectedReportNamed = injectedReport.edges.filter((edge) => edge.file === "snapshot.ts" && edge.reportLayer && edge.spec === OLD_REPORT_EDGE);
  if (injectedReportNamed.length !== 1) {
    problems.push(`the injected control ${OLD_REPORT_EDGE} was NOT named by the direction reading (report-layer edges seen: ${JSON.stringify(injectedReport.edges.filter((edge) => edge.reportLayer).map((edge) => edge.spec))}) — a predicate that cannot name the old edge is prose, not a check`);
  }
  const injectedUnreadable = readEdges(mutateCopy("snapshot.ts", (source) => `import { nope } from "../carrier-typos.ts";\n${source}`));
  const unresolvableNamed = injectedUnreadable.unreadable.filter((edge) => edge === "snapshot.ts→../carrier-typos.ts");
  if (unresolvableNamed.length !== 1) {
    problems.push(`the injected unresolvable specifier ../carrier-typos.ts was NOT read as unreadable (unreadable seen: ${JSON.stringify(injectedUnreadable.unreadable)}) — 「读不懂」would then aggregate to green (硬规则 3b)`);
  }
  const strippedCarrier = readEdges(
    mutateCopy("snapshot.ts", (source) =>
      source.replace(
        /^import\s+type\s+\{[^}]*\}\s+from\s+"\.\.\/carrier-types\.ts";\s*$/m,
        "type AuthorityCarrier = Record<string, unknown>;\ntype CarrierTaskFields = Record<string, unknown>;\n",
      ),
    ),
  );
  const carrierStillReused = strippedCarrier.edges.filter((edge) => edge.file === "snapshot.ts" && edge.exists && edge.resolvedPath === CARRIER_SHAPE_REAL);
  if (carrierStillReused.length !== 0) {
    problems.push(`the carrier-shape control did not actually replace the ${JSON.stringify("../carrier-types.ts")} import (still present: ${JSON.stringify(carrierStillReused.map((edge) => edge.spec))}) — a control that changes nothing proves nothing`);
  } else if (carrierShapeProblem(strippedCarrier.edges) === null) {
    problems.push('the carrier-shape reading stayed SATISFIED after the "../carrier-types.ts" import was replaced by a locally declared shape — the positive arm has no teeth');
  }

  if (problems.length > 0) {
    fail("ANTIROLLBACK", "LEGACY-OR-DIRECTION-BROKEN", problems.join("; "));
  } else {
    const readings = {
      domainModules: files,
      importEdges: importsSeen.length,
      imports: importsSeen,
      reportLayerDir: "packages/quay/src/report",
      reportLayerEdges: reportEdges.length,
      reportLayerEdgeSpecs: reportEdges.map((edge) => `${edge.file}→${edge.spec}`),
      carrierShapeSource: carrierEdge === null ? null : carrierEdge.resolvedRel,
      carrierShapeImport: carrierEdge === null ? null : carrierEdge.clause,
      pathNotSubstring: planEdge === undefined ? null : { spec: planEdge.spec, resolved: planEdge.resolvedRel, reportLayer: planEdge.reportLayer },
      controls: {
        injectedOldReportEdgeNamed: injectedReportNamed.length === 1,
        unresolvableSpecifierReadAsUnreadable: unresolvableNamed.length === 1,
        localCarrierShapeNamedRed: carrierShapeProblem(strippedCarrier.edges) !== null,
      },
      legacySnapshotId: legacy.snapshotId,
    };
    pass(
      "ANTIROLLBACK",
      `legacy claims default/schema/snapshot/latest unchanged (snapshot ${String(legacy.snapshotId).slice(0, 12)}… replays); ${files.length} domain module(s), ${importsSeen.length} import edge(s) read positionally; reading ① edges into packages/quay/src/report/ = ${reportEdges.length} (resolved by path, not by "/report/" text: ../report-plan.ts → packages/quay/src/semantic/report-plan.ts is NOT a report-layer edge); reading ② carrier SHAPE source = packages/quay/src/semantic/carrier-types.ts (snapshot.ts takes ${carrierEdge === null ? "no clause" : JSON.stringify(carrierEdge.clause)}); injected controls named: ${OLD_REPORT_EDGE} → report edge, ../carrier-typos.ts → unreadable, local carrier shape → red`,
      readings,
    );
  }
}

// ── aggregate ──────────────────────────────────────────────────────────────────────────────
function output() {
  cleanup();
  const failed = arms.filter((arm) => arm.state === "fail");
  const notEvaluatedArms = arms.filter((arm) => arm.state === "not-evaluated");
  const exitCode = failed.length > 0 ? 1 : notEvaluatedArms.length > 0 ? 3 : 0;
  if (WANT_JSON) {
    process.stdout.write(
      JSON.stringify(
        {
          command: "domain-history-snapshot --check",
          snapshotSchema: snapshotModule?.DOMAIN_HISTORY_SNAPSHOT_SCHEMA ?? null,
          contractVersion: contractModule?.DOMAIN_HISTORY_CONTRACT_VERSION ?? null,
          evaluated: failed.length === 0 && notEvaluatedArms.length === 0,
          artifacts: produced ? Object.fromEntries(Object.entries(produced.files).map(([key, file]) => [key, path.basename(file)])) : null,
          snapshotId: produced?.snapshot?.snapshotId ?? null,
          manifestHash: produced?.snapshot?.manifestHash ?? null,
          planFingerprint: produced?.fingerprint ?? null,
          arms,
          summary: { pass: arms.filter((arm) => arm.state === "pass").length, fail: failed.length, notEvaluated: notEvaluatedArms.length },
          exitCode,
        },
        null,
        2,
      ) + "\n",
    );
    process.exit(exitCode);
  }
  for (const arm of arms) {
    const label = arm.state === "pass" ? "PASS" : arm.state === "fail" ? "FAIL" : "NOT-EVALUATED";
    process.stdout.write(`${label.padEnd(13)} ${arm.arm.padEnd(13)} ${arm.detail}\n`);
  }
  if (produced) {
    process.stdout.write(`\nsnapshot ${produced.snapshot.snapshotId}\nmanifest ${produced.snapshot.manifestHash}\nplan     ${produced.fingerprint}\n`);
  }
  process.stdout.write(
    `\ndomain-history snapshot: ${arms.filter((arm) => arm.state === "pass").length} pass · ${failed.length} fail · ${notEvaluatedArms.length} not-evaluated (exit ${exitCode})\n`,
  );
  process.exit(exitCode);
}

output();
