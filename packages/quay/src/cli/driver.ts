// cli/driver.ts — the `quay driver` subcommand handler (tasks/gap-ac139-unified-driver-subcommand).
//
// ⛔ 单一真源（gap-driver-cli-help-hides-four-of-six-kinds）：本文件的 **每一个** 帮助文本里的
// verb/kind 词表都是 `${VERBS.join("|")}` / `${KINDS.join("|")}` 的运行时插值——⛔ 不再手抄任何一份
// verb 或 kind 联合字面量（本文件曾有 3 处 kind 副本 + 2 处 verb 副本，取值 2/4/5/6 四种，互不一致；
// 用户实际看到的那份（cli/help.ts）只列 2 个 kind ⇒ 四个已实现的 driver kind 在产品表层等于不存在）。
// 该不变式由 plugin/scripts/enum-surface-parity-check.ts 的面 cli-driver-help-kind /
// cli-driver-usage-verbs 机械守着（字面量副本重现 ⇒ RED；见其 derivesFrom 判定）。
//
// AC139: the two drivers' launch surface converges onto ONE `quay` subcommand. AC151 (gap-ac151-
// two-level-driver-layer-landing) ports the supervisor into TS: the single generalized supervisor
// that USED to live in plugin/scripts/promotion-driver-launch.sh (bash) now lives in
// plugin/scripts/driver-runtime.ts (Layer 0 kernel — respawn loop + per-kind registry table +
// status/liveness/start/stop/drain). This CLI handler is a THIN dispatch layer (same shape as
// cli/manager.ts's delegate) that:
//   - validates the verb + --kind
//   - rejects a worktree root (AC139-4, see below)
//   - resolves the kernel via plugin-root.ts (the module-location resolver, SPEC §6b — the
//     workspace root no longer carries plugin/scripts once AC168 stops copying scripts)
//   - spawns the TS kernel (node --experimental-strip-types driver-runtime.ts) with the same argv
//
// ⛔ AC139-4 (承载路径显式从 workspace root 解析, 拒绝 worktree): this is NOT the manager.ts
//   import.meta.url walk-up. That walk-up finds the *worktree copy* of plugin/scripts when the CLI
//   is invoked from a worktree — the exact 2026-08-23 carrier-death cause (resident supervisor
//   hanging on a short-lived worktree). A workspace root that IS a worktree is REJECTED here (first
//   layer), and plugin-root.ts independently relocates to the MAIN checkout when IT is loaded from a
//   worktree (second layer) — so the kernel never hangs on a short-lived worktree copy.

import path from "node:path";
import { parseIsoSince, parseFlags, resolveJsonFlag } from "./flags.ts";
import { emitRunResult } from "./shared.ts";
import { readFanInAttempts, readLiveWorkers, type FanInAttemptsResult, type InFlightTask } from "../observation.ts";
// gap-fan-in-instrument-availability-self-check AC3：`quay driver status --kind worker` 也报这两个 fan-in
// 仪器的当前读数。⛔ 只读（探针不写任何 quay 状态）、⛔ 不改退出码——它是**事实**，不是拦截信号。
// ⚠️ 它是本文件的**呈现**职责（GOAL-033/AC-350）：核心控制客户端 `../driver-control.ts` ⛔ 不许
// import `../fan-in/`，否则会新增 core-root → fan-in 边（fan-in → core-root 已存在）。
import { probeInstruments, type InstrumentProbe, type InstrumentReading } from "../fan-in/ff-merge.ts";
import type { CliCtx } from "./context.ts";
// gap-driver-status-all: the `--all` aggregate folds in the SERVE carrier (`.quay/server.json`) —
// read through Core's ONE carrier reader (server-state.ts) and the ONE pid-liveness probe, ⛔ never
// a second JSON.parse of the carrier and ⛔ never a private `kill -0` (硬规则 5b).
import { pidAlive, readServerState } from "../core/server-state.ts";
// gap-model-batch-inventory (GOAL-923 S3): the two model-batch control planes (`semantic warmup`
// and the report runs) are projected into `status --all` as READ-ONLY rows. ⛔ Not a driver kind and
// ⛔ not a mechanism: the rows come from the ONE reader at src root, which in turn reuses each
// family's own carrier reader (⛔ no second JSON.parse here — 硬规则 5b).
import { readModelBatchInventory, type ModelBatchRow } from "../model-batch-inventory.ts";
// The version `driver log --since` first shipped in — ONE definition point (cli/help.ts), interpolated
// into both help surfaces rather than re-typed here (硬规则 5b). help.ts is a leaf module, so this
// adds nothing to the per-invocation cost the way importing provider machinery would.
import { DRIVER_LOG_SINCE_FIRST_SHIPPED } from "./help.ts";

// VERBS 与 KINDS 定义在 core-root 的 driver-vocab.ts（零依赖叶模块——help.ts 静态 import 它，⛔ 不能
// 把这两个常量留在本文件：本文件的传递闭包带 config.ts/plugin-root.ts，实测会让 `quay --help` 每次
// 调用贵 0.4s）。此处 import + 再导出，保持既有 import 位点（goal-driver 分片的 AC6 断言）不变。
import { KINDS, VERBS } from "../driver-vocab.ts";
export { KINDS, VERBS };

