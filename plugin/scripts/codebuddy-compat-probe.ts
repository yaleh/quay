#!/usr/bin/env node --experimental-strip-types
/**
 * codebuddy-compat-probe.ts — Phase 0 compatibility measurement for CodeBuddy as an MCP-only
 * Quay task-management host (task gap-codebuddy-mcp-phase0-probe, goal AC-954).
 *
 * ── WHAT THIS ANSWERS (and what it deliberately does NOT) ───────────────────────────────────────
 * The question is NOT "does a `codebuddy` binary exist" (that is a filesystem fact, and the goal's
 * 非目标 says a package file's existence proves nothing). It is: can the INSTALLED CLI be handed an
 * MCP server declaration in an ISOLATED configuration, read it, spawn the server, and perform a
 * real JSON-RPC handshake — without writing the current user's `~/.codebuddy` config and without
 * calling a model service? Every answer below is a spawned-CLI reading:
 *
 *   • `cli`              — the installed binary and its parsed version.
 *   • `configScope`      — a server written through the CLI's OWN writer (`mcp add-json -s user`)
 *                          into `CODEBUDDY_CONFIG_DIR` is the server `mcp list` then reports.
 *   • `healthCheck`      — `mcp list` really connects: the fixture server records the client's
 *                          `initialize` and `tools/list` requests (CodeBuddy 2.190.0 does both).
 *   • `userConfigUntouched` — sha256/size/mtime of the user's four config files, before vs after.
 *   • `noModelCalls`     — every invocation is logged; none is model-capable, and every one ran
 *                          with `CODEBUDDY_BASE_URL` pointed at a discard port.
 *
 * Plus four NEGATIVE ARMS that must each yield a reading distinct from a healthy pass (硬规则 4c —
 * a probe with no broken-input control cannot tell "absent" from "blind"): a missing client, a
 * corrupted config, a server that cannot spawn, and a server that refuses `initialize`.
 *
 * ⛔ THIS PROBE TAKES NO MODEL ROUND-TRIP. Its health check is the CLI's own local MCP client; the
 *    model is never asked anything (see `noModelCalls`, which is measured, not asserted in prose).
 *    Every fixture-derived value is labelled `fixture: true` so a shim's 2 tools are never read as
 *    the product's tool count — that reading belongs to `codebuddy-mcp-path-probe.ts`, which talks
 *    to the real Quay MCP server.
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/codebuddy-compat-probe.ts [--json]
 *        [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated]
 *
 *   --json              machine-readable report (the shape the tests and the evidence file read)
 *   --codebuddy <path>  the CLI to measure (default: `codebuddy` on PATH)
 *   --timeout <secs>    per CLI invocation (default 120; tests pass a smaller budget)
 *   --no-live           read the current config state only; every CLI check is not-evaluated
 *   --assert-measured   exit 1 when the run did not take a real, complete measurement (with
 *                       `--json` this is the form goal AC-954's criterion invokes)
 *   --keep-isolated     keep the isolated root for inspection (default: removed in `finally`)
 *
 * Exit: 0 passed (compatible reading) · 1 failed · 3 not-evaluated.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs as baseParseArgs, isDirectEntrySafe } from './gate-script-base.ts';
import {
  BLOCKED_MODEL_BASE_URL,
  type ArmResult,
  type CheckResult,
  type CurrentUserConfigReading,
  type FileFingerprint,
  type InvocationRecord,
  type Isolation,
  type McpListReading,
  type McpListStatus,
  type Verdict,
  diffFingerprints,
  findEntry,
  fingerprintPaths,
  makeIsolation,
  parseMcpList,
  parseVersion,
  readCurrentUserConfig,
  readLocalScopeServers,
  readMcpConfigFile,
  readJsonl,
  removeIsolation,
  runCodebuddy,
  sha256File,
  truncate,
  userConfigPaths,
  verdictFrom,
  writeShim,
  RECORDING_SHIM,
} from './codebuddy-probe-lib.ts';

const PROBE = 'codebuddy-compat-probe';
const SHIM_SERVER_NAME = 'phase0-shim';
const LOCAL_SERVER_NAME = 'phase0-local';
const PROJECT_SERVER_NAME = 'phase0-project';
const NOSPAWN_SERVER_NAME = 'phase0-nospawn';
const FAILINIT_SERVER_NAME = 'phase0-fail-init';

export interface ScopeReading {
  scope: 'user' | 'local' | 'project';
  configPath: string;
  written: boolean;
  writeMethod: 'cli-add-json' | 'cli-add' | 'file';
  serversInFile: string[] | null;
  /** The status `mcp list` reported for THIS scope's server on the run where it was expected to
   *  be visible (the project dir for local/project; a nested cwd for the user scope). */
  observedStatus: McpListStatus | null;
  /** Is the server listed at all when the CLI runs from a NESTED directory? */
  visibleFromNested: boolean | null;
  rawLine: string | null;
  notes: string[];
}

/** One raw `mcp list` reading: the CLI's own output, kept verbatim (the evidence file quotes it). */
export interface ListRunReading {
  label: string;
  cwd: string;
  exit: number | null;
  healthChecked: boolean;
  noneConfigured: boolean;
  stdout: string;
  stderr: string;
}

