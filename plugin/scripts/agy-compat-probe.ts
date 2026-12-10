#!/usr/bin/env node --experimental-strip-types
/**
 * agy-compat-probe.ts — "does the INSTALLED Google Antigravity CLI (`agy`) discover and accept
 * quay's canonical operator skill?" (gap-agy-cli-quay-mcp-stage1, AC1).
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 * The adapter this task ships (`.agents/skills/*` for skill sharing, `plugin/agy/` for packaging)
 * is only honest if its claims were MEASURED against the installed CLI. agy is a moving target: its
 * skill loader, its frontmatter rules and its plugin validator are all version-dependent, and a
 * fixture-only test would prove "our parser works", never "the installed agy accepts this skill"
 * (hard rule 4 推论三). So this probe spawns the REAL `agy` and reads its OWN record of what it
 * expanded — never the model's prose, never a TUI screen (ADR-016).
 *
 * ── THE INSTRUMENT (measured on agy 1.5.22, 2026-12-04) ────────────────────────────────────────
 * `agy --print` expands a slash command that names a SKILL and records it in the `--log-file`:
 *
 *     printmode.go:965] Print mode: expanded slash command "quay-task-operator" (skill)
 *
 * That line is emitted by the loader, not by the model, so it answers "discovered AND accepted as a
 * skill" directly. An UNKNOWN slash command produces NO such line (it is treated as a shell command
 * and auto-denied in headless mode) — which is why the probe ALSO runs a genuine supported-skill
 * positive control: without it, "no expansion line" is indistinguishable from a broken instrument
 * (hard rule 3b / 4c).
 *
 * ── THE SET IT WALKS (gap-agy-package-portable-skills-and-install) ─────────────────────────────
 * The probe used to judge ONE hard-coded skill name, so a package carrying 1 of the 12 skills
 * `plugin/hosts.json` declares looked healthy. It now reads `portableSkills` from that declaration and
 * reports the whole roster in `skillPortfolio`, ONE ENTRY PER DECLARED SKILL, each carrying its own
 * `verdict` (`compatible` / `incompatible` / `not-evaluated`) plus the `reasons` behind it — package
 * presence + body size are judged per skill, and `checks.packageSkills` aggregates them while its
 * `evidence.perSkill` maps name → verdict. The live
 * slash-command expansion still targets ONE representative skill (`quay-task-operator`), because each
 * invocation is a real model round-trip; the roster's presence is a filesystem reading, not a guess.
 *
 * ── THREE-VALUED, NEVER BOOLEAN ────────────────────────────────────────────────────────────────
 * `verdict` is one of:
 *   compatible     — every live check ran and passed (real skill expanded, control expanded,
 *                    packaging validated in strict mode).
 *   incompatible   — a live check ran and FAILED (the CLI is present and disagrees).
 *   not-evaluated  — `agy` is missing, unauthenticated, or the probe could not obtain a reading.
 *                    This is NEVER reported as compatible (rule 6: missing value = unexamined).
 * Exit: 0 compatible · 1 incompatible · 3 not-evaluated (the same convention as the repo's other
 * probes: `resolve-quay-cli.ts` uses 0/2/3, and 3 = "could not evaluate").
 *
 * Usage:
 *   node --experimental-strip-types plugin/scripts/agy-compat-probe.ts [--json] [--workspace <dir>]
 *        [--agy <path>] [--no-live] [--timeout <seconds>]
 *
 *   --json            machine-readable report (the shape the tests and the self-check read)
 *   --workspace <dir> the workspace whose `.agents/skills` + `plugin/agy` are judged (default: repo root)
 *   --agy <path>      the agy binary (default: `agy` on PATH)
 *   --no-live         skip the model round-trip; the two discovery checks report not-evaluated
 *   --timeout <secs>  per agy invocation (default 120)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs as baseParseArgs } from './gate-script-base.ts';

const SKILL_NAME = 'quay-task-operator';
const CONTROL_SKILL_NAME = 'agy-compat-control';
const CONTROL_TOKEN = 'AGY_COMPAT_CONTROL';
/**
 * The body size of the fixture this probe gives the loader's OWN validator to make it name its
 * limit. Deliberately far above any plausible limit: the point is that the NUMBER COMES FROM AGY,
 * never from `plugin/hosts.json` (a check that confirms a constant it supplied itself cannot tell
 * "re-measured on this version" from "the old declaration is still there").
 *
 * ── WHY THIS REPLACED A CONSTANT ──────────────────────────────────────────────────────────────
 * Until gap-agy-skill-body-limit-remeasure-and-headroom this file carried
 * `SKILL_BODY_LIMIT_BYTES = 24000` with a comment "measured on 1.5.22". The CLI it judges moves;
 * the constant did not, so after an upgrade the probe kept reporting the OLD version's limit as a
 * current reading (硬规则 4 推论三: a judge satisfied by its own fixture proves "can produce", not
 * "measured"). Now the limit is read per run from the validator's own warning; an agy that no
 * longer emits it yields `not-evaluated`, never a pass.
 */
const LIMIT_PROBE_BODY_BYTES = 200_000;

type Verdict = 'compatible' | 'incompatible' | 'not-evaluated';

interface CheckResult {
  state: 'passed' | 'failed' | 'not-evaluated';
  detail: string;
  evidence?: Record<string, unknown>;
}

/** One declared portable skill, as it appears in BOTH surfaces the probe can read without the CLI:
 *  the workspace-level `.agents/skills/<name>` (what a session discovers) and the package's
 *  `plugin/agy/skills/<name>` (what `agy plugin install` delivers). */