// driver 控制客户端（校验 verb/kind → 解析 root → 拒绝 worktree → 解析 kernel → spawn → 结构化结果）
// 住在 core-root 的 ../driver-control.ts，因为 web（serve-sessions）与 CLI 共用它——它留在这里会让
// core-root import cli/（GOAL-033 拆的那条 package 环）。本文件只剩 CLI facade：argv / 帮助 / stdout /
// 退出码，以及 `status --kind worker` 的仪器附加（见下）。⛔ 不要再导出 runDriver —— 消费者直接从
// ../driver-control.ts 取，避免留下一条会把核心实现重新拖回 cli/ 的再导出路径。
import { runDriver, runDriverAsync, resolveRoot, type DriverRunResult } from "../driver-control.ts";

export async function handleDriver({ sub, rest, positional }: CliCtx) {
  const { flags } = parseFlags([sub, ...rest].filter((a) => a !== undefined));

  if (sub === "--help" || sub === "-h" || flags.help) {
    process.stdout.write(`quay driver — ${VERBS.join("/")} the resident quay drivers (AC139)

Usage:
  quay driver <${VERBS.join("|")}> --kind <${KINDS.join("|")}> [--root <path>] [flags]

  start      Start the resident driver under the single supervisor (respawn on exit/kill/crash).
             Runs the shared fast activation safety check (primary checkout, no tracked edits or merge/conflicts).
             ⛔ Refuses if halted — clear the halt with \`resume\` first.
  stop       Hard stop: terminate the supervisor + driver. For worker, in-flight workers are
             NOT killed (they orphan and finish) — use drain for a graceful stop.
             ⚠️ For worker specifically this stop CANNOT confirm while ready work exists: the
             resident loop IS the thing being waited on, so it never returns to the anchor's
             stop-checkpoint and the wait always expires (measured 2026-10-13: two 60s attempts
             refused, then the loop kept dispatching for 90+ minutes). Retrying is structurally
             no-op — use \`quay driver drain --kind worker\` (halts new dispatch; in-flight finishes).
             To swap the anchor PROCESS itself without downtime, neither stop nor drain reaches it;
             use the takeoverPid recipe (⛔ not a CLI verb): start a taker with
             spawnAnchor(root, {takeoverPid: <old anchor pid>}) and SIGTERM the old anchor — the
             taker waits for the old pid to exit before it loops (⛔ never two loops at once).
  drain      Halt new dispatch WITHOUT killing in-flight workers (control-state halted=true).
             worker → worker-control.json; promotion → promotion-control.json; quality → quality-control.json (AC150).
  resume     drain's inverse: clear the halt (control-state halted=false) so new dispatch resumes.
             Refuses on the shared fast activation safety check; halt-specific diagnosis remains operator-selected.
  status     Report {kind, supervisor_pid, driver_pid, alive, carrier_path, carrier_records,
             last_record_ts} — last_record_ts is the carrier's last-record timestamp (⛔ not just a
             record count, which cannot distinguish "growing" from "stalled").
             Also reports loaded_version: whether the RUNNING host (anchor/supervisor) loaded the
             installed kernel — current / behind / ahead / not-evaluated, with the two version
             numbers (loaded / installed) and the loaded kernel path. ⛔ Read from the running
             process (/proc/<pid>/cmdline), NOT from the kernel you happen to run status with: after
             a plugin upgrade an old anchor keeps running the old cache dir, and the older reading
             (supervisor_stale) is structurally blind to it (unwatched + fresh on a built artifact).
             ⛔ Report only — nothing auto-restarts; behind tells you to run: quay driver restart
             config_provider_path compares .quay/config.yml's provider path version segment with
             the installed version (the second drift source).
             \`--all\` (status only) aggregates EVERY kind + the serve carrier in ONE read-only
             process: {kinds: [{kind, alive, pid, carrier, last_record_ts, control: {halted,
             halted_by, halted_at}}], serve: {state, alive, pid, carrier, …}, semantic: {…},
             report: {…}}. A kind with no reading appears as alive:false / evaluated:false (⛔ never
             omitted). ⛔ Mutually exclusive with --kind.
             \`semantic\` / \`report\` are the two MODEL-BATCH planes, projected read-only (gap-model-
             batch-inventory): {state, carrierState, runId, latestRunId, job, role, model,
             completed/total, pid, alive, carrier, reasons}. ⛔ They are NOT driver kinds (nothing to
             start/stop); a family with no carrier is \`state:"absent"\` — ⛔ never an empty object —
             and a carrier that cannot be read is \`state:"not-evaluated"\` + \`reasons\`.
  restart    runs the shared fast activation safety check BEFORE stopping the current loop, then stops + starts.
             Reports the TRUE outcome as one of two words — never a guess:
             \`restarted-loop:\` = the kind's loop generation ended and a new one is running
             (anchor-hosted ⇒ \`process unchanged\`, printed with \`loop generation <before> -> <after>\`;
             exit 0); \`restart-aborted:\` = no new loop was confirmed (exit 1). The stop confirmation
             reads the kind's own loop generation from \`.quay/anchor.log\`, ⛔ not the anchor process'
             liveness — six kinds share one anchor, so the process stays alive across a per-kind restart.
             ⚠️ Inherits the worker caveat above: while ready work exists it
             aborts WITHOUT starting (exit 1) rather than risk two loops on one kind.
  log        READ-ONLY: print the driver's recorded per-attempt log (the RAW failure text of each
             attempt — never classified, never interpreted). Reads the workspace's own runtime
             carrier through observation.readFanInAttempts, the same single reader the web
             /needs-human page and the MCP \`driver_log\` tool use. ⛔ Does NOT start/stop anything
             and does not spawn the supervisor kernel.  live       READ-ONLY: print the CURRENT in-flight worker set as JSON — the machine-readable
             counterpart to the web dashboard's "Loop pulse" card. Reuses observation.readLive's ONE
             call chain (⛔ no second /proc scan); scoped to THIS workspace (each scanned process must
             declare its own \`Repo root:\` marker equal to --root). Always JSON. Reports
             workerSignal.evaluated so "NOT evaluated" (this workspace's driver is inactive, so the
             /proc scan never ran) is DISTINCT from "zero in flight" — never the same value. ⛔ Does
             NOT start/stop/spawn anything and needs no serve process.

  --kind <${KINDS.join("|")}>   Which driver the command targets. Required for the control verbs
             (start/stop/drain/resume/status/restart); optional for the read-only \`live\` (defaults to
             \`worker\`, the only kind with in-flight worker processes).
             For \`log\`, only \`worker\` is covered today: the per-attempt fan-in records live in the
             worker driver's outcome carrier. Another kind is reported as not-covered (exit 1), never
             as an empty log.
  --all                       (status only) Read EVERY kind + the serve carrier in one process.
                              ⛔ Mutually exclusive with --kind (exit 2); ⛔ takes no value (exit 2).
  --task <id>                 (log only) Restrict to one task's attempts.
  --limit <n>                 (log only) Keep the most recent n attempts.
  --since <ISO8601>           (log only) Keep only attempts whose \`ts\` is at or after this instant.
                              Combinable with --limit: filter by --since FIRST, then keep the newest n.
                              (first shipped in ${DRIVER_LOG_SINCE_FIRST_SHIPPED}) Both bounds make the
                              read bounded: the carrier is scanned TAIL-FIRST in growing windows and
                              never read whole just to keep a tail. \`totalLines\`/\`malformedLines\`
                              then describe the WINDOW read — \`window.truncated\` says so, and
                              \`window.since\` echoes the bound.
  --root <path>               Workspace root (default: discovered via .quay/config.yml from cwd).
  --reconcile-interval <s>    (worker only) Coordination floor: reconcile at least every N seconds
                              even if every edge event (worker exit) is lost — degrade to
                              "slow but correct" instead of silent stall (default 300; 0 = no floor).
  --confirm-timeout <s>       (start/restart) Liveness-confirmation window (default 30). \`start\` reports
                              success ONLY after supervisor+driver are both confirmed alive; a supervisor
                              that exited with no driver ⇒ \`start-failed:\` + the supervisor log tail,
                              exit 1; a window that expires with the supervisor STILL alive ⇒
                              \`start-pending:\` (explicitly NOT a death verdict — slow starts and
                              crash-respawn loops look the same, so neither is called dead).

⛔ Starting from a git worktree (quay-worktrees/…) is REJECTED — the resident supervisor must be
carried from the workspace root (main checkout), not a short-lived worktree.
`);
    return;
  }

  // gap-driver-status-all: `--all` is a `status`-only flag. Refuse it on every other verb BEFORE the
  // two read-only interceptors below — `log`/`live` never reach the kernel, so forwarding the flag to
  // them would silently ignore it (hard rule 3b: an accepted flag that changes nothing is a fake).
  if (flags.all !== undefined && sub !== "status") {
    process.stderr.write(
      `quay driver: --all is only valid for \`status\` (got \`${sub}\`); ` +
        `it aggregates every kind (${KINDS.join("|")}) in one read-only call\n`,
    );
    process.exitCode = 2;
    return;
  }

  // `log` / `live` are the TWO read-only verbs: intercepted HERE, before the kernel delegation below,
  // because they have no kernel counterpart (no supervisor, no control state, no spawn). ⛔ Neither
  // goes through the worktree-root rejection — that guard protects a RESIDENT PROCESS from being
  // carried by a short-lived worktree, and reading a log / the in-flight set from one is harmless (and
  // useful: an operator debugging a worktree reads it there).
  if (sub === "log") {
    emitRunResult(runDriverLog(flags, resolveRoot(flags.root)));
    return;
  }

  // gap-no-readonly-surface-for-live-inflight-workers: `live` is the machine-readable counterpart to
  // the web dashboard's "Loop pulse" card — the current in-flight worker set, as JSON, with NO new
  // /proc scan (it reuses observation.readLive's chain). ⛔ Read-only: it never starts/stops/spawns.
  if (sub === "live") {
    emitRunResult(runDriverLive(flags, resolveRoot(flags.root)));
    return;
  }

  // gap-driver-status-all: one read-only aggregate for EVERY kind + the serve carrier. Intercepted
  // here (like `log`/`live`) because the kernel is one-kind by construction; the aggregate reuses
  // the SAME kernel status call per kind (runDriverAsync — the concurrent twin exists exactly for
  // this six-kind read, see driver-control.ts) and the SAME resolved root, so it never re-derives
  // either (硬规则 5b). Two usage guards stay fail-closed with exit 2.
  if (sub === "status" && flags.all !== undefined) {
    if (flags.all !== true) {
      process.stderr.write(
        `quay driver status: --all is a boolean flag and takes no value (got ${JSON.stringify(flags.all)})\n` +
          `Usage: quay driver status --all [--json] [--root <path>]\n`,
      );
      process.exitCode = 2;
      return;
    }
    if (flags.kind !== undefined) {
      process.stderr.write(
        `quay driver status: --all and --kind are mutually exclusive — --all already covers every kind ` +
          `(${KINDS.join("|")})\nUsage: quay driver status --all [--json] [--root <path>]\n`,
      );
      process.exitCode = 2;
      return;
    }
    emitRunResult(await runDriverStatusAll(flags, rest, resolveRoot(flags.root)));
    return;
  }

  const r = runDriver(sub, flags.kind, rest, flags.root);
  // AC3 (gap-fan-in-instrument-availability-self-check): the fan-in instrument decoration is a CLI
  // PRESENTATION concern (see ../driver-control.ts's header for why it must not live in core-root).
  // `r.root`/`r.kernelPath` are the SAME resolution the spawn used — ⛔ never a second one (硬规则 5b).
  const stdout =
    r.ok && r.root !== null && r.kernelPath !== null
      ? withWorkerInstrumentReadings(sub, flags.kind, r.stdout, r.root, r.kernelPath)
      : r.stdout;
  // ⛔ `stderr` is the kernel's own bytes (written verbatim); `reason` is OUR message (one trailing
  // newline, exactly what `console.error` wrote before). Two field roles, declared — see the
  // emitter's header in ./shared.ts.
  emitRunResult(r, { stdout, raw: ["stderr"], errors: ["reason"] });
  return;
}

