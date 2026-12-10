// codebuddy-probe-lib.ts — the shared measuring primitives behind the two Phase 0 CodeBuddy
// probes (`codebuddy-compat-probe.ts`, `codebuddy-mcp-path-probe.ts`), task
// gap-codebuddy-mcp-phase0-probe / goal AC-954.
//
// ── WHY A LIB AND NOT A COPY IN EACH PROBE ──────────────────────────────────────────────────────
// Both probes must answer the same three questions the same way, or their readings stop being
// comparable (硬规则 5b: the second copy drifts silently):
//   • what did we SPAWN (argv, cwd, env overrides), recorded for EVERY invocation so "no model
//     service was called" is a reading rather than a claim;
//   • did the CURRENT USER'S `~/.codebuddy` CONFIG change while we ran (sha256 / size / mtime
//     before vs after — a byte-level reading, never "we did not mean to write");
//   • which MCP configuration SCOPE produced the server list we then handshake.
//
// ── THE ISOLATION MECHANISM (measured on CodeBuddy 2.190.0, 2026-12-10) ─────────────────────────
// `CODEBUDDY_CONFIG_DIR` is the CLI's config root (default `~/.codebuddy`; it is where `mcp add`
// writes both the user-scope `.mcp.json` and the local-scope `.codebuddy.json`). `HOME` is
// redirected alongside it so nothing else the CLI writes can land in the real user home. Both are
// set on EVERY spawned CLI, and `runCodebuddy` records them in the invocation log — the log is the
// product, not a comment.
//
// ── THE MODEL-SERVICE BOUNDARY ──────────────────────────────────────────────────────────────────
// Phase 0 must not call a model service. This lib does not trust itself to remember that: it
// (a) forces `CODEBUDDY_BASE_URL` to an unreachable loopback address on every invocation (a model
// request then fails immediately instead of reaching a provider), and (b) classifies every argv —
// anything that would start an agent session/prompt (`-p`, `--print`, `--acp`, `--serve`, or a bare
// positional prompt) is `modelCapable: true`, and both probes require ZERO model-capable
// invocations for their `noModelCalls` check to pass.
//
// ⛔ THREE-VALUED EVERYWHERE (硬规则 3b): every state is `passed` / `failed` / `not-evaluated`, and
// `not-evaluated` always carries a non-empty reason. A missing reading is never folded into a pass.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export type Verdict = 'passed' | 'failed' | 'not-evaluated';

export interface CheckResult {
  state: Verdict;
  detail: string;
  evidence?: Record<string, unknown>;
}

/** One negative arm (a deliberately broken input). `state` answers "did this probe obtain a
 *  reading that DISTINGUISHES this arm from a healthy pass?" — `failed` means the broken arm was
 *  reported healthy (silent success), which is the defect class the arm exists to catch. */
export interface ArmResult {
  state: Verdict;
  detail: string;
  /** true = the arm's failure was visible in the CLI's own output (no connected server named). */
  failureDetected: boolean | null;
  /** true = the CLI NAMED the cause (e.g. an error about the config file), false = it silently
   *  behaved as if the input were empty, null = no reading. */
  diagnosticNamed: boolean | null;
  evidence?: Record<string, unknown>;
}

export interface InvocationRecord {
  seq: number;
  at: string;
  argv: string[];
  cwd: string;
  homeDir: string | null;
  configDir: string | null;
  blockedModelBaseUrl: string | null;
  exit: number | null;
  signal: string | null;
  error: string | null;
  durationMs: number;
  stdoutBytes: number;
  stderrBytes: number;
  modelCapable: boolean;
}

/** One isolated root: HOME + config dir + a temp workspace with a nested directory. */
export interface Isolation {
  root: string;
  homeDir: string;
  configDir: string;
  workspace: string;
  nestedCwd: string;
}

