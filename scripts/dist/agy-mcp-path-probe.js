#!/usr/bin/env node --experimental-strip-types
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/agy-mcp-path-probe.ts
import fs2 from "node:fs";
import os from "node:os";
import path3 from "node:path";
import { spawn, spawnSync } from "node:child_process";

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/gate-script-base.ts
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

// packages/quay/src/kernel/regex-escape.ts
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/probe-primitives.ts
import fs from "node:fs";
import path2 from "node:path";
function workspaceConfigFound(dir) {
  let cur = path2.resolve(dir);
  for (; ; ) {
    if (fs.existsSync(path2.join(cur, ".quay", "config.yml"))) return true;
    const parent = path2.dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
}

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/agy-mcp-path-probe.ts
function parseArgs2(argv) {
  const cwd = process.cwd();
  const parsed = parseArgs(["node", "agy-mcp-path-probe", ...argv], {
    minArgs: 0,
    usage: "--project <dir> --cwd <dir> [--json] [--agy <path>] [--server quay] [--no-live] [--timeout <seconds>]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      json: { type: "boolean" },
      "call-status": { type: "boolean" },
      "no-live": { type: "boolean" },
      project: { type: "string" },
      cwd: { type: "string" },
      agy: { type: "string" },
      server: { type: "string" },
      timeout: { type: "string" }
    }
  });
  if (parsed.help) {
    process.stdout.write(
      "Usage: node --experimental-strip-types plugin/scripts/agy-mcp-path-probe.ts --project <dir> --cwd <dir> [--json] [--call-status] [--agy <path>] [--server quay] [--no-live] [--timeout <seconds>]\n  Exit: 0 compatible \xB7 1 incompatible \xB7 3 not-evaluated\n  --call-status: print one token (ok:<tool> | impure:<n> | call-failed:<why> | no-call | unreadable) and exit 0\n"
    );
    process.exit(0);
  }
  const usageError = parsed.error?.replace(/^unknown argument: /, "unknown argument ") ?? (parsed.args.length > 0 ? `unknown argument ${parsed.args[0]}` : void 0);
  if (usageError) {
    process.stderr.write(`agy-mcp-path-probe: ${usageError}
`);
    process.exit(2);
  }
  const project = stringFlag(parsed.flags, "project");
  const requestedCwd = stringFlag(parsed.flags, "cwd");
  const agyPath = stringFlag(parsed.flags, "agy");
  const server = stringFlag(parsed.flags, "server");
  const timeout = stringFlag(parsed.flags, "timeout");
  return {
    project: project === void 0 ? cwd : path3.resolve(project),
    cwd: requestedCwd === void 0 ? cwd : path3.resolve(requestedCwd),
    json: parsed.flags.json === true,
    callStatus: parsed.flags["call-status"] === true,
    agyPath: agyPath ? agyPath : "agy",
    server: server ? server : "quay",
    live: parsed.flags["no-live"] !== true,
    timeoutSec: timeout ? Number(timeout) : 120
  };
}
function run(cmd, args, opts) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: "utf8",
    timeout: opts.timeoutMs ?? 6e4,
    maxBuffer: 32 * 1024 * 1024,
    env: process.env
  });
  return {
    status: r.status,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
    code: r.error ? String(r.error.code ?? r.error) : null
  };
}
function parseJsonc(raw) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      continue;
    }
    if (c === "/" && raw[i + 1] === "/") {
      while (i < raw.length && raw[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (c === "/" && raw[i + 1] === "*") {
      i += 2;
      while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) i++;
      i += 1;
      continue;
    }
    out += c;
  }
  return JSON.parse(out);
}
function expandPluginVars(value, pluginRoot) {
  if (!pluginRoot) return value;
  return value.replace(/\$\{(?:CLAUDE_)?PLUGIN_ROOT\}/g, pluginRoot);
}
function readServers(file, level, pluginRoot) {
  let doc;
  try {
    doc = parseJsonc(fs2.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  const map = doc.mcpServers ?? {};
  return Object.entries(map).map(([name, cfg]) => ({
    name,
    level,
    sourcePath: file,
    pluginRoot,
    command: expandPluginVars(String(cfg.command ?? ""), pluginRoot),
    args: Array.isArray(cfg.args) ? cfg.args.map((a) => expandPluginVars(String(a), pluginRoot)) : [],
    raw: cfg
  }));
}
function agyConfigDir() {
  return path3.join(os.homedir(), ".gemini", "config");
}
function readServerToolDirs() {
  const dir = path3.join(os.homedir(), ".gemini", "antigravity-cli", "mcp");
  const out = {};
  if (!fs2.existsSync(dir)) return out;
  for (const name of fs2.readdirSync(dir)) {
    let count = 0;
    try {
      count = fs2.readdirSync(path3.join(dir, name)).filter((f) => f.endsWith(".json")).length;
    } catch {
      count = 0;
    }
    out[name] = count;
  }
  return out;
}
async function handshake(opts) {
  const child = spawn(opts.command, opts.args, { cwd: opts.cwd, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d) => {
    stderr += String(d);
  });
  let buffer = "";
  const pending = /* @__PURE__ */ new Map();
  const result = {
    discover: { ok: false, error: null, result: null },
    initialize: { ok: false, protocolVersion: null, serverInfo: null },
    tools: [],
    unparseableLines: [],
    call: null,
    stderr: ""
  };
  child.stdout.on("data", (chunk) => {
    buffer += String(chunk);
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        result.unparseableLines.push(line.slice(0, 500));
        continue;
      }
      const id = typeof msg.id === "number" ? msg.id : null;
      if (id !== null && pending.has(id)) {
        const resolve = pending.get(id);
        pending.delete(id);
        resolve(msg);
      }
    }
  });
  const send = (msg) => child.stdin.write(`${JSON.stringify(msg)}
`);
  const request = (id, method, params) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`timeout waiting for ${method}`));
    }, opts.timeoutMs);
    pending.set(id, (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });
    send({ jsonrpc: "2.0", id, method, params });
  });
  try {
    const meta = {
      _meta: {
        "io.modelcontextprotocol/clientInfo": { name: "antigravity-client", version: "v1.0.0" },
        "io.modelcontextprotocol/protocolVersion": "2026-07-28"
      }
    };
    const disc = await request(1, "server/discover", meta);
    if (disc.error) {
      result.discover.error = String(disc.error.message ?? disc.error);
      if (disc.error.code !== -32601) throw new Error(`server/discover failed: ${result.discover.error}`);
    } else {
      result.discover.ok = true;
      result.discover.result = disc.result ?? null;
    }
    const init = await request(2, "initialize", {
      clientInfo: { name: "antigravity-client", version: "v1.0.0" },
      protocolVersion: "2024-11-05",
      capabilities: { elicitation: { form: {}, url: {} }, roots: { listChanged: true } }
    });
    if (init.error) throw new Error(`initialize failed: ${JSON.stringify(init.error)}`);
    const r = init.result ?? {};
    result.initialize.ok = Boolean(r.serverInfo);
    result.initialize.protocolVersion = r.protocolVersion ?? null;
    result.initialize.serverInfo = r.serverInfo ?? null;
    send({ jsonrpc: "2.0", method: "notifications/initialized", params: {} });
    const listed = await request(3, "tools/list", {});
    const tools = (listed.result ?? {}).tools ?? [];
    result.tools = tools.map((t) => String(t.name ?? ""));
    const READ_ONLY_CALLABLE = ["init", "task_list", "task_get", "goal_list", "meta_list", "gate_list", "action_list", "adr_list", "adr_get", "config_validate"];
    const callable = result.tools.find((t) => t === "init") ?? result.tools.find((t) => READ_ONLY_CALLABLE.includes(t));
    if (callable !== void 0) {
      const callArgs = callable === "init" ? { root: opts.cwd, dryRun: true } : {};
      try {
        const called = await request(4, "tools/call", { name: callable, arguments: callArgs });
        const callErr = called.error ?? null;
        const payload = called.result ?? null;
        result.call = {
          name: callable,
          ok: !callErr && payload !== null && payload.isError !== true,
          error: callErr ? String(callErr.message ?? JSON.stringify(callErr)) : payload?.isError === true ? "tool returned isError:true" : null,
          result: payload
        };
      } catch (err) {
        result.call = { name: callable, ok: false, error: String(err.message), result: null };
      }
    }
  } finally {
    result.stderr = stderr;
    child.stdin.end();
    child.kill("SIGKILL");
  }
  return result;
}
var SHIM_SERVER = `import fs from "node:fs";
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
function measureSpawnCwd(opts) {
  const notes = [];
  const tmp = fs2.mkdtempSync(path3.join(os.tmpdir(), "agy-cwdshim-"));
  const userMarker = path3.join(tmp, "user-cwd.json");
  const pluginMarker = path3.join(tmp, "plugin-cwd.json");
  const shim = path3.join(tmp, "shim.mjs");
  fs2.writeFileSync(shim, SHIM_SERVER);
  const userShimName = "quay-stage1-cwdshim";
  const pluginShimName = "quay-stage1-cwdshim";
  const pluginDir = path3.join(tmp, "plugin");
  fs2.mkdirSync(pluginDir, { recursive: true });
  fs2.writeFileSync(
    path3.join(pluginDir, "plugin.json"),
    `${JSON.stringify({ name: pluginShimName, version: "0.0.0", description: "one-shot spawn-cwd measurement shim" }, null, 2)}