/** Render a `FanInAttemptsResult` as human-readable text — the non-`--json` arm of `driver log`.
 *  ⛔ Every field it prints is the record's own value, verbatim: `reason` is NOT truncated and NOT
 *  classified (人 2026-09-20: the cause of a needs-human is an exception and an enum of causes is
 *  unreliable, so this surface shows the原文 and nothing else). The status line is the reader's own
 *  tri-state, so "the carrier could not be read" reads as itself instead of as an empty log.
 *
 *  The `window:` line exists because the counts above it are WINDOW-scoped on a `--limit`/`--since`
 *  read (gap-driver-log-since-and-tail-read AC3): printing `lines: 412` with nothing else would let a
 *  256 KiB tail read impersonate the whole 8 MB carrier. ⛔ The truncated case says so in words. */
export function renderFanInAttemptsText(res: FanInAttemptsResult): string {
  const w = res.window;
  const lines: string[] = [];
  lines.push(`carrier: ${res.carrier}  status: ${res.status}${res.reason != null ? `  (${res.reason})` : ""}`);
  lines.push(`lines: ${res.totalLines} (${res.malformedLines} unparseable)  attempts: ${res.attempts.length}`);
  lines.push(
    `window: bytes ${w.fromByte}..${w.toByte}  read=${w.bytesRead}B  since=${w.since ?? "—"}  ` +
    (w.truncated
      ? `truncated=true ⇒ the line counts above cover THIS TAIL WINDOW ONLY, not the whole carrier`
      : `truncated=false ⇒ the line counts above cover the whole carrier`)
  );
  for (const a of res.attempts) {
    lines.push("");
    lines.push(`${a.ts ?? "—"}  ${a.task ?? "—"}  run=${a.run_id ?? "—"}  state=${a.final_state ?? "—"}`);
    if (a.step != null) lines.push(`  step:       ${a.step}`);
    if (a.reason != null) lines.push(`  reason:     ${a.reason}`);
    if (a.failure_reason != null) lines.push(`  failure:    ${a.failure_reason}`);
    if (a.suiteLog != null) lines.push(`  suite log:  ${a.suiteLog}`);
    if (a.fanInLog != null) lines.push(`  fan-in log: ${a.fanInLog}`);
  }
  return lines.join("\n") + "\n";
}

