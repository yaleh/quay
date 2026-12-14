// fan-in/ff-merge.ts — the fan-in 持锁段 (merge-lock-guarded ff) as an importable TS module.
// (tasks/gap-execution-loop-productization-p2-p4 AC1; SPEC-execution-loop-productization-2026-08-28 §3.1)
//
// This is the TS-ification of the retired bash `plugin/scripts/fan-in-ff-merge.sh` — the human's
// 2026-08-28 verbatim ruling: "fan-in-ff-merge.sh 应该改为 .ts 模块被 import". The business the bash
// carried (merge-lock / clean-tree / escalation / ff / suite-certificate gate) now lives HERE in
// packages/quay, imported by BOTH `quay task fan-in` (cli/task-fan-in.ts) and the worker-driver
// (plugin/scripts/worker-driver.ts). No shell-out to a bash ff-merge script remains.
//
// The lock/clean-tree/escalation/ff behavior is a behavior-faithful port of the retired bash script so
// the fan-in protocol contracts (fan-in-ff-protocol-check.ts, direct-to-develop-bypass-check.ts,
// slot-refill.ts's escalation reader) keep reading the SAME carriers with the SAME shapes:
//   - .quay/fan-in-merge-lock-events.jsonl  (acquire/release, release carries landedSha)
//   - .quay/fan-in-retries.jsonl            (attempt counting, per-runId scope)
//   - .quay/fan-in-ff-escalations.jsonl     (ff-escalation / ff-escalation-resolved)
//   - <git-common-dir>/fan-in-merge.lock    (the merge lock — SEPARATE from the suite lock, AC4)
//
// DUAL-MODE (gap-fan-in-ff-ref-update-detach-develop): the ff degenerates to a PURE REF UPDATE
// (`git push .`) when the merge target is detached from the main checkout; otherwise it stays
// `git merge --ff-only` (which operates on the current branch ⇒ a clean tree is still required).
//
// L1 token gate (gap-fan-in-ff-merge-token-gate-fail-closed, carried into P2 AC1): the ff ENTRY
// requires a driver-injected one-time token (`token`). A direct call without it is fail-closed with a
// DISTINGUISHABLE refusal (⛔ never conflated with the retry exit 1 or the environment exit 2 — hard
// rule 3b). `--acquire-workflow-lock` is abolished (ADR-034); this gate is its mechanical successor.

import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { resolvePluginRoot } from "../core/plugin-root.ts";
import { git as runGit } from "../core/git-runner.ts";
import { loadConfig, activeProvider } from "../config.ts";
import {
  classifyRuntimeArtifactDirty,
  isRuntimeArtifactPath,
  loadRuntimeArtifactPatterns,
  runtimeArtifactManifestPath,
} from "../runtime-artifacts.ts";
import {
  candidateLedgerPath,
  checkCandidateCas,
  findValidatedCandidate,
  markCandidateInvalidated,
  readCandidateLedger,
  recordCandidateLanded,
  recordValidatedCandidate,
} from "./validated-candidate.ts";

// Re-exported for the ff's own tests (and any consumer that already imports them from this module).
export {
  classifyRuntimeArtifactDirty,
  isRuntimeArtifactPath,
  loadRuntimeArtifactPatterns,
  runtimeArtifactManifestPath,
  runtimeArtifactPatternRe,
  runtimeArtifactAreaPattern,
} from "../runtime-artifacts.ts";
export type { RuntimeArtifactDirty } from "../runtime-artifacts.ts";

// ── types ────────────────────────────────────────────────────────────────────────────────────────────

export interface FfMergeArgs {
  /** task id (the task branch `task/<id>` being ff'd). */
  task: string;
  /** repo root (the main checkout the merge target lives in). Default: process.cwd(). */
  root?: string;
  /** the branch the task fast-forwards into. Default `develop`. */
  mergeTarget?: string;
  /** the SOURCE the merge target fast-forwards TO — a ref (`refs/heads/…` / short name) or a raw commit
   *  SHA. Absent ⇒ `refs/heads/task/<task>`, the task branch (the existing path, byte-for-byte
   *  unchanged). Present ⇒ that source is what `develop` (the merge target) fast-forwards to; the
   *  existence / ancestry / post-check all apply to IT (gap-goal-branch-ff-merge-source-param; SPEC-goal-
   *  branch-2026-10-03 §4.7, 裁定⑲). A goal merge passes the `--no-ff` MERGE COMMIT built in the temp
   *  worktree — `develop` still only fast-forwards, its source is a commit rather than a task tip. */
  sourceRef?: string | null;
  runId?: string | null;
  /** per-dispatch attempt key (gap-ff-retry-counter-runid-no-longer-per-dispatch): the retry counter's
   *  grouping key. `runId` became a driver-process-lifetime id (`wk-prod-<epoch>`, constant across
   *  dispatches), so the per-runId counter (gap-fan-in-ff-retry-counter-scope) now accumulates across
   *  dispatches. The caller passes a per-dispatch identity here (the mechanical fan-in passes its
   *  per-suite runId `mfi-<task>-<epoch>-<rand>`). Absent ⇒ falls back to `runId` (direct CLI /
   *  semantic-fallback calls that predate the key). */
  attemptKey?: string | null;
  agentId?: string | null;
  /** L1 token gate: the driver-injected one-time token. Absent ⇒ fail-closed (exit 2). */
  token?: string | null;
  /** fallback authoritative suite state (full-suite-state.json): when the capture is missing/unreadable,
   *  the cert gate reads this mirror (state=green ∧ taskId matches ∧ commit 40-hex) — gap-write-suite-capture-non-blocking AC2. */
  suiteState?: string;
  /** the task's suite certificate (suite_exit=0 ∧ suite_head is an ancestor of the ff tip). */
  suiteCapture?: string;
  lockEvents?: string;
  retryRecord?: string;
  escalations?: string;
  lockWaitSecs?: number;
  worktree?: string;
  /** test seam — the plugin/scripts dir (self-bootstrapping default is the SPEC §6b resolver). */
  scriptsDir?: string;
  /** gap-fan-in-cert-flip-commit-identity-inert: the certificate gate's `flip-done` IDENTITY
   *  short-circuit. Default true. `false` is the injection seam that turns it OFF, so a
   *  negative-control case can prove the identity verdict is READ rather than echoed (hard rule 4
   *  推论三: a criterion satisfiable only by a fixture is not a measurement). */
  flipIdentityShortCircuit?: boolean;
  /** P1-4 (2026-12-14 fan-in failure storm): the inert-base-advance recovery. Default true. When the
   *  merge target advanced over the verified base with INERT paths only (the delta classifier says so),
   *  re-merge that advance into the candidate inside the lock and land the result instead of refusing
   *  with code 4. `false` is the injection seam that turns it OFF, so a negative control can prove the
   *  refusal is still reachable for a code advance / an unjudgeable classifier. */
  inertBaseAdvanceRecovery?: boolean;
  /** tasks/gap-fanin-validated-candidate-outside-global-lock: the candidate whose pre-landing checks
   *  ran OUTSIDE the global fan-in lock. Present ⇒ this call is a LOCK-INSIDE COMPARE-AND-SWAP, and
   *  the whole shape of the ff changes:
   *    · the ff source is FORCED to `candidateSha` (the exact verified object, ⛔ not the mutable
   *      branch tip) and `sourceRef` must agree if also given;
   *    · inside the merge lock, the target's tip must still equal `baseSha` — otherwise the candidate
   *      is STALE: refuse with code 4, append `candidate-invalidated`, land nothing;
   *    · the ledger must carry the matching `validated-candidate` record — otherwise the entry is
   *      refused (a candidate no gate recorded must never land);
   *    · the inert-delta in-lock re-merge/retry is NOT taken (it would fast-forward a tree the suite
   *      never saw, reusing old verification — the AC2 prohibition);
   *    · push mode adds `--force-with-lease=<target>:<baseSha>`, making the ref update a real CAS. */
  validatedCandidate?: { baseSha: string; candidateSha: string } | null;
  /** test seam: the validated-candidate ledger path (default <root>/.quay/fan-in-validated-candidates.jsonl). */
  candidateLedger?: string;
  now?: () => Date;
}

export interface FfMergeResult {
  /** 0 = ff landed; 1 = develop advanced (retry, attempts 1-2); 2 = usage/env/token; 3 = anti-livelock;
   *  4 = STALE VALIDATED CANDIDATE (the merge target moved past the verified base — the candidate is
   *  invalidated and must be REBUILT from the new tip and re-verified; ⛔ this is not the ff-race
   *  retry of code 1, which may re-merge and reuse the existing suite certificate). */
  code: 0 | 1 | 2 | 3 | 4;
  stdout: string;
  stderr: string;
  /** the landed merge-target tip on a successful ff; null otherwise. */
  landedSha: string | null;
}

// ── spawn helpers ────────────────────────────────────────────────────────────────────────────────────

interface ShResult {
  status: number;
  stdout: string;
  stderr: string;
}

function sh(argv: string[], cwd?: string): ShResult {
  const r = spawnSync(argv[0], argv.slice(1), { encoding: "utf8", cwd });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** The INVOCATION is ../core/git-runner.ts's (semantic-dedup-scan finding
 *  `git-wrapper-eight-contracts`, runId `semantic-dedup-scan-1796827307783`). ⛔ `sh()` stays: it is
 *  also the spawn path for NON-git commands (the classifier, the reaper). Every call site here only
 *  compares `status` against 0, so the runner's never-ran `-1` needs no re-folding. */
function git(root: string, ...args: string[]): ShResult {
  return runGit(root, args);
}

function iso(now: Date): string {
  return now.toISOString().replace(/\.\d{3}Z$/, "Z");
}
function epoch(now: Date): number {
  return Math.floor(now.getTime() / 1000);
}

// ── the ff FAILURE REASON (what the retry ledger's `error` field actually records) ───────────────────
// gap-cross-project-dogfood-claudecodeui-c1-ccx5t6: the ledger recorded `(stdout+stderr).split("\n")[0]`,
// and git's FIRST line is not the reason — it is a banner or a hint. `git push .` (push mode, the
// production mode: the main checkout sits on `author`, not on `develop`) opens with the transport
// banner `To .` and only THEN states the rejection (`! [rejected] … (non-fast-forward)`), so 145 of
// this repo's 345 retry records carried the literal error "To ." with the reason nowhere in the
// ledger. `git merge --ff-only` (merge mode) opens with a `hint:` (advice, not a verdict) and states
// the cause last (`fatal: Not possible to fast-forward, aborting.`). Both are reproducible from this
// repo's own ledger and from a two-commit scratch repo.
// ⇒ Drop the push banner, then prefer the line git uses to STATE the verdict over a hint. PURE (no
// git call) so the two modes' real outputs can drive it as fixtures — and so the negative control can
// feed the OLD banner-first shape and watch the reason disappear (硬规则 4 推论三).
export function extractFfErrorReason(stdout: string, stderr: string): string {
  const lines = `${stdout}${stderr}`.split("\n").map((l) => l.trim()).filter(Boolean);
  // `To <dest>` is push's transport banner (`To .` for a local push); it carries no verdict. If EVERY
  // line were a banner (structurally impossible on a failure, but fail-soft) keep the raw lines rather
  // than return "" — an empty reason reads as "develop advanced", a different claim.
  const substantive = lines.filter((l) => !/^To\s+\S+$/.test(l));
  const pool = substantive.length > 0 ? substantive : lines;
  return pool.find((l) => /^!\s*\[rejected\]/.test(l) || /^(error|fatal):/.test(l)) ?? pool[0] ?? "";
}