`
  );
  fs2.writeFileSync(
    path3.join(pluginDir, "mcp_config.json"),
    `${JSON.stringify({ mcpServers: { probe: { command: process.execPath, args: [shim], env: { AGY_CWD_MARKER: pluginMarker } } } }, null, 2)}
`
  );
  let userId = "";
  try {
    const add = run(opts.agyPath, ["mcp", "add", "--env", `AGY_CWD_MARKER=${userMarker}`, userShimName, process.execPath, shim], {
      cwd: opts.cwd,
      timeoutMs: 3e4
    });
    if (add.status !== 0) {
      notes.push(`could not register the user-level shim: ${(add.stderr || add.stdout).trim().slice(0, 200)}`);
    } else {
      userId = userShimName;
    }
    const inst = run(opts.agyPath, ["plugin", "install", pluginDir], { cwd: opts.cwd, timeoutMs: 6e4 });
    if (inst.status !== 0) notes.push(`could not install the plugin shim: ${(inst.stderr || inst.stdout).trim().slice(0, 200)}`);
    const runOut = run(
      opts.agyPath,
      ["--output-format", "json", "--print-timeout", `${Math.max(20, Math.floor(opts.timeoutSec / 2))}s`, `-p=Reply with: ok`],
      { cwd: opts.cwd, timeoutMs: opts.timeoutSec * 1e3 }
    );
    if (runOut.status !== 0 && !/SUCCESS/.test(runOut.stdout)) {
      notes.push(`the measurement session did not complete cleanly (exit ${runOut.status})`);
    }
    const read = (file) => {
      try {
        return JSON.parse(fs2.readFileSync(file, "utf8")).cwd ?? null;
      } catch {
        return null;
      }
    };
    return {
      measured: true,
      userLevel: read(userMarker),
      pluginLevel: read(pluginMarker),
      method: "shim servers that record process.cwd() at spawn (user-level via `agy mcp add`, plugin-level via `agy plugin install`)",
      notes
    };
  } finally {
    if (userId) run(opts.agyPath, ["mcp", "remove", userId], { timeoutMs: 3e4 });
    run(opts.agyPath, ["plugin", "uninstall", pluginShimName], { timeoutMs: 3e4 });
    fs2.rmSync(tmp, { recursive: true, force: true });
  }
}
async function probe(args) {
  const notEvaluatedReasons = [];
  const versionRun = run(args.agyPath, ["--version"], { timeoutMs: 3e4 });
  const versionMatch = versionRun.stdout.trim().match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
  const report = {
    probe: "agy-mcp-path-probe",
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    agy: {
      found: versionRun.status === 0 && Boolean(versionMatch),
      path: versionRun.status === 0 ? args.agyPath : null,
      version: versionMatch ? versionMatch[0] : null
    },
    project: args.project,
    cwd: args.cwd,
    configuration: {
      projectScoped: { candidates: [], readByAgy: null, evidence: "not measured" },
      userLevel: { path: path3.join(agyConfigDir(), "mcp_config.json"), present: false, servers: [] },
      pluginScoped: { plugins: [] }
    },
    spawnCwd: { measured: false, userLevel: null, pluginLevel: null, method: "not measured" },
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
      workspace: { configFound: false, degradedOutput: false }
    },
    agyRun: { ran: false, exit: null, sessionCwd: null, serverToolDirs: {} },
    verdict: "not-evaluated",
    notEvaluatedReasons
  };
  const candidates = [
    path3.join(args.project, ".agents", "mcp_config.json"),
    path3.join(args.project, ".mcp.json")
  ].map((file) => {
    let servers = [];
    if (fs2.existsSync(file)) {
      try {
        const doc = parseJsonc(fs2.readFileSync(file, "utf8"));
        servers = Object.keys(doc.mcpServers ?? {});
      } catch {
        servers = [];
      }
    }
    return { path: file, present: fs2.existsSync(file), servers };
  });
  report.configuration.projectScoped.candidates = candidates;
  const userCfg = report.configuration.userLevel.path;
  if (fs2.existsSync(userCfg)) {
    report.configuration.userLevel.present = true;
    report.configuration.userLevel.servers = readServers(userCfg, "user", null);
  }
  const pluginsRoot = path3.join(agyConfigDir(), "plugins");
  if (fs2.existsSync(pluginsRoot)) {
    for (const name of fs2.readdirSync(pluginsRoot)) {
      const dir = path3.join(pluginsRoot, name);
      const cfg = path3.join(dir, "mcp_config.json");
      if (!fs2.existsSync(cfg)) continue;
      report.configuration.pluginScoped.plugins.push({ name, path: cfg, servers: readServers(cfg, "plugin", dir) });
    }
  }
  if (!report.agy.found) {
    notEvaluatedReasons.push(`agy not found at "${args.agyPath}" \u2014 nothing about path resolution can be measured`);
    if (!args.callStatus) return report;
  }
  const listed = run(args.agyPath, ["mcp", "list"], { cwd: args.project, timeoutMs: 6e4 });
  const listedText = `${listed.stdout}${listed.stderr}`;
  const candidateNames = candidates.flatMap((c) => c.servers);
  const presentButEmpty = candidates.filter((c) => c.present && c.servers.length === 0).map((c) => c.path);
  if (candidateNames.length === 0) {
    report.configuration.projectScoped.evidence = presentButEmpty.length ? `candidate file(s) present but declaring no servers (${presentButEmpty.join(", ")}) \u2014 project-scope support not exercised` : "no project-scoped candidate files present, so their support was not measured on this run";
  } else {
    const honoured = candidateNames.filter((n) => new RegExp(`(^|\\s)${escapeRegExp(n)}\\s`, "m").test(listedText));
    report.configuration.projectScoped.readByAgy = honoured.length > 0;
    report.configuration.projectScoped.evidence = honoured.length > 0 ? `agy mcp list (cwd=${args.project}) reports ${honoured.join(", ")} from the project files` : `agy mcp list (cwd=${args.project}) reports none of ${candidateNames.join(", ")} \u2014 agy 1.5.22 does not read project-scoped MCP config`;
  }
  const target = report.configuration.userLevel.servers.find((s) => s.name === args.server) ?? report.configuration.pluginScoped.plugins.flatMap((p) => p.servers).find((s) => s.name === args.server) ?? null;
  report.handshake.server = target ? args.server : null;
  if (!target) {
    notEvaluatedReasons.push(
      `no "${args.server}" server is configured at user level (${userCfg}) or in any installed plugin \u2014 nothing to handshake`
    );
    return report;
  }
  if (args.live) {
    report.spawnCwd = measureSpawnCwd({ agyPath: args.agyPath, cwd: args.cwd, timeoutSec: args.timeoutSec });
    const live = run(
      args.agyPath,
      ["--output-format", "stream-json", "--print-timeout", "60s", `-p=Reply with: ok`],
      { cwd: args.cwd, timeoutMs: args.timeoutSec * 1e3 }
    );
    let sessionCwd = null;
    for (const line of live.stdout.split("\n")) {
      if (!line.trim()) continue;
      try {
        const evt = JSON.parse(line);
        if (evt.event === "init" && evt.init?.cwd) sessionCwd = String(evt.init.cwd);
      } catch {
      }
    }
    report.agyRun = {
      ran: true,
      exit: live.status,
      sessionCwd,
      serverToolDirs: readServerToolDirs()
    };
  } else {
    notEvaluatedReasons.push("--no-live: the effective cwd was not measured");
  }
  const effectiveCwd = target.level === "user" ? report.spawnCwd.userLevel ?? args.cwd : report.spawnCwd.pluginLevel ?? target.pluginRoot ?? args.cwd;
  let hs = null;
  try {
    const handshakeBudget = Math.min(2e4, Math.max(2e3, Math.floor(args.timeoutSec * 1e3 / 6)));
    hs = await handshake({ command: target.command, args: target.args, cwd: effectiveCwd, timeoutMs: handshakeBudget });
  } catch (err) {
    report.handshake.discover.error = String(err.message);
    notEvaluatedReasons.push(`handshake with ${args.server} did not complete: ${String(err.message)}`);
  }
  report.handshake.command = target.command;
  report.handshake.args = target.args;
  report.handshake.cwd = effectiveCwd;
  report.handshake.workspace = {
    configFound: workspaceConfigFound(effectiveCwd),
    degradedOutput: /DEGRADED/i.test(hs?.stderr ?? "")
  };
  if (hs) {
    report.handshake.discover = { ok: hs.discover.ok, error: hs.discover.error };
    report.handshake.initialize = hs.initialize;
    report.handshake.tools = { count: hs.tools.length, sample: hs.tools.slice(0, 10) };
    report.handshake.unparseableLines = { count: hs.unparseableLines.length, sample: hs.unparseableLines.slice(0, 10) };
    report.handshake.call = hs.call ? { name: hs.call.name, ok: hs.call.ok, error: hs.call.error } : null;
  }
  const spawnMeasured = report.spawnCwd.measured && (target.level === "user" ? report.spawnCwd.userLevel !== null : report.spawnCwd.pluginLevel !== null);
  const agySawServer = Object.entries(report.agyRun.serverToolDirs).some(
    ([name, count]) => count > 0 && (name === args.server || name.endsWith(`_${args.server}`))
  );
  if (!spawnMeasured) notEvaluatedReasons.push(`the ${target.level}-level spawn cwd was not measured`);
  if (!report.handshake.initialize.ok) notEvaluatedReasons.push("the JSON-RPC initialize produced no serverInfo");
  if (args.live && !agySawServer) notEvaluatedReasons.push(`agy recorded no tool schemas for "${args.server}" \u2014 it did not connect on this run`);
  if (hs && !hs.call) notEvaluatedReasons.push(`the server listed no callable tool (${hs.tools.length === 0 ? "its tools/list was empty" : `listed: ${hs.tools.slice(0, 8).join(", ")}`}), so no real tools/call was made (a tools/list-only reading is not a call-path reading)`);
  const protocolViolated = report.handshake.unparseableLines.count > 0;
  const failed = Boolean(report.handshake.discover.error && report.handshake.discover.error !== "Method not found") || hs !== null && !hs.initialize.ok;
  report.verdict = protocolViolated ? "incompatible" : report.handshake.initialize.ok && spawnMeasured && (!args.live || agySawServer) ? "compatible" : failed ? "incompatible" : "not-evaluated";
  return report;
}
function printHuman(r) {
  const out = (s) => process.stdout.write(`${s}