/** The `quay driver log` body — a pure function of (flags, resolved root) so the CLI and any future
 *  caller share ONE implementation (the `runDriver` pattern above). `root` is null when no
 *  `.quay/config.yml` was found (the caller reports it rather than guessing a workspace). */
export function runDriverLog(
  flags: Record<string, any>,
  root: string | null,
): { stdout: string; reason: string | null; exitCode: number } {
  if (!root) {
    return { stdout: "", reason: `quay driver log: no .quay/config.yml found (searched from ${flags.root ?? process.cwd()} upward). Run from a quay workspace root, or pass --root <workspace-root>.`, exitCode: 1 };
  }
  const kind = typeof flags.kind === "string" ? flags.kind : "";
  if (!KINDS.includes(kind)) {
    return { stdout: "", reason: `quay driver log: missing/invalid --kind: ${kind || "<empty>"} (expected ${KINDS.join("|")})`, exitCode: 1 };
  }
  if (kind !== "worker") {
    return { stdout: "", reason: `quay driver log: --kind ${kind} is not covered by this reader (only \`worker\` writes the per-attempt fan-in records). Refusing to print an empty log as if the driver had none.`, exitCode: 1 };
  }
  const limit = flags.limit !== undefined ? Number(flags.limit) : null;
  if (limit !== null && (!Number.isInteger(limit) || limit < 0)) {
    return { stdout: "", reason: `quay driver log: --limit requires a non-negative integer (got ${JSON.stringify(flags.limit)})`, exitCode: 1 };
  }
  const taskId = typeof flags.task === "string" ? flags.task : null;
  // ⛔ An unparseable --since is a usage error (exit 1 below), never a silently-unbounded read —
  // the SAME rule `quay suite` applies; both verbs share one validator (cli/flags.ts parseIsoSince)
  // and differ only in the command prefix they pass.
  const since = parseIsoSince(flags.since, "quay driver log");
  if (since.error) {
    return { stdout: "", reason: since.error, exitCode: 1 };
  }
  const res = readFanInAttempts(root, { taskId, limit, sinceMs: since.sinceMs });
  const json = resolveJsonFlag(flags);
  if (json == null) {
    return { stdout: "", reason: `quay driver log: invalid --format value (only \`json\` is accepted)`, exitCode: 1 };
  }
  const stdout = json.json ? JSON.stringify(res, null, 2) + "\n" : renderFanInAttemptsText(res);
  // Only an UNREADABLE carrier is an error: an absent one is a real "this workspace ran no worker",
  // and `malformed-lines` still delivered the attempts that DID parse (both exit 0 — a caller that
  // needs the distinction reads `status` in the output, which is present in BOTH arms).
  return { stdout, reason: null, exitCode: res.status === "carrier-unreadable" ? 1 : 0 };
}