interface SkillEntry {
  name: string;
  workspacePath: string;
  workspacePresent: boolean;
  workspaceIsSymlink: boolean;
  packagePath: string;
  packagePresent: boolean;
  bodyBytes: number | null;
  bodyTruncated: boolean | null;
  /** ONE verdict per declared skill (gap-host-verification-parity AC2). Before this the report carried
   *  a single aggregate `packageSkills` check and a list of per-skill PRESENCE flags, so "the set is
   *  green" was readable but "which skill is not" was not — a consumer had to re-derive it. The
   *  vocabulary is the probe's own three values, and `not-evaluated` is its own state (a body that
   *  could not be measured is not a pass: 硬规则 3b). */
  verdict: Verdict;
  /** Why this skill holds that verdict — never empty for incompatible/not-evaluated. */
  reasons: string[];
}

export interface CompatReport {
  probe: 'agy-compat-probe';
  generatedAt: string;
  agy: { found: boolean; path: string | null; version: string | null; rawVersion: string | null };
  workspace: string;
  skill: {
    name: string;
    path: string;
    present: boolean;
    isSymlink: boolean;
    symlinkTarget: string | null;
    resolvesTo: string | null;
    bodyBytes: number | null;
    bodyTruncated: boolean | null;
    frontmatterFields: string[];
  };
  /** The DECLARED portable set (plugin/hosts.json portableSkills) — the probe walks this list rather
   *  than hard-coding one skill name; an empty list is reported as not-evaluated, never as a pass. */
  declaredSkills: string[];
  skillPortfolio: SkillEntry[];
  checks: {
    discovery: CheckResult;
    positiveControl: CheckResult;
    packaging: CheckResult;
    packageSkills: CheckResult;
    /** The loader's OWN body limit, re-measured on the installed version (never the declaration's
     *  constant), plus each declared skill's `bytes` and `headroomBytes`. `not-evaluated` when the
     *  version produced no readable limit — a missing reading is never folded into a pass. */
    skillBodyLimit: CheckResult;
  };
  observations: string[];
  verdict: Verdict;
  notEvaluatedReasons: string[];
}

interface Args {
  json: boolean;
  workspace: string;
  agyPath: string;
  live: boolean;
  timeoutSec: number;
}

function parseArgs(argv: string[]): Args {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
  const parsed = baseParseArgs(['node', 'agy-compat-probe', ...argv], {
    minArgs: 0,
    usage: '[--json] [--workspace <dir>] [--agy <path>] [--no-live] [--timeout <seconds>]',
    help: 'return',
    errors: 'return',
    unknown: 'reject',
    flags: {
      json: { type: 'boolean' },
      'no-live': { type: 'boolean' },
      workspace: { type: 'string' },
      agy: { type: 'string' },
      timeout: { type: 'string' },
    },
  });
  if (parsed.help) {
    printUsage();
    process.exit(0);
  }
  const usageError = parsed.error?.replace(/^unknown argument: /, 'unknown argument ')
    ?? (parsed.args.length > 0 ? `unknown argument ${parsed.args[0]}` : undefined);
  if (usageError) {
    process.stderr.write(`agy-compat-probe: ${usageError}\n`);
    printUsage();
    process.exit(2);
  }
  const stringFlag = (name: string): string | undefined => {
    const value = parsed.flags[name];
    return typeof value === 'string' ? value : undefined;
  };
  const workspace = stringFlag('workspace');
  const agyPath = stringFlag('agy');
  const timeout = stringFlag('timeout');
  return {
    json: parsed.flags.json === true,
    workspace: workspace === undefined ? repoRoot : path.resolve(workspace),
    agyPath: agyPath ? agyPath : 'agy',
    live: parsed.flags['no-live'] !== true,
    timeoutSec: timeout ? Number(timeout) : 120,
  };
}

function printUsage(): void {
  process.stdout.write(
    'Usage: node --experimental-strip-types plugin/scripts/agy-compat-probe.ts [--json] [--workspace <dir>] [--agy <path>] [--no-live] [--timeout <seconds>]\n' +
      '  Exit: 0 compatible · 1 incompatible · 3 not-evaluated (agy missing / no reading obtained)\n',
  );
}

interface RunResult {
  status: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  error?: string;
}

function run(cmd: string, args: string[], opts: { cwd?: string; timeoutMs?: number }): RunResult {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 120_000,
    maxBuffer: 64 * 1024 * 1024,
    env: process.env,
  });
  return {
    status: r.status,
    signal: r.signal,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    error: r.error ? String((r.error as NodeJS.ErrnoException).code ?? r.error) : undefined,
  };
}

/** Read the `version` from `agy --version` (agy prints a bare semver line). */
function readVersion(agyPath: string): { found: boolean; version: string | null; raw: string | null } {
  const r = run(agyPath, ['--version'], { timeoutMs: 30_000 });
  if (r.error === 'ENOENT' || (r.status !== 0 && !r.stdout.trim())) {
    return { found: false, version: null, raw: null };
  }
  const raw = r.stdout.trim();
  const m = raw.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
  return { found: true, version: m ? m[0] : null, raw: raw || null };
}

/**
 * The DECLARED portable set, read from `plugin/hosts.json` (the single declaration; the Codex
 * package builder and host-parity-check read the same list). Returns an error string instead of a
 * silently empty list — "no declaration" must not be indistinguishable from "nothing declared"
 * (hard rule 3b).
 */
