#!/usr/bin/env node --experimental-strip-types
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/agy-compat-probe.ts
import fs from "node:fs";
import os from "node:os";
import path2 from "node:path";
import { spawnSync } from "node:child_process";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
import path from "node:path";
function helpExit(usage) {
  process.stdout.write(usage.endsWith("\n") ? usage : usage + "\n");
  process.exit(0);
}
function parseArgs(argv, spec) {
  const result = { args: [], flags: {} };
  const raw = argv.slice(2);
  const flagDefs = spec.flags || {};
  const unknownMode = spec.unknown ?? (spec.strict ? "reject" : "accept");
  const scriptName = path.basename(argv[1] || "script");
  if (raw.includes("--help") || raw.includes("-h")) {
    if (spec.help === "return") {
      result.help = true;
      return result;
    }
    helpExit(`usage: ${scriptName} ${spec.usage}`);
  }
  const usageError = (message) => {
    if (spec.errors === "return") {
      result.error = message;
      return result;
    }
    console.error(message);
    process.exit(2);
  };
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    if (a.startsWith("--")) {
      const eqIdx = a.indexOf("=");
      const name = eqIdx >= 0 ? a.slice(2, eqIdx) : a.slice(2);
      const def = flagDefs[name];
      if (!def && unknownMode === "reject") return usageError(`unknown argument: --${name}`);
      if (!def && unknownMode === "skip") continue;
      if (def?.type === "boolean") {
        result.flags[name] = true;
      } else if (def?.type === "string[]") {
        if (!result.lists) result.lists = {};
        const list = result.lists[name] ??= [];
        if (eqIdx >= 0) list.push(a.slice(eqIdx + 1));
        else if (def.greedy) {
          while (i + 1 < raw.length && !raw[i + 1].startsWith("--")) list.push(raw[++i]);
        } else if (i + 1 < raw.length) list.push(raw[++i]);
      } else if (eqIdx >= 0) {
        result.flags[name] = a.slice(eqIdx + 1);
      } else if (i + 1 < raw.length) {
        result.flags[name] = raw[++i];
      } else {
        result.flags[name] = "";
      }
    } else {
      result.args.push(a);
    }
  }
  const minArgs = spec.minArgs ?? 1;
  if (result.args.length < minArgs) {
    return usageError(`Usage: ${scriptName} ${spec.usage}`);
  }
  return result;
}
function stringFlag(flags, name) {
  const value = flags[name];
  return typeof value === "string" ? value : void 0;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/agy-compat-probe.ts
var SKILL_NAME = "quay-task-operator";
var CONTROL_SKILL_NAME = "agy-compat-control";
var CONTROL_TOKEN = "AGY_COMPAT_CONTROL";
var LIMIT_PROBE_BODY_BYTES = 2e5;
function parseArgs2(argv) {
  const repoRoot = path2.resolve(path2.dirname(new URL(import.meta.url).pathname), "..", "..");
  const parsed = parseArgs(["node", "agy-compat-probe", ...argv], {
    minArgs: 0,
    usage: "[--json] [--workspace <dir>] [--agy <path>] [--no-live] [--timeout <seconds>]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      json: { type: "boolean" },
      "no-live": { type: "boolean" },
      workspace: { type: "string" },
      agy: { type: "string" },
      timeout: { type: "string" }
    }
  });
  if (parsed.help) {
    printUsage();
    process.exit(0);
  }
  const usageError = parsed.error?.replace(/^unknown argument: /, "unknown argument ") ?? (parsed.args.length > 0 ? `unknown argument ${parsed.args[0]}` : void 0);
  if (usageError) {
    process.stderr.write(`agy-compat-probe: ${usageError}
`);
    printUsage();
    process.exit(2);
  }
  const workspace = stringFlag(parsed.flags, "workspace");
  const agyPath = stringFlag(parsed.flags, "agy");
  const timeout = stringFlag(parsed.flags, "timeout");
  return {
    json: parsed.flags.json === true,
    workspace: workspace === void 0 ? repoRoot : path2.resolve(workspace),
    agyPath: agyPath ? agyPath : "agy",
    live: parsed.flags["no-live"] !== true,
    timeoutSec: timeout ? Number(timeout) : 120
  };
}
function printUsage() {
  process.stdout.write(
    "Usage: node --experimental-strip-types plugin/scripts/agy-compat-probe.ts [--json] [--workspace <dir>] [--agy <path>] [--no-live] [--timeout <seconds>]\n  Exit: 0 compatible \xB7 1 incompatible \xB7 3 not-evaluated (agy missing / no reading obtained)\n"
  );
}
function run(cmd, args, opts) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: "utf8",
    timeout: opts.timeoutMs ?? 12e4,
    maxBuffer: 64 * 1024 * 1024,
    env: process.env
  });
  return {
    status: r.status,
    signal: r.signal,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
    error: r.error ? String(r.error.code ?? r.error) : void 0
  };
}
function readVersion(agyPath) {
  const r = run(agyPath, ["--version"], { timeoutMs: 3e4 });
  if (r.error === "ENOENT" || r.status !== 0 && !r.stdout.trim()) {
    return { found: false, version: null, raw: null };
  }
  const raw = r.stdout.trim();
  const m = raw.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
  return { found: true, version: m ? m[0] : null, raw: raw || null };
}
function readPortableSkills(workspace) {
  const hostsPath = path2.join(workspace, "plugin", "hosts.json");
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(hostsPath, "utf8"));
  } catch (err) {
    return { names: [], error: `${hostsPath} unreadable/unparsable: ${err.message}` };
  }
  const entries = Array.isArray(parsed?.portableSkills) ? parsed.portableSkills : null;
  if (!entries) return { names: [], error: `${hostsPath}: portableSkills is not an array` };
  const names = entries.map((e) => typeof e?.name === "string" ? e.name : null).filter((n) => Boolean(n));
  if (names.length === 0) return { names: [], error: `${hostsPath}: portableSkills carries no usable 'name' entry` };
  return { names, error: null };
}
function writeLimitFixture(dir, bodyBytes) {
  const skillDir = path2.join(dir, "skills", "agy-body-limit-fixture");
  fs.mkdirSync(skillDir, { recursive: true });
  const head = "---\nname: agy-body-limit-fixture\ndescription: Controlled fixture used to read the loader body limit. Use only when explicitly named.\n---\n";
  fs.writeFileSync(path2.join(skillDir, "SKILL.md"), `${head}${"A".repeat(bodyBytes)}`);
}
function readTruncationWarning(agyPath, dir, timeoutSec) {
  const r = run(agyPath, ["plugin", "validate", "--json", dir], { timeoutMs: Math.min(timeoutSec, 60) * 1e3 });
  if (r.error) return { state: "error", detail: `${r.error} (exit ${r.status === null ? "null" : r.status})` };
  let parsed;
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    return {
      state: "error",
      detail: `validator produced unparseable output (exit ${r.status}): ${(r.stdout + r.stderr).slice(0, 200)}`
    };
  }
  const findings = Array.isArray(parsed?.findings) ? parsed.findings : [];
  const messages = findings.filter((f) => String(f?.file ?? "").endsWith("SKILL.md")).map((f) => String(f?.message ?? ""));
  const match = messages.map((m) => m.match(/the body is (\d+) bytes; only the first (\d+) are loaded/)).find((m) => Boolean(m));
  if (!match) return { state: "read", warned: false };
  return { state: "read", warned: true, reportedBodyBytes: Number(match[1]), limitBytes: Number(match[2]) };
}
function measureSkillBodyLimit(agyPath, version, timeoutSec) {
  const root = fs.mkdtempSync(path2.join(os.tmpdir(), "agy-body-limit-"));
  const failed = (reason) => ({ limitBytes: null, measuredOn: null, boundary: null, reason });
  try {
    fs.writeFileSync(
      path2.join(root, "plugin.json"),
      JSON.stringify({ name: "agy-body-limit-probe", version: "0.0.0", description: "controlled fixture package" })
    );
    writeLimitFixture(root, LIMIT_PROBE_BODY_BYTES);
    const probe2 = readTruncationWarning(agyPath, root, timeoutSec);
    if (probe2.state === "error") return failed(`the loader validator produced no readable output: ${probe2.detail}`);
    if (!probe2.warned || !probe2.limitBytes) {
      return failed(
        `agy ${version ?? "(unknown version)"} produced no body-limit warning for a ${LIMIT_PROBE_BODY_BYTES}-byte skill body, so the limit is unknown \u2014 the constant in hosts.json cannot stand in for this run`
      );
    }
    if (probe2.reportedBodyBytes !== LIMIT_PROBE_BODY_BYTES) {
      return failed(
        `the validator reported ${probe2.reportedBodyBytes} bytes for a ${LIMIT_PROBE_BODY_BYTES}-byte fixture \u2014 the reading is not about our fixture`
      );
    }
    const limitBytes = probe2.limitBytes;
    writeLimitFixture(root, limitBytes);
    const atLimit = readTruncationWarning(agyPath, root, timeoutSec);
    if (atLimit.state === "error") return failed(`the at-limit boundary fixture produced no readable output: ${atLimit.detail}`);
    if (atLimit.warned) {
      return failed(`a ${limitBytes}-byte body was reported as truncated, so ${limitBytes} is not this version's accepted limit`);
    }
    writeLimitFixture(root, limitBytes + 1);
    const overLimit = readTruncationWarning(agyPath, root, timeoutSec);
    if (overLimit.state === "error") return failed(`the over-limit boundary fixture produced no readable output: ${overLimit.detail}`);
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
        date: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        method: `agy plugin validate --json over controlled boundary fixtures (${LIMIT_PROBE_BODY_BYTES} / ${limitBytes} / ${limitBytes + 1}-byte bodies)`
      },
      boundary: {
        atLimit: { bodyBytes: limitBytes, warned: false },
        overLimit: { bodyBytes: limitBytes + 1, warned: true }
      },
      reason: null
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
function buildSkillBodyLimitCheck(reading, portfolio, version) {
  const perSkill = portfolio.map((s) => ({
    name: s.name,
    bytes: s.bodyBytes,
    headroomBytes: reading.limitBytes === null || s.bodyBytes === null ? null : reading.limitBytes - s.bodyBytes
  }));
  const evidence = {
    limitBytes: reading.limitBytes,
    measuredOn: reading.measuredOn,
    perSkill,
    boundary: reading.boundary
  };
  if (reading.limitBytes === null) {
    return {
      state: "not-evaluated",
      detail: reading.reason ?? "the loader body limit could not be measured on this version",
      evidence
    };
  }
  if (perSkill.length === 0) {
    return {
      state: "not-evaluated",
      detail: "the limit was measured, but no declared skill body could be read \u2014 the per-skill headroom side is unmeasured",
      evidence
    };
  }
  const limit = reading.limitBytes;
  const oversized = perSkill.filter((p) => p.headroomBytes !== null && p.headroomBytes < 0).map((p) => p.name);
  const unmeasured = perSkill.filter((p) => p.bytes === null).map((p) => p.name);
  if (oversized.length > 0) {
    return {
      state: "failed",
      detail: `agy ${version ?? "(unknown version)"} loads only the first ${limit} bytes of a skill body; over it: ${oversized.join(", ")}`,
      evidence
    };
  }
  if (unmeasured.length > 0) {
    return { state: "not-evaluated", detail: `measured limit ${limit} B, but these bodies could not be read: ${unmeasured.join(", ")}`, evidence };
  }
  const headrooms = perSkill.map((p) => p.headroomBytes);
  const minHeadroom = Math.min(...headrooms);
  return {
    state: "passed",
    detail: `agy ${version ?? "(unknown version)"} loads only the first ${limit} bytes of a skill body (measured ${reading.measuredOn?.date ?? "today"} by agy's own validator, boundary ${limit}/${limit + 1} B); ${perSkill.length}/${perSkill.length} declared skills measured, min headroom ${minHeadroom} B`,
    evidence
  };
}
function readSkillPortfolio(workspace, names, limitBytes) {
  return names.map((name) => {
    const workspacePath = path2.join(workspace, ".agents", "skills", name);
    const packagePath = path2.join(workspace, "plugin", "agy", "skills", name);
    let workspacePresent = false;
    let workspaceIsSymlink = false;
    try {
      workspaceIsSymlink = fs.lstatSync(workspacePath).isSymbolicLink();
      workspacePresent = fs.existsSync(path2.join(fs.realpathSync(workspacePath), "SKILL.md"));
    } catch {
      workspacePresent = false;
    }
    let packagePresent = false;
    try {
      packagePresent = fs.existsSync(path2.join(fs.realpathSync(packagePath), "SKILL.md"));
    } catch {
      packagePresent = false;
    }
    const readPath = packagePresent ? packagePath : workspacePath;
    let bodyBytes = null;
    let bodyTruncated = null;
    try {
      const raw = fs.readFileSync(path2.join(fs.realpathSync(readPath), "SKILL.md"), "utf8");
      const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
      bodyBytes = Buffer.byteLength(fm ? raw.slice(fm[0].length) : raw, "utf8");
      bodyTruncated = limitBytes === null ? null : bodyBytes > limitBytes;
    } catch {
      bodyBytes = null;
      bodyTruncated = null;
    }
    return { name, workspacePath, workspacePresent, workspaceIsSymlink, packagePath, packagePresent, bodyBytes, bodyTruncated, ...judgeSkill(name, { packagePresent, bodyBytes, bodyTruncated, workspacePresent }, limitBytes) };
  });
}
function judgeSkill(name, r, limitBytes) {
  const reasons = [];
  if (!r.packagePresent) {
    reasons.push(`${name}: absent from plugin/agy/skills/ \u2014 the package that \`agy plugin install\` delivers does not carry it`);
    if (!r.workspacePresent) reasons.push(`${name}: also absent from the workspace overlay .agents/skills/`);
    return { verdict: "incompatible", reasons };
  }
  if (r.bodyBytes === null) {
    return { verdict: "not-evaluated", reasons: [`${name}: the packaged SKILL.md body could not be read, so its size was not measured`] };
  }
  if (r.bodyTruncated === null) {
    return {
      verdict: "not-evaluated",
      reasons: [
        `${name}: body is ${r.bodyBytes} bytes, but this version's load limit could not be measured \u2014 truncation is unknown, not absent`
      ]
    };
  }
  if (r.bodyTruncated === true) reasons.push(`${name}: body ${r.bodyBytes} bytes exceeds agy's ${limitBytes}-byte measured load limit (the tail never reaches the model)`);
  if (!r.workspacePresent) reasons.push(`${name}: not in the workspace overlay .agents/skills/ (this repo's dev convenience only \u2014 not part of the agy delivery claim)`);
  const incompatible = !r.packagePresent || r.bodyTruncated === true;
  return { verdict: incompatible ? "incompatible" : "compatible", reasons };
}
function readSkill(workspace, limitBytes) {
  const skillPath = path2.join(workspace, ".agents", "skills", SKILL_NAME);
  let isSymlink = false;
  let symlinkTarget = null;
  let resolvesTo = null;
  let present = false;
  try {
    const st = fs.lstatSync(skillPath);
    isSymlink = st.isSymbolicLink();
    if (isSymlink) symlinkTarget = fs.readlinkSync(skillPath);
    resolvesTo = fs.realpathSync(skillPath);
    present = fs.existsSync(path2.join(resolvesTo, "SKILL.md"));
  } catch {
    present = false;
  }
  let bodyBytes = null;
  let bodyTruncated = null;
  let frontmatterFields = [];
  if (resolvesTo) {
    const skillMd = path2.join(resolvesTo, "SKILL.md");
    if (fs.existsSync(skillMd)) {
      const raw = fs.readFileSync(skillMd, "utf8");
      const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
      const body = fm ? raw.slice(fm[0].length) : raw;
      bodyBytes = Buffer.byteLength(body, "utf8");
      bodyTruncated = limitBytes === null ? null : bodyBytes > limitBytes;
      if (fm) {
        frontmatterFields = fm[1].split("\n").map((l) => l.match(/^([A-Za-z0-9_-]+)\s*:/)?.[1]).filter((x) => Boolean(x));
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
    frontmatterFields
  };
}
function runSlashExpansion(opts) {
  const logPath = path2.join(fs.mkdtempSync(path2.join(os.tmpdir(), "agy-compat-log-")), "agy.log");
  const prompt = `/${opts.skillName} ${opts.promptSuffix}`;
  const r = run(
    opts.agyPath,
    [
      "--output-format",
      "json",
      "--print-timeout",
      `${Math.max(15, Math.floor(opts.timeoutSec / 2))}s`,
      "--sandbox",
      "--log-file",
      logPath,
      `-p=${prompt}`
    ],
    { cwd: opts.cwd, timeoutMs: opts.timeoutSec * 1e3 }
  );
  let logText = "";
  try {
    logText = fs.readFileSync(logPath, "utf8");
  } catch {
    logText = "";
  }
  const line = logText.split("\n").find((l) => l.includes("expanded slash command") && l.includes(`"${opts.skillName}"`) && l.includes("(skill)"));
  let status = null;
  try {
    status = JSON.parse(r.stdout.trim()).status ?? null;
  } catch {
    status = null;
  }
  const unauthenticated = /authentication failed|Authentication required|not authenticated/i.test(r.stdout + r.stderr) && status !== "SUCCESS";
  return {
    expanded: Boolean(line),
    logLine: line ? line.trim() : null,
    status,
    exit: r.status,
    unauthenticated,
    logPath
  };
}
function makeControlWorkspace() {
  const root = fs.mkdtempSync(path2.join(os.tmpdir(), "agy-compat-control-"));
  spawnSync("git", ["init", "-q", root], { encoding: "utf8" });
  const skillDir = path2.join(root, ".agents", "skills", CONTROL_SKILL_NAME);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(
    path2.join(skillDir, "SKILL.md"),
    [
      "---",
      `name: ${CONTROL_SKILL_NAME}`,
      `description: Probe-only control skill. Use only when the prompt explicitly names ${CONTROL_SKILL_NAME}.`,
      "---",
      "",
      `# ${CONTROL_SKILL_NAME}`,
      "",
      `Reply with exactly: ${CONTROL_TOKEN}`,
      ""
    ].join("\n")
  );
  const cwd = path2.join(root, "nested", "dir");
  fs.mkdirSync(cwd, { recursive: true });
  return { root, cwd };
}
function nestedCwd(workspace) {
  const candidate = path2.join(workspace, "packages", "quay", "src");
  return fs.existsSync(candidate) ? candidate : workspace;
}
function validatePackaging(opts) {
  const pluginRoot = path2.join(opts.workspace, "plugin", "agy");
  if (!fs.existsSync(path2.join(pluginRoot, "plugin.json"))) {
    return {
      check: { state: "failed", detail: `no agy plugin manifest at ${path2.join(pluginRoot, "plugin.json")}` },
      findings: []
    };
  }
  const r = run(opts.agyPath, ["plugin", "validate", "--strict", "--json", pluginRoot], {
    timeoutMs: opts.timeoutSec * 1e3
  });
  let findings = [];
  try {
    const parsed = JSON.parse(r.stdout);
    findings = Array.isArray(parsed.findings) ? parsed.findings : [];
  } catch {
    return {
      check: {
        state: "not-evaluated",
        detail: `validator produced unparseable output (exit ${r.status}): ${(r.stdout + r.stderr).slice(0, 300)}`
      },
      findings
    };
  }
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  return {
    check: {
      state: r.status === 0 ? "passed" : "failed",
      detail: r.status === 0 ? `agy plugin validate --strict passed (${findings.length} note(s))` : `agy plugin validate --strict failed: ${errors} error(s), ${warnings} warning(s)`,
      evidence: { exit: r.status, findings }
    },
    findings
  };
}
function probe(args) {
  const observations = [];
  const notEvaluatedReasons = [];
  const version = readVersion(args.agyPath);
  const limitReading = version.found ? measureSkillBodyLimit(args.agyPath, version.version, args.timeoutSec) : {
    limitBytes: null,
    measuredOn: null,
    boundary: null,
    reason: `agy not found at "${args.agyPath}" \u2014 the skill-body limit cannot be measured`
  };
  if (limitReading.limitBytes === null && limitReading.reason) notEvaluatedReasons.push(limitReading.reason);
  const skill = readSkill(args.workspace, limitReading.limitBytes);
  const declared = readPortableSkills(args.workspace);
  const portfolio = readSkillPortfolio(args.workspace, declared.names, limitReading.limitBytes);
  const report = {
    probe: "agy-compat-probe",
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    agy: { found: version.found, path: version.found ? args.agyPath : null, version: version.version, rawVersion: version.raw },
    workspace: args.workspace,
    skill,
    declaredSkills: declared.names,
    skillPortfolio: portfolio,
    checks: {
      discovery: { state: "not-evaluated", detail: "not run" },
      positiveControl: { state: "not-evaluated", detail: "not run" },
      packaging: { state: "not-evaluated", detail: "not run" },
      packageSkills: { state: "not-evaluated", detail: "not run" },
      skillBodyLimit: buildSkillBodyLimitCheck(limitReading, portfolio, version.version)
    },
    observations,
    verdict: "not-evaluated",
    notEvaluatedReasons
  };
  if (declared.error) {
    report.checks.packageSkills = { state: "not-evaluated", detail: declared.error };
    notEvaluatedReasons.push(`${declared.error} \u2014 the declared portable set is unreadable, so package coverage cannot be judged`);
  } else {
    const perSkill = Object.fromEntries(portfolio.map((s) => [s.name, s.verdict]));
    const incompatible = portfolio.filter((s) => s.verdict === "incompatible").map((s) => s.name);
    const notEvaluated = portfolio.filter((s) => s.verdict === "not-evaluated").map((s) => s.name);
    const absentFromPackage = portfolio.filter((s) => !s.packagePresent).map((s) => s.name);
    const absentFromWorkspace = portfolio.filter((s) => !s.workspacePresent).map((s) => s.name);
    const oversized = portfolio.filter((s) => s.bodyTruncated).map((s) => s.name);
    report.checks.packageSkills = incompatible.length > 0 ? {
      state: "failed",
      detail: `plugin/agy/skills/ carries ${portfolio.length - absentFromPackage.length}/${portfolio.length} declared skills` + (absentFromPackage.length > 0 ? `; missing: ${absentFromPackage.join(", ")}` : "") + (oversized.length > 0 ? `; over the measured ${limitReading.limitBytes}-byte body limit: ${oversized.join(", ")}` : ""),
      evidence: { declared: portfolio.length, absent: absentFromPackage, oversized, absentFromWorkspace, perSkill }
    } : notEvaluated.length > 0 ? {
      state: "not-evaluated",
      detail: `${portfolio.length - notEvaluated.length}/${portfolio.length} declared skills judged; ${notEvaluated.join(", ")} could not be measured`,
      evidence: { declared: portfolio.length, notEvaluated, absentFromWorkspace, perSkill }
    } : {
      state: "passed",
      detail: `plugin/agy/skills/ carries all ${portfolio.length} declared portable skills, each with a verdict`,
      evidence: { declared: portfolio.length, delivered: portfolio.length, absentFromWorkspace, perSkill }
    };
    if (absentFromWorkspace.length > 0) {
      observations.push(
        `workspace overlay .agents/skills/ carries ${portfolio.length - absentFromWorkspace.length}/${portfolio.length} declared skills (absent: ${absentFromWorkspace.join(", ")}) \u2014 the PACKAGE is the delivery surface for agy; the overlay is this repo's own dev convenience`
      );
    }
    for (const s of portfolio.filter((x) => x.bodyTruncated)) {
      observations.push(`${s.name}: body ${s.bodyBytes} bytes exceeds agy's measured ${limitReading.limitBytes}-byte load limit (the tail is not in the model's context)`);
    }
  }
  if (!version.found) {
    notEvaluatedReasons.push(`agy not found at "${args.agyPath}" \u2014 nothing about skill compatibility can be measured`);
    report.checks.discovery.detail = "agy missing";
    report.checks.positiveControl.detail = "agy missing";
    report.checks.packaging.detail = "agy missing";
    return report;
  }
  if (!version.version) {
    notEvaluatedReasons.push("agy --version produced no parseable semver");
  }
  if (skill.isSymlink) {
    observations.push(
      `skill directory is a symlink (${skill.symlinkTarget}) \u2014 sharing the canonical policy instead of copying it; agy resolves it to ${skill.resolvesTo}`
    );
  }
  if (skill.bodyTruncated) {
    observations.push(
      `skill body is ${skill.bodyBytes} bytes; agy loads only the first ${limitReading.limitBytes} (the tail is not in the model's context)`
    );
  }
  if (skill.frontmatterFields.length) {
    observations.push(`frontmatter fields offered to agy: ${skill.frontmatterFields.join(", ")}`);
  }
  const packaging = validatePackaging({ agyPath: args.agyPath, workspace: args.workspace, timeoutSec: args.timeoutSec });
  report.checks.packaging = packaging.check;
  for (const f of packaging.findings) {
    if (f.severity !== "note") observations.push(`validator ${f.severity} (${f.file}): ${f.message.split("\n")[0]}`);
  }
  if (!args.live) {
    notEvaluatedReasons.push("--no-live: neither discovery nor the positive control was run");
    report.checks.discovery.detail = "--no-live";
    report.checks.positiveControl.detail = "--no-live";
    return report;
  }
  const control = makeControlWorkspace();
  let controlReading = null;
  try {
    controlReading = runSlashExpansion({
      agyPath: args.agyPath,
      workspace: control.root,
      cwd: control.cwd,
      skillName: CONTROL_SKILL_NAME,
      promptSuffix: "Take no other action.",
      timeoutSec: args.timeoutSec
    });
  } finally {
    fs.rmSync(control.root, { recursive: true, force: true });
  }
  if (controlReading?.unauthenticated) {
    notEvaluatedReasons.push("agy is not authenticated (print mode requires a signed-in account) \u2014 no live reading");
    report.checks.positiveControl = { state: "not-evaluated", detail: "agy not authenticated", evidence: { exit: controlReading.exit } };
    report.checks.discovery = { state: "not-evaluated", detail: "agy not authenticated" };
    return report;
  }
  report.checks.positiveControl = controlReading?.expanded ? {
    state: "passed",
    detail: "a genuine supported control skill was discovered and expanded (instrument proven live)",
    evidence: { logLine: controlReading.logLine, status: controlReading.status, exit: controlReading.exit }
  } : {
    state: "failed",
    detail: `control skill ${CONTROL_SKILL_NAME} was NOT expanded \u2014 the probe cannot see supported skills, so no compatible verdict is possible (exit ${controlReading?.exit ?? "null"}, log ${controlReading?.logPath ?? "missing"})`,
    evidence: { exit: controlReading?.exit ?? null, logPath: controlReading?.logPath ?? null }
  };
  const realReading = runSlashExpansion({
    agyPath: args.agyPath,
    workspace: args.workspace,
    cwd: nestedCwd(args.workspace),
    skillName: SKILL_NAME,
    promptSuffix: "Reply with exactly SKILL_LOADED and take no other action.",
    timeoutSec: args.timeoutSec
  });
  if (realReading.unauthenticated) {
    report.checks.discovery = { state: "not-evaluated", detail: "agy not authenticated during the real-skill run" };
    notEvaluatedReasons.push("agy not authenticated during the real-skill run");
  } else if (realReading.expanded) {
    report.checks.discovery = {
      state: "passed",
      detail: `the existing ${SKILL_NAME} skill was discovered and expanded from a nested cwd`,
      evidence: { logLine: realReading.logLine, status: realReading.status, exit: realReading.exit, cwd: nestedCwd(args.workspace) }
    };
    observations.push(
      `agy resolves .agents/skills from the WORKSPACE root (the enclosing git root), not the cwd \u2014 measured from ${nestedCwd(args.workspace)}`
    );
  } else {
    report.checks.discovery = {
      state: "failed",
      detail: `agy did not expand /${SKILL_NAME} (exit ${realReading.exit}, status ${realReading.status ?? "null"})`,
      evidence: { exit: realReading.exit, status: realReading.status, logPath: realReading.logPath }
    };
  }
  const states = Object.values(report.checks).map((c) => c.state);
  report.verdict = states.every((s) => s === "passed") ? "compatible" : states.includes("failed") ? "incompatible" : "not-evaluated";
  if (report.verdict === "not-evaluated" && notEvaluatedReasons.length === 0) {
    notEvaluatedReasons.push("one or more checks could not be evaluated");
  }
  return report;
}
function printHuman(r) {
  const out = (s) => process.stdout.write(`${s}
`);
  out(`=== agy-compat-probe (agy ${r.agy.version ?? "not found"}) ===`);
  out(`workspace: ${r.workspace}`);
  out(`live target skill: ${r.skill.path}${r.skill.isSymlink ? ` -> ${r.skill.symlinkTarget}` : ""}`);
  out(`  present=${r.skill.present} body=${r.skill.bodyBytes ?? "?"}B truncated=${r.skill.bodyTruncated}`);
  out(`declared portable set (${r.declaredSkills.length}): ${r.declaredSkills.join(" ") || "(unreadable)"}`);
  for (const s of r.skillPortfolio) {
    out(`  ${s.verdict.toUpperCase().padEnd(14)} ${s.name}  ${s.packagePresent ? "pkg" : "MISSING-PKG"} / ${s.workspacePresent ? "workspace" : "no-workspace"}  body=${s.bodyBytes ?? "?"}B${s.bodyTruncated ? " (TRUNCATED)" : ""}`);
    for (const reason of s.reasons) out(`       \u2014 ${reason}`);
  }
  for (const [name, c] of Object.entries(r.checks)) out(`${c.state === "passed" ? "PASS" : c.state === "failed" ? "FAIL" : "SKIP"} ${name}: ${c.detail}`);
  const limitEvidence = r.checks.skillBodyLimit.evidence;
  if (limitEvidence?.limitBytes != null) {
    out(`skill body limit: ${limitEvidence.limitBytes} B (measured on agy ${limitEvidence.measuredOn?.agyVersion ?? "?"}, ${limitEvidence.measuredOn?.date ?? "?"})`);
    for (const s of limitEvidence.perSkill ?? []) {
      out(`  ${s.name}: body=${s.bytes ?? "?"}B headroom=${s.headroomBytes ?? "?"}B`);
    }
  } else if (limitEvidence) {
    out("skill body limit: NOT MEASURED (see the skillBodyLimit check)");
  }
  for (const o of r.observations) out(`note: ${o}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} ===`);
}
function main() {
  const args = parseArgs2(process.argv.slice(2));
  const report = probe(args);
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
  else printHuman(report);
  process.exit(report.verdict === "compatible" ? 0 : report.verdict === "incompatible" ? 1 : 3);
}
main();
export {
  probe
};
