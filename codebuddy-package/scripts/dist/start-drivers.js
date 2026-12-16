import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/start-drivers.ts
import fs4 from "node:fs";
import path6 from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";

// packages/quay/src/serve/serve-log.ts
import fs from "node:fs";
import path from "node:path";
var SERVE_LOG_BASENAME = "serve.log";
var SERVE_LOG_UNAVAILABLE = "serve-log-unavailable";
function serveLogPath(workspaceRoot) {
  return path.join(workspaceRoot, ".quay", SERVE_LOG_BASENAME);
}
function messageOf(err) {
  return err instanceof Error ? err.message : String(err);
}
function openServeLog(workspaceRoot) {
  const target = serveLogPath(workspaceRoot);
  let fd = null;
  let unavailable = false;
  let reason = null;
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fd = fs.openSync(target, "a");
  } catch (err) {
    unavailable = true;
    reason = messageOf(err);
  }
  let startOffset = 0;
  try {
    startOffset = fs.statSync(target).size;
  } catch {
    startOffset = 0;
  }
  if (fd === null) {
    try {
      fd = fs.openSync("/dev/null", "w");
    } catch (err2) {
      reason = `${reason ?? "the serve log could not be opened"}; /dev/null also unwritable (${messageOf(err2)})`;
    }
  }
  const opened = fd;
  return {
    path: target,
    stdio: opened === null ? "ignore" : ["ignore", opened, opened],
    startOffset,
    unavailable,
    reason,
    close() {
      if (opened === null) return;
      try {
        fs.closeSync(opened);
      } catch {
      }
    }
  };
}