/** Project a `readLive` InFlightTask to the exact fields the `quay driver live` JSON exposes.
 *  ⛔ `blocks`/`blockedBy` are OMITTED on purpose: readLive only populates them from its full
 *  task-store scan (`computeBlocking`), which this surface deliberately skips (the same cost decision
 *  the dashboard live card makes). Emitting `[]` there would read as "nothing blocks" — a value the
 *  reader never computed (hard rule 3b: 读不懂 ⇒ 不得返回与合格同形的值). */
function projectInFlight(t: InFlightTask): Record<string, unknown> {
  return {
    taskId: t.taskId,
    runId: t.runId,
    pid: t.pid,
    sessionId: t.sessionId,
    startedAtMs: t.startedAtMs,
    implCompletedAtMs: t.implCompletedAtMs,
    status: t.status,
    phase: t.phase,
    suite: t.suite,
    minutes: t.minutes,
    liveness: t.liveness,
  };
}

/** The `quay driver live` body — a pure function of (flags, resolved root), the `runDriverLog` pattern.
 *  Prints the current in-flight worker reading as JSON (ALWAYS JSON: it is the machine-readable
 *  counterpart to the web dashboard's "Loop pulse" card). Read-only — never starts/stops/spawns, never
 *  needs a serve process — and it reuses observation.readLive's ONE call chain (⛔ no second /proc scan).
 *  `root` is null when no `.quay/config.yml` was found (reported, never guessed).
 *
 *  Exit code is 0 for EVERY evaluated reading — including an empty in-flight set. "Not evaluated" is
 *  NOT an error here; it is carried by `workerSignal.evaluated === false` + a non-null `reason`, the
 *  independent value that separates it from "zero in flight" (hard rule 3b). */
export function runDriverLive(
  flags: Record<string, any>,
  root: string | null,
): { stdout: string; reason: string | null; exitCode: number } {
  if (!root) {
    return { stdout: "", reason: `quay driver live: no .quay/config.yml found (searched from ${flags.root ?? process.cwd()} upward). Run from a quay workspace root, or pass --root <workspace-root>.`, exitCode: 1 };
  }
  // `--kind` is optional for `live` and only `worker` is covered (the only kind with in-flight worker
  // processes). An explicit other kind is refused rather than silently answered with worker data.
  const kind = typeof flags.kind === "string" ? flags.kind : "";
  if (kind !== "" && kind !== "worker") {
    return { stdout: "", reason: `quay driver live: --kind ${kind} is not covered by this reader (only \`worker\` has in-flight worker processes). Refusing to answer with worker data for a different kind.`, exitCode: 1 };
  }
  const reading = readLiveWorkers(root);
  const out = {
    root: reading.root,
    kind: "worker",
    workerSignal: reading.workerSignal,
    telemetry: reading.telemetry,
    inFlight: reading.inFlight.map(projectInFlight),
  };
  return { stdout: JSON.stringify(out, null, 2) + "\n", reason: null, exitCode: 0 };
}

// ── gap-driver-status-all: one READ-ONLY aggregate for every kind + the serve carrier ────────────
//
// WHY (measured 2026-12-06): a halt/resume session issued SEVEN `driver status` calls across six
// kinds in ~3 minutes, then ran start-drivers twice — the same read six times, one kind at a time.
// This aggregate answers the whole question in one process. It is a VIEW: each kind's row is the
// kernel's existing status object projected onto a stable set of fields (the full object stays under
// `status`), ⛔ it never re-derives a reading the kernel already made.

