import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
import { spawnSync as spawnSync2 } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/git-runner.ts
import { spawnSync } from "node:child_process";
function git(cwd, args, opts = {}) {
  const r = spawnSync("git", ["-C", cwd, "-c", "core.quotepath=false", ...args], {
    encoding: "utf8",
    ...opts.maxBuffer === void 0 ? {} : { maxBuffer: opts.maxBuffer },
    ...opts.timeout === void 0 ? {} : { timeout: opts.timeout }
  });
  return { status: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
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
function flagValue(argv, name) {
  const idx = argv.indexOf(name);
  return idx === -1 ? void 0 : argv[idx + 1];
}
function stringFlag(flags, name) {
  const value = flags[name];
  return typeof value === "string" ? value : void 0;
}
function resolveRoot(rootArg, defaultRoot = process.cwd()) {
  return path.resolve(rootArg ?? defaultRoot);
}
function parseJsonArg(raw, makeError) {
  let s = raw;
  if (s.startsWith("'") && s.endsWith("'")) s = s.slice(1, -1);
  if (s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1);
  try {
    return JSON.parse(s);
  } catch {
    const message = `invalid JSON argument: ${raw}`;
    throw makeError ? makeError("invalid-json", message) : new Error(message);
  }
}
function readFrontmatter(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (e) {
    if (e?.code === "ENOENT") return null;
    throw e;
  }
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const front = {};
  for (const line of m[1].split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx < 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    let value = trimmed.slice(colonIdx + 1).trim();
    if (value === "" || value === "[]" || value === "null") {
      value = value === "null" ? null : value === "[]" ? [] : "";
    } else if (value.startsWith("[") && value.endsWith("]")) {
      value = value.slice(1, -1).split(",").map((s) => s.trim().replace(/^['"]|['"]$/g, ""));
    }
    front[key] = value;
  }
  return front;
}
function readFileSafe(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return "";
  }
}
function readFileOrNull(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}
function readRootRel(root, rel) {
  return readFileSafe(path.join(root, rel));
}
function readJsonLines(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line);
      if (typeof v === "object" && v !== null && !Array.isArray(v)) rows.push(v);
    } catch {
    }
  }
  return rows;
}
function readJsonlLines(file) {
  if (!fs.existsSync(file)) return null;
  const out2 = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out2.push(JSON.parse(line));
    } catch {
      out2.push({ __unparseable: true });
    }
  }
  return out2;
}
function readJsonOrNull(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
function appendJsonlLine(file, entry) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(entry) + "\n");
  } catch {
  }
}
function appendJsonlLineStrict(file, entry) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(entry) + "\n", "utf8");
  return file;
}
function appendJsonlRecords(file, records) {
  if (records.length === 0) return 0;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, records.map((r) => JSON.stringify(r) + "\n").join(""), "utf8");
  return records.length;
}
function norm(s) {
  return s.replace(/`/g, "").replace(/\s+/g, " ").trim();
}
function normalizeRel(p) {
  const parts = String(p).replace(/\\/g, "/").split("/");
  const out2 = [];
  for (const seg of parts) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      out2.pop();
      continue;
    }
    out2.push(seg);
  }
  return out2.join("/");
}
var GLOB_DIALECTS = {
  /** Repo-relative PATH patterns with a real globstar (design-evolution module patterns). */
  path: { starCrossesSlash: false, globstar: "cross", questionMark: "non-slash" },
  /** Ref/branch NAMES: `*` and `?` may both cross `/`; no globstar distinction. */
  branch: { starCrossesSlash: true, globstar: "none", questionMark: "any" },
  /** rsync's own grammar (plugin/shipped-set-rules.txt): neither `*` nor `?` crosses `/`. */
  rsync: { starCrossesSlash: false, globstar: "none", questionMark: "non-slash" },
  /** Milestone `## Touches` globs: `**` crosses AND eats one following `/`; `?` is a LITERAL char. */
  touches: { starCrossesSlash: false, globstar: "cross-and-slash", questionMark: "literal" }
};
var GLOB_LITERAL_METACHARS = "\\^$.|+()[]{}";
function compileGlobPattern(glob, dialect) {
  const g = String(glob);
  let out2 = "^";
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === "*") {
      if (dialect.globstar !== "none" && g[i + 1] === "*") {
        i++;
        if (dialect.globstar === "cross-and-slash" && g[i + 1] === "/") i++;
        out2 += ".*";
      } else {
        out2 += dialect.starCrossesSlash ? ".*" : "[^/]*";
      }
    } else if (ch === "?") {
      out2 += dialect.questionMark === "any" ? "." : dialect.questionMark === "literal" ? "\\?" : "[^/]";
    } else if (GLOB_LITERAL_METACHARS.includes(ch)) {
      out2 += `\\${ch}`;
    } else {
      out2 += ch;
    }
  }
  return new RegExp(`${out2}$`);
}
var MIN_REASON_CHARS = 8;
function reasonIsSubstantive(reason) {
  return typeof reason === "string" && reason.replace(/\s+/g, "").length >= MIN_REASON_CHARS;
}
function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
var VERDICT_EXIT_CODE = {
  pass: 0,
  fail: 1,
  "not-evaluated": 3
};
function verdictExitCode(status) {
  return VERDICT_EXIT_CODE[status];
}
function emitVerdict(verdict, opts = {}) {
  const { json = false, stream = "stdout" } = opts;
  const out2 = stream === "stderr" ? process.stderr : process.stdout;
  if (json) {
    const detail = verdict.detail;
    const base = detail !== null && typeof detail === "object" && !Array.isArray(detail) ? { ...detail } : detail === void 0 ? {} : { detail };
    base.status = verdict.status;
    base.ok = verdict.status === "pass";
    base.message = verdict.message;
    out2.write(JSON.stringify(base) + "\n");
  } else {
    const prefix = verdict.status === "pass" ? "PASS" : verdict.status === "fail" ? "FAIL" : "NOT-EVALUATED";
    out2.write(`${prefix}: ${verdict.message}
`);
  }
  return verdictExitCode(verdict.status);
}
function emitPass(message, detail, opts) {
  return emitVerdict({ status: "pass", message, detail }, opts);
}
function emitFail(message, detail, opts) {
  return emitVerdict({ status: "fail", message, detail }, opts);
}
function emitNotEvaluated(message, detail, opts) {
  return emitVerdict({ status: "not-evaluated", message, detail }, opts);
}
function createAssertionAccumulator() {
  let failures = 0;
  const ok = (cond, msg) => {
    if (cond) {
      emitPass(msg);
      return;
    }
    failures++;
    emitFail(msg, void 0, { stream: "stderr" });
  };
  const report = (summary) => {
    console.log("");
    if (failures > 0) {
      console.error(summary.fail(failures));
      return VERDICT_EXIT_CODE.fail;
    }
    console.log(summary.pass);
    return VERDICT_EXIT_CODE.pass;
  };
  return {
    ok,
    get failures() {
      return failures;
    },
    report
  };
}
function requireArg(value, name) {
  if (value === void 0 || value === null || value === "") {
    console.error(`ERROR: ${name} is required`);
    process.exit(2);
  }
}
function makeCliFail(prefix, asJson) {
  return (msg) => {
    if (asJson) console.log(JSON.stringify({ ok: false, error: msg }));
    else console.error(`${prefix}: ${msg}`);
    return 2;
  };
}
function isDirectEntry(importMeta, argv1, expectedBase) {
  void importMeta;
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}
function isDirectEntrySafe(expectedBase) {
  try {
    return isDirectEntry(void 0, void 0, expectedBase);
  } catch {
    return false;
  }
}
function git2(args, cwd) {
  const r = git(cwd ?? process.cwd(), args, { timeout: 1e4 });
  if (r.status !== 0) {
    return { ok: false, stdout: "", error: r.stderr.trim() || (r.status === -1 ? "git could not be invoked" : `git exited ${r.status}`) };
  }
  return { ok: true, stdout: r.stdout.trim() };
}
function gitLastCommitForPath(cwd, relPath) {
  const result = git2(["log", "-1", "--format=%H", "--", relPath], cwd);
  return result.ok ? result.stdout : "";
}
function deriveBaseCommit(cwd, makeError) {
  const result = git2(["rev-parse", "HEAD"], cwd);
  if (!result.ok) {
    throw makeError(
      "base-commit-unresolved",
      `git rev-parse HEAD failed in ${cwd} \u2014 an unbindable base commit is a validation failure`
    );
  }
  return result.stdout;
}
function serializeSortedJson(value) {
  const source = value;
  const sorted = {};
  for (const key of Object.keys(source).sort()) {
    const v = source[key];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const nested = {};
      for (const k of Object.keys(v).sort()) {
        nested[k] = v[k];
      }
      sorted[key] = nested;
    } else {
      sorted[key] = v;
    }
  }
  return JSON.stringify(sorted);
}
function printJson(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + "\n");
}
function printJsonCompact(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}
function createSelftest(opts) {
  const { flavor, label, verb = "selftest", collectFailures = false, dumpFailuresJson = false } = opts;
  let pass = 0;
  let fail = 0;
  let allPassed = true;
  const failures = [];
  const check = (name, condition, detail) => {
    if (condition) {
      pass++;
      if (flavor !== "counters") console.log(`SELFTEST PASS: ${name} \u2014 ${detail}`);
      return;
    }
    fail++;
    allPassed = false;
    if (flavor === "counters") {
      console.error(`FAIL: ${name}${detail ? ` \u2014 ${detail}` : ""}`);
      return;
    }
    console.error(`SELFTEST FAIL: ${name} \u2014 ${detail}`);
    if (collectFailures) failures.push({ name, detail });
  };
  const report = () => {
    if (flavor === "counters") {
      console.log(`
${label} --${verb}: ${pass} passed, ${fail} failed`);
      return fail === 0;
    }
    if (flavor === "cases-period") {
      if (allPassed) {
        console.log("SELFTEST: all fixture cases PASS.");
        return true;
      }
      console.error("SELFTEST: one or more fixture cases FAILED.");
      return false;
    }
    console.log(`
SELFTEST: ${allPassed ? "all fixture cases PASS" : "SOME FIXTURES FAILED"}`);
    if (dumpFailuresJson && !allPassed) console.log(JSON.stringify({ ok: false, failures }));
    return allPassed;
  };
  return {
    check,
    get pass() {
      return pass;
    },
    get fail() {
      return fail;
    },
    get allPassed() {
      return allPassed;
    },
    get failures() {
      return failures;
    },
    report
  };
}
function cliArgv(cli, args) {
  const stripTypes = cli.endsWith(".ts") ? ["--experimental-strip-types"] : [];
  return [process.execPath, "--no-warnings", ...stripTypes, cli, ...args];
}
function runCli(cli, args, cwd, timeoutMs = 18e4) {
  const argv = cliArgv(cli, args);
  const r = spawnSync2(argv[0], argv.slice(1), { cwd, encoding: "utf8", timeout: timeoutMs });
  return { argv, exit: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function isIsoInstant(v) {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v);
}
function toEpochSeconds(iso) {
  return Math.floor(Date.parse(iso) / 1e3);
}
function out(json, doc) {
  if (json) process.stdout.write(JSON.stringify(doc, null, 2) + "\n");
  else {
    const parts = Object.entries(doc).filter(([, v]) => typeof v !== "object").map(([k, v]) => `${k}=${String(v)}`);
    process.stdout.write(parts.join(" ") + "\n");
    for (const [k, v] of Object.entries(doc)) {
      if (v && typeof v === "object") process.stdout.write(`  ${k}: ${JSON.stringify(v)}
`);
    }
  }
}
function resolveCliPath(explicit, repoRootForDefault) {
  if (explicit) return fs.existsSync(explicit) ? explicit : null;
  const devEntry = path.join(repoRootForDefault, "packages", "quay", "bin", "quay.ts");
  return fs.existsSync(devEntry) ? devEntry : null;
}
var SERVER_STATE_REL = ".quay/server.json";
function readServerCarrier(root) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, SERVER_STATE_REL), "utf8"));
    if (!j || !Array.isArray(j.services) || !Number.isInteger(j.pid)) return null;
    return j;
  } catch {
    return null;
  }
}
function checkerVerdictExitCode(status, noBlock) {
  if (status === "not-evaluated") return 3;
  if (noBlock) return 0;
  return status === "pass" ? 0 : 1;
}
function parseRootJson(argv, name, allowNoBlock) {
  return parseArgs(["node", name, ...argv], {
    minArgs: 0,
    usage: allowNoBlock ? "[--root <dir>] [--json] [--no-block]" : "[--root <dir>] [--json]",
    unknown: "skip",
    flags: {
      root: { type: "string" },
      json: { type: "boolean" },
      ...allowNoBlock ? { "no-block": { type: "boolean" } } : {}
    }
  });
}
function runCheckerCli(argv, spec) {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(spec.helpText.endsWith("\n") ? spec.helpText : `${spec.helpText}
`);
    return 0;
  }
  const parsed = parseRootJson(argv, spec.name, spec.allowNoBlock === true);
  const root = path.resolve(typeof parsed.flags.root === "string" ? parsed.flags.root : spec.defaultRoot);
  const noBlock = spec.allowNoBlock === true && parsed.flags["no-block"] === true;
  const verdict = spec.run(root);
  if (parsed.flags.json === true) {
    process.stdout.write(`${JSON.stringify(verdict.json)}
`);
  } else {
    const toStderr = verdict.status !== "pass" && (spec.failStream ?? "stderr") === "stderr";
    (toStderr ? process.stderr : process.stdout).write(`${verdict.text({ status: verdict.status, noBlock })}
`);
  }
  return checkerVerdictExitCode(verdict.status, noBlock);
}
function runReportCli(argv, spec) {
  const parsed = parseRootJson(argv, spec.name, false);
  const root = typeof parsed.flags.root === "string" ? parsed.flags.root : spec.defaultRoot ?? process.cwd();
  const report = spec.check(root);
  if (parsed.flags.json === true) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
  } else {
    process.stdout.write(
      `${spec.name}: ${report.ok ? "PASS" : "FAIL"} \u2014 ${report.reason}
${spec.render ? spec.render(report) : ""}`
    );
  }
  return report.ok ? 0 : 1;
}
export {
  GLOB_DIALECTS,
  MIN_REASON_CHARS,
  SERVER_STATE_REL,
  VERDICT_EXIT_CODE,
  appendJsonlLine,
  appendJsonlLineStrict,
  appendJsonlRecords,
  checkerVerdictExitCode,
  cliArgv,
  compileGlobPattern,
  createAssertionAccumulator,
  createSelftest,
  deriveBaseCommit,
  emitFail,
  emitNotEvaluated,
  emitPass,
  emitVerdict,
  flagValue,
  git2 as git,
  gitLastCommitForPath,
  helpExit,
  isDirectEntry,
  isDirectEntrySafe,
  isIsoInstant,
  makeCliFail,
  norm,
  normalizeRel,
  out,
  parseArgs,
  parseJsonArg,
  printJson,
  printJsonCompact,
  readFileOrNull,
  readFileSafe,
  readFrontmatter,
  readJsonLines,
  readJsonOrNull,
  readJsonlLines,
  readRootRel,
  readServerCarrier,
  reasonIsSubstantive,
  requireArg,
  resolveCliPath,
  resolveRoot,
  runCheckerCli,
  runCli,
  runReportCli,
  seededRng,
  serializeSortedJson,
  sleep,
  stringFlag,
  toEpochSeconds,
  verdictExitCode
};