`);
  out(`=== agy-mcp-path-probe (agy ${r.agy.version ?? "not found"}) ===`);
  out(`project: ${r.project}`);
  out(`cwd:     ${r.cwd}`);
  out(`project-scoped config: ${r.configuration.projectScoped.readByAgy === null ? "not-evaluated" : r.configuration.projectScoped.readByAgy ? "READ" : "IGNORED"}`);
  out(`  ${r.configuration.projectScoped.evidence}`);
  out(`user-level: ${r.configuration.userLevel.path} (${r.configuration.userLevel.servers.map((s) => s.name).join(", ") || "none"})`);
  for (const p of r.configuration.pluginScoped.plugins) out(`plugin ${p.name}: ${p.servers.map((s) => s.name).join(", ") || "no servers"}`);
  out(`spawn cwd: user=${r.spawnCwd.userLevel ?? "not measured"} plugin=${r.spawnCwd.pluginLevel ?? "not measured"}`);
  out(`handshake: ${r.handshake.server ?? "no server"} -> ${r.handshake.command ?? "?"} ${(r.handshake.args ?? []).join(" ")} (cwd ${r.handshake.cwd ?? "?"})`);
  out(`  server/discover: ${r.handshake.discover.ok ? "ok" : `fallback (${r.handshake.discover.error ?? "no answer"})`}`);
  out(`  initialize:      ${r.handshake.initialize.ok ? `ok (protocol ${r.handshake.initialize.protocolVersion})` : "FAILED"}`);
  out(`  tools:           ${r.handshake.tools.count}`);
  out(
    `  tools/call:      ${r.handshake.call ? `${r.handshake.call.name} -> ${r.handshake.call.ok ? "ok" : `FAILED (${r.handshake.call.error ?? "unknown"})`}` : "none made (the server listed no callable tool)"}`
  );
  out(
    `  stdout purity:   ${r.handshake.unparseableLines.count === 0 ? "clean (every line parsed as JSON)" : `${r.handshake.unparseableLines.count} NON-JSON line(s) \u2014 a strict client drops this server (first: ${JSON.stringify(r.handshake.unparseableLines.sample[0] ?? "")})`}`
  );
  out(`  workspace cfg:   ${r.handshake.workspace.configFound ? "found" : "NOT found (server degrades)"}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} ===`);
}
function callStatusToken(r) {
  const impure = r.handshake.unparseableLines.count;
  if (impure > 0) return `impure:${impure}`;
  if (!r.handshake.call) return "no-call";
  const c = r.handshake.call;
  return c.ok ? `ok:${c.name}` : `call-failed:${(c.error ?? "unknown").replace(/\s+/g, " ").slice(0, 200)}`;
}
async function main() {
  const args = parseArgs2(process.argv.slice(2));
  const report = await probe(args);
  if (args.callStatus) {
    process.stdout.write(`${callStatusToken(report)}
`);
    process.exit(0);
  }
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
  else printHuman(report);
  process.exit(report.verdict === "compatible" ? 0 : report.verdict === "incompatible" ? 1 : 3);
}
await main();
export {
  callStatusToken,
  probe
};