/** The address every spawned CLI is pointed at: a discard port, so an accidental model request can
 *  never reach a provider (it fails locally). Chosen from RFC 6890's discard range. */
export const BLOCKED_MODEL_BASE_URL = 'http://127.0.0.1:1';

const MODEL_SESSION_FLAGS = ['-p', '--print', '--acp', '--serve', '--resume', '-c', '--continue'];
const CLI_SUBCOMMANDS = new Set(['mcp', 'config', 'doctor', 'plugin', 'plugins', 'project', 'sandbox']);

/**
 * Would this argv start an agent session (and therefore a model request)?
 * Flags that only read local state (`--version`, `mcp list`, `mcp add-json`) are NOT model-capable;
 * a bare positional token (a prompt) or a session/bridge flag IS. Deliberately conservative: an
 * argv this function does not recognise as local-only is treated as model-capable.
 */
export function isModelCapableArgv(argv: readonly string[]): boolean {
  if (argv.some((a) => MODEL_SESSION_FLAGS.includes(a) || a.startsWith('--print='))) return true;
  const firstPositional = argv.find((a) => !a.startsWith('-'));
  if (firstPositional === undefined) return false;
  return !CLI_SUBCOMMANDS.has(firstPositional);
}

export function makeIsolation(prefix = 'codebuddy-phase0-'): Isolation {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const homeDir = path.join(root, 'home');
  const configDir = path.join(root, 'config');
  const workspace = path.join(root, 'workspace');
  const nestedCwd = path.join(workspace, 'nested', 'deeper');
  for (const dir of [homeDir, configDir, workspace, nestedCwd]) fs.mkdirSync(dir, { recursive: true });
  return { root, homeDir, configDir, workspace, nestedCwd };
}

export function removeIsolation(iso: Isolation): void {
  fs.rmSync(iso.root, { recursive: true, force: true });
}

/** The env EVERY CodeBuddy spawn runs under. The three keys are the isolation mechanism itself:
 *  config root, home, and the blocked model endpoint (see the header). */
export function isolatedEnv(iso: Isolation, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    HOME: iso.homeDir,
    CODEBUDDY_CONFIG_DIR: iso.configDir,
    CODEBUDDY_BASE_URL: BLOCKED_MODEL_BASE_URL,
    ...extra,
  };
}

export interface RunOutcome {
  status: number | null;
  signal: string | null;
  error: string | null;
  stdout: string;
  stderr: string;
  record: InvocationRecord;
}

/** Spawn the CLI ONCE, with the isolated env, and append the invocation record. `bin` may be a
 *  path that does not exist — that is the missing-CLI arm, and ENOENT is a reading, not a throw. */
export function runCodebuddy(opts: {
  bin: string;
  args: string[];
  cwd: string;
  iso: Isolation;
  extraEnv?: Record<string, string>;
  timeoutMs: number;
  log: InvocationRecord[];
}): RunOutcome {
  const env = isolatedEnv(opts.iso, opts.extraEnv);
  const started = Date.now();
  const r = spawnSync(opts.bin, opts.args, {
    cwd: opts.cwd,
    env,
    encoding: 'utf8',
    timeout: opts.timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
  });
  const error = r.error ? String((r.error as NodeJS.ErrnoException).code ?? r.error.message ?? r.error) : null;
  const stdout = r.stdout ?? '';
  const stderr = r.stderr ?? '';
  const record: InvocationRecord = {
    seq: opts.log.length + 1,
    at: new Date().toISOString(),
    argv: [...opts.args],
    cwd: opts.cwd,
    homeDir: opts.iso.homeDir,
    configDir: opts.iso.configDir,
    blockedModelBaseUrl: BLOCKED_MODEL_BASE_URL,
    exit: r.status,
    signal: r.signal ?? null,
    error,
    durationMs: Date.now() - started,
    stdoutBytes: Buffer.byteLength(stdout),
    stderrBytes: Buffer.byteLength(stderr),
    modelCapable: isModelCapableArgv(opts.args),
  };
  opts.log.push(record);
  return { status: r.status, signal: r.signal ?? null, error, stdout, stderr, record };
}

