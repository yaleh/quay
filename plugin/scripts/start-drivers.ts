// start-drivers.ts — `quay driver start --kind promotion` + `quay driver start --kind worker` +
// `quay driver start --kind outer` + `quay driver start --kind goal` + `quay serve` wrapped into
// ONE idempotent in-session call.
// (tasks/gap-skill-start-drivers-webserver — SPEC-tmux-retirement-2026-09-03 §1.4 Layer 3b 第④步)
//
// The drivers skill (`plugin/skills/drivers/SKILL.md`) delegates to this executable rather than
// repeating the idempotent-start loop inline — the same delegate pattern as the init skill →
// `quay-init.sh` (a second copy of the start logic is exactly the drift this repo keeps removing).
//
// What it does (idempotent — safe to run twice):
//   - For each driver kind (promotion, worker, outer, goal): `quay driver status --kind <kind> --json` says
//     `alive: 1` ⇒ skip; otherwise `quay driver start --kind <kind> --root <root>`. The driver
//     kernel (driver-runtime.ts startKind) is itself idempotent (`already-running`), so a race
//     between two invocations cannot double-spawn — the status pre-check is a fast path, not the
//     only guard.
//   - For the web server this script performs NO pre-flight liveness probe at all
//     (gap-serve-same-root-admission-lock): it SPAWNS `quay serve` and reads the verdict from the
//     child itself. The child owns a same-root admission lock (`.quay/server.lock`) and either binds
//     (exit-less, carrier published ⇒ `started`) or REFUSES because a live host already owns this
//     root (exit 0 + a machine-readable marker on stdout ⇒ `already-running`). ⛔ A `GET /` probe
//     used to answer "is something there", and that answer was WRONG in the case that motivated this
//     change: an unrelated process squatting the hardcoded port answered 200, so the script reported
//     "already running" for a server that was not ours. There is exactly ONE admission judge now
//     (the lock, inside the host), and it is not duplicated here.
//   - The STALENESS decision is unchanged and still lives HERE (it is an orchestration policy, not
//     an admission judgment): once the child reports `already-running`, the live host is identified
//     from `.quay/server.json` (its pid + its web port — the default port is now kernel-assigned, so
//     the carrier is the only place the port is knowable) and `GET /health` decides
//     fresh / stale / not-evaluated. STALE ⇒ RELOAD (SIGTERM that host, wait for its PID to die, then
//     spawn a fresh one). ⛔ gap-serve-stale-signal-has-no-consumer: before that task, "reachable" WAS
//     the whole decision, so a live-but-stale server was skipped forever and kept serving pre-fix code
//     until a human restarted it by hand — measured twice (2026-08-23: 8.5h stale, 11 UI tasks
//     invisible; 2026-09-14: 3h+ stale, AC-179 criterion verdict oscillating 6/20). The detector that
//     reports `stale:true` has existed since gap-webui-server-stale-code-no-restart-detection
//     (2026-08-23, `packages/quay/src/serve/serve.ts:229 computeStaleStatus`); what was missing is a
//     CONSUMER, and this script owns the only decision point that decides whether a server runs.
//     `quay serve` has no supervisor (unlike the drivers), so backgrounding — and now reloading — is
//     THIS script's job, not a second copy of the driver supervisor.
//   - A `/health` that cannot be reached / parsed / carries no boolean `stale` is NOT-EVALUATED: a
//     SEPARATE value from "fresh" (硬規則 3b — a reading we could not take must not share a shape
//     with a passing one) and never silently "stale" either (⛔ no restart on a reading we could not
//     take). It is reported loudly on stderr and as `serve.staleness = "not-evaluated"` in `--json`.
//   - Failure paths are RELAYED, never swallowed: `quay driver start` exiting non-zero (halted —
//     "clear the halt first with: quay driver resume", or worktree-root rejection, or a missing
//     config) has its stderr forwarded verbatim and this script exits non-zero with the same
//     reason. This is 硬规则 3b: a "read-unable" state must not look like success.
//   - WHICH quay CLI gets invoked is itself reported, and a CLI that could not be EXECUTED at all
//     (spawnSync `error`/`status === null` — ENOENT/EACCES/timeout) is reported as such, naming the
//     argv0 and argv that were attempted. Before gap-start-drivers-cli-resolve-blind-to-vendor-
//     layout-and-swallows-enoent this was the one failure the `status !== 0` test could not see:
//     `status` is `null` for a never-started process, the relay forwarded an empty stderr, and the
//     script exited 1 with zero diagnostic bytes — indistinguishable from "could not read".
//
// Run:
//   node --experimental-strip-types plugin/scripts/start-drivers.ts [--root <path>] [--host <ip>]
//     [--port <p>] [--cli <path>] [--serve-timeout <ms>] [--json]
//
//   ⛔ `--host` / `--port` are OPTIONAL and are FORWARDED only when given
//   (gap-serve-binding-defaults-three-copies-to-one-definition-point): when omitted, the spawned
//   `quay serve` resolves both through the ONE definition point
//   (packages/quay/src/serve/serve-binding.ts — `.quay/config.yml` `serve:` section, else the single
//   declared fallback, port 0 =「让内核分配临时端口」). Only pass `--port` to pin a host to an exact
//   port (a deployment that must be addressable at a fixed number); the pinned value is then honored
//   exactly and a real collision fails loudly.

import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
// The serve host's log routing (`.quay/serve.log` + the `stdio` that appends to it) is
// SINGLE-SOURCED in Core — gap-server-host-spawn-discards-stdio-while-start-drivers-logs-to-serve-log:
// this file's `startServe` and `packages/quay/src/cli/server.ts`'s `spawnHost` are the two spawn
// sites of the SAME host, and they used to disagree (this one logged; that one `stdio: "ignore"`,
// so a host started via `quay server …` died leaving no cause anywhere). ⛔ One implementation, not
// two copies (硬规则 5b). This is a FORWARD plugin→packages edge: esbuild (build-plugin-dist,
// bundle:true) INLINES it into the shipped `dist/start-drivers.js`, so "the installed bundle is
// self-contained" and "there is one implementation" are not in conflict.
import { openServeLog, SERVE_LOG_UNAVAILABLE } from "../../packages/quay/src/serve/serve-log.ts";
// The host's OWN cgroup scope (gap-serve-host-spawned-in-caller-session-cgroup-dies-when-cloudcli-
// restarts): `detached:true` leaves the session but ⛔ not the cgroup, so a host started here from a
// CloudCLI session died when that session's scope was stopped. The argv construction + availability
// probe are SINGLE-SOURCED in Core (`packages/quay/src/systemd-scope.ts`) — the SAME implementation
// `packages/quay/src/cli/server.ts:spawnHost` uses, and the same one the driver anchor delegates to.
// ⛔ Neither this file nor server.ts spells a `systemd-run` argv of its own (硬规则 5b).
import { resolveServeEnvelope, scopeLaunchArgv, serveScopeUnavailableReport } from "../../packages/quay/src/systemd-scope.ts";
// ⚠️ The ONE plugin/scripts sibling import. The direct-entry guard at the bottom is still INLINED
// (that is what this file's own note protects: the guard must not drag a sibling dependency in), and
// the reason it is safe HERE is mechanical, not stylistic: `gate-script-base.ts` is already a member
// of the derived laydown set (packages/quay/src/init.ts `deriveLoopScriptsOnce`, source (c) — its
// explicit list), so importing a parser from it adds NO new file to any laid-down or shipped set.
// The alternative — keep a private generic flag loop forever — is the duplication this task exists
// to remove (semantic-dedup-scan `parseargs-handrolled-residuals`).
import { parseArgs as baseParseArgs } from "./gate-script-base.ts";
// ⛔ The install tiers are NOT re-derived here: `resolve-quay-cli.ts` is the ONE fact source for
// "where is quay installed" (tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout). A fifth
// copy of the layout knowledge is exactly the drift this repo keeps removing (硬规则 5b).
import { resolveQuayCli } from "./resolve-quay-cli.ts";
// The serve host's in-memory ceiling (`NODE_OPTIONS=--max-old-space-size=…`) is SINGLE-SOURCED in the
// Core leaf `packages/quay/src/serve/serve-heap-cap.ts` — the SAME implementation this host's other spawn
// site (`packages/quay/src/cli/server.ts:spawnHost`) uses
// (`.quay/routine-findings.jsonl` finding `serveheapcapmb-cross-layer-copy`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1791821278116`). This file used to keep a
// byte-identical local copy, justified as "the kernel does not reach into Core for a constant" — a
// justification this very file had already falsified sixteen lines above (serve-log.ts +
// systemd-scope.ts), and `4096`/`512`/`5` are incident-derived POLICY, not a leaf constant: two
// copies can retune apart while each still looks correct (硬规则 5b).
//
// ⛔ NOT `packages/quay/src/cli/server.ts` (the finding's suggested target): that module statically
// reaches the whole serve host, and esbuild (bundle:true) would INLINE it here — measured 2026-10-13,
// `dist/start-drivers.js` 32,143 B → 784,043 B (24×). The LEAF is the established shape for a helper
// both spawn sites need (serve-log.ts / systemd-scope.ts), and it carries node builtins only.
import { withServeHeapCap } from "../../packages/quay/src/serve/serve-heap-cap.ts";
// The pid-liveness probe is SINGLE-SOURCED in the kernel leaf `packages/quay/src/kernel/pid-alive.ts`
// (`.quay/routine-findings.jsonl` finding `pid-alive-three-copies`, routine `semantic-dedup-scan`,
// runId `semantic-dedup-scan-1792647604889`). This file used to keep its own copy, justified as
// "a zero-closure-deps direct entry may not import the single source" — that justification was false
// (the imports above are exactly such imports). It was NOT fixable by importing
// `core/server-state.ts`: esbuild would inline that module's whole closure into
// `dist/start-drivers.js`. The LEAF is the established shape for a helper both sides need
// (serve-log.ts / systemd-scope.ts / serve-heap-cap.ts), and it imports nothing.
import { pidAlive } from "../../packages/quay/src/kernel/pid-alive.ts";

