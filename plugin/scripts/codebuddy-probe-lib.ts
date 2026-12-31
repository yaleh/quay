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
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { sha256File as sha256FileOfLeaf, sha256OfString } from './sha256.ts';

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
  /** The base URL the spawn ACTUALLY ran with (equals `blockedModelBaseUrl` unless a caller
   *  overrode the endpoint on purpose, e.g. the skill-delivery probe's loopback capture server). */
  modelBaseUrl: string | null;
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
  const record: InvocationRecord = recordFor(
    opts,
    env,
    opts.log.length + 1,
    r.status,
    r.signal ?? null,
    error,
    started,
    stdout,
    stderr,
  );
  opts.log.push(record);
  return { status: r.status, signal: r.signal ?? null, error, stdout, stderr, record };
}

/**
 * The invocation record, built from the EFFECTIVE env. `blockedModelBaseUrl` keeps its historical
 * meaning (the address this lib forces) so the two Phase 0 probes' `noModelCalls` proof does not
 * change; `modelBaseUrl` is what the spawn ACTUALLY saw, which is the only honest reading for a
 * caller that overrides the endpoint on purpose (the skill-delivery probe points it at a loopback
 * capture server — 硬规则 4c: the value must survive every layer to the place that reads it).
 */
function recordFor(
  opts: { bin: string; args: string[]; cwd: string; iso: Isolation },
  env: NodeJS.ProcessEnv,
  seq: number,
  status: number | null,
  signal: string | null,
  error: string | null,
  started: number,
  stdout: string,
  stderr: string,
): InvocationRecord {
  return {
    seq,
    at: new Date().toISOString(),
    argv: [...opts.args],
    cwd: opts.cwd,
    homeDir: opts.iso.homeDir,
    configDir: opts.iso.configDir,
    blockedModelBaseUrl: BLOCKED_MODEL_BASE_URL,
    modelBaseUrl: env.CODEBUDDY_BASE_URL ?? null,
    exit: status,
    signal,
    error,
    durationMs: Date.now() - started,
    stdoutBytes: Buffer.byteLength(stdout),
    stderrBytes: Buffer.byteLength(stderr),
    modelCapable: isModelCapableArgv(opts.args),
  };
}

/**
 * The ASYNC twin of `runCodebuddy`, for the one caller that must serve a request WHILE the CLI
 * runs: `spawnSync` blocks this process's event loop, so an in-process capture endpoint could never
 * answer. Same isolation, same invocation record, same "ENOENT is a reading, not a throw" contract.
 */
export function runCodebuddyAsync(opts: {
  bin: string;
  args: string[];
  cwd: string;
  iso: Isolation;
  extraEnv?: Record<string, string>;
  timeoutMs: number;
  log: InvocationRecord[];
}): Promise<RunOutcome> {
  const env = isolatedEnv(opts.iso, opts.extraEnv);
  const started = Date.now();
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    const finish = (status: number | null, signal: string | null, error: string | null) => {
      if (settled) return;
      settled = true;
      const record: InvocationRecord = recordFor(
        opts,
        env,
        opts.log.length + 1,
        status,
        signal,
        error,
        started,
        stdout,
        stderr,
      );
      opts.log.push(record);
      resolve({ status, signal, error, stdout, stderr, record });
    };
    let child: import('node:child_process').ChildProcess;
    try {
      child = spawn(opts.bin, opts.args, { cwd: opts.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      finish(null, null, String((err as NodeJS.ErrnoException).code ?? (err as Error).message));
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
    }, opts.timeoutMs);
    child.stdout?.on('data', (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      finish(null, null, String((err as NodeJS.ErrnoException).code ?? err.message));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      finish(code, signal ?? null, timedOut ? 'ETIMEDOUT' : null);
    });
  });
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
        sha256 = sha256FileOfLeaf(p);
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

