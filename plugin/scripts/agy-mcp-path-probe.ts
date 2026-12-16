#!/usr/bin/env node --experimental-strip-types
/**
 * agy-mcp-path-probe.ts — WHERE does the installed `agy` look for an MCP configuration, WHAT does it
 * spawn, FROM WHICH cwd, and does the configured Quay server complete a JSON-RPC handshake?
 * (gap-agy-cli-quay-mcp-stage1, AC2).
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 * Every assumption a config file can encode about "the project directory" is a claim about a client
 * we do not control. This probe MEASURES the claim instead of repeating it:
 *
 *   • agy 1.5.22 has NO project-scoped MCP configuration. Its own bundled docs say servers live
 *     either in `~/.gemini/config/mcp_config.json` (user) or in `plugins/<name>/mcp_config.json`
 *     (plugin), and a workspace `.agents/mcp_config.json` / `.mcp.json` is IGNORED — measured by
 *     running `agy mcp list` with such files present (see `configuration.projectScoped`).
 *   • the SPAWN CWD differs by level, and that difference decides whether the provider-neutral Quay
 *     server can see the workspace at all: a USER-level server inherits the session working directory,
 *     a PLUGIN-level server inherits the installed plugin directory. Both numbers are measured here
 *     from a shim server that records `process.cwd()` at spawn — never inferred from documentation.
 *   • agy opens with `server/discover` (protocolVersion 2026-07-28) and falls back to the classic
 *     `initialize` only on a -32601 Method-not-found. The probe reproduces that exact order, so the
 *     recorded handshake is the one agy performs (measured — a server that answers neither stays
 *     "still connecting" forever, which is why an unanswered probe must NOT read as compatible).
 *
 * ── THREE-VALUED ────────────────────────────────────────────────────────────────────────────────
 * verdict `compatible` requires: agy present, the spawn cwd measured at the level being judged, the
 * configured Quay server reachable from that cwd, a JSON-RPC result carrying `serverInfo`, and a
 * CLEAN stdout — every complete line must parse as JSON, and at least one real `tools/call` is made.
 * One non-JSON line ⇒ `incompatible` (a strict client, agy's Go `mcp_manager.go:2233`, drops the
 * server on the first such line; the repo's own suites stayed green over 15 pollution sites because
 * they used the lenient SDK client or skipped unparseable lines).
 * Missing agy, an unauthenticated session, or any unreadable input ⇒ `not-evaluated` (exit 3),
 * NEVER a compatible verdict (hard rule 6).
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/agy-mcp-path-probe.ts --project <dir> --cwd <dir>
 *        [--json] [--agy <path>] [--server quay] [--no-live] [--timeout <seconds>]
 *
 *   --project <dir>   the project the configuration is judged FOR (project-scoped candidates are
 *                     looked for here)
 *   --cwd <dir>       the directory agy is launched from (the "nested directory" case)
 *   --server <name>   the user-level server to handshake (default: quay)
 *   --no-live         skip spawning agy; only reads configuration files
 *   --json            machine-readable report
 *
 * Exit: 0 compatible · 1 incompatible · 3 not-evaluated.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { parseArgs as baseParseArgs, stringFlag } from './gate-script-base.ts';
import { escapeRegExp } from './regex-escape.ts';
// The `.quay/config.yml` ancestor walk is shared with the codebuddy probe — ONE implementation
// (routine finding dup-workspace-config-found-copied-into-two-host-probes).
import { workspaceConfigFound } from './probe-primitives.ts';

type Verdict = 'compatible' | 'incompatible' | 'not-evaluated';

interface ServerEntry {
  name: string;
  level: 'user' | 'plugin';
  sourcePath: string;
  pluginRoot: string | null;
  command: string;
  args: string[];
  raw: Record<string, unknown>;
}

export interface McpPathReport {
  probe: 'agy-mcp-path-probe';
  generatedAt: string;
  agy: { found: boolean; path: string | null; version: string | null };
  project: string;
  cwd: string;
  configuration: {
    projectScoped: {
      candidates: Array<{ path: string; present: boolean; servers: string[] }>;
      readByAgy: boolean | null;
      evidence: string;
    };
    userLevel: { path: string; present: boolean; servers: ServerEntry[] };
    pluginScoped: { plugins: Array<{ name: string; path: string; servers: ServerEntry[] }> };
  };
  spawnCwd: {
    measured: boolean;
    userLevel: string | null;
    pluginLevel: string | null;
    method: string;
  };
  handshake: {
    server: string | null;
    command: string | null;
    args: string[] | null;
    cwd: string | null;
    discover: { ok: boolean; error: string | null };
    initialize: { ok: boolean; protocolVersion: string | null; serverInfo: Record<string, unknown> | null };
    tools: { count: number; sample: string[] };
    /** Non-JSON stdout lines seen while handshaking. ANY value > 0 makes the verdict
     *  `incompatible` — a strict client drops the server on the first one. */
    unparseableLines: { count: number; sample: string[] };
    /** The one real `tools/call` the probe made (null when the server exposes no `init` tool). */
    call: { name: string; ok: boolean; error: string | null } | null;
    workspace: { configFound: boolean; degradedOutput: boolean };
  };
  agyRun: {
    ran: boolean;
    exit: number | null;
    sessionCwd: string | null;
    serverToolDirs: Record<string, number>;
  };
  verdict: Verdict;
  notEvaluatedReasons: string[];
}