export function parseVersion(raw: string): string | null {
  const m = raw.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
  return m ? m[0] : null;
}

// ── fingerprints: "was the user's config written?" ────────────────────────────────────────────────

export interface FileFingerprint {
  path: string;
  kind: 'file' | 'dir' | null;
  exists: boolean;
  size: number | null;
  mtimeMs: number | null;
  sha256: string | null;
  /** directory-only: recursive entry count + the newest mtime seen (bounded; `truncated` says so). */
  entryCount: number | null;
  maxMtimeMs: number | null;
  truncated: boolean;
  error: string | null;
}

const HASH_SIZE_LIMIT = 4 * 1024 * 1024;
const WALK_ENTRY_LIMIT = 50_000;

function walkStats(root: string): { entryCount: number; maxMtimeMs: number | null; truncated: boolean } {
  const stack: string[] = [root];
  let entryCount = 0;
  let maxMtimeMs: number | null = null;
  let truncated = false;
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      entryCount += 1;
      if (entryCount > WALK_ENTRY_LIMIT) return { entryCount, maxMtimeMs, truncated: true };
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        stack.push(p);
        continue;
      }
      try {
        const st = fs.statSync(p);
        if (maxMtimeMs === null || st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
      } catch {
        /* an unreadable entry is skipped; the count still moved */
      }
    }
  }
  return { entryCount, maxMtimeMs, truncated };
}

export function fingerprintPaths(paths: string[]): Record<string, FileFingerprint> {
  const out: Record<string, FileFingerprint> = {};
  for (const p of paths) {
    const base: FileFingerprint = {
      path: p,
      kind: null,
      exists: false,
      size: null,
      mtimeMs: null,
      sha256: null,
      entryCount: null,
      maxMtimeMs: null,
      truncated: false,
      error: null,
    };
    let st: fs.Stats;
    try {
      st = fs.statSync(p);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      out[p] = { ...base, error: code === 'ENOENT' ? null : String(code ?? (err as Error).message) };
      continue;
    }
    if (st.isDirectory()) {
      const walk = walkStats(p);
      out[p] = {
        ...base,
        kind: 'dir',
        exists: true,
        mtimeMs: Math.round(st.mtimeMs),
        entryCount: walk.entryCount,
        maxMtimeMs: walk.maxMtimeMs === null ? null : Math.round(walk.maxMtimeMs),
        truncated: walk.truncated,
      };
      continue;
    }
    let sha256: string | null = null;
    let error: string | null = null;
    if (st.size <= HASH_SIZE_LIMIT) {
      try {
        sha256 = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      } catch (err) {
        error = String((err as NodeJS.ErrnoException).code ?? (err as Error).message);
      }
    }
    out[p] = { ...base, kind: 'file', exists: true, size: st.size, mtimeMs: Math.round(st.mtimeMs), sha256, error };
  }
  return out;
}

/** The paths whose content IS the user's CodeBuddy configuration (never state/cache/traces: the
 *  claim under test is "the config was not written", and a concurrent session may legitimately
 *  touch runtime state). */
export function userConfigPaths(realHome: string = os.homedir()): { configDir: string; paths: string[] } {
  const configDir = path.join(realHome, '.codebuddy');
  return {
    configDir,
    paths: [
      path.join(configDir, 'settings.json'),
      path.join(configDir, '.mcp.json'),
      path.join(configDir, '.codebuddy.json'),
      path.join(realHome, '.codebuddy.json'),
    ],
  };
}

