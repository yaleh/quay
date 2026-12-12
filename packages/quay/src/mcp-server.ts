// quay mcp — the Core's own MCP server (DIR-007; quay-proposal.md §5's
// "MCP projection -> Agent" architecture claim). This is the consumer-layer
// binding an Agent (Claude Code) connects to ONCE, regardless of how many
// Providers are enabled in .quay/config.yml — the mechanism the proposal
// names as the alternative to registering each Provider's own MCP server
// separately.
//
// The Core's MCP server is simultaneously:
//   (a) an MCP SERVER — the surface an Agent connects to (McpServer +
//       StdioServerTransport, same SDK usage as quay-native/quay-github's
//       own server files), and
//   (b) an MCP CLIENT (fan-out) — for each Provider currently
//       `enabled: true` in .quay/config.yml, it connects to that Provider's
//       own MCP server via connectProvider() (provider-client.ts's existing,
//       unmodified taskList/taskGet/taskWrite/taskCheck/manifest functions —
//       zero changes to that file were needed for this).
//
// Multi-Provider disambiguation (per DIR-007 point 2 — an explicit,
// documented decision, not a silent single-Provider assumption): every tool
// takes an OPTIONAL `provider` argument, mirroring the CLI/withProvider()
// convention already established by bin/quay.js's own `--provider <id>`
// flag (QN-002/QN-032). Rationale for choosing "argument" over "per-Provider
// tool-name namespacing" (e.g. task_list__github): argument-based routing
// keeps the tool surface small and identical in shape to each Provider's own
// task_list/task_get/task_write/task_check tools (design §6 CLI/MCP symmetry
// principle, now lifted one layer: Core's MCP tools are byte-shape-identical
// to a Provider's own, just with one added optional field) — an Agent that
// already knows a single-Provider workspace's tool calls needs zero changes
// to keep working (omitting `provider` selects the default-enabled Provider,
// exactly like withProvider()'s own `providerId` default). Per-Provider tool
// name namespacing was rejected because it would require an Agent to already
// know the full enabled-Provider set before it could even call task_list —
// the opposite of proposal §5's stated goal ("adding a Provider requires
// zero consumer-layer changes").
//
// provider://manifest is exposed per-enabled-Provider as
// provider://manifest/<id> (a real MCP resource per Provider, since MCP
// resources are identified by URI, not by an argument) PLUS a
// provider://manifest alias that resolves to the default-enabled Provider,
// for symmetry with the single-Provider case.
//
// Handler implementations live in ./mcp-handlers.ts (ARCH-M93-002
// decomposition) — this file is the thin registration wrapper.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { format } from "node:util";
import { spawn } from "node:child_process";
import { loadConfig, findConfig } from "./config.ts";
import { connectResolvedProvider } from "./provider-connect.ts";
import { type ConnectedProvider, registerAllHandlers, registerConfigHandlers } from "./mcp-handlers.ts";
import { resolvePluginScriptExec } from "./core/plugin-root.ts";
import { runInit, buildInitReport } from "./init.ts";
import { readFanInAttempts } from "./observation.ts";

// QX-035 (experiment 4, iteration 10): read package version at startup for
// Mitigation A (_version field in task_list response) and Mitigation B
// (Version: in tool description). ENV-001 mitigation — lets AI agent consumers
// detect MCP server staleness by comparing _version against their expected version.
// (Extracted to ./version.ts so the SEA build can alias it to a
// build-time-embedded shim — see scripts/version-sea-shim.js.)

// resolveProviderEnv (the provider's declared `env` map resolution, QN-045)
// now reaches this file through `connectResolvedProvider`: the CLI legs, this
// file, and serve.ts share ONE implementation of both the env resolution
// (provider-env.ts) and the resolve-config→connect-provider sequence around
// it (provider-connect.ts). The "duplicated here rather than imported" note
// this comment previously carried is resolved; see those modules' own headers
// for why (DESIGN.md §4.4's asymmetry).
//
// Only the ABI-facing return shape below (`ConnectedProvider` = `{ id, client }`)
// is local to the MCP server.

async function connectToProvider(cfg: ReturnType<typeof loadConfig>, providerId: string | undefined): Promise<ConnectedProvider> {
  const { client, provider } = await connectResolvedProvider(cfg, providerId);
  return { id: provider.id, client };
}