// ── the ff SOURCE (the ref run before this task was fixed to `refs/heads/task/<task>`) ───────────────
// gap-goal-branch-ff-merge-source-param: the source the merge target fast-forwards to is the
// `--source-ref` override (a ref or a raw SHA), else the task branch `refs/heads/task/<task>`. SINGLE
// source for every site that used to hard-code `refs/heads/task/${task}` (硬规则 5b — one rule, four
// call sites: the cert-gate tip, the pre-flight existence check, the ff refspec/arg, the post-check).
// `sourceRefOf` is exported so its unit test (`packages/quay/test/ff-merge.test.mjs`) asserts on THE
// resolver the call sites use, ⛔ never a second copy of the default/override rule (硬规则 5b) — the
// same reason `siblingScriptArgv` / `siblingScriptCandidates` are exported.
export function sourceRefOf(args: FfMergeArgs): string {
  // validated-candidate mode (gap-fanin-validated-candidate-outside-global-lock): the ff source is the
  // EXACT commit the pre-landing checks ran against — never a branch name, which can move after the
  // checks (a branch tip read at ff time is a DIFFERENT object from the verified one).
  const vc = args.validatedCandidate;
  if (vc && typeof vc.candidateSha === "string" && vc.candidateSha.length > 0) return vc.candidateSha;
  const override = args.sourceRef?.trim();
  return override ? override : `refs/heads/task/${args.task}`;
}

// ── git-common-dir / ff-mode ──────────────────────────────────────────────────────────────────────────

function gitCommonDir(root: string): string {
  const r = git(root, "rev-parse", "--git-common-dir");
  const common = r.status === 0 ? r.stdout.trim() : ".git";
  return path.isAbsolute(common) ? common : path.resolve(root, common);
}

// ── L1 token gate ─────────────────────────────────────────────────────────────────────────────────────
// gap-fan-in-ff-merge-token-gate-fail-closed: block a non-mechanical direct ff. The worker-driver
// injects a per-fan-in random token; the ff ENTRY refuses a call without one. The refusal is
// DISTINGUISHABLE (its own message + exit 2) — ⛔ never the retry exit 1, never the bare env exit 2.

function tokenGate(args: FfMergeArgs): FfMergeResult | null {
  if (args.token) return null;
  return {
    code: 2,
    stdout: "",
    stderr:
      "fan-in-ff-merge: missing fan-in token — a mechanical ff must carry a driver-injected token " +
      "(L1 token 闸, gap-fan-in-ff-merge-token-gate-fail-closed). Direct/untokenized ff is refused. " +
      "Initiate the fan-in via `quay task fan-in` (worker-driver injects the token), not a raw ff.",
    landedSha: null,
  };
}

// ── AC78 agent-id self-validation (fail-closed against top-level session ids) ────────────────────────

function agentIdGate(args: FfMergeArgs, root: string): FfMergeResult | null {
  const agentId = args.agentId;
  const home = process.env.HOME;
  if (!agentId || !home) return null;
  const projDir = path.join(home, ".claude", "projects", root.split(path.sep).join("-"));
  if (!fs.existsSync(projDir)) return null;
  // A TOP-LEVEL session id resolves to <proj>/<id>.jsonl or <proj>/<id>/ — the old main-thread-executor
  // form (AC67/AC72/AC73). A real subagent uuid (subagents/agent-<id>.jsonl) has no top-level file.
  let topLevel = false;
  for (const e of fs.readdirSync(projDir)) {
    if (!e.startsWith(agentId)) continue;
    const st = fs.statSync(path.join(projDir, e));
    if (e.endsWith(".jsonl") || st.isDirectory()) { topLevel = true; break; }
  }
  if (!topLevel) return null;
  return {
    code: 2,
    stdout: "",
    stderr:
      `fan-in-ff-merge: --agent-id '${agentId}' resolves to a TOP-LEVEL session id (${projDir}/${agentId}*.jsonl exists) — ` +
      "a fan-in must be executed by a subagent, not the main session; a top-level session id is the old " +
      "main-thread-executor form (AC78 判据2(c))",
    landedSha: null,
  };
}

// ── the runtime-artifact manifest (clean-tree whitelist's SINGLE SOURCE) ─────────────────────────────
// tasks/gap-quay-init-gitignore-misses-quay-runtime-artifacts-outside-dot-quay. The manifest reader and
// the ONE path matcher live in Core (`../runtime-artifacts.ts`) because the `--runtime-dirty` judge this
// section calls (touches-orthogonality-check.ts's checkBenignRuntimeDirty) needs the SAME rules — a
// second copy here would be the very drift this task closed (硬规则 5b: the `.quay/`-only rule existed
// twice, once per judge, and only one of them was reachable from the other). Re-exported below so the
// ff module stays the single import surface for its own tests.
//
// `patterns === null` ⇒ the manifest is unreadable/absent ⇒ the whitelist keeps its HISTORICAL extent
// (`.quay/`-only) and nothing may be attributed to quay (硬规则 3b: a check that cannot read its input
// must not answer like one that could).

// ── clean-tree handling (merge mode only) ────────────────────────────────────────────────────────────
// ported from the bash: auto-converge (status-only promotion flip) + benign runtime dirty (untracked
// .quay/ outside the task's ## Touches) pass-through, then the real clean-tree refusal.

// Exported (not module-private) so a direct-import test can exercise the benign-runtime-dirty
// pass-through on a real temp git tree without running the whole ff — most importantly that an
// orphaned frontmatter-store lock (`goals/<id>.lock`, a quay runtime artifact per the manifest)
// does NOT block the ff (tasks/gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-
// orphans-goal-locks AC4).
export function cleanTreeCheck(args: FfMergeArgs, root: string): { ok: boolean; stderrLines: string[] } {
  const stderrLines: string[] = [];
  // ⚠️ `-c core.quotepath=false` — `status --porcelain` C-quotes non-ASCII pathnames exactly like
  // `diff --name-only` does, and the three predicates below (`^tasks/[^/]+\.md$` converge, `^\.quay($|/)`
  // benign, `isRuntimeArtifactPath` manifest) all test the parsed path. A quoted name is not a path, so a
  // non-ASCII dirty file would misjudge to "working tree not clean" (fail-closed, but the WRONG refusal —
  // a legitimately benign `.quay/` runtime file would block the ff). REACHABILITY READING (hard rule 12):
  // 0 non-ASCII files under tasks/ or .quay/ today ⇒ LATENT here, unlike the two `--name-only` sites above
  // where goals/ carries 91 non-ASCII paths and the failure is live. Fixed anyway — same class, same file,
  // and verified byte-identical output for ASCII-only trees.
  let porcelain = git(root, "-c", "core.quotepath=false", "status", "--porcelain").stdout;
  // The runtime-artifact manifest (may be null = unreadable ⇒ whitelist stays .quay/-only).
  const rtPatterns = loadRuntimeArtifactPatterns(scriptsDirOf(args));
  const rtManifestPath = runtimeArtifactManifestPath(scriptsDirOf(args));
  const rtManifestLabel = rtManifestPath ?? "(runtime-artifact manifest not resolvable)";

  // auto-converge (gap-fan-in-clean-tree-auto-converge-promotion-status): porcelain ALL ` M tasks/*.md`
  // ∧ per-file diff hits ONLY the `status:` line ⇒ stage+commit (pathspec-limited), then re-read.
  if (porcelain.trim() !== "") {
    let convergeOk = true;
    const paths: string[] = [];
    for (const line of porcelain.split("\n")) {
      if (!line) continue;
      const pstatus = line.slice(0, 2);
      const ppath = line.slice(3);
      if (pstatus !== " M" && pstatus !== "M " && pstatus !== "MM") { convergeOk = false; break; }
      if (!/^tasks\/[^/]+\.md$/.test(ppath)) { convergeOk = false; break; }
      paths.push(ppath);
    }
    if (convergeOk && paths.length > 0) {
      for (const p of paths) {
        const d = git(root, "diff", "HEAD", "--", p);
        const lines = d.stdout.split("\n").filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l));
        if (lines.length === 0 || !lines.every((l) => /^[+-]status:/.test(l))) { convergeOk = false; break; }
      }
    }
    if (convergeOk && paths.length > 0) {
      if (
        git(root, "add", "--", ...paths).status === 0 &&
        git(root, "commit", "--no-verify", "-q", "-m", "tasks: promotion-driver 翻转（fan-in 自动收敛）", "--", ...paths).status === 0
      ) {
        stderrLines.push(`fan-in-ff-merge: converged a status-only dirty tree (promotion-driver flip) — committed ${paths.join(" ")}`);
      }
    }
    porcelain = git(root, "-c", "core.quotepath=false", "status", "--porcelain").stdout;
  }

  // benign runtime dirty (gap-fan-in-ff-merge-benign-runtime-dirty-no-fast-path): porcelain ALL
  // `?? .quay/…` ∨ `?? <a pattern of the runtime-artifact manifest>` ∧ none in the task's ## Touches
  // ⇒ pass through (NOT committed, NOT gitignored). The manifest half is what keeps a consumer project
  // whose `.gitignore` predates the manifest (or was never re-inited) from refusing every ff on files
  // quay itself wrote — `tasks/.quay-parse-cache.json`, `milestones/fast-mode-telemetry/*.json`, …
  if (porcelain.trim() !== "") {
    let benignOk = true;
    const benignPaths: string[] = [];
    for (const line of porcelain.split("\n")) {
      if (!line) continue;
      const pstatus = line.slice(0, 2);
      const ppath = line.slice(3);
      if (pstatus !== "??") { benignOk = false; break; }
      const underDotQuay = /^\.quay($|\/)/.test(ppath);
      if (!underDotQuay && !(rtPatterns !== null && isRuntimeArtifactPath(ppath, rtPatterns))) { benignOk = false; break; }
      benignPaths.push(ppath);
    }
    if (benignOk && benignPaths.length > 0) {
      const scriptsDir = scriptsDirOf(args) ?? "";
      const touchesArgv = siblingScriptArgv(scriptsDir, SIBLING_SCRIPTS.touchesOrthogonality);
      // unresolvable ⇒ benignOk stays false (fail-closed to "working tree not clean") — the honest
      // reading: the judge could not run, so the tree is not certified benign.
      const verdict = touchesArgv
        ? sh([...touchesArgv, "--runtime-dirty", "--task", args.task, "--root", root, ...benignPaths])
        : null;
      if (!verdict || verdict.status !== 0 || !verdict.stdout.trim().startsWith("BENIGN")) benignOk = false;
      else {
        const quayWritten = rtPatterns === null ? [] : benignPaths.filter((p) => isRuntimeArtifactPath(p, rtPatterns));
        stderrLines.push(
          `fan-in-ff-merge: passed through a benign runtime-dirty tree (untracked .quay/ runtime files outside the task's ## Touches) — ${benignPaths.join(" ")}` +
            (quayWritten.length > 0
              ? ` [quay's own runtime artifacts per ${rtManifestLabel}: ${quayWritten.join(" ")}]`
              : ""),
        );
        porcelain = "";
      }
    }
  }

  if (porcelain.trim() !== "") {
    stderrLines.push(`fan-in-ff-merge: working tree not clean in ${root} — the merge-mode ff must run on a clean checkout (found uncommitted changes):`);
    for (const line of porcelain.split("\n")) {
      if (line) stderrLines.push(`fan-in-ff-merge:   ${line}`);
    }
    // Quay-authorship attribution (tasks/gap-quay-init-gitignore-misses-quay-runtime-artifacts-outside-
    // dot-quay, Plan item 4): a dirty path that IS a quay runtime artifact — or lies in a directory quay
    // writes runtime state under — is NOT this task's change, and the bare "working tree not clean"
    // reason sends the reader hunting through their own diff instead. Name the author and the
    // disposition. (The task's own dirty paths are unaffected — this ADDS lines, it never suppresses
    // the refusal.)
    const dirtyPaths = porcelain.split("\n").filter(Boolean).map((l) => l.slice(3));
    const hits = classifyRuntimeArtifactDirty(dirtyPaths, rtPatterns);
    if (hits.length > 0) {
      stderrLines.push(
        `fan-in-ff-merge: ${hits.length} of the path(s) above ${hits.length === 1 ? "is" : "are"} written by QUAY ITSELF, not by this task (the CLI / loop / drivers write runtime state) — manifest: ${rtManifestLabel}`,
      );
      for (const h of hits) {
        stderrLines.push(
          h.pattern
            ? `fan-in-ff-merge:   QUAY RUNTIME ARTIFACT: ${h.path} (matches "${h.pattern}" in the manifest)`
            : `fan-in-ff-merge:   QUAY RUNTIME ARTIFACT AREA: ${h.path} — quay writes runtime state under this directory ("${h.area}"); if this residue came from a quay loop, it is quay's, not this task's`,
        );
      }
      stderrLines.push(
        `fan-in-ff-merge: disposition — quay-init writes these patterns into a NEW project's .gitignore; for an EXISTING project add the manifest's patterns to .gitignore (or re-run quay-init), or move the residue out of the repository. ⛔ A task-side cause is the wrong place to look for these paths.`,
      );
    }
    return { ok: false, stderrLines };
  }
  return { ok: true, stderrLines };
}