export function diffFingerprints(
  before: Record<string, FileFingerprint>,
  after: Record<string, FileFingerprint>,
): string[] {
  const diffs: string[] = [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const k of keys) {
    const a = before[k];
    const b = after[k];
    if (!a || !b) {
      diffs.push(`${k}: fingerprint missing on one side`);
      continue;
    }
    if (a.exists !== b.exists) diffs.push(`${k}: exists ${a.exists} -> ${b.exists}`);
    if (a.size !== b.size) diffs.push(`${k}: size ${a.size} -> ${b.size}`);
    if (a.mtimeMs !== b.mtimeMs) diffs.push(`${k}: mtimeMs ${a.mtimeMs} -> ${b.mtimeMs}`);
    if (a.sha256 !== b.sha256) diffs.push(`${k}: sha256 ${a.sha256} -> ${b.sha256}`);
    if (a.entryCount !== b.entryCount) diffs.push(`${k}: entryCount ${a.entryCount} -> ${b.entryCount}`);
    if (a.maxMtimeMs !== b.maxMtimeMs) diffs.push(`${k}: maxMtimeMs ${a.maxMtimeMs} -> ${b.maxMtimeMs}`);
  }
  return diffs;
}

// ── the user's current (unconfigured) state, measured read-only ──────────────────────────────────

export interface McpConfigFileReading {
  path: string;
  present: boolean;
  readable: boolean;
  parseError: string | null;
  servers: string[] | null;
  bytes: number | null;
}

export interface CurrentUserConfigReading {
  homeDir: string;
  configDir: string;
  configDirPresent: boolean;
  files: McpConfigFileReading[];
  /** Server names across every readable scope file. Empty is a FACT (this user has none), not an
   *  unexamined value — `state` says which of the two it is. */
  servers: string[];
  state: 'present-configured' | 'present-unconfigured' | 'absent' | 'not-evaluated';
  reasons: string[];
}

export function readMcpConfigFile(file: string): McpConfigFileReading {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return {
      path: file,
      present: code !== 'ENOENT',
      readable: false,
      parseError: code === 'ENOENT' ? null : String(code ?? (err as Error).message),
      servers: null,
      bytes: null,
    };
  }
  try {
    const parsed = JSON.parse(raw) as { mcpServers?: Record<string, unknown> };
    const map = parsed && typeof parsed === 'object' && parsed.mcpServers && typeof parsed.mcpServers === 'object'
      ? Object.keys(parsed.mcpServers)
      : [];
    return { path: file, present: true, readable: true, parseError: null, servers: map, bytes: Buffer.byteLength(raw) };
  } catch (err) {
    return {
      path: file,
      present: true,
      readable: true,
      parseError: `not JSON: ${(err as Error).message}`,
      servers: null,
      bytes: Buffer.byteLength(raw),
    };
  }
}

export function readCurrentUserConfig(realHome: string = os.homedir()): CurrentUserConfigReading {
  const { configDir, paths } = userConfigPaths(realHome);
  const reasons: string[] = [];
  const files = paths.map(readMcpConfigFile);
  const configDirPresent = fs.existsSync(configDir);
  const unreadable = files.filter((f) => f.present && !f.readable);
  const unparsable = files.filter((f) => f.parseError !== null);
  const servers = [...new Set(files.flatMap((f) => f.servers ?? []))].sort();
  for (const f of unreadable) reasons.push(`${f.path}: present but unreadable (${f.parseError ?? 'permission'}) — its servers are unexamined`);
  for (const f of unparsable) reasons.push(`${f.path}: ${f.parseError} — its servers are unexamined`);
  if (!configDirPresent && files.every((f) => !f.present)) {
    return { homeDir: realHome, configDir, configDirPresent, files, servers: [], state: 'absent', reasons };
  }
  if (unreadable.length > 0 || unparsable.length > 0) {
    return { homeDir: realHome, configDir, configDirPresent, files, servers, state: 'not-evaluated', reasons };
  }
  return {
    homeDir: realHome,
    configDir,
    configDirPresent,
    files,
    servers,
    state: servers.length > 0 ? 'present-configured' : 'present-unconfigured',
    reasons,
  };
}

