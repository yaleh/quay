#!/usr/bin/env node --experimental-strip-types
/**
 * codebuddy-mcp-path-probe.ts — Phase 0 measurement of the MCP PATH: what argv does CodeBuddy
 * spawn for the local Quay MCP server, from which cwd, does the client complete a JSON-RPC
 * `initialize`, and how many tools does it discover? (task gap-codebuddy-mcp-phase0-probe / AC-954)
 *
 * ── WHAT IS MEASURED, AND BY WHOM ───────────────────────────────────────────────────────────────
 * The Quay server declaration is read from the workspace's OWN source of truth — `.quay/config.yml`
 * `providers.<id>.{path, mcp_entry, env}` — resolved with Core's semantics
 * (`connectResolvedProvider`: provider dir = `path` resolved from the workspace root; `env` values
 * starting `./`/`../` resolved from the workspace root; `node` = the running interpreter). The
 * declaration is written into an ISOLATED CodeBuddy config through the CLI's own `mcp add-json`,
 * and TWO arms are run from a NESTED temp-workspace cwd:
 *
 *   direct arm    — CodeBuddy → the real Quay MCP server. `mcp list` must report ✓ Connected.
 *   recording arm — CodeBuddy → a transparent stdio PROXY → the same server. The proxy logs every
 *                   line in both directions, so the `initialize` request's clientInfo, the
 *                   `initialize` result's serverInfo, and the `tools/list` result's COUNT are the
 *                   CLIENT'S OWN readings — not the probe's own handshake.
 *
 * ── NEGATIVE CONTROLS (why the ✓ is a measurement) ─────────────────────────────────────────────
 * A `✓ Connected` that appears no matter what would carry no information (硬规则 4c). So the probe
 * also runs, through the SAME judge: (a) a server that refuses `initialize`, and (b) a server whose
 * `tools/list` fails. The probe's verdict is only `passed` if the healthy target is connected AND
 * both broken targets are distinguished by the same judge.
 *
 * ── NOT EVALUATED IS ITS OWN CELL ──────────────────────────────────────────────────────────────
 * Project-scoped `.mcp.json` servers are reported by the CLI as `Needs approval` before a session
 * approves them; whether an APPROVED SESSION reads them requires a model round-trip, which Phase 0
 * does not perform. That dimension is recorded `not-evaluated` WITH ITS REASON
 * (`dimensions.projectScopeInSession`) instead of being inferred from the approval-prompt reading.
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/codebuddy-mcp-path-probe.ts [--json]
 *        [--workspace <dir>] [--provider <id>] [--codebuddy <path>] [--timeout <seconds>]
 *        [--no-live] [--assert-measured] [--keep-isolated] [--evidence <path>]
 *
 *   --workspace <dir>   the Quay workspace whose `.quay/config.yml` declares the server (default:
 *                       the repo this script lives in)
 *   --provider <id>     which enabled provider to launch (default: the first enabled one)
 *   --evidence <path>   ALSO write the composed Phase 0 measurement to <path> (this runs the
 *                       compatibility probe in-process and embeds both reports)
 *   --assert-measured   exit 1 unless this run took a real, complete, passing measurement
 *
 * Exit: 0 passed · 1 failed · 3 not-evaluated.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { parseArgs as baseParseArgs, isDirectEntrySafe } from './gate-script-base.ts';
import { probe as compatProbe, type CompatReport } from './codebuddy-compat-probe.ts';
import {
  BLOCKED_MODEL_BASE_URL,
  type ArmResult,
  type CheckResult,
  type CurrentUserConfigReading,
  type FileFingerprint,
  type InvocationRecord,
  type Isolation,
  type McpListReading,
  type Verdict,
  diffFingerprints,
  findEntry,
  fingerprintPaths,
  makeIsolation,
  parseMcpList,
  parseVersion,
  readCurrentUserConfig,
  readJsonl,
  readMcpConfigFile,
  removeIsolation,
  runCodebuddy,
  truncate,
  userConfigPaths,
  verdictFrom,
  writeShim,
  PROXY_SHIM,
  RECORDING_SHIM,
} from './codebuddy-probe-lib.ts';

const PROBE = 'codebuddy-mcp-path-probe';
const SERVER_NAME = 'quay';
const PROXIED_SERVER_NAME = 'quay-proxied';
const FAIL_INIT_SERVER_NAME = 'quay-fail-init';
const TOOLS_ERROR_SERVER_NAME = 'quay-tools-error';

/** The task-management tools a Quay MCP host must be able to see (recorded, not gated — the gate
 *  is `tools.count > 0`; the subset is evidence for the next task's declaration). */
const TASK_MANAGEMENT_TOOLS = ['task_list', 'task_get', 'task_write', 'task_check', 'task_delete', 'gate_run', 'goal_list'];

export interface Declaration {
  source: string | null;
  provider: string | null;
  /** What the source literally says. */
  rawMcpEntry: string[] | null;
  rawEnv: Record<string, string> | null;
  providerPath: string | null;
  /** The absolutized argv a CodeBuddy-style spawn (cwd = the session dir, NOT the provider dir)
   *  needs; `node` is replaced by the running interpreter. */
  argv: string[] | null;
  env: Record<string, string> | null;
  targetExists: boolean;
  coreSemantics: string;
  reasons: string[];
}

interface ProxyJudgment {
  eventsSeen: number;
  initializeRequest: { seen: boolean; method: string | null; clientInfo: unknown; protocolVersion: string | null };
  initializeResponse: { seen: boolean; ok: boolean; protocolVersion: string | null; serverInfo: unknown; error: unknown };
  toolsRequest: { seen: boolean };
  toolsResponse: { seen: boolean; ok: boolean; count: number; names: string[]; error: unknown };
  proxySpawn: { cwd: string | null; target: unknown };
}