/** One kind's row in the `quay driver status --all` aggregate. */
export interface DriverStatusAllKind {
  kind: string;
  /** Did the kernel produce a readable status frame for this kind? `false` ⇒ `reason` says why and
   *  every measured field is null (硬规则 3b: "could not read" must not look like "healthy"). */
  evaluated: boolean;
  reason: string | null;
  /** The kind's resident process is alive. */
  alive: boolean;
  /** The resident pid — driver first, else anchor, else supervisor (null when none is running). */
  pid: number | null;
  /** The carrier the kernel reads this kind's records from (null when no carrier exists). */
  carrier: string | null;
  carrier_records: number | null;
  last_record_ts: string | null;
  control: {
    evaluated: boolean;
    halted: boolean | null;
    halted_by: string | null;
    halted_at: string | null;
    reason: string | null;
  };
  /** The kernel's full status object, verbatim — `--all` is a VIEW, ⛔ never a re-derivation. */
  status: Record<string, unknown> | null;
}

/** The `serve` half of the aggregate — `.quay/server.json` read through Core's ONE carrier reader
 *  + the ONE pid-liveness probe. `not-evaluated` (unreadable carrier) is distinct from `not-running`
 *  (no carrier, or a valid carrier naming a dead pid) — 硬规则 3b. */
export interface DriverStatusAllServe {
  carrier: string;
  state: "running" | "not-running" | "not-evaluated";
  evaluated: boolean;
  /** null ⇔ not evaluated (no reading was obtained). */
  alive: boolean | null;
  pid: number | null;
  started_at: string | null;
  services: { name: string; pid: number; host: string; port: number }[];
  reason: string | null;
}

export interface DriverStatusAllDoc {
  schemaVersion: 1;
  root: string;
  kinds: DriverStatusAllKind[];
  serve: DriverStatusAllServe;
  /** gap-model-batch-inventory (GOAL-923 S3): the semantic-warmup plane, projected READ-ONLY.
   *  ⛔ NOT a driver kind — it has no supervisor, no control state and nothing to start/stop; it is
   *  a separate control plane whose current run is reported next to the drivers so ONE read answers
   *  「what is this workspace running?」. `state:"absent"` (nothing frozen yet) is a real reading,
   *  ⛔ never an empty object (硬规则 3b). */
  semantic: ModelBatchRow;
  /** The report plane, same contract as `semantic` (`latest.json` + the newest run manifest). */
  report: ModelBatchRow;
}

function notEvaluatedControl(reason: string): DriverStatusAllKind["control"] {
  return { evaluated: false, halted: null, halted_by: null, halted_at: null, reason };
}

/** First integer among `keys` (the kernel reports driver/anchor/supervisor pids as separate fields;
 *  which one is live depends on the host model). */
function firstInteger(obj: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isInteger(v)) return v;
  }
  return null;
}

/** Project one kernel status result onto an aggregate row. A refused / empty / unparseable result
 *  still produces a row — 硬规则 3b: a kind with NO reading is reported as `evaluated:false`, never
 *  omitted (omission makes "not read" indistinguishable from "healthy and quiet"). */
export function projectStatusAllItem(kind: string, res: DriverRunResult): DriverStatusAllKind {
  if (!res.ok) {
    return {
      kind,
      evaluated: false,
      reason: res.reason ?? `driver status --kind ${kind} was refused`,
      alive: false,
      pid: null,
      carrier: null,
      carrier_records: null,
      last_record_ts: null,
      control: notEvaluatedControl("the kernel never ran"),
      status: null,
    };
  }
  const raw = res.stdout.trim();
  if (raw === "") {
    return {
      kind,
      evaluated: false,
      reason:
        `driver status --kind ${kind} produced no JSON frame (exit ${res.exitCode})` +
        (res.stderr.trim() ? `: ${res.stderr.trim()}` : ""),
      alive: false,
      pid: null,
      carrier: null,
      carrier_records: null,
      last_record_ts: null,
      control: notEvaluatedControl("no status frame"),
      status: null,
    };
  }
  let parsed: Record<string, unknown>;
  try {
    const p: unknown = JSON.parse(raw);
    if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error("not a JSON object");
    parsed = p as Record<string, unknown>;
  } catch (e) {
    return {
      kind,
      evaluated: false,
      reason: `driver status --kind ${kind} produced unparseable output: ${(e as Error).message}`,
      alive: false,
      pid: null,
      carrier: null,
      carrier_records: null,
      last_record_ts: null,
      control: notEvaluatedControl("unparseable status frame"),
      status: null,
    };
  }
  const rawControl = parsed.control;
  const control: DriverStatusAllKind["control"] =
    rawControl && typeof rawControl === "object" && !Array.isArray(rawControl)
      ? (() => {
          const c = rawControl as Record<string, unknown>;
          return {
            evaluated: c.evaluated === true,
            halted: typeof c.halted === "boolean" ? c.halted : null,
            halted_by: typeof c.halted_by === "string" ? c.halted_by : null,
            halted_at: typeof c.halted_at === "string" ? c.halted_at : null,
            reason: typeof c.reason === "string" ? c.reason : null,
          };
        })()
      : notEvaluatedControl("the running kernel reported no control-state reading (older kernel?)");
  return {
    kind,
    evaluated: true,
    reason: null,
    alive: parsed.alive === 1,
    pid: firstInteger(parsed, ["driver_pid", "anchor_pid", "supervisor_pid"]),
    carrier: typeof parsed.carrier_path === "string" ? parsed.carrier_path : null,
    carrier_records: typeof parsed.carrier_records === "number" ? parsed.carrier_records : null,
    last_record_ts: typeof parsed.last_record_ts === "string" ? parsed.last_record_ts : null,
    control,
    status: parsed,
  };
}