const DRIVER_KINDS = ["promotion", "worker", "outer", "goal"] as const;
// ⛔ This file declares NO web bind default — not the host, not the port
// (gap-serve-binding-defaults-three-copies-to-one-definition-point). It used to seed the parser with
// all-interfaces + port 0 and then write `--port <n>` into EVERY spawned host's cmdline; that
// unconditional `--port 0` is the mechanism behind the seventeen
// `…criterion-cmdline-port-literal-stale` gaps, whose criteria derived a live address from a literal
// that was structurally always 0. The serve binding now has ONE definition point —
// `packages/quay/src/serve/serve-binding.ts` — reached by the spawned `quay serve` itself, so this script
// only FORWARDS a flag the operator actually named. That is also why it still needs no `.quay/config.yml`
// read (the binding is resolved by the CHILD, so nothing here has to close over the config reader).
const DEFAULT_SERVE_TIMEOUT_MS = 30000;
/** `GET /health` budget. Short: this is a local freshness read, not a build. */
const HEALTH_PROBE_TIMEOUT_MS = 2000;
/** How long to wait for a SIGTERM'd serve host's PID to die before giving up (reported, not
 *  swallowed — "could not stop it" must never read as "stopped"). */
const SERVE_STOP_TIMEOUT_MS = 10000;

/** The marker `quay serve` prints on stdout when its same-root admission lock refused the start.
 *  ⚠️ Deliberately duplicated with `packages/quay/src/serve/serve.ts:SERVE_ADMISSION_REFUSED_MARKER` —
 *  the kernel keeps its own copy rather than importing Core for a string literal. Both copies must
 *  move together; the `self=<pid>` field is what binds a marker line to the spawn that produced it. */
export const SERVE_ADMISSION_REFUSED_MARKER = "quay-serve-admission-refused";

/** The exact JSON the `quay driver status --json` emits; we read only `alive` (AC139-3). */
export interface DriverStatus {
  kind?: string;
  supervisor_pid?: number | null;
  driver_pid?: number | null;
  supervisor_alive?: number;
  driver_alive?: number;
  alive?: number;
  running?: number;
  carrier_path?: string;
  carrier_records?: number;
  last_record_ts?: string | null;
}

/** Parse `quay driver status --json` stdout → { alive, parsed }. `parsed:false` = could not read
 *  (硬规则 3b: a read-unable status is a SEPARATE value from "not alive"). */
export function parseDriverStatus(stdout: string): { alive: boolean; parsed: boolean } {
  const trimmed = String(stdout ?? "").trim();
  if (!trimmed) return { alive: false, parsed: false };
  try {
    const obj = JSON.parse(trimmed) as DriverStatus;
    if (typeof obj === "object" && obj !== null && "alive" in obj) {
      return { alive: obj.alive === 1 || obj.alive === true, parsed: true };
    }
    return { alive: false, parsed: false };
  } catch {
    return { alive: false, parsed: false };
  }
}

/** Walk up from `startDir` for `.quay/config.yml` (mirrors packages/quay/src/config.ts findConfig —
 *  the workspace root is the parent of the parent of that file). */