// ── kernel-sibling resolution (dev tree .ts / shipped dist bundle) ───────────────────────────────────
// gap-ff-merge-suite-cert-classifier-unshipped-and-misreported: this file spawned its sibling scripts
// as `path.join(scriptsDir, "<name>.ts")` + `--experimental-strip-types`. That resolves in a DEV TREE
// only. The npm-pack artifact DELETES the raw plugin `.ts` (the shipped form of a TS module is its
// bundle `dist/<name>.js`, gap-shipped-ts-files-are-not-bundled), so in ANY install layout the spawn
// died with `Cannot find module` — and `scriptsDir` IS a shipped-layout dir in production
// (worker-driver passes `resolveKernelScriptsDir()` = the dir of the bundled kernel, `…/scripts/dist`).
// Resolve BOTH forms, exactly as the kernel does (`driver-runtime.ts:resolveKernelSibling`) and Core
// does (`plugin-root.ts:resolvePluginScriptExec`) — never a bare `.ts` join.

/** The absolute paths `siblingScriptArgv` tries, IN ORDER — the raw `.ts` (dev tree) then the shipped
 *  bundle `dist/<name>.js`. ⛔ SINGLE SOURCE for "what was tried": `siblingScriptArgv` consumes this,
 *  so a probe's "tried …" detail and the resolver itself can never disagree about it (hard rule 5b —
 *  the two would otherwise be siblings of the same class, in the same file, drifted apart). */
export function siblingScriptCandidates(scriptsDir: string, name: string): string[] {
  const raw = path.join(scriptsDir, name);
  // A non-`.ts` name has no bundle form (the shipped bundle is the `.ts`'s dist twin).
  if (!name.endsWith(".ts")) return [raw];
  const bundledDir = path.basename(scriptsDir) === "dist" ? scriptsDir : path.join(scriptsDir, "dist");
  return [raw, path.join(bundledDir, name.replace(/\.ts$/, ".js"))];
}

/** Resolve a sibling orchestration script under `scriptsDir` to its RUNNABLE argv prefix — the raw
 *  `.ts` (dev tree, run with `--experimental-strip-types`) or the shipped bundle `dist/<name>.js`
 *  (plain ESM, no flag). `scriptsDir` may ITSELF be the dist dir (shipped kernel). null ⇒ neither
 *  form exists ⇒ the caller must report NOT-EVALUATED, ⛔ never a verdict (hard rule 3b).
 *
 *  Exported (and `siblingScriptCandidates` with it) so the packaging-layout test
 *  (`plugin/test/installed-layout-sibling-resolvability.test.mjs`) asserts on THE resolver the call
 *  sites use, ⛔ never on a second copy of the candidate rule (硬规则 5b). */
export function siblingScriptArgv(scriptsDir: string, name: string): string[] | null {
  for (const p of siblingScriptCandidates(scriptsDir, name)) {
    if (!fs.existsSync(p)) continue;
    return ["node", ...(p.endsWith(".ts") ? ["--experimental-strip-types"] : []), p];
  }
  return null;
}

// ── the sibling-resolution MANIFEST: call site → plugin script name ─────────────────────────────────
// gap-fan-in-installed-layout-sibling-script-resolvability-test-and-reaper-bundling. Every plugin
// script this file spawns as a SIBLING is named HERE, once. Three consumers read this one table, and
// they are exactly the three that used to drift apart (硬规则 5b — a defect that is one class
// appearing in several places must be fixed at the class, not at the instance it was reported on):
//
//   ① the call sites below (they resolve `SIBLING_SCRIPTS.<role>`, ⛔ never a second literal);
//   ② `packages/quay/scripts/build-plugin-dist.mjs` (`scanCoreSiblingManifest`): the SHIPPED bundle
//      entry set is DERIVED from these VALUES. A Core-source sibling spawn the packager does not
//      know about ships no `dist/<name>.js`, and the artifact DELETES the raw plugin `.ts` — so in
//      ANY install layout the spawn resolves to neither form (measured pre-fix on the real
//      `package.sh` artifact: `worktree-process-reaper.ts` NOT-RESOLVABLE, the other two
//      RESOLVABLE(dist)). That is the shape of
//      gap-ff-merge-suite-cert-classifier-unshipped-and-misreported, which fixed the classifier's
//      two call sites and left this one — the sibling instance of the same class;
//   ③ `plugin/test/installed-layout-sibling-resolvability.test.mjs`: pins that the number of
//      `siblingScriptArgv` CALL SITES in this file EQUALS the number of rows here, so a new call
//      site that is not registered (and therefore not bundled) turns the test red.
//
// ⛔ ONE ROW PER CALL SITE, not per distinct script: a script resolved from two different places has
// two rows, which is what makes the "call sites == rows" relation exact (and what makes a new call
// site — even one reusing an already-registered name — require an explicit act). The packaging
// consumer only cares about the VALUES, so duplicate values are harmless there.
export const SIBLING_SCRIPTS = {
  /** the benign-runtime-dirty verdict (`touches-orthogonality-check.ts --runtime-dirty`) */
  touchesOrthogonality: "touches-orthogonality-check.ts",
  /** the cert gate's delta classifier (`select-static-checks-for-touches.ts --classify-delta`) */
  deltaClassifier: "select-static-checks-for-touches.ts",
  /** the startup / pre-suite instrument probe's classifier half */
  classifierProbe: "select-static-checks-for-touches.ts",
  /** the startup / pre-suite instrument probe's reaper half */
  reaperProbe: "worktree-process-reaper.ts",
  /** the blocked-path reaper run (best-effort cleanup after a refused certificate) */
  reaperRun: "worktree-process-reaper.ts",
} as const;

/** Prepend `--no-warnings` to a sibling argv prefix (⛔ it is a NODE flag — it must precede the script
 *  path, never be appended after it). null passes through. */
function withNodeNoWarnings(argv: string[] | null): string[] | null {
  return argv ? [argv[0], "--no-warnings", ...argv.slice(1)] : null;
}

// ── flip-done identity short-circuit (gap-fan-in-cert-flip-commit-identity-inert) ────────────────────
// A fan-in run's OWN `flip-done` appends ONE commit to the task branch AFTER the suite finished (the
// promotion-driver flipping `status:` in `tasks/<id>.md`). That commit's delta is inert BY
// CONSTRUCTION — a checker reads code, and a status field is not code — but it still makes `tip`
// outrun `suite_head`, so the certificate gate below had to ask the DELTA CLASSIFIER about it.
//
// In an EXTERNAL project the classifier could not answer: it read `<root>/plugin/scripts/runner-static-
// gate.ts` (its then-only registry path), which a consumer workspace does not carry ⇒ exit 2 ⇒
// `not-evaluated` ⇒ fail-closed refusal ⇒ the ff is refused and the WHOLE FULL SUITE is burned again.
// Measured (quay-fleet, 2026-09-20): 3–6 attempts and 3 full suites per landed task; three tasks were
// retried up to the cap and flipped to needs-human. (Two later changes make a real install evaluate:
// gap-classify-delta-registry-path-layout-aware taught the classifier's LOCATION lookup the packaged
// `<pluginroot>/scripts/…` shape, and gap-fan-in-delta-classify-declared-doc-surfaces taught it to
// ANSWER for a root that carries no registry at all — the declared `loop.doc_surfaces` /
// conservative-default fallback. This short-circuit is STILL kept: it answers from git alone, without
// spawning anything, and needs no project identity beyond the task file's configured location.)
//
// So judge the IDENTITY of the delta FIRST, from the SHAPE OF HISTORY alone — no registry, no
// classifier, no project identity beyond the task file's own configured location:
//   exactly ONE commit in `suite_head..tip` ∧ its sole parent IS `suite_head` ∧ `--name-status`
//   is exactly one line `M <tasks_dir>/<task>.md` (tasks_dir read from the ENABLED provider in
//   `.quay/config.yml`, ⛔ never a hardcoded `tasks/`).
// Any other shape (an extra file, a second commit, an A/R/D status, another task's file, an
// unreadable config) falls through to the classifier — behavior unchanged. The short-circuit only
// ever PROVES inert; it never broadens what counts as inert.

/** The quay-protocol task directory name (`tasks/*.md` ARE the data) — the fallback used when the
 *  enabled provider declares no `tasks_dir`. Derived through `path.join` rather than written as a bare
 *  string literal: `target-identity-literal-check.ts`'s TARGET domain scans this file, and a bare
 *  override-less identity literal is exactly the shape it flags (this value happens to be
 *  protocol-fixed and therefore legal, but deriving it keeps that escape hatch out of play). */
const PROTOCOL_TASKS_DIR = path.join("tasks");

/** `path.relative` output in git's spelling (forward slashes) — diff paths are always `/`-joined. */
function toPosix(p: string): string {
  return p.split(path.sep).join("/");
}