function readPortableSkills(workspace: string): { names: string[]; error: string | null } {
  const hostsPath = path.join(workspace, 'plugin', 'hosts.json');
  let parsed: any;
  try {
    parsed = JSON.parse(fs.readFileSync(hostsPath, 'utf8'));
  } catch (err) {
    return { names: [], error: `${hostsPath} unreadable/unparsable: ${(err as Error).message}` };
  }
  const entries = Array.isArray(parsed?.portableSkills) ? parsed.portableSkills : null;
  if (!entries) return { names: [], error: `${hostsPath}: portableSkills is not an array` };
  const names = entries
    .map((e: any) => (typeof e?.name === 'string' ? e.name : null))
    .filter((n: string | null): n is string => Boolean(n));
  if (names.length === 0) return { names: [], error: `${hostsPath}: portableSkills carries no usable 'name' entry` };
  return { names, error: null };
}

/** The reading ONE `agy plugin validate --json` gives about a fixture skill's body length. */
interface TruncationReading {
  state: 'read' | 'error';
  warned?: boolean;
  reportedBodyBytes?: number;
  limitBytes?: number;
  detail?: string;
}

interface SkillBodyLimitReading {
  limitBytes: number | null;
  measuredOn: { agyVersion: string | null; date: string; method: string } | null;
  /** The boundary arm: a body of exactly `limitBytes` must NOT warn, `limitBytes + 1` MUST. */
  boundary: {
    atLimit: { bodyBytes: number; warned: boolean };
    overLimit: { bodyBytes: number; warned: boolean };
  } | null;
  reason: string | null;
}

/** Write a controlled fixture skill whose body is EXACTLY `bodyBytes` (frontmatter excluded). */
function writeLimitFixture(dir: string, bodyBytes: number): void {
  const skillDir = path.join(dir, 'skills', 'agy-body-limit-fixture');
  fs.mkdirSync(skillDir, { recursive: true });
  const head =
    '---\nname: agy-body-limit-fixture\ndescription: Controlled fixture used to read the loader body limit. Use only when explicitly named.\n---\n';
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), `${head}${'A'.repeat(bodyBytes)}`);
}

/** Ask the loader's validator whether THIS fixture is truncated, and read the number it names. */
function readTruncationWarning(agyPath: string, dir: string, timeoutSec: number): TruncationReading {
  const r = run(agyPath, ['plugin', 'validate', '--json', dir], { timeoutMs: Math.min(timeoutSec, 60) * 1000 });
  if (r.error) return { state: 'error', detail: `${r.error} (exit ${r.status === null ? 'null' : r.status})` };
  let parsed: any;
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    return {
      state: 'error',
      detail: `validator produced unparseable output (exit ${r.status}): ${(r.stdout + r.stderr).slice(0, 200)}`,
    };
  }
  const findings: any[] = Array.isArray(parsed?.findings) ? parsed.findings : [];
  const messages = findings
    .filter((f) => String(f?.file ?? '').endsWith('SKILL.md'))
    .map((f) => String(f?.message ?? ''));
  const match = messages
    .map((m) => m.match(/the body is (\d+) bytes; only the first (\d+) are loaded/))
    .find((m): m is RegExpMatchArray => Boolean(m));
  if (!match) return { state: 'read', warned: false };
  return { state: 'read', warned: true, reportedBodyBytes: Number(match[1]), limitBytes: Number(match[2]) };
}

/**
 * Re-measure the installed CLI's skill-body limit — from agy's OWN validator, on controlled
 * fixtures, never from `plugin/hosts.json`.
 *
 * Three readings, because one is not enough to distinguish a limit from a coincidence:
 *   1. a LIMIT_PROBE_BODY_BYTES body ⇒ the warning must appear AND must name that exact size
 *      (otherwise the number in the message is not the size we handed it);
 *   2. a body of exactly the named limit ⇒ NO warning (the limit is inclusive);
 *   3. a body of limit + 1 ⇒ a warning naming the same limit (the boundary is where we think it is).
 * Any arm that cannot be read returns `limitBytes: null` + a non-empty reason. This is the
 * difference between "the declared constant is still in the tree" and "this version was measured".
 */
