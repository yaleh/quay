#!/usr/bin/env node --experimental-strip-types
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-skill-delivery-probe.ts
import crypto2 from "node:crypto";
import fs2 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";
import { fileURLToPath } from "node:url";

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
import http from "node:http";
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
function removeIsolation(iso2) {
  fs.rmSync(iso2.root, { recursive: true, force: true });
}
function isolatedEnv(iso2, extra = {}) {
  return {
    ...process.env,
    HOME: iso2.homeDir,
    CODEBUDDY_CONFIG_DIR: iso2.configDir,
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
function runCodebuddyAsync(opts) {
  const env = isolatedEnv(opts.iso, opts.extraEnv);
  const started = Date.now();
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    const finish = (status, signal, error) => {
      if (settled) return;
      settled = true;
      const record = recordFor(
        opts,
        env,
        opts.log.length + 1,
        status,
        signal,
        error,
        started,
        stdout,
        stderr
      );
      opts.log.push(record);
      resolve({ status, signal, error, stdout, stderr, record });
    };
    let child;
    try {
      child = spawn(opts.bin, opts.args, { cwd: opts.cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      finish(null, null, String(err.code ?? err.message));
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGKILL");
      } catch {
      }
    }, opts.timeoutMs);
    child.stdout?.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr?.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      finish(null, null, String(err.code ?? err.message));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      finish(code, signal ?? null, timedOut ? "ETIMEDOUT" : null);
    });
  });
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
function readPortableSkills(hostsJsonPath) {
  const base = {
    path: hostsJsonPath,
    present: false,
    readable: false,
    parseError: null,
    skills: [],
    state: "not-evaluated",
    reason: null
  };
  let raw;
  try {
    raw = fs.readFileSync(hostsJsonPath, "utf8");
  } catch (err) {
    const code = err.code;
    return {
      ...base,
      present: code !== "ENOENT",
      reason: `${hostsJsonPath}: ${code === "ENOENT" ? "absent" : String(code ?? err.message)} \u2014 the portable skill set cannot be read, so no delivery can be measured`
    };
  }
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch (err) {
    return { ...base, present: true, readable: true, parseError: `not JSON: ${err.message}`, reason: `${hostsJsonPath} is not JSON` };
  }
  const list = Array.isArray(doc.portableSkills) ? doc.portableSkills : null;
  if (list === null) {
    return { ...base, present: true, readable: true, reason: `${hostsJsonPath} has no portableSkills array \u2014 the delivery has no declared skill set` };
  }
  const skills = [];
  const reasons = [];
  for (const [i, entry] of list.entries()) {
    const e = entry;
    if (typeof e?.name !== "string" || e.name.trim() === "") {
      reasons.push(`portableSkills[${i}] has no string \`name\``);
      continue;
    }
    skills.push({ name: e.name.trim(), packageName: typeof e.packageName === "string" ? e.packageName : null });
  }
  if (reasons.length > 0 || skills.length === 0) {
    return { ...base, present: true, readable: true, skills, reason: `portableSkills is unusable: ${reasons.join("; ") || "empty"}` };
  }
  return { ...base, present: true, readable: true, skills, state: "read", reason: null };
}
function buildSkillPackage(dir, spec) {
  const packageDir = path2.join(dir, "package");
  const manifestPath = path2.join(packageDir, ".codebuddy-plugin", "plugin.json");
  const errors = [];
  fs.mkdirSync(path2.dirname(manifestPath), { recursive: true });
  const skillEntries = [];
  const skillFiles = [];
  for (const skill of spec.skills) {
    const targetDir = path2.join(packageDir, "skills", skill.name);
    fs.mkdirSync(targetDir, { recursive: true });
    const target = path2.join(targetDir, "SKILL.md");
    let text = null;
    if (typeof skill.skillMd === "string") {
      text = skill.skillMd;
    } else if (skill.sourcePath) {
      try {
        text = fs.readFileSync(skill.sourcePath, "utf8");
      } catch (err) {
        errors.push(`${skill.sourcePath}: ${err.code ?? err.message}`);
      }
    }
    if (text === null) {
      skillFiles.push({ name: skill.name, path: target, bytes: null, sha256: null, missing: true });
      continue;
    }
    fs.writeFileSync(target, text);
    skillFiles.push({ name: skill.name, path: target, bytes: Buffer.byteLength(text), sha256: crypto.createHash("sha256").update(text).digest("hex"), missing: false });
    skillEntries.push(`./skills/${skill.name}`);
  }
  const manifest = {
    name: spec.pluginName,
    version: spec.version,
    description: spec.description,
    skills: skillEntries,
    ...spec.manifestExtra ?? {}
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}
`);
  let mcpConfigPath = null;
  if (spec.mcpServers) {
    mcpConfigPath = path2.join(packageDir, ".mcp.json");
    fs.writeFileSync(mcpConfigPath, `${JSON.stringify({ mcpServers: spec.mcpServers }, null, 2)}
`);
  }
  return { packageDir, manifestPath, manifest, skillEntries, skillFiles, mcpConfigPath, errors };
}
function rewritePackageSkills(reading, entries) {
  const manifest = { ...reading.manifest, skills: entries };
  fs.writeFileSync(reading.manifestPath, `${JSON.stringify(manifest, null, 2)}
`);
  return { manifestPath: reading.manifestPath, skills: entries };
}
function parseManifestValidation(stdout, stderr = "") {
  let parsed = null;
  const start = stdout.indexOf("{");
  if (start >= 0) {
    try {
      parsed = JSON.parse(stdout.slice(start, stdout.lastIndexOf("}") + 1));
    } catch {
      parsed = null;
    }
  }
  return {
    exit: null,
    signal: null,
    error: null,
    valid: typeof parsed?.valid === "boolean" ? parsed.valid : null,
    type: typeof parsed?.type === "string" ? parsed.type : null,
    manifestPath: typeof parsed?.path === "string" ? parsed.path : null,
    rawStdout: stdout,
    rawStderr: stderr
  };
}
function walkFiles(root, out, errors, depth = 0) {
  if (depth > 24) return;
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch (err) {
    errors.push(`${root}: ${err.code ?? err.message}`);
    return;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path2.join(root, e.name);
    if (e.isDirectory()) {
      walkFiles(p, out, errors, depth + 1);
      continue;
    }
    if (e.isFile()) out.push(p);
  }
}
function readInstalledSkillTree(configDir) {
  const errors = [];
  const pluginRoot = path2.join(configDir, "plugins");
  const cacheDir = path2.join(pluginRoot, "cache");
  const cacheRoots = [];
  try {
    for (const marketplace of fs.readdirSync(cacheDir, { withFileTypes: true })) {
      if (!marketplace.isDirectory()) continue;
      const mDir = path2.join(cacheDir, marketplace.name);
      for (const plugin of fs.readdirSync(mDir, { withFileTypes: true })) {
        if (!plugin.isDirectory()) continue;
        const pDir = path2.join(mDir, plugin.name);
        for (const version of fs.readdirSync(pDir, { withFileTypes: true })) {
          if (version.isDirectory()) cacheRoots.push(path2.join(pDir, version.name));
        }
      }
    }
  } catch (err) {
    const code = err.code;
    if (code !== "ENOENT") errors.push(`${cacheDir}: ${String(code ?? err.message)}`);
  }
  const files = [];
  for (const root of cacheRoots) walkFiles(root, files, errors);
  const skillFiles = files.filter((f) => /(^|[/\\])skills[/\\][^/\\]+[/\\]SKILL\.md$/.test(f)).sort();
  const skillNames = [...new Set(skillFiles.map((f) => path2.basename(path2.dirname(f))))].sort();
  const h = crypto.createHash("sha256");
  for (const f of files.sort()) {
    const rel = path2.relative(cacheDir, f);
    h.update(`${rel}\0${sha256File(f) ?? "UNREADABLE"}
`);
  }
  return {
    configDir,
    cacheRoots,
    skillFiles,
    skillNames,
    count: skillFiles.length,
    treeSha256: cacheRoots.length > 0 ? h.digest("hex") : null,
    entryCount: files.length,
    errors
  };
}
function parseSkillList(toolDescription) {
  const start = toolDescription.indexOf("<available_skills>");
  const end = toolDescription.indexOf("</available_skills>");
  if (start < 0) {
    return { blockPresent: false, groups: [], entries: [], names: [], skillNames: [], blockChars: 0, conflicts: [], raw: null, reason: "the Skill tool description carries no <available_skills> block" };
  }
  const block = toolDescription.slice(start + "<available_skills>".length, end < 0 ? void 0 : end);
  const groups = [];
  const entries = [];
  let currentGroup = null;
  for (const rawLine of block.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (!line.startsWith("- ")) {
      const plugin = line.match(/^skills from plugin:\s*(\S+)\s*\/\s*(.+)$/);
      if (plugin) {
        currentGroup = { label: line, kind: "plugin", marketplace: plugin[1], plugin: plugin[2].trim() };
        groups.push(currentGroup);
        continue;
      }
      if (/^skills under folder:/.test(line)) {
        currentGroup = { label: line, kind: "builtin", marketplace: null, plugin: null };
        groups.push(currentGroup);
        continue;
      }
      currentGroup = { label: line, kind: "other", marketplace: null, plugin: null };
      groups.push(currentGroup);
      continue;
    }
    const body = line.slice(2);
    const idx = body.indexOf(": ");
    const name = (idx >= 0 ? body.slice(0, idx) : body).trim();
    const description = idx >= 0 ? body.slice(idx + 2) : "";
    const qualified = name.includes(":") ? name.slice(0, name.indexOf(":")) : null;
    entries.push({
      name,
      skillName: qualified === null ? name : name.slice(name.indexOf(":") + 1),
      pluginName: qualified,
      description,
      descriptionChars: description.length,
      truncated: description.endsWith("\u2026"),
      group: currentGroup?.label ?? null,
      raw: line
    });
  }
  const bySkill = /* @__PURE__ */ new Map();
  for (const e of entries) {
    const list = bySkill.get(e.skillName) ?? [];
    list.push(e);
    bySkill.set(e.skillName, list);
  }
  const conflicts = [];
  for (const [skillName, list] of bySkill) {
    if (list.length < 2) continue;
    conflicts.push({
      skillName,
      listed: list.map((e) => e.name),
      marketplaces: list.map((e) => e.group ?? "(ungrouped)")
    });
  }
  return {
    blockPresent: true,
    groups,
    entries,
    names: entries.map((e) => e.name),
    skillNames: [...bySkill.keys()].sort(),
    blockChars: block.length,
    conflicts,
    raw: block,
    reason: null
  };
}
function startCaptureModelServer(opts) {
  const exchanges = [];
  const replies = opts.replies.length > 0 ? opts.replies : [{ kind: "text", text: "ok" }];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => {
      body += d.toString();
    });
    req.on("end", () => {
      const seq = exchanges.length + 1;
      const reply = replies[Math.min(seq - 1, replies.length - 1)];
      let parsed = null;
      try {
        parsed = JSON.parse(body);
      } catch {
        parsed = null;
      }
      exchanges.push({
        seq,
        at: (/* @__PURE__ */ new Date()).toISOString(),
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
        body,
        parsed,
        replyKind: reply.kind
      });
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      const base = { id: `chatcmpl-probe-${seq}`, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1e3), model: "quay-probe-capture" };
      const chunk = (o) => `data: ${JSON.stringify(o)}

`;
      if (reply.kind === "tool-call") {
        res.write(chunk({
          ...base,
          choices: [{
            index: 0,
            delta: {
              role: "assistant",
              content: null,
              tool_calls: [{
                index: 0,
                id: reply.toolCallId ?? "call_probe_1",
                type: "function",
                function: { name: reply.toolName ?? "Skill", arguments: reply.toolArgs ?? "{}" }
              }]
            },
            finish_reason: null
          }]
        }));
        res.write(chunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] }));
      } else {
        res.write(chunk({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: reply.text ?? "ok" }, finish_reason: null }] }));
        res.write(chunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }));
      }
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });
  const host = opts.host ?? "127.0.0.1";
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr !== null ? addr.port : 0;
      resolve({
        url: `http://${host}:${port}`,
        port,
        exchanges,
        close: () => new Promise((done) => server.close(() => done()))
      });
    });
  });
}
function readSkillToolDescription(payload) {
  const tools = payload?.tools;
  if (!Array.isArray(tools)) {
    return { found: false, toolNames: [], description: null, reason: "the captured request body carries no tools[] array" };
  }
  const names = [];
  for (const entry of tools) {
    const e = entry;
    const name = typeof e?.function?.name === "string" ? e.function.name : typeof e?.name === "string" ? e.name : null;
    if (name === null) continue;
    names.push(name);
    if (name !== "Skill") continue;
    const description = typeof e?.function?.description === "string" ? e.function.description : typeof e?.description === "string" ? e.description : null;
    return { found: true, toolNames: names, description, reason: description === null ? "the Skill tool carries no description" : null };
  }
  return { found: false, toolNames: names, description: null, reason: `no tool named Skill in the captured request (tools: ${names.join(", ") || "none"})` };
}
function readLastToolResult(payload) {
  const messages = payload?.messages;
  if (!Array.isArray(messages)) return { found: false, role: null, chars: null, text: null, reason: "the captured request body carries no messages[] array" };
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m?.role !== "tool") continue;
    const content = m.content;
    const text = typeof content === "string" ? content : content === null || content === void 0 ? null : JSON.stringify(content);
    return { found: true, role: "tool", chars: text === null ? 0 : text.length, text, reason: null };
  }
  return { found: false, role: null, chars: null, text: null, reason: 'no role:"tool" message in the captured request' };
}
function fingerprintTree(root, limit = 2e4) {
  const files = {};
  let st;
  try {
    st = fs.statSync(root);
  } catch (err) {
    const code = err.code;
    return { root, exists: false, files, entryCount: 0, truncated: false, error: code === "ENOENT" ? null : String(code ?? err.message) };
  }
  if (!st.isDirectory()) {
    return { root, exists: true, files, entryCount: 0, truncated: false, error: "not a directory" };
  }
  const all = [];
  walkFiles(root, all, [], 0);
  const truncated = all.length > limit;
  for (const f of all.slice(0, limit)) {
    let size = 0;
    try {
      size = fs.statSync(f).size;
    } catch {
      size = 0;
    }
    files[path2.relative(root, f)] = { size, sha256: size <= HASH_SIZE_LIMIT ? sha256File(f) : null };
  }
  return { root, exists: true, files, entryCount: all.length, truncated, error: null };
}
function diffTrees(before, after) {
  const diffs = [];
  if (before.exists !== after.exists) diffs.push(`${before.root}: exists ${before.exists} -> ${after.exists}`);
  if (before.entryCount !== after.entryCount) diffs.push(`${before.root}: entryCount ${before.entryCount} -> ${after.entryCount}`);
  const keys = /* @__PURE__ */ new Set([...Object.keys(before.files), ...Object.keys(after.files)]);
  for (const k of [...keys].sort()) {
    const a = before.files[k];
    const b = after.files[k];
    if (!a || !b) {
      diffs.push(`${k}: ${a ? "removed" : "added"}`);
      continue;
    }
    if (a.size !== b.size) diffs.push(`${k}: size ${a.size} -> ${b.size}`);
    if (a.sha256 !== b.sha256) diffs.push(`${k}: sha256 ${a.sha256} -> ${b.sha256}`);
  }
  return diffs;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-skill-delivery-probe.ts
var PROBE = "codebuddy-skill-delivery-probe";
var PLUGIN_NAME = "quay";
var PACKAGE_VERSION = "0.0.1";
var QUAY_SERVER_NAME = "quay";
var FOREIGN_SERVER_NAME = "foreign-entry";
var LOOPBACK_API_KEY = "quay-skill-delivery-probe-loopback";
var ARM_IDS = ["M1", "M2", "M3", "M4", "M5", "M6"];
var ParseExit = class extends Error {
  code;
  constructor(code) {
    super(`parse-exit ${code}`);
    this.name = "ParseExit";
    this.code = code;
  }
};
function parseArgs2(argv) {
  const repoRoot = path3.resolve(path3.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const parsed = parseArgs(["node", PROBE, ...argv], {
    minArgs: 0,
    usage: "[--json] [--workspace <dir>] [--codebuddy <path>] [--timeout <seconds>] [--no-model-endpoint] [--assert-measured] [--keep-isolated] [--evidence <path>]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      json: { type: "boolean" },
      workspace: { type: "string" },
      codebuddy: { type: "string" },
      timeout: { type: "string" },
      "no-model-endpoint": { type: "boolean" },
      "assert-measured": { type: "boolean" },
      "keep-isolated": { type: "boolean" },
      evidence: { type: "string" }
    }
  });
  if (parsed.help) {
    process.stdout.write(usageText());
    throw new ParseExit(0);
  }
  const usageError = parsed.error?.replace(/^unknown argument: /, "unknown argument ") ?? (parsed.args.length > 0 ? `unknown argument ${parsed.args[0]}` : void 0);
  if (usageError) {
    process.stderr.write(`${PROBE}: ${usageError}
`);
    process.stdout.write(usageText());
    throw new ParseExit(2);
  }
  const timeout = stringFlag(parsed.flags, "timeout");
  const timeoutSec = timeout === void 0 ? 180 : Number(timeout);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`${PROBE}: --timeout must be a positive number of seconds
`);
    throw new ParseExit(2);
  }
  const workspace = stringFlag(parsed.flags, "workspace");
  const bin = stringFlag(parsed.flags, "codebuddy");
  const evidence = stringFlag(parsed.flags, "evidence");
  return {
    json: parsed.flags.json === true,
    workspace: workspace === void 0 ? repoRoot : path3.resolve(workspace),
    bin: bin ? bin : "codebuddy",
    timeoutSec,
    modelEndpoint: parsed.flags["no-model-endpoint"] !== true,
    assertMeasured: parsed.flags["assert-measured"] === true,
    keepIsolated: parsed.flags["keep-isolated"] === true,
    evidence: evidence ? path3.resolve(evidence) : null
  };
}
function usageText() {
  return "Usage: node --experimental-strip-types plugin/scripts/codebuddy-skill-delivery-probe.ts [--json] [--workspace <dir>] [--codebuddy <path>] [--timeout <seconds>] [--no-model-endpoint] [--assert-measured] [--keep-isolated] [--evidence <path>]\n  Exit: 0 all six arms passed \xB7 1 an arm failed \xB7 3 an arm could not be evaluated (a named CAUSE is printed)\n";
}
function iso(ctx, label) {
  const i = makeIsolation(`codebuddy-skill-delivery-${label}-`);
  ctx.isos.push(i);
  return i;
}
function arm(state, id, name, question, detail, evidence) {
  return { id, name, question, state, detail, ...evidence ? { evidence } : {} };
}
function notEvaluated(ctx, cause, detail) {
  if (!ctx.report.causes.some((c) => c.cause === cause && c.detail === detail)) ctx.report.causes.push({ cause, detail });
}
function quayMcpArgv(workspace) {
  const candidates = [
    path3.join(workspace, "plugin", "vendor", "quay-native", "dist", "quay-native.js"),
    path3.join(workspace, "plugin", "vendor", "quay", "dist", "quay.js"),
    path3.join(workspace, "packages", "quay-native", "dist", "quay-native.js")
  ];
  for (const candidate of candidates) {
    if (fs2.existsSync(candidate)) return { argv: [process.execPath, candidate, "mcp"], source: candidate };
  }
  return null;
}
function readSkillDescription(skillMdPath) {
  let raw;
  try {
    raw = fs2.readFileSync(skillMdPath, "utf8");
  } catch {
    return null;
  }
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const line = m[1].split(/\r?\n/).find((l) => /^description\s*:/.test(l));
  if (!line) return null;
  const value = line.replace(/^description\s*:\s*/, "").trim();
  return value.replace(/^"(.*)"$/s, "$1").replace(/^'(.*)'$/s, "$1");
}
function buildRealPackage(dir, skills, workspace, opts = {}) {
  return buildSkillPackage(dir, {
    pluginName: PLUGIN_NAME,
    version: PACKAGE_VERSION,
    description: "Quay execution-surface skills \u2014 delivery measurement package (gap-codebuddy-skill-delivery-measurement).",
    skills: skills.skills.map((s) => ({ name: s.name, sourcePath: path3.join(workspace, "plugin", "skills", s.name, "SKILL.md") })),
    mcpServers: opts.mcpServers ?? null
  });
}
function armM1(ctx) {
  const name = "manifest-validation";
  const question = "Does a minimal package with an explicit `skills` path array validate, and does `plugin validate` also check that those directories EXIST?";
  const i = iso(ctx, "m1");
  const pkg = buildRealPackage(i.root, ctx.report.portableSkills, ctx.args.workspace);
  const run = (label, expected) => {
    const r = runCodebuddy({ bin: ctx.args.bin, args: ["plugin", "validate", pkg.packageDir], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1e3, log: ctx.invocations });
    const reading = { ...parseManifestValidation(r.stdout, r.stderr), exit: r.status, signal: r.signal, error: r.error };
    return { label, expected, reading, raw: { exit: r.status, stdout: truncate(r.stdout, 2e3), stderr: truncate(r.stderr, 2e3) } };
  };
  const healthy = run("healthy", pkg.skillEntries);
  const missingDir = path3.join(pkg.packageDir, "skills", "__does_not_exist__");
  rewritePackageSkills(pkg, [...pkg.skillEntries, "./skills/__does_not_exist__"]);
  const missing = run("missing-directory", [...pkg.skillEntries, "./skills/__does_not_exist__"]);
  const evidence = {
    packageDir: pkg.packageDir,
    manifestPath: pkg.manifestPath,
    skillEntryCount: pkg.skillEntries.length,
    healthy: healthy.raw,
    healthyValid: healthy.reading.valid,
    healthyType: healthy.reading.type,
    missingDirectory: { ...missing.raw, directoryExists: fs2.existsSync(missingDir), valid: missing.reading.valid },
    directoryExistenceChecked: missing.reading.valid === false
  };
  if (healthy.reading.exit === null || healthy.reading.valid === null) {
    notEvaluated(ctx, "manifest-validation-unreadable", `\`plugin validate\` produced no parsable JSON (exit ${String(healthy.reading.exit)}; error ${String(healthy.reading.error)}; stderr ${truncate(healthy.reading.rawStderr, 300)})`);
    return arm("not-evaluated", "M1", name, question, "the CLI printed no parsable validation result", evidence);
  }
  if (healthy.reading.exit !== 0 || healthy.reading.valid !== true) {
    return arm("failed", "M1", name, question, `a package the repo can build was rejected (exit ${String(healthy.reading.exit)}, valid=${String(healthy.reading.valid)})`, evidence);
  }
  return arm(
    "passed",
    "M1",
    name,
    question,
    `the ${pkg.skillEntries.length}-skill package validates (exit 0, valid:true); \u26D4 and \`validate\` does NOT check the directories exist (a nonexistent entry still validates), so delivery is judged by M2+M3, not by this arm`,
    evidence
  );
}
function armM2(ctx) {
  const name = "install-artifacts";
  const question = "After `plugin add -s user`, does the isolated config dir carry all 12 `skills/<name>/SKILL.md` files, and is a second install idempotent (tree sha256 unchanged)?";
  const i = iso(ctx, "m2");
  const pkg = buildRealPackage(i.root, ctx.report.portableSkills, ctx.args.workspace);
  const install = () => runCodebuddy({ bin: ctx.args.bin, args: ["plugin", "add", "-s", "user", "--yes", pkg.packageDir], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1e3, log: ctx.invocations });
  const first = install();
  const tree1 = readInstalledSkillTree(i.configDir);
  const lockPath = path3.join(i.configDir, ".settings.json.workbuddy.lock");
  const second = install();
  const tree2 = readInstalledSkillTree(i.configDir);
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
    staleLockLeftByValidate: fs2.existsSync(lockPath)
  };
  if (first.status === null) {
    notEvaluated(ctx, "codebuddy-cli-missing", `\`${ctx.args.bin} plugin add\` could not be executed (${String(first.error)})`);
    return arm("not-evaluated", "M2", name, question, `the CLI could not be executed (${String(first.error)})`, evidence);
  }
  if (first.status !== 0) {
    return arm("failed", "M2", name, question, `\`plugin add\` exited ${String(first.status)} \u2014 no install tree was produced (${truncate(first.stderr || first.stdout, 300)})`, evidence);
  }
  if (tree1.count !== expected.length || evidence.missing.length > 0) {
    return arm(
      "failed",
      "M2",
      name,
      question,
      `the install tree carries ${tree1.count}/${expected.length} SKILL.md (missing: ${evidence.missing.join(", ") || "none"}; unexpected: ${evidence.unexpected.join(", ") || "none"})`,
      evidence
    );
  }
  if (!evidence.idempotent) {
    return arm("failed", "M2", name, question, `a second identical install changed the tree (${String(tree1.treeSha256)} -> ${String(tree2.treeSha256)})`, evidence);
  }
  return arm(
    "passed",
    "M2",
    name,
    question,
    `the isolated install tree carries ${tree1.count}/${expected.length} \`skills/<name>/SKILL.md\` files and a second install left the tree byte-identical (sha256 ${String(tree1.treeSha256).slice(0, 16)}\u2026)`,
    evidence
  );
}
async function runCapturedSession(ctx, label, packageDirs, opts = {}) {
  const i = iso(ctx, label);
  const installs = [];
  for (const dir of packageDirs) {
    const r = runCodebuddy({ bin: ctx.args.bin, args: ["plugin", "add", "-s", "user", "--yes", dir], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1e3, log: ctx.invocations });
    installs.push({ dir, exit: r.status, stdout: truncate(r.stdout, 800), stderr: truncate(r.stderr, 400) });
  }
  const install = readInstalledSkillTree(i.configDir);
  if (!ctx.endpoint) {
    return { state: "not-evaluated", cause: "model-endpoint-unavailable", reason: "--no-model-endpoint: no loopback endpoint was started, so the client never issued a request to read", run: { exit: null, error: null, stdout: "", stderr: "" }, exchanges: 0, list: null, toolDescriptionChars: null, toolResult: null, install };
  }
  const failedInstall = installs.find((r) => r.exit !== 0);
  if (failedInstall) {
    return { state: "failed", cause: null, reason: `\`plugin add\` exited ${String(failedInstall.exit)} for ${failedInstall.dir} (${truncate(failedInstall.stderr || failedInstall.stdout, 300)})`, run: { exit: null, error: null, stdout: "", stderr: "" }, exchanges: 0, list: null, toolDescriptionChars: null, toolResult: null, install };
  }
  const replies = opts.toolCallSkill ? [{ kind: "tool-call", toolName: "Skill", toolArgs: JSON.stringify({ skill: opts.toolCallSkill }) }, { kind: "text", text: "probe complete" }] : [{ kind: "text", text: "probe complete" }];
  const before = ctx.endpoint.exchanges.length;
  const run = await runCodebuddyAsync({
    bin: ctx.args.bin,
    args: ["-p", "quay skill-delivery probe: reproduce the skills you can see, then stop."],
    cwd: i.workspace,
    iso: i,
    extraEnv: {
      CODEBUDDY_BASE_URL: ctx.endpoint.url,
      CODEBUDDY_API_KEY: LOOPBACK_API_KEY,
      ANTHROPIC_API_KEY: LOOPBACK_API_KEY
    },
    timeoutMs: ctx.args.timeoutSec * 1e3,
    log: ctx.invocations
  });
  ctx.modelEndpoints.push(`${ctx.endpoint.url} (loopback capture; api key ${LOOPBACK_API_KEY})`);
  const exchanges = ctx.endpoint.exchanges.slice(before);
  const runReading = { exit: run.status, error: run.error, stdout: truncate(run.stdout, 1500), stderr: truncate(run.stderr, 1500) };
  if (exchanges.length === 0) {
    const reason = run.error ? `the CLI could not be executed (${run.error})` : `the client issued no request to the loopback endpoint (exit ${String(run.status)}; ${truncate(run.stderr || run.stdout, 300) || "no output"})`;
    return { state: "not-evaluated", cause: run.error ? "codebuddy-cli-missing" : "model-endpoint-unavailable", reason, run: runReading, exchanges: 0, list: null, toolDescriptionChars: null, toolResult: null, install };
  }
  const first = exchanges[0];
  const tool = readSkillToolDescription(first.parsed);
  if (!tool.found || tool.description === null) {
    return { state: "failed", cause: null, reason: `the captured request carries no usable Skill tool description (${String(tool.reason)}; tools: ${tool.toolNames.slice(0, 8).join(", ") || "none"})`, run: runReading, exchanges: exchanges.length, list: null, toolDescriptionChars: null, toolResult: null, install };
  }
  const list = parseSkillList(tool.description);
  const last = exchanges[exchanges.length - 1];
  const toolResult = readLastToolResult(last.parsed);
  return {
    state: list.blockPresent ? "passed" : "failed",
    cause: null,
    reason: list.blockPresent ? `the client's own request carries the <available_skills> block` : `the client's Skill tool description carries no <available_skills> block (${String(list.reason)})`,
    run: runReading,
    exchanges: exchanges.length,
    list,
    toolDescriptionChars: tool.description.length,
    toolResult: { found: toolResult.found, chars: toolResult.chars, reason: toolResult.reason, text: toolResult.text },
    install
  };
}
function sessionEvidence(reading) {
  return {
    install: reading.install ? { configDir: reading.install.configDir, count: reading.install.count, names: reading.install.skillNames, cacheRoots: reading.install.cacheRoots } : null,
    sessionExit: reading.run.exit,
    sessionError: reading.run.error,
    sessionStdout: reading.run.stdout,
    sessionStderr: reading.run.stderr,
    exchanges: reading.exchanges,
    toolDescriptionChars: reading.toolDescriptionChars,
    list: reading.list ? {
      blockPresent: reading.list.blockPresent,
      groups: reading.list.groups,
      blockChars: reading.list.blockChars,
      names: reading.list.names,
      skillNames: reading.list.skillNames,
      entries: reading.list.entries.map((e) => ({ name: e.name, descriptionChars: e.descriptionChars, truncated: e.truncated, group: e.group, raw: e.raw })),
      conflicts: reading.list.conflicts
    } : null
  };
}
async function armM3(ctx, session) {
  const name = "session-discovery";
  const question = "Does a controlled `codebuddy -p` session list all 12 portable skills in its own Skill tool description?";
  const evidence = sessionEvidence(session);
  const expected = ctx.report.portableSkills.skills.map((s) => s.name).sort();
  if (session.state === "not-evaluated") {
    notEvaluated(ctx, session.cause ?? "model-endpoint-unavailable", session.reason);
    return arm("not-evaluated", "M3", name, question, session.reason, evidence);
  }
  if (session.list === null) return arm("failed", "M3", name, question, session.reason, evidence);
  const pluginEntries = session.list.entries.filter((e) => (e.group ?? "").startsWith("skills from plugin:"));
  const builtinEntries = session.list.entries.filter((e) => !(e.group ?? "").startsWith("skills from plugin:"));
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
    pluginGroups: session.list.groups.filter((g) => g.kind === "plugin")
  };
  if (missing.length > 0 || unexpected.length > 0) {
    return arm("failed", "M3", name, question, `the session lists ${expected.length - missing.length}/${expected.length} portable skills (missing: ${missing.join(", ") || "none"}; unexpected: ${unexpected.join(", ") || "none"})`, extra);
  }
  return arm(
    "passed",
    "M3",
    name,
    question,
    `the client's own request lists all ${expected.length} portable skills under \`skills from plugin: \u2026 / ${PLUGIN_NAME}\` (${session.list.blockChars} chars, ${session.list.entries.length} entries incl. ${builtinEntries.length} built-in) \u2014 this is the session-internal discovery reading, \u26D4 not \`plugin validate\` and \u26D4 not the install tree`,
    extra
  );
}
async function armM4(ctx, session) {
  const name = "description-budget";
  const question = "What are the ACTUAL character counts (and truncation markers) of the 12 listed descriptions, and is the skill BODY delivered on demand untruncated?";
  const evidence = { ...sessionEvidence(session) };
  if (session.state === "not-evaluated" || session.list === null) {
    notEvaluated(ctx, session.cause ?? "model-endpoint-unavailable", `description budget: ${session.reason}`);
    return {
      arm: arm("not-evaluated", "M4", name, question, session.reason, evidence),
      bodyHardCap: { state: "not-evaluated", reason: `the session request was not captured: ${session.reason}`, evidence: {} },
      descriptionCap: { state: "not-evaluated", reason: `the session request was not captured: ${session.reason}`, evidence: {} }
    };
  }
  const expected = ctx.report.portableSkills.skills.map((s) => s.name);
  const perSkill = expected.map((skillName) => {
    const entry = session.list.entries.find((e) => e.skillName === skillName) ?? null;
    const sourceDescription = readSkillDescription(path3.join(ctx.args.workspace, "plugin", "skills", skillName, "SKILL.md"));
    return {
      skillName,
      listed: entry?.name ?? null,
      listedChars: entry?.descriptionChars ?? null,
      truncated: entry?.truncated ?? null,
      sourceDescriptionChars: sourceDescription === null ? null : sourceDescription.length,
      delivered: entry !== null
    };
  });
  const undelivered = perSkill.filter((s) => !s.delivered);
  evidence.perSkill = perSkill;
  evidence.undelivered = undelivered.map((s) => s.skillName);
  evidence.totalListedDescriptionChars = perSkill.reduce((n, s) => n + (s.listedChars ?? 0), 0);
  evidence.truncatedCount = perSkill.filter((s) => s.truncated === true).length;
  const bodySkill = session.toolResult && session.toolResult.found ? expected[0] : null;
  let bodyHardCap;
  if (bodySkill === null) {
    bodyHardCap = {
      state: "not-evaluated",
      reason: `the client did not re-send a tool result, so no body hard cap could be observed (probe method: reply to the captured request with a tool_call for Skill({skill:"${expected[0]}"}), then read the role:"tool" message in the next captured request)`,
      evidence: { method: "scripted-loopback-tool-call", toolResult: session.toolResult }
    };
  } else {
    const sourcePath = path3.join(ctx.args.workspace, "plugin", "skills", bodySkill, "SKILL.md");
    const sourceText = (() => {
      try {
        return fs2.readFileSync(sourcePath, "utf8");
      } catch {
        return null;
      }
    })();
    const sourceBytes = sourceText === null ? null : Buffer.byteLength(sourceText);
    const tail = sourceText === null ? null : sourceText.trimEnd().slice(-200);
    const tailDelivered = tail !== null && session.toolResult?.text !== null && (session.toolResult?.text ?? "").includes(tail);
    const deliveredBytes = session.toolResult?.chars ?? null;
    const truncatedBody = tail !== null && !tailDelivered;
    bodyHardCap = {
      state: "passed",
      reason: truncatedBody ? `a hard cap WAS observed: ${bodySkill} delivered ${String(deliveredBytes)} chars and the last 200 chars of its ${String(sourceBytes)}-byte body are ABSENT` : `no hard cap observed: the client re-sent ${bodySkill}'s whole ${String(sourceBytes)}-byte body (last-200-chars tail present; ${String(deliveredBytes)} chars of tool-result envelope) \u2014 the body is read on demand, untruncated, at this size`,
      evidence: { skill: bodySkill, sourcePath, sourceBytes, deliveredChars: deliveredBytes, tailPresent: tailDelivered, truncatedBody }
    };
  }
  let descriptionCap;
  const capSession = ctx.endpoint ? await (async () => {
    const i = iso(ctx, "m4cap");
    const longDescription = `cap-probe ${"Z".repeat(2e3)}`;
    const pkg = buildSkillPackage(i.root, {
      pluginName: PLUGIN_NAME,
      version: PACKAGE_VERSION,
      description: "description-cap probe package",
      skills: [{ name: "cap-probe", skillMd: `---
name: cap-probe
description: "${longDescription}"
---

# cap probe

body
` }]
    });
    void pkg;
    return runCapturedSession(ctx, "m4cap-session", [pkg.packageDir]);
  })() : null;
  if (capSession === null || capSession.list === null) {
    descriptionCap = {
      state: "not-evaluated",
      reason: `the description-cap control could not run: ${capSession?.reason ?? "--no-model-endpoint"}`,
      evidence: {}
    };
  } else {
    const entry = capSession.list.entries.find((e) => e.skillName === "cap-probe") ?? null;
    descriptionCap = entry === null ? { state: "failed", reason: "the 2000-char description was not listed at all", evidence: { names: capSession.list.names } } : {
      state: entry.truncated ? "passed" : "failed",
      reason: entry.truncated ? `the client truncated a 2000-char description to ${entry.descriptionChars} chars (ending in \u201C\u2026\u201D), so the list budget is real and measurable` : `a 2000-char description was listed UNTRUNCATED (${entry.descriptionChars} chars) \u2014 no list cap was observed`,
      evidence: { listedChars: entry.descriptionChars, truncated: entry.truncated, raw: entry.raw.slice(0, 120) }
    };
  }
  if (undelivered.length > 0) {
    return { arm: arm("failed", "M4", name, question, `${undelivered.length} of ${expected.length} portable skills had no listed description (${undelivered.map((s) => s.skillName).join(", ")})`, evidence), bodyHardCap, descriptionCap };
  }
  return {
    arm: arm(
      "passed",
      "M4",
      name,
      question,
      `all ${expected.length} descriptions were read from the client's own request (${String(evidence.totalListedDescriptionChars)} chars total; ${String(evidence.truncatedCount)} truncated at the list cap) and the body is delivered on demand (${bodyHardCap.state === "passed" ? bodyHardCap.reason : "body cap not-evaluated"})`,
      { ...evidence, bodyHardCap, descriptionCap }
    ),
    bodyHardCap,
    descriptionCap
  };
}
async function armM5(ctx, single) {
  const name = "same-name-conflict";
  const question = "With TWO marketplaces each supplying the same skill name, is the conflict VISIBLE (qualified `<plugin>:<skill>`, one entry per marketplace) rather than silently collapsed?";
  const expected = ctx.report.portableSkills.skills.map((s) => s.name).sort();
  const evidence = {};
  if (single.state === "not-evaluated" || single.list === null) {
    notEvaluated(ctx, single.cause ?? "model-endpoint-unavailable", `same-name conflict: the single-marketplace baseline could not be read (${single.reason})`);
    return arm("not-evaluated", "M5", name, question, `the single-marketplace baseline could not be read, so a conflict cannot be judged: ${single.reason}`, evidence);
  }
  const baselineDuplicate = expected.filter((n) => single.list.entries.filter((e) => e.skillName === n).length !== 1);
  evidence.singleMarketplace = {
    entries: single.list.entries.length,
    names: single.list.names,
    perSkillCounts: Object.fromEntries(expected.map((n) => [n, single.list.entries.filter((e) => e.skillName === n).length])),
    duplicated: baselineDuplicate
  };
  if (baselineDuplicate.length > 0) {
    return arm("failed", "M5", name, question, `with ONE marketplace installed, ${baselineDuplicate.length} skill name(s) were listed more than once (${baselineDuplicate.join(", ")}) \u2014 the baseline is not a baseline`, evidence);
  }
  const i = iso(ctx, "m5");
  const pkgA = buildRealPackage(i.root, ctx.report.portableSkills, ctx.args.workspace);
  const duplicateDir = path3.join(i.root, "package-duplicate");
  fs2.mkdirSync(duplicateDir, { recursive: true });
  const pkgB = buildSkillPackage(duplicateDir, {
    pluginName: PLUGIN_NAME,
    version: PACKAGE_VERSION,
    description: "Quay execution-surface skills \u2014 SECOND marketplace carrying the same names.",
    skills: ctx.report.portableSkills.skills.map((s) => {
      const source = path3.join(ctx.args.workspace, "plugin", "skills", s.name, "SKILL.md");
      let text = "";
      try {
        text = fs2.readFileSync(source, "utf8");
      } catch {
        text = `---
name: ${s.name}
description: "duplicate marketplace copy of ${s.name}"
---
`;
      }
      return { name: s.name, skillMd: text.replace(/^(---\r?\n[\s\S]*?description\s*:\s*)/, "$1SECOND MARKETPLACE ") };
    })
  });
  const conflict = await runCapturedSession(ctx, "m5-session", [pkgA.packageDir, pkgB.packageDir]);
  evidence.twoMarketplaces = sessionEvidence(conflict);
  if (conflict.state === "not-evaluated" || conflict.list === null) {
    notEvaluated(ctx, conflict.cause ?? "model-endpoint-unavailable", `same-name conflict: ${conflict.reason}`);
    return arm("not-evaluated", "M5", name, question, `the two-marketplace reading could not be taken: ${conflict.reason}`, evidence);
  }
  const counts = Object.fromEntries(expected.map((n) => [n, conflict.list.entries.filter((e) => e.skillName === n).length]));
  const collapsed = expected.filter((n) => (counts[n] ?? 0) < 2);
  const unqualified = conflict.list.entries.filter((e) => e.pluginName === null && expected.includes(e.skillName));
  evidence.perSkillCounts = counts;
  evidence.collapsed = collapsed;
  evidence.unqualifiedWhileConflicting = unqualified.map((e) => e.name);
  evidence.conflicts = conflict.list.conflicts;
  evidence.marketplaceGroups = conflict.list.groups;
  if (collapsed.length > 0) {
    return arm("failed", "M5", name, question, `with TWO marketplaces supplying the same names, ${collapsed.length} skill(s) were silently collapsed to one entry (${collapsed.join(", ")}) \u2014 the conflict is invisible`, evidence);
  }
  if (unqualified.length > 0) {
    return arm("failed", "M5", name, question, `every name has 2 entries but ${unqualified.length} of them are UNQUALIFIED (${unqualified.map((e) => e.name).join(", ")}), so a model could not tell the two apart`, evidence);
  }
  return arm(
    "passed",
    "M5",
    name,
    question,
    `each of the ${expected.length} names appears exactly once per marketplace and is printed QUALIFIED (\`${PLUGIN_NAME}:<skill>\`) under two distinct marketplace headings \u2014 the conflict is visible, never silently resolved to one`,
    evidence
  );
}
function armM6(ctx) {
  const name = "mcp-coexistence";
  const question = "Before vs after the skill-package install, does `mcp list` still report `quay` as \u2713 Connected, and is a foreign MCP entry byte-identical?";
  const quay = quayMcpArgv(ctx.args.workspace);
  if (quay === null) {
    notEvaluated(ctx, "quay-mcp-build-missing", `no vendored Quay MCP build under ${ctx.args.workspace}/plugin/vendor \u2014 build the plugin dist first (node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist)`);
    return arm("not-evaluated", "M6", name, question, "no Quay MCP server build to declare", {});
  }
  const i = iso(ctx, "m6");
  const pkg = buildRealPackage(i.root, ctx.report.portableSkills, ctx.args.workspace, {
    mcpServers: { [QUAY_SERVER_NAME]: { command: quay.argv[0], args: quay.argv.slice(1) } }
  });
  const configFile = path3.join(i.configDir, ".mcp.json");
  fs2.mkdirSync(i.configDir, { recursive: true });
  fs2.writeFileSync(configFile, `${JSON.stringify({ mcpServers: { [FOREIGN_SERVER_NAME]: { type: "stdio", command: process.execPath, args: ["/opt/foreign/not-ours.mjs", "--serve"], env: { FOREIGN_MARKER: "created-by-someone-else" } } } }, null, 2)}
`);
  const add = runCodebuddy({
    bin: ctx.args.bin,
    args: ["mcp", "add-json", "-s", "user", QUAY_SERVER_NAME, JSON.stringify({ type: "stdio", command: quay.argv[0], args: quay.argv.slice(1) })],
    cwd: i.workspace,
    iso: i,
    timeoutMs: ctx.args.timeoutSec * 1e3,
    log: ctx.invocations
  });
  const readConfig = () => {
    const raw = fs2.readFileSync(configFile, "utf8");
    let doc = null;
    try {
      doc = JSON.parse(raw);
    } catch {
      doc = null;
    }
    return { raw, doc, sha256: sha256Text(raw), foreign: doc?.mcpServers?.[FOREIGN_SERVER_NAME] ?? null };
  };
  const before = readConfig();
  const listBeforeRun = runCodebuddy({ bin: ctx.args.bin, args: ["mcp", "list"], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1e3, log: ctx.invocations });
  const listBefore = parseMcpList(listBeforeRun.stdout, listBeforeRun.stderr);
  const installRun = runCodebuddy({ bin: ctx.args.bin, args: ["plugin", "add", "-s", "user", "--yes", pkg.packageDir], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1e3, log: ctx.invocations });
  const listAfterRun = runCodebuddy({ bin: ctx.args.bin, args: ["mcp", "list"], cwd: i.workspace, iso: i, timeoutMs: ctx.args.timeoutSec * 1e3, log: ctx.invocations });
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
    foreignEntryByteIdentical: foreignBefore === foreignAfter
  };
  if (listBeforeRun.status === null || listAfterRun.status === null) {
    notEvaluated(ctx, "codebuddy-cli-missing", `\`mcp list\` could not be executed (${String(listBeforeRun.error ?? listAfterRun.error)})`);
    return arm("not-evaluated", "M6", name, question, "the CLI could not be executed", evidence);
  }
  if (quayBefore?.status !== "connected") {
    return arm("failed", "M6", name, question, `\`quay\` is not \u2713 Connected BEFORE the skill install (status=${String(quayBefore?.status ?? null)}; ${truncate(listBefore.raw, 300)})`, evidence);
  }
  if (quayAfter?.status !== "connected") {
    return arm("failed", "M6", name, question, `installing the skill package broke the \`quay\` MCP server (status ${String(quayBefore?.status)} -> ${String(quayAfter?.status)})`, evidence);
  }
  if (!evidence.foreignEntryByteIdentical) {
    return arm("failed", "M6", name, question, `the skill install rewrote the foreign MCP entry (${truncate(foreignBefore, 200)} -> ${truncate(foreignAfter, 200)})`, evidence);
  }
  return arm(
    "passed",
    "M6",
    name,
    question,
    `\`quay\` is \u2713 Connected before AND after the skill-package install; the \`${FOREIGN_SERVER_NAME}\` entry this tool did not create is byte-identical (config sha256 ${String(before.sha256).slice(0, 16)}\u2026 unchanged)`,
    evidence
  );
}
function sha256Text(raw) {
  return crypto2.createHash("sha256").update(raw).digest("hex");
}
async function probe(args) {
  const realHome = os2.homedir();
  const realConfig = userConfigPaths(realHome);
  const realPluginTree = path3.join(realConfig.configDir, "plugins");
  const beforeConfig = fingerprintPaths(realConfig.paths);
  const beforeTree = fingerprintTree(realPluginTree);
  const invocations = [];
  const report = {
    probe: "codebuddy-skill-delivery-probe",
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    command: { node: process.argv[0] ?? "node", script: "", args: [], line: "" },
    workspace: args.workspace,
    codebuddy: { found: false, version: null, path: null, bin: args.bin },
    portableSkills: readPortableSkills(path3.join(args.workspace, "plugin", "hosts.json")),
    isolated: {
      roots: [],
      keptAfterRun: args.keepIsolated,
      envOverrides: {
        HOME: "(per-arm isolated home)",
        CODEBUDDY_CONFIG_DIR: "(per-arm isolated config dir)",
        CODEBUDDY_BASE_URL: args.modelEndpoint ? "(loopback capture endpoint)" : "(unset \u2014 --no-model-endpoint)"
      }
    },
    arms: {},
    dimensions: {
      bodyHardCap: { state: "not-evaluated", reason: "not attempted", evidence: {} },
      descriptionCap: { state: "not-evaluated", reason: "not attempted", evidence: {} }
    },
    zeroSideEffects: { state: "not-evaluated", detail: "not attempted" },
    modelBoundary: { invocationCount: 0, modelCapableInvocations: 0, loopbackEndpoints: [], externalEndpointInvocations: [], rule: "" },
    invocations,
    observations: [],
    verdicts: {},
    verdict: "not-evaluated",
    notEvaluatedReasons: [],
    causes: [],
    measured: false
  };
  const ctx = { args, report, invocations, isos: [], endpoint: null, modelEndpoints: [] };
  try {
    const versionIso = iso(ctx, "version");
    const versionRun = runCodebuddy({ bin: args.bin, args: ["--version"], cwd: versionIso.workspace, iso: versionIso, timeoutMs: args.timeoutSec * 1e3, log: invocations });
    const version = parseVersion(versionRun.stdout || versionRun.stderr);
    report.codebuddy = { found: versionRun.status === 0 && version !== null, version, path: versionRun.status === null ? null : args.bin, bin: args.bin };
    if (!report.codebuddy.found) {
      notEvaluated(ctx, "codebuddy-cli-missing", `\`${args.bin} --version\` did not report a version (exit ${String(versionRun.status)}, error ${String(versionRun.error)}) \u2014 no arm can be evaluated without the CodeBuddy CLI`);
      for (const id of ARM_IDS) report.arms[id] = arm("not-evaluated", id, id, "", `the CodeBuddy CLI is absent (${String(versionRun.error ?? `exit ${String(versionRun.status)}`)})`);
      report.observations.push(`could not execute \`${args.bin} --version\`: ${String(versionRun.error ?? `exit ${String(versionRun.status)}`)}`);
      return finalise(report, ctx, { realConfig, realPluginTree, beforeConfig, beforeTree });
    }
    if (report.portableSkills.state !== "read") {
      notEvaluated(ctx, "portable-skills-unreadable", String(report.portableSkills.reason));
      for (const id of ARM_IDS) report.arms[id] = arm("not-evaluated", id, id, "", `the portable skill set is unreadable: ${String(report.portableSkills.reason)}`);
      return finalise(report, ctx, { realConfig, realPluginTree, beforeConfig, beforeTree });
    }
    if (args.modelEndpoint) {
      try {
        ctx.endpoint = await startCaptureModelServer({
          replies: [{ kind: "tool-call", toolName: "Skill", toolArgs: JSON.stringify({ skill: report.portableSkills.skills[0]?.name ?? "execute" }) }, { kind: "text", text: "probe complete" }]
        });
        report.observations.push(`loopback capture endpoint listening at ${ctx.endpoint.url} \u2014 every model-capable invocation is pointed at it, so no provider is contacted and the captured body is the client's own request`);
      } catch (err) {
        ctx.endpoint = null;
        notEvaluated(ctx, "model-endpoint-unavailable", `the loopback capture endpoint could not be started (${err.message})`);
      }
    } else {
      report.observations.push("--no-model-endpoint: M3/M4/M5 are not-evaluated (the client never issues a request, so there is nothing to read)");
    }
    report.arms.M1 = armM1(ctx);
    report.arms.M2 = armM2(ctx);
    const sessionPkgDir = (() => {
      const i = iso(ctx, "session");
      return { iso: i, pkg: buildRealPackage(i.root, report.portableSkills, args.workspace) };
    })();
    const session = await runCapturedSession(ctx, "m3-session", [sessionPkgDir.pkg.packageDir], {
      toolCallSkill: report.portableSkills.skills[0]?.name ?? null
    });
    report.arms.M3 = await armM3(ctx, session);
    const m4 = await armM4(ctx, session);
    report.arms.M4 = m4.arm;
    report.dimensions.bodyHardCap = m4.bodyHardCap;
    report.dimensions.descriptionCap = m4.descriptionCap;
    report.arms.M5 = await armM5(ctx, session);
    report.arms.M6 = armM6(ctx);
    for (const [id, a] of Object.entries(report.arms)) {
      if (a.state === "not-evaluated") report.notEvaluatedReasons.push(`${id} ${a.name}: ${a.detail}`);
    }
    report.observations.push(
      `M1 measured: \`plugin validate\` accepts a manifest whose \`skills\` entry names a directory that does not exist \u2014 validation is manifest-shape only, so M2 (install tree) and M3 (session) are the delivery readings`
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
        }
      }
    }
  }
}
function finalise(report, ctx, state) {
  const afterConfig = fingerprintPaths(state.realConfig.paths);
  const afterTree = fingerprintTree(state.realPluginTree);
  const fileDiffs = diffFingerprints(state.beforeConfig, afterConfig);
  const treeDiffs = diffTrees(state.beforeTree, afterTree);
  const differences = [...fileDiffs, ...treeDiffs];
  report.zeroSideEffects = differences.length === 0 ? {
    state: "passed",
    detail: `${state.realConfig.paths.length} real config file(s) under ${state.realConfig.configDir} and the whole ${state.realPluginTree} tree (${state.beforeTree.entryCount} entries) are byte-identical before/after (sha256 + size + mtime)`,
    evidence: { configPaths: state.realConfig.paths, pluginTree: state.realPluginTree, pluginTreeEntries: state.beforeTree.entryCount, isolatedRoots: ctx.isos.map((i) => i.root) }
  } : {
    state: "failed",
    detail: `the real user config changed during the run: ${differences.slice(0, 8).join("; ")}`,
    evidence: { differences }
  };
  if (ctx.isos.length === 0) {
    report.zeroSideEffects = { state: "not-evaluated", detail: "no isolated root was created, so nothing proves the measurement ran away from the real config" };
  }
  const modelCapable = report.invocations.filter((r) => r.modelCapable);
  const external = modelCapable.filter((r) => {
    const url = r.modelBaseUrl ?? "";
    return !/^http:\/\/127\.0\.0\.1:\d+$/.test(url);
  });
  report.modelBoundary = {
    invocationCount: report.invocations.length,
    modelCapableInvocations: modelCapable.length,
    loopbackEndpoints: [...new Set(ctx.modelEndpoints)],
    externalEndpointInvocations: external.map((r) => r.argv),
    rule: "every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to a per-arm isolated root; every model-capable argv (`-p`) was pointed at the probe-owned LOOPBACK capture endpoint (127.0.0.1, ephemeral port) with a loopback-only api-key marker, so no provider was contacted"
  };
  const states = ARM_IDS.map((id) => report.arms[id]?.state ?? "not-evaluated");
  report.verdicts = Object.fromEntries(ARM_IDS.map((id) => [id, report.arms[id]?.state ?? "not-evaluated"]));
  report.verdict = verdictFrom([...states, report.zeroSideEffects.state]);
  report.measured = report.invocations.length > 0 && states.every((s) => s === "passed") && report.zeroSideEffects.state !== "not-evaluated";
  for (const [id, a] of Object.entries(report.arms)) {
    if (a.state === "not-evaluated" && !report.notEvaluatedReasons.some((r) => r.startsWith(`${id} `))) report.notEvaluatedReasons.push(`${id} ${a.name}: ${a.detail}`);
  }
  if (report.zeroSideEffects.state === "not-evaluated") report.notEvaluatedReasons.push(`zeroSideEffects: ${report.zeroSideEffects.detail}`);
  if (report.verdict === "not-evaluated" && report.notEvaluatedReasons.length === 0) report.notEvaluatedReasons.push("one or more arms could not be evaluated");
  if (report.causes.length === 0 && report.verdict === "not-evaluated") report.causes.push({ cause: "arm-not-evaluated", detail: report.notEvaluatedReasons.join(" | ") });
  return report;
}
function buildEvidence(report) {
  const notEvaluated2 = Object.entries(report.arms).filter(([, a]) => a.state === "not-evaluated").map(([id, a]) => ({ arm: id, name: a.name, reason: a.detail }));
  for (const [name, dim] of Object.entries(report.dimensions)) {
    if (dim.state === "not-evaluated") notEvaluated2.push({ arm: "dimension", name, reason: dim.reason });
  }
  if (report.zeroSideEffects.state === "not-evaluated") notEvaluated2.push({ arm: "zeroSideEffects", name: "zeroSideEffects", reason: report.zeroSideEffects.detail });
  const ok = report.measured && report.verdict === "passed";
  return {
    probe: "codebuddy-skill-delivery-probe",
    generatedAt: report.generatedAt,
    purpose: "Phase 1 gate for granting CodeBuddy the execution-surface skill set (task gap-codebuddy-skill-delivery-measurement, human ruling 2026-12-15). Written by the probe itself from real spawned-CLI readings in per-arm isolated HOME/CODEBUDDY_CONFIG_DIR roots, with every model-capable invocation pointed at a loopback capture endpoint; nothing here is hand-edited and no host declaration was edited. Absolute paths are the ones of the run that produced this record (a task worktree) and are kept as evidence of THAT run \u2014 they are not installation instructions.",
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
    notEvaluated: notEvaluated2,
    causes: report.causes,
    verdict: report.verdict,
    measured: report.measured,
    assertMeasured: {
      ok,
      reason: ok ? "all six arms took complete passing measurements and the real user config was byte-identical before/after" : `not a complete passing measurement: ${Object.entries(report.verdicts).map(([id, v]) => `${id}=${v}`).join(" ")} zeroSideEffects=${report.zeroSideEffects.state}`
    }
  };
}
function printHuman(r) {
  const out = (s) => process.stdout.write(`${s}
`);
  out(`=== ${PROBE} (codebuddy ${r.codebuddy.version ?? "not found"}) ===`);
  out(`workspace: ${r.workspace}`);
  out(`portable skills: ${r.portableSkills.state} (${r.portableSkills.skills.length}) ${r.portableSkills.skills.map((s) => s.name).join(", ")}`);
  for (const id of ARM_IDS) {
    const a = r.arms[id];
    if (!a) continue;
    out(`${a.state === "passed" ? "PASS" : a.state === "failed" ? "FAIL" : "SKIP"} ${id} ${a.name}: ${a.detail}`);
  }
  for (const [name, d] of Object.entries(r.dimensions)) out(`DIM ${name}: ${d.state} \u2014 ${d.reason}`);
  out(`zero side effects: ${r.zeroSideEffects.state} \u2014 ${r.zeroSideEffects.detail}`);
  out(`invocations: ${r.modelBoundary.invocationCount} (model-capable: ${r.modelBoundary.modelCapableInvocations}, external endpoints: ${r.modelBoundary.externalEndpointInvocations.length})`);
  for (const o of r.observations) out(`note: ${o}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  for (const c of r.causes) out(`CAUSE=${c.cause} \u2014 ${c.detail}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} (measured=${r.measured}) ===`);
}
async function main() {
  const argv = process.argv.slice(2);
  let args;
  try {
    args = parseArgs2(argv);
  } catch (err) {
    if (err instanceof ParseExit) return err.code;
    throw err;
  }
  const script = path3.relative(process.cwd(), process.argv[1] ?? "codebuddy-skill-delivery-probe.ts");
  const report = await probe(args);
  report.command = {
    node: process.argv[0] ?? "node",
    script,
    args: argv,
    line: `${process.execPath} --experimental-strip-types ${script} ${argv.join(" ")}`.trim()
  };
  let evidenceWrite = null;
  if (args.evidence) {
    const evidence = buildEvidence(report);
    try {
      fs2.mkdirSync(path3.dirname(args.evidence), { recursive: true });
      const tmp = `${args.evidence}.tmp-${process.pid}`;
      fs2.writeFileSync(tmp, `${JSON.stringify(evidence, null, 2)}
`);
      fs2.renameSync(tmp, args.evidence);
      evidenceWrite = { path: args.evidence, ok: true, error: null };
    } catch (err) {
      evidenceWrite = { path: args.evidence, ok: false, error: String(err.message) };
      process.stderr.write(`${PROBE}: could not write evidence to ${args.evidence}: ${evidenceWrite.error}
`);
    }
    report.observations.push(`evidence written to ${args.evidence}`);
  }
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
  else printHuman(report);
  for (const cause of report.causes) process.stderr.write(`CAUSE=${cause.cause} \u2014 ${cause.detail}
`);
  const defaultExit = report.verdict === "passed" ? 0 : report.verdict === "failed" ? 1 : 3;
  if (args.assertMeasured && !(report.measured && report.verdict === "passed")) {
    return report.verdict === "failed" ? 1 : 3;
  }
  if (evidenceWrite && !evidenceWrite.ok) return 1;
  return defaultExit;
}
if (isDirectEntrySafe(PROBE)) {
  main().then((code) => {
    process.exitCode = code;
  }).catch((err) => {
    process.stderr.write(`${PROBE}: unexpected failure: ${err?.stack ?? String(err)}
`);
    process.exitCode = 1;
  });
}
export {
  ARM_IDS,
  buildEvidence,
  main,
  parseArgs2 as parseArgs,
  probe,
  usageText
};