/** The workspace's tasks dir, RELATIVE to `root` (git reports diff paths root-relative). The value
 *  comes from the ENABLED provider's `tasks_dir` in `<root>/.quay/config.yml` — a workspace may point
 *  it anywhere, so a hardcoded `tasks/` would silently never match there. With no readable config (or
 *  no enabled provider declaring `tasks_dir`) it falls back to `<root>/tasks`, the quay-protocol
 *  directory name — the same fallback `malformed-task-check.ts` uses. */
function tasksDirRel(root: string): string {
  try {
    const loaded = loadConfig(root);
    // `undefined` id ⇒ `activeProvider`'s documented v0 default: the first ENABLED provider.
    // (The 2nd argument is required by the signature — `config.ts` is a `.ts` file, so TS checks
    // arity even though the parameter is un-annotated; `serve.ts` passes the same explicit
    // `undefined`.)
    const provider = activeProvider(loaded, undefined) as { tasks_dir?: unknown };
    if (typeof provider.tasks_dir === "string" && provider.tasks_dir.trim() !== "") {
      return toPosix(path.relative(root, path.resolve(loaded.workspaceRoot, provider.tasks_dir)));
    }
  } catch {
    // no .quay/config.yml / no enabled provider / unreadable config — fall through to the default
  }
  // The quay-protocol task directory name (`tasks/*.md` ARE the data). Derived, ⛔ not a bare literal:
  // `target-identity-literal-check.ts` flags per-project identity written as an override-less literal.
  return toPosix(path.relative(root, path.join(root, PROTOCOL_TASKS_DIR)));
}

/** Is `suite_head..tip` EXACTLY this task's own status-flip commit — and nothing else? Reads only git;
 *  ⛔ never the classifier (which is the whole point: it must answer where the classifier cannot). */
function isFlipOnlyDelta(root: string, suiteHead: string, suiteTip: string, task: string): boolean {
  // ① exactly one commit in the range.
  const commits = git(root, "rev-list", `${suiteHead}..${suiteTip}`).stdout.split("\n").map((s) => s.trim()).filter(Boolean);
  if (commits.length !== 1) return false;
  // ② whose SOLE parent IS suite_head. (Not implied by ①: a merge commit whose two parents are both
  //    reachable from suite_head is also "the only commit in the range" while sitting on top of a
  //    merged-in history — that is NOT a flip.)
  const parent = git(root, "rev-parse", "--verify", "--quiet", `${commits[0]}^`).stdout.trim();
  if (parent !== suiteHead) return false;
  // ③ whose name-status is EXACTLY one `M <tasks dir>/<task>.md`.
  //    `-c core.quotepath=false` (hard rule 5b: the sibling of the two sites already fixed in this
  //    file) so a non-ASCII task filename arrives as the REAL path, not a C-quoted string that could
  //    never equal it. `--name-status` prints `R100\told\tnew` for a rename (diff.renames defaults on)
  //    ⇒ 3 fields ⇒ not a flip, as required.
  const ns = git(root, "-c", "core.quotepath=false", "diff", "--name-status", suiteHead, suiteTip).stdout;
  const lines = ns.split("\n").map((s) => s.replace(/\r$/, "")).filter((s) => s !== "");
  if (lines.length !== 1) return false;
  const fields = lines[0].split("\t");
  if (fields.length !== 2 || fields[0] !== "M") return false;
  return fields[1] === path.posix.join(tasksDirRel(root), `${task}.md`);
}

// ── suite certificate gate ───────────────────────────────────────────────────────────────────────────
// (gap-suite-concurrency-ff-gate-and-slot-ssot): the ff gate reads THIS task's capture (suite_exit=0 ∧
// suite_head is an ancestor of the ff tip ∧ the suite_head..tip delta is classified inert). Fail-closed.

/** The classifier's verdict — THREE states, ⛔ not a boolean: `not-evaluated` (classifier missing /
 *  crashed / registry unresolvable) must NEVER share an output word with `non-inert` (a real judgment
 *  that the delta is code a checker reads). Hard rule 3b: a judge that cannot read its input must not
 *  return a value shaped like a verdict — the pre-fix code printed the LITERAL `covered` whenever the
 *  classifier produced no stdout (i.e. whenever it never ran), misreporting "no classifier" as
 *  "judged non-inert / covered by @static-object". */
type DeltaClassification =
  | { kind: "inert" }
  | { kind: "non-inert"; paths: string[] }
  | { kind: "not-evaluated"; detail: string };

/** Run `--classify-delta` for `files` (repo-relative to `root`) and return its three-state verdict.
 *  Exported for the packaging-layout e2e (`plugin/test/installed-layout-sibling-resolvability.test.mjs`),
 *  which asserts this gate REACHES A VERDICT (`kind !== "not-evaluated"`) against a PACKAGED scripts
 *  dir on a third-party project — ⛔ not on a copy of the classifier-invocation rule (硬规则 5b).
 *
 *  ⛔ The classification root is `root` and ONLY `root` — the tree the delta paths are relative to.
 *  This function used to iterate `classifyRootCandidates(root, scriptsDir)` (the plugin root + a set of
 *  `..`-hop guesses) because a root carrying no registry made the classifier exit 2 ⇒ `not-evaluated`.
 *  That fallback was semantically WRONG, not merely redundant: `--root` is also the tree whose
 *  `.quay/config.yml` the classifier reads, so substituting the PLUGIN root asked quay's own checker
 *  registry to judge a FOREIGN project's paths — a question with no meaning, and the reason the project
 *  in the production reading "fixed" its refusals by committing a copy of quay's registry into its own
 *  repo. The classifier now answers for a registry-less root itself (declared `loop.doc_surfaces`, else
 *  the conservative quay-written-surfaces default —
 *  gap-fan-in-delta-classify-declared-doc-surfaces), so `root` alone is both correct and sufficient and
 *  the candidate list is gone. `scriptsDir` is still needed: it locates the classifier ITSELF. */
export function classifyDeltaVerdict(root: string, scriptsDir: string, files: string[]): DeltaClassification {
  const argv = siblingScriptArgv(scriptsDir, SIBLING_SCRIPTS.deltaClassifier);
  if (!argv) {
    return {
      kind: "not-evaluated",
      detail: `classifier not resolvable under ${scriptsDir || "<no scripts dir>"} (neither select-static-checks-for-touches.ts nor dist/select-static-checks-for-touches.js)`,
    };
  }
  const r = sh([...argv, "--classify-delta", "--root", root, ...files]);
  if (r.status !== 0) {
    // non-zero = the classifier did not judge at all (a crash, or a mode that needs the registry).
    // There is nothing to retry: the classifier's own fallback already covers "this root carries no
    // registry", so a non-zero exit here is a real fault and NOT a missing-root condition.
    const first = r.stderr.trim() ? ` (${r.stderr.trim().split("\n")[0]})` : "";
    return { kind: "not-evaluated", detail: `root=${root} exit=${r.status}${first}` };
  }
  const paths = r.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
  return paths.length ? { kind: "non-inert", paths } : { kind: "inert" };
}

function readCaptureField(capture: string, key: string): string {
  if (!fs.existsSync(capture)) return "";
  const raw = fs.readFileSync(capture, "utf8");
  // shell `source` semantics: the LAST assignment wins (a later `suite_exit=1` overrides an earlier
  // `suite_exit=0` in the same file — the retired bash dot-sourced the capture).
  let value = "";
  for (const line of raw.split("\n")) {
    if (line.startsWith(key + "=")) value = line.slice(key.length + 1);
  }
  return value;
}

// fallback (gap-write-suite-capture-non-blocking AC2): the capture write is fail-open, so a missing
// capture must NOT be misread as a failed suite — the ff gate falls back to the authoritative mirror
// full-suite-state.json (mirrorMechanicalFanInSuiteState writes state=green + commit=suite_head +
// taskId). ⛔ no fake full-green: taskId must match ∧ state=green ∧ commit is 40-hex (a full-run green
// with no taskId, or another task's bucket green, must NOT impersonate this task's certificate).
function readGreenMirrorCommit(stateFile: string, taskId: string): string {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile, "utf8")) as { state?: unknown; taskId?: unknown; commit?: unknown };
    if (s && s.state === "green" && s.taskId === taskId && typeof s.commit === "string" && /^[0-9a-f]{40}$/i.test(s.commit)) {
      return s.commit;
    }
  } catch {
    // missing/unreadable/malformed — no fallback cert
  }
  return "";
}

function suiteCertGate(args: FfMergeArgs, root: string): { ok: boolean; reason: string | null; note?: string } {
  const capture = args.suiteCapture ?? `/tmp/fan-in-suite-${args.task}.env`;
  let suiteExit = readCaptureField(capture, "suite_exit");
  let suiteHead = readCaptureField(capture, "suite_head");
  const suiteTip = git(root, "rev-parse", sourceRefOf(args)).stdout.trim();
  const exists = fs.existsSync(capture) ? "yes" : "no";
  if (!fs.existsSync(capture)) {
    const stateFile = args.suiteState ?? path.join(root, ".quay", "full-suite-state.json");
    const mirrorCommit = readGreenMirrorCommit(stateFile, args.task);
    if (mirrorCommit) { suiteExit = "0"; suiteHead = mirrorCommit; }
  }
  if (suiteExit !== "0" || !suiteHead || !suiteTip) {
    return { ok: false, reason: `capture=${capture} exists=${exists} suite_exit=${suiteExit || "<unset>"} suite_head=${suiteHead || "<unset>"} 待 ff tip=${suiteTip || "<unresolvable>"}` };
  }
  if (git(root, "merge-base", "--is-ancestor", suiteHead, suiteTip).status !== 0) {
    return { ok: false, reason: `suite_head=${suiteHead} is NOT an ancestor of 待 ff tip=${suiteTip}` };
  }
  // ⚠️ `-c core.quotepath=false` — same class as the in-lock retry below (hard rule 5b: the sibling was
  // in the SAME file). C-quoted non-ASCII names would reach `classifyDeltaVerdict` as nonexistent paths,
  // fail-closing THIS gate to non-inert ⇒ the suite certificate is refused and the ff never even reaches
  // the lock. Same flag, same reason; raw bytes are what the classifier's registry match expects.
  const delta = git(root, "-c", "core.quotepath=false", "diff", "--name-only", suiteHead, suiteTip).stdout.trim();
  if (delta !== "") {
    // IDENTITY FIRST (gap-fan-in-cert-flip-commit-identity-inert): this run's own `flip-done` commit
    // is inert by construction, and asking the classifier about it is what burned a full suite per
    // attempt in projects whose root carries no registry. Judge the shape of history instead; every
    // other delta keeps the classifier path byte-for-byte.
    if (args.flipIdentityShortCircuit !== false && isFlipOnlyDelta(root, suiteHead, suiteTip, args.task)) {
      return {
        ok: true,
        reason: null,
        note:
          `fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交` +
          `（身份判定：仅 M ${path.posix.join(tasksDirRel(root), `${args.task}.md`)}）⇒ 判惰性，⛔ 未调分类器`,
      };
    }
    const scriptsDir = scriptsDirOf(args) ?? "";
    const verdict = classifyDeltaVerdict(root, scriptsDir, delta.split("\n").filter(Boolean));
    if (verdict.kind === "non-inert") {
      return { ok: false, reason: `suite_head..tip delta classified non-inert (${verdict.paths.join(" ")})` };
    }
    if (verdict.kind === "not-evaluated") {
      // ⛔ NOT `covered`, ⛔ not the non-inert shape: the classifier never judged. Fail-closed (the
      // certificate cannot be granted on an unknown delta) but with a DISTINGUISHABLE reading.
      return { ok: false, reason: `suite_head..tip delta NOT-EVALUATED — ${verdict.detail}; 证书闸按未知 delta fail-closed（⛔ 这不是判决：既非惰性、也非被 @static-object 覆盖）` };
    }
  }
  return { ok: true, reason: null };
}

