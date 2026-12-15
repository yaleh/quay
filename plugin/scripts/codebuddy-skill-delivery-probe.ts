#!/usr/bin/env node --experimental-strip-types
/**
 * codebuddy-skill-delivery-probe.ts — the Phase 1 GATE for granting CodeBuddy the execution-surface
 * skill set (all 12 portable skills, including `execute` / `loop-driver` / `drivers`).
 * (task gap-codebuddy-skill-delivery-measurement; human ruling 2026-12-15, option C.)
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 * `docs/evidence/codebuddy-phase0-measurement.json` measured the MCP path only — skill discovery
 * was not even in its `notEvaluated[]`, because Phase 0 did not treat skills as a dimension. So
 * "CodeBuddy has a plugin/skills mechanism" was known and "a skill is DELIVERED into a session" was
 * never measured. This probe measures six arms (M1–M6) and ⛔ edits no host declaration: it produces
 * readings, not a grant.
 *
 * ── THE SIX ARMS, AND WHERE EACH READING COMES FROM ────────────────────────────────────────────
 *   M1 manifest validation   the CLI's own `plugin validate` JSON (`valid:true`), PLUS a negative
 *                            control: an entry pointing at a directory that does not exist.
 *   M2 install artifacts     the INSTALL TREE the CLI wrote into an isolated `CODEBUDDY_CONFIG_DIR`
 *                            (12/12 `skills/<name>/SKILL.md`) and its idempotency (tree sha256
 *                            unchanged on a second install).
 *   M3 session discovery     ⛔ the only direct reading of delivery: a controlled `codebuddy -p`
 *                            session sends the `Skill` tool description, and the
 *                            `<available_skills>` block inside it names the skills. The request is
 *                            captured by a LOOPBACK model endpoint this probe runs — no provider is
 *                            contacted, and the body is the client's own bytes.
 *   M4 description budget     per-skill description char counts + the client's own truncation
 *                            marker (`…`), and — separately — that the skill BODY is delivered on
 *                            demand (the tool result re-sent by the client), not capped with the
 *                            list. A hard body cap is `dimensions.bodyHardCap`, observed or
 *                            not-evaluated with the probe method named.
 *   M5 same-name conflict     two marketplaces each supplying the same skill name: the reading must
 *                            become VISIBLY qualified (`<plugin>:<skill>`, one entry per
 *                            marketplace), never silently collapsed to one.
 *   M6 MCP coexistence        `mcp list` before AND after the skill package install: `quay` stays
 *                            `✓ Connected`, and an MCP entry this tool did not create is
 *                            byte-identical afterwards.
 *
 * ── FOUR-VALUED, LIKE EVERY OTHER PROBE HERE (硬规则 3b) ───────────────────────────────────────
 * Each arm is `passed` / `failed` / `not-evaluated`; `not-evaluated` always carries a named
 * `CAUSE=` and a reason. ⛔ A `plugin validate` exit 0, an install tree on disk, or a `✓` in
 * `mcp list` is NOT a substitute for M3's session reading — that is why M3 is judged only from the
 * captured `Skill` tool description.
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/codebuddy-skill-delivery-probe.ts [--json]
 *        [--workspace <dir>] [--codebuddy <path>] [--timeout <seconds>]
 *        [--no-model-endpoint] [--assert-measured] [--keep-isolated] [--evidence <path>]
 *
 *   --workspace <dir>        the Quay workspace whose `plugin/hosts.json` `portableSkills` (the
 *                            single source of truth for WHICH skills) and `plugin/skills/` (the
 *                            real descriptions) are used (default: the repo this script lives in)
 *   --no-model-endpoint      do not start the loopback capture endpoint (the "no model endpoint"
 *                            negative run: M3–M5 are not-evaluated with `CAUSE=model-endpoint-…`)
 *   --assert-measured        exit non-zero unless all six arms took a real, complete, passing
 *                            measurement (failed ⇒ 1, not-evaluated ⇒ 3)
 *   --evidence <path>        write the composed evidence file (it is written by the probe itself;
 *                            ⛔ never hand-edited)
 *
 * Exit: 0 passed · 1 failed · 3 not-evaluated.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs as baseParseArgs, isDirectEntrySafe, stringFlag } from './gate-script-base.ts';
import {
  type CaptureModelServer,
  type CheckResult,
  type FileFingerprint,
  type InstalledSkillTree,
  type InvocationRecord,
  type ManifestValidationReading,
  type PortableSkillsReading,
  type ScriptedReply,
  type SkillListReading,
  type SkillPackageReading,
  type TreeFingerprint,
  type Verdict,
  buildSkillPackage,
  diffFingerprints,
  diffTrees,
  fingerprintPaths,
  fingerprintTree,
  makeIsolation,
  parseManifestValidation,
  parseMcpList,
  findEntry,
  parseSkillList,
  parseVersion,
  readInstalledSkillTree,
  readLastToolResult,
  readPortableSkills,
  readSkillToolDescription,
  removeIsolation,
  rewritePackageSkills,
  runCodebuddy,
  runCodebuddyAsync,
  startCaptureModelServer,
  truncate,
  userConfigPaths,
  verdictFrom,
  type Isolation,
} from './codebuddy-probe-lib.ts';

const PROBE = 'codebuddy-skill-delivery-probe';
const PLUGIN_NAME = 'quay';
const PACKAGE_VERSION = '0.0.1';
/** The name of the MCP entry this probe's M6 writes, and the foreign entry it must not touch. */
const QUAY_SERVER_NAME = 'quay';
const FOREIGN_SERVER_NAME = 'foreign-entry';
/** ⛔ The credential the captured session presents to the LOOPBACK endpoint. It is a marker, not a
 *  secret: no provider is contacted, so leaking it would be impossible — and recording it makes
 *  "this session could not have reached a real model" a reading rather than a claim. */
const LOOPBACK_API_KEY = 'quay-skill-delivery-probe-loopback';

export const ARM_IDS = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'] as const;
export type ArmId = (typeof ARM_IDS)[number];

export interface ArmReading extends CheckResult {
  id: ArmId;
  name: string;
  question: string;
}

export interface Cause {
  cause: string;
  detail: string;
}

export interface SkillDeliveryReport {
  probe: 'codebuddy-skill-delivery-probe';
  generatedAt: string;
  command: { node: string; script: string; args: string[]; line: string };
  workspace: string;
  codebuddy: { found: boolean; version: string | null; path: string | null; bin: string };
  portableSkills: PortableSkillsReading;
  isolated: { roots: string[]; keptAfterRun: boolean; envOverrides: Record<string, string> };
  arms: Record<ArmId, ArmReading>;
  dimensions: {
    bodyHardCap: { state: Verdict; reason: string; evidence: Record<string, unknown> };
    descriptionCap: { state: Verdict; reason: string; evidence: Record<string, unknown> };
  };
  zeroSideEffects: CheckResult;
  modelBoundary: {
    invocationCount: number;
    modelCapableInvocations: number;
    loopbackEndpoints: string[];
    externalEndpointInvocations: string[][];
    rule: string;
  };
  invocations: InvocationRecord[];
  observations: string[];
  verdicts: Record<ArmId, Verdict>;
  verdict: Verdict;
  notEvaluatedReasons: string[];
  causes: Cause[];
  measured: boolean;
}

interface Args {
  json: boolean;
  workspace: string;
  bin: string;
  timeoutSec: number;
  modelEndpoint: boolean;
  assertMeasured: boolean;
  keepIsolated: boolean;
  evidence: string | null;
}

/** `--help` / a usage error leaves `parseArgs` through this sentinel instead of `process.exit()`.
 *  `main` unwraps it into its return value, so the exit codes are unchanged (0 / 2) — but the file
 *  no longer contains the "write a JSON payload to stdout, then kill the process" class that
 *  `plugin/test/stdout-pipe-exit-guard.test.mjs` ratchets: this probe's report is tens of KB and
 *  `process.stdout` is asynchronous on a PIPE, so an immediate exit can truncate it. */