export function resolveWorkspaceRoot(startDir: string): string | null {
  let dir = path.resolve(startDir);
  for (;;) {
    if (fs.existsSync(path.join(dir, ".quay", "config.yml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** The plugin root that hosts this script — i.e. the directory of the form
 *  `<plugin-root>/scripts/start-drivers.ts`. `CLAUDE_PLUGIN_ROOT` (harness-provided) wins when
 *  set: an explicit answer beats a derived guess, and a harness that names a root is authoritative
 *  even when the bundle is not there (we then report "not found", we do not silently probe a
 *  different tree). Otherwise derive it from this file's own location, which needs no env at all.
 *  Returns null only when neither source yields a path.
 *
 *  ⛔ INSTALLED PACKAGES ARE `<plugin-root>/scripts/dist/start-drivers.js`, NOT `…/scripts/…`
 *  (tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout). The old `basename(dir) !== "scripts"
 *  ⇒ null` test was structurally blind to every install layout — the agy package
 *  (`~/.gemini/config/plugins/quay/scripts/dist/`) and the Codex one
 *  (`~/.codex/plugins/cache/quay-local/quay/<v>/scripts/dist/`) both put the entry one level deeper
 *  — so the vendor branch was skipped on exactly the hosts that have no source tree, and the script
 *  fell through to a PATH lookup that can only fail. `dist/` is the BUILD OUTPUT directory of
 *  `scripts/`, so walking up past it recovers the same plugin root the source layout yields. */
export function resolvePluginRoot(
  env: NodeJS.ProcessEnv = process.env,
  scriptUrl: string = import.meta.url,
): string | null {
  const fromEnv = env.CLAUDE_PLUGIN_ROOT;
  if (typeof fromEnv === "string" && fromEnv.trim() !== "") return path.resolve(fromEnv.trim());
  const scriptPath = scriptUrl.startsWith("file:") ? fileURLToPath(scriptUrl) : scriptUrl;
  let dir = path.dirname(path.resolve(scriptPath));
  while (path.basename(dir) === "dist") dir = path.dirname(dir); // installed: <plugin-root>/scripts/dist/
  if (path.basename(dir) !== "scripts") return null; // not the <plugin-root>/scripts/ layout
  return path.dirname(dir);
}

export interface CliResolveOptions {
  /** Plugin root to probe for the bundled vendor CLI. `undefined` ⇒ derive it (env, then this
   *  file's own path); `null` ⇒ no plugin root, so skip the vendor branch entirely (test seam). */
  pluginRoot?: string | null;
  env?: NodeJS.ProcessEnv;
  /** Home directory for tier ④ (the install record / stable dist). Default `os.homedir()`; a test
   *  seam so the tier can be pointed at an EMPTY home instead of the machine's real one. */
  homeDir?: string;
}

/** Which rung of the ladder produced the invocation — enumerated, so a log line can say whether
 *  the third-party project is running the CLI its install record pins or the stable dist. */
export type CliSource = "explicit" | "source-tree" | "plugin-vendor" | "install-record" | "stable-dist";

export interface CliEntry {
  /** The file that is actually executed. A PATH, not a boolean: it is the thing that must EXIST,
   *  and "resolved" is not checkable for staleness while a path is (硬规则 3 — this is the value
   *  `--print-cli` publishes and the two verify gates assert on). */
  entry: string;
  argv0: string;
  args: string[];
  source: CliSource;
}

/**
 * The CODE-ROOT half of the ladder — every branch that answers "which quay does the tree I was
 * handed contain?", and nothing else:
 *
 *   ① explicit `--cli` > ② source-tree `<root>/packages/quay/bin/quay.ts` (dev checkout) >
 *   ③ bundled `<plugin-root>/vendor/quay/dist/quay.js` (quay-init's upgrade-channel layout —
 *      the provider path points at `<plugin-root>/vendor/quay-native`, so the CLI bundle is a
 *      sibling and NOT on PATH)
 *
 *  ⛔ There is deliberately NO PATH fallback: `quay` on PATH may be a different build with
 *  different verbs and different `.quay/` semantics, so "I could not tell" must not be laundered
 *  into "I ran some quay" (硬规则 3b). `null` is the not-evaluated answer.
 *
 *  ⛔ The INSTALL tiers (Claude Code install record, stable dist) are NOT here: this function
 *  answers ONLY for the code root it was given, which is what `meta-driver.ts`'s `goalCliResolvable`
 *  needs (a fixture root must be able to resolve to nothing). The script's full ladder is
 *  `resolveStartDriversCli` below.
 */
function resolveCodeRootCli(
  root: string,
  explicitCli: string | undefined,
  opts: CliResolveOptions,
): CliEntry | null {
  if (typeof explicitCli === "string" && explicitCli.trim() !== "") {
    const p = path.resolve(explicitCli);
    if (p.endsWith(".ts")) return { entry: p, argv0: process.execPath, args: ["--experimental-strip-types", p], source: "explicit" };
    return { entry: p, argv0: process.execPath, args: [p], source: "explicit" };
  }
  const srcTs = path.join(root, "packages", "quay", "bin", "quay.ts");
  if (fs.existsSync(srcTs)) {
    return { entry: srcTs, argv0: process.execPath, args: ["--experimental-strip-types", srcTs], source: "source-tree" };
  }
  const pluginRoot = opts.pluginRoot === undefined ? resolvePluginRoot(opts.env) : opts.pluginRoot;
  if (pluginRoot) {
    const vendorJs = path.join(pluginRoot, "vendor", "quay", "dist", "quay.js");
    if (fs.existsSync(vendorJs)) {
      return { entry: vendorJs, argv0: process.execPath, args: [vendorJs], source: "plugin-vendor" };
    }
  }
  return null;
}

/** Resolve how to invoke the `quay` CLI. See `resolveCodeRootCli` for the branches; returns
 *  `null` when none of them applies (⛔ never a PATH substitution). */
export function resolveCliInvocation(
  root: string,
  explicitCli?: string,
  opts: CliResolveOptions = {},
): { argv0: string; args: string[] } | null {
  const e = resolveCodeRootCli(root, explicitCli, opts);
  return e === null ? null : { argv0: e.argv0, args: e.args };
}

/**
 * The FULL ladder this script runs — the code-root half, then tier ④: the CLI **fact source**
 * `plugin/scripts/resolve-quay-cli.ts` (install record → stable dist), which is the ONE place that
 * knows where quay is installed (`docs/references/external-consumer-cli-location.md`). ⛔ Not a
 * fifth parser: an installed package (`~/.gemini/config/plugins/quay/scripts/dist/start-drivers.js`,
 * `~/.codex/plugins/cache/quay-local/quay/<v>/scripts/dist/`) has neither `packages/` nor
 * `vendor/`, and the stable dist at `~/.local/share/quay/quay.js` is what the skills' host tables
 * already promise for those hosts. Delegating is what keeps that promise from rotting.
 */
export function resolveStartDriversCli(
  root: string,
  explicitCli?: string,
  opts: CliResolveOptions = {},
): CliEntry | null {
  const fromCodeRoot = resolveCodeRootCli(root, explicitCli, opts);
  if (fromCodeRoot !== null) return fromCodeRoot;
  const r = resolveQuayCli({ projectDir: root, homeDir: opts.homeDir });
  if (r.state !== "resolved") return null;
  // The record's `bin/quay` is a +x shim ⇒ exec it directly; a bare `vendor/.../quay.js` (or the
  // stable dist when it lost +x) is a JS module ⇒ run it with this Node.
  if (r.cli !== null && r.cliExecutable === true) {
    return { entry: r.cli, argv0: r.cli, args: [], source: r.tier === "stable-dist" ? "stable-dist" : "install-record" };
  }
  const js = r.bundle ?? r.cli;
  if (js === null) return null;
  return { entry: js, argv0: process.execPath, args: [js], source: r.tier === "stable-dist" ? "stable-dist" : "install-record" };
}

/** Human-readable one-liner for a resolved invocation (used for the stderr self-report). */
export function formatInvocation(inv: { argv0: string; args: string[] }): string {
  return [inv.argv0, ...inv.args].join(" ");
}

export interface CliFailure {
  /** `spawn` = the process never started (ENOENT/EACCES/ETIMEDOUT); `signal` = killed by a signal;
   *  `exit` = it ran and exited non-zero. */
  kind: "spawn" | "signal" | "exit";
  code: string;
  message: string;
}

/** Classify a spawnSync result. Returns null when the CLI ran and exited 0.
 *
 *  The `status === null` case is the whole point: a process that never started has NO exit status,
 *  so a `status !== 0` test is true for it but carries no reason — the caller then relays an empty
 *  stderr and reports nothing (硬规则 3b: read-unable must not share a shape with "plain failure"). */
export function classifyCliFailure(res: {
  status?: number | null;
  signal?: NodeJS.Signals | null;
  error?: (Error & { code?: string }) | null;
}): CliFailure | null {
  if (res.error) {
    const code = res.error.code ?? "SPAWN-ERROR";
    return { kind: "spawn", code, message: res.error.message ?? String(res.error) };
  }
  if (res.status === null || res.status === undefined) {
    if (res.signal) return { kind: "signal", code: String(res.signal), message: `killed by signal ${res.signal}` };
    return { kind: "spawn", code: "NO-STATUS", message: "the process produced no exit status and no error" };
  }
  if (res.status !== 0) return { kind: "exit", code: String(res.status), message: `exit status ${res.status}` };
  return null;
}

/** The stderr block for a failed CLI call, or null when it succeeded. Always names the argv0 and
 *  the full argv so a third-party operator can see WHICH quay was attempted. */
export function formatCliFailure(
  inv: { argv0: string; args: string[] },
  res: { status?: number | null; signal?: NodeJS.Signals | null; error?: (Error & { code?: string }) | null },
): string | null {
  const fail = classifyCliFailure(res);
  if (!fail) return null;
  const lines = [`start-drivers: the quay CLI did not run successfully (${fail.kind}).`];
  lines.push(`  argv0: ${inv.argv0}`);
  lines.push(`  argv:  ${formatInvocation(inv)}`);
  if (fail.kind === "spawn") {
    lines.push(`  error: ${fail.code}${fail.message ? ` — ${fail.message}` : ""}`);
    lines.push(
      `  hint:  pass --cli <path-to-quay.js|quay.ts>, put \`quay\` on PATH, or install the plugin ` +
      `bundle at <plugin-root>/vendor/quay/dist/quay.js`,
    );
  } else if (fail.kind === "signal") {
    lines.push(`  signal: ${fail.code}`);
  } else {
    lines.push(`  exit status: ${fail.code}`);
  }
  return lines.join("\n") + "\n";
}

/** Run the resolved CLI synchronously; returns the raw spawnSync result (stdout/stderr/status). */
export function runCli(
  inv: { argv0: string; args: string[] },
  cmdArgs: string[],
  opts: { cwd?: string; timeoutMs?: number } = {},
) {
  return spawnSync(inv.argv0, [...inv.args, ...cmdArgs], {
    encoding: "utf8",
    cwd: opts.cwd,
    env: process.env,
    timeout: opts.timeoutMs ?? 60000,
  });
}

/** What to do about the web server, given (a) the verdict the HOST PROCESS returned and (b) — only
 *  when a live host was reported — the staleness reading of that host's `/health`.
 *
 *  ⚠️ This REPLACES the old `planActions` (gap-serve-same-root-admission-lock): that function's
 *  only production caller was the serve decision, and its `startServe` field was computed from a
 *  `GET /` pre-probe that no longer exists. Its four driver fields were never read by anything (the
 *  driver loop uses `aliveByKind` directly), so keeping it would leave a pure decision function that
 *  decides nothing behind — deleted rather than kept as decoration.
 *
 *  Pure, and pinned by the unit tests, because this is the ONE decision point that decides whether a
 *  server runs: the two inputs are readings, the output is the action.
 *
 *  `staleness` is three-valued and only one of the three is a boolean:
 *    · `true`  — evaluated: the running code is STALE ⇒ reload (stop the host, spawn a fresh one)
 *    · `false` — evaluated: the running code is FRESH ⇒ leave it alone
 *    · `null`/`undefined` — NOT-EVALUATED (no carrier to identify the host /health unreadable)
 *      ⇒ leave it alone. ⛔ An unevaluated reading must NOT become a restart (硬規則 3b: a reading we
 *      could not take must not be laundered into an action that looks like a verdict); the caller
 *      reports the not-evaluated case as its own literal.
 *
 *  `admission` is the child's own verdict: `started` ⇒ this run bound a fresh host (nothing to
 *  decide); `already-running` ⇒ a live host owns this root, so the only remaining question is
 *  whether its code is stale. */
export function planServeAction(opts: {
  admission: "started" | "already-running";
  staleness?: boolean | null;
}): "started" | "already-listening" | "reload" {
  if (opts.admission === "started") return "started";
  return opts.staleness === true ? "reload" : "already-listening";
}

// ── Stale-serve consumption (gap-serve-stale-signal-has-no-consumer) ──────────────────────────
// The signal (`GET /health` → `stale`) is read over HTTP rather than by importing
// `packages/quay/src/serve/serve.ts`: this script lays down as a self-contained plugin entry (rule (a),
// zero closure deps — see the direct-entry guard at the bottom), so a cross-layer source import
// would break the laydown. HTTP is also the same seam the AC-179 criterion itself uses.

/** The staleness reading of a LISTENING server. `evaluated: false` ⇒ every `stale`-shaped answer is
 *  NOT-EVALUATED (硬規則 3b) — it is never reported as, or treated as, "fresh". */
export interface ServeStaleness {
  /** true = `/health` answered with a boolean `stale`; false = it did not (see `reason`). */
  evaluated: boolean;
  /** Only meaningful when `evaluated`; true = the process is running code older than the code on disk. */
  stale: boolean | null;
  /** Machine-readable token naming WHY it was not evaluated; null when evaluated. */
  reason: string | null;
  /** The repo the SERVER measured, relayed verbatim from `/health` (`anchorRepo`); null when the
   *  server did not name one. Relayed so the operator can verify WHICH repo a "fresh" verdict is
   *  about instead of taking it on faith (gap-serve-staleness-anchors-consumer-not-dist). */
  anchorRepo: string | null;
}

/** `GET /health` → the three-valued staleness reading. Never throws: every failure mode becomes
 *  `{ evaluated: false, stale: null, reason }` with a distinguishing token, so "could not read" is a
 *  SEPARATE value from "read, and it says fresh" (硬規則 3b). */
export function probeServeStaleness(
  host: string,
  port: number,
  timeoutMs = HEALTH_PROBE_TIMEOUT_MS,
): Promise<ServeStaleness> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: ServeStaleness) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const notEvaluated = (reason: string, anchorRepo: string | null = null): ServeStaleness =>
      ({ evaluated: false, stale: null, reason, anchorRepo });
    const req = http.request({ host, port, path: "/health", method: "GET", timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(Buffer.from(c)));
      res.on("end", () => {
        // ⛔ Any status other than 200 is "this is not a health answer", not "healthy".
        if (res.statusCode !== 200) return finish(notEvaluated(`http-${res.statusCode ?? "?"}`));
        let obj: unknown;
        try {
          obj = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return finish(notEvaluated("unparseable-body"));
        }
        if (typeof obj !== "object" || obj === null) return finish(notEvaluated("body-not-an-object"));
        const body = obj as { stale?: unknown; anchorRepo?: unknown; reason?: unknown };
        // The anchor is a REPORTED field, never an inferred one. A server that does not send it (or
        // sends a non-string) is relayed as null — this script does not guess which repo was read.
        const anchorRepo = typeof body.anchorRepo === "string" && body.anchorRepo !== "" ? body.anchorRepo : null;
        const stale = body.stale;
        if (typeof stale === "boolean") return finish({ evaluated: true, stale, reason: null, anchorRepo });
        // The server itself says it could not determine (its own 硬規則 3b value) — NOT "fresh".
        // Its OWN named reason (if it sent one) is appended, so an operator can tell `anchor-not-a-repo`
        // from `no-quay-commit` without opening the server's process.
        if (stale === null) {
          const serverReason = typeof body.reason === "string" && body.reason !== "" ? `:${body.reason}` : "";
          return finish(notEvaluated(`health-says-not-evaluated${serverReason}`, anchorRepo));
        }
        return finish(notEvaluated(stale === undefined ? "no-stale-field" : "stale-not-boolean", anchorRepo));
      });
      res.on("error", () => finish(notEvaluated("response-error")));
    });
    req.on("error", () => finish(notEvaluated("unreachable")));
    req.on("timeout", () => {
      req.destroy();
      finish(notEvaluated("timeout"));
    });
    req.end();
  });
}

