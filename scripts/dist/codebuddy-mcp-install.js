#!/usr/bin/env node --experimental-strip-types
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codebuddy-mcp-install.ts
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/gate-script-base.ts
import fs from "node:fs";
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
function readJsonOrNull(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codebuddy-host-cli-lib.ts
import { spawnSync } from "node:child_process";
function runHostCli(bin, args, scope) {
  const r = spawnSync(bin, args, {
    ...scope.cwd === void 0 ? {} : { cwd: scope.cwd },
    encoding: "utf8",
    timeout: scope.timeoutMs,
    env: { ...process.env, HOME: scope.home, CODEBUDDY_CONFIG_DIR: scope.configDir }
  });
  const stdout = r.stdout ?? "";
  const stderr = r.stderr ?? "";
  return {
    status: r.status,
    error: r.error ? String(r.error.code ?? r.error.message) : null,
    stdout,
    stderr,
    out: `${stdout}${stderr}`
  };
}

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codebuddy-mcp-install.ts
var SERVER_NAME = "quay";
var STABLE_DIST_REL = path2.posix.join(".local", "share", "quay", "quay.js");
var USAGE = [
  "codebuddy-mcp-install \u2014 install/verify/uninstall quay's MCP server in a CodeBuddy user config",
  "",
  "usage: node --experimental-strip-types plugin/scripts/codebuddy-mcp-install.ts [options]",
  "",
  "  --json               machine-readable report",
  "  --config-dir <dir>   CodeBuddy config dir (default: $CODEBUDDY_CONFIG_DIR, else $HOME/.codebuddy)",
  "  --home <dir>         HOME used to expand `~` in the declared args (default: $HOME)",
  "  --declaration <f>    the tracked declaration (default: plugin/codebuddy/mcp_config.json)",
  "  --dry-run            print the plan, write nothing",
  "  --verify             judge an existing install, write nothing",
  "  --uninstall          remove only the `quay` member (other entries stay verbatim)",
  "  --live               also read `codebuddy mcp list` (read-only, one spawn)",
  "  --codebuddy <path>   the CLI to read (default: codebuddy)",
  "  --timeout <seconds>  per-spawn timeout (default: 60)",
  "",
  "Modes are mutually exclusive: install (default) | --verify | --uninstall | --dry-run.",
  "Exit: 0 installed/unchanged/verified \xB7 1 a check failed \xB7 3 not evaluated"
].join("\n");
var parsed = parseArgs(process.argv, {
  minArgs: 0,
  usage: "[--json] [--config-dir <dir>] [--home <dir>] [--declaration <file>] [--dry-run|--verify|--uninstall] [--live]",
  flags: {
    json: { type: "boolean" },
    "config-dir": { type: "string" },
    home: { type: "string" },
    declaration: { type: "string" },
    "dry-run": { type: "boolean" },
    verify: { type: "boolean" },
    uninstall: { type: "boolean" },
    live: { type: "boolean" },
    codebuddy: { type: "string" },
    timeout: { type: "string" }
  },
  help: "return",
  unknown: "reject"
});
if (parsed.help) helpExit(USAGE);
if (parsed.error) {
  console.error(parsed.error);
  process.exit(2);
}
var AS_JSON = parsed.flags.json === true;
var HOME = path2.resolve(typeof parsed.flags.home === "string" ? parsed.flags.home : process.env.HOME || os.homedir());
var CONFIG_DIR = path2.resolve(
  typeof parsed.flags["config-dir"] === "string" ? parsed.flags["config-dir"] : process.env.CODEBUDDY_CONFIG_DIR || path2.join(HOME, ".codebuddy")
);
var CONFIG_FILE = path2.join(CONFIG_DIR, ".mcp.json");
var DECLARATION = path2.resolve(
  typeof parsed.flags.declaration === "string" ? parsed.flags.declaration : path2.join(import.meta.dirname, "..", "codebuddy", "mcp_config.json")
);
var CLI = typeof parsed.flags.codebuddy === "string" ? parsed.flags.codebuddy : "codebuddy";
var TIMEOUT_MS = Number(typeof parsed.flags.timeout === "string" ? parsed.flags.timeout : 60) * 1e3;
var DO_LIVE = parsed.flags.live === true;
var MODE = parsed.flags.uninstall === true ? "uninstall" : parsed.flags.verify === true ? "verify" : parsed.flags["dry-run"] === true ? "dry-run" : "install";
function readDeclaration() {
  const doc = readJsonOrNull(DECLARATION);
  if (!doc) return { file: DECLARATION, entry: null, reasons: [`${DECLARATION} is missing or not JSON`] };
  const raw = doc?.mcpServers?.[SERVER_NAME];
  if (!raw || typeof raw !== "object") {
    return { file: DECLARATION, entry: null, reasons: [`${DECLARATION} declares no mcpServers.${SERVER_NAME}`] };
  }
  const reasons = [];
  if (typeof raw.command !== "string" || raw.command.trim() === "") reasons.push("the declared entry has no command");
  if (!Array.isArray(raw.args) || raw.args.some((a) => typeof a !== "string")) {
    reasons.push("the declared entry has no string args array");
  }
  if (reasons.length > 0) return { file: DECLARATION, entry: null, reasons };
  return {
    file: DECLARATION,
    entry: { type: typeof raw.type === "string" ? raw.type : "stdio", command: raw.command, args: [...raw.args], ...raw.env ? { env: raw.env } : {} },
    reasons: []
  };
}
function expandHomeArg(a) {
  return a === "~" ? HOME : a.startsWith("~/") ? path2.join(HOME, a.slice(2)) : a;
}
function desiredEntry(decl2) {
  return {
    ...decl2,
    args: decl2.args.map(expandHomeArg),
    ...decl2.env ? { env: Object.fromEntries(Object.entries(decl2.env).map(([k, v]) => [k, expandHomeArg(v)])) } : {}
  };
}
function skipWs(t, i) {
  while (i < t.length && (t[i] === " " || t[i] === "	" || t[i] === "\n" || t[i] === "\r")) i++;
  return i;
}
function stringEnd(t, i) {
  if (t[i] !== '"') return -1;
  let j = i + 1;
  while (j < t.length) {
    if (t[j] === "\\") {
      j += 2;
      continue;
    }
    if (t[j] === '"') return j + 1;
    j++;
  }
  return -1;
}
function valueEnd(t, i) {
  const c = t[i];
  if (c === '"') return stringEnd(t, i);
  if (c === "{" || c === "[") {
    let depth = 0;
    let j2 = i;
    while (j2 < t.length) {
      const ch = t[j2];
      if (ch === '"') {
        const e = stringEnd(t, j2);
        if (e < 0) return -1;
        j2 = e;
        continue;
      }
      if (ch === "{" || ch === "[") depth++;
      else if (ch === "}" || ch === "]") {
        depth--;
        if (depth === 0) return j2 + 1;
      }
      j2++;
    }
    return -1;
  }
  let j = i;
  while (j < t.length && t[j] !== "," && t[j] !== "}" && t[j] !== "]") j++;
  while (j > i && /\s/.test(t[j - 1])) j--;
  return j;
}
function scanObject(t, objStart) {
  if (t[objStart] !== "{") return null;
  const members = [];
  let i = skipWs(t, objStart + 1);
  if (t[i] === "}") return { members, objEnd: i + 1 };
  for (; ; ) {
    i = skipWs(t, i);
    if (t[i] !== '"') return null;
    const keyEnd = stringEnd(t, i);
    if (keyEnd < 0) return null;
    let name;
    try {
      name = String(JSON.parse(t.slice(i, keyEnd)));
    } catch {
      return null;
    }
    const start = i;
    i = skipWs(t, keyEnd);
    if (t[i] !== ":") return null;
    i = skipWs(t, i + 1);
    const valueStart = i;
    const end = valueEnd(t, i);
    if (end < 0) return null;
    members.push({ name, start, end, valueStart });
    i = skipWs(t, end);
    if (t[i] === ",") {
      i++;
      continue;
    }
    if (t[i] === "}") return { members, objEnd: i + 1 };
    return null;
  }
}
function locateMcpServers(t) {
  const topStart = skipWs(t, 0);
  const top = scanObject(t, topStart);
  if (!top) return null;
  const ms = top.members.find((m) => m.name === "mcpServers");
  if (!ms) return null;
  const at = ms.valueStart;
  if (t[at] !== "{") return null;
  const inner = scanObject(t, at);
  if (!inner) return null;
  return { top, at, inner };
}
function memberText(indent, name, value) {
  return `${indent}${JSON.stringify(name)}: ${JSON.stringify(value, null, 2).replace(/\n/g, `
${indent}`)}`;
}
function detectMemberIndent(t, inner) {
  if (inner.members.length === 0) {
    const lineStart2 = t.lastIndexOf("\n", inner.objEnd) + 1;
    const objIndent = /^[ \t]*/.exec(t.slice(lineStart2))?.[0] ?? "";
    return `${objIndent}  `;
  }
  const lineStart = t.lastIndexOf("\n", inner.members[0].start) + 1;
  return /^[ \t]*/.exec(t.slice(lineStart))?.[0] ?? "  ";
}
function mergeEntry(raw, entry) {
  const loc = locateMcpServers(raw);
  if (!loc) {
    return { text: null, mode: "unsupported", detail: "the config is valid JSON but the `mcpServers` object could not be located positionally \u2014 refusing to rewrite foreign entries" };
  }
  const indent = detectMemberIndent(raw, loc.inner);
  const existing = loc.inner.members.find((m) => m.name === SERVER_NAME);
  if (existing) {
    const parsedExisting = (() => {
      try {
        return JSON.parse(raw.slice(existing.valueStart, existing.end));
      } catch {
        return void 0;
      }
    })();
    if (JSON.stringify(parsedExisting) === JSON.stringify(entry)) {
      return { text: raw, mode: "unchanged", detail: `${SERVER_NAME} already equals the declared entry \u2014 nothing written` };
    }
    const text2 = raw.slice(0, existing.start) + memberText(indent, SERVER_NAME, entry) + raw.slice(existing.end);
    return { text: text2, mode: "verbatim", detail: `replaced the existing ${SERVER_NAME} member only (${raw.length} -> ${text2.length} bytes)` };
  }
  const member = memberText(indent, SERVER_NAME, entry);
  const close = loc.inner.objEnd - 1;
  const last = loc.inner.members[loc.inner.members.length - 1];
  if (last) {
    const between2 = raw.slice(last.end, close);
    const text2 = `${raw.slice(0, last.end)},
${member}${between2}${raw.slice(close)}`;
    return { text: text2, mode: "verbatim", detail: `inserted the ${SERVER_NAME} member only (${raw.length} -> ${text2.length} bytes)` };
  }
  const between = raw.slice(loc.at + 1, close);
  const text = `${raw.slice(0, loc.at + 1)}
${member}${between}${raw.slice(close)}`;
  return { text, mode: "verbatim", detail: `inserted the ${SERVER_NAME} member into the empty mcpServers object (${raw.length} -> ${text.length} bytes)` };
}
function removeEntry(raw) {
  const loc = locateMcpServers(raw);
  if (!loc) return { text: null, mode: "unsupported", detail: "the `mcpServers` object could not be located positionally" };
  const idx = loc.inner.members.findIndex((m) => m.name === SERVER_NAME);
  if (idx < 0) return { text: raw, mode: "unchanged", detail: `no ${SERVER_NAME} member to remove` };
  const me = loc.inner.members[idx];
  const isLast = idx === loc.inner.members.length - 1;
  let start = me.start;
  let end = me.end;
  if (isLast && idx > 0) {
    const prev = loc.inner.members[idx - 1];
    start = prev.end;
    const between = raw.slice(prev.end, me.start);
    const commaAt = between.indexOf(",");
    start = prev.end + (commaAt >= 0 ? commaAt : 0);
  } else if (!isLast) {
    const after = raw.slice(me.end);
    const commaAt = after.indexOf(",");
    end = me.end + (commaAt >= 0 ? commaAt + 1 : 0);
  }
  const text = raw.slice(0, start) + raw.slice(end);
  return { text, mode: "removed", detail: `removed the ${SERVER_NAME} member only (${raw.length} -> ${text.length} bytes)` };
}
var checks = [];
var push = (name, state, detail) => checks.push({ name, state, detail });
var readings = {};
function verdictOfChecks(cs) {
  if (cs.some((c) => c.state === "failed")) return "failed";
  if (cs.some((c) => c.state === "not-evaluated")) return "not-evaluated";
  return "passed";
}
function readConfigText() {
  try {
    return { text: fs2.readFileSync(CONFIG_FILE, "utf8"), presence: "readable", reason: "" };
  } catch (err) {
    const code = String(err?.code ?? "");
    return code === "ENOENT" ? { text: null, presence: "absent", reason: `${CONFIG_FILE} does not exist yet` } : { text: null, presence: "unreadable", reason: `${CONFIG_FILE} is unreadable (${code || err?.message})` };
  }
}
var CLI_SCOPE = { home: HOME, configDir: CONFIG_DIR, timeoutMs: TIMEOUT_MS, cwd: CONFIG_DIR };
function cliVersion() {
  const r = runHostCli(CLI, ["--version"], CLI_SCOPE);
  if (r.error) return { present: false, version: null, error: r.error };
  const m = r.stdout.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
  return { present: r.status === 0, version: m ? m[0] : null, error: r.status === 0 ? null : `exit ${r.status}` };
}
function parseServers(text) {
  try {
    const doc = JSON.parse(text);
    const servers = doc?.mcpServers;
    return servers && typeof servers === "object" && !Array.isArray(servers) ? servers : null;
  } catch {
    return null;
  }
}
function foreignNames(servers) {
  return servers ? Object.keys(servers).filter((n) => n !== SERVER_NAME) : [];
}
function verifyEntry(servers, want2) {
  const entry = servers[SERVER_NAME];
  if (!entry || typeof entry !== "object") {
    return { name: "server.registered", state: "failed", detail: `mcpServers.${SERVER_NAME} is absent` };
  }
  const argv02 = Array.isArray(entry.args) ? entry.args[0] : void 0;
  if (typeof argv02 !== "string" || argv02 === "") {
    return { name: "server.registered", state: "failed", detail: `mcpServers.${SERVER_NAME}.args[0] is ${JSON.stringify(argv02 ?? null)}` };
  }
  const resolved = path2.resolve(expandHomeArg(argv02));
  const exists = (() => {
    try {
      fs2.accessSync(resolved);
      return true;
    } catch {
      return false;
    }
  })();
  readings.serverArgv = { command: entry.command ?? null, args: entry.args ?? null, env: entry.env ?? null };
  readings.serverArgv0 = resolved;
  if (!exists) {
    return { name: "server.registered", state: "failed", detail: `mcpServers.${SERVER_NAME}.args[0]=${argv02} does not resolve (${resolved})` };
  }
  const same = JSON.stringify(entry) === JSON.stringify(want2);
  return same ? { name: "server.registered", state: "passed", detail: `mcpServers.${SERVER_NAME} == the declared entry (args[0]=${argv02}, resolves)` } : { name: "server.registered", state: "passed", detail: `mcpServers.${SERVER_NAME} present and resolvable, but it DIFFERS from the declaration (installed args=${JSON.stringify(entry.args ?? null)}, declared args=${JSON.stringify(want2.args)}) \u2014 run the installer to converge` };
}
function liveCheck() {
  const v = cliVersion();
  readings.cli = v;
  if (!v.present) return { name: "live.mcpRow", state: "not-evaluated", detail: `the CodeBuddy CLI could not be read (${v.error}) \u2014 a missing client is not a pass` };
  const r = runHostCli(CLI, ["mcp", "list"], CLI_SCOPE);
  readings.liveListExit = r.status;
  if (r.error || r.status !== 0) {
    return { name: "live.mcpRow", state: "not-evaluated", detail: `\`mcp list\` could not be read (error=${r.error ?? "none"}, exit=${String(r.status)}, stderr=${r.stderr.trim().slice(0, 200)})` };
  }
  const row = r.stdout.split(/\r?\n/).find((l) => new RegExp(`^\\s*${SERVER_NAME}\\s*:`).test(l));
  readings.liveRow = row ? row.trim() : null;
  if (!row) return { name: "live.mcpRow", state: "failed", detail: `codebuddy mcp list has no ${SERVER_NAME} row` };
  return /✓\s*Connected/.test(row) ? { name: "live.mcpRow", state: "passed", detail: `${row.trim()} (a connect row, not a tool count \u2014 see codebuddy-stage1-selfcheck)` } : { name: "live.mcpRow", state: "failed", detail: `the ${SERVER_NAME} row is not connected: ${row.trim()}` };
}
function emit(verdict, mode, extra = {}) {
  const failed = verdict === "failed";
  const notEval = verdict === "not-evaluated";
  const exit = failed ? 1 : notEval ? 3 : 0;
  const report = {
    installer: "codebuddy-mcp-install",
    mode,
    configFile: CONFIG_FILE,
    configDir: CONFIG_DIR,
    home: HOME,
    declaration: DECLARATION,
    verdict,
    exit,
    checks,
    readings,
    ...extra
  };
  if (AS_JSON) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    console.log(`codebuddy-mcp-install \u2014 ${mode}: ${CONFIG_FILE}`);
    for (const c of checks) {
      const mark = c.state === "passed" ? "PASS" : c.state === "failed" ? "FAIL" : "NOT-EVALUATED";
      console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`);
    }
    console.log(`
=== RESULT: ${verdict.toUpperCase()} (exit ${exit}) ===`);
  }
  process.exit(exit);
}
var decl = readDeclaration();
readings.declarationOk = decl.entry !== null;
readings.declaredEntry = decl.entry;
if (!decl.entry) {
  push("declaration.readable", "not-evaluated", decl.reasons.join("; "));
  emit("not-evaluated", MODE);
}
var want = desiredEntry(decl.entry);
readings.desiredEntry = want;
push("declaration.readable", "passed", `${decl.file} -> ${SERVER_NAME} args=${JSON.stringify(want.args)}`);
var argv0 = want.args[0] ?? "";
var isStableDist = path2.resolve(argv0) === path2.join(HOME, STABLE_DIST_REL);
push(
  "declaration.stableDist",
  isStableDist ? "passed" : "failed",
  isStableDist ? `args[0] expands to the stable dist ${path2.join(HOME, STABLE_DIST_REL)}` : `args[0] expands to ${argv0}, not the stable dist ${path2.join(HOME, STABLE_DIST_REL)}`
);
push("declaration.mcpSubcommand", want.args.includes("mcp") ? "passed" : "failed", `args=${JSON.stringify(want.args)} ${want.args.includes("mcp") ? "carries" : "lacks"} the \`mcp\` subcommand`);
var before = readConfigText();
readings.configPresent = before.text !== null;
if (MODE === "verify") {
  if (before.text === null) {
    push("config.readable", "not-evaluated", `${before.reason} \u2014 there is no installed state to verify`);
    emit("not-evaluated", MODE);
  }
  push("config.readable", "passed", `${CONFIG_FILE} (${Buffer.byteLength(before.text, "utf8")} B)`);
  const servers = parseServers(before.text);
  if (!servers) {
    push("config.shape", "not-evaluated", `${CONFIG_FILE} is not JSON or carries no mcpServers object \u2014 no reading can be taken`);
    emit("not-evaluated", MODE);
  }
  push("config.shape", "passed", `mcpServers carries ${Object.keys(servers).length} entry/entries`);
  push("foreign.preserved", "passed", `entries this tool did not create: ${JSON.stringify(foreignNames(servers))} (a verify pass writes nothing)`);
  const entryCheck = verifyEntry(servers, want);
  checks.push({ ...entryCheck, name: "server.registered" });
  if (DO_LIVE) checks.push(liveCheck());
  const v = verdictOfChecks(checks);
  emit(v === "passed" ? "verified" : v, MODE);
}
if (MODE === "uninstall") {
  if (before.text === null) {
    push("config.readable", before.presence === "absent" ? "passed" : "not-evaluated", before.reason);
    emit(before.presence === "absent" ? "unchanged" : "not-evaluated", MODE);
  }
  const merged2 = removeEntry(before.text);
  if (merged2.text === null) {
    push("config.shape", "not-evaluated", merged2.detail);
    emit("not-evaluated", MODE);
  }
  if (merged2.mode === "unchanged") {
    push("server.registered", "passed", merged2.detail);
    emit("unchanged", MODE);
  }
  fs2.writeFileSync(CONFIG_FILE, merged2.text);
  push("server.removed", "passed", merged2.detail);
  const after = parseServers(fs2.readFileSync(CONFIG_FILE, "utf8"));
  push("foreign.preserved", after ? "passed" : "failed", after ? `remaining entries: ${JSON.stringify(foreignNames(after))}` : "the rewritten config is no longer parseable");
  emit("uninstalled", MODE);
}
var baseText = before.text;
if (baseText === null) {
  if (before.presence === "unreadable") {
    push("config.readable", "not-evaluated", before.reason);
    emit("not-evaluated", MODE);
  }
  push("config.readable", "passed", `${before.reason} \u2014 a fresh config will be created`);
  baseText = `${JSON.stringify({ mcpServers: {} }, null, 2)}
`;
  readings.configCreated = true;
} else {
  push("config.readable", "passed", `${CONFIG_FILE} (${Buffer.byteLength(baseText, "utf8")} B)`);
}
var serversBefore = parseServers(baseText);
if (!serversBefore) {
  push("config.shape", "not-evaluated", baseText === before.text ? `${CONFIG_FILE} is not JSON or carries no mcpServers object \u2014 refusing to overwrite it` : "the empty base config is unparseable");
  emit("not-evaluated", MODE);
}
readings.foreignEntriesBefore = foreignNames(serversBefore);
var merged = mergeEntry(baseText, want);
if (merged.text === null) {
  push("config.shape", "not-evaluated", merged.detail);
  emit("not-evaluated", MODE);
}
readings.mergeMode = merged.mode;
if (MODE === "dry-run") {
  push("install.plan", "passed", merged.detail);
  emit("would-install", MODE, { plannedText: merged.text });
}
if (merged.mode === "unchanged") {
  push("install.idempotent", "passed", `${merged.detail}; the file was not written`);
} else {
  fs2.mkdirSync(CONFIG_DIR, { recursive: true });
  fs2.writeFileSync(CONFIG_FILE, merged.text);
  push("install.idempotent", "passed", `${merged.detail}; a second run with the same declaration writes nothing`);
}
var afterServers = parseServers(fs2.readFileSync(CONFIG_FILE, "utf8"));
push(
  "foreign.preserved",
  afterServers && JSON.stringify(foreignNames(afterServers)) === JSON.stringify(readings.foreignEntriesBefore) ? "passed" : "failed",
  afterServers ? `entries this tool did not create: ${JSON.stringify(foreignNames(afterServers))} (verbatim merge, mode=${merged.mode})` : "the written config is not parseable"
);
checks.push(verifyEntry(afterServers ?? {}, want));
if (DO_LIVE) checks.push(liveCheck());
var finalVerdict = verdictOfChecks(checks);
emit(finalVerdict === "passed" ? merged.mode === "unchanged" ? "unchanged" : "installed" : finalVerdict, MODE);