export interface CompatReport {
  probe: 'codebuddy-compat-probe';
  generatedAt: string;
  command: { node: string; script: string; args: string[]; line: string };
  codebuddy: {
    found: boolean;
    path: string | null;
    version: string | null;
    rawVersion: string | null;
    versionReadState: 'read' | 'not-evaluated';
    bin: string;
  };
  /** This user's CURRENT state, read-only. A distinct cell from every isolated reading below. */
  currentUserConfig: CurrentUserConfigReading;
  isolated: {
    root: string;
    homeDir: string;
    configDir: string;
    workspace: string;
    nestedCwd: string;
    envOverrides: Record<string, string>;
    userScopeConfigPath: string;
    keptAfterRun: boolean;
  };
  checks: {
    cli: CheckResult;
    configScope: CheckResult;
    healthCheck: CheckResult;
    userConfigUntouched: CheckResult;
    noModelCalls: CheckResult;
  };
  arms: {
    missingCli: ArmResult;
    badConfig: ArmResult;
    spawnFailure: ArmResult;
    initializeFailure: ArmResult;
  };
  configurationScopes: {
    user: ScopeReading;
    local: ScopeReading;
    project: ScopeReading;
  };
  /** Every `mcp list` the probe ran, verbatim — a consumer can re-derive each scope reading. */
  listRuns: ListRunReading[];
  isolationProof: {
    configPaths: string[];
    before: Record<string, FileFingerprint>;
    after: Record<string, FileFingerprint>;
    differences: string[];
    realHomeDirActivity: { before: FileFingerprint | null; after: FileFingerprint | null; note: string };
  };
  modelServiceProof: {
    invocationCount: number;
    modelCapableInvocations: number;
    blockedBaseUrl: string;
    allInvocationsRedirected: boolean;
    rule: string;
  };
  invocations: InvocationRecord[];
  observations: string[];
  verdict: Verdict;
  notEvaluatedReasons: string[];
  measured: boolean;
}

interface Args {
  json: boolean;
  bin: string;
  timeoutSec: number;
  live: boolean;
  assertMeasured: boolean;
  keepIsolated: boolean;
}

export function parseArgs(argv: string[]): Args {
  const parsed = baseParseArgs(['node', PROBE, ...argv], {
    minArgs: 0,
    usage: '[--json] [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated]',
    help: 'return',
    errors: 'return',
    unknown: 'reject',
    flags: {
      json: { type: 'boolean' },
      codebuddy: { type: 'string' },
      timeout: { type: 'string' },
      'no-live': { type: 'boolean' },
      'assert-measured': { type: 'boolean' },
      'keep-isolated': { type: 'boolean' },
    },
  });
  if (parsed.help) {
    process.stdout.write(usageText());
    process.exit(0);
  }
  const usageError = parsed.error?.replace(/^unknown argument: /, 'unknown argument ')
    ?? (parsed.args.length > 0 ? `unknown argument ${parsed.args[0]}` : undefined);
  if (usageError) {
    process.stderr.write(`${PROBE}: ${usageError}\n`);
    process.stdout.write(usageText());
    process.exit(2);
  }
  const stringFlag = (name: string): string | undefined => {
    const value = parsed.flags[name];
    return typeof value === 'string' ? value : undefined;
  };
  const bin = stringFlag('codebuddy');
  const timeout = stringFlag('timeout');
  const timeoutSec = timeout === undefined ? 120 : Number(timeout);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`${PROBE}: --timeout must be a positive number of seconds\n`);
    process.exit(2);
  }
  return {
    json: parsed.flags.json === true,
    bin: bin ? bin : 'codebuddy',
    timeoutSec,
    live: parsed.flags['no-live'] !== true,
    assertMeasured: parsed.flags['assert-measured'] === true,
    keepIsolated: parsed.flags['keep-isolated'] === true,
  };
}

export function usageText(): string {
  return (
    `Usage: node --experimental-strip-types plugin/scripts/codebuddy-compat-probe.ts [--json] [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated]\n` +
    '  Exit: 0 passed · 1 failed · 3 not-evaluated (missing client / no reading obtained)\n'
  );
}

function emptyScope(scope: 'user' | 'local' | 'project', configPath: string, notes: string[] = []): ScopeReading {
  return {
    scope,
    configPath,
    written: false,
    writeMethod: 'file',
    serversInFile: null,
    observedStatus: null,
    visibleFromNested: null,
    rawLine: null,
    notes,
  };
}

function listRunReading(label: string, cwd: string, run: { status: number | null; stdout: string; stderr: string }, reading: McpListReading): ListRunReading {
  return {
    label,
    cwd,
    exit: run.status,
    healthChecked: reading.healthChecked,
    noneConfigured: reading.noneConfigured,
    stdout: truncate(run.stdout, 4000),
    stderr: truncate(run.stderr, 1000),
  };
}

function readingFor(reading: McpListReading, name: string): { status: McpListStatus | null; rawLine: string | null } {
  const entry = findEntry(reading, name);
  return { status: entry ? entry.status : null, rawLine: entry ? entry.raw : null };
}

interface ProbeInnerArgs {
  bin: string;
  timeoutSec: number;
  live: boolean;
  keepIsolated: boolean;
  command: CompatReport['command'];
}