/** The host pid named by `.quay/server.json` — the carrier `quay serve` writes about ITSELF
 *  (`packages/quay/src/serve/server-state.ts`). Three-valued on purpose (硬規則 3b): an unreadable carrier
 *  must not read as "no server", and "absent" must not read as "unreadable" — the caller acts
 *  differently on each.
 *
 *  ⛔ Not `.quay/serve.pid`: that file is written by THIS script's own spawn and goes stale the moment
 *  a host is started any other way (measured 2026-09-14: `.quay/serve.pid` = 2382532, long dead, while
 *  the live host was 3373657 and correctly named in `.quay/server.json`). Killing a stale pid file is
 *  how a reload becomes a no-op. */
export function readServeHostPid(
  root: string,
): { state: "present"; pid: number; startedAt: string | null; host: string | null; port: number | null } | { state: "absent" } | { state: "unreadable"; reason: string } {
  const p = path.join(root, ".quay", "server.json");
  let raw: string;
  try {
    raw = fs.readFileSync(p, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { state: "absent" };
    return { state: "unreadable", reason: `read-failed:${code ?? "?"}` };
  }
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return { state: "unreadable", reason: "unparseable" };
  }
  const pid = (obj as { pid?: unknown } | null)?.pid;
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return { state: "unreadable", reason: "no-usable-pid" };
  const startedAt = typeof (obj as { startedAt?: unknown }).startedAt === "string" ? (obj as { startedAt: string }).startedAt : null;
  // The `web` face's port — the ONLY knowable address of the host now that the default port is
  // kernel-assigned, so /health can be read back from it. `null` when the carrier names no usable
  // web entry: that is a NOT-EVALUATED staleness reading (own literal), never port 0 / never a guess.
  const services = (obj as { services?: unknown }).services;
  const webEntry = Array.isArray(services)
    ? (services as Array<{ name?: unknown; host?: unknown; port?: unknown }>).find((s) => s && s.name === "web")
    : undefined;
  const port = webEntry && typeof webEntry.port === "number" && Number.isInteger(webEntry.port) && webEntry.port > 0
    ? webEntry.port
    : null;
  // The bind host the host ITSELF recorded at listen time — the reading a caller that forwarded no
  // `--host` needs (it has no flag value of its own to report). null = the carrier did not name a
  // usable one; never a guess, never a hardcoded fallback (this file declares no host default).
  const host = webEntry && typeof webEntry.host === "string" && webEntry.host.trim() !== "" ? webEntry.host : null;
  return { state: "present", pid, startedAt, host, port };
}