/**
 * Local scope is PER-PROJECT: measured on CodeBuddy 2.190.0, `mcp add` (default scope `local`)
 * writes `<configDir>/.codebuddy.json` as `{ projects: { "<projectDir>": { mcpServers: {...} } } }`
 * and `mcp list` only sees those servers when the CLI's cwd IS that exact project dir. Reading the
 * file as a flat `{mcpServers}` map would report "no servers" for a scope that does hold one — the
 * 硬规则 3b shape (a readability failure masquerading as absence), so this helper exists.
 */
export function readLocalScopeServers(
  configDir: string,
  projectDir: string,
): { path: string; present: boolean; readable: boolean; parseError: string | null; servers: string[] | null; matchedProject: string | null; shape: 'per-project' | 'flat' | 'unreadable' } {
  const file = path.join(configDir, '.codebuddy.json');
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return { path: file, present: code !== 'ENOENT', readable: false, parseError: code === 'ENOENT' ? null : String(code ?? (err as Error).message), servers: null, matchedProject: null, shape: 'unreadable' };
  }
  let parsed: { mcpServers?: Record<string, unknown>; projects?: Record<string, { mcpServers?: Record<string, unknown> }> };
  try {
    parsed = JSON.parse(raw) as typeof parsed;
  } catch (err) {
    return { path: file, present: true, readable: true, parseError: `not JSON: ${(err as Error).message}`, servers: null, matchedProject: null, shape: 'unreadable' };
  }
  if (parsed.projects && typeof parsed.projects === 'object') {
    const project = parsed.projects[projectDir];
    const servers = project && project.mcpServers && typeof project.mcpServers === 'object' ? Object.keys(project.mcpServers) : [];
    return { path: file, present: true, readable: true, parseError: null, servers, matchedProject: project ? projectDir : null, shape: 'per-project' };
  }
  if (parsed.mcpServers && typeof parsed.mcpServers === 'object') {
    return { path: file, present: true, readable: true, parseError: null, servers: Object.keys(parsed.mcpServers), matchedProject: projectDir, shape: 'flat' };
  }
  return { path: file, present: true, readable: true, parseError: null, servers: [], matchedProject: null, shape: 'per-project' };
}

// ── `mcp list` parsing (the CLI's own health-check output) ───────────────────────────────────────

export type McpListStatus = 'connected' | 'failed-to-connect' | 'needs-approval' | 'unknown';

export interface McpListEntry {
  name: string;
  commandLine: string | null;
  status: McpListStatus;
  raw: string;
}

export interface McpListReading {
  /** The CLI printed its health-check header, i.e. it actually tried to connect. */
  healthChecked: boolean;
  noneConfigured: boolean;
  entries: McpListEntry[];
  errorText: string | null;
  raw: string;
}

/**
 * Parse `codebuddy mcp list`. Measured shapes (CodeBuddy 2.190.0, 2026-12-10):
 *   `name: <argv...> - ✓ Connected`          (stdout)
 *   `name: <argv...> - ✗ Failed to connect`  (stdout)
 *   `name: <argv...> - Needs approval`       (STDERR — measured; parsing stdout alone silently
 *                                             loses the project-scope arm, which is exactly the
 *                                             "absent vs unexamined" confusion 硬规则 3b forbids)
 *   `No MCP servers configured. Use \`codebuddy mcp add\` to add a server.` (stdout)
 * `stderr` is therefore scanned too; both raw streams are kept in `raw`. An unrecognised line
 * becomes an entry with status `unknown` — never silently dropped.
 */