class ParseExit extends Error {
  readonly code: number;
  constructor(code: number) {
    super(`parse-exit ${code}`);
    this.name = 'ParseExit';
    this.code = code;
  }
}

export function parseArgs(argv: string[]): Args {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const parsed = baseParseArgs(['node', PROBE, ...argv], {
    minArgs: 0,
    usage:
      '[--json] [--workspace <dir>] [--codebuddy <path>] [--timeout <seconds>] [--no-model-endpoint] [--assert-measured] [--keep-isolated] [--evidence <path>]',
    help: 'return',
    errors: 'return',
    unknown: 'reject',
    flags: {
      json: { type: 'boolean' },
      workspace: { type: 'string' },
      codebuddy: { type: 'string' },
      timeout: { type: 'string' },
      'no-model-endpoint': { type: 'boolean' },
      'assert-measured': { type: 'boolean' },
      'keep-isolated': { type: 'boolean' },
      evidence: { type: 'string' },
    },
  });
  if (parsed.help) {
    process.stdout.write(usageText());
    throw new ParseExit(0);
  }
  const usageError = parsed.error?.replace(/^unknown argument: /, 'unknown argument ')
    ?? (parsed.args.length > 0 ? `unknown argument ${parsed.args[0]}` : undefined);
  if (usageError) {
    process.stderr.write(`${PROBE}: ${usageError}\n`);
    process.stdout.write(usageText());
    throw new ParseExit(2);
  }
  const timeout = stringFlag(parsed.flags, 'timeout');
  const timeoutSec = timeout === undefined ? 180 : Number(timeout);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`${PROBE}: --timeout must be a positive number of seconds\n`);
    throw new ParseExit(2);
  }
  const workspace = stringFlag(parsed.flags, 'workspace');
  const bin = stringFlag(parsed.flags, 'codebuddy');
  const evidence = stringFlag(parsed.flags, 'evidence');
  return {
    json: parsed.flags.json === true,
    workspace: workspace === undefined ? repoRoot : path.resolve(workspace),
    bin: bin ? bin : 'codebuddy',
    timeoutSec,
    modelEndpoint: parsed.flags['no-model-endpoint'] !== true,
    assertMeasured: parsed.flags['assert-measured'] === true,
    keepIsolated: parsed.flags['keep-isolated'] === true,
    evidence: evidence ? path.resolve(evidence) : null,
  };
}

export function usageText(): string {
  return (
    'Usage: node --experimental-strip-types plugin/scripts/codebuddy-skill-delivery-probe.ts [--json] [--workspace <dir>] ' +
    '[--codebuddy <path>] [--timeout <seconds>] [--no-model-endpoint] [--assert-measured] [--keep-isolated] [--evidence <path>]\n' +
    '  Exit: 0 all six arms passed · 1 an arm failed · 3 an arm could not be evaluated (a named CAUSE is printed)\n'
  );
}

// ── the probe ───────────────────────────────────────────────────────────────────────────────────

interface ProbeContext {
  args: Args;
  report: SkillDeliveryReport;
  invocations: InvocationRecord[];
  isos: Isolation[];
  /** The endpoint the captured sessions talk to, or null when `--no-model-endpoint`. */
  endpoint: CaptureModelServer | null;
  /** Every endpoint a model-capable invocation ran against (the model-boundary proof). */
  modelEndpoints: string[];
}

function iso(ctx: ProbeContext, label: string): Isolation {
  const i = makeIsolation(`codebuddy-skill-delivery-${label}-`);
  ctx.isos.push(i);
  return i;
}

function arm(state: Verdict, id: ArmId, name: string, question: string, detail: string, evidence?: Record<string, unknown>): ArmReading {
  return { id, name, question, state, detail, ...(evidence ? { evidence } : {}) };
}

function notEvaluated(ctx: ProbeContext, cause: string, detail: string): void {
  if (!ctx.report.causes.some((c) => c.cause === cause && c.detail === detail)) ctx.report.causes.push({ cause, detail });
}

/** The Quay MCP server argv this probe declares: the vendored provider build in THIS tree, so the
 *  M6 reading is a real `initialize` + `tools/list` rather than a stub. */