/** Run the CLI-driven half of the measurement. Exported so `codebuddy-mcp-path-probe.ts
 *  --evidence` can compose one report from both probes without a second process. */
export function probe(args: ProbeInnerArgs): CompatReport {
  const realHome = os.homedir();
  const { configDir: realConfigDir, paths: realConfigPaths } = userConfigPaths(realHome);
  const invocations: InvocationRecord[] = [];
  const observations: string[] = [];
  const notEvaluatedReasons: string[] = [];

  const before = fingerprintPaths(realConfigPaths);
  const report: CompatReport = {
    probe: 'codebuddy-compat-probe',
    generatedAt: new Date().toISOString(),
    command: args.command,
    codebuddy: {
      found: false,
      path: null,
      version: null,
      rawVersion: null,
      versionReadState: 'not-evaluated',
      bin: args.bin,
    },
    currentUserConfig: readCurrentUserConfig(realHome),
    isolated: {
      root: '',
      homeDir: '',
      configDir: '',
      workspace: '',
      nestedCwd: '',
      envOverrides: {},
      userScopeConfigPath: '',
      keptAfterRun: args.keepIsolated,
    },
    checks: {
      cli: { state: 'not-evaluated', detail: 'not run' },
      configScope: { state: 'not-evaluated', detail: 'not run' },
      healthCheck: { state: 'not-evaluated', detail: 'not run' },
      userConfigUntouched: { state: 'not-evaluated', detail: 'not run' },
      noModelCalls: { state: 'not-evaluated', detail: 'not run' },
    },
    arms: {
      missingCli: { state: 'not-evaluated', detail: 'not run', failureDetected: null, diagnosticNamed: null },
      badConfig: { state: 'not-evaluated', detail: 'not run', failureDetected: null, diagnosticNamed: null },
      spawnFailure: { state: 'not-evaluated', detail: 'not run', failureDetected: null, diagnosticNamed: null },
      initializeFailure: { state: 'not-evaluated', detail: 'not run', failureDetected: null, diagnosticNamed: null },
    },
    configurationScopes: {
      user: emptyScope('user', path.join(realConfigDir, '.mcp.json')),
      local: emptyScope('local', path.join(realConfigDir, '.codebuddy.json')),
      project: emptyScope('project', path.join('(isolated workspace)', '.mcp.json')),
    },
    listRuns: [],
    isolationProof: {
      configPaths: realConfigPaths,
      before,
      after: {},
      differences: [],
      realHomeDirActivity: { before: before[realConfigDir] ?? null, after: null, note: 'recorded, not gated: a concurrent CodeBuddy session may touch runtime state under the real config dir; the GATED claim is the four config files above' },
    },
    modelServiceProof: {
      invocationCount: 0,
      modelCapableInvocations: 0,
      blockedBaseUrl: BLOCKED_MODEL_BASE_URL,
      allInvocationsRedirected: false,
      rule: 'every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to the isolated root and CODEBUDDY_BASE_URL pointed at a discard port; an argv that could start an agent session is counted as modelCapable',
    },
    invocations,
    observations,
    verdict: 'not-evaluated',
    notEvaluatedReasons,
    measured: false,
  };

  if (report.currentUserConfig.state === 'not-evaluated') {
    for (const reason of report.currentUserConfig.reasons) {
      observations.push(`current user config: ${reason} (recorded as not-evaluated, never as "no servers")`);
    }
  } else {
    observations.push(
      `current user config (${report.currentUserConfig.state}): ${realConfigDir} declares ${report.currentUserConfig.servers.length} MCP server(s)` +
        (report.currentUserConfig.servers.length > 0 ? ` — ${report.currentUserConfig.servers.join(', ')}` : ''),
    );
  }

  if (!args.live) {
    notEvaluatedReasons.push('--no-live: no CLI reading was taken, so no compatibility verdict exists');
    report.checks.cli = { state: 'not-evaluated', detail: '--no-live' };
    finalise(report, args, before, realHome, realConfigPaths);
    return report;
  }

  const iso: Isolation = makeIsolation('codebuddy-compat-');
  try {
    return measureInIsolation(report, args, iso, before, realHome, realConfigDir, realConfigPaths);
  } finally {
    if (!args.keepIsolated) removeIsolation(iso);
  }
}