/** SIGTERM the serve host, then wait for ITS PID to die. Discriminated result — "could not stop it"
 *  is NEVER reported as "stopped" (硬規則 3b); the caller must not spawn a replacement on top of a
 *  host that is still running.
 *
 *  Why PID death and not "the port stopped answering" (gap-serve-same-root-admission-lock): the port
 *  was a PROXY for 「宿主结束了」, and it is a proxy that goes stale in both directions — with an
 *  ephemeral-port default the caller would not even know which port to watch, an unrelated process
 *  holding that port would look like "still running", and a host that released its listener while
 *  staying alive would look like "stopped". `pidAlive` is the direct reading of the thing we act on.
 *  It is also what makes the new host's own stale-lock reclaim compatible with this wait: by the time
 *  we spawn, the old pid is gone, so a lock it left behind is unambiguously reclaimable. */
export async function stopServeHost(
  pid: number,
  timeoutMs = SERVE_STOP_TIMEOUT_MS,
): Promise<{ state: "stopped" | "still-alive" | "kill-failed"; error?: string }> {
  try {
    process.kill(pid, "SIGTERM");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // ESRCH = the pid is already gone, which IS the wanted end state (idempotent, like every other
    // action here). Any other errno is a real failure to stop it.
    if (code === "ESRCH") return { state: "stopped" };
    return { state: "kill-failed", error: code ?? String(err) };
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!pidAlive(pid)) return { state: "stopped" };
    await sleep(200);
  }
  return { state: "still-alive" };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ServeStartResult {
  state: "started" | "already-running" | "exited" | "timeout" | "spawn-failed";
  pid?: number;
  exitCode?: number | null;
  /** The port the kernel actually bound, read back from the carrier the child published. Only for
   *  `started`; null when the carrier named no usable web port (the host is up — we just did not
   *  read its port). */
  port?: number | null;
  /** The bind host the child's carrier recorded — the ACTUAL bound host (a direct reading), not the
   *  flag this script forwarded (it may have forwarded none). Only for `started`; null when the
   *  carrier named no usable web host. */
  host?: string | null;
  /** The live host that already owns this root (the admission lock's holder). Only for
   *  `already-running`. */
  holderPid?: number | null;
  /** Set only for `spawn-failed`: the errno of the never-started process (e.g. "ENOENT"). */
  error?: string;
}

/** Did the bytes this spawn appended to the log carry OUR child's admission-refusal marker?
 *
 *  Read from `startOffset` (the log's size BEFORE the spawn) so a marker left by an earlier run in
 *  the same file can never answer for this one, and require `self=<our child pid>` so a concurrent
 *  start-drivers' refusal cannot answer either. Returns the holder pid the marker names, or null. */