// Enabled-Provider set, per .quay/config.yml (DIR-007 point 2: "for each
// Provider currently enabled: true"). Order follows Object.entries() order
// of the config's `providers` map (insertion order — deterministic given a
// single config file).
function enabledProviderIds(cfg: ReturnType<typeof loadConfig>): string[] {
  const providers = (cfg.config as Record<string, unknown>).providers as Record<string, { enabled?: boolean }> ?? {};
  return Object.keys(providers).filter((id) => providers[id].enabled);
}

// ── instrument entry point (gap-eighty-one-instruments-behind-remembered-paths-and-no-entry-point) ─────
// The 81+ instruments under plugin/scripts are reachable only by remembering a path and writing
// `node --experimental-strip-types plugin/scripts/<name>.ts`. The `instrument` tool below is the
// discoverable entry point (AC3: ONE tool with `action: "list" | "run"`, not 36 schemas — context
// cost; AC5: discovery becomes a tool call instead of a remembered path). The directory and the
// instrument count are DERIVED from the filesystem by plugin/scripts/runtime-usage-inventory.ts —
// never hardcoded here — and the ADMISSION FILTER (AC4: a script that cannot say what question it
// answers does not get in) is applied in that same derivation. The Core stays decoupled from the
// plugin layer: this file only SPAWNS the inventory tool's CLI and parses its JSON (the JSON shape
// below mirrors the inventory tool's --instruments-json output).
//
// ⛔ NOT A READ-ONLY SURFACE (gap-instrument-tool-mutating-scripts-mislabeled-readonly). AC4's
// admission filter is a DECLARATION filter: it asks whether a script can say WHAT QUESTION it
// answers (`@instrument "..."`, or the header's own `<basename> — <description>` line) and NEVER
// whether running it is safe. The admitted set therefore contains scripts with real side effects —
// `worktree-process-reaper.ts` terminates live processes (including stale `full-suite.lock`
// holders) and `quay-deliver.ts` dispatches/preempts delivery work to other sessions, among many
// others (measured 2026-10-07: 368 admitted, the large majority of which spawn processes, write
// files/locks, or drive other sessions). There is NO per-instrument read-only/mutating
// classification to expose, and inventing one from names or declared questions would be a
// heuristic that mislabels exactly the scripts this task is about (the reaper's own declared
// question reads as a diagnostic). So the truth is stated where it IS knowable — the tool
// description — and `action: "run"` is gated behind an explicit `confirm: true` acknowledgment.
// Fail-closed default: an unclassified instrument is treated as potentially mutating, never as
// read-only.

interface InstrumentEntry {
  name: string;
  path: string;
  description: string;
  kind: string;
}
interface InstrumentsManifest {
  generatedAt: string;
  root: string;
  total: number;
  admitted: number;
  notAdmitted: string[];
  instruments: InstrumentEntry[];
}

function spawnCapture(command: string, args: string[], cwd: string): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString()));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", (err) => resolve({ exitCode: 1, stdout, stderr: String(err.message ?? err) }));
    child.on("close", (code) => resolve({ exitCode: code ?? 0, stdout, stderr }));
  });
}

/**
 * Resolve a WORKSPACE-LOCAL instrument path to a runnable executable, preferring the raw source form
 * and falling back to the bundled dist form (gap-shipped-ts-files-are-not-bundled). ⛔ NOT the
 * plugin-root resolver: the instrument directory lists the WORKSPACE's OWN scripts —
 * `runtime-usage-inventory.ts` scans `<workspaceRoot>/plugin/scripts`, so `entry.path` is
 * workspace-root-relative BY CONSTRUCTION (a test fixture instrument lives in the test workspace,
 * not in the global plugin root).
 */