function measureInIsolation(
  report: CompatReport,
  args: ProbeInnerArgs,
  iso: Isolation,
  before: Record<string, FileFingerprint>,
  realHome: string,
  realConfigDir: string,
  realConfigPaths: string[],
): CompatReport {
  const invocations = report.invocations;
  const observations = report.observations;
  const notEvaluatedReasons = report.notEvaluatedReasons;
  report.isolated = {
    root: iso.root,
    homeDir: iso.homeDir,
    configDir: iso.configDir,
    workspace: iso.workspace,
    nestedCwd: iso.nestedCwd,
    envOverrides: {
      HOME: iso.homeDir,
      CODEBUDDY_CONFIG_DIR: iso.configDir,
      CODEBUDDY_BASE_URL: BLOCKED_MODEL_BASE_URL,
    },
    userScopeConfigPath: path.join(iso.configDir, '.mcp.json'),
    keptAfterRun: args.keepIsolated,
  };

  // ── the client itself ─────────────────────────────────────────────────────────────────────────
  const versionRun = runCodebuddy({ bin: args.bin, args: ['--version'], cwd: iso.workspace, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
  const rawVersion = versionRun.stdout.trim() || versionRun.stderr.trim();
  const version = versionRun.stdout ? parseVersion(versionRun.stdout) : null;
  report.codebuddy.rawVersion = rawVersion || null;
  report.codebuddy.version = version;
  report.codebuddy.found = versionRun.error === null && versionRun.status === 0 && version !== null;
  report.codebuddy.versionReadState = version !== null ? 'read' : 'not-evaluated';
  report.codebuddy.path = report.codebuddy.found ? args.bin : null;
  report.checks.cli = report.codebuddy.found
    ? {
        state: 'passed',
        detail: `installed client answered --version with ${version} (exit 0)`,
        evidence: { bin: args.bin, rawVersion, exit: versionRun.status },
      }
    : {
        state: 'not-evaluated',
        detail:
          versionRun.error !== null
            ? `no client at "${args.bin}": ${versionRun.error} — nothing about compatibility can be measured`
            : `"${args.bin} --version" produced no parseable version (exit ${versionRun.status}): ${truncate(`${versionRun.stdout}${versionRun.stderr}`, 240)}`,
        evidence: { bin: args.bin, exit: versionRun.status, error: versionRun.error },
      };

  const missingBin = path.join(iso.root, 'definitely-missing-codebuddy');
  const missingRun = runCodebuddy({ bin: missingBin, args: ['--version'], cwd: iso.workspace, iso, timeoutMs: Math.min(15, args.timeoutSec) * 1000, log: invocations });
  report.arms.missingCli =
    missingRun.error === 'ENOENT'
      ? {
          state: 'passed',
          detail: 'a nonexistent client path yields ENOENT, a reading no success path can produce',
          failureDetected: true,
          diagnosticNamed: true,
          evidence: { bin: missingBin, error: missingRun.error, exit: missingRun.status },
        }
      : {
          state: 'failed',
          detail: `a nonexistent client path did NOT produce ENOENT (error=${missingRun.error}, exit=${missingRun.status}) — the missing-client cell is not distinguishable`,
          failureDetected: false,
          diagnosticNamed: false,
          evidence: { bin: missingBin, error: missingRun.error, exit: missingRun.status },
        };

  if (!report.codebuddy.found) {
    notEvaluatedReasons.push(report.checks.cli.detail);
    for (const key of ['badConfig', 'spawnFailure', 'initializeFailure'] as const) {
      report.arms[key] = { state: 'not-evaluated', detail: 'the client is missing — this arm was not exercised', failureDetected: null, diagnosticNamed: null };
    }
    finalise(report, args, before, realHome, realConfigPaths);
    return report;
  }

  // ── fixture server (records the client's spawn + requests) ────────────────────────────────────
  const shimMarker = path.join(iso.root, 'shim-events.jsonl');
  const shimPath = writeShim(iso.root, 'recording-shim.mjs', RECORDING_SHIM);
  const shimEntry = {
    type: 'stdio',
    command: process.execPath,
    args: [shimPath],
    env: { CODEBUDDY_PROBE_MARKER: shimMarker, CODEBUDDY_PROBE_MODE: 'ok' },
  };

  // ── 1) the CLI's OWN config writer, into the ISOLATED config root ────────────────────────────
  const addRun = runCodebuddy({
    bin: args.bin,
    args: ['mcp', 'add-json', '-s', 'user', SHIM_SERVER_NAME, JSON.stringify(shimEntry)],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1000,
    log: invocations,
  });
  const isolatedUserScope = readMcpConfigFile(path.join(iso.configDir, '.mcp.json'));
  const isolatedServersAfterAdd = { userScope: isolatedUserScope };
  const userScope = report.configurationScopes.user;
  userScope.written = addRun.status === 0 && (isolatedServersAfterAdd.userScope.servers ?? []).includes(SHIM_SERVER_NAME);
  userScope.writeMethod = 'cli-add-json';
  userScope.serversInFile = isolatedServersAfterAdd.userScope.servers;
  userScope.configPath = isolatedServersAfterAdd.userScope.path;
  report.checks.configScope = userScope.written
    ? {
        state: 'passed',
        detail: `"mcp add-json -s user" wrote ${isolatedServersAfterAdd.userScope.path}; the config root followed CODEBUDDY_CONFIG_DIR (${iso.configDir}) instead of the user's ${realConfigDir}`,
        evidence: {
          exit: addRun.status,
          configPath: isolatedServersAfterAdd.userScope.path,
          servers: isolatedServersAfterAdd.userScope.servers,
          configSha256: sha256File(isolatedServersAfterAdd.userScope.path),
          realConfigDir,
        },
      }
    : {
        state: 'failed',
        detail: `"mcp add-json -s user" exited ${addRun.status} and ${isolatedServersAfterAdd.userScope.path} carries ${isolatedServersAfterAdd.userScope.servers ? `${isolatedServersAfterAdd.userScope.servers.length} server(s)` : 'no readable server map'} — the isolated config root was not honoured`,
        evidence: { exit: addRun.status, stdout: truncate(addRun.stdout, 400), stderr: truncate(addRun.stderr, 400), configPath: isolatedServersAfterAdd.userScope.path },
      };

  // ── 2) the health check, from a NESTED cwd ───────────────────────────────────────────────────
  const nestedListRun = runCodebuddy({ bin: args.bin, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
  const nestedReading = parseMcpList(nestedListRun.stdout, nestedListRun.stderr);
  report.listRuns.push(listRunReading('nested-cwd-after-user-scope', iso.nestedCwd, nestedListRun, nestedReading));
  const nestedShim = readingFor(nestedReading, SHIM_SERVER_NAME);
  userScope.observedStatus = nestedShim.status;
  userScope.rawLine = nestedShim.rawLine;
  userScope.visibleFromNested = nestedReading.entries.some((e) => e.name === SHIM_SERVER_NAME);

  const shimEvents = readJsonl(shimMarker);
  const spawnEvent = shimEvents.events.find((e) => e.ev === 'spawn') ?? null;
  const requests = shimEvents.events.filter((e) => e.ev === 'request');
  const methods = requests.map((r) => String(r.method ?? ''));
  const initializeRequest = requests.find((r) => r.method === 'initialize') ?? null;
  const fixtureToolNames = spawnEvent && Array.isArray(spawnEvent.toolNames) ? (spawnEvent.toolNames as string[]) : null;

  const connected = nestedShim.status === 'connected';
  report.checks.healthCheck =
    connected && methods.includes('initialize') && methods.includes('tools/list')
      ? {
          state: 'passed',
          detail: 'the client completed a JSON-RPC handshake (initialize -> notifications/initialized -> tools/list) with the fixture server and reported ✓ Connected',
          evidence: {
            fixture: true,
            nestedCwd: iso.nestedCwd,
            listLine: nestedShim.rawLine,
            methods,
            initializeParams: initializeRequest ? initializeRequest.params : null,
            spawnCwd: spawnEvent ? spawnEvent.cwd : null,
            spawnArgv: spawnEvent ? spawnEvent.argv : null,
            fixtureToolCount: fixtureToolNames ? fixtureToolNames.length : null,
            fixtureToolNames,
            markerMissing: shimEvents.missing,
          },
        }
      : {
          state: 'failed',
          detail: `the client did not complete the fixture handshake (list status=${nestedShim.status ?? 'not listed'}, methods seen: ${methods.join(',') || 'none'}, marker missing=${shimEvents.missing})`,
          evidence: {
            fixture: true,
            listRaw: truncate(nestedListRun.stdout, 400),
            methods,
            markerMissing: shimEvents.missing,
            markerError: shimEvents.error,
          },
        };
  if (spawnEvent && String(spawnEvent.cwd) !== iso.nestedCwd) {
    observations.push(`the client spawned the server from ${String(spawnEvent.cwd)} while launched from ${iso.nestedCwd} — the spawn cwd is measured, not assumed`);
  }

  // ── 3) local + project scopes (the OTHER two scopes the CLI can be handed a server in) ──────
  const localShimMarker = path.join(iso.root, 'local-shim-events.jsonl');
  const localShimPath = writeShim(iso.root, 'local-shim.mjs', RECORDING_SHIM);
  const addLocalRun = runCodebuddy({
    bin: args.bin,
    args: ['mcp', 'add', LOCAL_SERVER_NAME, '--', process.execPath, localShimPath],
    cwd: iso.workspace,
    iso,
    extraEnv: { CODEBUDDY_PROBE_MARKER: localShimMarker },
    timeoutMs: args.timeoutSec * 1000,
    log: invocations,
  });
  const localFile = readLocalScopeServers(iso.configDir, iso.workspace);
  const localScope = report.configurationScopes.local;
  localScope.configPath = localFile.path;
  localScope.serversInFile = localFile.servers;
  localScope.writeMethod = 'cli-add';
  localScope.written = addLocalRun.status === 0 && (localFile.servers ?? []).includes(LOCAL_SERVER_NAME);

  const projectEntry = {
    type: 'stdio',
    command: process.execPath,
    args: [writeShim(iso.root, 'project-shim.mjs', RECORDING_SHIM)],
    env: { CODEBUDDY_PROBE_MARKER: path.join(iso.root, 'project-shim-events.jsonl') },
  };
  const projectConfigPath = path.join(iso.workspace, '.mcp.json');
  fs.writeFileSync(projectConfigPath, `${JSON.stringify({ mcpServers: { [PROJECT_SERVER_NAME]: projectEntry } }, null, 2)}\n`);
  const projectScope = report.configurationScopes.project;
  projectScope.configPath = projectConfigPath;
  projectScope.written = true;
  projectScope.writeMethod = 'file';
  projectScope.serversInFile = [PROJECT_SERVER_NAME];

  // From the PROJECT DIRECTORY: all three scopes are candidate config for this run.
  const projectDirListRun = runCodebuddy({ bin: args.bin, args: ['mcp', 'list'], cwd: iso.workspace, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
  const projectDirReading = parseMcpList(projectDirListRun.stdout, projectDirListRun.stderr);
  report.listRuns.push(listRunReading('project-dir-all-scopes', iso.workspace, projectDirListRun, projectDirReading));
  const localFromProject = readingFor(projectDirReading, LOCAL_SERVER_NAME);
  const projectFromProject = readingFor(projectDirReading, PROJECT_SERVER_NAME);
  localScope.observedStatus = localFromProject.status;
  localScope.rawLine = localFromProject.rawLine;
  projectScope.observedStatus = projectFromProject.status;
  projectScope.rawLine = projectFromProject.rawLine;

  // From a NESTED directory: the same two scopes, to record whether they are project-root-only.
  const nestedListAgain = runCodebuddy({ bin: args.bin, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
  const nestedAgain = parseMcpList(nestedListAgain.stdout, nestedListAgain.stderr);
  report.listRuns.push(listRunReading('nested-cwd-after-local-and-project-scopes', iso.nestedCwd, nestedListAgain, nestedAgain));
  localScope.visibleFromNested = nestedAgain.entries.some((e) => e.name === LOCAL_SERVER_NAME);
  projectScope.visibleFromNested = nestedAgain.entries.some((e) => e.name === PROJECT_SERVER_NAME);
  if (localScope.visibleFromNested === false && localScope.observedStatus !== null) {
    localScope.notes.push(`local scope is keyed to the exact project directory (${localFile.shape} shape in ${localFile.path}): listed from the project dir, absent from a nested cwd`);
  }
  if (projectScope.visibleFromNested === false && projectScope.observedStatus !== null) {
    projectScope.notes.push('project scope is listed from the project directory only');
  }
  observations.push(
    `scope readings — user: ${userScope.observedStatus ?? 'not listed'} (nested-visible=${userScope.visibleFromNested})` +
      ` · local: ${localScope.observedStatus ?? 'not listed'} (nested-visible=${localScope.visibleFromNested})` +
      ` · project: ${projectScope.observedStatus ?? 'not listed'} (nested-visible=${projectScope.visibleFromNested})`,
  );

  // ── 4) negative arms: spawn failure and initialize failure ──────────────────────────────────
  const nospawnRun = runCodebuddy({
    bin: args.bin,
    args: ['mcp', 'add-json', '-s', 'user', NOSPAWN_SERVER_NAME, JSON.stringify({ type: 'stdio', command: path.join(iso.root, 'no-such-binary'), args: [] })],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1000,
    log: invocations,
  });
  const failinitMarker = path.join(iso.root, 'fail-init-events.jsonl');
  const failinitRun = runCodebuddy({
    bin: args.bin,
    args: [
      'mcp',
      'add-json',
      '-s',
      'user',
      FAILINIT_SERVER_NAME,
      JSON.stringify({
        type: 'stdio',
        command: process.execPath,
        args: [writeShim(iso.root, 'fail-init-shim.mjs', RECORDING_SHIM)],
        env: { CODEBUDDY_PROBE_MARKER: failinitMarker, CODEBUDDY_PROBE_MODE: 'fail-init' },
      }),
    ],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1000,
    log: invocations,
  });
  const armsListRun = runCodebuddy({ bin: args.bin, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
  const armsReading = parseMcpList(armsListRun.stdout, armsListRun.stderr);
  report.listRuns.push(listRunReading('nested-cwd-negative-arms', iso.nestedCwd, armsListRun, armsReading));
  const nospawnReading = readingFor(armsReading, NOSPAWN_SERVER_NAME);
  const failinitReading = readingFor(armsReading, FAILINIT_SERVER_NAME);
  const failinitEvents = readJsonl(failinitMarker);
  const failinitRequests = failinitEvents.events.filter((e) => e.ev === 'request').map((r) => String(r.method ?? ''));

  report.arms.spawnFailure =
    nospawnReading.status === 'failed-to-connect'
      ? {
          state: 'passed',
          detail: 'a server whose command does not exist is reported ✗ Failed to connect, distinct from the healthy ✓',
          failureDetected: true,
          diagnosticNamed: false,
          evidence: { addExit: nospawnRun.status, listLine: nospawnReading.rawLine },
        }
      : nospawnReading.status === 'connected'
        ? {
            state: 'failed',
            detail: 'a server whose command does not exist was reported HEALTHY — the failure cell is not distinguishable',
            failureDetected: false,
            diagnosticNamed: false,
            evidence: { addExit: nospawnRun.status, listLine: nospawnReading.rawLine },
          }
        : {
            state: 'not-evaluated',
            detail: `the spawn-failure server was not exercised (add exit=${nospawnRun.status}, list status=${nospawnReading.status ?? 'not listed'})`,
            failureDetected: null,
            diagnosticNamed: null,
            evidence: { addExit: nospawnRun.status, listRaw: truncate(armsListRun.stdout, 300) },
          };

  report.arms.initializeFailure =
    failinitReading.status === 'failed-to-connect'
      ? {
          state: 'passed',
          detail: `a server that refuses initialize is reported ✗ Failed to connect; its own log records it received [${failinitRequests.join(', ') || 'no requests'}]`,
          failureDetected: true,
          diagnosticNamed: false,
          evidence: { addExit: failinitRun.status, listLine: failinitReading.rawLine, fixtureMethods: failinitRequests },
        }
      : failinitReading.status === 'connected'
        ? {
            state: 'failed',
            detail: 'a server that refuses initialize was reported HEALTHY — the initialize cell is not distinguishable',
            failureDetected: false,
            diagnosticNamed: false,
            evidence: { addExit: failinitRun.status, listLine: failinitReading.rawLine, fixtureMethods: failinitRequests },
          }
        : {
            state: 'not-evaluated',
            detail: `the initialize-failure server was not exercised (add exit=${failinitRun.status}, list status=${failinitReading.status ?? 'not listed'})`,
            failureDetected: null,
            diagnosticNamed: null,
            evidence: { addExit: failinitRun.status, listRaw: truncate(armsListRun.stdout, 300) },
          };

  // ── 5) bad-config arm: corrupt the isolated user-scope config, then restore it ──────────────
  const badPath = isolatedServersAfterAdd.userScope.path;
  const goodConfig = fs.existsSync(badPath) ? fs.readFileSync(badPath, 'utf8') : null;
  let badArm: ArmResult;
  if (goodConfig === null) {
    badArm = { state: 'not-evaluated', detail: 'no isolated user-scope config existed to corrupt', failureDetected: null, diagnosticNamed: null };
  } else {
    fs.writeFileSync(badPath, '{ "mcpServers": { "phase0-shim": { this is not JSON\n');
    const corruptRun = runCodebuddy({ bin: args.bin, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
    const corruptReading = parseMcpList(corruptRun.stdout, corruptRun.stderr);
    report.listRuns.push(listRunReading('nested-cwd-corrupt-config', iso.nestedCwd, corruptRun, corruptReading));
    const shimStillListed = corruptReading.entries.some((e) => e.name === SHIM_SERVER_NAME);
    const diagnosticNamed = /invalid|corrupt|cannot|could not|unable to|parse|JSON/i.test(`${corruptRun.stdout}${corruptRun.stderr}`);
    fs.writeFileSync(badPath, goodConfig);
    const restoredRun = runCodebuddy({ bin: args.bin, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
    const restoredReading = parseMcpList(restoredRun.stdout, restoredRun.stderr);
    report.listRuns.push(listRunReading('nested-cwd-restored-config', iso.nestedCwd, restoredRun, restoredReading));
    const restoredStatus = readingFor(restoredReading, SHIM_SERVER_NAME).status;
    badArm = shimStillListed
      ? {
          state: 'failed',
          detail: 'a corrupted config still listed the configured server — the corruption was reported as healthy',
          failureDetected: false,
          diagnosticNamed,
          evidence: { listRaw: truncate(corruptRun.stdout, 300), exit: corruptRun.status },
        }
      : {
          state: 'passed',
          detail:
            `a corrupted config yields ${corruptReading.noneConfigured ? '"No MCP servers configured"' : 'no connected entry'} (exit ${corruptRun.status}) — distinct from the healthy arm` +
            (diagnosticNamed ? '' : ', but the corruption itself is NOT named (the CLI silently treats an unreadable config as empty)'),
          failureDetected: true,
          diagnosticNamed,
          evidence: {
            corruptListRaw: truncate(corruptRun.stdout, 300),
            corruptExit: corruptRun.status,
            restoredStatus,
            recoveryObserved: restoredStatus === 'connected',
          },
        };
    if (restoredStatus !== 'connected') {
      observations.push('the bad-config arm restored the original file but the client did not report ✓ Connected again — the corruption reading may be confounded, re-run before trusting it');
    }
  }
  report.arms.badConfig = badArm;

  // ── 6) isolation: the user's config files, after ────────────────────────────────────────────
  const after = fingerprintPaths(realConfigPaths);
  report.isolationProof = {
    configPaths: realConfigPaths,
    before,
    after,
    differences: diffFingerprints(before, after),
    realHomeDirActivity: {
      before: before[realConfigDir] ?? null,
      after: after[realConfigDir] ?? null,
      note: 'recorded, not gated: a concurrent CodeBuddy session may touch runtime state under the real config dir; the GATED claim is the four config files above',
    },
  };
  const diffs = report.isolationProof.differences;
  report.checks.userConfigUntouched =
    diffs.length === 0
      ? {
          state: 'passed',
          detail: `${realConfigPaths.length} real config paths are byte-identical before/after (sha256 + size + mtime), while every CLI spawn ran with HOME=${iso.homeDir} and CODEBUDDY_CONFIG_DIR=${iso.configDir}`,
          evidence: { paths: realConfigPaths, before, after: { identical: true }, realHome },
        }
      : {
          state: 'failed',
          detail: `the real config changed during the run: ${diffs.join('; ')}`,
          evidence: { differences: diffs, before, after },
        };

  finalise(report, args, before, realHome, realConfigPaths);
  return report;
}

/** The noModelCalls check + verdict + measured flag, shared by every exit path. */
function finalise(
  report: CompatReport,
  args: ProbeInnerArgs,
  before: Record<string, FileFingerprint>,
  realHome: string,
  realConfigPaths: string[],
): void {
  const invocations = report.invocations;
  const modelCapable = invocations.filter((r) => r.modelCapable);
  const allRedirected = invocations.length > 0 && invocations.every(
    (r) => r.homeDir !== null && r.configDir !== null && r.blockedModelBaseUrl === BLOCKED_MODEL_BASE_URL && r.homeDir !== realHome,
  );
  report.modelServiceProof = {
    invocationCount: invocations.length,
    modelCapableInvocations: modelCapable.length,
    blockedBaseUrl: BLOCKED_MODEL_BASE_URL,
    allInvocationsRedirected: allRedirected,
    rule: 'every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to the isolated root and CODEBUDDY_BASE_URL pointed at a discard port; an argv that could start an agent session is counted as modelCapable',
  };
  report.checks.noModelCalls =
    invocations.length === 0
      ? { state: 'not-evaluated', detail: 'no CLI invocation was made, so nothing about model calls can be measured', evidence: { realHome, realConfigPaths } }
      : modelCapable.length === 0 && allRedirected
        ? {
            state: 'passed',
            detail: `${invocations.length} CLI invocations, 0 model-capable argv, every one redirected (HOME/CODEBUDDY_CONFIG_DIR) and pointed at a discard model endpoint`,
            evidence: { argvSample: invocations.map((r) => r.argv.join(' ')), before: Object.keys(before) },
          }
        : {
            state: 'failed',
            detail: `${modelCapable.length} model-capable invocation(s) and/or an invocation ran without the isolated env (allRedirected=${allRedirected})`,
            evidence: { modelCapable: modelCapable.map((r) => ({ argv: r.argv, cwd: r.cwd })) },
          };

  const required: CheckResult[] = [
    report.checks.cli,
    report.checks.configScope,
    report.checks.healthCheck,
    report.checks.userConfigUntouched,
    report.checks.noModelCalls,
  ];
  // The negative arms are part of the verdict, not decoration: an arm that is `failed` means a
  // DELIBERATELY broken input was reported healthy, so the same readings cannot distinguish a
  // working client from a broken one (硬规则 4c) — the compatibility claim is unearned even when
  // every positive check passed. An arm that is `not-evaluated` keeps the verdict honest too.
  const armStates = Object.values(report.arms).map((a) => a.state);
  report.verdict = verdictFrom([...required.map((c) => c.state), ...armStates]);
  report.measured =
    invocations.length > 0 && required.every((c) => c.state !== 'not-evaluated') && armStates.every((s) => s !== 'not-evaluated');
  for (const c of required) {
    if (c.state === 'not-evaluated') report.notEvaluatedReasons.push(`${c.detail}`);
  }
  for (const [name, arm] of Object.entries(report.arms)) {
    if (arm.state === 'not-evaluated') report.notEvaluatedReasons.push(`${name}: ${arm.detail}`);
  }
  if (report.verdict === 'not-evaluated' && report.notEvaluatedReasons.length === 0) {
    report.notEvaluatedReasons.push('one or more checks could not be evaluated');
  }
  // `--assert-measured` is the caller's assertion that this run MEASURED something, not that a
  // report was printed. It is enforced by main() on the exit code.
  void args;
}

function printHuman(r: CompatReport): void {
  const out = (s: string) => process.stdout.write(`${s}\n`);
  out(`=== ${PROBE} (codebuddy ${r.codebuddy.version ?? 'not found'}) ===`);
  out(`client:    ${r.codebuddy.bin}${r.codebuddy.found ? '' : ' (NOT usable)'}`);
  out(`current user config: ${r.currentUserConfig.configDir} (${r.currentUserConfig.state}, servers: ${r.currentUserConfig.servers.join(', ') || 'none'})`);
  out(`isolated:  HOME=${r.isolated.homeDir || '?'} CONFIG=${r.isolated.configDir || '?'}`);
  out(`           workspace=${r.isolated.workspace || '?'} nested=${r.isolated.nestedCwd || '?'}`);
  for (const [name, c] of Object.entries(r.checks)) out(`${c.state === 'passed' ? 'PASS' : c.state === 'failed' ? 'FAIL' : 'SKIP'} ${name}: ${c.detail}`);
  for (const [name, a] of Object.entries(r.arms)) out(`${a.state === 'passed' ? 'ARM-PASS' : a.state === 'failed' ? 'ARM-FAIL' : 'ARM-SKIP'} ${name}: ${a.detail}`);
  for (const s of Object.values(r.configurationScopes)) {
    out(`scope ${s.scope}: ${s.configPath} written=${s.written} status@project=${s.observedStatus ?? 'not listed'} nested-visible=${s.visibleFromNested}`);
  }
  out(`invocations: ${r.modelServiceProof.invocationCount} (model-capable: ${r.modelServiceProof.modelCapableInvocations})`);
  for (const o of r.observations) out(`note: ${o}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} (measured=${r.measured}) ===`);
}

export function main(): number {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const script = path.relative(process.cwd(), process.argv[1] ?? 'codebuddy-compat-probe.ts');
  const command = {
    node: process.argv[0],
    script,
    args: argv,
    line: `${process.execPath} --experimental-strip-types ${script} ${argv.join(' ')}`.trim(),
  };
  const report = probe({ bin: args.bin, timeoutSec: args.timeoutSec, live: args.live, keepIsolated: args.keepIsolated, command });
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else printHuman(report);
  const defaultExit = report.verdict === 'passed' ? 0 : report.verdict === 'failed' ? 1 : 3;
  if (args.assertMeasured && !(report.measured && report.verdict === 'passed')) return 1;
  return defaultExit;
}

if (isDirectEntrySafe(PROBE)) process.exit(main());