export function readAdmissionRefusal(logPath: string, startOffset: number, childPid: number | undefined): { holderPid: number | null } | null {
  if (typeof childPid !== "number") return null;
  let chunk: string;
  try {
    const size = fs.statSync(logPath).size;
    if (size <= startOffset) return null;
    const fd = fs.openSync(logPath, "r");
    try {
      const buf = Buffer.alloc(size - startOffset);
      fs.readSync(fd, buf, 0, buf.length, startOffset);
      chunk = buf.toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
  for (const line of chunk.split("\n")) {
    const at = line.indexOf(SERVE_ADMISSION_REFUSED_MARKER);
    if (at === -1) continue;
    const rest = line.slice(at);
    const self = /self=(\d+)/.exec(rest);
    if (!self || Number(self[1]) !== childPid) continue;
    const holder = /holder=(\d+)/.exec(rest);
    return { holderPid: holder ? Number(holder[1]) : null };
  }
  return null;
}

/** Start `quay serve` detached (setsid-equivalent: spawn(detached)+unref, stdio → log file), write
 *  `.quay/serve.pid`, then wait for the CHILD's OWN verdict.
 *
 *  The verdict is read from two direct quantities, never from a probe this script runs itself:
 *    · the child is alive AND `.quay/server.json` names it (it publishes the carrier only AFTER the
 *      bind succeeded) ⇒ `started`, with the port read back from that carrier;
 *    · the child exited and appended its admission-refusal marker ⇒ `already-running` — a live host
 *      already owns this root. ⛔ Deliberately its OWN state: folding it into `exited` would report
 *      an idempotent no-op as a crash.
 *
 *  `spawn` failures arrive as an async 'error' EVENT, not a throw and not an exit code — without
 *  the listener below an unresolvable argv0 becomes an unhandled 'error' (process-level crash with
 *  a raw stack) or, worse, a silent timeout. Both hide the actual reason, so it is captured into
 *  `state: "spawn-failed"` + `error` and reported by the caller. */
export async function startServe(
  inv: { argv0: string; args: string[] },
  root: string,
  host: string | undefined,
  port: number | undefined,
  timeoutMs: number,
): Promise<ServeStartResult> {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  // ONE implementation of the log routing, shared with `packages/quay/src/cli/server.ts:spawnHost`
  // (⛔ this used to be a second copy with its own silent /dev/null fallback). The offset is taken
  // before the spawn: only OUR child's appended bytes are read back for the admission verdict.
  const log = openServeLog(root);
  const logPath = log.path;
  const startOffset = log.startOffset;
  if (log.unavailable) {
    // ⛔ 不静默 (硬规则 3b): without the log, `readAdmissionRefusal` cannot see the child's refusal
    // marker, so an `already-running` verdict degrades to `exited`. That degradation is REPORTED —
    // an operator reading a bare "exited" must be able to tell it apart from "the log said so".
    process.stderr.write(
      `${SERVE_LOG_UNAVAILABLE}: cannot open ${logPath} (${log.reason}) — the host's stdout/stderr will be discarded and an admission refusal will read as \`exited\`\n`,
    );
  }
  const spawnedAtMs = Date.now();
  // ⛔ Forward ONLY what the operator named. The host/port defaults are resolved by the spawned
  // `quay serve` through `resolveServeBinding` (packages/quay/src/serve/serve-binding.ts); writing a
  // default here would be a second definition point — and an unconditional `--port` in particular
  // makes every cmdline-derived address reading structurally false (AC4).
  const serveArgs = [...inv.args, "serve"];
  if (host !== undefined) serveArgs.push("--host", host);
  if (port !== undefined) serveArgs.push("--port", String(port));
  // The host gets its OWN cgroup scope so that stopping the launching session's/service's scope no
  // longer kills it (gap-serve-host-spawned-in-caller-session-cgroup-dies-when-cloudcli-restarts).
  // `--scope` execs in place ⇒ `child.pid` below is still the HOST's pid, the carrier still names
  // it, and the log marker's `self=<pid>` still binds. Unavailable ⇒ unenveloped spawn (the pre-fix
  // behaviour) and an explicit stderr report — ⛔ never a silent loss of protection (硬规则 3b).
  const scope = resolveServeEnvelope({ root });
  if (scope.envelope === "none") {
    const report = serveScopeUnavailableReport(scope);
    if (report) process.stderr.write(report);
  }
  const launchArgv = scopeLaunchArgv([inv.argv0, ...serveArgs], scope);
  const child = spawn(
    launchArgv[0],
    launchArgv.slice(1),
    {
      detached: true,
      stdio: log.stdio,
      cwd: root,
      env: { ...process.env, NODE_OPTIONS: withServeHeapCap(process.env.NODE_OPTIONS) },
    },
  );
  // The child holds its own dup of the fd; release the parent's copy now (⛔ after spawn, never
  // before — see openServeLog's `close()` contract). The verdict loop below re-opens the log by
  // PATH, so closing here costs the reader nothing.
  log.close();
  let spawnError: (Error & { code?: string }) | null = null;
  child.on("error", (err) => { spawnError = err as Error & { code?: string }; });
  child.unref();
  if (child.pid) {
    try { fs.writeFileSync(path.join(root, ".quay", "serve.pid"), String(child.pid)); } catch { /* best-effort */ }
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (spawnError) {
      return { state: "spawn-failed", pid: child.pid, error: (spawnError as Error & { code?: string }).code ?? "SPAWN-ERROR" };
    }
    if (child.exitCode !== null) {
      const refusal = readAdmissionRefusal(logPath, startOffset, child.pid);
      if (refusal) return { state: "already-running", pid: child.pid, exitCode: child.exitCode, holderPid: refusal.holderPid };
      return { state: "exited", pid: child.pid, exitCode: child.exitCode };
    }
    // Both readings must agree: the carrier names THIS child, and its recorded start instant is not
    // older than this spawn (a recycled pid could otherwise inherit a dead host's carrier entry).
    const carrier = readServeHostPid(root);
    if (carrier.state === "present" && carrier.pid === child.pid) {
      const startedMs = carrier.startedAt ? Date.parse(carrier.startedAt) : NaN;
      if (!Number.isFinite(startedMs) || startedMs >= spawnedAtMs - 2000) {
        return { state: "started", pid: child.pid, port: carrier.port, host: carrier.host };
      }
    }
    await sleep(250);
  }
  return { state: "timeout", pid: child.pid };
}

interface Options {
  root?: string;
  /** `--host` as given (undefined = not given ⇒ the spawned host resolves its own default). */
  host?: string;
  /** `--port` as given (undefined = not given ⇒ the spawned host resolves its own default). */
  port?: number;
  cli?: string;
  serveTimeoutMs: number;
  json: boolean;
  /** `--print-cli`: resolve and REPORT the CLI, then exit without starting anything. A readout,
   *  not an action — it exists so `agy-plugin-install.sh --verify` and `host-parity-check.ts` can
   *  assert "on this host the package resolves to a file that EXISTS" instead of asserting a
   *  document says so (tasks/gap-skill-cli-fallback-hardcodes-author-repo-layout AC9: both gates
   *  were green while `/drivers` could not run a single command). */
  printCli: boolean;
}

const USAGE = `start-drivers — start promotion + worker + outer + goal drivers and the web server (idempotent)

Usage:
  node --experimental-strip-types plugin/scripts/start-drivers.ts [flags]

Flags:
  --root <path>          Workspace root (default: discovered via .quay/config.yml from cwd).
  --host <ip>            Web server bind host. Forwarded to \`quay serve\` ONLY when given; when
                         omitted the host is resolved by the ONE definition point
                         (packages/quay/src/serve/serve-binding.ts): .quay/config.yml \`serve.host\`, else
                         the single declared fallback.
  --port <p>             Web server port. Forwarded to \`quay serve\` ONLY when given; when omitted
                         the port is resolved by the same definition point and defaults to 0 =
                         kernel-assigned ephemeral (read back from .quay/server.json). Pass it only
                         to pin an exact port; a real collision then fails loudly.
  --cli <path>           Explicit quay CLI path (default: auto-resolve source-tree → plugin vendor
                         bundle → Claude Code install record → stable dist; ⛔ never PATH).
  --print-cli            Resolve and report the quay CLI, then exit — no drivers, no server. Exit 0
                         when a rung resolved, 3 when none did (not-evaluated). Read-only.
  --serve-timeout <ms>   How long to wait for the spawned serve host to report its verdict (default: ${DEFAULT_SERVE_TIMEOUT_MS}).
  --json                 Machine-readable summary on stdout.

Web server semantics (gap-serve-same-root-admission-lock): this script performs NO pre-flight
liveness probe — it spawns \`quay serve\` and reads the verdict from that child. The child owns a
same-root admission lock, so it either binds (\`started\`) or refuses because a live host already owns
this root (\`already-running\` — reported, ⛔ not folded into a failure). When a live host is reported,
\`GET /health\` on the port its carrier names decides: FRESH ⇒ kept; STALE ⇒ RELOADED (SIGTERM that
host, wait for its pid to die, spawn a fresh one); unreadable ⇒ LEFT ALONE and reported as
\`staleness: "not-evaluated"\` — ⛔ a reading we could not take is never laundered into either
"fresh" or "stale".
`;

// The flag loop is the SHARED spec-driven parser (gate-script-base.ts); this wrapper only maps the
// parsed flags onto this command's own `Options` (numeric validation and defaults stay HERE, at the
// call site). It used to be a private if/else chain — one of the four residual carriers named by
// semantic-dedup-scan finding `parseargs-handrolled-residuals` (runId
// `semantic-dedup-scan-1791631645924`, suggestedAction `unify`).
//
// The two spec keys that had no equivalent before: `help: "return"` (this command owns the
// multi-line text above and must not be `process.exit()`ed out from under; the shared switch would
// have killed the process) and `errors: "return"` (a bad usage is reported by `main`, which owns
// this command's exit code — the base's default would exit from inside the parser). The composed
// message is byte-identical to the pre-fold one: `start-drivers: unknown argument: --x`.
//
// ONE input-language difference, and it is enumerable: a STRING flag whose value the parser reads as
// `""` (the flag was the LAST token, or the value was an empty string) folds back to "not supplied"
// — the same reading the precedent adapters took. Pre-fold, `argv[++i]` past the end was
// `undefined`, and `Number(undefined)` is NaN: a trailing `--port` / `--serve-timeout` therefore
// died on the numeric validation rather than resolving a default. Every such input is a flag with
// no value at all, which names nothing; the defaults below are what this command already means by
// "not given".
function parseArgs(argv: string[]): { opts: Options; help: boolean; error?: string } {
  const { flags, help, error } = baseParseArgs(argv, {
    minArgs: 0,
    usage: "[--root <path>] [--host <ip>] [--port <p>] [--cli <path>] [--print-cli] [--serve-timeout <ms>] [--json]",
    help: "return",
    unknown: "reject",
    errors: "return",
    flags: {
      root: { type: "string" },
      host: { type: "string" },
      port: { type: "string" },
      cli: { type: "string" },
      "print-cli": { type: "boolean" },
      "serve-timeout": { type: "string" },
      json: { type: "boolean" },
    },
  });
  const str = (v: string | boolean | undefined): string | undefined =>
    typeof v === "string" && v !== "" ? v : undefined;
  const num = (v: string | boolean | undefined, fallback: number): number => {
    const s = str(v);
    return s === undefined ? fallback : Number(s);
  };
  return {
    opts: {
      root: str(flags.root),
      host: str(flags.host),
      port: str(flags.port) === undefined ? undefined : Number(str(flags.port)),
      cli: str(flags.cli),
      serveTimeoutMs: num(flags["serve-timeout"], DEFAULT_SERVE_TIMEOUT_MS),
      json: flags.json === true,
      printCli: flags["print-cli"] === true,
    },
    help: help === true,
    error,
  };
}

async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (parsed.help) {
    // Unchanged: stdout, exit 2. The shared parser owns the DETECTION; the exit code is this
    // command's own (it is a skill entry point, not a `-check.ts` under the help-contract sweep).
    process.stdout.write(USAGE);
    return 2;
  }
  if (parsed.error !== undefined) {
    process.stderr.write(`start-drivers: ${parsed.error}\n`);
    return 2;
  }
  const opts = parsed.opts;
  // Validate ONLY what was given: `undefined` means the operator named no port and the spawned host
  // resolves its own default (0 = kernel-assigned is then a value that host picks, not one this
  // script injects). A port of 0 given EXPLICITLY is legal and is forwarded verbatim.
  if (opts.port !== undefined && (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535)) {
    process.stderr.write(`start-drivers: invalid --port: ${opts.port}\n`);
    return 2;
  }
  if (!Number.isFinite(opts.serveTimeoutMs) || opts.serveTimeoutMs < 0) {
    process.stderr.write(`start-drivers: invalid --serve-timeout: ${opts.serveTimeoutMs}\n`);
    return 2;
  }

  // `--print-cli` is a LAYOUT readout, not a workspace operation: it must work in a tree with no
  // `.quay/config.yml` (CI checkout, a freshly installed plugin package), because that is exactly
  // where the two verify gates run it. Requiring a workspace there would make the assertion
  // "could not evaluate" on the trees it is meant to judge (硬规则 3b).
  const root = opts.printCli
    ? path.resolve(opts.root ?? process.cwd())
    : resolveWorkspaceRoot(opts.root ?? process.cwd());
  if (!root) {
    process.stderr.write(
      `start-drivers: no .quay/config.yml found (searched from ${opts.root ?? process.cwd()} upward). ` +
      `Run from a quay workspace root, or pass --root <workspace-root>.\n`,
    );
    return 1;
  }
  const inv = resolveStartDriversCli(root, opts.cli);
  if (inv === null) {
    // ⛔ NOT a bare `quay` argv0 — that PATH fallback is the defect this task removes (the install
    // flow never puts `quay` on PATH, so it could only end in ENOENT). "Could not resolve" is its
    // own answer, and it says which rungs were tried.
    process.stderr.write(
      `start-drivers: quay CLI NOT-EVALUATED for ${root} — tried: explicit --cli, ` +
        `${path.join(root, "packages", "quay", "bin", "quay.ts")} (source tree), ` +
        `<plugin-root>/vendor/quay/dist/quay.js (plugin bundle), the Claude Code install record, and the ` +
        `stable dist ~/.local/share/quay/quay.js. ⛔ Not falling back to \`quay\` on PATH.\n`,
    );
    return 3;
  }
  // Self-report WHICH quay is being driven (stderr, so --json stdout stays machine-readable). The
  // third-party failure mode this task fixes was a silent one: zero bytes of output plus a PATH
  // lookup nobody could see. One line makes the selected CLI part of the record.
  process.stderr.write(`start-drivers: quay CLI = ${formatInvocation(inv)} (${inv.source})\n`);
  if (opts.printCli) {
    // Read-only: the resolution IS the product. `entry` is the file that must exist, so the two
    // verify gates assert on a path rather than on a document's claim (AC9).
    const entryExists = fs.existsSync(inv.entry);
    if (opts.json) {
      process.stdout.write(
        `${JSON.stringify({ state: entryExists ? "resolved" : "not-evaluated", ...inv, entryExists, root }, null, 2)}\n`,
      );
    } else {
      process.stdout.write(`${formatInvocation(inv)}\nsource: ${inv.source}\nentry:  ${inv.entry}\n`);
    }
    return entryExists ? 0 : 3;
  }
  // Self-report WHICH quay is being driven (stderr, so --json stdout stays machine-readable). The
  // third-party failure mode this task fixes was a silent one: zero bytes of output plus a PATH
  // lookup nobody could see. One line makes the selected CLI part of the record.
  process.stderr.write(`start-drivers: quay CLI = ${formatInvocation(inv)} (${inv.source})\n`);

  const report: Record<string, unknown> = { root, cli: formatInvocation(inv), drivers: {} as Record<string, unknown>, serve: {} as Record<string, unknown> };
  const drv = report.drivers as Record<string, unknown>;

  // 1. Drivers — status pre-check (fast path) + start (the kernel is itself idempotent).
  for (const kind of DRIVER_KINDS) {
    const status = runCli(inv, ["driver", "status", "--kind", kind, "--root", root, "--json"], { cwd: root });
    if (classifyCliFailure(status) !== null) {
      // Relay the status error (worktree-root rejection / missing config) — never treat as "not alive".
      // `status !== 0` alone missed the never-started case (status === null + ENOENT): the relay then
      // forwarded an empty stderr and the script exited 1 with zero diagnostic bytes.
      if (status.stderr) process.stderr.write(status.stderr);
      if (status.stdout) process.stderr.write(status.stdout);
      const diag = formatCliFailure(inv, status);
      if (diag) process.stderr.write(diag);
      return 1;
    }
    const parsed = parseDriverStatus(status.stdout);
    if (!parsed.parsed) {
      process.stderr.write(
        `start-drivers: could not parse \`quay driver status --kind ${kind}\` output (read-unable is not "not alive")\n`,
      );
      return 1;
    }
    if (parsed.alive) {
      drv[kind] = { state: "already-running" };
      if (!opts.json) process.stdout.write(`${kind}: already running (alive)\n`);
      continue;
    }
    const start = runCli(inv, ["driver", "start", "--kind", kind, "--root", root], { cwd: root });
    if (start.stdout) process.stdout.write(start.stdout);
    if (start.stderr) process.stderr.write(start.stderr);
    if (classifyCliFailure(start) !== null) {
      drv[kind] = { state: "error", exit: start.status ?? null };
      // ⛔ DO NOT swallow: the CLI's own reason (halted / worktree / config) is the actionable message
      // — and when the CLI never started at all, that too is stated (argv0 + ENOENT), never silence.
      const diag = formatCliFailure(inv, start);
      if (diag) process.stderr.write(diag);
      return 1;
    }
    // AC-203 (gap-driver-runtime-driver-path-anchored-at-project-root-not-dist): start 的退出码 0
    // 不等于 driver 真活——今天 `quay driver start` 就 exit 0 而系统是死的（driver not found，死在
    // supervisor 内部日志里）。start 之后重跑 status 并 parseDriverStatus，只有 alive=1 才报 started；
    // parsed=false（读不出）与 alive=false（不活）各报独立失败、exit 非 0 —— 复用 parseDriverStatus，
    // 不新造读法。
    const postStatus = runCli(inv, ["driver", "status", "--kind", kind, "--root", root, "--json"], { cwd: root });
    if (postStatus.stderr) process.stderr.write(postStatus.stderr);
    const postDiag = formatCliFailure(inv, postStatus);
    if (postDiag) {
      // The CLI failed to run (or exited non-zero) on the verification pass — say so explicitly
      // rather than letting it read as "status output was garbage".
      process.stderr.write(postDiag);
      drv[kind] = { state: "unverified", reason: "status-command-failed" };
      return 1;
    }
    const postParsed = parseDriverStatus(postStatus.stdout);
    if (!postParsed.parsed) {
      process.stderr.write(
        `start-drivers: after start, could not parse \`quay driver status --kind ${kind}\` output (read-unable is not "alive")\n`,
      );
      drv[kind] = { state: "unverified", reason: "status-unreadable" };
      return 1;
    }
    if (!postParsed.alive) {
      process.stderr.write(
        `start-drivers: ${kind} exited 0 from \`quay driver start\` but is not alive per \`quay driver status\` — refusing to report started\n`,
      );
      drv[kind] = { state: "unverified", reason: "not-alive" };
      return 1;
    }
    drv[kind] = { state: "started", alive: true };
    if (!opts.json) process.stdout.write(`${kind}: started\n`);
  }

  // 2. Web server — the ADMISSION verdict comes from the host process ITSELF (its same-root lock);
  //    this script performs no pre-flight liveness probe and owns no second liveness judge
  //    (gap-serve-same-root-admission-lock). What remains HERE is the staleness POLICY, applied only
  //    once the host has told us a live host exists.
  //
  //    ⛔ The old `GET /` pre-probe is deleted, not moved: it answered "is something answering this
  //    port", which was wrong in exactly the incident that motivated this task (an unrelated process
  //    squatting the hardcoded port answered 200 ⇒ reported as "our server is already running").
  //    With an ephemeral default there is no single port to probe any more, either.
  const admission = await startServe(inv, root, opts.host, opts.port, opts.serveTimeoutMs);

  if (admission.state === "started") {
    const boundPort = admission.port ?? null;
    // Report the host the CARRIER recorded (the actual bind), falling back to the forwarded flag and
    // then to null — ⛔ never to a hardcoded default, which this script no longer declares.
    const boundHost = admission.host ?? opts.host ?? null;
    report.serve = { state: "started", pid: admission.pid, host: boundHost, port: boundPort };
    if (!opts.json) {
      process.stdout.write(
        `serve: started (pid=${admission.pid ?? "?"}) on http://${boundHost ?? "?"}:${boundPort ?? "?"}` +
        `${boundPort == null ? " (port not read back from the carrier)" : ""}\n`,
      );
    }
  } else if (admission.state === "already-running") {
    // A live host owns this root (the child's lock refused). Identify it from the carrier IT
    // published — that carrier is also the ONLY knowable address of the web face now that the
    // default port is kernel-assigned, which is what makes the freshness read possible at all.
    const carrier = readServeHostPid(root);
    const livePort = carrier.state === "present" ? carrier.port : null;
    const carrierHost = carrier.state === "present" ? carrier.host : null;
    // The address to REPORT/probe: the forwarded flag, else the carrier's own record, else unknown.
    const liveHost = opts.host ?? carrierHost ?? null;
    let staleness: ServeStaleness;
    if (carrier.state !== "present") {
      // Three-way carrier (硬規則 3b): "exists but unusable" is its own literal, never folded into
      // "no server" — we know a host is live (the lock said so) but cannot read its freshness.
      staleness = { evaluated: false, stale: null, reason: `carrier-${carrier.state}${carrier.state === "unreadable" ? `:${carrier.reason}` : ""}`, anchorRepo: null };
    } else if (livePort == null) {
      staleness = { evaluated: false, stale: null, reason: "carrier-no-web-port", anchorRepo: null };
    } else if (liveHost == null) {
      // A live host with a usable port but NO address to reach it: a reading we could not take, with
      // its own literal (⛔ not a hardcoded probe host, and ⛔ not "fresh").
      staleness = { evaluated: false, stale: null, reason: "carrier-no-web-host", anchorRepo: null };
    } else {
      staleness = await probeServeStaleness(liveHost, livePort);
    }

    const action = planServeAction({ admission: "already-running", staleness: staleness.evaluated ? staleness.stale : null });

    if (action === "already-listening") {
      // Live host, code FRESH (or a freshness reading we could not take) ⇒ nothing to do. The two
      // cases carry DIFFERENT literals: a not-evaluated reading is reported as such, never as
      // "fresh" (硬規則 3b)...
      const kind = staleness.evaluated ? "fresh" : "not-evaluated";
      report.serve = {
        state: "already-listening",
        host: liveHost,
        port: livePort,
        pid: carrier.state === "present" ? carrier.pid : (admission.holderPid ?? null),
        staleness: kind,
        stalenessReason: staleness.reason,
        // WHICH repo the server measured — relayed from its own reading, never inferred here.
        stalenessAnchor: staleness.anchorRepo,
      };
      if (staleness.evaluated) {
        // The bracket keeps `(code fresh)` byte-identical (its own literal) while naming the anchor
        // the verdict was taken against: "fresh" is only meaningful if the repo is known.
        const anchor = staleness.anchorRepo != null ? ` [anchor=${staleness.anchorRepo}]` : "";
        if (!opts.json) process.stdout.write(`serve: already running (pid=${carrier.state === "present" ? carrier.pid : "?"}) on http://${liveHost ?? "?"}:${livePort} (code fresh)${anchor}\n`);
      } else {
        // ...and is LOUD, because the alternative reading is "no signal at all" — the 2026-08-23
        // state this task exists to close. ⛔ Still no restart: we do not tear down a running server
        // on a reading we could not take.
        const anchor = staleness.anchorRepo != null ? `, anchor: ${staleness.anchorRepo}` : "";
        process.stderr.write(
          `serve: already running (pid=${carrier.state === "present" ? carrier.pid : "?"}) — ⛔ staleness NOT-EVALUATED ` +
          `(reason: ${staleness.reason}${anchor}); NOT restarting (a reading we could not take is not a verdict).\n`,
        );
        if (!opts.json) process.stdout.write(`serve: already running on http://${liveHost ?? "?"}:${livePort ?? "?"} (staleness NOT-EVALUATED: ${staleness.reason})\n`);
      }
    } else {
      // RELOAD — the case that used to be silently skipped. The host to stop is the one the lock
      // named (the carrier's pid and the lock holder are the same host by construction; the carrier
      // is preferred only because it also carries the port for the report).
      if (carrier.state !== "present") {
        const why = carrier.state === "unreadable" ? ` — ${carrier.reason}` : "";
        process.stderr.write(
          `serve: a live host owns this root but its carrier does not name a usable host ` +
          `(carrier=${carrier.state}${why}) — refusing to act on a host that cannot be identified; ` +
          `stop it by hand and re-run.\n` +
          `  carrier file: .quay/server.json\n`,
        );
        report.serve = { state: "reload-host-unknown", host: liveHost, port: null, staleness: "stale", carrier: carrier.state };
        if (opts.json) process.stdout.write(JSON.stringify(report));
        return 1;
      }
      const stopped = await stopServeHost(carrier.pid);
      if (stopped.state !== "stopped") {
        process.stderr.write(
          `serve: stale serve host pid=${carrier.pid} could not be stopped (${stopped.state}` +
          `${stopped.error ? `: ${stopped.error}` : ""}) — it is still alive; ⛔ not spawning a second host on top of it.\n`,
        );
        report.serve = { state: "reload-stop-failed", host: liveHost, port: livePort, staleness: "stale", previousPid: carrier.pid, detail: stopped.state };
        if (opts.json) process.stdout.write(JSON.stringify(report));
        return 1;
      }
      process.stderr.write(`serve: STALE (code on disk newer than pid=${carrier.pid}) — reloading\n`);
      const res = await startServe(inv, root, opts.host, opts.port, opts.serveTimeoutMs);
      const boundPort = res.state === "started" ? (res.port ?? null) : livePort;
      const boundHost = res.state === "started" ? (res.host ?? liveHost) : liveHost;
      report.serve = { ...res, state: res.state === "started" ? "reloaded-stale" : res.state, host: boundHost, port: boundPort, staleness: "stale", previousPid: carrier.pid };
      if (res.state !== "started") {
        process.stderr.write(
          `serve: reload failed after stopping pid=${carrier.pid} (${res.state}${res.state === "already-running" ? " — another host took this root in the window" : ""}); see .quay/serve.log\n`,
        );
        if (opts.json) process.stdout.write(JSON.stringify(report));
        return 1;
      }
      if (!opts.json) {
        process.stdout.write(`serve: reloaded (was stale pid=${carrier.pid} → pid=${res.pid ?? "?"}) on http://${boundHost ?? "?"}:${res.port ?? "?"}\n`);
      }
    }
  } else {
    // The child never delivered a verdict: spawn failure (never started), exit, or timeout. All
    // three are failures of THIS run — ⛔ `already-running` is NOT among them (it is handled above
    // as an idempotent outcome), which is the whole point of the extra state.
    report.serve = { ...admission, host: opts.host ?? null, port: null };
    if (admission.state === "spawn-failed") {
      const diag = formatCliFailure(inv, { status: null, error: Object.assign(new Error(`spawn ${inv.argv0}: ${admission.error}`), { code: admission.error }) });
      process.stderr.write(`serve: the quay CLI could not be executed (${admission.error}); argv0=${inv.argv0}; argv=${formatInvocation(inv)}\n`);
      if (diag) process.stderr.write(diag);
    } else if (admission.state === "exited") {
      process.stderr.write(`serve: process exited before becoming a host (exit=${admission.exitCode}); see .quay/serve.log\n`);
    } else {
      process.stderr.write(`serve: did not report a verdict within ${opts.serveTimeoutMs}ms; see .quay/serve.log\n`);
    }
    if (opts.json) process.stdout.write(JSON.stringify(report));
    return 1;
  }

  if (opts.json) process.stdout.write(JSON.stringify(report));
  return 0;
}

// Direct-entry guard (gate-script-base convention, INLINED rather than imported: the guard is what
//  decides whether this file RUNS, so it takes no dependency of its own). The cross-tree imports
//  above — the serve-log / systemd-scope / serve-heap-cap helpers from packages/quay/src — are
//  plugin→packages forward edges esbuild inlines into the shipped bundle; that is a different thing
//  from the file's ONE sibling import (`gate-script-base.ts`, the shared parser, justified at its own
//  import site by its membership in the derived laydown set).
const _entryBase = path.basename(process.argv[1] ?? "").replace(/\.(js|ts|mjs)$/, "");
if (_entryBase === "start-drivers") {
  // The WHOLE argv: flag parsing is the shared parser's job now, and IT does the `slice(2)` (the
  // convention every base caller keeps). Passing a pre-sliced argv would make the parser drop the
  // first two real tokens — measured 2026-10-10 while folding this file: `--help`/`--bogus` were
  // silently swallowed and the command started the drivers instead.
  main(process.argv).then((code) => {
    process.exitCode = code;
  });
}