export interface McpPathReport {
  probe: 'codebuddy-mcp-path-probe';
  generatedAt: string;
  command: { node: string; script: string; args: string[]; line: string };
  codebuddy: { found: boolean; path: string | null; version: string | null; bin: string };
  workspace: string;
  nestedCwd: string;
  declaration: Declaration;
  currentUserConfig: CurrentUserConfigReading;
  isolated: {
    root: string;
    homeDir: string;
    configDir: string;
    workspace: string;
    nestedCwd: string;
    envOverrides: Record<string, string>;
    workspaceConfigCopied: boolean;
    workspaceConfigFoundFromNestedCwd: boolean;
    keptAfterRun: boolean;
  };
  checks: {
    declaration: CheckResult;
    configScope: CheckResult;
    codebuddyClient: CheckResult;
    spawnCwd: CheckResult;
    initialize: CheckResult;
    tools: CheckResult;
    negativeControls: CheckResult;
    userConfigUntouched: CheckResult;
    noModelCalls: CheckResult;
  };
  /** The client's OWN handshake, read out of the proxy log. Fixture-free: the target is Quay. */
  quayPositiveControl: ProxyJudgment;
  arms: {
    failInit: ArmResult;
    toolsError: ArmResult;
  };
  /** Dimensions Phase 0 does not attempt, each with its reason (never inferred, never a pass). */
  dimensions: {
    projectScopeInSession: { state: Verdict; reason: string };
    modelRoundTripToolDiscovery: { state: Verdict; reason: string };
  };
  listRuns: Array<{ label: string; cwd: string; exit: number | null; stdout: string; stderr: string }>;
  isolationProof: { configPaths: string[]; before: Record<string, FileFingerprint>; after: Record<string, FileFingerprint>; differences: string[] };
  modelServiceProof: { invocationCount: number; modelCapableInvocations: number; blockedBaseUrl: string; allInvocationsRedirected: boolean; rule: string };
  invocations: InvocationRecord[];
  observations: string[];
  verdict: Verdict;
  notEvaluatedReasons: string[];
  measured: boolean;
}

interface Args {
  json: boolean;
  workspace: string;
  provider: string | null;
  bin: string;
  timeoutSec: number;
  live: boolean;
  assertMeasured: boolean;
  keepIsolated: boolean;
  evidence: string | null;
}

export function parseArgs(argv: string[]): Args {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const parsed = baseParseArgs(['node', PROBE, ...argv], {
    minArgs: 0,
    usage:
      '[--json] [--workspace <dir>] [--provider <id>] [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated] [--evidence <path>]',
    help: 'return',
    errors: 'return',
    unknown: 'reject',
    flags: {
      json: { type: 'boolean' },
      workspace: { type: 'string' },
      provider: { type: 'string' },
      codebuddy: { type: 'string' },
      timeout: { type: 'string' },
      'no-live': { type: 'boolean' },
      'assert-measured': { type: 'boolean' },
      'keep-isolated': { type: 'boolean' },
      evidence: { type: 'string' },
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
  const timeout = stringFlag('timeout');
  const timeoutSec = timeout === undefined ? 120 : Number(timeout);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`${PROBE}: --timeout must be a positive number of seconds\n`);
    process.exit(2);
  }
  const workspace = stringFlag('workspace');
  const provider = stringFlag('provider');
  const bin = stringFlag('codebuddy');
  const evidence = stringFlag('evidence');
  return {
    json: parsed.flags.json === true,
    workspace: workspace === undefined ? repoRoot : path.resolve(workspace),
    provider: provider ? provider : null,
    bin: bin ? bin : 'codebuddy',
    timeoutSec,
    live: parsed.flags['no-live'] !== true,
    assertMeasured: parsed.flags['assert-measured'] === true,
    keepIsolated: parsed.flags['keep-isolated'] === true,
    evidence: evidence ? path.resolve(evidence) : null,
  };
}

export function usageText(): string {
  return (
    `Usage: node --experimental-strip-types plugin/scripts/codebuddy-mcp-path-probe.ts [--json] [--workspace <dir>] [--provider <id>] ` +
    '[--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated] [--evidence <path>]\n' +
    '  Exit: 0 passed · 1 failed · 3 not-evaluated (nothing to handshake / no reading obtained)\n'
  );
}

// ── the Quay server declaration ──────────────────────────────────────────────────────────────────

/** Resolve a provider entry the way Core's `connectResolvedProvider` does, but ABSOLUTIZED for a
 *  spawn whose cwd is NOT the provider dir (CodeBuddy runs its servers from the session dir). */
function resolveProviderDeclaration(workspace: string, providerId: string | null): Declaration {
  const reasons: string[] = [];
  const configPath = path.join(workspace, '.quay', 'config.yml');
  const coreSemantics =
    'Core connectResolvedProvider: provider.dir = path.resolve(workspaceRoot, provider.path); argv = mcp_entry as written, launched with cwd = provider.dir; env = provider.env with ./ ../ values resolved from workspaceRoot. A CodeBuddy spawn runs from the SESSION dir, so relative argv entries are absolutized here and `node` becomes the running interpreter.';

  let doc: { providers?: Record<string, Record<string, unknown>> } | null = null;
  if (fs.existsSync(configPath)) {
    try {
      doc = parseYaml(fs.readFileSync(configPath, 'utf8')) as typeof doc;
    } catch (err) {
      reasons.push(`${configPath} is unparsable: ${(err as Error).message}`);
      doc = null;
    }
  } else {
    reasons.push(`${configPath} does not exist`);
  }

  const candidates: Array<{ id: string; entry: Record<string, unknown> }> = [];
  if (doc && doc.providers && typeof doc.providers === 'object') {
    for (const [id, entry] of Object.entries(doc.providers)) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.enabled === false) continue;
      candidates.push({ id, entry });
    }
  }
  const chosen = providerId
    ? candidates.find((c) => c.id === providerId) ?? null
    : candidates.find((c) => c.id === 'native') ?? candidates[0] ?? null;

  if (chosen) {
    const rawEntry = Array.isArray(chosen.entry.mcp_entry) ? (chosen.entry.mcp_entry as unknown[]).map(String) : null;
    const rawEnv = chosen.entry.env && typeof chosen.entry.env === 'object'
      ? Object.fromEntries(Object.entries(chosen.entry.env as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
      : null;
    const providerPathRaw = typeof chosen.entry.path === 'string' && chosen.entry.path !== '' ? chosen.entry.path : '.';
    const providerDir = path.resolve(workspace, providerPathRaw);
    if (!rawEntry || rawEntry.length === 0) {
      reasons.push(`${configPath}: providers.${chosen.id} declares no mcp_entry`);
      return { source: configPath, provider: chosen.id, rawMcpEntry: rawEntry, rawEnv, providerPath: providerDir, argv: null, env: null, targetExists: false, coreSemantics, reasons };
    }
    const argv = rawEntry.map((token, idx) => {
      if (idx === 0) return token === 'node' ? process.execPath : token;
      return token.startsWith('./') || token.startsWith('../') ? path.resolve(providerDir, token) : token;
    });
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawEnv ?? {})) {
      env[key] = value.startsWith('./') || value.startsWith('../') ? path.resolve(workspace, value) : value;
    }
    // The launch target is the first non-flag script after the interpreter; a remote/URL target is
    // not a filesystem path and is not checked here.
    const scriptToken = argv.find((t, i) => i > 0 && !t.startsWith('-'));
    const targetExists = scriptToken === undefined ? true : fs.existsSync(scriptToken);
    if (!targetExists) reasons.push(`the resolved launch target does not exist: ${scriptToken}`);
    return { source: configPath, provider: chosen.id, rawMcpEntry: rawEntry, rawEnv, providerPath: providerDir, argv, env, targetExists, coreSemantics, reasons };
  }
  reasons.push(`${configPath}: no enabled provider declares mcp_entry`);

  // Fallback: the plugin's Claude-Code-shaped declaration (tracked, so present even without config).
  const pluginMcp = path.join(workspace, 'plugin', '.mcp.json');
  if (fs.existsSync(pluginMcp)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pluginMcp, 'utf8')) as Record<string, unknown> & {
        mcpServers?: Record<string, { command?: string; args?: string[]; env?: Record<string, string> }>;
      };
      const entry = parsed.mcpServers?.quay ?? (parsed.quay as { command?: string; args?: string[]; env?: Record<string, string> } | undefined);
      if (entry && typeof entry.command === 'string' && Array.isArray(entry.args)) {
        const pluginRoot = path.join(workspace, 'plugin');
        const expand = (s: string) => s.replace(/\$\{(?:CLAUDE_)?PLUGIN_ROOT\}/g, pluginRoot);
        const rawEntry = [entry.command, ...entry.args.map(String)];
        const argv = rawEntry.map((token, idx) => (idx === 0 ? (token === 'node' ? process.execPath : token) : expand(token)));
        const env = Object.fromEntries(Object.entries(entry.env ?? {}).map(([k, v]) => [k, expand(String(v))]));
        const scriptToken = argv.find((t, i) => i > 0 && !t.startsWith('-'));
        const targetExists = scriptToken === undefined ? true : fs.existsSync(scriptToken);
        if (!targetExists) reasons.push(`the plugin/.mcp.json launch target does not exist: ${scriptToken}`);
        return {
          source: pluginMcp,
          provider: 'native',
          rawMcpEntry: rawEntry,
          rawEnv: entry.env ?? null,
          providerPath: pluginRoot,
          argv,
          env,
          targetExists,
          coreSemantics,
          reasons: [...reasons, 'fell back to plugin/.mcp.json because .quay/config.yml declared no launchable provider'],
        };
      }
      reasons.push(`${pluginMcp}: no usable quay entry`);
    } catch (err) {
      reasons.push(`${pluginMcp} is unparsable: ${(err as Error).message}`);
    }
  } else {
    reasons.push(`${pluginMcp} does not exist`);
  }
  return { source: null, provider: null, rawMcpEntry: null, rawEnv: null, providerPath: null, argv: null, env: null, targetExists: false, coreSemantics, reasons };
}