/** Read the serve carrier (`.quay/server.json`) for the aggregate. Three-valued on purpose. */
export function projectStatusAllServe(root: string): DriverStatusAllServe {
  const read = readServerState(root);
  if (read.kind === "absent") {
    return {
      carrier: read.path,
      state: "not-running",
      evaluated: true,
      alive: false,
      pid: null,
      started_at: null,
      services: [],
      reason: read.reason,
    };
  }
  if (read.kind === "unreadable") {
    return {
      carrier: read.path,
      state: "not-evaluated",
      evaluated: false,
      alive: null,
      pid: null,
      started_at: null,
      services: [],
      reason: read.reason,
    };
  }
  const alive = pidAlive(read.state.pid);
  return {
    carrier: read.path,
    state: alive ? "running" : "not-running",
    evaluated: true,
    alive,
    pid: read.state.pid,
    started_at: read.state.startedAt,
    services: read.state.services,
    reason: alive
      ? null
      : `${read.path} names pid ${read.state.pid}, which is not alive (stale carrier — the server was killed without a graceful close)`,
  };
}

/** The `quay driver status --all` body — a pure function of (flags, raw argv, resolved root), the
 *  `runDriverLog` / `runDriverLive` pattern. Reuses the kernel's existing status call per kind
 *  (concurrently — `runDriverAsync` exists for exactly this six-kind read) and Core's serve reader. */
export async function runDriverStatusAll(
  flags: Record<string, any>,
  rest: string[],
  root: string | null,
): Promise<{ stdout: string; reason: string | null; exitCode: number }> {
  if (!root) {
    return {
      stdout: "",
      reason: `quay driver status --all: no .quay/config.yml found (searched from ${flags.root ?? process.cwd()} upward). Run from a quay workspace root, or pass --root <workspace-root>.`,
      exitCode: 1,
    };
  }
  const json = resolveJsonFlag(flags);
  if (json == null) {
    return { stdout: "", reason: `quay driver status --all: invalid --format value (only \`json\` is accepted)`, exitCode: 1 };
  }
  // Per-kind child argv: the caller's flags minus `--all` (the kernel does not know it) and minus
  // `--format` (resolveJsonFlag already validated it; the kernel's own flag is `--json`). Every
  // child emits the JSON frame this aggregate parses.
  const childRest: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--all") continue;
    if (a === "--format") {
      i++; // drop the value too (validated above)
      continue;
    }
    childRest.push(a);
  }
  if (!childRest.includes("--json")) childRest.push("--json");
  const items = await Promise.all(
    KINDS.map(async (kind) =>
      // ⚠️ The kernel's argv carries `--kind` in `rest` (runDriverAsync validates the argument but
      // forwards `rest` verbatim) — omitting it silently defaults every child to `promotion`.
      projectStatusAllItem(kind, await runDriverAsync("status", kind, ["--kind", kind, ...childRest], root)),
    ),
  );
  // The two model-batch planes are read IN THIS process (⛔ no kernel delegation: neither has a
  // supervisor, and `semantic warmup`/`report` are Core modules, not `plugin/scripts` kernels).
  // Read-only by construction — `readModelBatchInventory` never writes and never throws.
  const inventory = readModelBatchInventory(root);
  const doc: DriverStatusAllDoc = {
    schemaVersion: 1,
    root,
    kinds: items,
    serve: projectStatusAllServe(root),
    semantic: inventory.semantic,
    report: inventory.report,
  };
  if (json.json) return { stdout: JSON.stringify(doc, null, 2) + "\n", reason: null, exitCode: 0 };
  return { stdout: renderStatusAllText(doc), reason: null, exitCode: 0 };
}

/** Human-readable `status --all`: one line per kind + one for serve. A row with no reading says
 *  NOT-EVALUATED in words (硬规则 3b) instead of printing `halted=false` / `alive=false` for a value
 *  that was never read. */