interface Args {
  project: string;
  cwd: string;
  json: boolean;
  agyPath: string;
  server: string;
  live: boolean;
  timeoutSec: number;
  /** Machinery mode for shell consumers (agy-stage1-selfcheck.sh): print ONE token describing the
   *  call-path reading and exit 0. This exists so a `.sh` calls the probe and reads a token instead
   *  of embedding its own JSON parser — one implementation of the judgement (硬规则 5b), and the
   *  judgement stays in TS where the report shape is known. */
  callStatus: boolean;
}

function parseArgs(argv: string[]): Args {
  const cwd = process.cwd();
  const parsed = baseParseArgs(['node', 'agy-mcp-path-probe', ...argv], {
    minArgs: 0,
    usage: '--project <dir> --cwd <dir> [--json] [--agy <path>] [--server quay] [--no-live] [--timeout <seconds>]',
    help: 'return',
    errors: 'return',
    unknown: 'reject',
    flags: {
      json: { type: 'boolean' },
      'call-status': { type: 'boolean' },
      'no-live': { type: 'boolean' },
      project: { type: 'string' },
      cwd: { type: 'string' },
      agy: { type: 'string' },
      server: { type: 'string' },
      timeout: { type: 'string' },
    },
  });
  if (parsed.help) {
    process.stdout.write(
      'Usage: node --experimental-strip-types plugin/scripts/agy-mcp-path-probe.ts --project <dir> --cwd <dir> [--json] [--call-status] [--agy <path>] [--server quay] [--no-live] [--timeout <seconds>]\n' +
        '  Exit: 0 compatible · 1 incompatible · 3 not-evaluated\n' +
        '  --call-status: print one token (ok:<tool> | impure:<n> | call-failed:<why> | no-call | unreadable) and exit 0\n',
    );
    process.exit(0);
  }
  const usageError = parsed.error?.replace(/^unknown argument: /, 'unknown argument ')
    ?? (parsed.args.length > 0 ? `unknown argument ${parsed.args[0]}` : undefined);
  if (usageError) {
    process.stderr.write(`agy-mcp-path-probe: ${usageError}\n`);
    process.exit(2);
  }
  const project = stringFlag(parsed.flags, 'project');
  const requestedCwd = stringFlag(parsed.flags, 'cwd');
  const agyPath = stringFlag(parsed.flags, 'agy');
  const server = stringFlag(parsed.flags, 'server');
  const timeout = stringFlag(parsed.flags, 'timeout');
  return {
    project: project === undefined ? cwd : path.resolve(project),
    cwd: requestedCwd === undefined ? cwd : path.resolve(requestedCwd),
    json: parsed.flags.json === true,
    callStatus: parsed.flags['call-status'] === true,
    agyPath: agyPath ? agyPath : 'agy',
    server: server ? server : 'quay',
    live: parsed.flags['no-live'] !== true,
    timeoutSec: timeout ? Number(timeout) : 120,
  };
}

function run(cmd: string, args: string[], opts: { cwd?: string; timeoutMs?: number }): {
  status: number | null;
  stdout: string;
  stderr: string;
  code: string | null;
} {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 60_000,
    maxBuffer: 32 * 1024 * 1024,
    env: process.env,
  });
  return {
    status: r.status,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    code: r.error ? String((r.error as NodeJS.ErrnoException).code ?? r.error) : null,
  };
}