/** `string | null` file digest — the NULL ARM is this module's own contract, not the leaf's.
 *  `sha256File` in `./sha256.ts` is the ONE file body (routine `semantic-dedup-scan` finding
 *  `sha256file-inline-x3`, runId `semantic-dedup-scan-1798717507069`) and THROWS on an unreadable
 *  file, so this stays a THIN try/catch wrapper: the probes must record "unreadable" as `null`
 *  rather than fold a missing reading into a digest (硬规则 3b). */
export function sha256File(file: string): string | null {
  try {
    return sha256FileOfLeaf(file);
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

// ── SKILL DELIVERY: the package, the install tree, the list, the model boundary ──────────────────
//
// Task gap-codebuddy-skill-delivery-measurement. Phase 0 measured the MCP path only; these
// primitives measure the SKILL path (M1 manifest validation → M6 MCP coexistence) on CodeBuddy
// 2.191.2 (measured 2026-12-15). Every reading below is produced by the CLI itself or by the
// client's OWN request; none is inferred from a sibling reading (硬规则 3b).

/** One portable skill as declared by `plugin/hosts.json` `portableSkills` — the SINGLE source of
 *  truth for "which 12 skills is this delivery about". ⛔ No hand-copied name list: a second copy
 *  would drift silently (硬规则 5b). */
export interface PortableSkill {
  /** The skill directory name under `plugin/skills/` (also the name CodeBuddy lists). */
  name: string;
  /** Optional package name override (`init` ships as `quay-init`); the DELIVERED directory name is
   *  still `name` — measured: the package's `skills: ["./skills/<name>"]` entry wins. */
  packageName: string | null;
}

export interface PortableSkillsReading {
  path: string;
  present: boolean;
  readable: boolean;
  parseError: string | null;
  skills: PortableSkill[];
  state: 'read' | 'not-evaluated';
  reason: string | null;
}

/** Read `portableSkills` out of `plugin/hosts.json`. A missing/unparsable/empty list is its OWN
 *  state — never an empty skill set that renders as "the delivery has nothing to deliver". */
export function readPortableSkills(hostsJsonPath: string): PortableSkillsReading {
  const base: PortableSkillsReading = {
    path: hostsJsonPath,
    present: false,
    readable: false,
    parseError: null,
    skills: [],
    state: 'not-evaluated',
    reason: null,
  };
  let raw: string;
  try {
    raw = fs.readFileSync(hostsJsonPath, 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return {
      ...base,
      present: code !== 'ENOENT',
      reason: `${hostsJsonPath}: ${code === 'ENOENT' ? 'absent' : String(code ?? (err as Error).message)} — the portable skill set cannot be read, so no delivery can be measured`,
    };
  }
  let doc: { portableSkills?: unknown };
  try {
    doc = JSON.parse(raw) as typeof doc;
  } catch (err) {
    return { ...base, present: true, readable: true, parseError: `not JSON: ${(err as Error).message}`, reason: `${hostsJsonPath} is not JSON` };
  }
  const list = Array.isArray(doc.portableSkills) ? doc.portableSkills : null;
  if (list === null) {
    return { ...base, present: true, readable: true, reason: `${hostsJsonPath} has no portableSkills array — the delivery has no declared skill set` };
  }
  const skills: PortableSkill[] = [];
  const reasons: string[] = [];
  for (const [i, entry] of list.entries()) {
    const e = entry as { name?: unknown; packageName?: unknown };
    if (typeof e?.name !== 'string' || e.name.trim() === '') {
      reasons.push(`portableSkills[${i}] has no string \`name\``);
      continue;
    }
    skills.push({ name: e.name.trim(), packageName: typeof e.packageName === 'string' ? e.packageName : null });
  }
  if (reasons.length > 0 || skills.length === 0) {
    return { ...base, present: true, readable: true, skills, reason: `portableSkills is unusable: ${reasons.join('; ') || 'empty'}` };
  }
  return { ...base, present: true, readable: true, skills, state: 'read', reason: null };
}

export interface SkillPackageSpec {
  /** Package (plugin) name written into `.codebuddy-plugin/plugin.json`. */
  pluginName: string;
  version: string;
  description: string;
  /** Sources copied verbatim to `<packageDir>/skills/<name>/SKILL.md`. */
  skills: Array<{ name: string; sourcePath: string | null; skillMd?: string }>;
  /** Written verbatim to `<packageDir>/.mcp.json` when present. */
  mcpServers?: Record<string, unknown> | null;
  /** Extra keys merged into the plugin manifest (probe-only, e.g. a deliberately broken `skills`). */
  manifestExtra?: Record<string, unknown>;
}

export interface SkillPackageReading {
  packageDir: string;
  manifestPath: string;
  manifest: Record<string, unknown>;
  skillEntries: string[];
  skillFiles: Array<{ name: string; path: string; bytes: number | null; sha256: string | null; missing: boolean }>;
  mcpConfigPath: string | null;
  errors: string[];
}

/** Build a minimal but REAL CodeBuddy package: `.codebuddy-plugin/plugin.json` whose `skills` is an
 *  explicit path array, one `skills/<name>/SKILL.md` per skill, and (optionally) a root `.mcp.json`.
 *  The text is copied from the given sources so the measured descriptions are the real ones. */
export function buildSkillPackage(dir: string, spec: SkillPackageSpec): SkillPackageReading {
  const packageDir = path.join(dir, 'package');
  const manifestPath = path.join(packageDir, '.codebuddy-plugin', 'plugin.json');
  const errors: string[] = [];
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const skillEntries: string[] = [];
  const skillFiles: SkillPackageReading['skillFiles'] = [];
  for (const skill of spec.skills) {
    const targetDir = path.join(packageDir, 'skills', skill.name);
    fs.mkdirSync(targetDir, { recursive: true });
    const target = path.join(targetDir, 'SKILL.md');
    let text: string | null = null;
    if (typeof skill.skillMd === 'string') {
      text = skill.skillMd;
    } else if (skill.sourcePath) {
      try {
        text = fs.readFileSync(skill.sourcePath, 'utf8');
      } catch (err) {
        errors.push(`${skill.sourcePath}: ${(err as NodeJS.ErrnoException).code ?? (err as Error).message}`);
      }
    }
    if (text === null) {
      skillFiles.push({ name: skill.name, path: target, bytes: null, sha256: null, missing: true });
      continue;
    }
    fs.writeFileSync(target, text);
    skillFiles.push({ name: skill.name, path: target, bytes: Buffer.byteLength(text), sha256: sha256OfString(text), missing: false });
    skillEntries.push(`./skills/${skill.name}`);
  }
  const manifest: Record<string, unknown> = {
    name: spec.pluginName,
    version: spec.version,
    description: spec.description,
    skills: skillEntries,
    ...(spec.manifestExtra ?? {}),
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  let mcpConfigPath: string | null = null;
  if (spec.mcpServers) {
    mcpConfigPath = path.join(packageDir, '.mcp.json');
    fs.writeFileSync(mcpConfigPath, `${JSON.stringify({ mcpServers: spec.mcpServers }, null, 2)}\n`);
  }
  return { packageDir, manifestPath, manifest, skillEntries, skillFiles, mcpConfigPath, errors };
}

/** Rewrite a built package's `skills` array — the M1 negative control ("does `plugin validate`
 *  check that the directories EXIST?"). */
export function rewritePackageSkills(reading: SkillPackageReading, entries: string[]): { manifestPath: string; skills: string[] } {
  const manifest = { ...reading.manifest, skills: entries };
  fs.writeFileSync(reading.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return { manifestPath: reading.manifestPath, skills: entries };
}

export interface ManifestValidationReading {
  exit: number | null;
  signal: string | null;
  error: string | null;
  /** `valid` from the CLI's own JSON, or null when no parsable object was printed. */
  valid: boolean | null;
  type: string | null;
  manifestPath: string | null;
  rawStdout: string;
  rawStderr: string;
}

/** Parse `codebuddy plugin validate <pkg>` — measured shape (2.191.2, 2026-12-15):
 *    `Validating plugin manifest: <path>` then `✔ Validation passed` then a JSON object
 *    `{"path":…,"valid":true,"type":"plugin"}`. The JSON is the reading; the ✔ is not. */
export function parseManifestValidation(stdout: string, stderr = ''): ManifestValidationReading {
  let parsed: { valid?: unknown; type?: unknown; path?: unknown } | null = null;
  const start = stdout.indexOf('{');
  if (start >= 0) {
    try {
      parsed = JSON.parse(stdout.slice(start, stdout.lastIndexOf('}') + 1)) as typeof parsed;
    } catch {
      parsed = null;
    }
  }
  return {
    exit: null,
    signal: null,
    error: null,
    valid: typeof parsed?.valid === 'boolean' ? parsed.valid : null,
    type: typeof parsed?.type === 'string' ? parsed.type : null,
    manifestPath: typeof parsed?.path === 'string' ? parsed.path : null,
    rawStdout: stdout,
    rawStderr: stderr,
  };
}

export interface InstalledSkillTree {
  configDir: string;
  /** `<configDir>/plugins/cache/<marketplace>/<plugin>/<version>` roots that exist. */
  cacheRoots: string[];
  /** Every `skills/<name>/SKILL.md` under a cache root, as absolute paths (sorted). */
  skillFiles: string[];
  skillNames: string[];
  count: number;
  /** sha256 over `relativePath\0fileSha256\n` for every file under the cache roots (sorted). */
  treeSha256: string | null;
  entryCount: number;
  errors: string[];
}

function walkFiles(root: string, out: string[], errors: string[], depth = 0): void {
  if (depth > 24) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch (err) {
    errors.push(`${root}: ${(err as NodeJS.ErrnoException).code ?? (err as Error).message}`);
    return;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) {
      walkFiles(p, out, errors, depth + 1);
      continue;
    }
    if (e.isFile()) out.push(p);
  }
}

/** Read the INSTALLED skill tree out of an isolated config dir — the M2 direct reading. */
export function readInstalledSkillTree(configDir: string): InstalledSkillTree {
  const errors: string[] = [];
  const pluginRoot = path.join(configDir, 'plugins');
  const cacheDir = path.join(pluginRoot, 'cache');
  const cacheRoots: string[] = [];
  try {
    for (const marketplace of fs.readdirSync(cacheDir, { withFileTypes: true })) {
      if (!marketplace.isDirectory()) continue;
      const mDir = path.join(cacheDir, marketplace.name);
      for (const plugin of fs.readdirSync(mDir, { withFileTypes: true })) {
        if (!plugin.isDirectory()) continue;
        const pDir = path.join(mDir, plugin.name);
        for (const version of fs.readdirSync(pDir, { withFileTypes: true })) {
          if (version.isDirectory()) cacheRoots.push(path.join(pDir, version.name));
        }
      }
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') errors.push(`${cacheDir}: ${String(code ?? (err as Error).message)}`);
  }
  const files: string[] = [];
  for (const root of cacheRoots) walkFiles(root, files, errors);
  const skillFiles = files.filter((f) => /(^|[/\\])skills[/\\][^/\\]+[/\\]SKILL\.md$/.test(f)).sort();
  const skillNames = [...new Set(skillFiles.map((f) => path.basename(path.dirname(f))))].sort();
  const h = crypto.createHash('sha256');
  for (const f of files.sort()) {
    const rel = path.relative(cacheDir, f);
    h.update(`${rel}\0${sha256File(f) ?? 'UNREADABLE'}\n`);
  }
  return {
    configDir,
    cacheRoots,
    skillFiles,
    skillNames,
    count: skillFiles.length,
    treeSha256: cacheRoots.length > 0 ? h.digest('hex') : null,
    entryCount: files.length,
    errors,
  };
}

export interface SkillListEntry {
  /** The name as LISTED. A conflict across marketplaces is rendered `<plugin>:<skill>`. */
  name: string;
  /** The bare skill name (`<plugin>:` prefix stripped), i.e. what `Skill({skill})` takes. */
  skillName: string;
  pluginName: string | null;
  description: string;
  descriptionChars: number;
  /** The client's own truncation marker (`…`) — the description budget was applied. */
  truncated: boolean;
  /** The group heading the entry was printed under (e.g. `skills from plugin: <mkt> / <plugin>`). */
  group: string | null;
  raw: string;
}

export interface SkillListReading {
  /** `<available_skills>` was present in the Skill tool description. */
  blockPresent: boolean;
  groups: Array<{ label: string; kind: 'builtin' | 'plugin' | 'other'; marketplace: string | null; plugin: string | null }>;
  entries: SkillListEntry[];
  names: string[];
  skillNames: string[];
  blockChars: number;
  /** Same bare skill name under TWO different marketplaces ⇒ a visible conflict (never silent). */
  conflicts: Array<{ skillName: string; listed: string[]; marketplaces: string[] }>;
  raw: string | null;
  reason: string | null;
}

/**
 * Parse the `<available_skills>` block of the `Skill` tool description — the ONLY direct reading of
 * in-session skill discovery. Measured shape (CodeBuddy 2.191.2, 2026-12-15):
 *   `<available_skills>`
 *   `skills under folder: (built-in)`
 *   `- loop: <description>`
 *   `skills from plugin: <marketplaceId> / <pluginName>`
 *   `- <skill>: <description>`           (one marketplace)
 *   `- <plugin>:<skill>: <description>`  (a name supplied by TWO marketplaces)
 * A description longer than the per-skill cap ends with `…` — that is the budget reading, and it is
 * kept as a boolean so "capped" and "not capped" can never be confused for one another.
 */
export function parseSkillList(toolDescription: string): SkillListReading {
  const start = toolDescription.indexOf('<available_skills>');
  const end = toolDescription.indexOf('</available_skills>');
  if (start < 0) {
    return { blockPresent: false, groups: [], entries: [], names: [], skillNames: [], blockChars: 0, conflicts: [], raw: null, reason: 'the Skill tool description carries no <available_skills> block' };
  }
  const block = toolDescription.slice(start + '<available_skills>'.length, end < 0 ? undefined : end);
  const groups: SkillListReading['groups'] = [];
  const entries: SkillListEntry[] = [];
  let currentGroup: SkillListReading['groups'][number] | null = null;
  for (const rawLine of block.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (!line.startsWith('- ')) {
      const plugin = line.match(/^skills from plugin:\s*(\S+)\s*\/\s*(.+)$/);
      if (plugin) {
        currentGroup = { label: line, kind: 'plugin', marketplace: plugin[1], plugin: plugin[2].trim() };
        groups.push(currentGroup);
        continue;
      }
      if (/^skills under folder:/.test(line)) {
        currentGroup = { label: line, kind: 'builtin', marketplace: null, plugin: null };
        groups.push(currentGroup);
        continue;
      }
      currentGroup = { label: line, kind: 'other', marketplace: null, plugin: null };
      groups.push(currentGroup);
      continue;
    }
    const body = line.slice(2);
    const idx = body.indexOf(': ');
    const name = (idx >= 0 ? body.slice(0, idx) : body).trim();
    const description = idx >= 0 ? body.slice(idx + 2) : '';
    const qualified = name.includes(':') ? name.slice(0, name.indexOf(':')) : null;
    entries.push({
      name,
      skillName: qualified === null ? name : name.slice(name.indexOf(':') + 1),
      pluginName: qualified,
      description,
      descriptionChars: description.length,
      truncated: description.endsWith('…'),
      group: currentGroup?.label ?? null,
      raw: line,
    });
  }
  const bySkill = new Map<string, SkillListEntry[]>();
  for (const e of entries) {
    const list = bySkill.get(e.skillName) ?? [];
    list.push(e);
    bySkill.set(e.skillName, list);
  }
  const conflicts: SkillListReading['conflicts'] = [];
  for (const [skillName, list] of bySkill) {
    if (list.length < 2) continue;
    conflicts.push({
      skillName,
      listed: list.map((e) => e.name),
      marketplaces: list.map((e) => e.group ?? '(ungrouped)'),
    });
  }
  return {
    blockPresent: true,
    groups,
    entries,
    names: entries.map((e) => e.name),
    skillNames: [...bySkill.keys()].sort(),
    blockChars: block.length,
    conflicts,
    raw: block,
    reason: null,
  };
}

export interface CapturedExchange {
  seq: number;
  at: string;
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  /** The body parsed as JSON, or null when it is not JSON (never silently dropped). */
  parsed: Record<string, unknown> | null;
  replyKind: 'text' | 'tool-call';
}

export interface ScriptedReply {
  kind: 'text' | 'tool-call';
  text?: string;
  toolName?: string;
  /** JSON-encoded arguments string (`{"skill":"execute"}`). */
  toolArgs?: string;
  toolCallId?: string;
}

export interface CaptureModelServer {
  url: string;
  port: number;
  exchanges: CapturedExchange[];
  close(): Promise<void>;
}

/**
 * A LOOPBACK, OpenAI-compatible model endpoint that RECORDS every request and replies with a
 * scripted SSE stream. This is how the probe reads what the CLIENT puts on the wire (the skill list
 * and its description budget) without contacting any provider: the endpoint is `127.0.0.1`, and the
 * captured body IS the client's own request (硬规则 4 — a reading, not a claim).
 *
 * ⛔ SSE, not a plain JSON body: measured 2.191.2 — the request carries `stream: true`, and a
 * non-SSE reply is rejected by the client ("Model returned no valid response"), which would leave
 * the tool-call arm unmeasured.
 */
export function startCaptureModelServer(opts: { replies: ScriptedReply[]; host?: string }): Promise<CaptureModelServer> {
  const exchanges: CapturedExchange[] = [];
  const replies = opts.replies.length > 0 ? opts.replies : [{ kind: 'text' as const, text: 'ok' }];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d: Buffer) => {
      body += d.toString();
    });
    req.on('end', () => {
      const seq = exchanges.length + 1;
      const reply = replies[Math.min(seq - 1, replies.length - 1)];
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(body) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
      exchanges.push({
        seq,
        at: new Date().toISOString(),
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        body,
        parsed,
        replyKind: reply.kind,
      });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const base = { id: `chatcmpl-probe-${seq}`, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'quay-probe-capture' };
      const chunk = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
      if (reply.kind === 'tool-call') {
        res.write(chunk({
          ...base,
          choices: [{
            index: 0,
            delta: {
              role: 'assistant',
              content: null,
              tool_calls: [{
                index: 0,
                id: reply.toolCallId ?? 'call_probe_1',
                type: 'function',
                function: { name: reply.toolName ?? 'Skill', arguments: reply.toolArgs ?? '{}' },
              }],
            },
            finish_reason: null,
          }],
        }));
        res.write(chunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }));
      } else {
        res.write(chunk({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: reply.text ?? 'ok' }, finish_reason: null }] }));
        res.write(chunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  const host = opts.host ?? '127.0.0.1';
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
      resolve({
        url: `http://${host}:${port}`,
        port,
        exchanges,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

export interface ToolDescriptionReading {
  found: boolean;
  toolNames: string[];
  description: string | null;
  reason: string | null;
}

/** Read the `Skill` tool's description out of a captured request body. Handles both the OpenAI
 *  (`tools[].function.{name,description}`) and the flat (`tools[].{name,description}`) shapes —
 *  measured 2.191.2 sends the former; the flat arm is kept because guessing one shape and calling a
 *  mismatch "no skill list" is exactly 硬规则 3b. */
export function readSkillToolDescription(payload: unknown): ToolDescriptionReading {
  const tools = (payload as { tools?: unknown })?.tools;
  if (!Array.isArray(tools)) {
    return { found: false, toolNames: [], description: null, reason: 'the captured request body carries no tools[] array' };
  }
  const names: string[] = [];
  for (const entry of tools) {
    const e = entry as { name?: unknown; description?: unknown; function?: { name?: unknown; description?: unknown } };
    const name = typeof e?.function?.name === 'string' ? e.function.name : typeof e?.name === 'string' ? e.name : null;
    if (name === null) continue;
    names.push(name);
    if (name !== 'Skill') continue;
    const description = typeof e?.function?.description === 'string' ? e.function.description : typeof e?.description === 'string' ? e.description : null;
    return { found: true, toolNames: names, description, reason: description === null ? 'the Skill tool carries no description' : null };
  }
  return { found: false, toolNames: names, description: null, reason: `no tool named Skill in the captured request (tools: ${names.join(', ') || 'none'})` };
}

export interface ToolResultReading {
  found: boolean;
  role: string | null;
  chars: number | null;
  /** The tool result's text, verbatim (kept so a caller can hash/measure it). */
  text: string | null;
  reason: string | null;
}

/** Read the LAST tool-result message out of a captured request body — the SKILL BODY the client
 *  actually re-sent (the only direct reading of "was the body truncated by a hard cap?"). */
export function readLastToolResult(payload: unknown): ToolResultReading {
  const messages = (payload as { messages?: unknown })?.messages;
  if (!Array.isArray(messages)) return { found: false, role: null, chars: null, text: null, reason: 'the captured request body carries no messages[] array' };
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i] as { role?: unknown; content?: unknown };
    if (m?.role !== 'tool') continue;
    const content = m.content;
    const text = typeof content === 'string' ? content : content === null || content === undefined ? null : JSON.stringify(content);
    return { found: true, role: 'tool', chars: text === null ? 0 : text.length, text, reason: null };
  }
  return { found: false, role: null, chars: null, text: null, reason: 'no role:"tool" message in the captured request' };
}

/** A bounded recursive fingerprint of a directory TREE (path → sha256). Used to prove the real
 *  user config is untouched: `fingerprintPaths` reads the four config FILES, this reads everything
 *  under a directory, which is what AC7 asks for (`~/.codebuddy/plugins` byte-identical). */
export interface TreeFingerprint {
  root: string;
  exists: boolean;
  files: Record<string, { size: number; sha256: string | null }>;
  entryCount: number;
  truncated: boolean;
  error: string | null;
}

export function fingerprintTree(root: string, limit = 20_000): TreeFingerprint {
  const files: TreeFingerprint['files'] = {};
  let st: fs.Stats;
  try {
    st = fs.statSync(root);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return { root, exists: false, files, entryCount: 0, truncated: false, error: code === 'ENOENT' ? null : String(code ?? (err as Error).message) };
  }
  if (!st.isDirectory()) {
    return { root, exists: true, files, entryCount: 0, truncated: false, error: 'not a directory' };
  }
  const all: string[] = [];
  walkFiles(root, all, [], 0);
  const truncated = all.length > limit;
  for (const f of all.slice(0, limit)) {
    let size = 0;
    try {
      size = fs.statSync(f).size;
    } catch {
      size = 0;
    }
    files[path.relative(root, f)] = { size, sha256: size <= HASH_SIZE_LIMIT ? sha256File(f) : null };
  }
  return { root, exists: true, files, entryCount: all.length, truncated, error: null };
}

export function diffTrees(before: TreeFingerprint, after: TreeFingerprint): string[] {
  const diffs: string[] = [];
  if (before.exists !== after.exists) diffs.push(`${before.root}: exists ${before.exists} -> ${after.exists}`);
  if (before.entryCount !== after.entryCount) diffs.push(`${before.root}: entryCount ${before.entryCount} -> ${after.entryCount}`);
  const keys = new Set([...Object.keys(before.files), ...Object.keys(after.files)]);
  for (const k of [...keys].sort()) {
    const a = before.files[k];
    const b = after.files[k];
    if (!a || !b) {
      diffs.push(`${k}: ${a ? 'removed' : 'added'}`);
      continue;
    }
    if (a.size !== b.size) diffs.push(`${k}: size ${a.size} -> ${b.size}`);
    if (a.sha256 !== b.sha256) diffs.push(`${k}: sha256 ${a.sha256} -> ${b.sha256}`);
  }
  return diffs;
}