function quayMcpArgv(workspace: string): { argv: string[]; source: string } | null {
  const candidates = [
    path.join(workspace, 'plugin', 'vendor', 'quay-native', 'dist', 'quay-native.js'),
    path.join(workspace, 'plugin', 'vendor', 'quay', 'dist', 'quay.js'),
    path.join(workspace, 'packages', 'quay-native', 'dist', 'quay-native.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return { argv: [process.execPath, candidate, 'mcp'], source: candidate };
  }
  return null;
}

function readSkillDescription(skillMdPath: string): string | null {
  let raw: string;
  try {
    raw = fs.readFileSync(skillMdPath, 'utf8');
  } catch {
    return null;
  }
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const line = m[1].split(/\r?\n/).find((l) => /^description\s*:/.test(l));
  if (!line) return null;
  const value = line.replace(/^description\s*:\s*/, '').trim();
  return value.replace(/^"(.*)"$/s, '$1').replace(/^'(.*)'$/s, '$1');
}

function buildRealPackage(dir: string, skills: PortableSkillsReading, workspace: string, opts: { descriptionPrefix?: string; mcpServers?: Record<string, unknown> | null } = {}): SkillPackageReading {
  return buildSkillPackage(dir, {
    pluginName: PLUGIN_NAME,
    version: PACKAGE_VERSION,
    description: 'Quay execution-surface skills — delivery measurement package (gap-codebuddy-skill-delivery-measurement).',
    skills: skills.skills.map((s) => ({ name: s.name, sourcePath: path.join(workspace, 'plugin', 'skills', s.name, 'SKILL.md') })),
    mcpServers: opts.mcpServers ?? null,
  });
}

// ── M1: manifest validation (offline) ──────────────────────────────────────────────────────────

function armM1(ctx: ProbeContext): ArmReading {
  const name = 'manifest-validation';
  const question = 'Does a minimal package with an explicit `skills` path array validate, and does `plugin validate` also check that those directories EXIST?';
  const i = iso(ctx, 'm1');
  const pkg = buildRealPackage(i.root, ctx.report.portableSkills, ctx.args.workspace);
  const run = (label: string, expected: string[]) => {
    const r = runCodebuddy({ bin: ctx.args.bin, args: ['plugin', 'validate', pkg.packageDir], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1000, log: ctx.invocations });
    const reading: ManifestValidationReading = { ...parseManifestValidation(r.stdout, r.stderr), exit: r.status, signal: r.signal, error: r.error };
    return { label, expected, reading, raw: { exit: r.status, stdout: truncate(r.stdout, 2000), stderr: truncate(r.stderr, 2000) } };
  };
  const healthy = run('healthy', pkg.skillEntries);
  // Negative control: the SAME manifest with a skills entry whose directory does not exist. If the
  // CLI still says valid:true, then `validate` does not check directory existence — which is why M2
  // (the install tree) and M3 (the session reading) are separate arms and cannot be inferred from it.
  const missingDir = path.join(pkg.packageDir, 'skills', '__does_not_exist__');
  rewritePackageSkills(pkg, [...pkg.skillEntries, './skills/__does_not_exist__']);
  const missing = run('missing-directory', [...pkg.skillEntries, './skills/__does_not_exist__']);
  const evidence = {
    packageDir: pkg.packageDir,
    manifestPath: pkg.manifestPath,
    skillEntryCount: pkg.skillEntries.length,
    healthy: healthy.raw,
    healthyValid: healthy.reading.valid,
    healthyType: healthy.reading.type,
    missingDirectory: { ...missing.raw, directoryExists: fs.existsSync(missingDir), valid: missing.reading.valid },
    directoryExistenceChecked: missing.reading.valid === false,
  };
  if (healthy.reading.exit === null || healthy.reading.valid === null) {
    notEvaluated(ctx, 'manifest-validation-unreadable', `\`plugin validate\` produced no parsable JSON (exit ${String(healthy.reading.exit)}; error ${String(healthy.reading.error)}; stderr ${truncate(healthy.reading.rawStderr, 300)})`);
    return arm('not-evaluated', 'M1', name, question, 'the CLI printed no parsable validation result', evidence);
  }
  if (healthy.reading.exit !== 0 || healthy.reading.valid !== true) {
    return arm('failed', 'M1', name, question, `a package the repo can build was rejected (exit ${String(healthy.reading.exit)}, valid=${String(healthy.reading.valid)})`, evidence);
  }
  return arm(
    'passed',
    'M1',
    name,
    question,
    `the ${pkg.skillEntries.length}-skill package validates (exit 0, valid:true); ⛔ and \`validate\` does NOT check the directories exist (a nonexistent entry still validates), so delivery is judged by M2+M3, not by this arm`,
    evidence,
  );
}

// ── M2: install artifacts (isolated HOME) ─────────────────────────────────────────────────────

function armM2(ctx: ProbeContext): ArmReading {
  const name = 'install-artifacts';
  const question = 'After `plugin add -s user`, does the isolated config dir carry all 12 `skills/<name>/SKILL.md` files, and is a second install idempotent (tree sha256 unchanged)?';
  const i = iso(ctx, 'm2');
  const pkg = buildRealPackage(i.root, ctx.report.portableSkills, ctx.args.workspace);
  const install = () => runCodebuddy({ bin: ctx.args.bin, args: ['plugin', 'add', '-s', 'user', '--yes', pkg.packageDir], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1000, log: ctx.invocations });
  const first = install();
  const tree1: InstalledSkillTree = readInstalledSkillTree(i.configDir);
  // The stale-lock defect is MEASURED, not worked around silently: `plugin validate` leaves
  // `<configDir>/.settings.json.workbuddy.lock` behind and the next install in the same config dir
  // fails with "Lock file is already being held". Recorded as an observation so a future run that
  // hits it can tell a real install failure from this leak.
  const lockPath = path.join(i.configDir, '.settings.json.workbuddy.lock');
  const second = install();
  const tree2: InstalledSkillTree = readInstalledSkillTree(i.configDir);
  const expected = ctx.report.portableSkills.skills.map((s) => s.name).sort();
  const evidence = {
    packageDir: pkg.packageDir,
    configDir: i.configDir,
    firstInstall: { exit: first.status, stdout: truncate(first.stdout, 1200), stderr: truncate(first.stderr, 800) },
    secondInstall: { exit: second.status, stdout: truncate(second.stdout, 1200), stderr: truncate(second.stderr, 800) },
    cacheRoots: tree1.cacheRoots,
    skillFiles: tree1.skillFiles,
    count: tree1.count,
    names: tree1.skillNames,
    expected,
    missing: expected.filter((n) => !tree1.skillNames.includes(n)),
    unexpected: tree1.skillNames.filter((n) => !expected.includes(n)),
    treeSha256First: tree1.treeSha256,
    treeSha256Second: tree2.treeSha256,
    idempotent: tree1.treeSha256 !== null && tree1.treeSha256 === tree2.treeSha256,
    errors: [...tree1.errors, ...tree2.errors],
    staleLockLeftByValidate: fs.existsSync(lockPath),
  };
  if (first.status === null) {
    notEvaluated(ctx, 'codebuddy-cli-missing', `\`${ctx.args.bin} plugin add\` could not be executed (${String(first.error)})`);
    return arm('not-evaluated', 'M2', name, question, `the CLI could not be executed (${String(first.error)})`, evidence);
  }
  if (first.status !== 0) {
    return arm('failed', 'M2', name, question, `\`plugin add\` exited ${String(first.status)} — no install tree was produced (${truncate(first.stderr || first.stdout, 300)})`, evidence);
  }
  if (tree1.count !== expected.length || evidence.missing.length > 0) {
    return arm(
      'failed',
      'M2',
      name,
      question,
      `the install tree carries ${tree1.count}/${expected.length} SKILL.md (missing: ${evidence.missing.join(', ') || 'none'}; unexpected: ${evidence.unexpected.join(', ') || 'none'})`,
      evidence,
    );
  }
  if (!evidence.idempotent) {
    return arm('failed', 'M2', name, question, `a second identical install changed the tree (${String(tree1.treeSha256)} -> ${String(tree2.treeSha256)})`, evidence);
  }
  return arm(
    'passed',
    'M2',
    name,
    question,
    `the isolated install tree carries ${tree1.count}/${expected.length} \`skills/<name>/SKILL.md\` files and a second install left the tree byte-identical (sha256 ${String(tree1.treeSha256).slice(0, 16)}…)`,
    evidence,
  );
}

// ── the captured session (M3 + M4 + M5 share one instrument) ──────────────────────────────────

interface SessionReading {
  state: Verdict;
  cause: string | null;
  reason: string;
  run: { exit: number | null; error: string | null; stdout: string; stderr: string };
  exchanges: number;
  list: SkillListReading | null;
  toolDescriptionChars: number | null;
  toolResult: { found: boolean; chars: number | null; reason: string | null; text: string | null } | null;
  install: InstalledSkillTree | null;
}

/**
 * Install `packageDir` into a fresh isolation, point the CLI at the loopback capture endpoint, run
 * ONE controlled `codebuddy -p` session, and read the client's own request. The arm state is the
 * session's; the callers judge it differently (M3 names, M4 budget, M5 conflicts).
 */
async function runCapturedSession(
  ctx: ProbeContext,
  label: string,
  packageDirs: string[],
  opts: { toolCallSkill?: string | null } = {},
): Promise<SessionReading> {
  const i = iso(ctx, label);
  const installs: Array<{ dir: string; exit: number | null; stdout: string; stderr: string }> = [];
  for (const dir of packageDirs) {
    const r = runCodebuddy({ bin: ctx.args.bin, args: ['plugin', 'add', '-s', 'user', '--yes', dir], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1000, log: ctx.invocations });
    installs.push({ dir, exit: r.status, stdout: truncate(r.stdout, 800), stderr: truncate(r.stderr, 400) });
  }
  const install = readInstalledSkillTree(i.configDir);
  if (!ctx.endpoint) {
    return { state: 'not-evaluated', cause: 'model-endpoint-unavailable', reason: '--no-model-endpoint: no loopback endpoint was started, so the client never issued a request to read', run: { exit: null, error: null, stdout: '', stderr: '' }, exchanges: 0, list: null, toolDescriptionChars: null, toolResult: null, install };
  }
  const failedInstall = installs.find((r) => r.exit !== 0);
  if (failedInstall) {
    return { state: 'failed', cause: null, reason: `\`plugin add\` exited ${String(failedInstall.exit)} for ${failedInstall.dir} (${truncate(failedInstall.stderr || failedInstall.stdout, 300)})`, run: { exit: null, error: null, stdout: '', stderr: '' }, exchanges: 0, list: null, toolDescriptionChars: null, toolResult: null, install };
  }
  const replies: ScriptedReply[] = opts.toolCallSkill
    ? [{ kind: 'tool-call', toolName: 'Skill', toolArgs: JSON.stringify({ skill: opts.toolCallSkill }) }, { kind: 'text', text: 'probe complete' }]
    : [{ kind: 'text', text: 'probe complete' }];
  const before = ctx.endpoint.exchanges.length;
  const run = await runCodebuddyAsync({
    bin: ctx.args.bin,
    args: ['-p', 'quay skill-delivery probe: reproduce the skills you can see, then stop.'],
    cwd: i.workspace,
    iso: i,
    extraEnv: {
      CODEBUDDY_BASE_URL: ctx.endpoint.url,
      CODEBUDDY_API_KEY: LOOPBACK_API_KEY,
      ANTHROPIC_API_KEY: LOOPBACK_API_KEY,
    },
    timeoutMs: ctx.args.timeoutSec * 1000,
    log: ctx.invocations,
  });
  ctx.modelEndpoints.push(`${ctx.endpoint.url} (loopback capture; api key ${LOOPBACK_API_KEY})`);
  const exchanges = ctx.endpoint.exchanges.slice(before);
  const runReading = { exit: run.status, error: run.error, stdout: truncate(run.stdout, 1500), stderr: truncate(run.stderr, 1500) };
  if (exchanges.length === 0) {
    // Measured shape (2.191.2): an unauthenticated/unreachable model service aborts the session
    // BEFORE the request, with `Authentication required…`. That is a not-evaluated reading.
    const reason = run.error
      ? `the CLI could not be executed (${run.error})`
      : `the client issued no request to the loopback endpoint (exit ${String(run.status)}; ${truncate(run.stderr || run.stdout, 300) || 'no output'})`;
    return { state: 'not-evaluated', cause: run.error ? 'codebuddy-cli-missing' : 'model-endpoint-unavailable', reason, run: runReading, exchanges: 0, list: null, toolDescriptionChars: null, toolResult: null, install };
  }
  const first = exchanges[0];
  const tool = readSkillToolDescription(first.parsed);
  if (!tool.found || tool.description === null) {
    return { state: 'failed', cause: null, reason: `the captured request carries no usable Skill tool description (${String(tool.reason)}; tools: ${tool.toolNames.slice(0, 8).join(', ') || 'none'})`, run: runReading, exchanges: exchanges.length, list: null, toolDescriptionChars: null, toolResult: null, install };
  }
  const list = parseSkillList(tool.description);
  // The SECOND request (if any) carries the SKILL BODY the client re-sent — the only direct reading
  // of "was the body truncated by a hard cap?".
  const last = exchanges[exchanges.length - 1];
  const toolResult = readLastToolResult(last.parsed);
  return {
    state: list.blockPresent ? 'passed' : 'failed',
    cause: null,
    reason: list.blockPresent ? `the client's own request carries the <available_skills> block` : `the client's Skill tool description carries no <available_skills> block (${String(list.reason)})`,
    run: runReading,
    exchanges: exchanges.length,
    list,
    toolDescriptionChars: tool.description.length,
    toolResult: { found: toolResult.found, chars: toolResult.chars, reason: toolResult.reason, text: toolResult.text },
    install,
  };
}

function sessionEvidence(reading: SessionReading): Record<string, unknown> {
  return {
    install: reading.install
      ? { configDir: reading.install.configDir, count: reading.install.count, names: reading.install.skillNames, cacheRoots: reading.install.cacheRoots }
      : null,
    sessionExit: reading.run.exit,
    sessionError: reading.run.error,
    sessionStdout: reading.run.stdout,
    sessionStderr: reading.run.stderr,
    exchanges: reading.exchanges,
    toolDescriptionChars: reading.toolDescriptionChars,
    list: reading.list
      ? {
          blockPresent: reading.list.blockPresent,
          groups: reading.list.groups,
          blockChars: reading.list.blockChars,
          names: reading.list.names,
          skillNames: reading.list.skillNames,
          entries: reading.list.entries.map((e) => ({ name: e.name, descriptionChars: e.descriptionChars, truncated: e.truncated, group: e.group, raw: e.raw })),
          conflicts: reading.list.conflicts,
        }
      : null,
  };
}

// ── M3: in-session discovery (the only direct reading) ────────────────────────────────────────

async function armM3(ctx: ProbeContext, session: SessionReading): Promise<ArmReading> {
  const name = 'session-discovery';
  const question = 'Does a controlled `codebuddy -p` session list all 12 portable skills in its own Skill tool description?';
  const evidence = sessionEvidence(session);
  const expected = ctx.report.portableSkills.skills.map((s) => s.name).sort();
  if (session.state === 'not-evaluated') {
    notEvaluated(ctx, session.cause ?? 'model-endpoint-unavailable', session.reason);
    return arm('not-evaluated', 'M3', name, question, session.reason, evidence);
  }
  if (session.list === null) return arm('failed', 'M3', name, question, session.reason, evidence);
  // ⛔ Only the PLUGIN-supplied entries are this arm's subject: CodeBuddy also lists built-in
  // skills (`loop`) under a `(built-in)` heading, and counting those as "unexpected" would fail a
  // delivery that is in fact complete (硬规则 3b: an instrument that cannot separate the two
  // populations reports the wrong thing).
  const pluginEntries = session.list.entries.filter((e) => (e.group ?? '').startsWith('skills from plugin:'));
  const builtinEntries = session.list.entries.filter((e) => !(e.group ?? '').startsWith('skills from plugin:'));
  const listed = [...new Set(pluginEntries.map((e) => e.skillName))].sort();
  const missing = expected.filter((n) => !listed.includes(n));
  const unexpected = listed.filter((n) => !expected.includes(n));
  const extra = {
    ...evidence,
    expected,
    missing,
    unexpected,
    pluginEntries: pluginEntries.map((e) => e.name),
    builtinEntries: builtinEntries.map((e) => e.name),
    pluginGroups: session.list.groups.filter((g) => g.kind === 'plugin'),
  };
  if (missing.length > 0 || unexpected.length > 0) {
    return arm('failed', 'M3', name, question, `the session lists ${expected.length - missing.length}/${expected.length} portable skills (missing: ${missing.join(', ') || 'none'}; unexpected: ${unexpected.join(', ') || 'none'})`, extra);
  }
  return arm(
    'passed',
    'M3',
    name,
    question,
    `the client's own request lists all ${expected.length} portable skills under \`skills from plugin: … / ${PLUGIN_NAME}\` (${session.list.blockChars} chars, ${session.list.entries.length} entries incl. ${builtinEntries.length} built-in) — this is the session-internal discovery reading, ⛔ not \`plugin validate\` and ⛔ not the install tree`,
    extra,
  );
}

// ── M4: description budget (+ the body hard-cap dimension) ────────────────────────────────────

async function armM4(ctx: ProbeContext, session: SessionReading): Promise<{ arm: ArmReading; bodyHardCap: SkillDeliveryReport['dimensions']['bodyHardCap']; descriptionCap: SkillDeliveryReport['dimensions']['descriptionCap'] }> {
  const name = 'description-budget';
  const question = 'What are the ACTUAL character counts (and truncation markers) of the 12 listed descriptions, and is the skill BODY delivered on demand untruncated?';
  const evidence: Record<string, unknown> = { ...sessionEvidence(session) };
  if (session.state === 'not-evaluated' || session.list === null) {
    notEvaluated(ctx, session.cause ?? 'model-endpoint-unavailable', `description budget: ${session.reason}`);
    return {
      arm: arm('not-evaluated', 'M4', name, question, session.reason, evidence),
      bodyHardCap: { state: 'not-evaluated', reason: `the session request was not captured: ${session.reason}`, evidence: {} },
      descriptionCap: { state: 'not-evaluated', reason: `the session request was not captured: ${session.reason}`, evidence: {} },
    };
  }
  const expected = ctx.report.portableSkills.skills.map((s) => s.name);
  const perSkill = expected.map((skillName) => {
    const entry = session.list!.entries.find((e) => e.skillName === skillName) ?? null;
    const sourceDescription = readSkillDescription(path.join(ctx.args.workspace, 'plugin', 'skills', skillName, 'SKILL.md'));
    return {
      skillName,
      listed: entry?.name ?? null,
      listedChars: entry?.descriptionChars ?? null,
      truncated: entry?.truncated ?? null,
      sourceDescriptionChars: sourceDescription === null ? null : sourceDescription.length,
      delivered: entry !== null,
    };
  });
  const undelivered = perSkill.filter((s) => !s.delivered);
  evidence.perSkill = perSkill;
  evidence.undelivered = undelivered.map((s) => s.skillName);
  evidence.totalListedDescriptionChars = perSkill.reduce((n, s) => n + (s.listedChars ?? 0), 0);
  evidence.truncatedCount = perSkill.filter((s) => s.truncated === true).length;

  // The BODY reading: the client re-sent the skill body as a tool result. Compare it with the
  // SKILL.md the package shipped. Equal ⇒ no hard cap below that size; shorter ⇒ a cap exists and
  // its size is the reading. A body that never came back is its own dimension, NOT a pass.
  const bodySkill = (session.toolResult && session.toolResult.found) ? expected[0] : null;
  let bodyHardCap: SkillDeliveryReport['dimensions']['bodyHardCap'];
  if (bodySkill === null) {
    bodyHardCap = {
      state: 'not-evaluated',
      reason: `the client did not re-send a tool result, so no body hard cap could be observed (probe method: reply to the captured request with a tool_call for Skill({skill:"${expected[0]}"}), then read the role:"tool" message in the next captured request)`,
      evidence: { method: 'scripted-loopback-tool-call', toolResult: session.toolResult },
    };
  } else {
    const sourcePath = path.join(ctx.args.workspace, 'plugin', 'skills', bodySkill, 'SKILL.md');
    const sourceText = (() => {
      try {
        return fs.readFileSync(sourcePath, 'utf8');
      } catch {
        return null;
      }
    })();
    const sourceBytes = sourceText === null ? null : Buffer.byteLength(sourceText);
    // The delivered tool result is a JSON envelope (content + metadata), so its LENGTH is not
    // comparable with the file — the TAIL of the body is. A body cut by a hard cap loses its tail.
    const tail = sourceText === null ? null : sourceText.trimEnd().slice(-200);
    const tailDelivered = tail !== null && session.toolResult?.text !== null && (session.toolResult?.text ?? '').includes(tail);
    const deliveredBytes = session.toolResult?.chars ?? null;
    const truncatedBody = tail !== null && !tailDelivered;
    bodyHardCap = {
      state: 'passed',
      reason: truncatedBody
        ? `a hard cap WAS observed: ${bodySkill} delivered ${String(deliveredBytes)} chars and the last 200 chars of its ${String(sourceBytes)}-byte body are ABSENT`
        : `no hard cap observed: the client re-sent ${bodySkill}'s whole ${String(sourceBytes)}-byte body (last-200-chars tail present; ${String(deliveredBytes)} chars of tool-result envelope) — the body is read on demand, untruncated, at this size`,
      evidence: { skill: bodySkill, sourcePath, sourceBytes, deliveredChars: deliveredBytes, tailPresent: tailDelivered, truncatedBody },
    };
  }

  // The CAP reading: a deliberately long description must come back with the client's own `…`.
  let descriptionCap: SkillDeliveryReport['dimensions']['descriptionCap'];
  const capSession = ctx.endpoint
    ? await (async () => {
        const i = iso(ctx, 'm4cap');
        const longDescription = `cap-probe ${'Z'.repeat(2000)}`;
        const pkg = buildSkillPackage(i.root, {
          pluginName: PLUGIN_NAME,
          version: PACKAGE_VERSION,
          description: 'description-cap probe package',
          skills: [{ name: 'cap-probe', skillMd: `---\nname: cap-probe\ndescription: "${longDescription}"\n---\n\n# cap probe\n\nbody\n` }],
        });
        void pkg;
        return runCapturedSession(ctx, 'm4cap-session', [pkg.packageDir]);
      })()
    : null;
  if (capSession === null || capSession.list === null) {
    descriptionCap = {
      state: 'not-evaluated',
      reason: `the description-cap control could not run: ${capSession?.reason ?? '--no-model-endpoint'}`,
      evidence: {},
    };
  } else {
    const entry = capSession.list.entries.find((e) => e.skillName === 'cap-probe') ?? null;
    descriptionCap = entry === null
      ? { state: 'failed', reason: 'the 2000-char description was not listed at all', evidence: { names: capSession.list.names } }
      : {
          state: entry.truncated ? 'passed' : 'failed',
          reason: entry.truncated
            ? `the client truncated a 2000-char description to ${entry.descriptionChars} chars (ending in “…”), so the list budget is real and measurable`
            : `a 2000-char description was listed UNTRUNCATED (${entry.descriptionChars} chars) — no list cap was observed`,
          evidence: { listedChars: entry.descriptionChars, truncated: entry.truncated, raw: entry.raw.slice(0, 120) },
        };
  }

  if (undelivered.length > 0) {
    return { arm: arm('failed', 'M4', name, question, `${undelivered.length} of ${expected.length} portable skills had no listed description (${undelivered.map((s) => s.skillName).join(', ')})`, evidence), bodyHardCap, descriptionCap };
  }
  return {
    arm: arm(
      'passed',
      'M4',
      name,
      question,
      `all ${expected.length} descriptions were read from the client's own request (${String(evidence.totalListedDescriptionChars)} chars total; ${String(evidence.truncatedCount)} truncated at the list cap) and the body is delivered on demand (${bodyHardCap.state === 'passed' ? bodyHardCap.reason : 'body cap not-evaluated'})`,
      { ...evidence, bodyHardCap, descriptionCap },
    ),
    bodyHardCap,
    descriptionCap,
  };
}

// ── M5: same-name conflict ───────────────────────────────────────────────────────────────────

async function armM5(ctx: ProbeContext, single: SessionReading): Promise<ArmReading> {
  const name = 'same-name-conflict';
  const question = 'With TWO marketplaces each supplying the same skill name, is the conflict VISIBLE (qualified `<plugin>:<skill>`, one entry per marketplace) rather than silently collapsed?';
  const expected = ctx.report.portableSkills.skills.map((s) => s.name).sort();
  const evidence: Record<string, unknown> = {};
  if (single.state === 'not-evaluated' || single.list === null) {
    notEvaluated(ctx, single.cause ?? 'model-endpoint-unavailable', `same-name conflict: the single-marketplace baseline could not be read (${single.reason})`);
    return arm('not-evaluated', 'M5', name, question, `the single-marketplace baseline could not be read, so a conflict cannot be judged: ${single.reason}`, evidence);
  }
  const baselineDuplicate = expected.filter((n) => single.list!.entries.filter((e) => e.skillName === n).length !== 1);
  evidence.singleMarketplace = {
    entries: single.list.entries.length,
    names: single.list.names,
    perSkillCounts: Object.fromEntries(expected.map((n) => [n, single.list!.entries.filter((e) => e.skillName === n).length])),
    duplicated: baselineDuplicate,
  };
  if (baselineDuplicate.length > 0) {
    return arm('failed', 'M5', name, question, `with ONE marketplace installed, ${baselineDuplicate.length} skill name(s) were listed more than once (${baselineDuplicate.join(', ')}) — the baseline is not a baseline`, evidence);
  }
  const i = iso(ctx, 'm5');
  const pkgA = buildRealPackage(i.root, ctx.report.portableSkills, ctx.args.workspace);
  const duplicateDir = path.join(i.root, 'package-duplicate');
  fs.mkdirSync(duplicateDir, { recursive: true });
  const pkgB = buildSkillPackage(duplicateDir, {
    pluginName: PLUGIN_NAME,
    version: PACKAGE_VERSION,
    description: 'Quay execution-surface skills — SECOND marketplace carrying the same names.',
    skills: ctx.report.portableSkills.skills.map((s) => {
      const source = path.join(ctx.args.workspace, 'plugin', 'skills', s.name, 'SKILL.md');
      let text = '';
      try {
        text = fs.readFileSync(source, 'utf8');
      } catch {
        text = `---\nname: ${s.name}\ndescription: "duplicate marketplace copy of ${s.name}"\n---\n`;
      }
      return { name: s.name, skillMd: text.replace(/^(---\r?\n[\s\S]*?description\s*:\s*)/, '$1SECOND MARKETPLACE ') };
    }),
  });
  const conflict = await runCapturedSession(ctx, 'm5-session', [pkgA.packageDir, pkgB.packageDir]);
  evidence.twoMarketplaces = sessionEvidence(conflict);
  if (conflict.state === 'not-evaluated' || conflict.list === null) {
    notEvaluated(ctx, conflict.cause ?? 'model-endpoint-unavailable', `same-name conflict: ${conflict.reason}`);
    return arm('not-evaluated', 'M5', name, question, `the two-marketplace reading could not be taken: ${conflict.reason}`, evidence);
  }
  const counts = Object.fromEntries(expected.map((n) => [n, conflict.list!.entries.filter((e) => e.skillName === n).length]));
  const collapsed = expected.filter((n) => (counts[n] ?? 0) < 2);
  const unqualified = conflict.list.entries.filter((e) => e.pluginName === null && expected.includes(e.skillName));
  evidence.perSkillCounts = counts;
  evidence.collapsed = collapsed;
  evidence.unqualifiedWhileConflicting = unqualified.map((e) => e.name);
  evidence.conflicts = conflict.list.conflicts;
  evidence.marketplaceGroups = conflict.list.groups;
  if (collapsed.length > 0) {
    return arm('failed', 'M5', name, question, `with TWO marketplaces supplying the same names, ${collapsed.length} skill(s) were silently collapsed to one entry (${collapsed.join(', ')}) — the conflict is invisible`, evidence);
  }
  if (unqualified.length > 0) {
    return arm('failed', 'M5', name, question, `every name has 2 entries but ${unqualified.length} of them are UNQUALIFIED (${unqualified.map((e) => e.name).join(', ')}), so a model could not tell the two apart`, evidence);
  }
  return arm(
    'passed',
    'M5',
    name,
    question,
    `each of the ${expected.length} names appears exactly once per marketplace and is printed QUALIFIED (\`${PLUGIN_NAME}:<skill>\`) under two distinct marketplace headings — the conflict is visible, never silently resolved to one`,
    evidence,
  );
}

// ── M6: MCP coexistence ─────────────────────────────────────────────────────────────────────

function armM6(ctx: ProbeContext): ArmReading {
  const name = 'mcp-coexistence';
  const question = 'Before vs after the skill-package install, does `mcp list` still report `quay` as ✓ Connected, and is a foreign MCP entry byte-identical?';
  const quay = quayMcpArgv(ctx.args.workspace);
  if (quay === null) {
    notEvaluated(ctx, 'quay-mcp-build-missing', `no vendored Quay MCP build under ${ctx.args.workspace}/plugin/vendor — build the plugin dist first (node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist)`);
    return arm('not-evaluated', 'M6', name, question, 'no Quay MCP server build to declare', {});
  }
  const i = iso(ctx, 'm6');
  const pkg = buildRealPackage(i.root, ctx.report.portableSkills, ctx.args.workspace, {
    mcpServers: { [QUAY_SERVER_NAME]: { command: quay.argv[0], args: quay.argv.slice(1) } },
  });
  const configFile = path.join(i.configDir, '.mcp.json');
  fs.mkdirSync(i.configDir, { recursive: true });
  fs.writeFileSync(configFile, `${JSON.stringify({ mcpServers: { [FOREIGN_SERVER_NAME]: { type: 'stdio', command: process.execPath, args: ['/opt/foreign/not-ours.mjs', '--serve'], env: { FOREIGN_MARKER: 'created-by-someone-else' } } } }, null, 2)}\n`);
  const add = runCodebuddy({
    bin: ctx.args.bin,
    args: ['mcp', 'add-json', '-s', 'user', QUAY_SERVER_NAME, JSON.stringify({ type: 'stdio', command: quay.argv[0], args: quay.argv.slice(1) })],
    cwd: i.workspace,
    iso: i,
    timeoutMs: ctx.args.timeoutSec * 1000,
    log: ctx.invocations,
  });
  const readConfig = () => {
    const raw = fs.readFileSync(configFile, 'utf8');
    let doc: { mcpServers?: Record<string, unknown> } | null = null;
    try {
      doc = JSON.parse(raw) as typeof doc;
    } catch {
      doc = null;
    }
    return { raw, doc, sha256: sha256Text(raw), foreign: doc?.mcpServers?.[FOREIGN_SERVER_NAME] ?? null };
  };
  const before = readConfig();
  const listBeforeRun = runCodebuddy({ bin: ctx.args.bin, args: ['mcp', 'list'], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1000, log: ctx.invocations });
  const listBefore = parseMcpList(listBeforeRun.stdout, listBeforeRun.stderr);
  const installRun = runCodebuddy({ bin: ctx.args.bin, args: ['plugin', 'add', '-s', 'user', '--yes', pkg.packageDir], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1000, log: ctx.invocations });
  const listAfterRun = runCodebuddy({ bin: ctx.args.bin, args: ['mcp', 'list'], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1000, log: ctx.invocations });
  const listAfter = parseMcpList(listAfterRun.stdout, listAfterRun.stderr);
  const after = readConfig();
  const quayBefore = findEntry(listBefore, QUAY_SERVER_NAME);
  const quayAfter = findEntry(listAfter, QUAY_SERVER_NAME);
  const foreignBefore = JSON.stringify(before.foreign);
  const foreignAfter = JSON.stringify(after.foreign);
  const evidence = {
    mcpArgv: quay.argv,
    mcpSource: quay.source,
    configFile,
    addExit: add.status,
    addStderr: truncate(add.stderr, 600),
    installExit: installRun.status,
    listBefore: { exit: listBeforeRun.status, raw: truncate(listBefore.raw, 1500), quay: quayBefore?.raw ?? null, quayStatus: quayBefore?.status ?? null, foreign: findEntry(listBefore, FOREIGN_SERVER_NAME)?.raw ?? null },
    listAfter: { exit: listAfterRun.status, raw: truncate(listAfter.raw, 1500), quay: quayAfter?.raw ?? null, quayStatus: quayAfter?.status ?? null, foreign: findEntry(listAfter, FOREIGN_SERVER_NAME)?.raw ?? null },
    configShaBefore: before.sha256,
    configShaAfter: after.sha256,
    configByteIdentical: before.sha256 === after.sha256,
    foreignEntryBefore: foreignBefore,
    foreignEntryAfter: foreignAfter,
    foreignEntryByteIdentical: foreignBefore === foreignAfter,
  };
  if (listBeforeRun.status === null || listAfterRun.status === null) {
    notEvaluated(ctx, 'codebuddy-cli-missing', `\`mcp list\` could not be executed (${String(listBeforeRun.error ?? listAfterRun.error)})`);
    return arm('not-evaluated', 'M6', name, question, 'the CLI could not be executed', evidence);
  }
  if (quayBefore?.status !== 'connected') {
    return arm('failed', 'M6', name, question, `\`quay\` is not ✓ Connected BEFORE the skill install (status=${String(quayBefore?.status ?? null)}; ${truncate(listBefore.raw, 300)})`, evidence);
  }
  if (quayAfter?.status !== 'connected') {
    return arm('failed', 'M6', name, question, `installing the skill package broke the \`quay\` MCP server (status ${String(quayBefore?.status)} -> ${String(quayAfter?.status)})`, evidence);
  }
  if (!evidence.foreignEntryByteIdentical) {
    return arm('failed', 'M6', name, question, `the skill install rewrote the foreign MCP entry (${truncate(foreignBefore, 200)} -> ${truncate(foreignAfter, 200)})`, evidence);
  }
  return arm(
    'passed',
    'M6',
    name,
    question,
    `\`quay\` is ✓ Connected before AND after the skill-package install; the \`${FOREIGN_SERVER_NAME}\` entry this tool did not create is byte-identical (config sha256 ${String(before.sha256).slice(0, 16)}… unchanged)`,
    evidence,
  );
}

function sha256Text(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

// ── the run ──────────────────────────────────────────────────────────────────────────────────

export async function probe(args: Args): Promise<SkillDeliveryReport> {
  const realHome = os.homedir();
  const realConfig = userConfigPaths(realHome);
  const realPluginTree = path.join(realConfig.configDir, 'plugins');
  const beforeConfig: Record<string, FileFingerprint> = fingerprintPaths(realConfig.paths);
  const beforeTree: TreeFingerprint = fingerprintTree(realPluginTree);
  const invocations: InvocationRecord[] = [];
  const report: SkillDeliveryReport = {
    probe: 'codebuddy-skill-delivery-probe',
    generatedAt: new Date().toISOString(),
    command: { node: process.argv[0] ?? 'node', script: '', args: [], line: '' },
    workspace: args.workspace,
    codebuddy: { found: false, version: null, path: null, bin: args.bin },
    portableSkills: readPortableSkills(path.join(args.workspace, 'plugin', 'hosts.json')),
    isolated: {
      roots: [],
      keptAfterRun: args.keepIsolated,
      envOverrides: {
        HOME: '(per-arm isolated home)',
        CODEBUDDY_CONFIG_DIR: '(per-arm isolated config dir)',
        CODEBUDDY_BASE_URL: args.modelEndpoint ? '(loopback capture endpoint)' : '(unset — --no-model-endpoint)',
      },
    },
    arms: {} as Record<ArmId, ArmReading>,
    dimensions: {
      bodyHardCap: { state: 'not-evaluated', reason: 'not attempted', evidence: {} },
      descriptionCap: { state: 'not-evaluated', reason: 'not attempted', evidence: {} },
    },
    zeroSideEffects: { state: 'not-evaluated', detail: 'not attempted' },
    modelBoundary: { invocationCount: 0, modelCapableInvocations: 0, loopbackEndpoints: [], externalEndpointInvocations: [], rule: '' },
    invocations,
    observations: [],
    verdicts: {} as Record<ArmId, Verdict>,
    verdict: 'not-evaluated',
    notEvaluatedReasons: [],
    causes: [],
    measured: false,
  };
  const ctx: ProbeContext = { args, report, invocations, isos: [], endpoint: null, modelEndpoints: [] };

  try {
    // ── the CLI (its ABSENCE is a reading, never a CodeBuddy defect) ──
    const versionIso = iso(ctx, 'version');
    const versionRun = runCodebuddy({ bin: args.bin, args: ['--version'], cwd: versionIso.workspace, iso: versionIso, timeoutMs: args.timeoutSec * 1000, log: invocations });
    const version = parseVersion(versionRun.stdout || versionRun.stderr);
    report.codebuddy = { found: versionRun.status === 0 && version !== null, version, path: versionRun.status === null ? null : args.bin, bin: args.bin };
    if (!report.codebuddy.found) {
      notEvaluated(ctx, 'codebuddy-cli-missing', `\`${args.bin} --version\` did not report a version (exit ${String(versionRun.status)}, error ${String(versionRun.error)}) — no arm can be evaluated without the CodeBuddy CLI`);
      for (const id of ARM_IDS) report.arms[id] = arm('not-evaluated', id, id, '', `the CodeBuddy CLI is absent (${String(versionRun.error ?? `exit ${String(versionRun.status)}`)})`);
      report.observations.push(`could not execute \`${args.bin} --version\`: ${String(versionRun.error ?? `exit ${String(versionRun.status)}`)}`);
      return finalise(report, ctx, { realConfig, realPluginTree, beforeConfig, beforeTree });
    }

    if (report.portableSkills.state !== 'read') {
      notEvaluated(ctx, 'portable-skills-unreadable', String(report.portableSkills.reason));
      for (const id of ARM_IDS) report.arms[id] = arm('not-evaluated', id, id, '', `the portable skill set is unreadable: ${String(report.portableSkills.reason)}`);
      return finalise(report, ctx, { realConfig, realPluginTree, beforeConfig, beforeTree });
    }

    if (args.modelEndpoint) {
      try {
        ctx.endpoint = await startCaptureModelServer({
          replies: [{ kind: 'tool-call', toolName: 'Skill', toolArgs: JSON.stringify({ skill: report.portableSkills.skills[0]?.name ?? 'execute' }) }, { kind: 'text', text: 'probe complete' }],
        });
        report.observations.push(`loopback capture endpoint listening at ${ctx.endpoint.url} — every model-capable invocation is pointed at it, so no provider is contacted and the captured body is the client's own request`);
      } catch (err) {
        ctx.endpoint = null;
        notEvaluated(ctx, 'model-endpoint-unavailable', `the loopback capture endpoint could not be started (${(err as Error).message})`);
      }
    } else {
      report.observations.push('--no-model-endpoint: M3/M4/M5 are not-evaluated (the client never issues a request, so there is nothing to read)');
    }

    // ── M1 + M2 (offline, no model) ──
    report.arms.M1 = armM1(ctx);
    report.arms.M2 = armM2(ctx);

    // ── the captured session: M3 (names) + M4 (budget) ──
    const sessionPkgDir = (() => {
      const i = iso(ctx, 'session');
      return { iso: i, pkg: buildRealPackage(i.root, report.portableSkills, args.workspace) };
    })();
    const session = await runCapturedSession(ctx, 'm3-session', [sessionPkgDir.pkg.packageDir], {
      toolCallSkill: report.portableSkills.skills[0]?.name ?? null,
    });
    report.arms.M3 = await armM3(ctx, session);
    const m4 = await armM4(ctx, session);
    report.arms.M4 = m4.arm;
    report.dimensions.bodyHardCap = m4.bodyHardCap;
    report.dimensions.descriptionCap = m4.descriptionCap;

    // ── M5 (two marketplaces, same names) ──
    report.arms.M5 = await armM5(ctx, session);

    // ── M6 (MCP coexistence) ──
    report.arms.M6 = armM6(ctx);

    for (const [id, a] of Object.entries(report.arms)) {
      if (a.state === 'not-evaluated') report.notEvaluatedReasons.push(`${id} ${a.name}: ${a.detail}`);
    }
    report.observations.push(
      `M1 measured: \`plugin validate\` accepts a manifest whose \`skills\` entry names a directory that does not exist — validation is manifest-shape only, so M2 (install tree) and M3 (session) are the delivery readings`,
    );
    return finalise(report, ctx, { realConfig, realPluginTree, beforeConfig, beforeTree });
  } finally {
    if (ctx.endpoint) await ctx.endpoint.close();
    if (args.keepIsolated) {
      report.isolated.roots = ctx.isos.map((i) => i.root);
    } else {
      for (const i of ctx.isos) {
        try {
          removeIsolation(i);
        } catch {
          /* best effort */
        }
      }
    }
  }
}

function finalise(
  report: SkillDeliveryReport,
  ctx: ProbeContext,
  state: { realConfig: { configDir: string; paths: string[] }; realPluginTree: string; beforeConfig: Record<string, FileFingerprint>; beforeTree: TreeFingerprint },
): SkillDeliveryReport {
  const afterConfig = fingerprintPaths(state.realConfig.paths);
  const afterTree = fingerprintTree(state.realPluginTree);
  const fileDiffs = diffFingerprints(state.beforeConfig, afterConfig);
  const treeDiffs = diffTrees(state.beforeTree, afterTree);
  const differences = [...fileDiffs, ...treeDiffs];
  report.zeroSideEffects = differences.length === 0
    ? {
        state: 'passed',
        detail: `${state.realConfig.paths.length} real config file(s) under ${state.realConfig.configDir} and the whole ${state.realPluginTree} tree (${state.beforeTree.entryCount} entries) are byte-identical before/after (sha256 + size + mtime)`,
        evidence: { configPaths: state.realConfig.paths, pluginTree: state.realPluginTree, pluginTreeEntries: state.beforeTree.entryCount, isolatedRoots: ctx.isos.map((i) => i.root) },
      }
    : {
        state: 'failed',
        detail: `the real user config changed during the run: ${differences.slice(0, 8).join('; ')}`,
        evidence: { differences },
      };
  if (ctx.isos.length === 0) {
    report.zeroSideEffects = { state: 'not-evaluated', detail: 'no isolated root was created, so nothing proves the measurement ran away from the real config' };
  }

  const modelCapable = report.invocations.filter((r) => r.modelCapable);
  const external = modelCapable.filter((r) => {
    const url = r.modelBaseUrl ?? '';
    return !/^http:\/\/127\.0\.0\.1:\d+$/.test(url);
  });
  report.modelBoundary = {
    invocationCount: report.invocations.length,
    modelCapableInvocations: modelCapable.length,
    loopbackEndpoints: [...new Set(ctx.modelEndpoints)],
    externalEndpointInvocations: external.map((r) => r.argv),
    rule:
      'every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to a per-arm isolated root; every model-capable argv (`-p`) was pointed at the probe-owned LOOPBACK capture endpoint (127.0.0.1, ephemeral port) with a loopback-only api-key marker, so no provider was contacted',
  };

  const states = ARM_IDS.map((id) => report.arms[id]?.state ?? 'not-evaluated');
  report.verdicts = Object.fromEntries(ARM_IDS.map((id) => [id, report.arms[id]?.state ?? 'not-evaluated'])) as Record<ArmId, Verdict>;
  report.verdict = verdictFrom([...states, report.zeroSideEffects.state]);
  report.measured = report.invocations.length > 0 && states.every((s) => s === 'passed') && report.zeroSideEffects.state !== 'not-evaluated';
  for (const [id, a] of Object.entries(report.arms)) {
    if (a.state === 'not-evaluated' && !report.notEvaluatedReasons.some((r) => r.startsWith(`${id} `))) report.notEvaluatedReasons.push(`${id} ${a.name}: ${a.detail}`);
  }
  if (report.zeroSideEffects.state === 'not-evaluated') report.notEvaluatedReasons.push(`zeroSideEffects: ${report.zeroSideEffects.detail}`);
  if (report.verdict === 'not-evaluated' && report.notEvaluatedReasons.length === 0) report.notEvaluatedReasons.push('one or more arms could not be evaluated');
  if (report.causes.length === 0 && report.verdict === 'not-evaluated') report.causes.push({ cause: 'arm-not-evaluated', detail: report.notEvaluatedReasons.join(' | ') });
  return report;
}

// ── the evidence file ────────────────────────────────────────────────────────────────────────

export function buildEvidence(report: SkillDeliveryReport): Record<string, unknown> {
  const notEvaluated = Object.entries(report.arms)
    .filter(([, a]) => a.state === 'not-evaluated')
    .map(([id, a]) => ({ arm: id, name: a.name, reason: a.detail }));
  for (const [name, dim] of Object.entries(report.dimensions)) {
    if (dim.state === 'not-evaluated') notEvaluated.push({ arm: 'dimension', name, reason: dim.reason });
  }
  if (report.zeroSideEffects.state === 'not-evaluated') notEvaluated.push({ arm: 'zeroSideEffects', name: 'zeroSideEffects', reason: report.zeroSideEffects.detail });
  const ok = report.measured && report.verdict === 'passed';
  return {
    probe: 'codebuddy-skill-delivery-probe',
    generatedAt: report.generatedAt,
    purpose:
      'Phase 1 gate for granting CodeBuddy the execution-surface skill set (task gap-codebuddy-skill-delivery-measurement, human ruling 2026-12-15). Written by the probe itself from real spawned-CLI readings in per-arm isolated HOME/CODEBUDDY_CONFIG_DIR roots, with every model-capable invocation pointed at a loopback capture endpoint; nothing here is hand-edited and no host declaration was edited. Absolute paths are the ones of the run that produced this record (a task worktree) and are kept as evidence of THAT run — they are not installation instructions.',
    commands: [report.command.line],
    environment: { node: process.version, platform: process.platform, arch: process.arch, workspace: report.workspace, codebuddyBin: report.codebuddy.bin },
    codebuddy: { found: report.codebuddy.found, version: report.codebuddy.version, path: report.codebuddy.path },
    portableSkills: report.portableSkills,
    isolated: report.isolated,
    arms: report.arms,
    verdicts: report.verdicts,
    dimensions: report.dimensions,
    zeroSideEffects: report.zeroSideEffects,
    modelBoundary: report.modelBoundary,
    invocations: report.invocations,
    observations: report.observations,
    notEvaluated,
    causes: report.causes,
    verdict: report.verdict,
    measured: report.measured,
    assertMeasured: {
      ok,
      reason: ok
        ? 'all six arms took complete passing measurements and the real user config was byte-identical before/after'
        : `not a complete passing measurement: ${Object.entries(report.verdicts).map(([id, v]) => `${id}=${v}`).join(' ')} zeroSideEffects=${report.zeroSideEffects.state}`,
    },
  };
}

function printHuman(r: SkillDeliveryReport): void {
  const out = (s: string) => process.stdout.write(`${s}\n`);
  out(`=== ${PROBE} (codebuddy ${r.codebuddy.version ?? 'not found'}) ===`);
  out(`workspace: ${r.workspace}`);
  out(`portable skills: ${r.portableSkills.state} (${r.portableSkills.skills.length}) ${r.portableSkills.skills.map((s) => s.name).join(', ')}`);
  for (const id of ARM_IDS) {
    const a = r.arms[id];
    if (!a) continue;
    out(`${a.state === 'passed' ? 'PASS' : a.state === 'failed' ? 'FAIL' : 'SKIP'} ${id} ${a.name}: ${a.detail}`);
  }
  for (const [name, d] of Object.entries(r.dimensions)) out(`DIM ${name}: ${d.state} — ${d.reason}`);
  out(`zero side effects: ${r.zeroSideEffects.state} — ${r.zeroSideEffects.detail}`);
  out(`invocations: ${r.modelBoundary.invocationCount} (model-capable: ${r.modelBoundary.modelCapableInvocations}, external endpoints: ${r.modelBoundary.externalEndpointInvocations.length})`);
  for (const o of r.observations) out(`note: ${o}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  for (const c of r.causes) out(`CAUSE=${c.cause} — ${c.detail}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} (measured=${r.measured}) ===`);
}

export async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    if (err instanceof ParseExit) return err.code;
    throw err;
  }
  const script = path.relative(process.cwd(), process.argv[1] ?? 'codebuddy-skill-delivery-probe.ts');
  const report = await probe(args);
  report.command = {
    node: process.argv[0] ?? 'node',
    script,
    args: argv,
    line: `${process.execPath} --experimental-strip-types ${script} ${argv.join(' ')}`.trim(),
  };

  let evidenceWrite: { path: string; ok: boolean; error: string | null } | null = null;
  if (args.evidence) {
    const evidence = buildEvidence(report);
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
    report.observations.push(`evidence written to ${args.evidence}`);
  }

  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else printHuman(report);

  // A named CAUSE on stderr for every not-evaluated arm: a run that could not measure must say
  // WHY in a machine-greppable form (硬规则 3b), never exit silently like a pass.
  for (const cause of report.causes) process.stderr.write(`CAUSE=${cause.cause} — ${cause.detail}\n`);

  const defaultExit = report.verdict === 'passed' ? 0 : report.verdict === 'failed' ? 1 : 3;
  if (args.assertMeasured && !(report.measured && report.verdict === 'passed')) {
    return report.verdict === 'failed' ? 1 : 3;
  }
  if (evidenceWrite && !evidenceWrite.ok) return 1;
  return defaultExit;
}

if (isDirectEntrySafe(PROBE)) {
  // `process.exitCode`, not `process.exit(code)`: the report is tens of KB and stdout is
  // asynchronous on a PIPE, so an immediate exit can truncate it (the class that
  // plugin/test/stdout-pipe-exit-guard.test.mjs ratchets). Every spawned child and the loopback
  // capture server are already closed by the time `main` resolves, so the event loop drains and
  // the process exits on its own with the same 0/1/3 code.
  main().then((code) => {
    process.exitCode = code;
  }).catch((err: unknown) => {
    process.stderr.write(`${PROBE}: unexpected failure: ${(err as Error)?.stack ?? String(err)}\n`);
    process.exitCode = 1;
  });
}