function resolveWorkspaceInstrument(
  workspaceRoot: string,
  relPath: string
): { path: string; stripTypes: boolean } {
  const abs = path.resolve(workspaceRoot, relPath);
  if (fs.existsSync(abs)) return { path: abs, stripTypes: relPath.endsWith(".ts") };
  if (relPath.endsWith(".ts")) {
    const bundled = relPath.replace(/\.ts$/, ".js").replace(/\/(scripts|gate-scripts)\//, "/$1/dist/");
    const absBundled = path.resolve(workspaceRoot, bundled);
    if (fs.existsSync(absBundled)) return { path: absBundled, stripTypes: false };
  }
  return { path: abs, stripTypes: relPath.endsWith(".ts") };
}

/** Spawn the inventory tool's `--instruments-json` mode to DERIVE the instrument directory. */
export async function fetchInstrumentsManifest(workspaceRoot: string): Promise<InstrumentsManifest> {
  // The inventory TOOL is a plugin's own script — resolve it from the plugin root (SPEC §6b), NOT
  // the workspace root (AC168 removes the copy). The `--root <workspaceRoot>` arg stays: the tool
  // SCANS the workspace's own script roots (plugin/scripts · experiments · …) to build the directory.
  const resolved = resolvePluginScriptExec(path.join("scripts", "runtime-usage-inventory.ts"));
  if (resolved == null) {
    throw new Error(
      `instrument directory unavailable: plugin/scripts/runtime-usage-inventory.ts (or its dist bundle) is not present in the resolved plugin root (SPEC §6b)`
    );
  }
  const argv = resolved.stripTypes
    ? ["--experimental-strip-types", resolved.path, "--instruments-json", "--root", workspaceRoot]
    : [resolved.path, "--instruments-json", "--root", workspaceRoot];
  const r = await spawnCapture(process.execPath, argv, workspaceRoot);
  if (r.exitCode !== 0) {
    throw new Error(`instrument directory build failed (exit ${r.exitCode}): ${r.stderr || r.stdout}`);
  }
  return JSON.parse(r.stdout) as InstrumentsManifest;
}

/**
 * WHY `action: "run"` IS GATED — the ONE string shared by the tool description and the refusal, so
 * the warning a caller reads before running and the warning it gets when refused cannot drift apart.
 */
const INSTRUMENT_MUTATION_WARNING =
  "the instrument directory is filtered by DECLARATION, not by safety: a script is admitted for " +
  "saying WHAT QUESTION it answers (`@instrument \"...\"` or its header's `<name> — <description>` " +
  "line) and is never checked for whether running it is read-only. An admitted instrument is an " +
  "arbitrary workspace script and may have real side effects — terminating live processes (and the " +
  "lock holders they anchor), dispatching or preempting work to other sessions, and writing " +
  "files/locks. There is no read-only/mutating classification to consult.";

/** The refusal text for an unacknowledged run. Names the instrument, and says nothing executed. */
function instrumentRunRefusal(name: string): string {
  return (
    `instrument run refused — "${name}" was NOT executed. ${INSTRUMENT_MUTATION_WARNING} ` +
    "`action: \"run\"` therefore requires an explicit `confirm: true` acknowledging that the named " +
    "instrument may mutate state. Re-invoke with confirm: true to run it."
  );
}

/**
 * Resolve an instrument by name from the derived directory, then run it under its interpreter.
 *
 * ⛔ `confirm` is REQUIRED and must be exactly `true`: the admission filter above it is a
 * declaration filter, not a safety filter (see INSTRUMENT_MUTATION_WARNING), so every run is
 * treated as potentially mutating until the caller says otherwise. The gate sits HERE, on the
 * runner, not only in the MCP handler — there is no execution path that skips it. It is checked
 * AFTER the name resolves to an admitted instrument, so the refusal is never a cheap way to make an
 * unknown name look like a hazard refusal.
 */
export async function runInstrument(
  workspaceRoot: string,
  name: string,
  args: string[],
  confirm: boolean
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const manifest = await fetchInstrumentsManifest(workspaceRoot);
  const entry = manifest.instruments.find((i) => i.name === name);
  if (!entry) {
    throw new Error(
      `no such instrument: "${name}" (the admitted directory has ${manifest.admitted}; call instrument action:list to see them)`
    );
  }
  if (confirm !== true) throw new Error(instrumentRunRefusal(name));
  const resolved = resolveWorkspaceInstrument(workspaceRoot, entry.path);
  const command = entry.kind === "bash" ? "bash" : process.execPath;
  const argv = entry.kind === "bash" ? [resolved.path, ...args] : resolved.stripTypes ? ["--experimental-strip-types", resolved.path, ...args] : [resolved.path, ...args];
  return spawnCapture(command, argv, workspaceRoot);
}

/**
 * The workspace root + config path to fall back to when `loadConfig()` cannot produce them.
 *
 * ⛔ This is the bootstrap path, so it must NOT go through `loadConfig()` — the whole point is that
 * `loadConfig()` may be exactly what failed. `findConfig()` walks up from cwd and answers with the
 * path of a config file whether or not its CONTENTS parse (it is an existence walk, not a reader),
 * so a corrupt config still yields the right root; only a workspace with no config at all falls back
 * to cwd, which is the correct answer there.
 */
function bootstrapLocation(): { workspaceRoot: string; configPath: string } {
  const found = findConfig();
  if (found) return { workspaceRoot: path.dirname(path.dirname(found)), configPath: found };
  const root = process.cwd();
  return { workspaceRoot: root, configPath: path.join(root, ".quay", "config.yml") };
}

/**
 * Register the tools that must work with NO usable config (SPEC §3.3 bootstrap phase).
 *
 * WHY THIS IS A SEPARATE PHASE (gap-quay-init-native-reconcile): the startup sequence used to be
 * `loadConfig()` → `enabledProviderIds()` → `new McpServer()` → register everything. Both of the
 * first two can throw, and both sat BEFORE the server object existed, so a workspace whose config was
 * missing or syntactically broken got ZERO tools — including the tools whose entire job is to
 * diagnose and repair exactly that condition. The MCP client saw the process exit 1, i.e. "the
 * server is not there", which is indistinguishable from a crash.
 *
 * The fix is ordering, not a new mechanism: the bootstrap tool is registered FIRST and unconditionally,
 * so `quay mcp` always has a surface from which a broken workspace can be repaired. (DIR-099-C's
 * ruling that startup does NO SEMANTIC validation is untouched — it was about configs that PARSE;
 * "the file cannot be read at all" was never in its scope.)
 */
function registerBootstrapHandlers(server: McpServer): void {
  // init — the repair entry point. ⛔ `root` is REQUIRED and never read from a loaded config: on the
  // path this tool exists for, there IS no loaded config to take a workspaceRoot from (硬规则 4b —
  // the tool must not depend on a quantity produced by the very thing it is repairing). It reuses
  // `runInit`, which is already decoupled from `loadConfig` (that decoupling is why the CLI works on
  // a config-less directory today); no init logic is re-implemented here.
  server.registerTool(
    "init",
    {
      description:
        "Initialize, upgrade or repair a quay workspace's config surface at an explicit `root` — the ONE " +
        "entry point that works even when `.quay/config.yml` is absent or unparseable (which is why it is " +
        "registered before any config is read, and why `root` is required rather than taken from the " +
        "loaded config). Mirrors the `quay init` CLI and returns the SAME JSON report that CLI's `--json` " +
        "mode prints. The target's STATE decides what happens: an ABSENT config is written fresh; a " +
        "PARSEABLE one is brought up to this version's requirements (keys this version added are filled " +
        "from the defaults, retired keys are deleted, values this version considers incompatible are " +
        "migrated, and every other key and comment is left untouched — a config already current is not " +
        "rewritten at all); an UNPARSEABLE one is rebuilt from the defaults with the broken file preserved " +
        "byte-identical beside it as `config.yml.corrupt-<timestamp>` — the result's `outcome` is " +
        "`rebuilt` and it names the backup in `corruptBackupPath` plus the parse failure in " +
        "`corruptReason` (the rebuilt config does NOT carry the old file's project values). There is no " +
        "overwrite flag and no reconcile selector. `dryRun: true` reports what would be written without " +
        "touching anything.",
      inputSchema: {
        root: z.string().describe(
          "Absolute path of the workspace to initialize/upgrade. Required — on the degraded-startup path this tool exists for, there is no loaded config to derive it from."
        ),
        project: z.string().optional().describe(
          "Project name used for the `.quay/profiles.yml` role session prefixes (default: the basename of `root`)."
        ),
        dryRun: z.boolean().optional().describe("Report what would be written without touching the disk (default: false)."),
      },
    },
    async ({ root, project, dryRun }) => {
      try {
        // ⛔ `log` MUST be supplied. `runInit`'s human-facing progress lines default to
        // `console.log`, which is THIS process's `process.stdout` — i.e. the MCP JSON-RPC channel
        // (`StdioServerTransport` writes its frames there). A single stray line makes a STRICT
        // client (agy's Go `mcp_manager.go`) treat the stream as malformed and drop the whole
        // server, so every later tool call in that session fails with
        // `server name quay failed to load` — measured 2026-12-10 in agy session
        // 8ecd061d-196b-4f50-a6f7-7c1ee22c424e, whose first poisoned call was this very tool
        // (`init`). The CLI already does exactly this (`cli/init.ts` builds a stderr `say` and
        // passes it as `log`); this is the same wiring, not a new mechanism. A client that is
        // LENIENT about stdout pollution (the official SDK client, and this repo's own
        // `mcp-*.test.mjs` suites) cannot detect the regression — see
        // tasks/gap-mcp-stdout-pollution-drops-strict-client.
        const result = runInit({
          root,
          dryRun: dryRun === true,
          project,
          log: (line) => process.stderr.write(line + "\n"),
        });
        // ⛔ THE SAME DOCUMENT `quay init --json` prints — one builder (`buildInitReport`), so the two
        // surfaces cannot drift apart field by field.
        const report = buildInitReport(result, { dryRun: dryRun === true });
        // A refusal is a NORMAL result of a well-formed judgment (`isError: false` would claim quay
        // did what was asked); only the outcomes that leave the caller with nothing to act on
        // report as errors. `rebuilt` is a SUCCESS (the config was regenerated and written) and is
        // deliberately absent from this list.
        const refused =
          result.outcome === "corrupt" ||
          result.outcome === "rebuild-invalid" ||
          result.outcome === "skipped" ||
          result.outcome === "upgrade-invalid" ||
          result.outcome === "branch-model-blocked";
        return {
          ...(refused ? { isError: true } : {}),
          content: [{ type: "text" as const, text: JSON.stringify(report, null, 2) }],
          structuredContent: report as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
    }
  );
}

export async function startMcpServer(): Promise<void> {
  // ── PROCESS-LEVEL GUARD: stdout belongs to the JSON-RPC channel ─────────────────────────────────
  // `StdioServerTransport` writes its frames to `process.stdout`, so ANY bare `console.log` in this
  // process — ours, a dependency's, or one a future edit adds — corrupts the stream. A LENIENT client
  // (the official SDK) only fires `onerror` and keeps going; a STRICT one (agy's Go
  // `mcp_manager.go:2233`) drops the whole server on the FIRST non-JSON line, and every later tool
  // call in that session fails with `server name quay failed to load` (measured 2026-12-10, session
  // 8ecd061d-196b-4f50-a6f7-7c1ee22c424e). The named sinks (`runInit`'s `log`, `LifecycleArgs.log`,
  // `deliverTrigger`'s `log`) are the fix for the sites we know about; this guard is the one that
  // keeps the NEXT site from shipping a regression, and it loses nothing — the line is still
  // visible, on stderr, next to every other diagnostic.
  // Installed BEFORE any registration or `connect()` so no code path can print first.
  // (`util.format` keeps `%s`/`%o` substitution and object inspection identical to `console.log`.)
  console.log = (...args: unknown[]): void => {
    process.stderr.write(`${format(...args)}\n`);
  };

  const server = new McpServer({
    name: "quay-core",
    version: "0.0.1",
  });

  // ── Phase 1 — bootstrap, UNCONDITIONAL ─────────────────────────────────────────────────────────
  registerBootstrapHandlers(server);

  // ── Phase 2 — everything that needs a usable config, and DEGRADES instead of exiting ────────────
  // A config that cannot be loaded is a REASON TO RUN IN A REDUCED MODE, not a reason to die: the
  // process must stay up (a) so the bootstrap tool above is reachable, and (b) so the operator is
  // told WHY the rest is missing, in the server's own words, instead of watching a stack trace from
  // a `loadConfig()` that never returned (硬规则 3b: "could not read the input" must not be shaped
  // like "there is nothing here").
  let cfg: ReturnType<typeof loadConfig> | null = null;
  let enabledIds: string[] = [];
  let degradedReason: string | null = null;
  // Declared OUTSIDE the healthy-path branch: the shutdown wiring below is shared by BOTH modes
  // (a degraded server still owns this map — it is simply empty), so `closeAllProviders` must not
  // live inside a branch that may not have run.
  const clients = new Map<string, Promise<ConnectedProvider>>(); // providerId -> Promise<{id, client}>
  let defaultId: string | null = null;
  try {
    cfg = loadConfig();
    enabledIds = enabledProviderIds(cfg);
    if (enabledIds.length === 0) {
      degradedReason = "no enabled provider in .quay/config.yml";
      cfg = null;
    }
  } catch (err) {
    degradedReason = err instanceof Error ? err.message : String(err);
    cfg = null;
  }

  if (cfg === null) {
    // Degraded mode: register ONLY the tools that can still answer questions about this workspace.
    // `config_validate` belongs here for the same reason `init` does — it is the diagnostic the
    // operator needs, and it was previously registered only on the path that required the very
    // config it diagnoses. It is registered through the SAME `registerConfigHandlers` the healthy
    // path uses (one implementation, one schema), given the fallback location instead of a loaded cfg.
    const loc = bootstrapLocation();
    registerConfigHandlers(server, {
      config: {},
      configPath: loc.configPath,
      workspaceRoot: loc.workspaceRoot,
    } as unknown as ReturnType<typeof loadConfig>);
    console.error(
      `quay mcp: DEGRADED — .quay/config.yml could not be loaded, so only the bootstrap tools ` +
      `(init, config_validate) are available.\n` +
      `quay mcp:   reason: ${degradedReason}\n` +
      `quay mcp:   workspace: ${loc.workspaceRoot}\n` +
      `quay mcp:   repair with the \`init\` tool (root: "${loc.workspaceRoot}"), then restart this server.`
    );
  } else {
    const loaded = cfg;
    defaultId = enabledIds[0];

  // Lazily connect to each enabled Provider on first use (not eagerly at
  // startup) so a workspace with N enabled Providers but a session that only
  // ever touches one doesn't pay the spawn cost for the others. Connections
  // are cached and reused, and closed together on server shutdown.
  function getClient(providerId: string | undefined): Promise<ConnectedProvider> {
    const id = providerId || (defaultId as string);
    if (!enabledIds.includes(id)) {
      throw new Error(
        `quay mcp: provider "${id}" is not enabled in .quay/config.yml (enabled providers: ${enabledIds.join(", ")})`
      );
    }
    if (!clients.has(id)) {
      clients.set(id, connectToProvider(loaded, id));
    }
    return clients.get(id) as Promise<ConnectedProvider>;
  }

  // provider://manifest — alias for the default-enabled Provider, for
  // single-Provider-workspace symmetry with each Provider's own manifest
  // resource.
  server.registerResource(
    "manifest",
    "provider://manifest",
    { description: "The default-enabled Provider's static self-declaration (provider.yml), proxied through Core." },
    async (uri) => {
      const { client } = await getClient(defaultId ?? undefined);
      const manifest = await client.manifest();
      return {
        contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(manifest, null, 2) }],
      };
    }
  );

  // provider://manifest/<id> — one real resource per enabled Provider, so an
  // Agent can enumerate every enabled Provider's own manifest without first
  // needing to know how many there are or call a tool to find out (MCP's
  // resource-listing mechanism itself answers that).
  for (const id of enabledIds) {
    server.registerResource(
      `manifest-${id}`,
      `provider://manifest/${id}`,
      { description: `Provider "${id}"'s static self-declaration (provider.yml), proxied through Core.` },
      async (uri) => {
        const { client } = await getClient(id);
        const manifest = await client.manifest();
        return {
          contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(manifest, null, 2) }],
        };
      }
    );
  }

  // Delegate tool registrations to domain handler groups (ARCH-M93-002).
  registerAllHandlers(server, getClient, loaded);

  // instrument — the discoverable entry point for the plugin/scripts instruments
  // (gap-eighty-one-instruments-behind-remembered-paths-and-no-entry-point, AC3/AC5). Workspace-scoped
  // (like config_validate), not Provider-routed: there is no `provider` argument. Registered here in
  // mcp-server.ts rather than mcp-handlers.ts because this task's Touches are limited to this file +
  // the inventory tool + its doc; the handler body is the two exported helpers above.
  //
  // ⛔ The description below is the FIX for gap-instrument-tool-mutating-scripts-mislabeled-readonly:
  // this tool was positioned as a diagnostic/read-only surface, but acceptance is by DECLARATION
  // (see the header comment above), so the admitted set includes process-killing and
  // delivery-dispatching scripts. The declaration of that truth lives HERE (the surface an agent
  // reads) and the enforcement lives on the runner (`runInstrument`'s required `confirm`).
  server.registerTool(
    "instrument",
    {
      description:
        "Discover and run the workspace's plugin/scripts instruments (previously reachable only by remembering " +
        "a path and writing `node --experimental-strip-types plugin/scripts/<name>.ts`). ONE tool, two actions. " +
        "⚠️ NOT a read-only or diagnostic surface — " + INSTRUMENT_MUTATION_WARNING + " " +
        "`action: \"list\"` returns the DERIVED instrument directory: every instrument that declares what question " +
        "it answers (via `@instrument \"...\"` in its header comment, or the header's own `<basename> — <description>` " +
        "line), with name/path/description/kind, plus `total` (the derived count — never hardcoded) and `notAdmitted` " +
        "(instruments that could not say what they answer — kept OUT by the admission filter). The listing carries NO " +
        "read-only/mutating flag: effects are not classified, for the list and for any single entry. " +
        "`action: \"run\"` with `name` (+ optional `args`) invokes one instrument and REQUIRES `confirm: true` — an " +
        "explicit acknowledgment of the side-effect risk above; without it the call is refused (isError) and NOTHING is " +
        "executed. node scripts run under `node --experimental-strip-types`, `.sh` scripts under bash; stdout is " +
        "returned and a non-zero exit is isError.",
      inputSchema: {
        action: z.enum(["list", "run"]),
        name: z.string().optional().describe("instrument name (basename without extension) — required for action: \"run\""),
        args: z.array(z.string()).optional().describe("CLI args forwarded to the instrument (action: \"run\")"),
        confirm: z.boolean().optional().describe(
          "required (`true`) for action: \"run\": acknowledges that the named instrument is an arbitrary workspace " +
          "script which may mutate state (process termination, delivery dispatch, file/lock writes) — the admission " +
          "filter checks only that it declares its question, never that it is read-only. Absent or false ⇒ the run is " +
          "refused and nothing executes."
        ),
      },
    },
    async ({ action, name, args, confirm }) => {
      try {
        if (action === "list") {
          const manifest = await fetchInstrumentsManifest(loaded.workspaceRoot);
          return {
            content: [{ type: "text" as const, text: JSON.stringify(manifest, null, 2) }],
            structuredContent: manifest as unknown as Record<string, unknown>,
          };
        }
        if (!name) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: "instrument run requires a `name` (the instrument's basename without extension)" }],
          };
        }
        const r = await runInstrument(loaded.workspaceRoot, name, args ?? [], confirm === true);
        return {
          isError: r.exitCode !== 0,
          content: [{ type: "text" as const, text: r.exitCode === 0 ? r.stdout : (r.stderr || r.stdout || `exit ${r.exitCode}`) }],
          structuredContent: { name, exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr },
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
    }
  );

  // driver_log — the agent-facing arm of the SAME reader the web /needs-human page and the
  // `quay driver log` CLI use (gap-needs-human-raw-fan-in-reason-observation-surface). 人 2026-09-20:
  // 「driver 当然应当记录相应的日志，人类观测面（如 quay cli/mcp/web）也应提供这些日志的访问。」
  // The driver already wrote one record per attempt into `.quay/worker-outcome.jsonl`; this makes it
  // reachable from the MCP surface with ZERO new parsing (⛔ the three surfaces must not each write
  // their own parse — the whole point of the single reader).
  //
  // The result carries the reader's tri-state `status` — `carrier-absent` / `carrier-unreadable` /
  // `malformed-lines` / `ok` — so an agent can tell "this workspace ran no worker" from "the log is
  // there and I could not read it" (硬规则 3b). An UNREADABLE carrier is isError:true; an ABSENT one
  // is a normal, honest empty answer (it is the correct reading of a workspace that never dispatched).
  server.registerTool(
    "driver_log",
    {
      description:
        "Read the worker driver's recorded per-attempt log for THIS workspace — the RAW failure text of each " +
        "dispatch attempt (step, reason, suite log, fan-in log), exactly as the driver wrote it into the worker " +
        "outcome carrier. ⛔ Read-only and unclassified: no cause labels, no interpretation, and `reason` is never " +
        "truncated — a needs-human cause is an exception and an enum of causes is unreliable, so this surface " +
        "shows the原文 only. `status` distinguishes the four read outcomes: `ok` (every line parsed), " +
        "`malformed-lines` (count in `malformedLines`), `carrier-absent` (this workspace ran no worker), " +
        "`carrier-unreadable` (the carrier exists but could not be read — reported as an error, never as an empty " +
        "log). Shares ONE reader with the web /needs-human page and the `quay driver log` CLI.",
      inputSchema: {
        kind: z.enum(["promotion", "worker", "outer", "quality", "meta", "goal"]).optional().describe(
          "Which driver's log. Only `worker` is covered today (the per-attempt fan-in records live in the worker driver's outcome carrier); another kind is reported as not-covered rather than as an empty log. Default: worker."
        ),
        task: z.string().optional().describe("Restrict to one task's attempts."),
        limit: z.number().optional().describe("Keep the most recent N attempts (default: all)."),
      },
    },
    async ({ kind, task, limit }) => {
      try {
        const k = kind ?? "worker";
        if (k !== "worker") {
          return {
            isError: true,
            content: [{ type: "text" as const, text: `driver_log: kind "${k}" is not covered by this reader (only \`worker\` writes the per-attempt fan-in records). Refusing to return an empty log as if the driver had none.` }],
          };
        }
        const res = readFanInAttempts(loaded.workspaceRoot, { taskId: task ?? null, limit: limit ?? null });
        return {
          isError: res.status === "carrier-unreadable",
          content: [{ type: "text" as const, text: JSON.stringify(res, null, 2) }],
          structuredContent: res as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
    }
  );
  } // end healthy (config-loaded) mode

  // ── Shared tail — the transport is connected in BOTH modes ──────────────────────────────────────
  // A degraded server that never connected its transport would be indistinguishable to the MCP
  // client from a server that crashed, which is exactly the failure this phase split exists to end.
  const transport = new StdioServerTransport();
  await server.connect(transport);
  if (defaultId !== null) {
    console.error(
      `quay mcp: aggregating enabled providers [${enabledIds.join(", ")}] (default: ${defaultId})`
    );
  }

  // Close every connected Provider client when the Core server's own
  // transport closes (stdin closes), so no orphaned Provider subprocess is
  // left running after the Agent disconnects.
  //
  // gap-mcp-server-test-deadlocks-at-high-test-concurrency: close providers in
  // PARALLEL (Promise.allSettled) rather than sequentially. The SDK client's
  // StdioClientTransport.close() gives this process only a 2s grace before it
  // SIGTERMs, and 2s more before SIGKILL. Sequential provider closes multiply
  // the cleanup time by the number of enabled providers — under load (a long
  // batch at conc=8/16) that can exceed 2s, so the client SIGTERMs this process
  // MID-cleanup and the not-yet-closed Provider subprocesses are orphaned.
  // Parallel close keeps the whole tree's shutdown inside the grace window.
  //
  // closeAllProviders is extracted (not inline) so BOTH the transport onclose
  // path and the SIGTERM/SIGINT path below run the same provider cleanup.
  async function closeAllProviders(): Promise<void> {
    await Promise.allSettled(
      [...clients.values()].map(async (pending) => {
        try {
          const { client } = await pending;
          await client.close();
        } catch {
          // best-effort cleanup
        }
      })
    );
  }
  transport.onclose = () => {
    void closeAllProviders();
  };

  // gap-suite-speedup (task gap-suite-speedup): when the client disconnects
  // (stdin EOF), close the transport — which runs the onclose handler above
  // and terminates every Provider subprocess this Core server spawned. The
  // SDK StdioServerTransport only watches stdin for 'data'/'error', never
  // 'end'/'close', so without this the Core process (and each still-alive
  // Provider child) survives stdin EOF — an SDK client's
  // StdioClientTransport.close() must then fall back to its 2s SIGTERM
  // timeout, and a Provider child orphaned by that SIGTERM keeps running
  // indefinitely. Closing the transport on stdin EOF makes the whole tree
  // exit promptly on disconnect. No change to serving behavior.
  process.stdin.on("close", () => {
    void transport.close();
  });

  // gap-mcp-server-test-deadlocks-at-high-test-concurrency: if the SDK client's
  // close() SIGTERMs us (its 2s grace elapsed before our stdin-EOF cleanup
  // finished — possible under load), close the providers and exit rather than
  // dying mid-cleanup and orphaning them. SIGKILL (the SDK's last resort) is
  // uncatchable, so this is the final hand we get; after it the providers are
  // piped (see provider-client.ts) so an orphan would not hold the runner's
  // stderr anyway — this just reclaims the subprocesses too.
  for (const sig of ["SIGTERM", "SIGINT"] as const) {
    process.on(sig, () => {
      void closeAllProviders().finally(() => process.exit(0));
    });
  }
}