function measureSkillBodyLimit(agyPath: string, version: string | null, timeoutSec: number): SkillBodyLimitReading {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-body-limit-'));
  const failed = (reason: string): SkillBodyLimitReading => ({ limitBytes: null, measuredOn: null, boundary: null, reason });
  try {
    fs.writeFileSync(
      path.join(root, 'plugin.json'),
      JSON.stringify({ name: 'agy-body-limit-probe', version: '0.0.0', description: 'controlled fixture package' }),
    );

    writeLimitFixture(root, LIMIT_PROBE_BODY_BYTES);
    const probe = readTruncationWarning(agyPath, root, timeoutSec);
    if (probe.state === 'error') return failed(`the loader validator produced no readable output: ${probe.detail}`);
    if (!probe.warned || !probe.limitBytes) {
      return failed(
        `agy ${version ?? '(unknown version)'} produced no body-limit warning for a ${LIMIT_PROBE_BODY_BYTES}-byte skill body, ` +
          'so the limit is unknown — the constant in hosts.json cannot stand in for this run',
      );
    }
    if (probe.reportedBodyBytes !== LIMIT_PROBE_BODY_BYTES) {
      return failed(
        `the validator reported ${probe.reportedBodyBytes} bytes for a ${LIMIT_PROBE_BODY_BYTES}-byte fixture — the reading is not about our fixture`,
      );
    }
    const limitBytes = probe.limitBytes;

    writeLimitFixture(root, limitBytes);
    const atLimit = readTruncationWarning(agyPath, root, timeoutSec);
    if (atLimit.state === 'error') return failed(`the at-limit boundary fixture produced no readable output: ${atLimit.detail}`);
    if (atLimit.warned) {
      return failed(`a ${limitBytes}-byte body was reported as truncated, so ${limitBytes} is not this version's accepted limit`);
    }

    writeLimitFixture(root, limitBytes + 1);
    const overLimit = readTruncationWarning(agyPath, root, timeoutSec);
    if (overLimit.state === 'error') return failed(`the over-limit boundary fixture produced no readable output: ${overLimit.detail}`);
    if (!overLimit.warned) {
      return failed(`a ${limitBytes + 1}-byte body produced no truncation warning, so ${limitBytes} is not a measured boundary`);
    }
    if (overLimit.limitBytes !== limitBytes) {
      return failed(`the boundary arms disagree: ${limitBytes} from the probe arm, ${overLimit.limitBytes} from the ${limitBytes + 1}-byte arm`);
    }

    return {
      limitBytes,
      measuredOn: {
        agyVersion: version,
        date: new Date().toISOString().slice(0, 10),
        method: 'agy plugin validate --json over controlled boundary fixtures (' +
          `${LIMIT_PROBE_BODY_BYTES} / ${limitBytes} / ${limitBytes + 1}-byte bodies)`,
      },
      boundary: {
        atLimit: { bodyBytes: limitBytes, warned: false },
        overLimit: { bodyBytes: limitBytes + 1, warned: true },
      },
      reason: null,
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

/** The check object for the report: the measured limit + one row per declared skill. */
function buildSkillBodyLimitCheck(
  reading: SkillBodyLimitReading,
  portfolio: SkillEntry[],
  version: string | null,
): CheckResult {
  const perSkill = portfolio.map((s) => ({
    name: s.name,
    bytes: s.bodyBytes,
    headroomBytes: reading.limitBytes === null || s.bodyBytes === null ? null : reading.limitBytes - s.bodyBytes,
  }));
  const evidence: Record<string, unknown> = {
    limitBytes: reading.limitBytes,
    measuredOn: reading.measuredOn,
    perSkill,
    boundary: reading.boundary,
  };
  if (reading.limitBytes === null) {
    return {
      state: 'not-evaluated',
      detail: reading.reason ?? 'the loader body limit could not be measured on this version',
      evidence,
    };
  }
  if (perSkill.length === 0) {
    return {
      state: 'not-evaluated',
      detail: 'the limit was measured, but no declared skill body could be read — the per-skill headroom side is unmeasured',
      evidence,
    };
  }
  const limit = reading.limitBytes;
  const oversized = perSkill.filter((p) => p.headroomBytes !== null && p.headroomBytes < 0).map((p) => p.name);
  const unmeasured = perSkill.filter((p) => p.bytes === null).map((p) => p.name);
  if (oversized.length > 0) {
    return {
      state: 'failed',
      detail: `agy ${version ?? '(unknown version)'} loads only the first ${limit} bytes of a skill body; over it: ${oversized.join(', ')}`,
      evidence,
    };
  }
  if (unmeasured.length > 0) {
    return { state: 'not-evaluated', detail: `measured limit ${limit} B, but these bodies could not be read: ${unmeasured.join(', ')}`, evidence };
  }
  const headrooms = perSkill.map((p) => p.headroomBytes as number);
  const minHeadroom = Math.min(...headrooms);
  return {
    state: 'passed',
    detail:
      `agy ${version ?? '(unknown version)'} loads only the first ${limit} bytes of a skill body ` +
      `(measured ${reading.measuredOn?.date ?? 'today'} by agy's own validator, boundary ${limit}/${limit + 1} B); ` +
      `${perSkill.length}/${perSkill.length} declared skills measured, min headroom ${minHeadroom} B`,
    evidence,
  };
}

/** Judge every declared skill against the two surfaces the probe can read WITHOUT the CLI:
 *  the workspace overlay (`.agents/skills/<name>`) and the package (`plugin/agy/skills/<name>`).
 *  The package surface is what an `agy plugin install` actually delivers — the defect this task
 *  closes was exactly a package carrying 1 of the 12 declared skills. */
function readSkillPortfolio(workspace: string, names: string[], limitBytes: number | null): SkillEntry[] {
  return names.map((name) => {
    const workspacePath = path.join(workspace, '.agents', 'skills', name);
    const packagePath = path.join(workspace, 'plugin', 'agy', 'skills', name);
    let workspacePresent = false;
    let workspaceIsSymlink = false;
    try {
      workspaceIsSymlink = fs.lstatSync(workspacePath).isSymbolicLink();
      workspacePresent = fs.existsSync(path.join(fs.realpathSync(workspacePath), 'SKILL.md'));
    } catch {
      workspacePresent = false;
    }
    let packagePresent = false;
    try {
      packagePresent = fs.existsSync(path.join(fs.realpathSync(packagePath), 'SKILL.md'));
    } catch {
      packagePresent = false;
    }
    // Body size is measured on the PACKAGE copy (or the workspace copy when the package has none).
    // Truncation is judged against the limit MEASURED THIS RUN; when it could not be measured the
    // value is null ("unexamined"), never a comparison against the declaration's stale constant.
    const readPath = packagePresent ? packagePath : workspacePath;
    let bodyBytes: number | null = null;
    let bodyTruncated: boolean | null = null;
    try {
      const raw = fs.readFileSync(path.join(fs.realpathSync(readPath), 'SKILL.md'), 'utf8');
      const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
      bodyBytes = Buffer.byteLength(fm ? raw.slice(fm[0].length) : raw, 'utf8');
      bodyTruncated = limitBytes === null ? null : bodyBytes > limitBytes;
    } catch {
      bodyBytes = null;
      bodyTruncated = null;
    }
    return { name, workspacePath, workspacePresent, workspaceIsSymlink, packagePath, packagePresent, bodyBytes, bodyTruncated, ...judgeSkill(name, { packagePresent, bodyBytes, bodyTruncated, workspacePresent }, limitBytes) };
  });
}

/**
 * One declared skill → one three-valued verdict. The PACKAGE is the delivery surface for agy
 * (`hosts.json` hosts.agy.skills.delivery = "package"), so a missing package entry is
 * `incompatible`; the workspace overlay is this repo's own dev convenience and is reported as a
 * reason, never as the verdict (a missing overlay is not a delivery failure).
 *
 * `not-evaluated` is reserved for "the reading could not be taken" — a body whose size could not be
 * measured. It is deliberately NOT folded into compatible (硬规则 3b: 读不懂 ≠ 合格).
 */
function judgeSkill(
  name: string,
  r: { packagePresent: boolean; workspacePresent: boolean; bodyBytes: number | null; bodyTruncated: boolean | null },
  limitBytes: number | null,
): { verdict: Verdict; reasons: string[] } {
  const reasons: string[] = [];
  // Delivery FIRST: an absent skill is a fact, not an unmeasured one — reporting `not-evaluated`
  // here would let "the package does not ship it" share a cell with "we could not look" (硬规则 3b).
  if (!r.packagePresent) {
    reasons.push(`${name}: absent from plugin/agy/skills/ — the package that \`agy plugin install\` delivers does not carry it`);
    if (!r.workspacePresent) reasons.push(`${name}: also absent from the workspace overlay .agents/skills/`);
    return { verdict: 'incompatible', reasons };
  }
  if (r.bodyBytes === null) {
    return { verdict: 'not-evaluated', reasons: [`${name}: the packaged SKILL.md body could not be read, so its size was not measured`] };
  }
  if (r.bodyTruncated === null) {
    return {
      verdict: 'not-evaluated',
      reasons: [
        `${name}: body is ${r.bodyBytes} bytes, but this version's load limit could not be measured — truncation is unknown, not absent`,
      ],
    };
  }
  if (r.bodyTruncated === true) reasons.push(`${name}: body ${r.bodyBytes} bytes exceeds agy's ${limitBytes}-byte measured load limit (the tail never reaches the model)`);
  if (!r.workspacePresent) reasons.push(`${name}: not in the workspace overlay .agents/skills/ (this repo's dev convenience only — not part of the agy delivery claim)`);
  const incompatible = !r.packagePresent || r.bodyTruncated === true;
  return { verdict: incompatible ? 'incompatible' : 'compatible', reasons };
}

function readSkill(workspace: string, limitBytes: number | null): CompatReport['skill'] {
  const skillPath = path.join(workspace, '.agents', 'skills', SKILL_NAME);
  let isSymlink = false;
  let symlinkTarget: string | null = null;
  let resolvesTo: string | null = null;
  let present = false;
  try {
    const st = fs.lstatSync(skillPath);
    isSymlink = st.isSymbolicLink();
    if (isSymlink) symlinkTarget = fs.readlinkSync(skillPath);
    resolvesTo = fs.realpathSync(skillPath);
    present = fs.existsSync(path.join(resolvesTo, 'SKILL.md'));
  } catch {
    present = false;
  }
  let bodyBytes: number | null = null;
  let bodyTruncated: boolean | null = null;
  let frontmatterFields: string[] = [];
  if (resolvesTo) {
    const skillMd = path.join(resolvesTo, 'SKILL.md');
    if (fs.existsSync(skillMd)) {
      const raw = fs.readFileSync(skillMd, 'utf8');
      const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
      const body = fm ? raw.slice(fm[0].length) : raw;
      bodyBytes = Buffer.byteLength(body, 'utf8');
      bodyTruncated = limitBytes === null ? null : bodyBytes > limitBytes;
      if (fm) {
        frontmatterFields = fm[1]
          .split('\n')
          .map((l) => l.match(/^([A-Za-z0-9_-]+)\s*:/)?.[1])
          .filter((x): x is string => Boolean(x));
      }
    }
  }
  return {
    name: SKILL_NAME,
    path: skillPath,
    present,
    isSymlink,
    symlinkTarget,
    resolvesTo,
    bodyBytes,
    bodyTruncated,
    frontmatterFields,
  };
}

interface ExpandReading {
  expanded: boolean;
  logLine: string | null;
  status: string | null;
  exit: number | null;
  unauthenticated: boolean;
  logPath: string;
}

/**
 * Run ONE `agy --print` invocation of `/<skillName>` and read the loader's own expansion record.
 * The log file is the evidence; the model's prose is deliberately ignored.
 */
function runSlashExpansion(opts: {
  agyPath: string;
  workspace: string;
  cwd: string;
  skillName: string;
  promptSuffix: string;
  timeoutSec: number;
}): ExpandReading {
  const logPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agy-compat-log-')), 'agy.log');
  const prompt = `/${opts.skillName} ${opts.promptSuffix}`;
  const r = run(
    opts.agyPath,
    [
      '--output-format',
      'json',
      '--print-timeout',
      `${Math.max(15, Math.floor(opts.timeoutSec / 2))}s`,
      '--sandbox',
      '--log-file',
      logPath,
      `-p=${prompt}`,
    ],
    { cwd: opts.cwd, timeoutMs: opts.timeoutSec * 1000 },
  );
  let logText = '';
  try {
    logText = fs.readFileSync(logPath, 'utf8');
  } catch {
    logText = '';
  }
  const line = logText
    .split('\n')
    .find((l) => l.includes('expanded slash command') && l.includes(`"${opts.skillName}"`) && l.includes('(skill)'));
  let status: string | null = null;
  try {
    status = JSON.parse(r.stdout.trim()).status ?? null;
  } catch {
    status = null;
  }
  const unauthenticated =
    /authentication failed|Authentication required|not authenticated/i.test(r.stdout + r.stderr) &&
    status !== 'SUCCESS';
  return {
    expanded: Boolean(line),
    logLine: line ? line.trim() : null,
    status,
    exit: r.status,
    unauthenticated,
    logPath,
  };
}

/**
 * A genuine, minimal, SUPPORTED skill: proves the instrument can see a working skill at all.
 *
 * The control workspace is a GIT repository on purpose. Measured on agy 1.5.22: `.agents/skills` is
 * resolved from the WORKSPACE root, which is the enclosing git root — run from `nested/dir` inside a
 * git repository the skill expands, while the same layout in a plain (non-git) temp tree does not
 * (the workspace root is then simply the cwd). Building the control without a git root would make
 * the control fail for a reason that has nothing to do with skill support.
 */
function makeControlWorkspace(): { root: string; cwd: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-compat-control-'));
  spawnSync('git', ['init', '-q', root], { encoding: 'utf8' });
  const skillDir = path.join(root, '.agents', 'skills', CONTROL_SKILL_NAME);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, 'SKILL.md'),
    [
      '---',
      `name: ${CONTROL_SKILL_NAME}`,
      `description: Probe-only control skill. Use only when the prompt explicitly names ${CONTROL_SKILL_NAME}.`,
      '---',
      '',
      `# ${CONTROL_SKILL_NAME}`,
      '',
      `Reply with exactly: ${CONTROL_TOKEN}`,
      '',
    ].join('\n'),
  );
  const cwd = path.join(root, 'nested', 'dir');
  fs.mkdirSync(cwd, { recursive: true });
  return { root, cwd };
}

/** Find a nested directory inside `workspace` to prove workspace-root (not cwd) resolution. */
function nestedCwd(workspace: string): string {
  const candidate = path.join(workspace, 'packages', 'quay', 'src');
  return fs.existsSync(candidate) ? candidate : workspace;
}

function validatePackaging(opts: { agyPath: string; workspace: string; timeoutSec: number }): {
  check: CheckResult;
  findings: Array<{ severity: string; file: string; message: string }>;
} {
  const pluginRoot = path.join(opts.workspace, 'plugin', 'agy');
  if (!fs.existsSync(path.join(pluginRoot, 'plugin.json'))) {
    return {
      check: { state: 'failed', detail: `no agy plugin manifest at ${path.join(pluginRoot, 'plugin.json')}` },
      findings: [],
    };
  }
  const r = run(opts.agyPath, ['plugin', 'validate', '--strict', '--json', pluginRoot], {
    timeoutMs: opts.timeoutSec * 1000,
  });
  let findings: Array<{ severity: string; file: string; message: string }> = [];
  try {
    const parsed = JSON.parse(r.stdout);
    findings = Array.isArray(parsed.findings) ? parsed.findings : [];
  } catch {
    return {
      check: {
        state: 'not-evaluated',
        detail: `validator produced unparseable output (exit ${r.status}): ${(r.stdout + r.stderr).slice(0, 300)}`,
      },
      findings,
    };
  }
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  return {
    check: {
      state: r.status === 0 ? 'passed' : 'failed',
      detail:
        r.status === 0
          ? `agy plugin validate --strict passed (${findings.length} note(s))`
          : `agy plugin validate --strict failed: ${errors} error(s), ${warnings} warning(s)`,
      evidence: { exit: r.status, findings },
    },
    findings,
  };
}

export function probe(args: Args): CompatReport {
  const observations: string[] = [];
  const notEvaluatedReasons: string[] = [];
  const version = readVersion(args.agyPath);
  // The limit is measured BEFORE the bodies are judged: every truncation reading below compares
  // against THIS run's measurement, never against the declaration's constant.
  const limitReading: SkillBodyLimitReading = version.found
    ? measureSkillBodyLimit(args.agyPath, version.version, args.timeoutSec)
    : {
        limitBytes: null,
        measuredOn: null,
        boundary: null,
        reason: `agy not found at "${args.agyPath}" — the skill-body limit cannot be measured`,
      };
  if (limitReading.limitBytes === null && limitReading.reason) notEvaluatedReasons.push(limitReading.reason);
  const skill = readSkill(args.workspace, limitReading.limitBytes);
  const declared = readPortableSkills(args.workspace);
  const portfolio = readSkillPortfolio(args.workspace, declared.names, limitReading.limitBytes);

  const report: CompatReport = {
    probe: 'agy-compat-probe',
    generatedAt: new Date().toISOString(),
    agy: { found: version.found, path: version.found ? args.agyPath : null, version: version.version, rawVersion: version.raw },
    workspace: args.workspace,
    skill,
    declaredSkills: declared.names,
    skillPortfolio: portfolio,
    checks: {
      discovery: { state: 'not-evaluated', detail: 'not run' },
      positiveControl: { state: 'not-evaluated', detail: 'not run' },
      packaging: { state: 'not-evaluated', detail: 'not run' },
      packageSkills: { state: 'not-evaluated', detail: 'not run' },
      skillBodyLimit: buildSkillBodyLimitCheck(limitReading, portfolio, version.version),
    },
    observations,
    verdict: 'not-evaluated',
    notEvaluatedReasons,
  };

  // ── the DECLARED set vs the PACKAGE (a pure filesystem reading; no CLI needed) ─────────────────
  // This is the reading the 1/12-on-disk defect produced no signal for: the probe used to judge one
  // hard-coded skill name, so a package that carried only that one skill looked healthy.
  if (declared.error) {
    report.checks.packageSkills = { state: 'not-evaluated', detail: declared.error };
    notEvaluatedReasons.push(`${declared.error} — the declared portable set is unreadable, so package coverage cannot be judged`);
  } else {
    const perSkill = Object.fromEntries(portfolio.map((s) => [s.name, s.verdict]));
    const incompatible = portfolio.filter((s) => s.verdict === 'incompatible').map((s) => s.name);
    const notEvaluated = portfolio.filter((s) => s.verdict === 'not-evaluated').map((s) => s.name);
    const absentFromPackage = portfolio.filter((s) => !s.packagePresent).map((s) => s.name);
    const absentFromWorkspace = portfolio.filter((s) => !s.workspacePresent).map((s) => s.name);
    const oversized = portfolio.filter((s) => s.bodyTruncated).map((s) => s.name);
    report.checks.packageSkills =
      incompatible.length > 0
        ? {
            state: 'failed',
            detail:
              `plugin/agy/skills/ carries ${portfolio.length - absentFromPackage.length}/${portfolio.length} declared skills` +
              (absentFromPackage.length > 0 ? `; missing: ${absentFromPackage.join(', ')}` : '') +
              (oversized.length > 0 ? `; over the measured ${limitReading.limitBytes}-byte body limit: ${oversized.join(', ')}` : ''),
            evidence: { declared: portfolio.length, absent: absentFromPackage, oversized, absentFromWorkspace, perSkill },
          }
        : notEvaluated.length > 0
          ? {
              state: 'not-evaluated',
              detail: `${portfolio.length - notEvaluated.length}/${portfolio.length} declared skills judged; ${notEvaluated.join(', ')} could not be measured`,
              evidence: { declared: portfolio.length, notEvaluated, absentFromWorkspace, perSkill },
            }
          : {
              state: 'passed',
              detail: `plugin/agy/skills/ carries all ${portfolio.length} declared portable skills, each with a verdict`,
              evidence: { declared: portfolio.length, delivered: portfolio.length, absentFromWorkspace, perSkill },
            };
    if (absentFromWorkspace.length > 0) {
      observations.push(
        `workspace overlay .agents/skills/ carries ${portfolio.length - absentFromWorkspace.length}/${portfolio.length} declared skills (absent: ${absentFromWorkspace.join(', ')}) — the PACKAGE is the delivery surface for agy; the overlay is this repo's own dev convenience`,
      );
    }
    for (const s of portfolio.filter((x) => x.bodyTruncated)) {
      observations.push(`${s.name}: body ${s.bodyBytes} bytes exceeds agy's measured ${limitReading.limitBytes}-byte load limit (the tail is not in the model's context)`);
    }
  }

  if (!version.found) {
    notEvaluatedReasons.push(`agy not found at "${args.agyPath}" — nothing about skill compatibility can be measured`);
    report.checks.discovery.detail = 'agy missing';
    report.checks.positiveControl.detail = 'agy missing';
    report.checks.packaging.detail = 'agy missing';
    return report;
  }
  if (!version.version) {
    notEvaluatedReasons.push('agy --version produced no parseable semver');
  }

  if (skill.isSymlink) {
    observations.push(
      `skill directory is a symlink (${skill.symlinkTarget}) — sharing the canonical policy instead of copying it; agy resolves it to ${skill.resolvesTo}`,
    );
  }
  if (skill.bodyTruncated) {
    observations.push(
      `skill body is ${skill.bodyBytes} bytes; agy loads only the first ${limitReading.limitBytes} (the tail is not in the model's context)`,
    );
  }
  if (skill.frontmatterFields.length) {
    observations.push(`frontmatter fields offered to agy: ${skill.frontmatterFields.join(', ')}`);
  }

  // Packaging is measured even when the live round-trip is skipped: it is a pure CLI reading.
  const packaging = validatePackaging({ agyPath: args.agyPath, workspace: args.workspace, timeoutSec: args.timeoutSec });
  report.checks.packaging = packaging.check;
  for (const f of packaging.findings) {
    if (f.severity !== 'note') observations.push(`validator ${f.severity} (${f.file}): ${f.message.split('\n')[0]}`);
  }

  if (!args.live) {
    notEvaluatedReasons.push('--no-live: neither discovery nor the positive control was run');
    report.checks.discovery.detail = '--no-live';
    report.checks.positiveControl.detail = '--no-live';
    return report;
  }

  // ── positive control FIRST: if a genuinely supported skill is not expanded, the instrument is
  //    broken and the real-skill reading below would be meaningless (hard rule 4c — a judge with no
  //    true-sample dry run cannot tell "absent" from "blind").
  const control = makeControlWorkspace();
  let controlReading: ExpandReading | null = null;
  try {
    controlReading = runSlashExpansion({
      agyPath: args.agyPath,
      workspace: control.root,
      cwd: control.cwd,
      skillName: CONTROL_SKILL_NAME,
      promptSuffix: 'Take no other action.',
      timeoutSec: args.timeoutSec,
    });
  } finally {
    fs.rmSync(control.root, { recursive: true, force: true });
  }

  if (controlReading?.unauthenticated) {
    notEvaluatedReasons.push('agy is not authenticated (print mode requires a signed-in account) — no live reading');
    report.checks.positiveControl = { state: 'not-evaluated', detail: 'agy not authenticated', evidence: { exit: controlReading.exit } };
    report.checks.discovery = { state: 'not-evaluated', detail: 'agy not authenticated' };
    return report;
  }
  report.checks.positiveControl = controlReading?.expanded
    ? {
        state: 'passed',
        detail: 'a genuine supported control skill was discovered and expanded (instrument proven live)',
        evidence: { logLine: controlReading.logLine, status: controlReading.status, exit: controlReading.exit },
      }
    : {
        state: 'failed',
        detail: `control skill ${CONTROL_SKILL_NAME} was NOT expanded — the probe cannot see supported skills, so no compatible verdict is possible (exit ${controlReading?.exit ?? 'null'}, log ${controlReading?.logPath ?? 'missing'})`,
        evidence: { exit: controlReading?.exit ?? null, logPath: controlReading?.logPath ?? null },
      };

  // ── the real skill, from a NESTED cwd (the workspace root, not the cwd, is what agy resolves).
  const realReading = runSlashExpansion({
    agyPath: args.agyPath,
    workspace: args.workspace,
    cwd: nestedCwd(args.workspace),
    skillName: SKILL_NAME,
    promptSuffix: 'Reply with exactly SKILL_LOADED and take no other action.',
    timeoutSec: args.timeoutSec,
  });
  if (realReading.unauthenticated) {
    report.checks.discovery = { state: 'not-evaluated', detail: 'agy not authenticated during the real-skill run' };
    notEvaluatedReasons.push('agy not authenticated during the real-skill run');
  } else if (realReading.expanded) {
    report.checks.discovery = {
      state: 'passed',
      detail: `the existing ${SKILL_NAME} skill was discovered and expanded from a nested cwd`,
      evidence: { logLine: realReading.logLine, status: realReading.status, exit: realReading.exit, cwd: nestedCwd(args.workspace) },
    };
    observations.push(
      `agy resolves .agents/skills from the WORKSPACE root (the enclosing git root), not the cwd — measured from ${nestedCwd(args.workspace)}`,
    );
  } else {
    report.checks.discovery = {
      state: 'failed',
      detail: `agy did not expand /${SKILL_NAME} (exit ${realReading.exit}, status ${realReading.status ?? 'null'})`,
      evidence: { exit: realReading.exit, status: realReading.status, logPath: realReading.logPath },
    };
  }

  const states = Object.values(report.checks).map((c) => c.state);
  report.verdict = states.every((s) => s === 'passed')
    ? 'compatible'
    : states.includes('failed')
      ? 'incompatible'
      : 'not-evaluated';
  if (report.verdict === 'not-evaluated' && notEvaluatedReasons.length === 0) {
    notEvaluatedReasons.push('one or more checks could not be evaluated');
  }
  return report;
}

function printHuman(r: CompatReport): void {
  const out = (s: string) => process.stdout.write(`${s}\n`);
  out(`=== agy-compat-probe (agy ${r.agy.version ?? 'not found'}) ===`);
  out(`workspace: ${r.workspace}`);
  out(`live target skill: ${r.skill.path}${r.skill.isSymlink ? ` -> ${r.skill.symlinkTarget}` : ''}`);
  out(`  present=${r.skill.present} body=${r.skill.bodyBytes ?? '?'}B truncated=${r.skill.bodyTruncated}`);
  out(`declared portable set (${r.declaredSkills.length}): ${r.declaredSkills.join(' ') || '(unreadable)'}`);
  for (const s of r.skillPortfolio) {
    out(`  ${s.verdict.toUpperCase().padEnd(14)} ${s.name}  ${s.packagePresent ? 'pkg' : 'MISSING-PKG'} / ${s.workspacePresent ? 'workspace' : 'no-workspace'}  body=${s.bodyBytes ?? '?'}B${s.bodyTruncated ? ' (TRUNCATED)' : ''}`);
    for (const reason of s.reasons) out(`       — ${reason}`);
  }
  for (const [name, c] of Object.entries(r.checks)) out(`${c.state === 'passed' ? 'PASS' : c.state === 'failed' ? 'FAIL' : 'SKIP'} ${name}: ${c.detail}`);
  const limitEvidence = r.checks.skillBodyLimit.evidence as
    | { limitBytes?: number | null; measuredOn?: { agyVersion: string | null; date: string } | null; perSkill?: Array<{ name: string; bytes: number | null; headroomBytes: number | null }> }
    | undefined;
  if (limitEvidence?.limitBytes != null) {
    out(`skill body limit: ${limitEvidence.limitBytes} B (measured on agy ${limitEvidence.measuredOn?.agyVersion ?? '?'}, ${limitEvidence.measuredOn?.date ?? '?'})`);
    for (const s of limitEvidence.perSkill ?? []) {
      out(`  ${s.name}: body=${s.bytes ?? '?'}B headroom=${s.headroomBytes ?? '?'}B`);
    }
  } else if (limitEvidence) {
    out('skill body limit: NOT MEASURED (see the skillBodyLimit check)');
  }
  for (const o of r.observations) out(`note: ${o}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} ===`);
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const report = probe(args);
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else printHuman(report);
  process.exit(report.verdict === 'compatible' ? 0 : report.verdict === 'incompatible' ? 1 : 3);
}

main();