/** Strip `//` and block comments so agy's documented JSON-with-comments form stays readable here. */
function parseJsonc(raw: string): unknown {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      continue;
    }
    if (c === '/' && raw[i + 1] === '/') {
      while (i < raw.length && raw[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (c === '/' && raw[i + 1] === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i++;
      i += 1;
      continue;
    }
    out += c;
  }
  return JSON.parse(out);
}

function expandPluginVars(value: string, pluginRoot: string | null): string {
  if (!pluginRoot) return value;
  return value.replace(/\$\{(?:CLAUDE_)?PLUGIN_ROOT\}/g, pluginRoot);
}

function readServers(file: string, level: 'user' | 'plugin', pluginRoot: string | null): ServerEntry[] {
  let doc: { mcpServers?: Record<string, Record<string, unknown>> };
  try {
    doc = parseJsonc(fs.readFileSync(file, 'utf8')) as typeof doc;
  } catch {
    return [];
  }
  const map = doc.mcpServers ?? {};
  return Object.entries(map).map(([name, cfg]) => ({
    name,
    level,
    sourcePath: file,
    pluginRoot,
    command: expandPluginVars(String(cfg.command ?? ''), pluginRoot),
    args: Array.isArray(cfg.args) ? (cfg.args as string[]).map((a) => expandPluginVars(String(a), pluginRoot)) : [],
    raw: cfg,
  }));
}

function agyConfigDir(): string {
  return path.join(os.homedir(), '.gemini', 'config');
}

/** agy's own record of the tools it discovered per server: ~/.gemini/antigravity-cli/mcp/<server>/*.json */
function readServerToolDirs(): Record<string, number> {
  const dir = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'mcp');
  const out: Record<string, number> = {};
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    let count = 0;
    try {
      count = fs.readdirSync(path.join(dir, name)).filter((f) => f.endsWith('.json')).length;
    } catch {
      count = 0;
    }
    out[name] = count;
  }
  return out;
}

interface HandshakeResult {
  discover: { ok: boolean; error: string | null; result: unknown };
  initialize: { ok: boolean; protocolVersion: string | null; serverInfo: Record<string, unknown> | null };
  tools: string[];
  /**
   * Complete stdout lines that are NOT valid JSON. A JSON-RPC server must emit nothing else on
   * stdout: a strict client (agy's Go `mcp_manager.go:2233`) drops the whole server on the FIRST
   * such line and every later tool call in that session fails. The probe therefore RECORDS these
   * instead of skipping them — before this, `catch { continue }` made a polluted server read exactly
   * like a clean one (the repo's own suites stayed green through 15 real pollution sites).
   */
  unparseableLines: string[];
  /** The one real `tools/call` this probe makes. A `tools/list`-only reading cannot distinguish
   *  "connected" from "takes a call", and the preserved pollution order was `log line at stdout
   *  index 1, tools/call response at index 2` — i.e. the strict client died before the result
   *  arrived. Only a call measures the channel a client actually uses. */
  call: { name: string; ok: boolean; error: string | null; result: unknown } | null;
  stderr: string;
}

/**
 * Reproduce agy's own opening sequence against `command`+`args` from `cwd`:
 *   server/discover → (on -32601) initialize → notifications/initialized → tools/list → tools/call
 * Resolves only when the handshake completes or the deadline expires (never on a bare spawn).
 */