// packages/quay/src/systemd-scope.ts
import os from "node:os";
import path2 from "node:path";
import { execFileSync } from "node:child_process";
var SYSTEMD_RUN_AVAILABLE_ENV = "QUAY_TEST_SYSTEMD_RUN_AVAILABLE";
var SYSTEMD_RUN_BIN = "systemd-run";
var SCOPE_ENVELOPE_HOST_FRACTION = 0.5;
var SCOPE_ENVELOPE_PAGE_BYTES = 4096;
var SERVE_UNIT_PREFIX = "quay-serve-";
var SCOPE_UNIT_SUFFIX = ".scope";
var SERVICE_UNIT_SUFFIX = ".service";
var SERVE_LIMITS_ENV = "QUAY_SERVE_SYSTEMD_RUN_LIMITS";
var SERVE_SCOPE_UNAVAILABLE = "serve-scope-unavailable";
var SCOPE_PROPERTY_ARGS = ["-p", "MemoryAccounting=yes", "-p", "OOMPolicy=continue"];
function scopeLimitPropertyArgs(limits) {
  const out = [];
  if (limits.memoryMax) out.push("-p", `MemoryMax=${limits.memoryMax}`);
  if (limits.cpuQuota) out.push("-p", `CPUQuota=${limits.cpuQuota}`);
  if (limits.tasksMax) out.push("-p", `TasksMax=${limits.tasksMax}`);
  if (limits.memorySwapMax) out.push("-p", `MemorySwapMax=${limits.memorySwapMax}`);
  return out;
}
function boundedScopeArgv(innerArgv, limits, opts = {}) {
  const argv = [SYSTEMD_RUN_BIN, "--user", "--scope"];
  if (opts.collect) argv.push("--collect");
  if (opts.unit) argv.push(`--unit=${opts.unit}`);
  if (opts.quiet) argv.push("--quiet");
  argv.push(...SCOPE_PROPERTY_ARGS, ...scopeLimitPropertyArgs(limits));
  return [...argv, ...innerArgv];
}
var SERVICE_START_LIMIT_INTERVAL_SEC = "300";
var SERVICE_START_LIMIT_BURST = "5";
function serviceEnvArgs(env) {
  const args = [];
  const dropped = [];
  if (!env) return { args, dropped };
  for (const [name, value] of Object.entries(env)) {
    if (value === void 0) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      dropped.push(`${name} (not a valid environment variable name)`);
      continue;
    }
    if (/[\r\n]/.test(value)) {
      dropped.push(`${name} (value spans lines \u2014 systemd's environment parser would truncate it)`);
      continue;
    }
    args.push("-E", `${name}=${value}`);
  }
  return { args, dropped };
}
function boundedServiceArgv(innerArgv, limits, opts) {
  return boundedServiceArgvDetailed(innerArgv, limits, opts).argv;
}
function boundedServiceArgvDetailed(innerArgv, limits, opts) {
  const argv = [SYSTEMD_RUN_BIN, "--user", "--collect", `--unit=${opts.unit}`];
  if (opts.sameDir) argv.push("--same-dir");
  argv.push(...SCOPE_PROPERTY_ARGS, ...scopeLimitPropertyArgs(limits));
  argv.push(
    `--property=Restart=${opts.restart.policy}`,
    `--property=RestartSec=${opts.restart.sec}`,
    `--property=StartLimitIntervalSec=${SERVICE_START_LIMIT_INTERVAL_SEC}`,
    `--property=StartLimitBurst=${SERVICE_START_LIMIT_BURST}`
  );
  if (opts.logFile) {
    argv.push(`--property=StandardOutput=append:${opts.logFile}`, `--property=StandardError=append:${opts.logFile}`);
  }
  const env = serviceEnvArgs(opts.env ?? null);
  argv.push(...env.args);
  return { argv: [...argv, ...innerArgv], droppedEnv: env.dropped };
}
function scopeProbeArgv() {
  return boundedScopeArgv(["true"], {}, { quiet: true });
}
function runScopeProbe(argv) {
  try {
    execFileSync(argv[0], argv.slice(1), { stdio: "ignore", timeout: 1e4 });
    return true;
  } catch {
    return false;
  }
}
var _systemdScopeAvailable = null;
function systemdScopeAvailable() {
  const forced = process.env[SYSTEMD_RUN_AVAILABLE_ENV];
  if (forced === "0") return false;
  if (forced === "1") return true;
  if (_systemdScopeAvailable !== null) return _systemdScopeAvailable;
  _systemdScopeAvailable = runScopeProbe(scopeProbeArgv());
  return _systemdScopeAvailable;
}
function scopeUnitName(prefix, root, nowMs, unitType = "scope") {
  const base = path2.basename(path2.resolve(root)).replace(/[^A-Za-z0-9_.-]/g, "-").replace(/^[^A-Za-z0-9]+/, "");
  const slug = base === "" ? "root" : base;
  const suffix = unitType === "service" ? SERVICE_UNIT_SUFFIX : SCOPE_UNIT_SUFFIX;
  return `${prefix}${slug.slice(0, 180)}-${nowMs}${suffix}`;
}
function pageAlignScopeBytes(bytes) {
  const aligned = Math.floor(Math.max(0, bytes) / SCOPE_ENVELOPE_PAGE_BYTES) * SCOPE_ENVELOPE_PAGE_BYTES;
  return Math.max(SCOPE_ENVELOPE_PAGE_BYTES, aligned);
}
function defaultScopeMemoryMax(totalmemBytes, fraction = SCOPE_ENVELOPE_HOST_FRACTION) {
  return String(pageAlignScopeBytes(Math.floor(Math.max(0, totalmemBytes) * fraction)));
}
function parseMemoryMaxOverride(raw) {
  if (raw === void 0) return { kind: "absent", value: null };
  if (raw.trim() === "") return { kind: "unlimited", value: null };
  for (const part of raw.trim().split(/\s+/)) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq) !== "MemoryMax") continue;
    const value = part.slice(eq + 1);
    return value === "" ? { kind: "unlimited", value: null } : { kind: "value", value };
  }
  return { kind: "absent", value: null };
}
function resolveScopeEnvelope(opts) {
  const available = opts.systemdRun ?? systemdScopeAvailable();
  if (!available) {
    return {
      envelope: "none",
      unitType: null,
      restart: null,
      memoryMax: null,
      source: null,
      unit: null,
      reason: "systemd-run --user --scope unavailable on this host (no user manager / no D-Bus / probe failed) \u2014 falling back to an unenveloped spawn"
    };
  }
  const raw = opts.limitsRaw !== void 0 ? opts.limitsRaw : process.env[opts.limitsEnv];
  const override = parseMemoryMaxOverride(raw);
  let memoryMax;
  let source;
  if (override.kind === "value") {
    memoryMax = override.value;
    source = "env-override";
  } else if (override.kind === "unlimited") {
    memoryMax = null;
    source = "env-unlimited";
  } else {
    memoryMax = defaultScopeMemoryMax(opts.totalmemBytes ?? os.totalmem(), opts.totalmemFraction);
    source = "host-derived";
  }
  const unitType = opts.unitType ?? "scope";
  const restart = unitType === "service" ? opts.restart ?? null : null;
  return {
    envelope: unitType,
    unitType,
    restart,
    memoryMax,
    source,
    unit: scopeUnitName(opts.prefix, opts.root, opts.nowMs ?? Date.now(), unitType),
    reason: null
  };
}
function scopeLaunchArgv(innerArgv, res, opts = {}) {
  if (res.envelope === "none" || !res.unit) return innerArgv;
  if (res.envelope === "service" && res.restart) {
    return boundedServiceArgv(innerArgv, { memoryMax: res.memoryMax }, {
      unit: res.unit,
      restart: res.restart,
      logFile: opts.logFile ?? null,
      env: opts.env ?? null,
      sameDir: opts.sameDir ?? false
    });
  }
  return boundedScopeArgv(innerArgv, { memoryMax: res.memoryMax }, { collect: true, unit: res.unit });
}
function resolveServeEnvelope(opts) {
  return resolveScopeEnvelope({
    prefix: SERVE_UNIT_PREFIX,
    root: opts.root,
    limitsEnv: SERVE_LIMITS_ENV,
    systemdRun: opts.systemdRun,
    totalmemBytes: opts.totalmemBytes,
    limitsRaw: opts.limitsRaw,
    nowMs: opts.nowMs
  });
}
function serveScopeUnavailableReport(res) {
  if (res.envelope !== "none") return null;
  return `${SERVE_SCOPE_UNAVAILABLE}: the serve host will spawn WITHOUT its own cgroup scope \u2014 ${res.reason ?? "reason not recorded"}; a restart of the launching session/service can kill it
`;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
import path3 from "node:path";
function helpExit(usage) {
  process.stdout.write(usage.endsWith("\n") ? usage : usage + "\n");
  process.exit(0);
}
function parseArgs(argv, spec) {
  const result = { args: [], flags: {} };
  const raw = argv.slice(2);
  const flagDefs = spec.flags || {};
  const unknownMode = spec.unknown ?? (spec.strict ? "reject" : "accept");
  const scriptName = path3.basename(argv[1] || "script");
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
function isDirectEntry(importMeta, argv1, expectedBase) {
  void importMeta;
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path3.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/resolve-quay-cli.ts
import fs3 from "node:fs";
import os2 from "node:os";
import path5 from "node:path";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/fs-path.ts
import fs2 from "node:fs";
import path4 from "node:path";
function realpathOrResolve(p) {
  try {
    return fs2.realpathSync(p);
  } catch {
    return path4.resolve(p);
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/resolve-quay-cli.ts
var CONSULTED_PLUGIN_IDS = ["quay@quay", "quay@quay-dev"];
var PROJECT_SCOPES = /* @__PURE__ */ new Set(["project", "local"]);
function asString(v) {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}
function readInstallRecord(homeDir) {
  const recordPath = path5.join(homeDir, ".claude", "plugins", "installed_plugins.json");
  const notOk = (state, reason) => ({
    state,
    entries: [],
    recordPath,
    reason
  });
  let raw;
  try {
    raw = fs3.readFileSync(recordPath, "utf8");
  } catch (e) {
    const code = e?.code;
    if (code === "ENOENT") {
      return notOk("missing", `no Claude Code plugin install record at ${recordPath} \u2014 nothing to read`);
    }
    return notOk(
      "unreadable",
      `the Claude Code plugin install record at ${recordPath} exists but could not be read (${code ?? String(e)})`
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return notOk("unparsable", `the plugin install record at ${recordPath} is not valid JSON (${e.message})`);
  }
  const plugins = parsed?.plugins;
  if (!plugins || typeof plugins !== "object" || Array.isArray(plugins)) {
    return notOk(
      "unparsable",
      `the plugin install record at ${recordPath} has no \`plugins\` object \u2014 its shape is not the one this contract documents`
    );
  }
  const entries = [];
  for (const id of CONSULTED_PLUGIN_IDS) {
    const list = plugins[id];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const o = item;
      entries.push({
        id,
        scope: asString(o.scope),
        installPath: asString(o.installPath),
        version: asString(o.version),
        installedAt: asString(o.lastUpdated) ?? asString(o.installedAt),
        projectPath: asString(o.projectPath)
      });
    }
  }
  return { state: "ok", entries, recordPath, reason: null };
}
function compareVersions(a, b) {
  const pa = a.split(/[.+-]/);
  const pb = b.split(/[.+-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === void 0) return -1;
    if (y === void 0) return 1;
    const nx = Number(x);
    const ny = Number(y);
    if (Number.isFinite(nx) && Number.isFinite(ny)) {
      if (nx !== ny) return nx < ny ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}
function highestVersion(entries) {
  let best = null;
  for (const e of entries) {
    if (e.version === null) continue;
    if (best === null || compareVersions(e.version, best) > 0) best = e.version;
  }
  if (best === null) return [];
  return entries.filter((e) => e.version === best);
}
function selectTier(entries, projectDir) {
  const projectNorm = realpathOrResolve(projectDir);
  const projectMatches = entries.filter(
    (e) => e.scope !== null && PROJECT_SCOPES.has(e.scope) && e.projectPath !== null && realpathOrResolve(e.projectPath) === projectNorm
  );
  if (projectMatches.length > 0) {
    const top = highestVersion(projectMatches);
    if (top.length === 0) {
      return {
        tier: "project",
        entries: projectMatches,
        reason: `a project/local install record for ${projectNorm} exists but carries no usable \`version\` \u2014 cannot pick a directory deterministically`
      };
    }
    return { tier: "project", entries: top, reason: null };
  }
  const userEntries = entries.filter((e) => e.scope === "user");
  if (userEntries.length > 0) {
    const top = highestVersion(userEntries);
    if (top.length === 0) {
      return {
        tier: "user",
        entries: userEntries,
        reason: `a user-scope install record exists but carries no usable \`version\``
      };
    }
    return { tier: "user", entries: top, reason: null };
  }
  return {
    tier: null,
    entries: [],
    reason: `the install record names no plugin entry for this project: no project/local entry whose projectPath resolves to ${projectNorm}, and no user-scope entry`
  };
}
function readJsonVersion(pluginRoot) {
  try {
    const v = JSON.parse(fs3.readFileSync(path5.join(pluginRoot, ".claude-plugin", "plugin.json"), "utf8"))?.version;
    return asString(v);
  } catch {
    return null;
  }
}
function readOrphanedAt(pluginRoot) {
  try {
    const raw = fs3.readFileSync(path5.join(pluginRoot, ".orphaned_at"), "utf8").trim();
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}
function exists(p) {
  try {
    fs3.statSync(p);
    return true;
  } catch {
    return false;
  }
}
function isExecutable(p) {
  try {
    fs3.accessSync(p, fs3.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
function resolveStableDist(homeDir = os2.homedir()) {
  const p = path5.join(path5.resolve(homeDir), ".local", "share", "quay", "quay.js");
  const there = exists(p);
  return { path: p, exists: there, executable: there ? isExecutable(p) : null };
}
function resolveQuayCli(opts = {}) {
  const homeDir = path5.resolve(opts.homeDir ?? os2.homedir());
  const projectDir = path5.resolve(opts.projectDir ?? process.cwd());
  const stable = resolveStableDist(homeDir);
  const base = {
    tier: null,
    scope: null,
    pluginId: null,
    version: null,
    rootVersion: null,
    installPath: null,
    cli: null,
    cliExecutable: null,
    bundle: null,
    stableDist: stable.exists ? stable.path : null,
    stableDistExecutable: stable.executable,
    orphanedAtMs: null,
    homeDir,
    projectDir,
    recordPath: path5.join(homeDir, ".claude", "plugins", "installed_plugins.json"),
    consultedIds: [...CONSULTED_PLUGIN_IDS]
  };
  const stableTierOr = (recordState, recordReason, extra) => {
    if (!stable.exists) {
      return {
        ...extra,
        state: recordState,
        reason: `${String(recordReason)} \u2014 and no stable dist at ${stable.path} (agy/Codex tier; install it with \`bash plugin/scripts/codex-mcp-sync.sh --install-only\`). \u26D4 Not falling back to \`quay\` on PATH.`
      };
    }
    return {
      ...base,
      state: "resolved",
      reason: null,
      tier: "stable-dist",
      // The stable dist IS a directly-executable JS entry (shebang + +x), so `cli` and `bundle`
      // name the same file: a caller may `"$QUAY_CLI" …` or `node "$QUAY_BUNDLE" …`.
      installPath: path5.dirname(stable.path),
      cli: stable.executable ? stable.path : null,
      cliExecutable: stable.executable,
      bundle: stable.path
    };
  };
  const record = readInstallRecord(homeDir);
  if (record.state !== "ok") {
    return stableTierOr("not-evaluated", record.reason, base);
  }
  const selected = selectTier(record.entries, projectDir);
  if (selected.tier === null || selected.reason !== null) {
    return stableTierOr("absent", selected.reason, base);
  }
  const winner = selected.entries[0];
  const withEntry = {
    ...base,
    tier: selected.tier,
    scope: winner.scope,
    pluginId: winner.id,
    version: winner.version,
    installPath: winner.installPath
  };
  if (winner.installPath === null) {
    return stableTierOr(
      "absent",
      `the winning ${winner.id} entry (scope ${String(winner.scope)}) carries no \`installPath\` \u2014 there is no directory to resolve`,
      withEntry
    );
  }
  const installPath = realpathOrResolve(winner.installPath);
  const resolvedEntry = { ...withEntry, installPath, rootVersion: readJsonVersion(installPath), orphanedAtMs: readOrphanedAt(installPath) };
  if (!exists(installPath)) {
    return stableTierOr(
      "absent",
      `the winning ${winner.id} entry (scope ${String(winner.scope)}, version ${String(winner.version)}) names ${installPath}, but that directory does not exist \u2014 the record is stale (Claude Code deletes old version directories; see the doc's .orphaned_at section). \u26D4 Not falling back to \`quay\` on PATH.`,
      resolvedEntry
    );
  }
  const cliPath = path5.join(installPath, "bin", "quay");
  const bundlePath = path5.join(installPath, "vendor", "quay", "dist", "quay.js");
  const hasCli = exists(cliPath);
  const hasBundle = exists(bundlePath);
  const withPaths = {
    ...resolvedEntry,
    cli: hasCli ? cliPath : null,
    cliExecutable: hasCli ? isExecutable(cliPath) : null,
    bundle: hasBundle ? bundlePath : null
  };
  if (!hasCli && !hasBundle) {
    return stableTierOr(
      "absent",
      `${installPath} exists but carries no CLI: neither bin/quay nor vendor/quay/dist/quay.js is present. That is not a quay plugin tree (or an unpublished/broken build) \u2014 \u26D4 not falling back to \`quay\` on PATH.`,
      withPaths
    );
  }
  return { ...withPaths, state: "resolved", reason: null };
}
var USAGE = `usage: resolve-quay-cli [--project <dir>] [--home <dir>] [--json | --field <name>]

Resolve the quay CLI for a project from the Claude Code plugin install record.
Contract: docs/references/external-consumer-cli-location.md

  --project <dir>   project whose pinned plugin version applies (default: cwd)
  --home <dir>      where .claude/plugins/installed_plugins.json lives (default: $HOME)
  --json            print the full Resolution as one JSON document
  --field <name>    print a single field (cli, bundle, installPath, version, state, ...)
  --help            this text

exit: 0 resolved \xB7 2 absent \xB7 3 not-evaluated \xB7 64 usage error
\u26D4 never falls back to \`quay\` on PATH \u2014 an unresolvable pin is a refusal, not a substitution.`;
function fail(message, code) {
  process.stderr.write(`resolve-quay-cli: ${message}
`);
  process.exit(code);
}
function main(argv) {
  let projectDir;
  let homeDir;
  let json = false;
  let field = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      process.stdout.write(`${USAGE}
`);
      return 0;
    } else if (a === "--json") {
      json = true;
    } else if (a === "--project") {
      projectDir = argv[++i];
      if (!projectDir) fail("--project needs a directory", 64);
    } else if (a === "--home") {
      homeDir = argv[++i];
      if (!homeDir) fail("--home needs a directory", 64);
    } else if (a === "--field") {
      field = argv[++i] ?? null;
      if (!field) fail("--field needs a field name", 64);
    } else {
      fail(`unexpected argument ${JSON.stringify(a)}

${USAGE}`, 64);
    }
  }
  const r = resolveQuayCli({ homeDir, projectDir });
  if (field !== null) {
    const value = r[field];
    if (value === void 0) fail(`no such field: ${field}`, 64);
    if (value !== null) process.stdout.write(`${String(value)}
`);
  } else if (json) {
    process.stdout.write(`${JSON.stringify(r, null, 2)}
`);
  } else {
    const lines = [
      `state:    ${r.state}`,
      `project:  ${r.projectDir}`,
      `record:   ${r.recordPath}`
    ];
    if (r.state === "resolved") {
      lines.push(
        `tier:     ${String(r.tier)} (scope ${String(r.scope)})`,
        `plugin:   ${String(r.pluginId)} ${String(r.version)}${r.rootVersion !== null && r.rootVersion !== r.version ? ` (on-disk plugin.json says ${r.rootVersion})` : ""}`,
        `root:     ${String(r.installPath)}`,
        `cli:      ${String(r.cli)}${r.cliExecutable === false ? "  \u26A0 present but NOT executable" : ""}`,
        `bundle:   ${String(r.bundle)}`
      );
      if (r.tier === "stable-dist") {
        lines.push(
          `stable:   ${String(r.stableDist)} (tier \u2461 \u2014 no Claude Code install record applied; this is the agy/Codex answer from the skills' host table)`
        );
      }
      if (r.orphanedAtMs !== null) {
        lines.push(
          `\u26A0 .orphaned_at ${r.orphanedAtMs} (${new Date(r.orphanedAtMs).toISOString()}) \u2014 Claude Code marked this version directory for deletion; do not treat this path as permanent`
        );
      }
    } else {
      lines.push(`reason:   ${String(r.reason)}`);
    }
    process.stdout.write(`${lines.join("\n")}
`);
  }
  return r.state === "resolved" ? 0 : r.state === "absent" ? 2 : 3;
}
var isDirectInvocation = isDirectEntry(import.meta, void 0, "resolve-quay-cli");
if (isDirectInvocation) process.exitCode = main(process.argv.slice(2));

// packages/quay/src/serve/serve-heap-cap.ts
import os3 from "node:os";
function serveHeapCapMb() {
  return Math.min(4096, Math.max(512, Math.round(os3.totalmem() / (1024 * 1024) / 5)));
}
function withServeHeapCap(existing) {
  return [existing, `--max-old-space-size=${serveHeapCapMb()}`].filter(Boolean).join(" ");
}

// packages/quay/src/kernel/pid-alive.ts
function pidAlive(pid) {
  if (pid === null || pid === void 0 || pid === "") return false;
  let n;
  try {
    n = Number(pid);
  } catch {
    return false;
  }
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/start-drivers.ts
var DRIVER_KINDS = ["promotion", "worker", "outer", "goal"];
var DEFAULT_SERVE_TIMEOUT_MS = 3e4;
var HEALTH_PROBE_TIMEOUT_MS = 2e3;
var SERVE_STOP_TIMEOUT_MS = 1e4;
var SERVE_ADMISSION_REFUSED_MARKER = "quay-serve-admission-refused";
function parseDriverStatus(stdout) {
  const trimmed = String(stdout ?? "").trim();
  if (!trimmed) return { alive: false, parsed: false };
  try {
    const obj = JSON.parse(trimmed);
    if (typeof obj === "object" && obj !== null && "alive" in obj) {
      return { alive: obj.alive === 1 || obj.alive === true, parsed: true };
    }
    return { alive: false, parsed: false };
  } catch {
    return { alive: false, parsed: false };
  }
}
function resolveWorkspaceRoot(startDir) {
  let dir = path6.resolve(startDir);
  for (; ; ) {
    if (fs4.existsSync(path6.join(dir, ".quay", "config.yml"))) return dir;
    const parent = path6.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
function resolvePluginRoot(env = process.env, scriptUrl = import.meta.url) {
  const fromEnv = env.CLAUDE_PLUGIN_ROOT;
  if (typeof fromEnv === "string" && fromEnv.trim() !== "") return path6.resolve(fromEnv.trim());
  const scriptPath = scriptUrl.startsWith("file:") ? fileURLToPath(scriptUrl) : scriptUrl;
  let dir = path6.dirname(path6.resolve(scriptPath));
  while (path6.basename(dir) === "dist") dir = path6.dirname(dir);
  if (path6.basename(dir) !== "scripts") return null;
  return path6.dirname(dir);
}
function resolveCodeRootCli(root, explicitCli, opts) {
  if (typeof explicitCli === "string" && explicitCli.trim() !== "") {
    const p = path6.resolve(explicitCli);
    if (p.endsWith(".ts")) return { entry: p, argv0: process.execPath, args: ["--experimental-strip-types", p], source: "explicit" };
    return { entry: p, argv0: process.execPath, args: [p], source: "explicit" };
  }
  const srcTs = path6.join(root, "packages", "quay", "bin", "quay.ts");
  if (fs4.existsSync(srcTs)) {
    return { entry: srcTs, argv0: process.execPath, args: ["--experimental-strip-types", srcTs], source: "source-tree" };
  }
  const pluginRoot = opts.pluginRoot === void 0 ? resolvePluginRoot(opts.env) : opts.pluginRoot;
  if (pluginRoot) {
    const vendorJs = path6.join(pluginRoot, "vendor", "quay", "dist", "quay.js");
    if (fs4.existsSync(vendorJs)) {
      return { entry: vendorJs, argv0: process.execPath, args: [vendorJs], source: "plugin-vendor" };
    }
  }
  return null;
}
function resolveCliInvocation(root, explicitCli, opts = {}) {
  const e = resolveCodeRootCli(root, explicitCli, opts);
  return e === null ? null : { argv0: e.argv0, args: e.args };
}
function resolveStartDriversCli(root, explicitCli, opts = {}) {
  const fromCodeRoot = resolveCodeRootCli(root, explicitCli, opts);
  if (fromCodeRoot !== null) return fromCodeRoot;
  const r = resolveQuayCli({ projectDir: root, homeDir: opts.homeDir });
  if (r.state !== "resolved") return null;
  if (r.cli !== null && r.cliExecutable === true) {
    return { entry: r.cli, argv0: r.cli, args: [], source: r.tier === "stable-dist" ? "stable-dist" : "install-record" };
  }
  const js = r.bundle ?? r.cli;
  if (js === null) return null;
  return { entry: js, argv0: process.execPath, args: [js], source: r.tier === "stable-dist" ? "stable-dist" : "install-record" };
}
function formatInvocation(inv) {
  return [inv.argv0, ...inv.args].join(" ");
}
function classifyCliFailure(res) {
  if (res.error) {
    const code = res.error.code ?? "SPAWN-ERROR";
    return { kind: "spawn", code, message: res.error.message ?? String(res.error) };
  }
  if (res.status === null || res.status === void 0) {
    if (res.signal) return { kind: "signal", code: String(res.signal), message: `killed by signal ${res.signal}` };
    return { kind: "spawn", code: "NO-STATUS", message: "the process produced no exit status and no error" };
  }
  if (res.status !== 0) return { kind: "exit", code: String(res.status), message: `exit status ${res.status}` };
  return null;
}
function formatCliFailure(inv, res) {
  const fail2 = classifyCliFailure(res);
  if (!fail2) return null;
  const lines = [`start-drivers: the quay CLI did not run successfully (${fail2.kind}).`];
  lines.push(`  argv0: ${inv.argv0}`);
  lines.push(`  argv:  ${formatInvocation(inv)}`);
  if (fail2.kind === "spawn") {
    lines.push(`  error: ${fail2.code}${fail2.message ? ` \u2014 ${fail2.message}` : ""}`);
    lines.push(
      `  hint:  pass --cli <path-to-quay.js|quay.ts>, put \`quay\` on PATH, or install the plugin bundle at <plugin-root>/vendor/quay/dist/quay.js`
    );
  } else if (fail2.kind === "signal") {
    lines.push(`  signal: ${fail2.code}`);
  } else {
    lines.push(`  exit status: ${fail2.code}`);
  }
  return lines.join("\n") + "\n";
}
function runCli(inv, cmdArgs, opts = {}) {
  return spawnSync(inv.argv0, [...inv.args, ...cmdArgs], {
    encoding: "utf8",
    cwd: opts.cwd,
    env: process.env,
    timeout: opts.timeoutMs ?? 6e4
  });
}
function planServeAction(opts) {
  if (opts.admission === "started") return "started";
  return opts.staleness === true ? "reload" : "already-listening";
}
function probeServeStaleness(host, port, timeoutMs = HEALTH_PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const notEvaluated = (reason, anchorRepo = null) => ({ evaluated: false, stale: null, reason, anchorRepo });
    const req = http.request({ host, port, path: "/health", method: "GET", timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(Buffer.from(c)));
      res.on("end", () => {
        if (res.statusCode !== 200) return finish(notEvaluated(`http-${res.statusCode ?? "?"}`));
        let obj;
        try {
          obj = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return finish(notEvaluated("unparseable-body"));
        }
        if (typeof obj !== "object" || obj === null) return finish(notEvaluated("body-not-an-object"));
        const body = obj;
        const anchorRepo = typeof body.anchorRepo === "string" && body.anchorRepo !== "" ? body.anchorRepo : null;
        const stale = body.stale;
        if (typeof stale === "boolean") return finish({ evaluated: true, stale, reason: null, anchorRepo });
        if (stale === null) {
          const serverReason = typeof body.reason === "string" && body.reason !== "" ? `:${body.reason}` : "";
          return finish(notEvaluated(`health-says-not-evaluated${serverReason}`, anchorRepo));
        }
        return finish(notEvaluated(stale === void 0 ? "no-stale-field" : "stale-not-boolean", anchorRepo));
      });
      res.on("error", () => finish(notEvaluated("response-error")));
    });
    req.on("error", () => finish(notEvaluated("unreachable")));
    req.on("timeout", () => {
      req.destroy();
      finish(notEvaluated("timeout"));
    });
    req.end();
  });
}
function readServeHostPid(root) {
  const p = path6.join(root, ".quay", "server.json");
  let raw;
  try {
    raw = fs4.readFileSync(p, "utf8");
  } catch (err) {
    const code = err.code;
    if (code === "ENOENT") return { state: "absent" };
    return { state: "unreadable", reason: `read-failed:${code ?? "?"}` };
  }
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    return { state: "unreadable", reason: "unparseable" };
  }
  const pid = obj?.pid;
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return { state: "unreadable", reason: "no-usable-pid" };
  const startedAt = typeof obj.startedAt === "string" ? obj.startedAt : null;
  const services = obj.services;
  const webEntry = Array.isArray(services) ? services.find((s) => s && s.name === "web") : void 0;
  const port = webEntry && typeof webEntry.port === "number" && Number.isInteger(webEntry.port) && webEntry.port > 0 ? webEntry.port : null;
  const host = webEntry && typeof webEntry.host === "string" && webEntry.host.trim() !== "" ? webEntry.host : null;
  return { state: "present", pid, startedAt, host, port };
}
async function stopServeHost(pid, timeoutMs = SERVE_STOP_TIMEOUT_MS) {
  try {
    process.kill(pid, "SIGTERM");
  } catch (err) {
    const code = err.code;
    if (code === "ESRCH") return { state: "stopped" };
    return { state: "kill-failed", error: code ?? String(err) };
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!pidAlive(pid)) return { state: "stopped" };
    await sleep(200);
  }
  return { state: "still-alive" };
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function readAdmissionRefusal(logPath, startOffset, childPid) {
  if (typeof childPid !== "number") return null;
  let chunk;
  try {
    const size = fs4.statSync(logPath).size;
    if (size <= startOffset) return null;
    const fd = fs4.openSync(logPath, "r");
    try {
      const buf = Buffer.alloc(size - startOffset);
      fs4.readSync(fd, buf, 0, buf.length, startOffset);
      chunk = buf.toString("utf8");
    } finally {
      fs4.closeSync(fd);
    }
  } catch {
    return null;
  }
  for (const line of chunk.split("\n")) {
    const at = line.indexOf(SERVE_ADMISSION_REFUSED_MARKER);
    if (at === -1) continue;
    const rest = line.slice(at);
    const self = /self=(\d+)/.exec(rest);
    if (!self || Number(self[1]) !== childPid) continue;
    const holder = /holder=(\d+)/.exec(rest);
    return { holderPid: holder ? Number(holder[1]) : null };
  }
  return null;
}
async function startServe(inv, root, host, port, timeoutMs) {
  fs4.mkdirSync(path6.join(root, ".quay"), { recursive: true });
  const log = openServeLog(root);
  const logPath = log.path;
  const startOffset = log.startOffset;
  if (log.unavailable) {
    process.stderr.write(
      `${SERVE_LOG_UNAVAILABLE}: cannot open ${logPath} (${log.reason}) \u2014 the host's stdout/stderr will be discarded and an admission refusal will read as \`exited\`
`
    );
  }
  const spawnedAtMs = Date.now();
  const serveArgs = [...inv.args, "serve"];
  if (host !== void 0) serveArgs.push("--host", host);
  if (port !== void 0) serveArgs.push("--port", String(port));
  const scope = resolveServeEnvelope({ root });
  if (scope.envelope === "none") {
    const report = serveScopeUnavailableReport(scope);
    if (report) process.stderr.write(report);
  }
  const launchArgv = scopeLaunchArgv([inv.argv0, ...serveArgs], scope);
  const child = spawn(
    launchArgv[0],
    launchArgv.slice(1),
    {
      detached: true,
      stdio: log.stdio,
      cwd: root,
      env: { ...process.env, NODE_OPTIONS: withServeHeapCap(process.env.NODE_OPTIONS) }
    }
  );
  log.close();
  let spawnError = null;
  child.on("error", (err) => {
    spawnError = err;
  });
  child.unref();
  if (child.pid) {
    try {
      fs4.writeFileSync(path6.join(root, ".quay", "serve.pid"), String(child.pid));
    } catch {
    }
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (spawnError) {
      return { state: "spawn-failed", pid: child.pid, error: spawnError.code ?? "SPAWN-ERROR" };
    }
    if (child.exitCode !== null) {
      const refusal = readAdmissionRefusal(logPath, startOffset, child.pid);
      if (refusal) return { state: "already-running", pid: child.pid, exitCode: child.exitCode, holderPid: refusal.holderPid };
      return { state: "exited", pid: child.pid, exitCode: child.exitCode };
    }
    const carrier = readServeHostPid(root);
    if (carrier.state === "present" && carrier.pid === child.pid) {
      const startedMs = carrier.startedAt ? Date.parse(carrier.startedAt) : NaN;
      if (!Number.isFinite(startedMs) || startedMs >= spawnedAtMs - 2e3) {
        return { state: "started", pid: child.pid, port: carrier.port, host: carrier.host };
      }
    }
    await sleep(250);
  }
  return { state: "timeout", pid: child.pid };
}
var USAGE2 = `start-drivers \u2014 start promotion + worker + outer + goal drivers and the web server (idempotent)

Usage:
  node --experimental-strip-types plugin/scripts/start-drivers.ts [flags]

Flags:
  --root <path>          Workspace root (default: discovered via .quay/config.yml from cwd).
  --host <ip>            Web server bind host. Forwarded to \`quay serve\` ONLY when given; when
                         omitted the host is resolved by the ONE definition point
                         (packages/quay/src/serve/serve-binding.ts): .quay/config.yml \`serve.host\`, else
                         the single declared fallback.
  --port <p>             Web server port. Forwarded to \`quay serve\` ONLY when given; when omitted
                         the port is resolved by the same definition point and defaults to 0 =
                         kernel-assigned ephemeral (read back from .quay/server.json). Pass it only
                         to pin an exact port; a real collision then fails loudly.
  --cli <path>           Explicit quay CLI path (default: auto-resolve source-tree \u2192 plugin vendor
                         bundle \u2192 Claude Code install record \u2192 stable dist; \u26D4 never PATH).
  --print-cli            Resolve and report the quay CLI, then exit \u2014 no drivers, no server. Exit 0
                         when a rung resolved, 3 when none did (not-evaluated). Read-only.
  --serve-timeout <ms>   How long to wait for the spawned serve host to report its verdict (default: ${DEFAULT_SERVE_TIMEOUT_MS}).
  --json                 Machine-readable summary on stdout.

Web server semantics (gap-serve-same-root-admission-lock): this script performs NO pre-flight
liveness probe \u2014 it spawns \`quay serve\` and reads the verdict from that child. The child owns a
same-root admission lock, so it either binds (\`started\`) or refuses because a live host already owns
this root (\`already-running\` \u2014 reported, \u26D4 not folded into a failure). When a live host is reported,
\`GET /health\` on the port its carrier names decides: FRESH \u21D2 kept; STALE \u21D2 RELOADED (SIGTERM that
host, wait for its pid to die, spawn a fresh one); unreadable \u21D2 LEFT ALONE and reported as
\`staleness: "not-evaluated"\` \u2014 \u26D4 a reading we could not take is never laundered into either
"fresh" or "stale".
`;
function parseArgs2(argv) {
  const { flags, help, error } = parseArgs(argv, {
    minArgs: 0,
    usage: "[--root <path>] [--host <ip>] [--port <p>] [--cli <path>] [--print-cli] [--serve-timeout <ms>] [--json]",
    help: "return",
    unknown: "reject",
    errors: "return",
    flags: {
      root: { type: "string" },
      host: { type: "string" },
      port: { type: "string" },
      cli: { type: "string" },
      "print-cli": { type: "boolean" },
      "serve-timeout": { type: "string" },
      json: { type: "boolean" }
    }
  });
  const str = (v) => typeof v === "string" && v !== "" ? v : void 0;
  const num = (v, fallback) => {
    const s = str(v);
    return s === void 0 ? fallback : Number(s);
  };
  return {
    opts: {
      root: str(flags.root),
      host: str(flags.host),
      port: str(flags.port) === void 0 ? void 0 : Number(str(flags.port)),
      cli: str(flags.cli),
      serveTimeoutMs: num(flags["serve-timeout"], DEFAULT_SERVE_TIMEOUT_MS),
      json: flags.json === true,
      printCli: flags["print-cli"] === true
    },
    help: help === true,
    error
  };
}
async function main2(argv) {
  const parsed = parseArgs2(argv);
  if (parsed.help) {
    process.stdout.write(USAGE2);
    return 2;
  }
  if (parsed.error !== void 0) {
    process.stderr.write(`start-drivers: ${parsed.error}
`);
    return 2;
  }
  const opts = parsed.opts;
  if (opts.port !== void 0 && (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535)) {
    process.stderr.write(`start-drivers: invalid --port: ${opts.port}
`);
    return 2;
  }
  if (!Number.isFinite(opts.serveTimeoutMs) || opts.serveTimeoutMs < 0) {
    process.stderr.write(`start-drivers: invalid --serve-timeout: ${opts.serveTimeoutMs}
`);
    return 2;
  }
  const root = opts.printCli ? path6.resolve(opts.root ?? process.cwd()) : resolveWorkspaceRoot(opts.root ?? process.cwd());
  if (!root) {
    process.stderr.write(
      `start-drivers: no .quay/config.yml found (searched from ${opts.root ?? process.cwd()} upward). Run from a quay workspace root, or pass --root <workspace-root>.
`
    );
    return 1;
  }
  const inv = resolveStartDriversCli(root, opts.cli);
  if (inv === null) {
    process.stderr.write(
      `start-drivers: quay CLI NOT-EVALUATED for ${root} \u2014 tried: explicit --cli, ${path6.join(root, "packages", "quay", "bin", "quay.ts")} (source tree), <plugin-root>/vendor/quay/dist/quay.js (plugin bundle), the Claude Code install record, and the stable dist ~/.local/share/quay/quay.js. \u26D4 Not falling back to \`quay\` on PATH.
`
    );
    return 3;
  }
  process.stderr.write(`start-drivers: quay CLI = ${formatInvocation(inv)} (${inv.source})
`);
  if (opts.printCli) {
    const entryExists = fs4.existsSync(inv.entry);
    if (opts.json) {
      process.stdout.write(
        `${JSON.stringify({ state: entryExists ? "resolved" : "not-evaluated", ...inv, entryExists, root }, null, 2)}
`
      );
    } else {
      process.stdout.write(`${formatInvocation(inv)}
source: ${inv.source}
entry:  ${inv.entry}
`);
    }
    return entryExists ? 0 : 3;
  }
  const report = { root, cli: formatInvocation(inv), drivers: {}, serve: {} };
  const drv = report.drivers;
  for (const kind of DRIVER_KINDS) {
    const status = runCli(inv, ["driver", "status", "--kind", kind, "--root", root, "--json"], { cwd: root });
    if (classifyCliFailure(status) !== null) {
      if (status.stderr) process.stderr.write(status.stderr);
      if (status.stdout) process.stderr.write(status.stdout);
      const diag = formatCliFailure(inv, status);
      if (diag) process.stderr.write(diag);
      return 1;
    }
    const parsed2 = parseDriverStatus(status.stdout);
    if (!parsed2.parsed) {
      process.stderr.write(
        `start-drivers: could not parse \`quay driver status --kind ${kind}\` output (read-unable is not "not alive")
`
      );
      return 1;
    }
    if (parsed2.alive) {
      drv[kind] = { state: "already-running" };
      if (!opts.json) process.stdout.write(`${kind}: already running (alive)
`);
      continue;
    }
    const start = runCli(inv, ["driver", "start", "--kind", kind, "--root", root], { cwd: root });
    if (start.stdout) process.stdout.write(start.stdout);
    if (start.stderr) process.stderr.write(start.stderr);
    if (classifyCliFailure(start) !== null) {
      drv[kind] = { state: "error", exit: start.status ?? null };
      const diag = formatCliFailure(inv, start);
      if (diag) process.stderr.write(diag);
      return 1;
    }
    const postStatus = runCli(inv, ["driver", "status", "--kind", kind, "--root", root, "--json"], { cwd: root });
    if (postStatus.stderr) process.stderr.write(postStatus.stderr);
    const postDiag = formatCliFailure(inv, postStatus);
    if (postDiag) {
      process.stderr.write(postDiag);
      drv[kind] = { state: "unverified", reason: "status-command-failed" };
      return 1;
    }
    const postParsed = parseDriverStatus(postStatus.stdout);
    if (!postParsed.parsed) {
      process.stderr.write(
        `start-drivers: after start, could not parse \`quay driver status --kind ${kind}\` output (read-unable is not "alive")
`
      );
      drv[kind] = { state: "unverified", reason: "status-unreadable" };
      return 1;
    }
    if (!postParsed.alive) {
      process.stderr.write(
        `start-drivers: ${kind} exited 0 from \`quay driver start\` but is not alive per \`quay driver status\` \u2014 refusing to report started
`
      );
      drv[kind] = { state: "unverified", reason: "not-alive" };
      return 1;
    }
    drv[kind] = { state: "started", alive: true };
    if (!opts.json) process.stdout.write(`${kind}: started
`);
  }
  const admission = await startServe(inv, root, opts.host, opts.port, opts.serveTimeoutMs);
  if (admission.state === "started") {
    const boundPort = admission.port ?? null;
    const boundHost = admission.host ?? opts.host ?? null;
    report.serve = { state: "started", pid: admission.pid, host: boundHost, port: boundPort };
    if (!opts.json) {
      process.stdout.write(
        `serve: started (pid=${admission.pid ?? "?"}) on http://${boundHost ?? "?"}:${boundPort ?? "?"}${boundPort == null ? " (port not read back from the carrier)" : ""}
`
      );
    }
  } else if (admission.state === "already-running") {
    const carrier = readServeHostPid(root);
    const livePort = carrier.state === "present" ? carrier.port : null;
    const carrierHost = carrier.state === "present" ? carrier.host : null;
    const liveHost = opts.host ?? carrierHost ?? null;
    let staleness;
    if (carrier.state !== "present") {
      staleness = { evaluated: false, stale: null, reason: `carrier-${carrier.state}${carrier.state === "unreadable" ? `:${carrier.reason}` : ""}`, anchorRepo: null };
    } else if (livePort == null) {
      staleness = { evaluated: false, stale: null, reason: "carrier-no-web-port", anchorRepo: null };
    } else if (liveHost == null) {
      staleness = { evaluated: false, stale: null, reason: "carrier-no-web-host", anchorRepo: null };
    } else {
      staleness = await probeServeStaleness(liveHost, livePort);
    }
    const action = planServeAction({ admission: "already-running", staleness: staleness.evaluated ? staleness.stale : null });
    if (action === "already-listening") {
      const kind = staleness.evaluated ? "fresh" : "not-evaluated";
      report.serve = {
        state: "already-listening",
        host: liveHost,
        port: livePort,
        pid: carrier.state === "present" ? carrier.pid : admission.holderPid ?? null,
        staleness: kind,
        stalenessReason: staleness.reason,
        // WHICH repo the server measured — relayed from its own reading, never inferred here.
        stalenessAnchor: staleness.anchorRepo
      };
      if (staleness.evaluated) {
        const anchor = staleness.anchorRepo != null ? ` [anchor=${staleness.anchorRepo}]` : "";
        if (!opts.json) process.stdout.write(`serve: already running (pid=${carrier.state === "present" ? carrier.pid : "?"}) on http://${liveHost ?? "?"}:${livePort} (code fresh)${anchor}
`);
      } else {
        const anchor = staleness.anchorRepo != null ? `, anchor: ${staleness.anchorRepo}` : "";
        process.stderr.write(
          `serve: already running (pid=${carrier.state === "present" ? carrier.pid : "?"}) \u2014 \u26D4 staleness NOT-EVALUATED (reason: ${staleness.reason}${anchor}); NOT restarting (a reading we could not take is not a verdict).
`
        );
        if (!opts.json) process.stdout.write(`serve: already running on http://${liveHost ?? "?"}:${livePort ?? "?"} (staleness NOT-EVALUATED: ${staleness.reason})
`);
      }
    } else {
      if (carrier.state !== "present") {
        const why = carrier.state === "unreadable" ? ` \u2014 ${carrier.reason}` : "";
        process.stderr.write(
          `serve: a live host owns this root but its carrier does not name a usable host (carrier=${carrier.state}${why}) \u2014 refusing to act on a host that cannot be identified; stop it by hand and re-run.
  carrier file: .quay/server.json
`
        );
        report.serve = { state: "reload-host-unknown", host: liveHost, port: null, staleness: "stale", carrier: carrier.state };
        if (opts.json) process.stdout.write(JSON.stringify(report));
        return 1;
      }
      const stopped = await stopServeHost(carrier.pid);
      if (stopped.state !== "stopped") {
        process.stderr.write(
          `serve: stale serve host pid=${carrier.pid} could not be stopped (${stopped.state}${stopped.error ? `: ${stopped.error}` : ""}) \u2014 it is still alive; \u26D4 not spawning a second host on top of it.
`
        );
        report.serve = { state: "reload-stop-failed", host: liveHost, port: livePort, staleness: "stale", previousPid: carrier.pid, detail: stopped.state };
        if (opts.json) process.stdout.write(JSON.stringify(report));
        return 1;
      }
      process.stderr.write(`serve: STALE (code on disk newer than pid=${carrier.pid}) \u2014 reloading
`);
      const res = await startServe(inv, root, opts.host, opts.port, opts.serveTimeoutMs);
      const boundPort = res.state === "started" ? res.port ?? null : livePort;
      const boundHost = res.state === "started" ? res.host ?? liveHost : liveHost;
      report.serve = { ...res, state: res.state === "started" ? "reloaded-stale" : res.state, host: boundHost, port: boundPort, staleness: "stale", previousPid: carrier.pid };
      if (res.state !== "started") {
        process.stderr.write(
          `serve: reload failed after stopping pid=${carrier.pid} (${res.state}${res.state === "already-running" ? " \u2014 another host took this root in the window" : ""}); see .quay/serve.log
`
        );
        if (opts.json) process.stdout.write(JSON.stringify(report));
        return 1;
      }
      if (!opts.json) {
        process.stdout.write(`serve: reloaded (was stale pid=${carrier.pid} \u2192 pid=${res.pid ?? "?"}) on http://${boundHost ?? "?"}:${res.port ?? "?"}
`);
      }
    }
  } else {
    report.serve = { ...admission, host: opts.host ?? null, port: null };
    if (admission.state === "spawn-failed") {
      const diag = formatCliFailure(inv, { status: null, error: Object.assign(new Error(`spawn ${inv.argv0}: ${admission.error}`), { code: admission.error }) });
      process.stderr.write(`serve: the quay CLI could not be executed (${admission.error}); argv0=${inv.argv0}; argv=${formatInvocation(inv)}
`);
      if (diag) process.stderr.write(diag);
    } else if (admission.state === "exited") {
      process.stderr.write(`serve: process exited before becoming a host (exit=${admission.exitCode}); see .quay/serve.log
`);
    } else {
      process.stderr.write(`serve: did not report a verdict within ${opts.serveTimeoutMs}ms; see .quay/serve.log
`);
    }
    if (opts.json) process.stdout.write(JSON.stringify(report));
    return 1;
  }
  if (opts.json) process.stdout.write(JSON.stringify(report));
  return 0;
}
var _entryBase = path6.basename(process.argv[1] ?? "").replace(/\.(js|ts|mjs)$/, "");
if (_entryBase === "start-drivers") {
  main2(process.argv).then((code) => {
    process.exitCode = code;
  });
}
export {
  SERVE_ADMISSION_REFUSED_MARKER,
  classifyCliFailure,
  formatCliFailure,
  formatInvocation,
  parseDriverStatus,
  planServeAction,
  probeServeStaleness,
  readAdmissionRefusal,
  readServeHostPid,
  resolveCliInvocation,
  resolvePluginRoot,
  resolveStartDriversCli,
  resolveWorkspaceRoot,
  runCli,
  startServe,
  stopServeHost
};