// ── merge-lock holder (the 持锁段 lock — SEPARATE from the suite lock, AC4) ─────────────────────────
// Ported from the bash `exec {fd}>lock; flock -x -w N; …; flock -u`. Node has no native flock, so a
// non-detached bash holder acquires the lock and blocks on stdin (the SAME ADR-034 holder pattern the
// worker-driver uses for the workflow lock). Closing its stdin releases the flock; a crash closes the
// fd via kernel ⇒ auto-release (the "stale-lock recovery is almost never reached" property, §2).

const MERGE_LOCK_HOLDER = `exec {fd}>"$1" || exit 2
flock -x -w "$2" "$fd" || exit 2
echo acquired
cat >/dev/null
flock -u "$fd" 2>/dev/null || true
exit 0`;

function acquireMergeLockAsync(lockFile: string, lockWaitSecs: number): Promise<{ release: () => void; ok: boolean }> {
  return new Promise((resolve) => {
    const child = spawn("bash", ["-c", MERGE_LOCK_HOLDER, "merge-lock-holder", lockFile, String(lockWaitSecs)], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let settled = false;
    let buf = "";
    const fail = (): void => {
      if (!settled) { settled = true; resolve({ release: () => {}, ok: false }); }
    };
    child.stdout?.on("data", (d: Buffer) => {
      buf += d.toString("utf8");
      if (!settled && buf.includes("acquired")) {
        settled = true;
        resolve({
          ok: true,
          release: () => { try { child.stdin?.end(); } catch { /* already closed */ } },
        });
      }
    });
    child.on("error", fail);
    child.on("close", fail);
  });
}

// ── classify-delta (the computed inert-delta classifier, no hand-written path table) ────────────────

function classifyDelta(args: FfMergeArgs, root: string, files: string[]): string {
  // Same three-state verdict as the certificate gate; this consumer's contract is the string form
  // (`""` = inert ⇒ the in-lock retry may proceed, `__CLASSIFY_FAILED__` = no verdict ⇒ fail-closed
  // to "do not retry"). ⛔ `not-evaluated` must NOT collapse into `""` (that would let an unknown
  // delta take the inert-retry path).
  const v = classifyDeltaVerdict(root, scriptsDirOf(args) ?? "", files);
  return v.kind === "inert" ? "" : v.kind === "non-inert" ? v.paths.join("\n") : "__CLASSIFY_FAILED__";
}

// ── inert base advance: re-merge a BOOKKEEPING advance inside the lock instead of refusing ────────────
//
// THE LIVELOCK THIS CLOSES (2026-12-14). The validated-candidate CAS requires the merge target to be
// byte-identical to the base the suite ran on. In this repo develop receives a driver bookkeeping
// commit (`tasks/*.md`: status flips, "recorded not landed", task_write) about every 3.5 minutes while
// a suite takes 894–968s ⇒ the CAS is stale almost deterministically, and every refusal writes ONE MORE
// bookkeeping commit that invalidates the next attempt (positive feedback). Measured 21:00–24:00: 6/6
// refusals were advances whose whole delta was `tasks/*.md` — the delta classifier judges every one of
// them INERT. The certificate gate ALREADY tolerates an inert delta after `suite_head` (the flip-done
// identity shortcut); this is the same judgment applied to the other side of the same interval.
//
// WHY IT IS SOUND. The suite verified `candidateSha`, whose code tree is byte-identical to the tree
// produced by merging an inert-only advance into it — the advance touches no path any checker reads.
// The recovery therefore lands a tree the suite really did verify, as a NEW commit that keeps the
// advance (⛔ never a history rewrite, ⛔ never a re-verification of unverified code).
// Fail-closed on EVERY unknown: no worktree, dirty tracked state, a merge conflict, or a classifier
// that cannot judge ⇒ return `recovered:false` and the caller keeps the historical code-4 refusal.
type InertRecoveryOutcome =
  | { kind: "recovered"; candidateSha: string; paths: string[]; note: string }
  | { kind: "refused"; refusal: string };

function tryInertBaseAdvanceRecovery(
  args: FfMergeArgs,
  root: string,
  vc: { baseSha: string; candidateSha: string },
  observedTip: string,
  ledger: string,
  runIdJson: string | null,
): InertRecoveryOutcome {
  const worktree = args.worktree;
  if (!worktree) return { kind: "refused", refusal: "no --worktree given (the re-merge needs the candidate tree)" };
  const branch = git(worktree, "branch", "--show-current").stdout.trim();
  if (branch !== `task/${args.task}`) {
    return { kind: "refused", refusal: `worktree is on ${branch || "a detached HEAD"}, not task/${args.task}` };
  }
  // Tracked modifications would make the merge commit carry state no gate saw. Untracked evidence
  // directories are common in this repo's worktrees and do not change the merge result ⇒ not a blocker.
  const dirty = git(worktree, "status", "--porcelain", "--untracked-files=no").stdout.trim();
  if (dirty !== "") return { kind: "refused", refusal: `worktree carries tracked modifications: ${dirty.split("\n")[0]}` };

  const incFiles = git(root, "-c", "core.quotepath=false", "diff", "--name-only", `${vc.baseSha}...${observedTip}`).stdout.trim();
  const files = incFiles === "" ? [] : incFiles.split("\n").filter(Boolean);
  // ⛔ An advance that names NO path is not attributable to bookkeeping. It is either an empty commit
  // (tree-identical) or an unreadable diff — and "I could not see what moved" must never take the
  // recovery path (hard rule 3b). Fail-closed: keep the historical code-4 refusal.
  if (files.length === 0) {
    return { kind: "refused", refusal: `the advance ${vc.baseSha}...${observedTip} names no path (nothing to judge as inert)` };
  }
  const verdict = classifyDeltaVerdict(root, scriptsDirOf(args) ?? "", files);
  if (verdict.kind === "non-inert") {
    return { kind: "refused", refusal: `the advance since the verified base touches code the checkers read (${verdict.paths.join(" ")})` };
  }
  if (verdict.kind !== "inert") {
    return { kind: "refused", refusal: `the delta classifier could not judge the advance: ${verdict.detail}` };
  }

  const merged = git(worktree, "merge", "--no-edit", observedTip);
  if (merged.status !== 0) {
    git(worktree, "merge", "--abort");
    const why = (merged.stderr || merged.stdout).trim().split("\n")[0];
    return { kind: "refused", refusal: `re-merging ${observedTip} into the candidate failed${why ? ` (${why})` : ""}` };
  }
  const candidateSha = git(worktree, "rev-parse", "HEAD").stdout.trim();
  if (!candidateSha) {
    git(worktree, "reset", "--hard", vc.candidateSha);
    return { kind: "refused", refusal: "the re-merge produced no readable candidate sha" };
  }
  const wrote = recordValidatedCandidate(ledger, {
    task: args.task,
    mergeTarget: args.mergeTarget ?? "develop",
    baseSha: observedTip,
    candidateSha,
    suiteHead: readCaptureField(args.suiteCapture ?? "", "suite_head") || null,
    worktree,
    runId: runIdJson,
    reason:
      `inert-base-advance: ${observedTip} advanced over the verified base ${vc.baseSha} with ` +
      `${files.length} inert path(s)${files.length ? ` (${files.slice(0, 8).join(" ")}${files.length > 8 ? " …" : ""})` : ""}; ` +
      `re-merged into the verified candidate ${vc.candidateSha} inside the lock — the code tree is the ` +
      `one the suite verified, and the advance is preserved (the landing is a descendant of both)`,
  });
  if (!wrote.ok) {
    // Without a matching validated record the protocol audit cannot attribute this landing ⇒ fail
    // closed and put the worktree back exactly where it was before the merge.
    git(worktree, "reset", "--hard", vc.candidateSha);
    return { kind: "refused", refusal: `the validated-candidate record for the re-merged object could not be written (${wrote.reason})` };
  }
  return {
    kind: "recovered",
    candidateSha,
    paths: files,
    note:
      `fan-in-ff-merge: inert base advance RECOVERED — ${observedTip} advanced over ${vc.baseSha} with ` +
      `${files.length} inert path(s); merged into the verified candidate ${vc.candidateSha} inside the lock ` +
      `⇒ landing ${candidateSha} (code tree unchanged, advance preserved)`,
  };
}

// ── instrument availability probe (gap-fan-in-instrument-availability-self-check) ────────────────────
//
// Whether the certificate gate's CLASSIFIER and the ff-merge REAPER are resolvable used to surface only
// AFTER a suite had run (`classifyDeltaVerdict` / `siblingScriptArgv` returning null), so neither the
// human nor the driver could see the fact "this installation cannot find these two instruments at all"
// — until the task was already flipped to needs-human (in one external project the reaper's
// `worktree-process-reaper not resolvable` line appeared only on the failure path and was read as
// harmless noise). This probe turns that fact into a READING: the driver probes once at startup and
// once more before every mechanical fan-in enters the suite.
//
// ⛔ RECORD ONLY — NEVER INTERCEPT (人 2026-09-20 ruling, on the record): the probe result takes part
// in NO control flow — it does not stop the driver, does not touch the retry cap, does not touch the
// needs-human logic. Why: interacting with gap-fan-in-cert-flip-commit-identity-inert, an external
// project's own flip commit is already judged inert BY IDENTITY and does not need the classifier at
// all, so an unconditional pre-suite interception would kill EVERY task before the suite in a project
// with no registry — strictly worse than today. An intercepting form needs its own ruling AND an
// incidence reading for "probe failed but the delta never needed the classifier" first (hard rule 12).

/** One instrument's reading. `evaluated:false` is a DISTINCT value sharing NO output word with
 *  "available" (hard rule 3b): "could not resolve / could not judge" must read as itself, never as a
 *  silent "fine". */
export interface InstrumentReading {
  /** true = the instrument was LOCATED **and** actually produced a judgement for the probed root. */
  evaluated: boolean;
  /** The evidence: on true, the resolved path/argv + exit code; on false, the candidate paths that were
   *  TRIED and why each failed. */
  detail: string;
}

/** The two instruments the fan-in's certificate gate and its blocked-path reaper depend on. */
export interface InstrumentProbe {
  classifier: InstrumentReading;
  reaper: InstrumentReading;
}

// The two sibling script names the probe resolves come from `SIBLING_SCRIPTS` (`classifierProbe` /
// `reaperProbe`) — ⛔ NOT local copies: the probe, the contract gate and the reaper call sites must
// name one script each, and the packaging derivation reads the same table (see its header).

/** Classifier probe: REALLY run one `--classify-delta --resolution` against `root` — ⛔ not an
 *  existence check, since "the file is there" does not imply "it can judge this root".
 *
 *  ⛔ The reading is the classifier's RESOLUTION MODE, not its exit code. Until
 *  gap-fan-in-delta-classify-declared-doc-surfaces, a root carrying no registry made the classifier
 *  exit 2, so `exit 0 ⇔ this root carries a registry ⇔ the full-fidelity verdict is possible`. That
 *  task taught the classifier to ANSWER for a registry-less root (declared `loop.doc_surfaces`, else
 *  the conservative quay-written default), which broke the equivalence: every root now exits 0, so an
 *  exit-code reading could no longer take false (硬规则 4 — a reading that cannot be wrong is not a
 *  measurement). `mode === "registry"` keeps `evaluated` falsifiable: it still means "this tree's delta
 *  is judged by quay's own checker list", while the two degraded modes stay VISIBLE (they are reported
 *  in `detail`, ⛔ never folded into the available arm).
 *
 *  The root mirrors the one the FAN-IN itself passes (`--classify-delta --root <worktree>`); probing
 *  some other candidate root would report a capability the call site does not have. */
function probeClassifier(root: string, scriptsDir: string): InstrumentReading {
  const argv = siblingScriptArgv(scriptsDir, SIBLING_SCRIPTS.classifierProbe);
  if (!argv) {
    return {
      evaluated: false,
      detail: `root=${root} — classifier NOT RESOLVABLE; tried ${siblingScriptCandidates(scriptsDir, SIBLING_SCRIPTS.classifierProbe).join(" , ")}`,
    };
  }
  const invoked = `${argv.join(" ")} --classify-delta --root ${root} --resolution`;
  const r = sh([...withNodeNoWarnings(argv)!, "--classify-delta", "--root", root, "--resolution"]);
  // `--no-warnings` above keeps Node's MODULE_TYPELESS_PACKAGE_JSON banner out of stderr, so the FIRST
  // stderr line is the classifier's own reason (a reader would otherwise take the banner for it).
  const why = r.stderr.trim().split("\n").filter(Boolean).join(" | ") || `exit=${r.status} (no stderr)`;
  if (r.status !== 0) {
    return { evaluated: false, detail: `root=${root} — classifier resolved (${invoked}) but produced no verdict: ${why}` };
  }
  let decision: { mode?: unknown; detail?: unknown; registryPath?: unknown; registryCandidates?: unknown } | null = null;
  try {
    const parsed = JSON.parse(r.stdout.trim());
    if (parsed && typeof parsed === "object" && typeof parsed.mode === "string") decision = parsed;
  } catch { /* not a resolution line — see the version-skew arm below */ }
  if (decision) {
    if (decision.mode === "registry") {
      return { evaluated: true, detail: `root=${root} — ${invoked} exit=0 ⇒ mode=registry (${decision.registryPath ?? "registry"}); the delta is judged by quay's own checker list` };
    }
    // The degraded arms. The registry candidates the classifier itself looked for are echoed from ITS
    // output — ⛔ never a second copy of that list here (硬规则 5b), and the basename is never written
    // literally either: it IS the tail of those candidates, so `detail` still names what was looked for.
    // So the reader can see that the absence is a property of the root, not of the probe.
    const looked = Array.isArray(decision.registryCandidates) ? decision.registryCandidates.join(" , ") : "<unreported>";
    return {
      evaluated: false,
      detail: `root=${root} — the classifier JUDGED this root WITHOUT quay's checker list: mode=${String(decision.mode)}; looked for ${looked}; ${String(decision.detail ?? "")}`,
    };
  }
  // VERSION SKEW — the classifier answered but printed no resolution line, i.e. it predates the
  // `--resolution` face (the resolved kernel can lag the code under test: `resolvePluginRoot` prefers
  // the MERGE ROOT). For THAT binary the exit code still carries the pre-fall contract — "exit 0 ⇔ this
  // root carries a registry ⇔ a full-fidelity verdict is possible" (a registry-less root exited 2) — so
  // the reading is the accurate one to make, and the detail SAYS which contract produced it (⛔ never
  // silently: a reader must be able to tell a mode reading from a legacy one).
  return {
    evaluated: true,
    detail: `root=${root} — ${invoked} exit=0 (no resolution line: this classifier predates --resolution, so the reading falls back to the exit-code contract — exit 0 ⇔ the root carries the registry)`,
  };
}

/** Reaper probe: resolution only. The reaper is best-effort cleanup on an ALREADY-refused path, so
 *  "is it reachable at all" is the whole question — there is no root it must judge. */
function probeReaper(scriptsDir: string): InstrumentReading {
  const argv = siblingScriptArgv(scriptsDir, SIBLING_SCRIPTS.reaperProbe);
  return argv
    ? { evaluated: true, detail: argv.join(" ") }
    : { evaluated: false, detail: `reaper NOT RESOLVABLE; tried ${siblingScriptCandidates(scriptsDir, SIBLING_SCRIPTS.reaperProbe).join(" , ")}` };
}

/** Probe both fan-in instruments against `root`. Read-only w.r.t. quay state (the classifier run writes
 *  nothing) and ⛔ never throws — an unusable input is a READING, not an error (hard rule 3b). */
export function probeInstruments(root: string, scriptsDir?: string | null): InstrumentProbe {
  const dir = scriptsDir ?? defaultScriptsDir() ?? "";
  return { classifier: probeClassifier(root, dir), reaper: probeReaper(dir) };
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────────────

/** The plugin `scripts/` dir the canonical resolver yields (SPEC §6b), or null when unresolvable. */
function defaultScriptsDir(): string | null {
  const pluginRoot = resolvePluginRoot();
  return pluginRoot ? path.join(pluginRoot, "scripts") : null;
}

/** The plugin `scripts/` dir — caller override (worker-driver's worktree seam) else the canonical
 *  resolver (SPEC §6b: never the workspace root, never an import.meta.url walk-up without a worktree
 *  check — the pre-migration `MODULE_REPO_ROOT` and `root/plugin/scripts` defaults). null when
 *  unresolvable (callers fail closed). */
function scriptsDirOf(args: FfMergeArgs): string | null {
  return args.scriptsDir ?? defaultScriptsDir();
}

/** The full 持锁段 ff, as an importable function (used by `quay task fan-in` and worker-driver.ts). */
export async function ffMerge(args: FfMergeArgs): Promise<FfMergeResult> {
  const now = args.now ?? (() => new Date());
  if (!args.task) {
    return { code: 2, stdout: "", stderr: "fan-in-ff-merge: --task <taskId> is required", landedSha: null };
  }
  const root = args.root ?? process.cwd();
  const mergeTarget = args.mergeTarget ?? "develop";
  const lockWait = args.lockWaitSecs ?? 30;
  const suiteCapture = args.suiteCapture ?? `/tmp/fan-in-suite-${args.task}.env`;
  const lockEvents = args.lockEvents ?? path.join(root, ".quay", "fan-in-merge-lock-events.jsonl");
  const retryRecord = args.retryRecord ?? path.join(root, ".quay", "fan-in-retries.jsonl");
  const escalations = args.escalations ?? path.join(root, ".quay", "fan-in-ff-escalations.jsonl");
  const scriptsDir = scriptsDirOf(args);
  if (!scriptsDir) {
    return { code: 2, stdout: "", stderr: "fan-in-ff-merge: plugin scripts dir not resolvable (SPEC §6b — no QUAY_PLUGIN_ROOT, not under a quay checkout/install)", landedSha: null };
  }
  args.scriptsDir = scriptsDir;

  const out: string[] = [];
  const err: string[] = [];

  // L1 token gate (ff ENTRY — before any lock event / retry record).
  const tg = tokenGate(args);
  if (tg) return tg;

  // AC78 agent-id self-validation (before the lock, before any record).
  const ag = agentIdGate(args, root);
  if (ag) return ag;

  if (!fs.existsSync(path.join(root, ".git")) && !fs.existsSync(path.join(root, ".git"))) {
    return { code: 2, stdout: "", stderr: `fan-in-ff-merge: not a git repo: ${root}`, landedSha: null };
  }

  // source pre-flight (gap-goal-branch-ff-merge-source-param): the ref/sha being ff'd must resolve.
  // The default source is the task branch, so its refusal stays byte-for-byte the historical message.
  const sourceRef = sourceRefOf(args);
  const vc = args.validatedCandidate ?? null;
  // validated-candidate mode forces the source to the verified OBJECT; a caller that ALSO names a
  // different sourceRef is a contradiction, not a preference order — refuse instead of picking one.
  if (vc && args.sourceRef && args.sourceRef.trim() && args.sourceRef.trim() !== sourceRef) {
    return {
      code: 2, stdout: "", landedSha: null,
      stderr: `fan-in-ff-merge: --source ${args.sourceRef.trim()} contradicts the validated candidate ${sourceRef} (a validated ff only ever lands the verified object)`,
    };
  }
  if (git(root, "rev-parse", "--verify", "--quiet", sourceRef).status !== 0) {
    const what = vc ? `validated candidate ${sourceRef}` : args.sourceRef ? `source ref ${sourceRef}` : `task branch task/${args.task}`;
    return { code: 2, stdout: "", stderr: `fan-in-ff-merge: ${what} not found in ${root}`, landedSha: null };
  }

  // ff-mode auto-selection (merge = target still checked out; push = pure ref update).
  const current = git(root, "branch", "--show-current").stdout.trim();
  const ffMode = current === mergeTarget ? "merge" : "push";

  // clean-tree (merge mode only; push mode needs NO clean tree).
  if (ffMode === "merge") {
    const ct = cleanTreeCheck(args, root);
    for (const l of ct.stderrLines) err.push(l);
    if (!ct.ok) return { code: 2, stdout: out.join("\n"), stderr: err.join("\n"), landedSha: null };
  }

  // suite certificate gate (fail-closed).
  const cert = suiteCertGate(args, root);
  // An identity-short-circuited certificate is a REAL verdict reached without the classifier — say so,
  // so a landing that never consulted the classifier is attributable from the ff's own output.
  if (cert.note) err.push(cert.note);
  if (!cert.ok) {
    // blocked path: run the reaper best-effort (gap-wiring-D-worktree-remove-orphans-reclaim-restore).
    // gap-ff-merge-suite-cert-classifier-unshipped-and-misreported AC5: `worktree-process-reaper` is
    // one of the two sibling names the packaging surface still DROPS (not in build-plugin-dist's
    // derived entry set ⇒ its dist bundle is never produced) — resolvable in the dev tree only. It is
    // best-effort cleanup on an already-refused path, so an unresolvable reaper is reported and
    // skipped, never silently counted as "reaped".
    const reaperArgv = withNodeNoWarnings(siblingScriptArgv(scriptsDir, SIBLING_SCRIPTS.reaperRun));
    if (reaperArgv) {
      if (args.worktree) {
        sh([...reaperArgv, "--worktree", args.worktree, "--root", root, "--json"]);
      }
      sh([...reaperArgv, "--orphans", "--stale-lock-holders-only", "--root", root, "--json"]);
    } else {
      err.push("fan-in-ff-merge: worktree-process-reaper not resolvable under the plugin scripts dir (dev .ts or shipped dist bundle) — reaper SKIPPED (not-evaluated, ⛔ not \"nothing to reap\")");
    }
    err.push(
      `fan-in-ff-merge: 本任务 ${args.task} 的 suite 证书未满足 — ${cert.reason}; ` +
      "证书要求 suite_head 是待 ff tip 的祖先、且 suite_head..tip 的 delta 经 --classify-delta 判惰性（无 change/full 检查器 @static-object 覆盖 + 落 doc 面）；塞入 @static-object 覆盖路径 ⇒ 拒（可取假）。NOT acquiring the merge lock",
    );
    return { code: 2, stdout: out.join("\n"), stderr: err.join("\n"), landedSha: null };
  }

  // attempt counting (per-dispatch scope, gap-ff-retry-counter-runid-no-longer-per-dispatch).
  // The key is the per-dispatch identity (attemptKey), NOT runId: runId became a driver-process-lifetime
  // id (`wk-prod-<epoch>`, constant across dispatches), so the per-runId counter (gap-fan-in-ff-retry-
  // counter-scope — correct when runId WAS per-dispatch) now latches a task across independent dispatches.
  // Fall back to runId when attemptKey is absent (direct CLI / semantic-fallback calls that predate the key).
  const runIdJson = args.runId ?? null;
  const agentIdJson = args.agentId ?? null;
  const attemptKeyJson = args.attemptKey ?? null;
  const countKey = attemptKeyJson ?? runIdJson;
  let prior = 0;
  if (fs.existsSync(retryRecord)) {
    const text = fs.readFileSync(retryRecord, "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let rec: { taskId?: string; runId?: string | null; attemptKey?: string | null } | null = null;
      try { rec = JSON.parse(line); } catch { continue; }
      if (rec && rec.taskId === args.task && (rec.attemptKey ?? rec.runId ?? null) === countKey) prior++;
    }
  }
  const attempt = prior + 1;

  fs.mkdirSync(path.dirname(lockEvents), { recursive: true });
  fs.mkdirSync(path.dirname(retryRecord), { recursive: true });
  fs.mkdirSync(path.dirname(escalations), { recursive: true });

  const lockFile = path.join(gitCommonDir(root), "fan-in-merge.lock");
  const lock = await acquireMergeLockAsync(lockFile, lockWait);
  if (!lock.ok) {
    err.push(`fan-in-ff-merge: could not acquire merge lock ${lockFile} within ${lockWait}s (another fan-in holds it?)`);
    return { code: 2, stdout: out.join("\n"), stderr: err.join("\n"), landedSha: null };
  }

  const t0 = now();
  fs.appendFileSync(lockEvents, JSON.stringify({
    event: "acquire", ts: iso(t0), epoch: epoch(t0), taskId: args.task, pid: process.pid,
    runId: runIdJson, agentId: agentIdJson,
  }) + "\n");

  const developHeadBefore = git(root, "rev-parse", mergeTarget).stdout.trim() || "unresolvable";
  let mergeRc = 0;
  let mergeErr = "";
  // What the ref is moved TO: the verified candidate normally; the re-merged object after an
  // inert-base-advance recovery. `leaseSha` is the CAS value for push mode (the base normally, the
  // observed tip when the recovery merged that advance in). `landedIdentity` is the ledger identity
  // of what actually lands (null ⇒ the ordinary verified candidate).
  let landTarget = sourceRef;
  let leaseSha: string | null = vc?.baseSha ?? null;
  let landedIdentity: { baseSha: string; candidateSha: string } | null = null;

  // ── LOCK-INSIDE COMPARE-AND-SWAP (gap-fanin-validated-candidate-outside-global-lock) ─────────────
  // Everything expensive (every pre-landing gate + the full suite) already ran OUTSIDE the lock,
  // against `candidateSha`. The lock's ONLY job now is: prove the merge target has not moved since the
  // candidate was built, then move the ref to the exact verified object. The two facts are read here,
  // inside the critical section, and nowhere else.
  //
  // A stale candidate is a REFUSAL with its own code (4): the old verification belongs to a tree the
  // target no longer stands on, so nothing may be re-merged or re-certified from it — the candidate
  // must be REBUILT from the new tip and re-verified (AC2). ⛔ Not folded into code 1 (the ff-race
  // retry, whose in-lock inert re-merge reuses the existing certificate BY DESIGN).
  if (vc) {
    const ledger = args.candidateLedger ?? candidateLedgerPath(root);
    const ledgerRead = readCandidateLedger(ledger);
    const record = ledgerRead.state === "ok"
      ? findValidatedCandidate(ledgerRead.records, { task: args.task, baseSha: vc.baseSha, candidateSha: vc.candidateSha })
      : null;
    const observedTip = git(root, "rev-parse", mergeTarget).stdout.trim() || null;
    const cas = checkCandidateCas(record, observedTip);
    // develop ref protection (AC5) — the ONLY admissible ref move is a FAST-FORWARD: the verified
    // candidate must contain the base it was built from. Checked explicitly because push mode's
    // `--force-with-lease` is a compare-and-swap, not a licence to rewrite history: with a lease, git
    // WOULD accept a non-ff update whose old value matches. Without this line a (buggy or forged)
    // validated record could land a candidate that does not descend from the merge target — the exact
    // thing `merge --ff-only` has always refused.
    const ancestryOk = git(root, "merge-base", "--is-ancestor", vc.baseSha, vc.candidateSha).status === 0;
    // ── inert base advance (P1-4, 2026-12-14 fan-in failure storm) ─────────────────────────────────
    // A BOOKKEEPING advance (`tasks/*.md` only) does not make the suite's verdict belong to "another
    // tree": the code tree is unchanged. Re-merge it into the candidate inside the lock and land the
    // result — as a NEW commit that keeps the advance and is recorded in the ledger as its own
    // verified object. Every other shape (code paths, classifier unable to judge, conflict, dirty
    // tree) falls through to the historical code-4 refusal below.
    if (args.inertBaseAdvanceRecovery !== false && !cas.ok && cas.evaluated
        && cas.reason.startsWith("base-advanced") && observedTip) {
      const recovery = tryInertBaseAdvanceRecovery(args, root, vc, observedTip, ledger, runIdJson);
      if (recovery.kind === "recovered") {
        landTarget = recovery.candidateSha;
        leaseSha = observedTip;
        landedIdentity = { baseSha: observedTip, candidateSha: recovery.candidateSha };
        err.push(recovery.note);
      } else {
        err.push(`fan-in-ff-merge: inert-base-advance recovery NOT taken — ${recovery.refusal}`);
      }
    }
    if (landedIdentity === null && (!cas.ok || !ancestryOk)) {
      const ledgerNote = ledgerRead.state === "ok"
        ? (ledgerRead.malformed > 0 ? ` (ledger has ${ledgerRead.malformed} malformed line(s))` : "")
        : ` (ledger ${ledgerRead.state}${ledgerRead.reason ? `: ${ledgerRead.reason}` : ""})`;
      const reason = cas.ok
        ? `candidate-does-not-contain-base: ${vc.candidateSha} is not a descendant of ${vc.baseSha} (a landing must be a fast-forward)`
        : `${cas.reason}${ledgerNote}`;
      // Close the hold BEFORE recording the invalidation: the ledger epoch must fall outside the
      // (acquire, release) interval so a reader pairing holds never sees this refusal as a landing.
      const t1 = now();
      fs.appendFileSync(lockEvents, JSON.stringify({
        event: "release", ts: iso(t1), epoch: epoch(t1), taskId: args.task, pid: process.pid,
        runId: runIdJson, agentId: agentIdJson, landedSha: null,
      }) + "\n");
      lock.release();
      const inv = markCandidateInvalidated(ledger, {
        task: args.task,
        mergeTarget,
        baseSha: vc.baseSha,
        candidateSha: vc.candidateSha,
        observedTip,
        reason,
        runId: runIdJson,
      });
      err.push(
        `fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — ${reason}. ` +
        `The pre-landing checks verified ${vc.candidateSha} on base ${vc.baseSha}; ` +
        `${mergeTarget} is now ${observedTip ?? "unresolvable"}. NOT fast-forwarding: the old ` +
        "verification belongs to another tree and must NOT be reused. REBUILD the candidate from the " +
        "new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).",
      );
      if (!inv.ok) {
        err.push(`fan-in-ff-merge: WARNING — the candidate-invalidated record could not be written (${inv.reason}); the refusal still stands (fail-closed)`);
      }
      return { code: 4, stdout: out.join("\n"), stderr: err.join("\n"), landedSha: null };
    }
    // The refusal direction is what makes this checkable; say the positive verdict out loud too, so a
    // landing is attributable from the ff's own output (⛔ an unstated pass looks like no check ran).
    // (When the inert recovery already ran, its own note above is the attributable verdict — do not
    // also print a "still at base" line that would be false.)
    if (landedIdentity === null) {
      err.push(`fan-in-ff-merge: validated-candidate CAS OK — ${mergeTarget} still at base ${vc.baseSha}; fast-forwarding to the verified candidate ${vc.candidateSha}`);
    }
  }

  const ffCmd = ffMode === "push"
    ? (vc
      // --force-with-lease is a literal compare-and-swap on the ref: it fails if the target is not at
      // `leaseSha` at UPDATE time (not merely at check time), so a non-fan-in writer that moves the
      // target between the CAS read and the update cannot be overwritten by a stale candidate.
      // `leaseSha` is the verified base normally, and the OBSERVED tip when the inert recovery
      // re-merged that advance into the candidate (the target is at `observedTip` in that case).
      ? ["git", "-C", root, "push", `--force-with-lease=refs/heads/${mergeTarget}:${leaseSha}`, ".", `${landTarget}:refs/heads/${mergeTarget}`]
      : ["git", "-C", root, "push", ".", `${sourceRef}:refs/heads/${mergeTarget}`])
    : ["git", "-C", root, "merge", "--ff-only", landTarget];
  const m = sh(ffCmd);
  if (m.status !== 0) {
    mergeRc = 1;
    mergeErr = extractFfErrorReason(m.stdout, m.stderr);
    // inert-delta in-lock retry (gap-fan-in-ff-retry-reruns-suite-on-inert-increment): develop advanced;
    // if the increment since suite_head is INERT, merge develop into the task branch (worktree) and re-ff.
    const developTip = git(root, "rev-parse", mergeTarget).stdout.trim();
    const wtBranch = args.worktree ? git(args.worktree, "branch", "--show-current").stdout.trim() : "";
    const suiteHead = readCaptureField(suiteCapture, "suite_head");
    // validated-candidate mode (vc) DELIBERATELY does not take this retry: re-merging the advanced
    // target onto the candidate and re-ff'ing would land a tree no gate verified, from a certificate
    // that describes the OLD base — the exact reuse AC2 forbids. In that mode a moved target is a
    // stale candidate (code 4), refused above before this point is even reached.
    if (!vc && args.worktree && wtBranch === `task/${args.task}` && suiteHead && developTip) {
      // ⚠️ `-c core.quotepath=false` (gap-ff-merge-quotepath-breaks-inert-retry): git C-quotes non-ASCII
      // pathnames by DEFAULT, so this increment reached the path classifier as `"goals/AC-278-\350\207\263…md"`
      // — a string that is not a real path. The classifier fail-closes an unjudgeable path to non-inert ⇒
      // `classifyDelta !== ""` ⇒ this retry never fired for ANY develop advance containing one non-ASCII
      // name (this repo's goals/ and tasks/ are full of them) ⇒ ff failed `not a fast-forward`, and the
      // anti-livelock recovery below was structurally unreachable in production. Raw bytes restore the
      // verdict; same flag as anti-drift-touches-check.ts / direct-to-develop-bypass-check.ts /
      // dev-stats-collect.ts (hard rule 5b: the 4th site of a class already fixed in three).
      const incFiles = git(root, "-c", "core.quotepath=false", "diff", "--name-only", `${suiteHead}...${developTip}`).stdout.trim();
      if (incFiles !== "") {
        const codeDelta = classifyDelta(args, root, incFiles.split("\n").filter(Boolean));
        if (codeDelta !== "__CLASSIFY_FAILED__" && codeDelta === "") {
          if (git(args.worktree, "merge", "--no-edit", mergeTarget).status === 0) {
            const m2 = sh(ffCmd);
            if (m2.status === 0) { mergeRc = 0; mergeErr = ""; }
            else { mergeRc = 1; mergeErr = extractFfErrorReason(m2.stdout, m2.stderr); }
          }
        }
      }
    }
  }

  const t1 = now();
  const landedSha = mergeRc === 0 ? (git(root, "rev-parse", mergeTarget).stdout.trim() || null) : null;
  fs.appendFileSync(lockEvents, JSON.stringify({
    event: "release", ts: iso(t1), epoch: epoch(t1), taskId: args.task, pid: process.pid,
    runId: runIdJson, agentId: agentIdJson, landedSha,
  }) + "\n");
  lock.release();

  if (mergeRc !== 0) {
    const developHeadNow = git(root, "rev-parse", mergeTarget).stdout.trim() || "unresolvable";
    // An inert-recovery candidate that did NOT land must be invalidated like any other stale
    // candidate: its `validated-candidate` record was written for a tree verified against the base it
    // re-merged, and the target has moved again since. Without this the next attempt's ledger reads
    // `validated-candidate` (not `candidate-invalidated`) and could reuse the certificate for a tree
    // no gate saw — the exact reuse the CAS exists to forbid (fail-closed).
    if (landedIdentity !== null) {
      const inv = markCandidateInvalidated(args.candidateLedger ?? candidateLedgerPath(root), {
        task: args.task,
        mergeTarget,
        baseSha: landedIdentity.baseSha,
        candidateSha: landedIdentity.candidateSha,
        observedTip: developHeadNow === "unresolvable" ? null : developHeadNow,
        reason: `inert-base-advance-candidate-not-landed: ${mergeErr || "the ff did not move the merge target"}`,
        runId: runIdJson,
      });
      if (!inv.ok) err.push(`fan-in-ff-merge: WARNING — the inert-recovery candidate could not be marked invalidated (${inv.reason}); the refusal still stands`);
    }
    fs.appendFileSync(retryRecord, JSON.stringify({
      taskId: args.task, attempt, developHead: developHeadNow, ts: iso(t1), epoch: epoch(t1),
      runId: runIdJson, agentId: agentIdJson, mergeTarget, error: mergeErr, attemptKey: attemptKeyJson,
    }) + "\n");
    if (attempt >= 3) {
      fs.appendFileSync(escalations, JSON.stringify({
        event: "ff-escalation", taskId: args.task, attempt, developHead: developHeadNow, ts: iso(t1),
        epoch: epoch(t1), runId: runIdJson, agentId: agentIdJson, mergeTarget, action: "stop-retry",
        attemptKey: attemptKeyJson,
      }) + "\n");
      err.push(
        `fan-in-ff-merge: FF FAILED (attempt ${attempt} >= 3) — ANTI-LIVELOCK (SPEC §7, gap-ff-livelock-trigger-no-action): develop keeps advancing; escalating + STOPPING automatic retry. Escalation record written to ${escalations}. Do NOT auto-retry: re-merge develop and re-run the fan-in once develop settles.`,
      );
      err.push("fan-in-ff-merge: measure ff_only_locked=false");
      return { code: 3, stdout: out.join("\n"), stderr: err.join("\n"), landedSha: null };
    }
    err.push(
      `fan-in-ff-merge: FF FAILED — ${mergeErr || "develop advanced"}; not a fast-forward. Retry record written (attempt ${attempt}). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.`,
    );
    err.push("fan-in-ff-merge: measure ff_only_locked=false");
    return { code: 1, stdout: out.join("\n"), stderr: err.join("\n"), landedSha: null };
  }

  // POST-state sanity check (the merge target must now be at the SOURCE tip).
  const postHead = git(root, "rev-parse", mergeTarget).stdout.trim() || "unresolvable";
  const sourceTip = git(root, "rev-parse", landTarget).stdout.trim() || "unresolvable";
  if (postHead !== sourceTip) {
    const expected = args.sourceRef ? `source tip ${sourceTip}` : `task tip ${sourceTip}`;
    err.push(`fan-in-ff-merge: post-check FAILED — ${mergeTarget} is at ${postHead}, expected ${expected}; needs human`);
    return { code: 1, stdout: out.join("\n"), stderr: err.join("\n"), landedSha: null };
  }

  // escalation resolution (the landed signal for slot-refill's ff-starvation relief).
  fs.appendFileSync(escalations, JSON.stringify({
    event: "ff-escalation-resolved", taskId: args.task, ts: iso(t1), epoch: epoch(t1),
    runId: runIdJson, agentId: agentIdJson, mergeTarget,
  }) + "\n");

  // validated-candidate mode: record the landing fact — `landedSha` must be the verified object. The
  // write is best-effort HERE (the ref already moved and the post-check above proved the identity);
  // the audit reader (fan-in-ff-protocol-check 判据4) reports a landing with no `candidate-landed`
  // record as unevaluable rather than folding it green, so a lost write cannot read as a pass.
  if (vc) {
    // The landed identity is the verified candidate normally; after an inert-base-advance recovery it
    // is the re-merged object (whose matching `validated-candidate` record was written in the lock).
    const identity = landedIdentity ?? { baseSha: vc.baseSha, candidateSha: vc.candidateSha };
    const landed = recordCandidateLanded(args.candidateLedger ?? candidateLedgerPath(root), {
      task: args.task,
      mergeTarget,
      baseSha: identity.baseSha,
      candidateSha: identity.candidateSha,
      landedSha: postHead,
      runId: runIdJson,
    });
    if (!landed.ok) err.push(`fan-in-ff-merge: WARNING — the candidate-landed record could not be written (${landed.reason})`);
  }

  const sourceLabel = args.sourceRef ?? `task/${args.task}`;
  out.push(`fan-in-ff-merge: OK — ${mergeTarget} fast-forwarded to ${sourceLabel} (${postHead}) [before ${developHeadBefore}]${args.runId ? ` (runId: ${args.runId})` : ""}`);
  out.push("fan-in-ff-merge: measure ff_only_locked=true");
  return { code: 0, stdout: out.join("\n"), stderr: err.join("\n"), landedSha };
}

// ── thin CLI main (argv → ffMerge → exit code) ───────────────────────────────────────────────────────
// Keeps the old bash's invocation shape (`--task … --root … --suite-capture …`) so the pinning test can
// drive the module directly via `node --experimental-strip-types …/ff-merge.ts <args>`.

function parseArgv(argv: string[]): { args: FfMergeArgs; help: boolean } {
  const args: FfMergeArgs = { task: "" };
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = (): string => argv[++i] ?? "";
    switch (a) {
      case "--task": args.task = next(); break;
      case "--root": args.root = next(); break;
      case "--merge-target": args.mergeTarget = next(); break;
      case "--source-ref": args.sourceRef = next(); break;
      case "--run-id": args.runId = next(); break;
      case "--attempt-key": args.attemptKey = next(); break;
      case "--agent-id": args.agentId = next(); break;
      case "--token": args.token = next(); break;
      case "--suite-state": args.suiteState = next(); break;
      case "--suite-capture": args.suiteCapture = next(); break;
      case "--lock-events": args.lockEvents = next(); break;
      case "--retry-record": args.retryRecord = next(); break;
      case "--escalations": args.escalations = next(); break;
      case "--lock-wait": args.lockWaitSecs = Number(next()); break;
      case "--worktree": args.worktree = next(); break;
      case "--scripts-dir": args.scriptsDir = next(); break;
      // injection seam (negative control): turn the flip-done identity short-circuit OFF so a case can
      // prove the identity verdict is READ, not echoed (hard rule 4 推论三).
      case "--no-flip-identity-shortcut": args.flipIdentityShortCircuit = false; break;
      case "--help":
      case "-h": help = true; break;
      default: break;
    }
  }
  return { args, help };
}

const HELP = `fan-in-ff-merge (TS module) — AC62 持锁段: a merge lock that wraps ONLY the ff.
Usage:
  node --experimental-strip-types packages/quay/src/fan-in/ff-merge.ts --task <taskId> [--root <repo>]
    [--merge-target <branch>] [--source-ref <ref|sha>] [--run-id <runId>] [--attempt-key <key>] [--agent-id <id>] [--token <token>] [--suite-capture <file>]
    [--lock-events <file>] [--retry-record <file>] [--escalations <file>] [--lock-wait <secs>] [--worktree <path>]
    [--no-flip-identity-shortcut]
Exit codes: 0 = ff performed; 1 = develop advanced (retry); 2 = usage/env/token; 3 = anti-livelock.
`;

// Direct-invocation guard: this module is BOTH a library (imported by cli/task-fan-in.ts and, since
// gap-fan-in-instrument-availability-self-check, by cli/driver.ts for `probeInstruments`) and the
// documented CLI entry (`node --experimental-strip-types …/fan-in/ff-merge.ts --task <id>`).
//
// ⛔ NAME-based, never URL-based — same defect and same fix as goal-store.ts:3107 and plugin/scripts/
// worktree-process-reaper.ts:633. WHY (measured 2026-09-20 on serve.test.mjs AC1): in the shipped
// `dist/quay.js` EVERY inlined module shares the BUNDLE's `import.meta.url`, so the old
// `import.meta.url === pathToFileURL(process.argv[1]).href` equality was TRUE for this library module
// on every bundled invocation. The moment cli/driver.ts began importing this file, `quay serve` (which
// reaches driver.ts) pulled its `__esm` init in: the guard ran `ffMerge` with serve's own argv, found no
// `--task`, printed "fan-in-ff-merge: --task <taskId> is required" and stamped exit code 2 — which
// OVERRODE the serve admission refusal's documented exit 0. The reading is a pure library module here,
// so the guard must be false in the bundle and true only for the real entry.
const isMain =
  process.argv[1] != null && process.argv[1].endsWith("ff-merge.ts");

if (isMain) {
  const { args, help } = parseArgv(process.argv.slice(2));
  if (help) {
    process.stdout.write(HELP);
    process.exitCode = 0;
  } else {
    ffMerge(args).then((r) => {
      if (r.stdout) process.stdout.write(r.stdout + "\n");
      if (r.stderr) process.stderr.write(r.stderr + "\n");
      process.exitCode = r.code;
    });
  }
}