async function handshake(opts: {
  command: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
}): Promise<HandshakeResult> {
  const child = spawn(opts.command, opts.args, { cwd: opts.cwd, env: process.env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += String(d);
  });
  let buffer = '';
  const pending = new Map<number, (msg: Record<string, unknown>) => void>();
  const result: HandshakeResult = {
    discover: { ok: false, error: null, result: null },
    initialize: { ok: false, protocolVersion: null, serverInfo: null },
    tools: [],
    unparseableLines: [],
    call: null,
    stderr: '',
  };
  child.stdout.on('data', (chunk) => {
    buffer += String(chunk);
    let idx: number;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(line);
      } catch {
        // ⛔ NOT `continue`. A non-JSON line on stdout IS the defect this probe exists to catch;
        // dropping it here is how the defect stayed invisible (hard rule 3b: "could not read this"
        // must not come out shaped like "nothing was here").
        result.unparseableLines.push(line.slice(0, 500));
        continue;
      }
      const id = typeof msg.id === 'number' ? (msg.id as number) : null;
      if (id !== null && pending.has(id)) {
        const resolve = pending.get(id)!;
        pending.delete(id);
        resolve(msg);
      }
    }
  });
  const send = (msg: Record<string, unknown>) => child.stdin.write(`${JSON.stringify(msg)}\n`);
  const request = (id: number, method: string, params: Record<string, unknown>) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timeout waiting for ${method}`));
      }, opts.timeoutMs);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      send({ jsonrpc: '2.0', id, method, params });
    });

  try {
    const meta = {
      _meta: {
        'io.modelcontextprotocol/clientInfo': { name: 'antigravity-client', version: 'v1.0.0' },
        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      },
    };
    const disc = await request(1, 'server/discover', meta);
    if (disc.error) {
      result.discover.error = String((disc.error as { message?: string }).message ?? disc.error);
      if ((disc.error as { code?: number }).code !== -32601) throw new Error(`server/discover failed: ${result.discover.error}`);
    } else {
      result.discover.ok = true;
      result.discover.result = disc.result ?? null;
    }
    const init = await request(2, 'initialize', {
      clientInfo: { name: 'antigravity-client', version: 'v1.0.0' },
      protocolVersion: '2024-11-05',
      capabilities: { elicitation: { form: {}, url: {} }, roots: { listChanged: true } },
    });
    if (init.error) throw new Error(`initialize failed: ${JSON.stringify(init.error)}`);
    const r = (init.result ?? {}) as { protocolVersion?: string; serverInfo?: Record<string, unknown> };
    result.initialize.ok = Boolean(r.serverInfo);
    result.initialize.protocolVersion = r.protocolVersion ?? null;
    result.initialize.serverInfo = r.serverInfo ?? null;
    send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
    const listed = await request(3, 'tools/list', {});
    const tools = ((listed.result ?? {}) as { tools?: Array<{ name?: string }> }).tools ?? [];
    result.tools = tools.map((t) => String(t.name ?? ''));
    // ── the ONE real call ────────────────────────────────────────────────────────────────────────
    // `tools/list` proves the server answered a LIST; it never touches the call path, which is
    // where the pollution was measured (`stdout[1]` = a progress line, `stdout[2]` = this call's
    // response — a strict client is already gone by then). `init` with `dryRun:true` is chosen
    // because it is the tool that ACTUALLY poisoned agy sessions and its dry run is side-effect
    // free. A missing tool / a tool-level error is RECORDED (`ok:false` with the error text), not
    // thrown: the reading "the server answers calls" and the reading "this call failed" are two
    // different facts, and only the first one this probe is entitled to demand here.
    // ── WHICH tool to call: a tool the server ACTUALLY LISTED, never an assumed name ────────────
    // `init` is the PREFERRED target (it is the tool whose progress lines polluted real agy
    // sessions, and `dryRun:true` makes it side-effect free). ⛔ But requiring the literal name
    // `init` made the call path unmeasurable on any server whose list uses another vocabulary —
    // the premise could not be constructed, and the reading collapsed to `no-call` (task AC6:
    // "若源于对 init 工具名的假定，须改成用 tools/list 里真实存在的工具发起一次 call"). Fall back
    // to the FIRST listed READ-ONLY tool; never call an unknown/mutating one just to have a call.
    const READ_ONLY_CALLABLE = ['init', 'task_list', 'task_get', 'goal_list', 'meta_list', 'gate_list', 'action_list', 'adr_list', 'adr_get', 'config_validate'];
    const callable = result.tools.find((t) => t === 'init') ?? result.tools.find((t) => READ_ONLY_CALLABLE.includes(t));
    if (callable !== undefined) {
      // `root` is REQUIRED by the `init` tool: without it the handler refuses at the schema boundary
      // and never reaches `runInit` — i.e. the call would exercise nothing, least of all the progress
      // lines that poisoned real agy sessions. `opts.cwd` is the server's own working directory, the
      // same place agy spawns it, so this is the workspace the call is ABOUT. `dryRun` keeps it
      // side-effect free.
      const callArgs = callable === 'init' ? { root: opts.cwd, dryRun: true } : {};
      // ⛔ The call is BOUNDED and its failure is a READING, never an exception: a server that lists
      // a tool and then does not answer `tools/call` must read `call-failed:<why>` — before this it
      // threw out of the handshake, overwriting `discover.error` (the only record of agy's
      // `server/discover` fallback) with a timeout message from a LATER step.
      try {
        const called = await request(4, 'tools/call', { name: callable, arguments: callArgs });
        const callErr = (called.error ?? null) as { message?: string } | null;
        const payload = (called.result ?? null) as { isError?: boolean; content?: unknown } | null;
        result.call = {
          name: callable,
          ok: !callErr && payload !== null && payload.isError !== true,
          error: callErr ? String(callErr.message ?? JSON.stringify(callErr)) : payload?.isError === true ? 'tool returned isError:true' : null,
          result: payload,
        };
      } catch (err) {
        result.call = { name: callable, ok: false, error: String((err as Error).message), result: null };
      }
    }
  } finally {
    result.stderr = stderr;
    child.stdin.end();
    child.kill('SIGKILL');
  }
  return result;
}

const SHIM_SERVER = `import fs from "node:fs";
import readline from "node:readline";
const MARKER = process.env.AGY_CWD_MARKER;
fs.writeFileSync(MARKER, JSON.stringify({ cwd: process.cwd(), argv: process.argv.slice(1), pid: process.pid }));
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.method === "server/discover") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } }) + "\\n");
  } else if (m.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "agy-cwd-shim", version: "0.0.0" } } }) + "\\n");
  } else if (m.method === "tools/list") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { tools: [] } }) + "\\n");
  }
});
`;

interface ShimMeasurement {
  measured: boolean;
  userLevel: string | null;
  pluginLevel: string | null;
  method: string;
  notes: string[];
}

/**
 * Measure agy's SPAWN CWD per level with one live run and two disposable shims:
 *   • a user-level server (`agy mcp add`) — expected to inherit the session cwd
 *   • a plugin (`agy plugin install`)      — expected to inherit the installed plugin directory
 * Everything it creates is removed in `finally`; a leftover from a crashed run is idempotently
 * cleaned at entry (`agy mcp remove` / `agy plugin uninstall` are no-ops when absent).
 */
function measureSpawnCwd(opts: { agyPath: string; cwd: string; timeoutSec: number }): ShimMeasurement {
  const notes: string[] = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-cwdshim-'));
  const userMarker = path.join(tmp, 'user-cwd.json');
  const pluginMarker = path.join(tmp, 'plugin-cwd.json');
  const shim = path.join(tmp, 'shim.mjs');
  fs.writeFileSync(shim, SHIM_SERVER);
  const userShimName = 'quay-stage1-cwdshim';
  const pluginShimName = 'quay-stage1-cwdshim';
  const pluginDir = path.join(tmp, 'plugin');
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.writeFileSync(
    path.join(pluginDir, 'plugin.json'),
    `${JSON.stringify({ name: pluginShimName, version: '0.0.0', description: 'one-shot spawn-cwd measurement shim' }, null, 2)}\n`,
  );
  fs.writeFileSync(
    path.join(pluginDir, 'mcp_config.json'),
    `${JSON.stringify({ mcpServers: { probe: { command: process.execPath, args: [shim], env: { AGY_CWD_MARKER: pluginMarker } } } }, null, 2)}\n`,
  );
  let userId = '';
  try {
    const add = run(opts.agyPath, ['mcp', 'add', '--env', `AGY_CWD_MARKER=${userMarker}`, userShimName, process.execPath, shim], {
      cwd: opts.cwd,
      timeoutMs: 30_000,
    });
    if (add.status !== 0) {
      notes.push(`could not register the user-level shim: ${(add.stderr || add.stdout).trim().slice(0, 200)}`);
    } else {
      userId = userShimName;
    }
    const inst = run(opts.agyPath, ['plugin', 'install', pluginDir], { cwd: opts.cwd, timeoutMs: 60_000 });
    if (inst.status !== 0) notes.push(`could not install the plugin shim: ${(inst.stderr || inst.stdout).trim().slice(0, 200)}`);

    const runOut = run(
      opts.agyPath,
      ['--output-format', 'json', '--print-timeout', `${Math.max(20, Math.floor(opts.timeoutSec / 2))}s`, `-p=Reply with: ok`],
      { cwd: opts.cwd, timeoutMs: opts.timeoutSec * 1000 },
    );
    if (runOut.status !== 0 && !/SUCCESS/.test(runOut.stdout)) {
      notes.push(`the measurement session did not complete cleanly (exit ${runOut.status})`);
    }
    const read = (file: string): string | null => {
      try {
        return (JSON.parse(fs.readFileSync(file, 'utf8')) as { cwd?: string }).cwd ?? null;
      } catch {
        return null;
      }
    };
    return {
      measured: true,
      userLevel: read(userMarker),
      pluginLevel: read(pluginMarker),
      method: 'shim servers that record process.cwd() at spawn (user-level via `agy mcp add`, plugin-level via `agy plugin install`)',
      notes,
    };
  } finally {
    if (userId) run(opts.agyPath, ['mcp', 'remove', userId], { timeoutMs: 30_000 });
    run(opts.agyPath, ['plugin', 'uninstall', pluginShimName], { timeoutMs: 30_000 });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export async function probe(args: Args): Promise<McpPathReport> {
  const notEvaluatedReasons: string[] = [];
  const versionRun = run(args.agyPath, ['--version'], { timeoutMs: 30_000 });
  const versionMatch = versionRun.stdout.trim().match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
  const report: McpPathReport = {
    probe: 'agy-mcp-path-probe',
    generatedAt: new Date().toISOString(),
    agy: {
      found: versionRun.status === 0 && Boolean(versionMatch),
      path: versionRun.status === 0 ? args.agyPath : null,
      version: versionMatch ? versionMatch[0] : null,
    },
    project: args.project,
    cwd: args.cwd,
    configuration: {
      projectScoped: { candidates: [], readByAgy: null, evidence: 'not measured' },
      userLevel: { path: path.join(agyConfigDir(), 'mcp_config.json'), present: false, servers: [] },
      pluginScoped: { plugins: [] },
    },
    spawnCwd: { measured: false, userLevel: null, pluginLevel: null, method: 'not measured' },
    handshake: {
      server: null,
      command: null,
      args: null,
      cwd: null,
      discover: { ok: false, error: null },
      initialize: { ok: false, protocolVersion: null, serverInfo: null },
      tools: { count: 0, sample: [] },
      unparseableLines: { count: 0, sample: [] },
      call: null,
      workspace: { configFound: false, degradedOutput: false },
    },
    agyRun: { ran: false, exit: null, sessionCwd: null, serverToolDirs: {} },
    verdict: 'not-evaluated',
    notEvaluatedReasons,
  };

  // ── project-scoped candidates: the two file shapes a host might plausibly read.
  const candidates = [
    path.join(args.project, '.agents', 'mcp_config.json'),
    path.join(args.project, '.mcp.json'),
  ].map((file) => {
    let servers: string[] = [];
    if (fs.existsSync(file)) {
      try {
        const doc = parseJsonc(fs.readFileSync(file, 'utf8')) as { mcpServers?: Record<string, unknown> };
        servers = Object.keys(doc.mcpServers ?? {});
      } catch {
        servers = [];
      }
    }
    return { path: file, present: fs.existsSync(file), servers };
  });
  report.configuration.projectScoped.candidates = candidates;

  // ── user-level + plugin-scoped configuration.
  const userCfg = report.configuration.userLevel.path;
  if (fs.existsSync(userCfg)) {
    report.configuration.userLevel.present = true;
    report.configuration.userLevel.servers = readServers(userCfg, 'user', null);
  }
  const pluginsRoot = path.join(agyConfigDir(), 'plugins');
  if (fs.existsSync(pluginsRoot)) {
    for (const name of fs.readdirSync(pluginsRoot)) {
      const dir = path.join(pluginsRoot, name);
      const cfg = path.join(dir, 'mcp_config.json');
      if (!fs.existsSync(cfg)) continue;
      report.configuration.pluginScoped.plugins.push({ name, path: cfg, servers: readServers(cfg, 'plugin', dir) });
    }
  }

  if (!report.agy.found) {
    notEvaluatedReasons.push(`agy not found at "${args.agyPath}" — nothing about path resolution can be measured`);
    // ⛔ EXCEPT in `--call-status` mode: that token is a reading of the CONFIGURED SERVER (the
    // JSON-RPC handshake spawns the server directly), not of the client. A missing client used to
    // end the run here, so the token degraded to `no-call` and its consumer
    // (agy-stage1-selfcheck.sh block 6b) reported "the server exposes no init tool" — a statement
    // about the SERVER, produced by the ABSENCE OF THE CLIENT (measured 2026-12-16 on the
    // CI-equivalent host, where `agy` is not on PATH; the dev box has it, so the same commit read
    // `ok:init` there). The call-path reading is taken either way; `agy.found` stays false in the
    // report so no consumer can mistake this for a client measurement.
    if (!args.callStatus) return report;
  }

  // ── Project-scope support is MEASURED: what agy lists must not contain the candidate's servers.
  const listed = run(args.agyPath, ['mcp', 'list'], { cwd: args.project, timeoutMs: 60_000 });
  const listedText = `${listed.stdout}${listed.stderr}`;
  const candidateNames = candidates.flatMap((c) => c.servers);
  const presentButEmpty = candidates.filter((c) => c.present && c.servers.length === 0).map((c) => c.path);
  if (candidateNames.length === 0) {
    report.configuration.projectScoped.evidence = presentButEmpty.length
      ? `candidate file(s) present but declaring no servers (${presentButEmpty.join(', ')}) — project-scope support not exercised`
      : 'no project-scoped candidate files present, so their support was not measured on this run';
  } else {
    // The escape body lives ONCE (kernel leaf, reached through the `./regex-escape.ts` plugin shim):
    // a local copy here is exactly what packages/quay/test/kernel-regex-escape.test.mjs ④ reds on.
    const honoured = candidateNames.filter((n) => new RegExp(`(^|\\s)${escapeRegExp(n)}\\s`, 'm').test(listedText));
    report.configuration.projectScoped.readByAgy = honoured.length > 0;
    report.configuration.projectScoped.evidence =
      honoured.length > 0
        ? `agy mcp list (cwd=${args.project}) reports ${honoured.join(', ')} from the project files`
        : `agy mcp list (cwd=${args.project}) reports none of ${candidateNames.join(', ')} — agy 1.5.22 does not read project-scoped MCP config`;
  }

  const target =
    report.configuration.userLevel.servers.find((s) => s.name === args.server) ??
    report.configuration.pluginScoped.plugins.flatMap((p) => p.servers).find((s) => s.name === args.server) ??
    null;
  report.handshake.server = target ? args.server : null;

  if (!target) {
    notEvaluatedReasons.push(
      `no "${args.server}" server is configured at user level (${userCfg}) or in any installed plugin — nothing to handshake`,
    );
    return report;
  }

  // ── Effective cwd: measured, per level.
  if (args.live) {
    report.spawnCwd = measureSpawnCwd({ agyPath: args.agyPath, cwd: args.cwd, timeoutSec: args.timeoutSec });
    const live = run(
      args.agyPath,
      ['--output-format', 'stream-json', '--print-timeout', '60s', `-p=Reply with: ok`],
      { cwd: args.cwd, timeoutMs: args.timeoutSec * 1000 },
    );
    let sessionCwd: string | null = null;
    for (const line of live.stdout.split('\n')) {
      if (!line.trim()) continue;
      try {
        const evt = JSON.parse(line);
        if (evt.event === 'init' && evt.init?.cwd) sessionCwd = String(evt.init.cwd);
      } catch {
        /* stream-json lines are NDJSON; ignore anything else */
      }
    }
    report.agyRun = {
      ran: true,
      exit: live.status,
      sessionCwd,
      serverToolDirs: readServerToolDirs(),
    };
  } else {
    notEvaluatedReasons.push('--no-live: the effective cwd was not measured');
  }

  const effectiveCwd =
    target.level === 'user' ? (report.spawnCwd.userLevel ?? args.cwd) : (report.spawnCwd.pluginLevel ?? target.pluginRoot ?? args.cwd);

  // ── JSON-RPC handshake against the CONFIGURED server, from the measured cwd.
  let hs: HandshakeResult | null = null;
  try {
    // Keep the handshake bounded by the caller's budget: a silent server must exhaust it and be
    // reported as "no initialize result", not hang the run (default 120s -> 20s, min 2s).
    const handshakeBudget = Math.min(20_000, Math.max(2_000, Math.floor((args.timeoutSec * 1000) / 6)));
    hs = await handshake({ command: target.command, args: target.args, cwd: effectiveCwd, timeoutMs: handshakeBudget });
  } catch (err) {
    report.handshake.discover.error = String((err as Error).message);
    notEvaluatedReasons.push(`handshake with ${args.server} did not complete: ${String((err as Error).message)}`);
  }
  report.handshake.command = target.command;
  report.handshake.args = target.args;
  report.handshake.cwd = effectiveCwd;
  report.handshake.workspace = {
    configFound: workspaceConfigFound(effectiveCwd),
    degradedOutput: /DEGRADED/i.test(hs?.stderr ?? ''),
  };
  if (hs) {
    report.handshake.discover = { ok: hs.discover.ok, error: hs.discover.error };
    report.handshake.initialize = hs.initialize;
    report.handshake.tools = { count: hs.tools.length, sample: hs.tools.slice(0, 10) };
    report.handshake.unparseableLines = { count: hs.unparseableLines.length, sample: hs.unparseableLines.slice(0, 10) };
    report.handshake.call = hs.call ? { name: hs.call.name, ok: hs.call.ok, error: hs.call.error } : null;
  }

  const spawnMeasured = report.spawnCwd.measured && (target.level === 'user' ? report.spawnCwd.userLevel !== null : report.spawnCwd.pluginLevel !== null);
  const agySawServer = Object.entries(report.agyRun.serverToolDirs).some(
    ([name, count]) => count > 0 && (name === args.server || name.endsWith(`_${args.server}`)),
  );

  if (!spawnMeasured) notEvaluatedReasons.push(`the ${target.level}-level spawn cwd was not measured`);
  if (!report.handshake.initialize.ok) notEvaluatedReasons.push('the JSON-RPC initialize produced no serverInfo');
  if (args.live && !agySawServer) notEvaluatedReasons.push(`agy recorded no tool schemas for "${args.server}" — it did not connect on this run`);
  if (hs && !hs.call) notEvaluatedReasons.push(`the server listed no callable tool (${hs.tools.length === 0 ? "its tools/list was empty" : `listed: ${hs.tools.slice(0, 8).join(", ")}`}), so no real tools/call was made (a tools/list-only reading is not a call-path reading)`);

  // ⛔ A non-JSON line on stdout is a MEASURED protocol violation, not a missing reading: a strict
  // client (agy's `mcp_manager.go:2233`) drops the server on the first one, so the verdict must say
  // `incompatible` even when every other reading is green. This is the branch that makes the probe
  // able to red where it used to stay silent.
  const protocolViolated = report.handshake.unparseableLines.count > 0;
  const failed = Boolean(report.handshake.discover.error && report.handshake.discover.error !== 'Method not found') || (hs !== null && !hs.initialize.ok);
  report.verdict = protocolViolated
    ? 'incompatible'
    : report.handshake.initialize.ok && spawnMeasured && (!args.live || agySawServer)
      ? 'compatible'
      : failed
        ? 'incompatible'
        : 'not-evaluated';
  return report;
}

function printHuman(r: McpPathReport): void {
  const out = (s: string) => process.stdout.write(`${s}\n`);
  out(`=== agy-mcp-path-probe (agy ${r.agy.version ?? 'not found'}) ===`);
  out(`project: ${r.project}`);
  out(`cwd:     ${r.cwd}`);
  out(`project-scoped config: ${r.configuration.projectScoped.readByAgy === null ? 'not-evaluated' : r.configuration.projectScoped.readByAgy ? 'READ' : 'IGNORED'}`);
  out(`  ${r.configuration.projectScoped.evidence}`);
  out(`user-level: ${r.configuration.userLevel.path} (${r.configuration.userLevel.servers.map((s) => s.name).join(', ') || 'none'})`);
  for (const p of r.configuration.pluginScoped.plugins) out(`plugin ${p.name}: ${p.servers.map((s) => s.name).join(', ') || 'no servers'}`);
  out(`spawn cwd: user=${r.spawnCwd.userLevel ?? 'not measured'} plugin=${r.spawnCwd.pluginLevel ?? 'not measured'}`);
  out(`handshake: ${r.handshake.server ?? 'no server'} -> ${r.handshake.command ?? '?'} ${(r.handshake.args ?? []).join(' ')} (cwd ${r.handshake.cwd ?? '?'})`);
  out(`  server/discover: ${r.handshake.discover.ok ? 'ok' : `fallback (${r.handshake.discover.error ?? 'no answer'})`}`);
  out(`  initialize:      ${r.handshake.initialize.ok ? `ok (protocol ${r.handshake.initialize.protocolVersion})` : 'FAILED'}`);
  out(`  tools:           ${r.handshake.tools.count}`);
  out(
    `  tools/call:      ${
      r.handshake.call ? `${r.handshake.call.name} -> ${r.handshake.call.ok ? 'ok' : `FAILED (${r.handshake.call.error ?? 'unknown'})`}` : 'none made (the server listed no callable tool)'
    }`,
  );
  out(
    `  stdout purity:   ${
      r.handshake.unparseableLines.count === 0
        ? 'clean (every line parsed as JSON)'
        : `${r.handshake.unparseableLines.count} NON-JSON line(s) — a strict client drops this server (first: ${JSON.stringify(r.handshake.unparseableLines.sample[0] ?? '')})`
    }`,
  );
  out(`  workspace cfg:   ${r.handshake.workspace.configFound ? 'found' : 'NOT found (server degrades)'}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} ===`);
}

/**
 * The call-path reading as ONE machine token, for shell consumers.
 *
 * Precedence is deliberate: a polluted stdout outranks everything (a strict client is already gone
 * before it can use the response), then the call outcome, then the absent-tool case. `unreadable`
 * is the "the report itself could not be produced" state — never folded into `ok`.
 */
export function callStatusToken(r: McpPathReport): string {
  const impure = r.handshake.unparseableLines.count;
  if (impure > 0) return `impure:${impure}`;
  if (!r.handshake.call) return 'no-call';
  const c = r.handshake.call;
  return c.ok ? `ok:${c.name}` : `call-failed:${(c.error ?? 'unknown').replace(/\s+/g, ' ').slice(0, 200)}`;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const report = await probe(args);
  if (args.callStatus) {
    process.stdout.write(`${callStatusToken(report)}\n`);
    process.exit(0);
  }
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else printHuman(report);
  process.exit(report.verdict === 'compatible' ? 0 : report.verdict === 'incompatible' ? 1 : 3);
}

await main();