export function parseMcpList(stdout: string, stderr = ''): McpListReading {
  const raw = stderr ? `${stdout}\n--- stderr ---\n${stderr}` : stdout;
  const text = raw;
  const healthChecked = /Checking MCP server health/i.test(text);
  const noneConfigured = /No MCP servers configured/i.test(text);
  const entries: McpListEntry[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    const m = trimmed.match(/^([A-Za-z0-9_.:-]+):\s*(.*)$/);
    if (!m) continue;
    const name = m[1];
    const rest = m[2];
    if (/\bConnected\b/.test(rest) && !/Failed to connect/i.test(rest)) {
      entries.push({ name, commandLine: null, status: 'connected', raw: trimmed });
      continue;
    }
    if (/Failed to connect/i.test(rest) || /✗/.test(rest)) {
      const idx = rest.indexOf(' - ');
      entries.push({ name, commandLine: idx >= 0 ? rest.slice(0, idx) : rest, status: 'failed-to-connect', raw: trimmed });
      continue;
    }
    if (/Needs approval/i.test(rest)) {
      const idx = rest.indexOf(' - ');
      entries.push({ name, commandLine: idx >= 0 ? rest.slice(0, idx) : rest, status: 'needs-approval', raw: trimmed });
      continue;
    }
    entries.push({ name, commandLine: rest, status: 'unknown', raw: trimmed });
  }
  // Fill commandLine for connected entries too (they are `name: argv - ✓ Connected`).
  for (const e of entries) {
    if (e.commandLine !== null) continue;
    const m = e.raw.match(/^[^:]+:\s*(.*?)\s*-\s*(?:✓|✗)/);
    e.commandLine = m ? m[1] : null;
  }
  const errorText = healthChecked || noneConfigured || entries.length > 0 ? null : text.trim() || null;
  return { healthChecked, noneConfigured, entries, errorText, raw };
}

export function findEntry(reading: McpListReading, name: string): McpListEntry | null {
  return reading.entries.find((e) => e.name === name) ?? null;
}

// ── embedded MCP shims (written into the isolated root; never into the repo) ─────────────────────

/**
 * A recording stdio MCP server. It records, in `<marker>`:
 *   {ev:'spawn', cwd, argv, mode, toolNames}  ← the ONLY direct reading of the client's spawn cwd/argv
 *                                            (plus the fixture's own tool names, labelled fixture)
 *   {ev:'request', method, id, params}     ← one line per client request (initialize carries clientInfo)
 * Modes: `ok` (initialize + 2 tools), `fail-init` (initialize error), `tools-error` (initialize OK,
 * tools/list fails), `silent` (never answers).
 */
export const RECORDING_SHIM = `import fs from "node:fs";
import readline from "node:readline";
const marker = process.env.CODEBUDDY_PROBE_MARKER;
const mode = process.env.CODEBUDDY_PROBE_MODE || "ok";
const TOOLS = [{ name: "probe_tool_alpha", description: "first fixture tool", inputSchema: { type: "object" } }, { name: "probe_tool_beta", description: "second fixture tool", inputSchema: { type: "object" } }];
const write = (o) => { if (marker) fs.appendFileSync(marker, JSON.stringify(o) + "\\n"); };
write({ ev: "spawn", cwd: process.cwd(), argv: process.argv.slice(1), pid: process.pid, mode, toolNames: TOOLS.map((t) => t.name) });
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  write({ ev: "request", method: m.method, id: m.id === undefined ? null : m.id, params: m.method === "initialize" ? m.params : undefined });
  if (mode === "silent" || m.id === undefined) return;
  const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  if (m.method === "initialize") {
    if (mode === "fail-init") { out({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "initialize refused by fixture" } }); return; }
    out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "codebuddy-phase0-shim", version: "0.0.0" } } });
  } else if (m.method === "tools/list") {
    if (mode === "tools-error") { out({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: "tools/list refused by fixture" } }); return; }
    out({ jsonrpc: "2.0", id: m.id, result: { tools: TOOLS } });
  } else {
    out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  }
});
rl.on("close", () => process.exit(0));
process.stdin.on("end", () => process.exit(0));
setTimeout(() => process.exit(0), 60000);
`;

