#!/usr/bin/env node --experimental-strip-types
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/host-doctor.ts
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";
import { spawnSync } from "node:child_process";

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/gate-script-base.ts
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

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/host-doctor.ts
var USAGE = [
  "host-doctor \u2014 READ-ONLY machine doctor for the Claude Code / Codex / agy / CodeBuddy quay surfaces",
  "",
  "usage: node --experimental-strip-types plugin/scripts/host-doctor.ts [options]",
  "",
  "  --json               machine-readable report (one object: { hosts, verdict, exit })",
  "  --workspace <dir>    project whose .claude/.codex/.agents state is judged (default: cwd)",
  "  --home <dir>         HOME to read user-level installs from (default: $HOME)",
  "  --host <id>          limit to one host: claude | codex | agy | codebuddy (default: all four)",
  "",
  "Exit: 0 compatible \xB7 1 incompatible \xB7 3 not-evaluated",
  "\u26D4 READ-ONLY: no install, no write, no rewrite of any host config."
].join("\n");
var parsed = parseArgs(process.argv, {
  minArgs: 0,
  usage: "[--json] [--workspace <dir>] [--home <dir>] [--host claude|codex|agy]",
  flags: {
    json: { type: "boolean" },
    workspace: { type: "string" },
    home: { type: "string" },
    host: { type: "string" }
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
var WORKSPACE = path2.resolve(typeof parsed.flags.workspace === "string" ? parsed.flags.workspace : process.cwd());
var HOME = path2.resolve(typeof parsed.flags.home === "string" ? parsed.flags.home : process.env.HOME || os.homedir());
var ONLY = typeof parsed.flags.host === "string" ? parsed.flags.host : null;
function readText(file) {
  try {
    return fs2.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}
function exists(file) {
  try {
    fs2.accessSync(file);
    return true;
  } catch {
    return false;
  }
}
function isDir(file) {
  try {
    return fs2.statSync(file).isDirectory();
  } catch {
    return false;
  }
}
function expandHome(p) {
  return p.startsWith("~/") ? path2.join(HOME, p.slice(2)) : p;
}
function dirNames(dir) {
  try {
    return fs2.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => e.name).sort();
  } catch {
    return [];
  }
}
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd || WORKSPACE,
    encoding: "utf8",
    timeout: opts.timeoutMs ?? 15e3
  });
  if (r.error) return null;
  return { ok: r.status === 0, out: `${r.stdout || ""}${r.stderr || ""}` };
}
function which(cmd) {
  const dirs = (process.env.PATH || "").split(path2.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path2.join(dir, cmd);
    try {
      fs2.accessSync(candidate, fs2.constants.X_OK);
      if (fs2.statSync(candidate).isFile()) return true;
    } catch {
    }
  }
  return false;
}
var IS_DEV_WORKSPACE = exists(path2.join(WORKSPACE, "plugin", "hosts.json"));
var HOSTS_JSON = readJsonOrNull(path2.join(import.meta.dirname, "..", "hosts.json"));
function portableNames() {
  return (HOSTS_JSON?.portableSkills || []).map((s) => s.name);
}
function packageName(skill) {
  const e = (HOSTS_JSON?.portableSkills || []).find((s) => s.name === skill);
  return e?.packageName || skill;
}
function allSkillNames() {
  return [...portableNames(), ...Object.keys(HOSTS_JSON?.hostOnlySkills || {})];
}
function skillFile(name) {
  for (const root of [WORKSPACE, path2.join(import.meta.dirname, "..", "..")]) {
    const f = path2.join(root, "plugin", "skills", name, "SKILL.md");
    if (exists(f)) return f;
  }
  return null;
}
function stableDistVersion() {
  const dist = path2.join(HOME, ".local", "share", "quay", "quay.js");
  if (!exists(dist)) return null;
  const r = run(process.execPath, [dist, "--version"], { cwd: HOME });
  if (!r || !r.ok) return null;
  const m = r.out.match(/\d+\.\d+\.\d+(?:-[\w.]+)?/);
  return m ? m[0] : null;
}
function tomlQuayTable(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*\[mcp_servers\.quay\]\s*$/.test(l));
  if (start < 0) return null;
  const out = {};
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*\[/.test(l)) break;
    const m = l.match(/^\s*([A-Za-z0-9_-]+)\s*=\s*(.+?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}
function argsFromTomlValue(v) {
  if (!v) return [];
  const m = v.match(/\[(.*)\]/);
  if (!m) return [];
  return [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]);
}
function verdictOf(checks) {
  if (checks.some((c) => c.state === "failed")) return "incompatible";
  if (checks.some((c) => c.state === "not-evaluated")) return "not-evaluated";
  return "compatible";
}
function doctorClaude() {
  const checks = [];
  const readings = {};
  const h = HOSTS_JSON?.hosts?.claude;
  const recordsFile = expandHome(h?.userInstall?.recordsFile || "~/.claude/plugins/installed_plugins.json");
  const userSettingsFile = expandHome(h?.userInstall?.settingsFile || "~/.claude/settings.json");
  const records = readJsonOrNull(recordsFile);
  const entries = records?.plugins?.["quay@quay"] || [];
  const userEntry = entries.find((e) => e?.scope === "user");
  const projectEntries = entries.filter((e) => e?.scope === "project");
  readings.recordsFile = recordsFile;
  readings.userVersion = userEntry?.version ?? null;
  readings.userInstallPath = userEntry?.installPath ?? null;
  readings.projectScopedRecords = projectEntries.length;
  readings.projectScopedVersions = [...new Set(projectEntries.map((e) => e?.version))];
  checks.push(userEntry ? { name: "claude.userScopeInstall", state: "passed", detail: `quay@quay user-scope ${userEntry.version} at ${userEntry.installPath}` } : { name: "claude.userScopeInstall", state: records ? "failed" : "not-evaluated", detail: records ? "no user-scope quay@quay record" : `cannot read ${recordsFile}` });
  checks.push(projectEntries.length === 0 ? { name: "claude.noProjectScopePins", state: "passed", detail: "0 project-scope install records (user-space is the only channel)" } : {
    name: "claude.noProjectScopePins",
    state: "failed",
    detail: `${projectEntries.length} project-scope records pin quay@quay ${[...new Set(projectEntries.map((e) => e?.version))].join(",")} and stop following user-scope upgrades \u2014 remove them; the user-scope install already enables every project`
  });
  const userSettings = readJsonOrNull(userSettingsFile);
  if (!userSettings) {
    checks.push({ name: "claude.userSettings", state: "not-evaluated", detail: `cannot read ${userSettingsFile}` });
  } else {
    const enabled = userSettings.enabledPlugins || {};
    readings.userEnabledPlugins = enabled;
    checks.push(enabled["quay@quay"] === true ? { name: "claude.userEnableReleaseChannel", state: "passed", detail: 'enabledPlugins["quay@quay"] = true' } : { name: "claude.userEnableReleaseChannel", state: "failed", detail: "user-level settings do not enable the release channel quay@quay (AC-161 allows it)" });
    const devKeys = Object.keys(enabled).filter((k) => k.includes("quay") && k !== "quay@quay");
    checks.push(devKeys.length === 0 ? { name: "claude.noDevChannelAtUserLevel", state: "passed", detail: "no quay dev/directory enable key at user level (AC-161)" } : { name: "claude.noDevChannelAtUserLevel", state: "failed", detail: `user-level enabledPlugins carries dev key(s): ${devKeys.join(", ")}` });
  }
  const proj = readJsonOrNull(path2.join(WORKSPACE, ".claude", "settings.json"));
  const local = readJsonOrNull(path2.join(WORKSPACE, ".claude", "settings.local.json"));
  const projEnabled = { ...proj?.enabledPlugins || {}, ...local?.enabledPlugins || {} };
  readings.workspaceEnabledPlugins = projEnabled;
  const devOn = projEnabled["quay@quay-dev"] === true;
  const publishedOff = projEnabled["quay@quay"] === false;
  const publishedOn = projEnabled["quay@quay"] === true;
  if (devOn && publishedOn) {
    checks.push({ name: "claude.workspaceChannel", state: "failed", detail: "both quay@quay-dev and quay@quay are enabled in this workspace \u2014 two skills/MCP copies can load" });
  } else if (devOn) {
    checks.push({
      name: "claude.workspaceChannel",
      state: publishedOff ? "passed" : "failed",
      detail: publishedOff ? "dev channel (quay@quay-dev) enabled; published quay@quay explicitly disabled" : "dev channel enabled but published quay@quay is NOT explicitly disabled (a user-level enable can double-load)"
    });
  } else {
    checks.push({ name: "claude.workspaceChannel", state: "passed", detail: publishedOn ? "published channel enabled at project level" : "no project-level override (inherits user level)" });
  }
  const installPath = userEntry?.installPath ? String(userEntry.installPath) : null;
  if (installPath && isDir(installPath)) {
    const skills = dirNames(path2.join(installPath, "skills"));
    readings.installedSkills = skills;
    const want2 = allSkillNames().sort();
    const missing = want2.filter((s) => !skills.includes(s));
    checks.push(missing.length === 0 && skills.every((s) => want2.includes(s)) ? { name: "claude.installedSkillsMatch", state: "passed", detail: `${skills.length} skills == declared ${want2.length}` } : { name: "claude.installedSkillsMatch", state: "failed", detail: `installed ${skills.length} vs declared ${want2.length}; missing=${JSON.stringify(missing)}; extra=${JSON.stringify(skills.filter((s) => !want2.includes(s)))}` });
    const mcp = path2.join(installPath, ".mcp.json");
    checks.push(exists(mcp) ? { name: "claude.installedMcpEntry", state: "passed", detail: `${mcp} present` } : { name: "claude.installedMcpEntry", state: "failed", detail: `${mcp} missing` });
  } else {
    checks.push({ name: "claude.installedSkillsMatch", state: userEntry ? "failed" : "not-evaluated", detail: userEntry ? `installPath is not a directory: ${installPath}` : "no user-scope install to inspect" });
  }
  const distV = stableDistVersion();
  readings.stableDistVersion = distV;
  readings.versionSkew = distV && userEntry?.version ? { userVersion: userEntry.version, stableDist: distV, equal: distV === userEntry.version } : null;
  if (!distV || !userEntry?.version) {
    checks.push({ name: "claude.versionSkewVsStableDist", state: "not-evaluated", detail: `stable dist version=${distV ?? "unreadable"}, claude user version=${userEntry?.version ?? "unreadable"}` });
  } else if (IS_DEV_WORKSPACE) {
    checks.push({
      name: "claude.versionSkewVsStableDist",
      state: "passed",
      detail: `dev workspace: user-scope ${userEntry.version} vs stable dist ${distV} \u2014 recorded as a reading, not a red (quay@quay-dev supplies this repo's capability)`
    });
  } else {
    checks.push(distV === userEntry.version ? { name: "claude.versionSkewVsStableDist", state: "passed", detail: `claude user install == stable dist == ${distV}` } : { name: "claude.versionSkewVsStableDist", state: "failed", detail: `claude user install ${userEntry.version} != stable dist ${distV}` });
  }
  return { host: "claude", verdict: verdictOf(checks), checks, readings };
}
function doctorCodex() {
  const checks = [];
  const readings = {};
  const h = HOSTS_JSON?.hosts?.codex;
  const userConfig = expandHome(h?.userInstall?.config || "~/.codex/config.toml");
  const pluginDir = expandHome(h?.userInstall?.pluginDir || "~/.codex/quay-marketplace/plugins/quay");
  const workspaceConfig = path2.join(WORKSPACE, h?.mcp?.projectConfig || ".codex/config.toml");
  const isDevWorkspace = IS_DEV_WORKSPACE;
  const userText = readText(userConfig);
  readings.userConfig = userConfig;
  readings.devWorkspace = isDevWorkspace;
  if (userText === null) {
    checks.push({ name: "codex.userPluginEnabled", state: "not-evaluated", detail: `cannot read ${userConfig}` });
  } else {
    const hasMarketplace = /\[marketplaces\.quay-local\]/.test(userText);
    const enabled = /\[plugins\."?quay@quay-local"?\]\s*\n(?:[^\n]*\n)*?enabled\s*=\s*true/.test(userText);
    checks.push(hasMarketplace && enabled ? { name: "codex.userPluginEnabled", state: "passed", detail: "quay-local marketplace declared and quay@quay-local enabled at user level" } : { name: "codex.userPluginEnabled", state: "failed", detail: `marketplace=${hasMarketplace}, plugin enabled=${enabled} in ${userConfig}` });
  }
  const manifest = readJsonOrNull(path2.join(pluginDir, ".codex-plugin", "plugin.json"));
  readings.installedVersion = manifest?.version ?? null;
  if (!manifest) {
    checks.push({ name: "codex.installedPackage", state: "not-evaluated", detail: `no installed package at ${pluginDir}` });
  } else {
    checks.push({ name: "codex.installedPackage", state: "passed", detail: `quay ${manifest.version} at ${pluginDir}` });
    const skills = dirNames(path2.join(pluginDir, "skills"));
    const want2 = portableNames().map(packageName).sort();
    const missing = want2.filter((s) => !skills.includes(s));
    const extra = skills.filter((s) => !want2.includes(s));
    readings.installedSkills = skills;
    checks.push(missing.length === 0 && extra.length === 0 ? { name: "codex.installedSkillsMatch", state: "passed", detail: `${skills.length} skills == declared ${want2.length}` } : { name: "codex.installedSkillsMatch", state: "failed", detail: `installed ${skills.length} vs declared ${want2.length}; missing=${JSON.stringify(missing)}; extra=${JSON.stringify(extra)}` });
    const mcp = readJsonOrNull(path2.join(pluginDir, ".mcp.json"));
    const entry = mcp?.mcpServers?.quay?.args?.[0];
    readings.installedMcpEntry = entry ?? null;
    checks.push(entry && exists(expandHome(String(entry))) ? { name: "codex.installedMcpEntry", state: "passed", detail: `${entry} exists` } : { name: "codex.installedMcpEntry", state: "failed", detail: `installed .mcp.json quay args[0]=${entry ?? "missing"} does not resolve` });
  }
  const wsText = readText(workspaceConfig);
  if (wsText === null) {
    checks.push({ name: "codex.workspaceConfig", state: "not-evaluated", detail: `no ${workspaceConfig} (relies on the user-level plugin; allowed)` });
    if (!isDevWorkspace) {
      checks.push({ name: "codex.consumerProjectMcp", state: "passed", detail: `no ${workspaceConfig} \u2014 the consumer re-declares no server; the user-level plugin supplies it` });
    }
  } else {
    const table = tomlQuayTable(wsText);
    readings.workspaceQuayTable = table;
    if (!table) {
      checks.push({ name: "codex.workspaceConfig", state: "passed", detail: "no project-scoped [mcp_servers.quay] (user-level plugin supplies it)" });
      if (isDevWorkspace) {
        checks.push({ name: "codex.devWorkspaceMcpSource", state: "not-evaluated", detail: "no project-scoped [mcp_servers.quay] table \u2014 the spawn source cannot be read from this config" });
        checks.push({ name: "codex.devWorkspaceCwd", state: "not-evaluated", detail: "no project-scoped [mcp_servers.quay] table \u2014 the spawn cwd cannot be read from this config" });
      } else {
        checks.push({ name: "codex.consumerProjectMcp", state: "passed", detail: "no project-scoped [mcp_servers.quay] table \u2014 the consumer re-declares no server; the user-level plugin supplies it" });
      }
    } else {
      const cwd = table.cwd;
      const approval = table.default_tools_approval_mode;
      const args = argsFromTomlValue(table.args);
      const hasCommand = Boolean(table.command) || args.length > 0;
      checks.push(approval === void 0 ? { name: "codex.workspaceApproval", state: "passed", detail: "no default_tools_approval_mode (the 2026-12-07 decision: this machine does not use it)" } : { name: "codex.workspaceApproval", state: "failed", detail: `default_tools_approval_mode=${JSON.stringify(approval)} is declared \u2014 the 2026-12-07 decision is that this machine does not use it; remove it` });
      if (isDevWorkspace) {
        const expected = (h?.devWorkspace?.mcpArgs || ["plugin/vendor/quay/dist/quay.js", "mcp"])[0];
        checks.push(args[0] === expected ? { name: "codex.devWorkspaceMcpSource", state: "passed", detail: `dev workspace spawns ${args[0]}` } : { name: "codex.devWorkspaceMcpSource", state: "failed", detail: `dev workspace spawns ${JSON.stringify(args[0] ?? null)}; expected ${expected} (the vendored build, not TS source / a plugin cache)` });
        const cwdDir = cwd ? path2.resolve(WORKSPACE, cwd) : null;
        checks.push(cwdDir && isDir(cwdDir) ? { name: "codex.devWorkspaceCwd", state: "passed", detail: `cwd=${cwd} resolves to ${cwdDir}` } : { name: "codex.devWorkspaceCwd", state: "failed", detail: cwd ? `cwd=${cwd} does not resolve to a directory (${cwdDir})` : "no cwd declared \u2014 the repo-root-relative args[0] resolves against the session cwd instead" });
      } else {
        checks.push(hasCommand ? { name: "codex.consumerProjectMcp", state: "failed", detail: `consumer project declares its own command/args (${JSON.stringify(args)}); user-space plugin should supply the server \u2014 keep only cwd + default_tools_approval_mode` } : { name: "codex.consumerProjectMcp", state: "passed", detail: "consumer project does not re-declare the server command/args" });
        checks.push(!cwd ? { name: "codex.workspaceCwd", state: "passed", detail: "no project-scoped cwd (the user-level plugin supplies the server)" } : isDir(path2.resolve(WORKSPACE, cwd)) ? { name: "codex.workspaceCwd", state: "passed", detail: `cwd=${cwd} resolves to ${path2.resolve(WORKSPACE, cwd)}` } : { name: "codex.workspaceCwd", state: "failed", detail: `cwd=${cwd} does not resolve to a directory` });
      }
    }
  }
  const cli = which("codex") ? run("codex", ["mcp", "list"], { cwd: WORKSPACE, timeoutMs: 2e4 }) : null;
  if (!cli) {
    checks.push({ name: "codex.liveMcpList", state: "not-evaluated", detail: "codex CLI absent or the command could not be read" });
  } else {
    const line = cli.out.split(/\r?\n/).find((l) => /^\s*quay\s{2,}/.test(l));
    readings.liveMcpRow = line ? line.trim() : null;
    checks.push(line ? { name: "codex.liveMcpList", state: "passed", detail: line.trim() } : { name: "codex.liveMcpList", state: "failed", detail: "codex mcp list has no quay row" });
  }
  const distV = stableDistVersion();
  readings.stableDistVersion = distV;
  if (!distV || !manifest?.version) {
    checks.push({ name: "codex.versionVsStableDist", state: "not-evaluated", detail: `stable=${distV ?? "unreadable"}, installed=${manifest?.version ?? "unreadable"}` });
  } else {
    checks.push(distV === manifest.version ? { name: "codex.versionVsStableDist", state: "passed", detail: `installed == stable dist == ${distV}` } : { name: "codex.versionVsStableDist", state: "failed", detail: `installed ${manifest.version} != stable dist ${distV}` });
  }
  return { host: "codex", verdict: verdictOf(checks), checks, readings };
}
function doctorAgy() {
  const checks = [];
  const readings = {};
  const h = HOSTS_JSON?.hosts?.agy;
  const userMcp = expandHome(h?.mcp?.config || "~/.gemini/config/mcp_config.json");
  const limit = Number(h?.skillBodyLimitBytes || 24e3);
  const dist = path2.join(HOME, ".local", "share", "quay", "quay.js");
  const mcp = readJsonOrNull(userMcp);
  const entry = mcp?.mcpServers?.quay;
  const arg0 = entry?.args?.[0];
  readings.userMcp = userMcp;
  readings.userMcpArg0 = arg0 ?? null;
  const devEntry = mcp?.mcpServers?.["quay-dev"];
  const devDistRel = String((h?.devWorkspace?.mcpArgs || ["plugin/vendor/quay/dist/quay.js", "mcp"])[0]);
  const devDist = path2.resolve(WORKSPACE, devDistRel);
  const registrationPath = (e) => {
    const a = e?.args?.[0];
    return typeof a === "string" && a ? path2.resolve(expandHome(a)) : null;
  };
  const releaseActive = Boolean(entry) && entry.disabled !== true;
  const devActive = Boolean(devEntry) && devEntry.disabled !== true;
  const channel = !mcp ? "not-evaluated" : releaseActive && devActive ? "ambiguous" : devActive ? registrationPath(devEntry) === devDist ? "dev" : "dev-other" : releaseActive ? registrationPath(entry) === path2.resolve(dist) ? "release" : "release-other" : "none";
  readings.agyChannel = channel;
  readings.agyDevDist = devDist;
  readings.agyRegistrations = {
    quay: entry ? { enabled: releaseActive, args: entry.args ?? null } : null,
    "quay-dev": devEntry ? { enabled: devActive, args: devEntry.args ?? null } : null
  };
  if (!mcp) {
    checks.push({ name: "agy.userMcp", state: "not-evaluated", detail: `cannot read ${userMcp}` });
  } else if (IS_DEV_WORKSPACE) {
    if (channel === "ambiguous") {
      checks.push({ name: "agy.userMcp", state: "failed", detail: `'quay' and 'quay-dev' are BOTH enabled in ${userMcp} \u2014 two channels at once; run agy-mcp-sync.sh --dev|--release` });
    } else if (channel === "dev") {
      checks.push({ name: "agy.userMcp", state: "passed", detail: `dev workspace: dev channel active -> ${devDist} (no 'quay' row \u2014 one registration; a disabled row still spawns, measured)` });
    } else if (channel === "release") {
      checks.push({ name: "agy.userMcp", state: "passed", detail: `dev workspace: release channel active -> ${arg0} (the dev switch is off \u2014 a reading, not a red)` });
    } else if (channel === "dev-other") {
      checks.push({ name: "agy.userMcp", state: "failed", detail: `'quay-dev' spawns ${registrationPath(devEntry)} \u2014 not this checkout's vendored build ${devDist}` });
    } else if (channel === "release-other") {
      checks.push({ name: "agy.userMcp", state: "failed", detail: `'quay' spawns ${registrationPath(entry)} \u2014 not the stable dist ${dist}` });
    } else {
      checks.push({ name: "agy.userMcp", state: "failed", detail: `no ENABLED quay server in ${userMcp} (both rows absent or disabled)` });
    }
  } else if (!entry || entry.disabled === true) {
    checks.push({ name: "agy.userMcp", state: "failed", detail: `no enabled quay server in ${userMcp}` });
  } else if (devActive) {
    checks.push({ name: "agy.userMcp", state: "failed", detail: `'quay-dev' is enabled next to 'quay' in ${userMcp} \u2014 a consumer machine must not run two channels` });
  } else if (!arg0 || !exists(expandHome(String(arg0)))) {
    checks.push({ name: "agy.userMcp", state: "failed", detail: `quay args[0]=${arg0 ?? "missing"} does not resolve` });
  } else if (path2.resolve(expandHome(String(arg0))) !== path2.resolve(dist)) {
    checks.push({ name: "agy.userMcp", state: "failed", detail: `quay args[0]=${arg0} is not the stable dist ${dist}` });
  } else {
    checks.push({ name: "agy.userMcp", state: "passed", detail: `user-level quay -> ${arg0}` });
  }
  if (IS_DEV_WORKSPACE) {
    if (!mcp) {
      checks.push({ name: "agy.devWorkspaceMcpSource", state: "not-evaluated", detail: `cannot read ${userMcp} \u2014 the channel cannot be read` });
    } else if (channel === "dev") {
      checks.push({ name: "agy.devWorkspaceMcpSource", state: exists(devDist) ? "passed" : "failed", detail: exists(devDist) ? `dev channel: quay-dev -> ${devDist}` : `dev channel: quay-dev -> ${devDist}, which does NOT exist (the vendored build is gitignored \u2014 build it)` });
    } else if (channel === "release") {
      checks.push({ name: "agy.devWorkspaceMcpSource", state: "passed", detail: `release channel: quay -> ${registrationPath(entry)} (the dev switch is off; recorded as a reading, not a red)` });
    } else if (channel === "ambiguous") {
      checks.push({ name: "agy.devWorkspaceMcpSource", state: "failed", detail: `both 'quay' and 'quay-dev' are enabled \u2014 they do not shadow each other, they DUPLICATE (measured 2026-12-10); run agy-mcp-sync.sh --dev|--release` });
    } else if (channel === "dev-other") {
      checks.push({ name: "agy.devWorkspaceMcpSource", state: "failed", detail: `the dev channel spawns ${registrationPath(devEntry)}; expected the vendored build ${devDist}` });
    } else if (channel === "release-other") {
      checks.push({ name: "agy.devWorkspaceMcpSource", state: "failed", detail: `the release channel spawns ${registrationPath(entry)}; expected the stable dist ${dist}` });
    } else {
      checks.push({ name: "agy.devWorkspaceMcpSource", state: "failed", detail: `no enabled quay registration in ${userMcp} (channel=none)` });
    }
  }
  const agyBin = which("agy");
  readings.agyCliPresent = agyBin;
  let pluginNames = [];
  let listedPath = null;
  let listedVersion = null;
  if (agyBin) {
    const list = run("agy", ["plugin", "list", "--json"], { cwd: WORKSPACE, timeoutMs: 2e4 });
    if (list) {
      try {
        const arr = JSON.parse(list.out);
        if (Array.isArray(arr)) {
          const entries = arr.map((p) => p && typeof p === "object" ? p : { name: p });
          pluginNames = entries.map((p) => String(p?.name ?? "")).filter(Boolean);
          const mine = entries.find((p) => String(p?.name ?? "") === "quay");
          listedPath = typeof mine?.path === "string" && mine.path ? mine.path : null;
          listedVersion = typeof mine?.version === "string" && mine.version ? mine.version : null;
        }
      } catch {
      }
    }
  }
  readings.installedPlugins = pluginNames;
  readings.agyPluginListPath = listedPath;
  readings.agyPluginListVersion = listedVersion;
  checks.push(pluginNames.length > 0 ? { name: "agy.pluginInstalled", state: "passed", detail: `agy plugin list: ${pluginNames.join(", ")}` } : { name: "agy.pluginInstalled", state: agyBin ? "failed" : "not-evaluated", detail: agyBin ? "agy plugin list is empty \u2014 no installed package carries the skills" : "agy CLI absent" });
  const pluginsDir = expandHome(h?.userInstall?.pluginsDir || "~/.gemini/config/plugins");
  const installedPath = listedPath && isDir(expandHome(listedPath)) ? path2.resolve(expandHome(listedPath)) : path2.join(pluginsDir, "quay");
  const agyManifest = readJsonOrNull(path2.join(installedPath, "plugin.json"));
  const installedVersion = typeof agyManifest?.version === "string" && agyManifest.version ? agyManifest.version : null;
  const distV = stableDistVersion();
  readings.installedPath = installedPath;
  readings.installedVersion = installedVersion;
  readings.stableDistVersion = distV;
  if (!installedVersion || !distV) {
    const sides = [
      installedVersion ? null : `installed plugin.json unreadable at ${installedPath}`,
      distV ? null : `stable dist unreadable at ${dist}`
    ].filter(Boolean);
    checks.push({ name: "agy.versionVsStableDist", state: "not-evaluated", detail: `${sides.join("; ")} (installed=${installedVersion ?? "unreadable"}, stable=${distV ?? "unreadable"})` });
  } else {
    checks.push(installedVersion === distV ? { name: "agy.versionVsStableDist", state: "passed", detail: `installed == stable dist == ${distV}` } : { name: "agy.versionVsStableDist", state: "failed", detail: `installed ${installedVersion} (at ${installedPath}) != stable dist ${distV}` });
  }
  const pluginSkills = dirNames(path2.join(HOME, ".gemini", "config", "plugins", "quay", "skills"));
  const workspaceSkills = dirNames(path2.join(WORKSPACE, ".agents", "skills"));
  readings.pluginSkills = pluginSkills;
  readings.workspaceSkills = workspaceSkills;
  const want2 = portableNames().sort();
  if (pluginSkills.length === 0) {
    const pkgDir = path2.join(HOME, ".gemini", "config", "plugins", "quay");
    checks.push({
      name: "agy.skillsAvailable",
      state: "not-evaluated",
      detail: `no installed agy package to inspect (${pkgDir} has no skills/); the workspace .agents/skills fallback holds ${workspaceSkills.length} (a dev switch, not the declared package surface)`
    });
  } else {
    const missing = want2.filter((s) => !pluginSkills.includes(s));
    checks.push(missing.length === 0 ? { name: "agy.skillsAvailable", state: "passed", detail: `${pluginSkills.length} quay skills visible == declared ${want2.length}` } : { name: "agy.skillsAvailable", state: "failed", detail: `quay skills visible=${pluginSkills.length} vs declared ${want2.length}; missing=${JSON.stringify(missing)}` });
  }
  const oversized = [];
  for (const name of portableNames()) {
    const f = skillFile(name);
    if (!f) continue;
    const bytes = Buffer.byteLength(readText(f) || "", "utf8");
    if (bytes > limit) oversized.push({ name, bytes });
  }
  readings.skillBodyLimit = limit;
  readings.oversizedSkills = oversized;
  checks.push(oversized.length === 0 ? { name: "agy.skillBodyLimit", state: "passed", detail: `all portable skills <= ${limit} B` } : { name: "agy.skillBodyLimit", state: "failed", detail: `${oversized.length} skill(s) exceed agy's ${limit} B body limit and will be truncated: ${oversized.map((o) => `${o.name}(${o.bytes})`).join(", ")}` });
  if (!agyBin) {
    checks.push({ name: "agy.liveMcpList", state: "not-evaluated", detail: "agy CLI absent" });
  } else {
    const list = run("agy", ["mcp", "list"], { cwd: WORKSPACE, timeoutMs: 2e4 });
    const row = list?.out.split(/\r?\n/).find((l) => /^quay\s/.test(l.trim()));
    readings.liveMcpRow = row ? row.trim() : null;
    checks.push(row ? { name: "agy.liveMcpList", state: "passed", detail: row.trim() } : { name: "agy.liveMcpList", state: "failed", detail: "agy mcp list has no quay row" });
  }
  const ver = agyBin ? run("agy", ["--version"], { cwd: WORKSPACE }) : null;
  readings.agyVersion = ver ? ver.out.trim().split(/\r?\n/)[0] : null;
  return { host: "agy", verdict: verdictOf(checks), checks, readings };
}
function doctorCodebuddy() {
  const checks = [];
  const readings = {};
  const h = HOSTS_JSON?.hosts?.codebuddy;
  const envKey = typeof h?.mcp?.configDirEnv === "string" && h.mcp.configDirEnv ? String(h.mcp.configDirEnv) : "CODEBUDDY_CONFIG_DIR";
  const envDir = process.env[envKey];
  const declaredConfig = path2.resolve(expandHome(String(h?.mcp?.config ?? "~/.codebuddy/.mcp.json")));
  const configFile = envDir ? path2.join(path2.resolve(envDir), ".mcp.json") : declaredConfig;
  const dist = path2.join(HOME, ".local", "share", "quay", "quay.js");
  readings.configDirEnv = envKey;
  readings.configDirEnvValue = envDir ? path2.resolve(envDir) : null;
  readings.configFile = configFile;
  readings.stableDist = dist;
  const doc = readJsonOrNull(configFile);
  const text = readText(configFile);
  const entry = doc?.mcpServers?.quay;
  const arg0 = Array.isArray(entry?.args) ? entry.args[0] : void 0;
  const foreign = doc?.mcpServers && typeof doc.mcpServers === "object" ? Object.keys(doc.mcpServers).filter((n) => n !== "quay") : [];
  readings.mcpEntries = doc?.mcpServers ? Object.keys(doc.mcpServers) : null;
  readings.foreignEntries = foreign;
  if (text === null) {
    checks.push({ name: "codebuddy.userMcp", state: "not-evaluated", detail: `no readable ${configFile} \u2014 there is no user-level CodeBuddy install to inspect` });
  } else if (!doc) {
    checks.push({ name: "codebuddy.userMcp", state: "not-evaluated", detail: `${configFile} is not parseable JSON \u2014 the registration cannot be judged` });
  } else if (!entry || typeof entry !== "object") {
    checks.push({ name: "codebuddy.userMcp", state: "failed", detail: `${configFile} carries no mcpServers.quay (entries: ${JSON.stringify(readings.mcpEntries)})` });
  } else if (typeof arg0 !== "string" || arg0 === "") {
    checks.push({ name: "codebuddy.userMcp", state: "failed", detail: `mcpServers.quay.args[0] is ${JSON.stringify(arg0 ?? null)}` });
  } else {
    const resolved = path2.resolve(expandHome(arg0));
    readings.resolvedArgv0 = resolved;
    if (!exists(resolved)) {
      checks.push({ name: "codebuddy.userMcp", state: "failed", detail: `quay args[0]=${arg0} does not resolve (${resolved})` });
    } else if (resolved === path2.resolve(dist)) {
      checks.push({ name: "codebuddy.userMcp", state: "passed", detail: `user-level quay -> the stable dist ${arg0} (${foreign.length} other entr${foreign.length === 1 ? "y" : "ies"} preserved)` });
    } else {
      checks.push({ name: "codebuddy.userMcp", state: "passed", detail: `user-level quay -> ${arg0} (readable; NOT the stable dist ${dist} \u2014 recorded as a reading, not a red)` });
    }
  }
  const cliPresent = which("codebuddy");
  readings.cliPresent = cliPresent;
  const ver = cliPresent ? run("codebuddy", ["--version"], { cwd: WORKSPACE, timeoutMs: 2e4 }) : null;
  readings.codebuddyVersion = ver ? ver.out.trim().split(/\r?\n/)[0] : null;
  if (!cliPresent) {
    checks.push({ name: "codebuddy.liveMcpList", state: "not-evaluated", detail: "codebuddy CLI absent \u2014 a missing client is not a pass" });
  } else {
    const list = run("codebuddy", ["mcp", "list"], { cwd: WORKSPACE, timeoutMs: 3e4 });
    if (!list) {
      checks.push({ name: "codebuddy.liveMcpList", state: "not-evaluated", detail: "`codebuddy mcp list` could not be executed" });
    } else {
      const out = list.out;
      const row = out.split(/\r?\n/).find((l) => /^\s*quay\s*:/.test(l));
      readings.liveMcpRow = row ? row.trim() : null;
      if (!row) {
        checks.push({ name: "codebuddy.liveMcpList", state: "failed", detail: `codebuddy mcp list has no quay row (command ok=${list.ok}; output: ${out.trim().slice(0, 200) || "(empty)"})` });
      } else if (/✓\s*Connected/.test(row)) {
        checks.push({ name: "codebuddy.liveMcpList", state: "passed", detail: `${row.trim()} (a connect row \u2014 the tool count is read by codebuddy-stage1-selfcheck)` });
      } else {
        checks.push({ name: "codebuddy.liveMcpList", state: "failed", detail: `the quay row is not connected: ${row.trim()}` });
      }
    }
  }
  return { host: "codebuddy", verdict: verdictOf(checks), checks, readings };
}
var ALL_HOSTS = ["claude", "codex", "agy", "codebuddy"];
var want = ONLY ? [ONLY] : ALL_HOSTS;
var unknownHost = want.find((h) => !ALL_HOSTS.includes(h));
if (unknownHost) {
  console.error(`unknown --host: ${unknownHost} (expected ${ALL_HOSTS.join(" | ")})`);
  process.exit(2);
}
var reports = [];
for (const host of want) {
  if (host === "claude") reports.push(doctorClaude());
  else if (host === "codex") reports.push(doctorCodex());
  else if (host === "agy") reports.push(doctorAgy());
  else reports.push(doctorCodebuddy());
}
var failed = reports.some((r) => r.verdict === "incompatible");
var notEvaluated = reports.some((r) => r.verdict === "not-evaluated");
var overall = failed ? "incompatible" : notEvaluated ? "not-evaluated" : "compatible";
var exit = failed ? 1 : notEvaluated ? 3 : 0;
if (AS_JSON) {
  process.stdout.write(JSON.stringify({ workspace: WORKSPACE, home: HOME, verdict: overall, exit, hosts: reports }, null, 2) + "\n");
} else {
  console.log(`host-doctor \u2014 workspace: ${WORKSPACE}`);
  console.log(`              home:      ${HOME}`);
  for (const r of reports) {
    console.log(`
=== ${r.host}: ${r.verdict.toUpperCase()} ===`);
    for (const c of r.checks) {
      const mark = c.state === "passed" ? "PASS" : c.state === "failed" ? "FAIL" : "NOT-EVALUATED";
      console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`);
    }
  }
  console.log(`
=== RESULT: ${overall.toUpperCase()} (exit ${exit}) ===`);
}
process.exit(exit);