// ── reading the client's OWN handshake out of the proxy log ─────────────────────────────────────

function parseLine(line: unknown): Record<string, unknown> | null {
  if (typeof line !== 'string') return null;
  try {
    return JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Judge the proxy log. The SAME judge runs the healthy target and both broken controls, so a
 *  judge that cannot tell them apart fails the probe instead of green-lighting everything. */
export function judgeProxyLog(events: Array<Record<string, unknown>>): ProxyJudgment {
  const clientLines = events.filter((e) => e.ev === 'client->server').map((e) => parseLine(e.line)).filter((m): m is Record<string, unknown> => m !== null);
  const serverLines = events.filter((e) => e.ev === 'server->client').map((e) => parseLine(e.line)).filter((m): m is Record<string, unknown> => m !== null);
  const spawn = events.find((e) => e.ev === 'proxy-spawn') ?? null;

  const initReq = clientLines.find((m) => m.method === 'initialize') ?? null;
  const initId = initReq ? (initReq.id as number | string | undefined) : undefined;
  const initRes = initId === undefined ? null : serverLines.find((m) => m.id === initId) ?? null;
  const initParams = initReq ? (initReq.params as { clientInfo?: unknown; protocolVersion?: string } | undefined) : undefined;
  const initResult = initRes ? (initRes.result as { protocolVersion?: string; serverInfo?: unknown } | undefined) : undefined;

  const toolsReq = clientLines.find((m) => m.method === 'tools/list') ?? null;
  const toolsId = toolsReq ? (toolsReq.id as number | string | undefined) : undefined;
  const toolsRes = toolsId === undefined ? null : serverLines.find((m) => m.id === toolsId) ?? null;
  const toolsResult = toolsRes ? (toolsRes.result as { tools?: Array<{ name?: string }> } | undefined) : undefined;
  const toolNames = Array.isArray(toolsResult?.tools) ? toolsResult.tools.map((t) => String(t?.name ?? '')).filter(Boolean) : [];

  return {
    eventsSeen: events.length,
    initializeRequest: {
      seen: initReq !== null,
      method: initReq ? String(initReq.method) : null,
      clientInfo: initParams ? initParams.clientInfo : null,
      protocolVersion: initParams ? initParams.protocolVersion ?? null : null,
    },
    initializeResponse: {
      seen: initRes !== null,
      ok: Boolean(initRes && !initRes.error && initResult?.serverInfo),
      protocolVersion: initResult ? initResult.protocolVersion ?? null : null,
      serverInfo: initResult ? initResult.serverInfo ?? null : null,
      error: initRes ? initRes.error ?? null : null,
    },
    toolsRequest: { seen: toolsReq !== null },
    toolsResponse: {
      seen: toolsRes !== null,
      ok: Boolean(toolsRes && !toolsRes.error && toolNames.length > 0),
      count: toolNames.length,
      names: toolNames,
      error: toolsRes ? toolsRes.error ?? null : null,
    },
    proxySpawn: {
      cwd: spawn && typeof spawn.cwd === 'string' ? spawn.cwd : null,
      target: spawn ? spawn.target ?? null : null,
    },
  };
}

/** A nested directory inside the isolated workspace (`.quay/config.yml` is copied one level up, so
 *  the server sees a workspace config from the chain — a genuine nested-workspace cwd). */
function workspaceConfigFound(dir: string): boolean {
  let cur = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(cur, '.quay', 'config.yml'))) return true;
    const parent = path.dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
}

interface ProbeInnerArgs extends Args {
  command: McpPathReport['command'];
}