export function renderStatusAllText(doc: DriverStatusAllDoc): string {
  const lines: string[] = [`driver status --all — root=${doc.root}`];
  for (const it of doc.kinds) {
    if (!it.evaluated) {
      lines.push(`${it.kind}: NOT-EVALUATED — ${it.reason ?? "no reading"}`);
      continue;
    }
    const control = it.control.evaluated
      ? `control.halted=${it.control.halted} control.halted_by=${it.control.halted_by ?? "null"}`
      : `control=NOT-EVALUATED(${it.control.reason ?? "no reading"})`;
    lines.push(
      `${it.kind}: alive=${it.alive} pid=${it.pid ?? "null"} carrier=${it.carrier ?? "null"} ` +
        `carrier_records=${it.carrier_records ?? "null"} last_record_ts=${it.last_record_ts ?? "null"} ${control}`,
    );
  }
  const s = doc.serve;
  lines.push(
    `serve: state=${s.state} alive=${s.alive === null ? "NOT-EVALUATED" : s.alive} pid=${s.pid ?? "null"} ` +
      `carrier=${s.carrier}${s.reason ? ` — ${s.reason}` : ""}`,
  );
  // The two model-batch planes. ⛔ They are printed as `semantic:`/`report:` (not as kinds): a row
  // that looked like a kind would invite `--kind semantic`, which does not exist and must not.
  lines.push(renderModelBatchRow("semantic", doc.semantic));
  lines.push(renderModelBatchRow("report", doc.report));
  return lines.join("\n") + "\n";
}

/** One model-batch row as one line. Every field that could not be measured prints `null` (with the
 *  row's `reasons` appended) — ⛔ never `0` / `false` / a blank, which would read as a measurement
 *  that came back empty (硬规则 3b). `absent` is printed as itself: 「nothing is here」 is a reading. */
export function renderModelBatchRow(label: string, r: ModelBatchRow): string {
  const coverage = r.completed === null || r.total === null ? "null" : `${r.completed}/${r.total}`;
  const head =
    `${label}: state=${r.state} carrier-state=${r.carrierState ?? "null"} ` +
    `runId=${r.runId ?? "null"} latestRunId=${r.latestRunId ?? "null"} ` +
    `job=${r.job ?? "null"} role=${r.role ?? "null"} model=${r.model ?? "null"} ` +
    `completed=${coverage} pid=${r.pid ?? "null"} alive=${r.alive === null ? "null" : r.alive} ` +
    `carrier=${r.carrier}`;
  return r.reasons.length > 0 ? `${head} — ${r.reasons.join("; ")}` : head;
}

/**
 * AC3 (gap-fan-in-instrument-availability-self-check): attach the two fan-in instruments' probe
 * readings to `quay driver status --kind worker`'s output. The reading is a FACT and ⛔ never a control
 * signal — it changes no exit code, and ⛔ must not be read as "the driver will refuse something"
 * (record only, never intercept; the ruling and its why live on ff-merge.ts's probeInstruments).
 *
 * `scriptsDir` = the resolved KERNEL's own dir — the same dir `resolveKernelScriptsDir()` hands the
 * mechanical fan-in — so the reading answers "can THIS installation resolve its instruments", not "does
 * the workspace happen to carry a copy". `root` = the workspace root `status` was resolved against: the
 * tree a fan-in of this workspace would classify against.
 *
 * `--json` output is merged in place (parsed, then re-serialized) so machine readers still see ONE
 * object; any non-JSON output gets the two readings appended as text lines.
 */
export function withInstrumentReadings(stdout: string, root: string, scriptsDir: string): string {
  let probe: InstrumentProbe;
  try {
    probe = probeInstruments(root, scriptsDir);
  } catch (e) {
    // probeInstruments is structurally throw-free; if it ever throws, say NOT-evaluated (hard rule 3b)
    // rather than swallow it into a reading shaped like "available".
    const detail = `probe threw: ${(e as Error)?.message ?? String(e)}`;
    probe = { classifier: { evaluated: false, detail }, reaper: { evaluated: false, detail } };
  }
  const line = (name: string, r: InstrumentReading): string =>
    `instruments: ${name} evaluated=${r.evaluated ? 1 : 0} — ${r.detail}`;
  const trimmed = stdout.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return JSON.stringify({ ...parsed, instruments: probe }) + "\n";
      }
    } catch { /* not JSON after all — fall through to the text arm */ }
  }
  const prefix = stdout === "" || stdout.endsWith("\n") ? stdout : stdout + "\n";
  return prefix + line("classifier", probe.classifier) + "\n" + line("reaper", probe.reaper) + "\n";
}

/** AC3 (gap-fan-in-instrument-availability-self-check): the two fan-in instruments are a worker-kind
 *  concern (its mechanical fan-in is their only consumer) — attach their readings to `status` for
 *  `worker` only. ⛔ stdout only: the probe never changes the command's success (exitCode untouched).
 *
 *  ⛔ CLI-only (GOAL-033/AC-350): this decoration used to be applied inside `runDriver` /
 *  `runDriverAsync`; those moved to core-root (`../driver-control.ts`), which ⛔ must not import
 *  `../fan-in/`. `handleDriver` therefore applies it here, on the kernel's RAW stdout, reusing the
 *  `root`/`kernelPath` that the SAME spawn resolution already returned (⛔ no second resolution).
 *  ⚠️ `cli/server.ts` and `serve-sessions.ts` read the raw stdout — they parse named fields only and
 *  never read `instruments`, so dropping the decoration on those two paths is unobservable. */
function withWorkerInstrumentReadings(
  verb: string,
  kind: string | undefined,
  stdout: string,
  root: string,
  kernelPath: string,
): string {
  return verb === "status" && kind === "worker"
    ? withInstrumentReadings(stdout, root, path.dirname(kernelPath))
    : stdout;
}