/**
 * A TRANSPARENT stdio proxy: CodeBuddy spawns it, it spawns the real target and forwards every
 * line in both directions, logging each one to `<log>`. This is how the report can say "the
 * CLIENT completed initialize and discovered N tools" — the requests/responses in the log are the
 * client's own, not the probe's. It adds no behaviour: a line it cannot forward is a line the
 * client cannot get, so the proxy cannot manufacture a successful handshake.
 */
export const PROXY_SHIM = `import fs from "node:fs";
import { spawn } from "node:child_process";
import readline from "node:readline";
const logPath = process.env.CODEBUDDY_PROXY_LOG;
const target = JSON.parse(process.env.CODEBUDDY_PROXY_TARGET);
const write = (o) => fs.appendFileSync(logPath, JSON.stringify(o) + "\\n");
write({ ev: "proxy-spawn", cwd: process.cwd(), pid: process.pid, target });
const child = spawn(target.command, target.args, {
  cwd: process.cwd(),
  env: Object.assign({}, process.env, target.env || {}),
  stdio: ["pipe", "pipe", "pipe"],
});
child.stderr.on("data", (d) => process.stderr.write(d));
const clientLines = readline.createInterface({ input: process.stdin });
clientLines.on("line", (line) => {
  write({ ev: "client->server", line });
  child.stdin.write(line + "\\n");
});
// ONE interface per stream (two readlines on the same fd would each buffer independently and
// could split a line): the client's stdin END means the session is over.
//
// ⛔ THE PROXY MUST NOT EXIT ON A TIMER AFTER stdin ENDS. Measured flake: a 250 ms grace window
// dropped the server's initialize/tools responses under load (the log then showed the client's
// request with no matching response — "initialize failed" for a perfectly healthy server). The
// correct sequence is: end the child's stdin, let the server answer and exit, and exit on the
// child's close event (emitted after its stdout is drained). The kill below is a 5 s SAFETY valve for
// a server that never exits, not the normal path.
const endSession = () => {
  try { child.stdin.end(); } catch {}
  setTimeout(() => { try { child.kill("SIGKILL"); } catch {} process.exit(0); }, 5000);
};
clientLines.on("close", endSession);
process.stdin.on("end", endSession);
readline.createInterface({ input: child.stdout }).on("line", (line) => {
  write({ ev: "server->client", line });
  process.stdout.write(line + "\\n");
});
child.on("close", (code) => process.exit(code === null ? 0 : code));
child.on("exit", (code) => setTimeout(() => process.exit(code === null ? 0 : code), 100));
setTimeout(() => { try { child.kill("SIGKILL"); } catch {} process.exit(0); }, 120000);
`;

/** Write one of the shim sources into `dir` and return its path. */
export function writeShim(dir: string, name: string, source: string): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, source, { mode: 0o755 });
  return file;
}

/** Read a JSONL log written by a shim/proxy. A missing file is an EMPTY log plus a reason — the
 *  caller must not read "no file" as "no events of interest" (硬规则 3b). */
export function readJsonl(file: string): { events: Array<Record<string, unknown>>; missing: boolean; error: string | null } {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return { events: [], missing: code === 'ENOENT', error: code === 'ENOENT' ? null : String(code ?? (err as Error).message) };
  }
  const events: Array<Record<string, unknown>> = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as Record<string, unknown>);
    } catch {
      events.push({ ev: 'unparsable', line: line.slice(0, 200) });
    }
  }
  return { events, missing: false, error: null };
}

export function truncate(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max)}… (${t.length} bytes total)`;
}

export function sha256File(file: string): string | null {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
}

/** Combine a set of check states into the probe's own three-valued verdict. */
export function verdictFrom(states: Verdict[]): Verdict {
  if (states.includes('failed')) return 'failed';
  if (states.length === 0 || states.includes('not-evaluated')) return 'not-evaluated';
  return 'passed';
}