export function probe(args: ProbeInnerArgs): McpPathReport {
  const realHome = os.homedir();
  const { configDir: realConfigDir, paths: realConfigPaths } = userConfigPaths(realHome);
  const invocations: InvocationRecord[] = [];
  const observations: string[] = [];
  const notEvaluatedReasons: string[] = [];
  const before = fingerprintPaths(realConfigPaths);

  const declaration = resolveProviderDeclaration(args.workspace, args.provider);
  const report: McpPathReport = {
    probe: 'codebuddy-mcp-path-probe',
    generatedAt: new Date().toISOString(),
    command: args.command,
    codebuddy: { found: false, path: null, version: null, bin: args.bin },
    workspace: args.workspace,
    nestedCwd: '',
    declaration,
    currentUserConfig: readCurrentUserConfig(realHome),
    isolated: {
      root: '',
      homeDir: '',
      configDir: '',
      workspace: '',
      nestedCwd: '',
      envOverrides: {},
      workspaceConfigCopied: false,
      workspaceConfigFoundFromNestedCwd: false,
      keptAfterRun: args.keepIsolated,
    },
    checks: {
      declaration: { state: 'not-evaluated', detail: 'not run' },
      configScope: { state: 'not-evaluated', detail: 'not run' },
      codebuddyClient: { state: 'not-evaluated', detail: 'not run' },
      spawnCwd: { state: 'not-evaluated', detail: 'not run' },
      initialize: { state: 'not-evaluated', detail: 'not run' },
      tools: { state: 'not-evaluated', detail: 'not run' },
      negativeControls: { state: 'not-evaluated', detail: 'not run' },
      userConfigUntouched: { state: 'not-evaluated', detail: 'not run' },
      noModelCalls: { state: 'not-evaluated', detail: 'not run' },
    },
    quayPositiveControl: judgeProxyLog([]),
    arms: {
      failInit: { state: 'not-evaluated', detail: 'not run', failureDetected: null, diagnosticNamed: null },
      toolsError: { state: 'not-evaluated', detail: 'not run', failureDetected: null, diagnosticNamed: null },
    },
    dimensions: {
      projectScopeInSession: {
        state: 'not-evaluated',
        reason:
          'a project-scoped `.mcp.json` server is reported `Needs approval` by `mcp list`; whether an APPROVED SESSION reads it requires a model round-trip, which Phase 0 does not perform',
      },
      modelRoundTripToolDiscovery: {
        state: 'not-evaluated',
        reason:
          'the tool count here is the CLI own MCP client recording (`mcp list` health check); tool discovery INSIDE a model session is a different path and was not exercised',
      },
    },
    listRuns: [],
    isolationProof: { configPaths: realConfigPaths, before, after: {}, differences: [] },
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

  report.checks.declaration = declaration.argv && declaration.targetExists
    ? {
        state: 'passed',
        detail: `declaration read from ${declaration.source} (provider ${declaration.provider}); argv: ${declaration.argv.join(' ')}`,
        evidence: {
          source: declaration.source,
          provider: declaration.provider,
          rawMcpEntry: declaration.rawMcpEntry,
          rawEnv: declaration.rawEnv,
          providerPath: declaration.providerPath,
          argv: declaration.argv,
          env: declaration.env,
          coreSemantics: declaration.coreSemantics,
        },
      }
    : {
        state: 'not-evaluated',
        detail: `no launchable Quay MCP declaration: ${declaration.reasons.join('; ') || 'unknown reason'}`,
        evidence: { source: declaration.source, provider: declaration.provider, reasons: declaration.reasons },
      };

  if (!args.live) {
    notEvaluatedReasons.push('--no-live: no CLI reading was taken, so the MCP path was not measured');
    finalise(report, realHome, realConfigPaths, before);
    return report;
  }

  const iso: Isolation = makeIsolation('codebuddy-path-');
  try {
    return measureInIsolation(report, args, iso, before, realHome, realConfigDir, realConfigPaths);
  } finally {
    if (!args.keepIsolated) removeIsolation(iso);
  }
}

function listRunReading(label: string, run: { status: number | null; stdout: string; stderr: string }, reading: McpListReading, cwd: string) {
  void reading;
  return { label, cwd, exit: run.status, stdout: truncate(run.stdout, 4000), stderr: truncate(run.stderr, 1000) };
}

function measureInIsolation(
  report: McpPathReport,
  args: ProbeInnerArgs,
  iso: Isolation,
  before: Record<string, FileFingerprint>,
  realHome: string,
  realConfigDir: string,
  realConfigPaths: string[],
): McpPathReport {
  const invocations = report.invocations;
  const observations = report.observations;
  const notEvaluatedReasons = report.notEvaluatedReasons;
  const declaration = report.declaration;

  // A temp WORKSPACE whose `.quay/config.yml` is a copy of the real one: the server's cwd chain
  // then carries a genuine workspace config, and nothing under the repo is written.
  const realConfigYml = path.join(args.workspace, '.quay', 'config.yml');
  const workspaceConfigCopied = fs.existsSync(realConfigYml);
  if (workspaceConfigCopied) {
    fs.mkdirSync(path.join(iso.workspace, '.quay'), { recursive: true });
    fs.copyFileSync(realConfigYml, path.join(iso.workspace, '.quay', 'config.yml'));
  }
  report.isolated = {
    root: iso.root,
    homeDir: iso.homeDir,
    configDir: iso.configDir,
    workspace: iso.workspace,
    nestedCwd: iso.nestedCwd,
    envOverrides: { HOME: iso.homeDir, CODEBUDDY_CONFIG_DIR: iso.configDir, CODEBUDDY_BASE_URL: BLOCKED_MODEL_BASE_URL },
    workspaceConfigCopied,
    workspaceConfigFoundFromNestedCwd: workspaceConfigFound(iso.nestedCwd),
    keptAfterRun: args.keepIsolated,
  };
  report.nestedCwd = iso.nestedCwd;

  const versionRun = runCodebuddy({ bin: args.bin, args: ['--version'], cwd: iso.workspace, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
  const version = versionRun.stdout ? parseVersion(versionRun.stdout) : null;
  report.codebuddy = {
    found: versionRun.error === null && versionRun.status === 0 && version !== null,
    path: versionRun.error === null && versionRun.status === 0 && version !== null ? args.bin : null,
    version,
    bin: args.bin,
  };
  if (!report.codebuddy.found) {
    notEvaluatedReasons.push(
      versionRun.error !== null
        ? `no client at "${args.bin}": ${versionRun.error} — nothing about the MCP path can be measured`
        : `"${args.bin} --version" produced no parseable version (exit ${versionRun.status})`,
    );
    report.arms.failInit = { state: 'not-evaluated', detail: 'the client is missing — this control was not exercised', failureDetected: null, diagnosticNamed: null };
    report.arms.toolsError = { state: 'not-evaluated', detail: 'the client is missing — this control was not exercised', failureDetected: null, diagnosticNamed: null };
    finalise(report, realHome, realConfigPaths, before);
    return report;
  }

  if (!declaration.argv) {
    notEvaluatedReasons.push(report.checks.declaration.detail);
    finalise(report, realHome, realConfigPaths, before);
    return report;
  }

  // ── the direct arm: the client talks to the real Quay server, no instrumentation ─────────────
  const addRun = runCodebuddy({
    bin: args.bin,
    args: ['mcp', 'add-json', '-s', 'user', SERVER_NAME, JSON.stringify({ type: 'stdio', command: declaration.argv[0], args: declaration.argv.slice(1), env: declaration.env ?? {} })],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1000,
    log: invocations,
  });
  const userScopeFile = path.join(iso.configDir, '.mcp.json');
  const userScopeReading = readMcpConfigFile(userScopeFile);
  const configWritten = addRun.status === 0 && (userScopeReading.servers ?? []).includes(SERVER_NAME);

  const directListRun = runCodebuddy({ bin: args.bin, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
  const directReading = parseMcpList(directListRun.stdout, directListRun.stderr);
  report.listRuns.push(listRunReading('nested-cwd-direct-quay', directListRun, directReading, iso.nestedCwd));
  const directEntry = findEntry(directReading, SERVER_NAME);

  report.checks.configScope = configWritten
    ? {
        state: 'passed',
        detail: `the CLI own writer put "${SERVER_NAME}" into ${userScopeFile} under CODEBUDDY_CONFIG_DIR=${iso.configDir} (not the user's ${realConfigDir})`,
        evidence: { exit: addRun.status, configPath: userScopeFile, servers: userScopeReading.servers, configSha256: fingerprintPaths([userScopeFile])[userScopeFile]?.sha256 ?? null },
      }
    : {
        state: 'failed',
        detail: `"mcp add-json -s user" exited ${addRun.status} and ${userScopeFile} carries ${userScopeReading.servers ? `${userScopeReading.servers.length} server(s)` : 'no readable server map'}`,
        evidence: { exit: addRun.status, stdout: truncate(addRun.stdout, 400), stderr: truncate(addRun.stderr, 400), path: userScopeFile },
      };

  report.checks.codebuddyClient = directEntry
    ? directEntry.status === 'connected'
      ? {
          state: 'passed',
          detail: 'the CLI own MCP client reported ✓ Connected for the declared Quay server, from a nested temp-workspace cwd',
          evidence: { listLine: directEntry.raw, cwd: iso.nestedCwd, exit: directListRun.status },
        }
      : {
          state: 'failed',
          detail: `the declared Quay server was listed but the client reported ${directEntry.status}`,
          evidence: { listLine: directEntry.raw, exit: directListRun.status },
        }
    : {
        state: 'failed',
        detail: `the declared Quay server was not listed at all (${directReading.noneConfigured ? 'the client reported no configured servers' : 'no line for it'})`,
        evidence: { listRaw: truncate(directReading.raw, 400) },
      };

  // ── the recording arm: client → proxy → the SAME server ──────────────────────────────────────
  const proxyLog = path.join(iso.root, 'proxy-quay.jsonl');
  const proxyPath = writeShim(iso.root, 'mcp-proxy.mjs', PROXY_SHIM);
  const proxiedEntry = {
    type: 'stdio',
    command: process.execPath,
    args: [proxyPath],
    env: {
      CODEBUDDY_PROXY_LOG: proxyLog,
      CODEBUDDY_PROXY_TARGET: JSON.stringify({ command: declaration.argv[0], args: declaration.argv.slice(1), env: declaration.env ?? {} }),
    },
  };
  const addProxied = runCodebuddy({
    bin: args.bin,
    args: ['mcp', 'add-json', '-s', 'user', PROXIED_SERVER_NAME, JSON.stringify(proxiedEntry)],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1000,
    log: invocations,
  });
  const proxiedListRun = runCodebuddy({ bin: args.bin, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
  const proxiedReading = parseMcpList(proxiedListRun.stdout, proxiedListRun.stderr);
  report.listRuns.push(listRunReading('nested-cwd-proxied-quay', proxiedListRun, proxiedReading, iso.nestedCwd));
  const proxiedEntryLine = findEntry(proxiedReading, PROXIED_SERVER_NAME);
  const proxyEvents = readJsonl(proxyLog);
  const judgment = judgeProxyLog(proxyEvents.events);
  report.quayPositiveControl = judgment;

  const spawnCwdMeasured = judgment.proxySpawn.cwd;
  report.checks.spawnCwd = spawnCwdMeasured
    ? spawnCwdMeasured === iso.nestedCwd
      ? {
          state: 'passed',
          detail: `the server process was spawned with cwd=${spawnCwdMeasured} (the nested cwd the CLI was launched from)`,
          evidence: { measuredSpawnCwd: spawnCwdMeasured, expectedCwd: iso.nestedCwd, proxyTarget: judgment.proxySpawn.target },
        }
      : {
          state: 'failed',
          detail: `the server process was spawned with cwd=${spawnCwdMeasured}, not the session cwd ${iso.nestedCwd} — argv absolutization assumptions may not hold`,
          evidence: { measuredSpawnCwd: spawnCwdMeasured, expectedCwd: iso.nestedCwd },
        }
    : {
        state: 'not-evaluated',
        detail: `the proxy recorded no spawn event (log missing=${proxyEvents.missing}, events=${judgment.eventsSeen}) — the spawn cwd was not measured`,
        evidence: { proxyLog, addExit: addProxied.status, listExit: proxiedListRun.status, listLine: proxiedEntryLine?.raw ?? null },
      };

  report.checks.initialize = judgment.initializeRequest.seen && judgment.initializeResponse.ok
    ? {
        state: 'passed',
        detail: `the client completed initialize with the Quay MCP server; the server answered protocolVersion ${judgment.initializeResponse.protocolVersion ?? '?'}`,
        evidence: {
          clientRequest: judgment.initializeRequest,
          serverResponse: judgment.initializeResponse,
          note: 'both lines were read out of the transparent proxy log — the request is the CLIENT own, the result is the SERVER own',
        },
      }
    : {
        state: 'failed',
        detail: judgment.initializeRequest.seen
          ? `the client sent initialize but the server response was not a success (${JSON.stringify(judgment.initializeResponse.error)})`
          : 'the client never sent initialize through the proxy',
        evidence: { judgment, proxyLogMissing: proxyEvents.missing },
      };

  const taskTools = judgment.toolsResponse.names.filter((n) => TASK_MANAGEMENT_TOOLS.includes(n));
  report.checks.tools = judgment.toolsRequest.seen && judgment.toolsResponse.ok
    ? {
        state: 'passed',
        detail: `the client discovered ${judgment.toolsResponse.count} tool(s), including ${taskTools.length} of the ${TASK_MANAGEMENT_TOOLS.length} task-management tools checked`,
        evidence: {
          count: judgment.toolsResponse.count,
          names: judgment.toolsResponse.names,
          taskManagementToolsPresent: taskTools,
          taskManagementToolsMissing: TASK_MANAGEMENT_TOOLS.filter((t) => !judgment.toolsResponse.names.includes(t)),
          source: 'the client own tools/list response, relayed by the proxy',
        },
      }
    : {
        state: 'failed',
        detail: judgment.toolsRequest.seen
          ? `the client requested tools/list but no usable tool list came back (${JSON.stringify(judgment.toolsResponse.error)})`
          : 'the client never requested tools/list through the proxy',
        evidence: { judgment },
      };

  // ── negative controls, judged by the SAME functions ──────────────────────────────────────────
  const failInitShim = writeShim(iso.root, 'fail-init-shim.mjs', RECORDING_SHIM);
  const failInitTarget = { command: process.execPath, args: [failInitShim], env: { CODEBUDDY_PROBE_MODE: 'fail-init', CODEBUDDY_PROBE_MARKER: path.join(iso.root, 'fail-init-events.jsonl') } };
  const failInitLog = path.join(iso.root, 'proxy-fail-init.jsonl');
  runCodebuddy({
    bin: args.bin,
    args: [
      'mcp',
      'add-json',
      '-s',
      'user',
      FAIL_INIT_SERVER_NAME,
      JSON.stringify({ type: 'stdio', command: process.execPath, args: [proxyPath], env: { CODEBUDDY_PROXY_LOG: failInitLog, CODEBUDDY_PROXY_TARGET: JSON.stringify(failInitTarget) } }),
    ],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1000,
    log: invocations,
  });

  const toolsErrorShim = writeShim(iso.root, 'tools-error-shim.mjs', RECORDING_SHIM);
  const toolsErrorTarget = { command: process.execPath, args: [toolsErrorShim], env: { CODEBUDDY_PROBE_MODE: 'tools-error', CODEBUDDY_PROBE_MARKER: path.join(iso.root, 'tools-error-events.jsonl') } };
  const toolsErrorLog = path.join(iso.root, 'proxy-tools-error.jsonl');
  runCodebuddy({
    bin: args.bin,
    args: [
      'mcp',
      'add-json',
      '-s',
      'user',
      TOOLS_ERROR_SERVER_NAME,
      JSON.stringify({ type: 'stdio', command: process.execPath, args: [proxyPath], env: { CODEBUDDY_PROXY_LOG: toolsErrorLog, CODEBUDDY_PROXY_TARGET: JSON.stringify(toolsErrorTarget) } }),
    ],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1000,
    log: invocations,
  });

  const controlListRun = runCodebuddy({ bin: args.bin, args: ['mcp', 'list'], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1000, log: invocations });
  const controlReading = parseMcpList(controlListRun.stdout, controlListRun.stderr);
  report.listRuns.push(listRunReading('nested-cwd-negative-controls', controlListRun, controlReading, iso.nestedCwd));
  const failInitEntry = findEntry(controlReading, FAIL_INIT_SERVER_NAME);
  const toolsErrorEntry = findEntry(controlReading, TOOLS_ERROR_SERVER_NAME);
  const failInitJudgment = judgeProxyLog(readJsonl(failInitLog).events);
  const toolsErrorJudgment = judgeProxyLog(readJsonl(toolsErrorLog).events);

  report.arms.failInit =
    failInitEntry?.status === 'connected'
      ? {
          state: 'failed',
          detail: 'a server that refuses initialize was reported ✓ Connected — a ✓ carries no information',
          failureDetected: false,
          diagnosticNamed: false,
          evidence: { listLine: failInitEntry.raw, judgment: failInitJudgment },
        }
      : failInitEntry?.status === 'failed-to-connect'
        ? {
            state: 'passed',
            detail: `a server that refuses initialize is reported ${failInitEntry.status}, distinct from the healthy target`,
            failureDetected: true,
            diagnosticNamed: false,
            evidence: { listLine: failInitEntry.raw, judgment: failInitJudgment },
          }
        : {
            state: 'not-evaluated',
            detail: `the initialize-refusal control produced no status (listed=${failInitEntry !== null}, proxy events=${failInitJudgment.eventsSeen})`,
            failureDetected: null,
            diagnosticNamed: null,
            evidence: { listRaw: truncate(controlReading.raw, 300) },
          };

  // The CLI's own ✓ does NOT cover the tools step: measured 2026-12-10, `mcp list` reports
  // ✓ Connected for a server whose `tools/list` fails. So this control is judged by the SAME proxy
  // judge that reads the healthy target's tool count — that is the instrument the probe relies on
  // for its `tools` check, and it must flag the broken tools step even when the CLI's ✓ does not.
  const toolsStepBroken = toolsErrorJudgment.initializeResponse.ok
    && toolsErrorJudgment.toolsRequest.seen
    && (!toolsErrorJudgment.toolsResponse.seen || !toolsErrorJudgment.toolsResponse.ok);
  report.arms.toolsError =
    toolsStepBroken
      ? {
          state: 'passed',
          detail:
            `the proxy judge reads initialize OK and tools/list FAILED for this control, so the probe's tools gate rejects it` +
            (toolsErrorEntry?.status === 'connected'
              ? ` — while the CLI own health check still printed ✓ Connected (${toolsErrorEntry.raw}), which is why the tool COUNT is read from the tools/list response, not from the ✓`
              : ''),
          failureDetected: true,
          diagnosticNamed: false,
          evidence: { listLine: toolsErrorEntry?.raw ?? null, cliHealthCheckCoveredToolsStep: toolsErrorEntry?.status !== 'connected', judgment: toolsErrorJudgment },
        }
      : toolsErrorJudgment.toolsResponse.ok
        ? {
            state: 'failed',
            detail: 'the tools-error control returned a usable tool list — it did not reproduce a failure, so it proves nothing',
            failureDetected: false,
            diagnosticNamed: false,
            evidence: { listLine: toolsErrorEntry?.raw ?? null, judgment: toolsErrorJudgment },
          }
        : {
            state: 'not-evaluated',
            detail: `the tools-error control produced no reading (proxy events=${toolsErrorJudgment.eventsSeen}, initialize ok=${toolsErrorJudgment.initializeResponse.ok})`,
            failureDetected: null,
            diagnosticNamed: null,
            evidence: { listLine: toolsErrorEntry?.raw ?? null, judgment: toolsErrorJudgment },
          };

  report.checks.negativeControls =
    report.arms.failInit.state === 'passed' && report.arms.toolsError.state === 'passed'
      ? {
          state: 'passed',
          detail: 'both broken controls (initialize refused, tools/list failed) are distinguished by the same judge that passed the healthy target',
          evidence: { failInit: report.arms.failInit.evidence, toolsError: report.arms.toolsError.evidence },
        }
      : report.arms.failInit.state === 'failed' || report.arms.toolsError.state === 'failed'
        ? {
            state: 'failed',
            detail: 'a broken control was reported healthy — the healthy arm\'s ✓ cannot be trusted',
            evidence: { failInit: report.arms.failInit.detail, toolsError: report.arms.toolsError.detail },
          }
        : {
            state: 'not-evaluated',
            detail: 'at least one control produced no reading',
            evidence: { failInit: report.arms.failInit.detail, toolsError: report.arms.toolsError.detail },
          };

  observations.push(
    `Quay MCP positive control: ${judgment.toolsResponse.count} tool(s) discovered by the client; initialize protocolVersion ${judgment.initializeResponse.protocolVersion ?? '?'}; serverInfo ${JSON.stringify(judgment.initializeResponse.serverInfo)}`,
  );
  if (proxiedEntryLine) observations.push(`the CLI reported the proxied Quay server as: ${proxiedEntryLine.raw}`);
  if (report.arms.toolsError.failureDetected === true && toolsErrorEntry?.status === 'connected') {
    observations.push('measured: `mcp list` prints ✓ Connected even when tools/list fails — a ✓ is NOT evidence of tool discovery; the count comes from the tools/list response relayed by the proxy');
  }
  if (report.isolated.workspaceConfigFoundFromNestedCwd) {
    observations.push('the spawned server cwd chain carries a `.quay/config.yml` (copied into the temp workspace), so the workspace-config lookup is exercised from a nested cwd');
  }

  finalise(report, realHome, realConfigPaths, before);
  return report;
}

function finalise(report: McpPathReport, realHome: string, realConfigPaths: string[], before: Record<string, FileFingerprint>): void {
  const after = fingerprintPaths(realConfigPaths);
  report.isolationProof = { configPaths: realConfigPaths, before, after, differences: diffFingerprints(before, after) };
  report.checks.userConfigUntouched =
    report.isolationProof.differences.length === 0
      ? {
          state: 'passed',
          detail: `${realConfigPaths.length} real config paths are byte-identical before/after (sha256 + size + mtime)`,
          evidence: { paths: realConfigPaths, homeDir: realHome },
        }
      : {
          state: 'failed',
          detail: `the real config changed during the run: ${report.isolationProof.differences.join('; ')}`,
          evidence: { differences: report.isolationProof.differences },
        };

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
      ? { state: 'not-evaluated', detail: 'no CLI invocation was made, so nothing about model calls can be measured' }
      : modelCapable.length === 0 && allRedirected
        ? {
            state: 'passed',
            detail: `${invocations.length} CLI invocations, 0 model-capable argv, every one redirected and pointed at a discard model endpoint`,
            evidence: { argv: invocations.map((r) => r.argv.join(' ')) },
          }
        : {
            state: 'failed',
            detail: `${modelCapable.length} model-capable invocation(s) and/or an invocation ran without the isolated env (allRedirected=${allRedirected})`,
            evidence: { modelCapable: modelCapable.map((r) => r.argv) },
          };

  const required: CheckResult[] = [
    report.checks.declaration,
    report.checks.configScope,
    report.checks.codebuddyClient,
    report.checks.spawnCwd,
    report.checks.initialize,
    report.checks.tools,
    report.checks.negativeControls,
    report.checks.userConfigUntouched,
    report.checks.noModelCalls,
  ];
  report.verdict = verdictFrom(required.map((c) => c.state));
  report.measured = invocations.length > 0 && required.every((c) => c.state !== 'not-evaluated');
  for (const c of required) {
    if (c.state === 'not-evaluated') report.notEvaluatedReasons.push(c.detail);
  }
  for (const [name, arm] of Object.entries(report.arms)) {
    if (arm.state === 'not-evaluated') report.notEvaluatedReasons.push(`${name}: ${arm.detail}`);
  }
  for (const [name, dim] of Object.entries(report.dimensions)) {
    if (dim.state === 'not-evaluated') report.notEvaluatedReasons.push(`${name}: ${dim.reason}`);
  }
  if (report.verdict === 'not-evaluated' && report.notEvaluatedReasons.length === 0) {
    report.notEvaluatedReasons.push('one or more checks could not be evaluated');
  }
}

// ── the composed Phase 0 evidence file ──────────────────────────────────────────────────────────

export interface Phase0Evidence {
  probe: 'codebuddy-phase0-measurement';
  generatedAt: string;
  purpose: string;
  commands: string[];
  environment: { node: string; platform: string; arch: string; workspace: string; codebuddyBin: string };
  codebuddy: { found: boolean; version: string | null; path: string | null };
  currentUserConfig: CurrentUserConfigReading;
  isolatedScope: McpPathReport['isolated'];
  quayMcpDeclaration: Declaration;
  compatibility: CompatReport;
  mcpPath: McpPathReport;
  quayPositiveControl: ProxyJudgment;
  negativeControls: McpPathReport['arms'];
  dimensionsNotAttempted: McpPathReport['dimensions'];
  isolationProof: { compatibility: CompatReport['isolationProof']; mcpPath: McpPathReport['isolationProof'] };
  modelServiceProof: { compatibility: CompatReport['modelServiceProof']; mcpPath: McpPathReport['modelServiceProof'] };
  verdicts: { compatibility: Verdict; mcpPath: Verdict };
  notEvaluated: Array<{ dimension: string; reason: string }>;
  assertMeasured: { ok: boolean; reason: string };
}

function buildEvidence(args: ProbeInnerArgs, compat: CompatReport, mcpPath: McpPathReport): Phase0Evidence {
  const notEvaluated: Array<{ dimension: string; reason: string }> = [];
  for (const [name, check] of Object.entries(compat.checks)) {
    if (check.state === 'not-evaluated') notEvaluated.push({ dimension: `compatibility.${name}`, reason: check.detail });
  }
  for (const [name, arm] of Object.entries(compat.arms)) {
    if (arm.state === 'not-evaluated') notEvaluated.push({ dimension: `compatibility.arm.${name}`, reason: arm.detail });
  }
  for (const [name, check] of Object.entries(mcpPath.checks)) {
    if (check.state === 'not-evaluated') notEvaluated.push({ dimension: `mcpPath.${name}`, reason: check.detail });
  }
  for (const [name, arm] of Object.entries(mcpPath.arms)) {
    if (arm.state === 'not-evaluated') notEvaluated.push({ dimension: `mcpPath.arm.${name}`, reason: arm.detail });
  }
  for (const [name, dim] of Object.entries(mcpPath.dimensions)) {
    if (dim.state === 'not-evaluated') notEvaluated.push({ dimension: `mcpPath.dimension.${name}`, reason: dim.reason });
  }
  const ok = compat.measured && compat.verdict === 'passed' && mcpPath.measured && mcpPath.verdict === 'passed';
  const reason = ok
    ? 'both probes took complete, passing measurements; the not-evaluated list below is the set of dimensions Phase 0 deliberately did not attempt, each with its reason'
    : `not a complete passing measurement: compatibility=${compat.verdict} (measured=${compat.measured}), mcpPath=${mcpPath.verdict} (measured=${mcpPath.measured})`;
  return {
    probe: 'codebuddy-phase0-measurement',
    generatedAt: new Date().toISOString(),
    purpose:
      'Phase 0 measurement for the CodeBuddy MCP-only Quay task-management host (goal AC-954). Written by the probe itself from real spawned-CLI readings in an isolated config/home; nothing here is hand-edited. Absolute paths are the ones of the run that produced this record (a task worktree) and are kept as evidence of THAT run — they are not installation instructions.',
    commands: [
      `${process.execPath} --experimental-strip-types plugin/scripts/codebuddy-compat-probe.ts --json --assert-measured`,
      args.command.line,
    ],
    environment: { node: process.version, platform: process.platform, arch: process.arch, workspace: args.workspace, codebuddyBin: args.bin },
    codebuddy: { found: mcpPath.codebuddy.found, version: mcpPath.codebuddy.version, path: mcpPath.codebuddy.path },
    currentUserConfig: mcpPath.currentUserConfig,
    isolatedScope: mcpPath.isolated,
    quayMcpDeclaration: mcpPath.declaration,
    compatibility: compat,
    mcpPath,
    quayPositiveControl: mcpPath.quayPositiveControl,
    negativeControls: mcpPath.arms,
    dimensionsNotAttempted: mcpPath.dimensions,
    isolationProof: { compatibility: compat.isolationProof, mcpPath: mcpPath.isolationProof },
    modelServiceProof: { compatibility: compat.modelServiceProof, mcpPath: mcpPath.modelServiceProof },
    verdicts: { compatibility: compat.verdict, mcpPath: mcpPath.verdict },
    notEvaluated,
    assertMeasured: { ok, reason },
  };
}

function printHuman(r: McpPathReport): void {
  const out = (s: string) => process.stdout.write(`${s}\n`);
  out(`=== ${PROBE} (codebuddy ${r.codebuddy.version ?? 'not found'}) ===`);
  out(`workspace: ${r.workspace}`);
  out(`declaration: ${r.declaration.source ?? 'NONE'} (provider ${r.declaration.provider ?? '?'})`);
  out(`  argv: ${(r.declaration.argv ?? []).join(' ') || 'unresolvable'}`);
  out(`  env:  ${Object.entries(r.declaration.env ?? {}).map(([k, v]) => `${k}=${v}`).join(' ') || '(none)'}`);
  out(`nested cwd: ${r.nestedCwd || '(not created)'}`);
  for (const [name, c] of Object.entries(r.checks)) out(`${c.state === 'passed' ? 'PASS' : c.state === 'failed' ? 'FAIL' : 'SKIP'} ${name}: ${c.detail}`);
  for (const [name, a] of Object.entries(r.arms)) out(`${a.state === 'passed' ? 'CTRL-PASS' : a.state === 'failed' ? 'CTRL-FAIL' : 'CTRL-SKIP'} ${name}: ${a.detail}`);
  out(`positive control: initialize=${r.quayPositiveControl.initializeResponse.ok} tools=${r.quayPositiveControl.toolsResponse.count} spawnCwd=${r.quayPositiveControl.proxySpawn.cwd ?? '?'}`);
  out(`invocations: ${r.modelServiceProof.invocationCount} (model-capable: ${r.modelServiceProof.modelCapableInvocations})`);
  for (const o of r.observations) out(`note: ${o}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} (measured=${r.measured}) ===`);
}

export function main(): number {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const script = path.relative(process.cwd(), process.argv[1] ?? 'codebuddy-mcp-path-probe.ts');
  const command = {
    node: process.argv[0],
    script,
    args: argv,
    line: `${process.execPath} --experimental-strip-types ${script} ${argv.join(' ')}`.trim(),
  };
  const inner: ProbeInnerArgs = { ...args, command };
  const report = probe(inner);

  let evidenceWrite: { path: string; ok: boolean; error: string | null } | null = null;
  if (args.evidence) {
    const compat = compatProbe({
      bin: args.bin,
      timeoutSec: args.timeoutSec,
      live: args.live,
      keepIsolated: args.keepIsolated,
      command: {
        node: process.argv[0],
        script: path.relative(process.cwd(), path.join(path.dirname(fileURLToPath(import.meta.url)), 'codebuddy-compat-probe.ts')),
        args: ['--json', '--assert-measured'],
        line: `${process.execPath} --experimental-strip-types ${path.relative(process.cwd(), path.join(path.dirname(fileURLToPath(import.meta.url)), 'codebuddy-compat-probe.ts'))} --json --assert-measured`,
      },
    });
    const evidence = buildEvidence(inner, compat, report);
    try {
      fs.mkdirSync(path.dirname(args.evidence), { recursive: true });
      const tmp = `${args.evidence}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, `${JSON.stringify(evidence, null, 2)}\n`);
      fs.renameSync(tmp, args.evidence);
      evidenceWrite = { path: args.evidence, ok: true, error: null };
    } catch (err) {
      evidenceWrite = { path: args.evidence, ok: false, error: String((err as Error).message) };
      process.stderr.write(`${PROBE}: could not write evidence to ${args.evidence}: ${evidenceWrite.error}\n`);
    }
    report.observations.push(`evidence written to ${args.evidence} (composed with an in-process compatibility run)`);
    report.observations.push(`evidence assertMeasured: ${evidence.assertMeasured.ok ? 'ok' : 'NOT ok'} — ${evidence.assertMeasured.reason}`);
  }

  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else printHuman(report);
  const defaultExit = report.verdict === 'passed' ? 0 : report.verdict === 'failed' ? 1 : 3;
  if (args.assertMeasured && !(report.measured && report.verdict === 'passed')) return 1;
  if (evidenceWrite && !evidenceWrite.ok) return 1;
  return defaultExit;
}

if (isDirectEntrySafe(PROBE)) process.exit(main());
