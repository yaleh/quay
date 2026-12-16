#!/usr/bin/env node --experimental-strip-types
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-compat-probe.ts
import fs2 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";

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

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-probe-lib.ts
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path2 from "node:path";
import { spawn, spawnSync } from "node:child_process";
var BLOCKED_MODEL_BASE_URL = "http://127.0.0.1:1";
var MODEL_SESSION_FLAGS = ["-p", "--print", "--acp", "--serve", "--resume", "-c", "--continue"];
var CLI_SUBCOMMANDS = /* @__PURE__ */ new Set(["mcp", "config", "doctor", "plugin", "plugins", "project", "sandbox"]);
function isModelCapableArgv(argv) {
  if (argv.some((a) => MODEL_SESSION_FLAGS.includes(a) || a.startsWith("--print="))) return true;
  const firstPositional = argv.find((a) => !a.startsWith("-"));
  if (firstPositional === void 0) return false;
  return !CLI_SUBCOMMANDS.has(firstPositional);
}
function makeIsolation(prefix = "codebuddy-phase0-") {
  const root = fs.mkdtempSync(path2.join(os.tmpdir(), prefix));
  const homeDir = path2.join(root, "home");
  const configDir = path2.join(root, "config");
  const workspace = path2.join(root, "workspace");
  const nestedCwd = path2.join(workspace, "nested", "deeper");
  for (const dir of [homeDir, configDir, workspace, nestedCwd]) fs.mkdirSync(dir, { recursive: true });
  return { root, homeDir, configDir, workspace, nestedCwd };
}
function removeIsolation(iso) {
  fs.rmSync(iso.root, { recursive: true, force: true });
}
function isolatedEnv(iso, extra = {}) {
  return {
    ...process.env,
    HOME: iso.homeDir,
    CODEBUDDY_CONFIG_DIR: iso.configDir,
    CODEBUDDY_BASE_URL: BLOCKED_MODEL_BASE_URL,
    ...extra
  };
}
function runCodebuddy(opts) {
  const env = isolatedEnv(opts.iso, opts.extraEnv);
  const started = Date.now();
  const r = spawnSync(opts.bin, opts.args, {
    cwd: opts.cwd,
    env,
    encoding: "utf8",
    timeout: opts.timeoutMs,
    maxBuffer: 32 * 1024 * 1024
  });
  const error = r.error ? String(r.error.code ?? r.error.message ?? r.error) : null;
  const stdout = r.stdout ?? "";
  const stderr = r.stderr ?? "";
  const record = recordFor(
    opts,
    env,
    opts.log.length + 1,
    r.status,
    r.signal ?? null,
    error,
    started,
    stdout,
    stderr
  );
  opts.log.push(record);
  return { status: r.status, signal: r.signal ?? null, error, stdout, stderr, record };
}
function recordFor(opts, env, seq, status, signal, error, started, stdout, stderr) {
  return {
    seq,
    at: (/* @__PURE__ */ new Date()).toISOString(),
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
    modelCapable: isModelCapableArgv(opts.args)
  };
}
function parseVersion(raw) {
  const m = raw.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
  return m ? m[0] : null;
}
var HASH_SIZE_LIMIT = 4 * 1024 * 1024;
var WALK_ENTRY_LIMIT = 5e4;
function walkStats(root) {
  const stack = [root];
  let entryCount = 0;
  let maxMtimeMs = null;
  let truncated = false;
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      entryCount += 1;
      if (entryCount > WALK_ENTRY_LIMIT) return { entryCount, maxMtimeMs, truncated: true };
      const p = path2.join(dir, e.name);
      if (e.isDirectory()) {
        stack.push(p);
        continue;
      }
      try {
        const st = fs.statSync(p);
        if (maxMtimeMs === null || st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
      } catch {
      }
    }
  }
  return { entryCount, maxMtimeMs, truncated };
}
function fingerprintPaths(paths) {
  const out = {};
  for (const p of paths) {
    const base = {
      path: p,
      kind: null,
      exists: false,
      size: null,
      mtimeMs: null,
      sha256: null,
      entryCount: null,
      maxMtimeMs: null,
      truncated: false,
      error: null
    };
    let st;
    try {
      st = fs.statSync(p);
    } catch (err) {
      const code = err.code;
      out[p] = { ...base, error: code === "ENOENT" ? null : String(code ?? err.message) };
      continue;
    }
    if (st.isDirectory()) {
      const walk = walkStats(p);
      out[p] = {
        ...base,
        kind: "dir",
        exists: true,
        mtimeMs: Math.round(st.mtimeMs),
        entryCount: walk.entryCount,
        maxMtimeMs: walk.maxMtimeMs === null ? null : Math.round(walk.maxMtimeMs),
        truncated: walk.truncated
      };
      continue;
    }
    let sha256 = null;
    let error = null;
    if (st.size <= HASH_SIZE_LIMIT) {
      try {
        sha256 = crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
      } catch (err) {
        error = String(err.code ?? err.message);
      }
    }
    out[p] = { ...base, kind: "file", exists: true, size: st.size, mtimeMs: Math.round(st.mtimeMs), sha256, error };
  }
  return out;
}
function userConfigPaths(realHome = os.homedir()) {
  const configDir = path2.join(realHome, ".codebuddy");
  return {
    configDir,
    paths: [
      path2.join(configDir, "settings.json"),
      path2.join(configDir, ".mcp.json"),
      path2.join(configDir, ".codebuddy.json"),
      path2.join(realHome, ".codebuddy.json")
    ]
  };
}
function diffFingerprints(before, after) {
  const diffs = [];
  const keys = /* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)]);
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
function readMcpConfigFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    const code = err.code;
    return {
      path: file,
      present: code !== "ENOENT",
      readable: false,
      parseError: code === "ENOENT" ? null : String(code ?? err.message),
      servers: null,
      bytes: null
    };
  }
  try {
    const parsed = JSON.parse(raw);
    const map = parsed && typeof parsed === "object" && parsed.mcpServers && typeof parsed.mcpServers === "object" ? Object.keys(parsed.mcpServers) : [];
    return { path: file, present: true, readable: true, parseError: null, servers: map, bytes: Buffer.byteLength(raw) };
  } catch (err) {
    return {
      path: file,
      present: true,
      readable: true,
      parseError: `not JSON: ${err.message}`,
      servers: null,
      bytes: Buffer.byteLength(raw)
    };
  }
}
function readCurrentUserConfig(realHome = os.homedir()) {
  const { configDir, paths } = userConfigPaths(realHome);
  const reasons = [];
  const files = paths.map(readMcpConfigFile);
  const configDirPresent = fs.existsSync(configDir);
  const unreadable = files.filter((f) => f.present && !f.readable);
  const unparsable = files.filter((f) => f.parseError !== null);
  const servers = [...new Set(files.flatMap((f) => f.servers ?? []))].sort();
  for (const f of unreadable) reasons.push(`${f.path}: present but unreadable (${f.parseError ?? "permission"}) \u2014 its servers are unexamined`);
  for (const f of unparsable) reasons.push(`${f.path}: ${f.parseError} \u2014 its servers are unexamined`);
  if (!configDirPresent && files.every((f) => !f.present)) {
    return { homeDir: realHome, configDir, configDirPresent, files, servers: [], state: "absent", reasons };
  }
  if (unreadable.length > 0 || unparsable.length > 0) {
    return { homeDir: realHome, configDir, configDirPresent, files, servers, state: "not-evaluated", reasons };
  }
  return {
    homeDir: realHome,
    configDir,
    configDirPresent,
    files,
    servers,
    state: servers.length > 0 ? "present-configured" : "present-unconfigured",
    reasons
  };
}
function readLocalScopeServers(configDir, projectDir) {
  const file = path2.join(configDir, ".codebuddy.json");
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    const code = err.code;
    return { path: file, present: code !== "ENOENT", readable: false, parseError: code === "ENOENT" ? null : String(code ?? err.message), servers: null, matchedProject: null, shape: "unreadable" };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { path: file, present: true, readable: true, parseError: `not JSON: ${err.message}`, servers: null, matchedProject: null, shape: "unreadable" };
  }
  if (parsed.projects && typeof parsed.projects === "object") {
    const project = parsed.projects[projectDir];
    const servers = project && project.mcpServers && typeof project.mcpServers === "object" ? Object.keys(project.mcpServers) : [];
    return { path: file, present: true, readable: true, parseError: null, servers, matchedProject: project ? projectDir : null, shape: "per-project" };
  }
  if (parsed.mcpServers && typeof parsed.mcpServers === "object") {
    return { path: file, present: true, readable: true, parseError: null, servers: Object.keys(parsed.mcpServers), matchedProject: projectDir, shape: "flat" };
  }
  return { path: file, present: true, readable: true, parseError: null, servers: [], matchedProject: null, shape: "per-project" };
}
function parseMcpList(stdout, stderr = "") {
  const raw = stderr ? `${stdout}
--- stderr ---
${stderr}` : stdout;
  const text = raw;
  const healthChecked = /Checking MCP server health/i.test(text);
  const noneConfigured = /No MCP servers configured/i.test(text);
  const entries = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    const m = trimmed.match(/^([A-Za-z0-9_.:-]+):\s*(.*)$/);
    if (!m) continue;
    const name = m[1];
    const rest = m[2];
    if (/\bConnected\b/.test(rest) && !/Failed to connect/i.test(rest)) {
      entries.push({ name, commandLine: null, status: "connected", raw: trimmed });
      continue;
    }
    if (/Failed to connect/i.test(rest) || /✗/.test(rest)) {
      const idx = rest.indexOf(" - ");
      entries.push({ name, commandLine: idx >= 0 ? rest.slice(0, idx) : rest, status: "failed-to-connect", raw: trimmed });
      continue;
    }
    if (/Needs approval/i.test(rest)) {
      const idx = rest.indexOf(" - ");
      entries.push({ name, commandLine: idx >= 0 ? rest.slice(0, idx) : rest, status: "needs-approval", raw: trimmed });
      continue;
    }
    entries.push({ name, commandLine: rest, status: "unknown", raw: trimmed });
  }
  for (const e of entries) {
    if (e.commandLine !== null) continue;
    const m = e.raw.match(/^[^:]+:\s*(.*?)\s*-\s*(?:✓|✗)/);
    e.commandLine = m ? m[1] : null;
  }
  const errorText = healthChecked || noneConfigured || entries.length > 0 ? null : text.trim() || null;
  return { healthChecked, noneConfigured, entries, errorText, raw };
}
function findEntry(reading, name) {
  return reading.entries.find((e) => e.name === name) ?? null;
}
var RECORDING_SHIM = `import fs from "node:fs";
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
function writeShim(dir, name, source) {
  const file = path2.join(dir, name);
  fs.writeFileSync(file, source, { mode: 493 });
  return file;
}
function readJsonl(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    const code = err.code;
    return { events: [], missing: code === "ENOENT", error: code === "ENOENT" ? null : String(code ?? err.message) };
  }
  const events = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      events.push({ ev: "unparsable", line: line.slice(0, 200) });
    }
  }
  return { events, missing: false, error: null };
}
function truncate(text, max) {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max)}\u2026 (${t.length} bytes total)`;
}
function sha256File(file) {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}
function verdictFrom(states) {
  if (states.includes("failed")) return "failed";
  if (states.length === 0 || states.includes("not-evaluated")) return "not-evaluated";
  return "passed";
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-compat-probe.ts
var PROBE = "codebuddy-compat-probe";
var SHIM_SERVER_NAME = "phase0-shim";
var LOCAL_SERVER_NAME = "phase0-local";
var PROJECT_SERVER_NAME = "phase0-project";
var NOSPAWN_SERVER_NAME = "phase0-nospawn";
var FAILINIT_SERVER_NAME = "phase0-fail-init";
function parseArgs2(argv) {
  const parsed = parseArgs(["node", PROBE, ...argv], {
    minArgs: 0,
    usage: "[--json] [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      json: { type: "boolean" },
      codebuddy: { type: "string" },
      timeout: { type: "string" },
      "no-live": { type: "boolean" },
      "assert-measured": { type: "boolean" },
      "keep-isolated": { type: "boolean" }
    }
  });
  if (parsed.help) {
    process.stdout.write(usageText());
    process.exit(0);
  }
  const usageError = parsed.error?.replace(/^unknown argument: /, "unknown argument ") ?? (parsed.args.length > 0 ? `unknown argument ${parsed.args[0]}` : void 0);
  if (usageError) {
    process.stderr.write(`${PROBE}: ${usageError}
`);
    process.stdout.write(usageText());
    process.exit(2);
  }
  const bin = stringFlag(parsed.flags, "codebuddy");
  const timeout = stringFlag(parsed.flags, "timeout");
  const timeoutSec = timeout === void 0 ? 120 : Number(timeout);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`${PROBE}: --timeout must be a positive number of seconds
`);
    process.exit(2);
  }
  return {
    json: parsed.flags.json === true,
    bin: bin ? bin : "codebuddy",
    timeoutSec,
    live: parsed.flags["no-live"] !== true,
    assertMeasured: parsed.flags["assert-measured"] === true,
    keepIsolated: parsed.flags["keep-isolated"] === true
  };
}
function usageText() {
  return `Usage: node --experimental-strip-types plugin/scripts/codebuddy-compat-probe.ts [--json] [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated]
  Exit: 0 passed \xB7 1 failed \xB7 3 not-evaluated (missing client / no reading obtained)
`;
}
function emptyScope(scope, configPath, notes = []) {
  return {
    scope,
    configPath,
    written: false,
    writeMethod: "file",
    serversInFile: null,
    observedStatus: null,
    visibleFromNested: null,
    rawLine: null,
    notes
  };
}
function listRunReading(label, cwd, run, reading) {
  return {
    label,
    cwd,
    exit: run.status,
    healthChecked: reading.healthChecked,
    noneConfigured: reading.noneConfigured,
    stdout: truncate(run.stdout, 4e3),
    stderr: truncate(run.stderr, 1e3)
  };
}
function readingFor(reading, name) {
  const entry = findEntry(reading, name);
  return { status: entry ? entry.status : null, rawLine: entry ? entry.raw : null };
}
function probe(args) {
  const realHome = os2.homedir();
  const { configDir: realConfigDir, paths: realConfigPaths } = userConfigPaths(realHome);
  const invocations = [];
  const observations = [];
  const notEvaluatedReasons = [];
  const before = fingerprintPaths(realConfigPaths);
  const report = {
    probe: "codebuddy-compat-probe",
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    command: args.command,
    codebuddy: {
      found: false,
      path: null,
      version: null,
      rawVersion: null,
      versionReadState: "not-evaluated",
      bin: args.bin
    },
    currentUserConfig: readCurrentUserConfig(realHome),
    isolated: {
      root: "",
      homeDir: "",
      configDir: "",
      workspace: "",
      nestedCwd: "",
      envOverrides: {},
      userScopeConfigPath: "",
      keptAfterRun: args.keepIsolated
    },
    checks: {
      cli: { state: "not-evaluated", detail: "not run" },
      configScope: { state: "not-evaluated", detail: "not run" },
      healthCheck: { state: "not-evaluated", detail: "not run" },
      userConfigUntouched: { state: "not-evaluated", detail: "not run" },
      noModelCalls: { state: "not-evaluated", detail: "not run" }
    },
    arms: {
      missingCli: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null },
      badConfig: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null },
      spawnFailure: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null },
      initializeFailure: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null }
    },
    configurationScopes: {
      user: emptyScope("user", path3.join(realConfigDir, ".mcp.json")),
      local: emptyScope("local", path3.join(realConfigDir, ".codebuddy.json")),
      project: emptyScope("project", path3.join("(isolated workspace)", ".mcp.json"))
    },
    listRuns: [],
    isolationProof: {
      configPaths: realConfigPaths,
      before,
      after: {},
      differences: [],
      realHomeDirActivity: { before: before[realConfigDir] ?? null, after: null, note: "recorded, not gated: a concurrent CodeBuddy session may touch runtime state under the real config dir; the GATED claim is the four config files above" }
    },
    modelServiceProof: {
      invocationCount: 0,
      modelCapableInvocations: 0,
      blockedBaseUrl: BLOCKED_MODEL_BASE_URL,
      allInvocationsRedirected: false,
      rule: "every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to the isolated root and CODEBUDDY_BASE_URL pointed at a discard port; an argv that could start an agent session is counted as modelCapable"
    },
    invocations,
    observations,
    verdict: "not-evaluated",
    notEvaluatedReasons,
    measured: false
  };
  if (report.currentUserConfig.state === "not-evaluated") {
    for (const reason of report.currentUserConfig.reasons) {
      observations.push(`current user config: ${reason} (recorded as not-evaluated, never as "no servers")`);
    }
  } else {
    observations.push(
      `current user config (${report.currentUserConfig.state}): ${realConfigDir} declares ${report.currentUserConfig.servers.length} MCP server(s)` + (report.currentUserConfig.servers.length > 0 ? ` \u2014 ${report.currentUserConfig.servers.join(", ")}` : "")
    );
  }
  if (!args.live) {
    notEvaluatedReasons.push("--no-live: no CLI reading was taken, so no compatibility verdict exists");
    report.checks.cli = { state: "not-evaluated", detail: "--no-live" };
    finalise(report, args, before, realHome, realConfigPaths);
    return report;
  }
  const iso = makeIsolation("codebuddy-compat-");
  try {
    return measureInIsolation(report, args, iso, before, realHome, realConfigDir, realConfigPaths);
  } finally {
    if (!args.keepIsolated) removeIsolation(iso);
  }
}
function measureInIsolation(report, args, iso, before, realHome, realConfigDir, realConfigPaths) {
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
      CODEBUDDY_BASE_URL: BLOCKED_MODEL_BASE_URL
    },
    userScopeConfigPath: path3.join(iso.configDir, ".mcp.json"),
    keptAfterRun: args.keepIsolated
  };
  const versionRun = runCodebuddy({ bin: args.bin, args: ["--version"], cwd: iso.workspace, iso, timeoutMs: args.timeoutSec * 1e3, log: invocations });
  const rawVersion = versionRun.stdout.trim() || versionRun.stderr.trim();
  const version = versionRun.stdout ? parseVersion(versionRun.stdout) : null;
  report.codebuddy.rawVersion = rawVersion || null;
  report.codebuddy.version = version;
  report.codebuddy.found = versionRun.error === null && versionRun.status === 0 && version !== null;
  report.codebuddy.versionReadState = version !== null ? "read" : "not-evaluated";
  report.codebuddy.path = report.codebuddy.found ? args.bin : null;
  report.checks.cli = report.codebuddy.found ? {
    state: "passed",
    detail: `installed client answered --version with ${version} (exit 0)`,
    evidence: { bin: args.bin, rawVersion, exit: versionRun.status }
  } : {
    state: "not-evaluated",
    detail: versionRun.error !== null ? `no client at "${args.bin}": ${versionRun.error} \u2014 nothing about compatibility can be measured` : `"${args.bin} --version" produced no parseable version (exit ${versionRun.status}): ${truncate(`${versionRun.stdout}${versionRun.stderr}`, 240)}`,
    evidence: { bin: args.bin, exit: versionRun.status, error: versionRun.error }
  };
  const missingBin = path3.join(iso.root, "definitely-missing-codebuddy");
  const missingRun = runCodebuddy({ bin: missingBin, args: ["--version"], cwd: iso.workspace, iso, timeoutMs: Math.min(15, args.timeoutSec) * 1e3, log: invocations });
  report.arms.missingCli = missingRun.error === "ENOENT" ? {
    state: "passed",
    detail: "a nonexistent client path yields ENOENT, a reading no success path can produce",
    failureDetected: true,
    diagnosticNamed: true,
    evidence: { bin: missingBin, error: missingRun.error, exit: missingRun.status }
  } : {
    state: "failed",
    detail: `a nonexistent client path did NOT produce ENOENT (error=${missingRun.error}, exit=${missingRun.status}) \u2014 the missing-client cell is not distinguishable`,
    failureDetected: false,
    diagnosticNamed: false,
    evidence: { bin: missingBin, error: missingRun.error, exit: missingRun.status }
  };
  if (!report.codebuddy.found) {
    notEvaluatedReasons.push(report.checks.cli.detail);
    for (const key of ["badConfig", "spawnFailure", "initializeFailure"]) {
      report.arms[key] = { state: "not-evaluated", detail: "the client is missing \u2014 this arm was not exercised", failureDetected: null, diagnosticNamed: null };
    }
    finalise(report, args, before, realHome, realConfigPaths);
    return report;
  }
  const shimMarker = path3.join(iso.root, "shim-events.jsonl");
  const shimPath = writeShim(iso.root, "recording-shim.mjs", RECORDING_SHIM);
  const shimEntry = {
    type: "stdio",
    command: process.execPath,
    args: [shimPath],
    env: { CODEBUDDY_PROBE_MARKER: shimMarker, CODEBUDDY_PROBE_MODE: "ok" }
  };
  const addRun = runCodebuddy({
    bin: args.bin,
    args: ["mcp", "add-json", "-s", "user", SHIM_SERVER_NAME, JSON.stringify(shimEntry)],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations
  });
  const isolatedUserScope = readMcpConfigFile(path3.join(iso.configDir, ".mcp.json"));
  const isolatedServersAfterAdd = { userScope: isolatedUserScope };
  const userScope = report.configurationScopes.user;
  userScope.written = addRun.status === 0 && (isolatedServersAfterAdd.userScope.servers ?? []).includes(SHIM_SERVER_NAME);
  userScope.writeMethod = "cli-add-json";
  userScope.serversInFile = isolatedServersAfterAdd.userScope.servers;
  userScope.configPath = isolatedServersAfterAdd.userScope.path;
  report.checks.configScope = userScope.written ? {
    state: "passed",
    detail: `"mcp add-json -s user" wrote ${isolatedServersAfterAdd.userScope.path}; the config root followed CODEBUDDY_CONFIG_DIR (${iso.configDir}) instead of the user's ${realConfigDir}`,
    evidence: {
      exit: addRun.status,
      configPath: isolatedServersAfterAdd.userScope.path,
      servers: isolatedServersAfterAdd.userScope.servers,
      configSha256: sha256File(isolatedServersAfterAdd.userScope.path),
      realConfigDir
    }
  } : {
    state: "failed",
    detail: `"mcp add-json -s user" exited ${addRun.status} and ${isolatedServersAfterAdd.userScope.path} carries ${isolatedServersAfterAdd.userScope.servers ? `${isolatedServersAfterAdd.userScope.servers.length} server(s)` : "no readable server map"} \u2014 the isolated config root was not honoured`,
    evidence: { exit: addRun.status, stdout: truncate(addRun.stdout, 400), stderr: truncate(addRun.stderr, 400), configPath: isolatedServersAfterAdd.userScope.path }
  };
  const nestedListRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1e3, log: invocations });
  const nestedReading = parseMcpList(nestedListRun.stdout, nestedListRun.stderr);
  report.listRuns.push(listRunReading("nested-cwd-after-user-scope", iso.nestedCwd, nestedListRun, nestedReading));
  const nestedShim = readingFor(nestedReading, SHIM_SERVER_NAME);
  userScope.observedStatus = nestedShim.status;
  userScope.rawLine = nestedShim.rawLine;
  userScope.visibleFromNested = nestedReading.entries.some((e) => e.name === SHIM_SERVER_NAME);
  const shimEvents = readJsonl(shimMarker);
  const spawnEvent = shimEvents.events.find((e) => e.ev === "spawn") ?? null;
  const requests = shimEvents.events.filter((e) => e.ev === "request");
  const methods = requests.map((r) => String(r.method ?? ""));
  const initializeRequest = requests.find((r) => r.method === "initialize") ?? null;
  const fixtureToolNames = spawnEvent && Array.isArray(spawnEvent.toolNames) ? spawnEvent.toolNames : null;
  const connected = nestedShim.status === "connected";
  report.checks.healthCheck = connected && methods.includes("initialize") && methods.includes("tools/list") ? {
    state: "passed",
    detail: "the client completed a JSON-RPC handshake (initialize -> notifications/initialized -> tools/list) with the fixture server and reported \u2713 Connected",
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
      markerMissing: shimEvents.missing
    }
  } : {
    state: "failed",
    detail: `the client did not complete the fixture handshake (list status=${nestedShim.status ?? "not listed"}, methods seen: ${methods.join(",") || "none"}, marker missing=${shimEvents.missing})`,
    evidence: {
      fixture: true,
      listRaw: truncate(nestedListRun.stdout, 400),
      methods,
      markerMissing: shimEvents.missing,
      markerError: shimEvents.error
    }
  };
  if (spawnEvent && String(spawnEvent.cwd) !== iso.nestedCwd) {
    observations.push(`the client spawned the server from ${String(spawnEvent.cwd)} while launched from ${iso.nestedCwd} \u2014 the spawn cwd is measured, not assumed`);
  }
  const localShimMarker = path3.join(iso.root, "local-shim-events.jsonl");
  const localShimPath = writeShim(iso.root, "local-shim.mjs", RECORDING_SHIM);
  const addLocalRun = runCodebuddy({
    bin: args.bin,
    args: ["mcp", "add", LOCAL_SERVER_NAME, "--", process.execPath, localShimPath],
    cwd: iso.workspace,
    iso,
    extraEnv: { CODEBUDDY_PROBE_MARKER: localShimMarker },
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations
  });
  const localFile = readLocalScopeServers(iso.configDir, iso.workspace);
  const localScope = report.configurationScopes.local;
  localScope.configPath = localFile.path;
  localScope.serversInFile = localFile.servers;
  localScope.writeMethod = "cli-add";
  localScope.written = addLocalRun.status === 0 && (localFile.servers ?? []).includes(LOCAL_SERVER_NAME);
  const projectEntry = {
    type: "stdio",
    command: process.execPath,
    args: [writeShim(iso.root, "project-shim.mjs", RECORDING_SHIM)],
    env: { CODEBUDDY_PROBE_MARKER: path3.join(iso.root, "project-shim-events.jsonl") }
  };
  const projectConfigPath = path3.join(iso.workspace, ".mcp.json");
  fs2.writeFileSync(projectConfigPath, `${JSON.stringify({ mcpServers: { [PROJECT_SERVER_NAME]: projectEntry } }, null, 2)}
`);
  const projectScope = report.configurationScopes.project;
  projectScope.configPath = projectConfigPath;
  projectScope.written = true;
  projectScope.writeMethod = "file";
  projectScope.serversInFile = [PROJECT_SERVER_NAME];
  const projectDirListRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso.workspace, iso, timeoutMs: args.timeoutSec * 1e3, log: invocations });
  const projectDirReading = parseMcpList(projectDirListRun.stdout, projectDirListRun.stderr);
  report.listRuns.push(listRunReading("project-dir-all-scopes", iso.workspace, projectDirListRun, projectDirReading));
  const localFromProject = readingFor(projectDirReading, LOCAL_SERVER_NAME);
  const projectFromProject = readingFor(projectDirReading, PROJECT_SERVER_NAME);
  localScope.observedStatus = localFromProject.status;
  localScope.rawLine = localFromProject.rawLine;
  projectScope.observedStatus = projectFromProject.status;
  projectScope.rawLine = projectFromProject.rawLine;
  const nestedListAgain = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1e3, log: invocations });
  const nestedAgain = parseMcpList(nestedListAgain.stdout, nestedListAgain.stderr);
  report.listRuns.push(listRunReading("nested-cwd-after-local-and-project-scopes", iso.nestedCwd, nestedListAgain, nestedAgain));
  localScope.visibleFromNested = nestedAgain.entries.some((e) => e.name === LOCAL_SERVER_NAME);
  projectScope.visibleFromNested = nestedAgain.entries.some((e) => e.name === PROJECT_SERVER_NAME);
  if (localScope.visibleFromNested === false && localScope.observedStatus !== null) {
    localScope.notes.push(`local scope is keyed to the exact project directory (${localFile.shape} shape in ${localFile.path}): listed from the project dir, absent from a nested cwd`);
  }
  if (projectScope.visibleFromNested === false && projectScope.observedStatus !== null) {
    projectScope.notes.push("project scope is listed from the project directory only");
  }
  observations.push(
    `scope readings \u2014 user: ${userScope.observedStatus ?? "not listed"} (nested-visible=${userScope.visibleFromNested}) \xB7 local: ${localScope.observedStatus ?? "not listed"} (nested-visible=${localScope.visibleFromNested}) \xB7 project: ${projectScope.observedStatus ?? "not listed"} (nested-visible=${projectScope.visibleFromNested})`
  );
  const nospawnRun = runCodebuddy({
    bin: args.bin,
    args: ["mcp", "add-json", "-s", "user", NOSPAWN_SERVER_NAME, JSON.stringify({ type: "stdio", command: path3.join(iso.root, "no-such-binary"), args: [] })],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations
  });
  const failinitMarker = path3.join(iso.root, "fail-init-events.jsonl");
  const failinitRun = runCodebuddy({
    bin: args.bin,
    args: [
      "mcp",
      "add-json",
      "-s",
      "user",
      FAILINIT_SERVER_NAME,
      JSON.stringify({
        type: "stdio",
        command: process.execPath,
        args: [writeShim(iso.root, "fail-init-shim.mjs", RECORDING_SHIM)],
        env: { CODEBUDDY_PROBE_MARKER: failinitMarker, CODEBUDDY_PROBE_MODE: "fail-init" }
      })
    ],
    cwd: iso.workspace,
    iso,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations
  });
  const armsListRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1e3, log: invocations });
  const armsReading = parseMcpList(armsListRun.stdout, armsListRun.stderr);
  report.listRuns.push(listRunReading("nested-cwd-negative-arms", iso.nestedCwd, armsListRun, armsReading));
  const nospawnReading = readingFor(armsReading, NOSPAWN_SERVER_NAME);
  const failinitReading = readingFor(armsReading, FAILINIT_SERVER_NAME);
  const failinitEvents = readJsonl(failinitMarker);
  const failinitRequests = failinitEvents.events.filter((e) => e.ev === "request").map((r) => String(r.method ?? ""));
  report.arms.spawnFailure = nospawnReading.status === "failed-to-connect" ? {
    state: "passed",
    detail: "a server whose command does not exist is reported \u2717 Failed to connect, distinct from the healthy \u2713",
    failureDetected: true,
    diagnosticNamed: false,
    evidence: { addExit: nospawnRun.status, listLine: nospawnReading.rawLine }
  } : nospawnReading.status === "connected" ? {
    state: "failed",
    detail: "a server whose command does not exist was reported HEALTHY \u2014 the failure cell is not distinguishable",
    failureDetected: false,
    diagnosticNamed: false,
    evidence: { addExit: nospawnRun.status, listLine: nospawnReading.rawLine }
  } : {
    state: "not-evaluated",
    detail: `the spawn-failure server was not exercised (add exit=${nospawnRun.status}, list status=${nospawnReading.status ?? "not listed"})`,
    failureDetected: null,
    diagnosticNamed: null,
    evidence: { addExit: nospawnRun.status, listRaw: truncate(armsListRun.stdout, 300) }
  };
  report.arms.initializeFailure = failinitReading.status === "failed-to-connect" ? {
    state: "passed",
    detail: `a server that refuses initialize is reported \u2717 Failed to connect; its own log records it received [${failinitRequests.join(", ") || "no requests"}]`,
    failureDetected: true,
    diagnosticNamed: false,
    evidence: { addExit: failinitRun.status, listLine: failinitReading.rawLine, fixtureMethods: failinitRequests }
  } : failinitReading.status === "connected" ? {
    state: "failed",
    detail: "a server that refuses initialize was reported HEALTHY \u2014 the initialize cell is not distinguishable",
    failureDetected: false,
    diagnosticNamed: false,
    evidence: { addExit: failinitRun.status, listLine: failinitReading.rawLine, fixtureMethods: failinitRequests }
  } : {
    state: "not-evaluated",
    detail: `the initialize-failure server was not exercised (add exit=${failinitRun.status}, list status=${failinitReading.status ?? "not listed"})`,
    failureDetected: null,
    diagnosticNamed: null,
    evidence: { addExit: failinitRun.status, listRaw: truncate(armsListRun.stdout, 300) }
  };
  const badPath = isolatedServersAfterAdd.userScope.path;
  const goodConfig = fs2.existsSync(badPath) ? fs2.readFileSync(badPath, "utf8") : null;
  let badArm;
  if (goodConfig === null) {
    badArm = { state: "not-evaluated", detail: "no isolated user-scope config existed to corrupt", failureDetected: null, diagnosticNamed: null };
  } else {
    fs2.writeFileSync(badPath, '{ "mcpServers": { "phase0-shim": { this is not JSON\n');
    const corruptRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1e3, log: invocations });
    const corruptReading = parseMcpList(corruptRun.stdout, corruptRun.stderr);
    report.listRuns.push(listRunReading("nested-cwd-corrupt-config", iso.nestedCwd, corruptRun, corruptReading));
    const shimStillListed = corruptReading.entries.some((e) => e.name === SHIM_SERVER_NAME);
    const diagnosticNamed = /invalid|corrupt|cannot|could not|unable to|parse|JSON/i.test(`${corruptRun.stdout}${corruptRun.stderr}`);
    fs2.writeFileSync(badPath, goodConfig);
    const restoredRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso.nestedCwd, iso, timeoutMs: args.timeoutSec * 1e3, log: invocations });
    const restoredReading = parseMcpList(restoredRun.stdout, restoredRun.stderr);
    report.listRuns.push(listRunReading("nested-cwd-restored-config", iso.nestedCwd, restoredRun, restoredReading));
    const restoredStatus = readingFor(restoredReading, SHIM_SERVER_NAME).status;
    badArm = shimStillListed ? {
      state: "failed",
      detail: "a corrupted config still listed the configured server \u2014 the corruption was reported as healthy",
      failureDetected: false,
      diagnosticNamed,
      evidence: { listRaw: truncate(corruptRun.stdout, 300), exit: corruptRun.status }
    } : {
      state: "passed",
      detail: `a corrupted config yields ${corruptReading.noneConfigured ? '"No MCP servers configured"' : "no connected entry"} (exit ${corruptRun.status}) \u2014 distinct from the healthy arm` + (diagnosticNamed ? "" : ", but the corruption itself is NOT named (the CLI silently treats an unreadable config as empty)"),
      failureDetected: true,
      diagnosticNamed,
      evidence: {
        corruptListRaw: truncate(corruptRun.stdout, 300),
        corruptExit: corruptRun.status,
        restoredStatus,
        recoveryObserved: restoredStatus === "connected"
      }
    };
    if (restoredStatus !== "connected") {
      observations.push("the bad-config arm restored the original file but the client did not report \u2713 Connected again \u2014 the corruption reading may be confounded, re-run before trusting it");
    }
  }
  report.arms.badConfig = badArm;
  const after = fingerprintPaths(realConfigPaths);
  report.isolationProof = {
    configPaths: realConfigPaths,
    before,
    after,
    differences: diffFingerprints(before, after),
    realHomeDirActivity: {
      before: before[realConfigDir] ?? null,
      after: after[realConfigDir] ?? null,
      note: "recorded, not gated: a concurrent CodeBuddy session may touch runtime state under the real config dir; the GATED claim is the four config files above"
    }
  };
  const diffs = report.isolationProof.differences;
  report.checks.userConfigUntouched = diffs.length === 0 ? {
    state: "passed",
    detail: `${realConfigPaths.length} real config paths are byte-identical before/after (sha256 + size + mtime), while every CLI spawn ran with HOME=${iso.homeDir} and CODEBUDDY_CONFIG_DIR=${iso.configDir}`,
    evidence: { paths: realConfigPaths, before, after: { identical: true }, realHome }
  } : {
    state: "failed",
    detail: `the real config changed during the run: ${diffs.join("; ")}`,
    evidence: { differences: diffs, before, after }
  };
  finalise(report, args, before, realHome, realConfigPaths);
  return report;
}
function finalise(report, args, before, realHome, realConfigPaths) {
  const invocations = report.invocations;
  const modelCapable = invocations.filter((r) => r.modelCapable);
  const allRedirected = invocations.length > 0 && invocations.every(
    (r) => r.homeDir !== null && r.configDir !== null && r.blockedModelBaseUrl === BLOCKED_MODEL_BASE_URL && r.homeDir !== realHome
  );
  report.modelServiceProof = {
    invocationCount: invocations.length,
    modelCapableInvocations: modelCapable.length,
    blockedBaseUrl: BLOCKED_MODEL_BASE_URL,
    allInvocationsRedirected: allRedirected,
    rule: "every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to the isolated root and CODEBUDDY_BASE_URL pointed at a discard port; an argv that could start an agent session is counted as modelCapable"
  };
  report.checks.noModelCalls = invocations.length === 0 ? { state: "not-evaluated", detail: "no CLI invocation was made, so nothing about model calls can be measured", evidence: { realHome, realConfigPaths } } : modelCapable.length === 0 && allRedirected ? {
    state: "passed",
    detail: `${invocations.length} CLI invocations, 0 model-capable argv, every one redirected (HOME/CODEBUDDY_CONFIG_DIR) and pointed at a discard model endpoint`,
    evidence: { argvSample: invocations.map((r) => r.argv.join(" ")), before: Object.keys(before) }
  } : {
    state: "failed",
    detail: `${modelCapable.length} model-capable invocation(s) and/or an invocation ran without the isolated env (allRedirected=${allRedirected})`,
    evidence: { modelCapable: modelCapable.map((r) => ({ argv: r.argv, cwd: r.cwd })) }
  };
  const required = [
    report.checks.cli,
    report.checks.configScope,
    report.checks.healthCheck,
    report.checks.userConfigUntouched,
    report.checks.noModelCalls
  ];
  const armStates = Object.values(report.arms).map((a) => a.state);
  report.verdict = verdictFrom([...required.map((c) => c.state), ...armStates]);
  report.measured = invocations.length > 0 && required.every((c) => c.state !== "not-evaluated") && armStates.every((s) => s !== "not-evaluated");
  for (const c of required) {
    if (c.state === "not-evaluated") report.notEvaluatedReasons.push(`${c.detail}`);
  }
  for (const [name, arm] of Object.entries(report.arms)) {
    if (arm.state === "not-evaluated") report.notEvaluatedReasons.push(`${name}: ${arm.detail}`);
  }
  if (report.verdict === "not-evaluated" && report.notEvaluatedReasons.length === 0) {
    report.notEvaluatedReasons.push("one or more checks could not be evaluated");
  }
  void args;
}
function printHuman(r) {
  const out = (s) => process.stdout.write(`${s}
`);
  out(`=== ${PROBE} (codebuddy ${r.codebuddy.version ?? "not found"}) ===`);
  out(`client:    ${r.codebuddy.bin}${r.codebuddy.found ? "" : " (NOT usable)"}`);
  out(`current user config: ${r.currentUserConfig.configDir} (${r.currentUserConfig.state}, servers: ${r.currentUserConfig.servers.join(", ") || "none"})`);
  out(`isolated:  HOME=${r.isolated.homeDir || "?"} CONFIG=${r.isolated.configDir || "?"}`);
  out(`           workspace=${r.isolated.workspace || "?"} nested=${r.isolated.nestedCwd || "?"}`);
  for (const [name, c] of Object.entries(r.checks)) out(`${c.state === "passed" ? "PASS" : c.state === "failed" ? "FAIL" : "SKIP"} ${name}: ${c.detail}`);
  for (const [name, a] of Object.entries(r.arms)) out(`${a.state === "passed" ? "ARM-PASS" : a.state === "failed" ? "ARM-FAIL" : "ARM-SKIP"} ${name}: ${a.detail}`);
  for (const s of Object.values(r.configurationScopes)) {
    out(`scope ${s.scope}: ${s.configPath} written=${s.written} status@project=${s.observedStatus ?? "not listed"} nested-visible=${s.visibleFromNested}`);
  }
  out(`invocations: ${r.modelServiceProof.invocationCount} (model-capable: ${r.modelServiceProof.modelCapableInvocations})`);
  for (const o of r.observations) out(`note: ${o}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} (measured=${r.measured}) ===`);
}
function main() {
  const argv = process.argv.slice(2);
  const args = parseArgs2(argv);
  const script = path3.relative(process.cwd(), process.argv[1] ?? "codebuddy-compat-probe.ts");
  const command = {
    node: process.argv[0],
    script,
    args: argv,
    line: `${process.execPath} --experimental-strip-types ${script} ${argv.join(" ")}`.trim()
  };
  const report = probe({ bin: args.bin, timeoutSec: args.timeoutSec, live: args.live, keepIsolated: args.keepIsolated, command });
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
  else printHuman(report);
  const defaultExit = report.verdict === "passed" ? 0 : report.verdict === "failed" ? 1 : 3;
  if (args.assertMeasured && !(report.measured && report.verdict === "passed")) return 1;
  return defaultExit;
}
if (isDirectEntrySafe(PROBE)) process.exit(main());
export {
  main,
  parseArgs2 as parseArgs,
  probe,
  usageText
};
