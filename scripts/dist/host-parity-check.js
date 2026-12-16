#!/usr/bin/env node --experimental-strip-types
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/host-parity-check.ts
import fs5 from "node:fs";
import path5 from "node:path";
import { spawnSync as spawnSync2 } from "node:child_process";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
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

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/source-text-lib.ts
function lineOf(src, idx) {
  let line = 1;
  for (let i = 0; i < idx && i < src.length; i++) if (src[i] === "\n") line++;
  return line;
}
function colOf(src, idx) {
  return idx - src.lastIndexOf("\n", idx);
}

// packages/quay/src/kernel/regex-escape.ts
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/checker-lib.ts
var REGEX_PRECURSOR_KEYWORDS = /* @__PURE__ */ new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "do",
  "else",
  "yield",
  "await"
]);
function isRegexStart(prevCode, src, i) {
  if (prevCode === "") return true;
  if (/\s/.test(prevCode)) return true;
  if ((prevCode === "+" || prevCode === "-") && src[i - 2] === prevCode) return false;
  if (/[A-Za-z0-9_$]/.test(prevCode)) {
    const m = src.slice(0, i).match(/([A-Za-z_$][A-Za-z0-9_$]*)\s*$/);
    return m ? REGEX_PRECURSOR_KEYWORDS.has(m[1]) : false;
  }
  if (prevCode === ")" || prevCode === "]" || prevCode === '"' || prevCode === "'" || prevCode === "`") return false;
  return true;
}
function buildNonCodeMask(src) {
  const mask = new Uint8Array(src.length);
  let i = 0;
  const n = src.length;
  let prevCode = "";
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      mask[i] = 1;
      mask[i + 1] = 1;
      i += 2;
      while (i < n && src[i] !== "\n") {
        mask[i] = 1;
        i++;
      }
      continue;
    }
    if (c === "/" && d === "*") {
      mask[i] = 1;
      mask[i + 1] = 1;
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        mask[i] = 1;
        i++;
      }
      if (i < n) {
        mask[i] = 1;
        mask[i + 1] = 1;
        i += 2;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      mask[i] = 1;
      i++;
      while (i < n) {
        mask[i] = 1;
        if (src[i] === "\\") {
          if (i + 1 < n) {
            mask[i + 1] = 1;
            i += 2;
          } else {
            i++;
          }
          continue;
        }
        if (src[i] === q) {
          i++;
          break;
        }
        i++;
      }
      prevCode = q;
      continue;
    }
    if (c === "/" && isRegexStart(prevCode, src, i)) {
      mask[i] = 1;
      i++;
      let inClass = false;
      while (i < n) {
        mask[i] = 1;
        const cc = src[i];
        if (cc === "\\") {
          if (i + 1 < n) {
            mask[i + 1] = 1;
            i += 2;
          } else {
            i++;
          }
          continue;
        }
        if (cc === "[") inClass = true;
        else if (cc === "]") inClass = false;
        else if (cc === "/" && !inClass) {
          i++;
          break;
        } else if (cc === "\n") {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    prevCode = c;
    i++;
  }
  return mask;
}
function matchAtCommandPosition(text, re, opts = {}) {
  const mask = opts.maskNonCode ? buildNonCodeMask(text) : null;
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  const global = new RegExp(re.source, flags);
  const hits = [];
  let m;
  while ((m = global.exec(text)) !== null) {
    const start = m.index;
    const atCode = mask === null || mask[start] === 0;
    if (atCode) hits.push({ line: lineOf(text, start), col: colOf(text, start), match: m[0] });
    if (m[0].length === 0) global.lastIndex++;
  }
  return hits;
}
function hostNameBranchLines(src, hostNames) {
  const alt = hostNames.map((n) => escapeRegExp(n)).join("|");
  const arms = [
    // (a) identifier / property / type in code position
    new RegExp(`\\b(?:${alt})\\b`, "i"),
    // (b) comparison against the host name as a string literal
    new RegExp(`(?:===|!==|==|!=)\\s*(["'\`])(?:${alt})\\1`, "i"),
    // (c) host-keyed lookup: obj["agy"]
    new RegExp(`\\[\\s*(["'\`])(?:${alt})\\1\\s*\\]`, "i"),
    // (d) import of a host module: from "./agy-x.ts" / import("./agy-x.ts")
    new RegExp(`\\b(?:from|import)\\b[^\\n]*?(["'\`])[^"'\`\\n]*\\b(?:${alt})\\b`, "i")
  ];
  const lines = /* @__PURE__ */ new Set();
  for (const re of arms) {
    for (const hit of matchAtCommandPosition(src, re, { maskNonCode: true })) lines.add(hit.line);
  }
  return [...lines].sort((a, b) => a - b);
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codex-plugin-package.ts
import fs4 from "node:fs";
import os from "node:os";
import path4 from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/fs-walk.ts
import fs2 from "node:fs";
import path2 from "node:path";
function visibleDirPrefixes(paths) {
  const dirs = /* @__PURE__ */ new Set();
  for (const p of paths) {
    let i = p.lastIndexOf("/");
    while (i > 0) {
      const d = p.slice(0, i);
      if (dirs.has(d)) break;
      dirs.add(d);
      i = d.lastIndexOf("/");
    }
  }
  return dirs;
}
function walkFiles(root, opts = {}) {
  const prune = opts.prune;
  const include = opts.include;
  const entryKind = opts.entryKind ?? "dirent";
  const maxDepth = opts.maxDepth ?? Number.POSITIVE_INFINITY;
  const absolute = opts.absolute ?? false;
  const wantSort = opts.sort ?? true;
  const visible = opts.visible ?? null;
  const visibleDirs = visible ? visibleDirPrefixes(visible.paths) : null;
  const out = [];
  if (!fs2.existsSync(root)) return out;
  const isVisible = (abs, isDir) => {
    if (!visible || !visibleDirs) return true;
    const rel2 = path2.relative(visible.root, abs).split(path2.sep).join("/");
    return isDir ? visibleDirs.has(rel2) : visible.paths.has(rel2);
  };
  const record = (abs) => {
    out.push(absolute ? abs : path2.relative(root, abs).split(path2.sep).join("/"));
  };
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs2.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      let isDir;
      if (entryKind === "dirent") {
        isDir = e.isDirectory();
      } else {
        try {
          isDir = fs2.statSync(path2.join(dir, e.name)).isDirectory();
        } catch {
          continue;
        }
      }
      if (prune && prune(e.name, isDir)) continue;
      const abs = path2.join(dir, e.name);
      if (!isVisible(abs, isDir)) continue;
      if (isDir) {
        if (depth < maxDepth) walk(abs, depth + 1);
        continue;
      }
      const ext = path2.extname(e.name);
      if (!include || include(e.name, ext, entryKind === "dirent" ? e : null)) record(abs);
    }
  };
  walk(root, 1);
  return wantSort ? out.sort() : out;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/repo-root.ts
import fs3 from "node:fs";
import path3 from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
var MAX_DEPTH = 16;
function isProviderRootShape(dir) {
  if (fs3.existsSync(path3.join(dir, ".quay", "config.yml"))) return true;
  return fs3.existsSync(path3.join(dir, "package.json")) && fs3.existsSync(path3.join(dir, "plugin")) && fs3.existsSync(path3.join(dir, "scripts", "test.sh"));
}
function repoRoot(startDir = path3.dirname(fileURLToPath(import.meta.url)), opts = {}) {
  let dir = path3.resolve(startDir);
  for (let i = 0; i < MAX_DEPTH; i++) {
    if (opts.strict) {
      if (isProviderRootShape(dir)) return dir;
    } else {
      const hasPkg = fs3.existsSync(path3.join(dir, "package.json"));
      if (hasPkg && fs3.existsSync(path3.join(dir, "plugin")) && fs3.existsSync(path3.join(dir, "scripts", "test.sh"))) {
        return dir;
      }
      if (hasPkg && fs3.existsSync(path3.join(dir, ".quay", "config.yml"))) {
        return dir;
      }
      if (fs3.existsSync(path3.join(dir, ".git"))) {
        return dir;
      }
    }
    const parent = path3.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (opts.strict) return "";
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      timeout: 5e3,
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return process.cwd();
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codex-plugin-package.ts
var SCRIPT_DIR = path4.dirname(fileURLToPath2(import.meta.url));
var DEFAULT_MARKETPLACE = "quay-local";
var STABLE_DIST_PREFIX = "~/.local/share/quay/";
var SKILLS_HEADING = "### Available skills";
function loadClosurePatterns(raw, configPath) {
  const block = raw?.skillRuntimeClosure;
  if (!block || typeof block !== "object" || Array.isArray(block)) {
    throw new NotEvaluated(
      "hosts-json-no-runtime-closure",
      `${configPath}: skillRuntimeClosure must be an object (publishedCode/publishedData/prePublish) \u2014 without it the package's runtime closure cannot be derived`
    );
  }
  const compile = (key) => {
    const value = block[key];
    if (typeof value !== "string" || value.trim() === "") {
      throw new NotEvaluated("hosts-json-no-runtime-closure", `${configPath}: skillRuntimeClosure.${key} must be a non-empty pattern string`);
    }
    try {
      return new RegExp(value, "g");
    } catch (err) {
      throw new NotEvaluated("hosts-json-bad-runtime-closure", `${configPath}: skillRuntimeClosure.${key} is not a valid RegExp: ${err.message}`);
    }
  };
  return { publishedCode: compile("publishedCode"), publishedData: compile("publishedData"), prePublish: compile("prePublish") };
}
var SKILL_TEXT_RE = /\.(md|markdown|txt|sh|bash|js|mjs|cjs|ts|json|ya?ml)$/;
var stripPublishedAnchor = (ref) => ref.replace(/^\$\{(?:CLAUDE_)?PLUGIN_ROOT\}\//, "");
var stripSourceAnchor = (ref) => ref.replace(/^(?:\$\{(?:CLAUDE_)?PLUGIN_ROOT\}\/|plugin\/)/, "");
function deriveSkillRuntimeClosure(skillRoots, patterns) {
  const required = /* @__PURE__ */ new Set();
  const prePublish = /* @__PURE__ */ new Set();
  const carriers = /* @__PURE__ */ new Set();
  let references = 0;
  let skills = 0;
  for (const root of skillRoots) {
    try {
      if (!fs4.statSync(root).isDirectory()) continue;
    } catch {
      continue;
    }
    skills++;
    for (const file of walkFiles(root, { absolute: true, entryKind: "stat", sort: false })) {
      if (!SKILL_TEXT_RE.test(file)) continue;
      let text;
      try {
        text = fs4.readFileSync(file, "utf8");
      } catch {
        continue;
      }
      let carried = false;
      for (const pattern of [patterns.publishedCode, patterns.publishedData]) {
        for (const m of text.matchAll(pattern)) {
          required.add(stripPublishedAnchor(m[0]));
          references++;
          carried = true;
        }
      }
      for (const m of text.matchAll(patterns.prePublish)) {
        prePublish.add(stripSourceAnchor(m[0]));
        references++;
        carried = true;
      }
      if (carried) carriers.add(file);
    }
  }
  return {
    required: [...required].sort(),
    prePublish: [...prePublish].sort(),
    skills,
    carriers: [...carriers].sort(),
    references
  };
}
function missingRuntimeFiles(rootDir, closure) {
  const missing = [];
  for (const rel2 of closure.required) {
    try {
      fs4.accessSync(path4.join(rootDir, rel2));
    } catch {
      missing.push(rel2);
    }
  }
  return missing;
}
var NotEvaluated = class extends Error {
  cause;
  constructor(cause, message) {
    super(message);
    this.cause = cause;
  }
};
function loadSkillsConfig(configPath) {
  let raw;
  try {
    raw = fs4.readFileSync(configPath, "utf8");
  } catch (err) {
    throw new NotEvaluated("hosts-json-unreadable", `${configPath} unreadable: ${err.message}`);
  }
  let parsed2;
  try {
    parsed2 = JSON.parse(raw);
  } catch (err) {
    throw new NotEvaluated("hosts-json-unparsable", `${configPath} is not JSON: ${err.message}`);
  }
  if (!Array.isArray(parsed2.portableSkills) || parsed2.portableSkills.length === 0) {
    throw new NotEvaluated("hosts-json-no-portable-skills", `${configPath}: portableSkills must be a non-empty array (it IS the Codex include set)`);
  }
  const include = parsed2.portableSkills.map((entry, i) => {
    if (!entry || typeof entry.name !== "string" || entry.name.trim() === "") {
      throw new NotEvaluated("hosts-json-bad-portable-skill", `${configPath}: portableSkills[${i}] has no string name`);
    }
    if (entry.packageName !== void 0 && (typeof entry.packageName !== "string" || entry.packageName.trim() === "")) {
      throw new NotEvaluated("hosts-json-bad-portable-skill", `${configPath}: portableSkills[${i}] (${entry.name}) has a non-string packageName`);
    }
    return { name: entry.packageName || entry.name, source: entry.name };
  });
  const names = include.map((e) => e.name);
  const sources = include.map((e) => e.source);
  const dupe = names.find((n, i) => names.indexOf(n) !== i) || sources.find((s, i) => sources.indexOf(s) !== i);
  if (dupe) throw new NotEvaluated("hosts-json-duplicate-portable-skill", `${configPath}: ${dupe} is declared twice (package name or source directory)`);
  if (parsed2.hostOnlySkills === null || typeof parsed2.hostOnlySkills !== "object" || Array.isArray(parsed2.hostOnlySkills)) {
    throw new NotEvaluated("hosts-json-no-host-only-skills", `${configPath}: hostOnlySkills must be an object (it is what carries the exclusion reasons)`);
  }
  const exclude = Object.entries(parsed2.hostOnlySkills).map(([name, reason]) => {
    if (typeof reason !== "string" || reason.trim().length < 20) {
      throw new NotEvaluated(
        "hosts-json-host-only-without-reason",
        `${configPath}: hostOnlySkills.${name} carries no substantive reason \u2014 an exclusion without one is indistinguishable from an oversight`
      );
    }
    return { name, reason };
  });
  for (const ex of exclude) {
    if (names.includes(ex.name) || sources.includes(ex.name)) {
      throw new NotEvaluated(
        "hosts-json-contradiction",
        `${configPath}: ${ex.name} is BOTH included and excluded (reason on file: ${ex.reason})`
      );
    }
  }
  const rootSkills = parsed2.hosts?.codex?.skills?.packageRoot;
  if (typeof rootSkills !== "string" || rootSkills.trim() === "") {
    throw new NotEvaluated("hosts-json-no-codex-package-root", `${configPath}: hosts.codex.skills.packageRoot must be a non-empty string`);
  }
  const codexMcpSource = parsed2.hosts?.codex?.mcp?.packageMcp;
  if (typeof codexMcpSource !== "string" || codexMcpSource.trim() === "") {
    throw new NotEvaluated("hosts-json-no-codex-mcp-source", `${configPath}: hosts.codex.mcp.packageMcp must be a non-empty string`);
  }
  const closure = loadClosurePatterns(parsed2, configPath);
  return { packageRootSkills: rootSkills, codexMcpSource, include, exclude, closure, configPath };
}
function resolveConfigPath(explicit, artifactRoot, repoRootDir) {
  if (explicit) return path4.resolve(explicit);
  const candidates = [];
  if (artifactRoot) candidates.push(path4.join(artifactRoot, "hosts.json"));
  if (repoRootDir) candidates.push(path4.join(repoRootDir, "plugin", "hosts.json"));
  candidates.push(path4.join(SCRIPT_DIR, "..", "hosts.json"));
  for (const c of candidates) {
    try {
      if (fs4.statSync(c).isFile()) return c;
    } catch {
    }
  }
  throw new NotEvaluated(
    "hosts-json-missing",
    `no plugin/hosts.json found (looked at: ${candidates.join(", ")})`
  );
}
function readJsonFile(file, cause) {
  let raw;
  try {
    raw = fs4.readFileSync(file, "utf8");
  } catch (err) {
    throw new NotEvaluated(cause, `${file} unreadable: ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new NotEvaluated(cause, `${file} is not JSON: ${err.message}`);
  }
}
function validateCodexMcp(mcp, where) {
  const failures = [];
  const server = mcp?.mcpServers?.quay;
  if (!server) return [`${where}: no mcpServers.quay declaration`];
  if (server.command !== "node") failures.push(`${where}: mcpServers.quay.command must be node, got ${JSON.stringify(server.command)}`);
  const arg0 = Array.isArray(server.args) ? server.args[0] : void 0;
  if (typeof arg0 !== "string" || !arg0.startsWith(STABLE_DIST_PREFIX)) {
    failures.push(
      `${where}: mcpServers.quay.args[0] must be the stable path ${STABLE_DIST_PREFIX}<dist>, got ${JSON.stringify(server.args)}`
    );
  }
  if (!Array.isArray(server.args) || !server.args.includes("mcp")) {
    failures.push(`${where}: mcpServers.quay.args must include mcp`);
  }
  if (server.cwd !== void 0) {
    failures.push(`${where}: mcpServers.quay.cwd must be ABSENT (codex must spawn with the session cwd)`);
  }
  return failures;
}
function readSkillFrontmatter(skillFile) {
  const text = fs4.readFileSync(skillFile, "utf8");
  const nameMatch = text.match(/^name:\s*(\S+)\s*$/m);
  return { name: nameMatch ? nameMatch[1] : void 0, hasDescription: /^description:\s*\S/m.test(text) };
}
function buildPackage(opts) {
  const artifactRoot = path4.resolve(opts.artifactRoot);
  const outDir = path4.resolve(opts.outDir);
  const config = opts.config;
  const rel2 = path4.relative(artifactRoot, outDir);
  if (rel2 === "" || !rel2.startsWith("..") && !path4.isAbsolute(rel2)) {
    throw new Error(`--out must NOT be inside --artifact (${outDir} is under ${artifactRoot}); the artifact is an input`);
  }
  const mcp = readJsonFile(opts.codexMcpPath, "codex-mcp-source-unreadable");
  const mcpFailures = validateCodexMcp(mcp, opts.codexMcpPath);
  if (mcpFailures.length > 0) throw new Error(`codex .mcp.json source is not codex-form:
  - ${mcpFailures.join("\n  - ")}`);
  const artifactManifestPath = path4.join(artifactRoot, ".codex-plugin", "plugin.json");
  const manifest = readJsonFile(artifactManifestPath, "artifact-codex-manifest-unreadable");
  const expectedSkillsRef = `./${config.packageRootSkills}/`;
  if (manifest.skills !== expectedSkillsRef) {
    throw new Error(
      `${artifactManifestPath}: "skills" must be ${JSON.stringify(expectedSkillsRef)} (codex resolves it against the PACKAGE ROOT), got ${JSON.stringify(manifest.skills)}`
    );
  }
  if (manifest.mcpServers !== "./.mcp.json") {
    throw new Error(
      `${artifactManifestPath}: "mcpServers" must be "./.mcp.json" (the codex-form template at the package root), got ${JSON.stringify(manifest.mcpServers)}`
    );
  }
  fs4.rmSync(outDir, { recursive: true, force: true });
  fs4.mkdirSync(path4.join(outDir, config.packageRootSkills), { recursive: true });
  fs4.mkdirSync(path4.join(outDir, ".codex-plugin"), { recursive: true });
  const skills = [];
  for (const entry of config.include) {
    const srcDir = path4.join(artifactRoot, "skills", entry.source);
    const srcSkill = path4.join(srcDir, "SKILL.md");
    if (!fs4.existsSync(srcSkill)) {
      throw new Error(
        `include ${entry.name}: ${srcSkill} is absent from the artifact \u2014 the declared Codex skill set and the artifact disagree (refusing to ship a package missing ${entry.name})`
      );
    }
    const fm = readSkillFrontmatter(srcSkill);
    if (!fm.name) throw new Error(`include ${entry.name}: ${srcSkill} has no frontmatter "name:" (codex drops such a skill)`);
    if (!fm.hasDescription) {
      throw new Error(
        `include ${entry.name}: ${srcSkill} has no frontmatter "description:" \u2014 codex omits description-less skills from its prompt (measured 2026-12-03), so it would be an invisible include`
      );
    }
    const destDir = path4.join(outDir, config.packageRootSkills, entry.name);
    fs4.cpSync(srcDir, destDir, { recursive: true });
    const destSkill = path4.join(destDir, "SKILL.md");
    if (entry.name !== entry.source) {
      const text = fs4.readFileSync(destSkill, "utf8");
      const rewritten = text.replace(/^name:\s*\S+\s*$/m, `name: ${entry.name}`);
      if (rewritten === text) {
        throw new Error(`include ${entry.name}: could not rewrite the frontmatter "name:" line in ${destSkill}`);
      }
      fs4.writeFileSync(destSkill, rewritten, "utf8");
    }
    skills.push(entry.name);
  }
  const closure = deriveSkillRuntimeClosure(
    config.include.map((e) => path4.join(outDir, config.packageRootSkills, e.name)),
    config.closure
  );
  if (closure.references === 0) {
    throw new Error(
      `no runtime references were derived from the ${skills.length} portable skill(s) in ${artifactRoot}/skills \u2014 an empty closure cannot judge this package (\u786C\u89C4\u5219 3b). The artifact's skills must be the POST-PUBLISH (rewritten) bodies; a pre-rewrite artifact carries only .ts references.`
    );
  }
  if (closure.prePublish.length > 0) {
    throw new Error(
      `the artifact's portable skills still carry PRE-PUBLISH .ts reference(s) \u2014 this artifact was not rewritten by build-plugin-dist (refusing to ship a package that references raw TypeScript it cannot carry):
  - ${closure.prePublish.join("\n  - ")}`
    );
  }
  for (const rel3 of closure.required) {
    const src = path4.join(artifactRoot, rel3);
    let stat = null;
    try {
      stat = fs4.statSync(src);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile()) {
      throw new Error(
        `the artifact is missing the skill runtime file '${rel3}' referenced by the portable skills (looked at ${src}) \u2014 refusing to ship a package whose skill bodies point at a file it does not carry`
      );
    }
    const dest = path4.join(outDir, rel3);
    fs4.mkdirSync(path4.dirname(dest), { recursive: true });
    fs4.copyFileSync(src, dest);
  }
  const excludedAbsent = [];
  for (const ex of config.exclude) {
    const landed = path4.join(outDir, config.packageRootSkills, ex.name);
    if (fs4.existsSync(landed)) {
      throw new Error(
        `excluded skill ${ex.name} landed in the package anyway (source ${path4.join(artifactRoot, "skills", ex.name)}) \u2014 it is declared excluded because: ${ex.reason}`
      );
    }
    excludedAbsent.push(ex.name);
  }
  if (fs4.existsSync(path4.join(outDir, ".codex-plugin", "skills"))) {
    throw new Error(`refusing to write ${outDir}/.codex-plugin/skills \u2014 codex does not read that directory (skills belong in the package root)`);
  }
  fs4.writeFileSync(path4.join(outDir, ".codex-plugin", "plugin.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  const mcpBody = JSON.stringify(mcp, null, 2) + "\n";
  fs4.writeFileSync(path4.join(outDir, ".mcp.json"), mcpBody, "utf8");
  fs4.writeFileSync(path4.join(outDir, ".codex-plugin", ".mcp.json"), mcpBody, "utf8");
  const version = manifest.version;
  if (typeof version !== "string" || version.trim() === "") {
    throw new Error(`${artifactManifestPath}: no "version" \u2014 the install closure compares it against codex plugin list`);
  }
  return { packageDir: outDir, version, skills, excludedAbsent, runtimeClosure: closure.required, configPath: config.configPath };
}
function verifyPackage(packageDir, config) {
  const failures = [];
  const manifestPath = path4.join(packageDir, ".codex-plugin", "plugin.json");
  let manifest;
  try {
    manifest = readJsonFile(manifestPath, "package-manifest-unreadable");
  } catch (err) {
    return [`${manifestPath} unreadable: ${err.message}`];
  }
  const skillsDir = path4.join(packageDir, config.packageRootSkills);
  if (!fs4.existsSync(skillsDir)) {
    failures.push(`${skillsDir} missing \u2014 the package carries no skills at its root`);
  } else {
    const present = fs4.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    const expected = config.include.map((e) => e.name).sort();
    const missing = expected.filter((n) => !present.includes(n));
    const extra = present.filter((n) => !expected.includes(n));
    if (missing.length > 0) failures.push(`package root skills/ is MISSING: ${missing.join(", ")}`);
    if (extra.length > 0) failures.push(`package root skills/ carries UNDECLARED: ${extra.join(", ")}`);
    for (const ex of config.exclude) {
      if (present.includes(ex.name)) failures.push(`excluded skill ${ex.name} is present (reason it is excluded: ${ex.reason})`);
    }
    for (const name of config.include.map((e) => e.name)) {
      if (!present.includes(name)) continue;
      const fm = readSkillFrontmatter(path4.join(skillsDir, name, "SKILL.md"));
      if (fm.name !== name) failures.push(`${name}/SKILL.md frontmatter name is ${JSON.stringify(fm.name)}, expected ${JSON.stringify(name)}`);
      if (!fm.hasDescription) failures.push(`${name}/SKILL.md has no description: (codex hides such a skill)`);
    }
  }
  if (fs4.existsSync(skillsDir)) {
    const closure = deriveSkillRuntimeClosure(
      config.include.map((e) => path4.join(skillsDir, e.name)),
      config.closure
    );
    if (closure.prePublish.length > 0) {
      failures.push(
        `the package's skill bodies carry PRE-PUBLISH .ts reference(s) it cannot resolve (the package ships no raw TypeScript): ${closure.prePublish.join(", ")}`
      );
    }
    for (const rel2 of missingRuntimeFiles(packageDir, closure)) {
      failures.push(`skill runtime file '${rel2}' is referenced by the package's portable skills but is absent from ${packageDir}`);
    }
  }
  if (manifest.skills !== `./${config.packageRootSkills}/`) {
    failures.push(`.codex-plugin/plugin.json "skills" is ${JSON.stringify(manifest.skills)}, expected ${JSON.stringify(`./${config.packageRootSkills}/`)}`);
  }
  if (manifest.mcpServers !== "./.mcp.json") {
    failures.push(`.codex-plugin/plugin.json "mcpServers" is ${JSON.stringify(manifest.mcpServers)}, expected "./.mcp.json"`);
  }
  for (const rel2 of [".mcp.json", path4.join(".codex-plugin", ".mcp.json")]) {
    const p = path4.join(packageDir, rel2);
    if (!fs4.existsSync(p)) {
      failures.push(`${p} missing (a codex-form .mcp.json must be present at the package root AND its source location)`);
      continue;
    }
    try {
      failures.push(...validateCodexMcp(readJsonFile(p, "package-mcp-unreadable"), p));
    } catch (err) {
      failures.push(`${p}: ${err.message}`);
    }
  }
  if (fs4.existsSync(path4.join(packageDir, ".codex-plugin", "skills"))) {
    failures.push(`${packageDir}/.codex-plugin/skills exists \u2014 codex does not read it; skills must live in the package root (the dead-surface regression)`);
  }
  return failures;
}
function runCodex(args, opts) {
  const res = spawnSync("codex", args, {
    cwd: opts.cwd,
    encoding: "utf8",
    env: { ...process.env, CODEX_HOME: opts.codexHome },
    maxBuffer: 64 * 1024 * 1024,
    timeout: 18e4
  });
  return { status: res.status ?? 1, stdout: res.stdout || "", stderr: res.stderr || "" };
}
function requireCodex(cwd) {
  const probe = spawnSync("codex", ["--version"], { cwd, encoding: "utf8", timeout: 6e4 });
  if (probe.status !== 0) {
    throw new NotEvaluated(
      "codex-cli-unavailable",
      `the codex CLI is not runnable (${(probe.stderr || probe.error?.message || "no output").trim()}) \u2014 the install closure cannot be judged without it`
    );
  }
}
function extractRenderedQuaySkills(promptInputJson) {
  const texts = [];
  const walk = (v) => {
    if (typeof v === "string") texts.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(promptInputJson);
  const blocks = texts.filter((t) => t.includes(SKILLS_HEADING));
  if (blocks.length === 0) {
    throw new NotEvaluated(
      "codex-prompt-input-no-skills-block",
      `codex debug prompt-input rendered no "${SKILLS_HEADING}" block \u2014 the reading cannot be taken (never read as "no skills")`
    );
  }
  const names = /* @__PURE__ */ new Set();
  for (const text of blocks) {
    const section = text.slice(text.indexOf(SKILLS_HEADING));
    for (const line of section.split("\n")) {
      const m = line.match(/^- ([A-Za-z0-9_.:@/-]+): /);
      if (!m) continue;
      if (m[1].startsWith("quay:")) names.add(m[1].slice("quay:".length));
    }
  }
  return [...names].sort();
}
function installPackage(opts) {
  const packageDir = path4.resolve(opts.packageDir);
  const homeDir = path4.resolve(opts.homeDir || os.homedir());
  const codexHome = path4.resolve(
    opts.codexHome || (opts.homeDir ? path4.join(homeDir, ".codex") : process.env.CODEX_HOME || path4.join(homeDir, ".codex"))
  );
  const distRoot = path4.resolve(opts.distRoot);
  const marketplace = opts.marketplace || DEFAULT_MARKETPLACE;
  const config = opts.config;
  const failures = [];
  const structural = verifyPackage(packageDir, config);
  if (structural.length > 0) {
    return {
      readings: {
        packageDir,
        codexHome,
        marketplace,
        installRoot: "",
        version: "",
        pluginListVersion: "",
        cacheSkills: [],
        renderedSkills: [],
        mcpNames: [],
        claudeCache: null,
        parity: "claude-cache-absent"
      },
      failures: structural.map((f) => `package-invalid: ${f}`)
    };
  }
  const manifest = readJsonFile(path4.join(packageDir, ".codex-plugin", "plugin.json"), "package-manifest-unreadable");
  const version = manifest.version;
  const distJs = path4.join(distRoot, "vendor", "quay", "dist", "quay.js");
  if (!fs4.existsSync(distJs)) {
    throw new NotEvaluated("dist-root-has-no-dist", `${distRoot} carries no vendor/quay/dist/quay.js \u2014 the stable dist would not be synced from the artifact under test`);
  }
  requireCodex(packageDir);
  const mktRoot = path4.join(codexHome, "quay-marketplace");
  const dest = path4.join(mktRoot, "plugins", "quay");
  fs4.mkdirSync(path4.join(mktRoot, ".agents", "plugins"), { recursive: true });
  const marketplaceJson = path4.join(mktRoot, ".agents", "plugins", "marketplace.json");
  const desiredMarketplace = {
    name: marketplace,
    interface: { displayName: "quay (local)" },
    plugins: [
      {
        name: "quay",
        source: { source: "local", path: "./plugins/quay" },
        policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
        category: "Developer Tools"
      }
    ]
  };
  if (fs4.existsSync(marketplaceJson)) {
    let existing;
    try {
      existing = readJsonFile(marketplaceJson, "marketplace-json-unreadable");
    } catch (err) {
      return { readings: emptyReadings(packageDir, codexHome, marketplace, version), failures: [err.message] };
    }
    const entry = Array.isArray(existing.plugins) ? existing.plugins.find((p) => p?.name === "quay") : void 0;
    if (existing.name !== marketplace || !entry || entry?.source?.path !== "./plugins/quay") {
      failures.push(
        `marketplace ${marketplaceJson} exists but does not declare plugin quay at ./plugins/quay (name=${JSON.stringify(existing.name)}, path=${JSON.stringify(entry?.source?.path)}) \u2014 refusing to overwrite a user marketplace`
      );
    }
  } else {
    fs4.writeFileSync(marketplaceJson, JSON.stringify(desiredMarketplace, null, 2) + "\n", "utf8");
  }
  const configToml = path4.join(codexHome, "config.toml");
  const section = `[marketplaces.${marketplace}]`;
  const existingToml = fs4.existsSync(configToml) ? fs4.readFileSync(configToml, "utf8") : "";
  if (!existingToml.split("\n").some((l) => l.trim() === section)) {
    const prefix = existingToml.length > 0 && !existingToml.endsWith("\n") ? "\n" : "";
    fs4.appendFileSync(configToml, `${prefix}
${section}
source_type = "local"
source = "${mktRoot}"
`, "utf8");
  }
  if (failures.length > 0) return { readings: emptyReadings(packageDir, codexHome, marketplace, version), failures };
  fs4.rmSync(dest, { recursive: true, force: true });
  fs4.mkdirSync(path4.dirname(dest), { recursive: true });
  fs4.cpSync(packageDir, dest, { recursive: true });
  const mcpSync = opts.mcpSync || path4.join(repoRoot(SCRIPT_DIR), "plugin", "scripts", "codex-mcp-sync.sh");
  const installedMcp = path4.join(dest, ".mcp.json");
  const sync = spawnSync("bash", [mcpSync, "--dist-root", distRoot, "--mcp-json", installedMcp], {
    encoding: "utf8",
    env: { ...process.env, HOME: homeDir },
    timeout: 18e4
  });
  if (sync.status !== 0) {
    failures.push(
      `codex-mcp-sync.sh --dist-root ${distRoot} --mcp-json ${installedMcp} failed: ${(sync.stderr || sync.stdout).trim()}`
    );
    return { readings: emptyReadings(packageDir, codexHome, marketplace, version), failures };
  }
  const installedArgs0 = (() => {
    try {
      return JSON.parse(fs4.readFileSync(installedMcp, "utf8"))?.mcpServers?.quay?.args?.[0];
    } catch {
      return void 0;
    }
  })();
  if (typeof installedArgs0 !== "string" || installedArgs0.startsWith("~") || !installedArgs0.startsWith(homeDir)) {
    failures.push(
      `installed .mcp.json args[0] is ${JSON.stringify(installedArgs0)} \u2014 the ~ template was not expanded to ${homeDir} (codex spawns node directly and does not expand ~)`
    );
  }
  runCodex(["plugin", "remove", `quay@${marketplace}`], { cwd: packageDir, codexHome });
  const add = runCodex(["plugin", "add", `quay@${marketplace}`], { cwd: packageDir, codexHome });
  if (add.status !== 0) {
    failures.push(`codex plugin add quay@${marketplace} failed: ${(add.stderr || add.stdout).trim()}`);
    return { readings: emptyReadings(packageDir, codexHome, marketplace, version), failures };
  }
  const installRoot = path4.join(codexHome, "plugins", "cache", marketplace, "quay", version);
  let pluginListVersion = "";
  const list = runCodex(["plugin", "list", "--marketplace", marketplace, "--json"], { cwd: packageDir, codexHome });
  if (list.status !== 0) {
    failures.push(`codex plugin list --marketplace ${marketplace} --json failed: ${(list.stderr || list.stdout).trim()}`);
  } else {
    try {
      const parsed2 = JSON.parse(list.stdout);
      const installed = Array.isArray(parsed2.installed) ? parsed2.installed : [];
      const entry = installed.find((p) => p?.name === "quay" && p?.marketplaceName === marketplace);
      if (!entry) failures.push(`codex plugin list reports no installed quay@${marketplace}`);
      else {
        pluginListVersion = entry.version;
        if (entry.version !== version) {
          failures.push(`codex plugin list version ${JSON.stringify(entry.version)} != package version ${JSON.stringify(version)}`);
        }
        if (entry.enabled === false) failures.push(`quay@${marketplace} is installed but DISABLED`);
      }
    } catch (err) {
      failures.push(`codex plugin list --json produced unparsable output: ${err.message}`);
    }
  }
  const cacheSkillsDir = path4.join(installRoot, "skills");
  let cacheSkills = [];
  if (!fs4.existsSync(cacheSkillsDir)) {
    failures.push(`installed cache root ${cacheSkillsDir} is missing \u2014 the install did not land where codex reads skills`);
  } else {
    cacheSkills = fs4.readdirSync(cacheSkillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    const expected = config.include.map((e) => e.name).sort();
    const missing = expected.filter((n) => !cacheSkills.includes(n));
    const extra = cacheSkills.filter((n) => !expected.includes(n));
    if (missing.length > 0) failures.push(`installed cache root skills/ is MISSING: ${missing.join(", ")}`);
    if (extra.length > 0) failures.push(`installed cache root skills/ carries UNDECLARED: ${extra.join(", ")}`);
  }
  let mcpNames = [];
  const mcpList = runCodex(["mcp", "list", "--json"], { cwd: packageDir, codexHome });
  if (mcpList.status !== 0) {
    failures.push(`codex mcp list --json failed: ${(mcpList.stderr || mcpList.stdout).trim()}`);
  } else {
    try {
      const parsed2 = JSON.parse(mcpList.stdout);
      mcpNames = (Array.isArray(parsed2) ? parsed2 : []).map((s) => s?.name).filter((n) => typeof n === "string");
      if (!mcpNames.includes("quay")) failures.push(`codex mcp list does not carry the quay server (got: ${mcpNames.join(", ") || "none"})`);
    } catch (err) {
      failures.push(`codex mcp list --json produced unparsable output: ${err.message}`);
    }
  }
  let renderedSkills = [];
  const promptInput = runCodex(["debug", "prompt-input"], { cwd: packageDir, codexHome });
  if (promptInput.status !== 0) {
    failures.push(`codex debug prompt-input failed: ${(promptInput.stderr || promptInput.stdout).trim()}`);
  } else {
    try {
      renderedSkills = extractRenderedQuaySkills(JSON.parse(promptInput.stdout));
      const expected = config.include.map((e) => e.name).sort();
      const missing = expected.filter((n) => !renderedSkills.includes(n));
      const extra = renderedSkills.filter((n) => !expected.includes(n));
      if (missing.length > 0) failures.push(`codex debug prompt-input does NOT render: ${missing.map((n) => `quay:${n}`).join(", ")}`);
      if (extra.length > 0) failures.push(`codex debug prompt-input renders UNDECLARED: ${extra.map((n) => `quay:${n}`).join(", ")}`);
      for (const ex of config.exclude) {
        if (renderedSkills.includes(ex.name)) failures.push(`excluded skill quay:${ex.name} IS rendered (reason it is excluded: ${ex.reason})`);
      }
    } catch (err) {
      failures.push(err instanceof NotEvaluated ? `${err.cause}: ${err.message}` : `codex debug prompt-input produced unparsable output: ${err.message}`);
    }
  }
  const claudeRoot = opts.claudeCacheRoot || path4.join(homeDir, ".claude", "plugins", "cache", "quay", "quay");
  let claudeCache = null;
  if (fs4.existsSync(claudeRoot)) {
    const versions = fs4.readdirSync(claudeRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    claudeCache = { dir: claudeRoot, versions };
  }
  let parity = "claude-cache-absent";
  if (claudeCache) {
    parity = claudeCache.versions.includes(version) ? "equal" : `claude-cache-differs:${claudeCache.versions.join(",") || "empty"}`;
    if (opts.requireClaudeParity && parity !== "equal") {
      failures.push(`generation parity: package version ${version} is not in the Claude cache (${claudeRoot}: ${claudeCache.versions.join(", ") || "empty"})`);
    }
  }
  return {
    readings: {
      packageDir,
      codexHome,
      marketplace,
      installRoot,
      version,
      pluginListVersion,
      cacheSkills,
      renderedSkills,
      mcpNames,
      claudeCache,
      parity
    },
    failures
  };
}
function emptyReadings(packageDir, codexHome, marketplace, version) {
  return {
    packageDir,
    codexHome,
    marketplace,
    installRoot: "",
    version,
    pluginListVersion: "",
    cacheSkills: [],
    renderedSkills: [],
    mcpNames: [],
    claudeCache: null,
    parity: "claude-cache-absent"
  };
}
var USAGE = `Usage:
  codex-plugin-package.ts build   --artifact <dir> --out <dir> [--config <json>] [--codex-mcp <path>] [--json]
  codex-plugin-package.ts verify  --package <dir> [--config <json>] [--json]
  codex-plugin-package.ts install --package <dir> --dist-root <dir> [--codex-home <dir>]
                                  [--marketplace <name>] [--config <json>] [--mcp-sync <path>]
                                  [--claude-cache <dir>] [--require-claude-parity] [--json]
  codex-plugin-package.ts --help

build    assemble a Codex PACKAGE ROOT from an assembled plugin artifact (package-root skills/ =
         the include set in plugin/hosts.json (portableSkills); codex-form .mcp.json at the root and in
         .codex-plugin/; NEVER .codex-plugin/skills/).
verify   offline structural judgment of a built package root. Exit 1 lists every failure.
install  materialise the package into a local Codex marketplace, sync the stable dist, run
         codex plugin remove/add, then verify plugin-list version + cache-root skills +
         codex mcp list + codex debug prompt-input. Exit 1 names every reading that disagreed.`;
function parseArgv(argv, flagsWithValues, aliases = {}) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) throw new NotEvaluated("unexpected-positional", `unexpected positional argument: ${token}`);
    const eq = token.indexOf("=");
    const rawName = eq === -1 ? token.slice(2) : token.slice(2, eq);
    const name = aliases[rawName] || rawName;
    if (flagsWithValues.includes(name)) {
      if (eq !== -1) {
        out[name] = token.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next === void 0 || next.startsWith("--")) throw new NotEvaluated("missing-flag-value", `--${name} needs a value`);
        out[name] = next;
        i++;
      }
    } else {
      out[name] = eq === -1 ? true : token.slice(eq + 1);
    }
  }
  return out;
}
function fail(causeLines, message) {
  if (message) process.stderr.write(`${message}
`);
  for (const line of causeLines) process.stderr.write(`CAUSE=${line}
`);
  return 1;
}
function main(argv) {
  const cmd = argv[0];
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help" || argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${USAGE}
`);
    return 0;
  }
  const args = parseArgv(argv.slice(1), [
    "artifact",
    "out",
    "package",
    "config",
    "codex-mcp",
    "dist-root",
    "codex-home",
    "marketplace",
    "mcp-sync",
    "claude-cache",
    "home"
  ]);
  const asJson = args.json === true;
  try {
    if (cmd === "build") {
      if (typeof args.artifact !== "string" || typeof args.out !== "string") {
        return fail(["usage: build needs --artifact and --out"], USAGE);
      }
      const repoRootDir = safeRepoRoot();
      const configPath = resolveConfigPath(typeof args.config === "string" ? args.config : void 0, args.artifact, repoRootDir);
      const config = loadSkillsConfig(configPath);
      const codexMcpPath = typeof args["codex-mcp"] === "string" ? args["codex-mcp"] : resolveCodexMcpSource(config, args.artifact, repoRootDir);
      const result = buildPackage({ artifactRoot: args.artifact, outDir: args.out, config, codexMcpPath });
      if (asJson) {
        process.stdout.write(JSON.stringify({ ...result, codexMcpPath }, null, 2) + "\n");
      } else {
        process.stdout.write(
          `[codex-plugin-package] built ${result.packageDir}
  version: ${result.version}
  skills (${result.skills.length}): ${result.skills.join(" ")}
  excluded (absent): ${result.excludedAbsent.join(" ")}
  runtime closure (${result.runtimeClosure.length}, derived from the copied skill bodies): ${result.runtimeClosure.join(" ") || "(none \u2014 cannot happen: an empty closure aborts the build)"}
  config: ${result.configPath}
  mcp source: ${codexMcpPath}
`
        );
      }
      return 0;
    }
    if (cmd === "verify") {
      if (typeof args.package !== "string") return fail(["usage: verify needs --package"], USAGE);
      const repoRootDir = safeRepoRoot();
      const configPath = resolveConfigPath(typeof args.config === "string" ? args.config : void 0, void 0, repoRootDir);
      const config = loadSkillsConfig(configPath);
      const failures = verifyPackage(args.package, config);
      if (asJson) process.stdout.write(JSON.stringify({ packageDir: args.package, configPath, failures }, null, 2) + "\n");
      else if (failures.length === 0) {
        process.stdout.write(`[codex-plugin-package] verify OK: ${args.package} matches ${configPath} (${config.include.length} skills; runtime closure present)
`);
      }
      if (failures.length > 0) return fail(failures.map((f) => `package-invalid: ${f}`));
      return 0;
    }
    if (cmd === "install") {
      if (typeof args.package !== "string" || typeof args["dist-root"] !== "string") {
        return fail(["usage: install needs --package and --dist-root"], USAGE);
      }
      const repoRootDir = safeRepoRoot();
      const configPath = resolveConfigPath(typeof args.config === "string" ? args.config : void 0, void 0, repoRootDir);
      const config = loadSkillsConfig(configPath);
      const { readings, failures } = installPackage({
        packageDir: args.package,
        distRoot: args["dist-root"],
        codexHome: typeof args["codex-home"] === "string" ? args["codex-home"] : void 0,
        marketplace: typeof args.marketplace === "string" ? args.marketplace : void 0,
        config,
        mcpSync: typeof args["mcp-sync"] === "string" ? args["mcp-sync"] : void 0,
        homeDir: typeof args.home === "string" ? args.home : void 0,
        claudeCacheRoot: typeof args["claude-cache"] === "string" ? args["claude-cache"] : void 0,
        requireClaudeParity: args["require-claude-parity"] === true
      });
      if (asJson) {
        process.stdout.write(JSON.stringify({ readings, failures }, null, 2) + "\n");
      } else {
        process.stdout.write(
          `[codex-plugin-package] install readings
  package:                  ${readings.packageDir}
  codex home:               ${readings.codexHome}
  marketplace:              ${readings.marketplace}
  install root:             ${readings.installRoot}
  artifact version:         ${readings.version}
  codex plugin list:        ${readings.pluginListVersion || "(no reading)"}
  cache-root skills (${readings.cacheSkills.length}): ${readings.cacheSkills.join(" ") || "(none)"}
  codex mcp list:           ${readings.mcpNames.join(", ") || "(none)"}
  prompt-input quay:* (${readings.renderedSkills.length}): ${readings.renderedSkills.map((s) => `quay:${s}`).join(" ") || "(none)"}
  claude cache:             ${readings.claudeCache ? `${readings.claudeCache.dir}: ${readings.claudeCache.versions.join(", ") || "(empty)"}` : "(absent)"}
  generation parity:        ${readings.parity}
`
        );
      }
      if (failures.length > 0) return fail(failures);
      return 0;
    }
    return fail([`unknown subcommand: ${cmd}`], USAGE);
  } catch (err) {
    if (err instanceof NotEvaluated) return fail([`${err.cause}: ${err.message}`]);
    return fail([`unexpected: ${err?.message || String(err)}`]);
  }
}
function safeRepoRoot() {
  try {
    return repoRoot(SCRIPT_DIR);
  } catch {
    return void 0;
  }
}
function resolveCodexMcpSource(config, artifactRoot, repoRootDir) {
  const candidates = [path4.join(artifactRoot, config.codexMcpSource)];
  if (repoRootDir) candidates.push(path4.join(repoRootDir, config.codexMcpSource));
  candidates.push(path4.join(SCRIPT_DIR, "..", "..", config.codexMcpSource));
  for (const c of candidates) {
    try {
      if (fs4.statSync(c).isFile()) return c;
    } catch {
    }
  }
  throw new NotEvaluated(
    "codex-mcp-source-missing",
    `no ${config.codexMcpSource} found (looked at: ${candidates.join(", ")})`
  );
}
if (isDirectEntrySafe("codex-plugin-package")) {
  process.exit(main(process.argv.slice(2)));
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/host-parity-check.ts
var USAGE2 = [
  "host-parity-check \u2014 READ-ONLY repo parity checker for the Claude Code / Codex / agy / CodeBuddy hosts",
  "",
  "usage: node --experimental-strip-types plugin/scripts/host-parity-check.ts [options]",
  "",
  "  --json         machine-readable report",
  "  --root <dir>   repo root to judge (default: this script's repo)",
  "",
  "Exit: 0 = parity holds \xB7 1 = at least one violation \xB7 3 = not evaluable"
].join("\n");
var parsed = parseArgs(process.argv, {
  minArgs: 0,
  usage: "[--json] [--root <dir>]",
  flags: { json: { type: "boolean" }, root: { type: "string" } },
  help: "return",
  unknown: "reject"
});
if (parsed.help) helpExit(USAGE2);
if (parsed.error) {
  console.error(parsed.error);
  process.exit(2);
}
var AS_JSON = parsed.flags.json === true;
var ROOT = path5.resolve(typeof parsed.flags.root === "string" ? parsed.flags.root : path5.join(import.meta.dirname, "..", ".."));
function exists(p) {
  try {
    fs5.accessSync(p);
    return true;
  } catch {
    return false;
  }
}
function readText(p) {
  try {
    return fs5.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}
function dirNames(p) {
  try {
    return fs5.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => e.name).sort();
  } catch {
    return [];
  }
}
function rel(p) {
  return path5.relative(ROOT, p) || ".";
}
var checks = [];
var push = (name, state, detail) => checks.push({ name, state, detail });
var ok = (name, cond, detail) => push(name, cond ? "passed" : "failed", detail);
var hostsPath = path5.join(ROOT, "plugin", "hosts.json");
var hostsJson = readJsonOrNull(hostsPath);
if (!hostsJson) {
  push("hostsJson.readable", "not-evaluated", `cannot read/parse ${rel(hostsPath)}`);
  emitAndExit();
}
var portable = hostsJson.portableSkills || [];
var hostOnly = hostsJson.hostOnlySkills || {};
var hosts = hostsJson.hosts || {};
var pkgName = (s) => s.packageName || s.name;
push("hostsJson.readable", "passed", `${portable.length} portable + ${Object.keys(hostOnly).length} host-only skills declared`);
ok(
  "hosts.allDeclared",
  ["claude", "codex", "agy", "codebuddy"].every((h) => hosts[h] != null),
  `declared hosts: ${Object.keys(hosts).join(", ") || "(none)"}`
);
{
  const missing = portable.filter((s) => !exists(path5.join(ROOT, "plugin", "skills", s.name, "SKILL.md")));
  ok(
    "skills.canonicalSource",
    missing.length === 0,
    missing.length === 0 ? `${portable.length}/${portable.length} portable SKILL.md present under plugin/skills/` : `missing canonical SKILL.md (${portable.length - missing.length}/${portable.length} present): ${missing.map((s) => s.name).join(", ")}`
  );
}
{
  const names = [...portable.map((s) => s.name), ...Object.keys(hostOnly)];
  const missingManifest = !exists(path5.join(ROOT, "plugin", ".claude-plugin", "plugin.json"));
  const missingMcp = !exists(path5.join(ROOT, "plugin", ".mcp.json"));
  ok(
    "claude.packageFiles",
    !missingManifest && !missingMcp,
    `manifest=${!missingManifest}, .mcp.json=${!missingMcp}`
  );
  const missing = names.filter((n) => !exists(path5.join(ROOT, "plugin", "skills", n, "SKILL.md")));
  ok(
    "claude.skillsDelivered",
    missing.length === 0,
    missing.length === 0 ? `${names.length}/${names.length} skills present` : `missing (${names.length - missing.length}/${names.length} present): ${missing.join(", ")}`
  );
}
{
  const codexSkills = hosts.codex?.skills || {};
  const declaredPkgNames = portable.map(pkgName);
  const dupes = [...new Set(declaredPkgNames.filter((n, i) => declaredPkgNames.indexOf(n) !== i))];
  const sourceDirs = dirNames(path5.join(ROOT, "plugin", "skills"));
  const undeclared = sourceDirs.filter((n) => !portable.some((p) => p.name === n) && hostOnly[n] === void 0);
  const contractOk = codexSkills.set === "portable" && typeof codexSkills.packageRoot === "string" && codexSkills.packageRoot.trim() !== "";
  ok(
    "codex.skillsDeclaration",
    contractOk && dupes.length === 0 && undeclared.length === 0,
    `hosts.json hosts.codex.skills set=${JSON.stringify(codexSkills.set ?? null)} packageRoot=${JSON.stringify(codexSkills.packageRoot ?? null)}; include=${declaredPkgNames.length} portable package names; canonical plugin/skills partition ${sourceDirs.length - undeclared.length}/${sourceDirs.length}` + (dupes.length > 0 ? `; duplicate package names: ${dupes.join(", ")}` : "") + (undeclared.length > 0 ? `; undeclared canonical skills: ${undeclared.join(", ")}` : "")
  );
  const noReason = Object.entries(hostOnly).filter(([, reason]) => !reason || String(reason).trim().length < 8);
  ok(
    "codex.exclusionsCarryReason",
    noReason.length === 0,
    noReason.length === 0 ? `${Object.keys(hostOnly).length} host-only exclusions, each with a reason` : `exclusions without a substantive reason: ${noReason.map(([n]) => n).join(", ")}`
  );
  const pkgManifest = path5.join(ROOT, ".codex-plugin", "plugin.json");
  const pkgMcp = path5.join(ROOT, ".codex-plugin", ".mcp.json");
  ok(
    "codex.packageFiles",
    exists(pkgManifest) && exists(pkgMcp),
    `manifest=${exists(pkgManifest)}, .mcp.json=${exists(pkgMcp)}`
  );
  const manifest = readJsonOrNull(pkgManifest);
  const expectedSkillsRef = `./${codexSkills.packageRoot}/`;
  ok(
    "codex.packageSkillsField",
    manifest?.skills === expectedSkillsRef,
    `.codex-plugin/plugin.json skills=${JSON.stringify(manifest?.skills ?? null)} (must be ${JSON.stringify(expectedSkillsRef)} \u2014 hosts.codex.skills.packageRoot)`
  );
}
{
  const missingManifest = !exists(path5.join(ROOT, "plugin", "agy", "plugin.json"));
  const missingMcp = !exists(path5.join(ROOT, "plugin", "agy", "mcp_config.json"));
  ok(
    "agy.packageFiles",
    !missingManifest && !missingMcp,
    `manifest=${!missingManifest}, mcp_config.json=${!missingMcp}`
  );
  const missing = portable.filter((s) => !exists(path5.join(ROOT, "plugin", "agy", "skills", s.name)));
  ok(
    "agy.skillsDelivered",
    missing.length === 0,
    missing.length === 0 ? `${portable.length}/${portable.length} skills in plugin/agy/skills/` : `plugin/agy/skills/ carries ${portable.length - missing.length}/${portable.length}; missing: ${missing.map((s) => s.name).join(", ")}`
  );
}
{
  const h = hosts.codebuddy;
  const settings = h?.skills || {};
  const pkgDir = path5.join(ROOT, "plugin", "codebuddy");
  const pkgMcp = path5.join(pkgDir, "mcp_config.json");
  const rawText = readText(pkgMcp);
  let doc = null;
  try {
    doc = rawText === null ? null : JSON.parse(rawText);
  } catch {
    doc = null;
  }
  const entry = doc?.mcpServers?.quay;
  const args = Array.isArray(entry?.args) ? entry.args.map(String) : [];
  const strictJson = rawText !== null && doc !== null && !/^\s*(?:\/\/|\/\*)/m.test(rawText);
  const portableDist = args[0] === "~/.local/share/quay/quay.js";
  const hasMcpSubcommand = args.includes("mcp");
  const machinePath = rawText !== null && /"(?:\/(?:home|Users|data|tmp)\/)/.test(rawText);
  const manifestPath = path5.join(pkgDir, ".codebuddy-plugin", "plugin.json");
  const manifest = readJsonOrNull(manifestPath);
  const manifestSkills = Array.isArray(manifest?.skills) ? manifest.skills.map(String) : null;
  const declaredNames = (manifestSkills ?? []).map((s) => s.replace(/^\.\/skills\//, ""));
  const expectedNames = portable.map((s) => s.name);
  const manifestMissing = expectedNames.filter((n) => !declaredNames.includes(n));
  const manifestExtra = declaredNames.filter((n) => !expectedNames.includes(n));
  const manifestExplicit = manifestSkills !== null && manifestSkills.every((s) => /^\.\/skills\/[^/]+$/.test(s));
  const rootMcpPath = path5.join(pkgDir, ".mcp.json");
  const rootMcpText = readText(rootMcpPath);
  let rootMcp = null;
  try {
    rootMcp = rootMcpText === null ? null : JSON.parse(rootMcpText);
  } catch {
    rootMcp = null;
  }
  const sameServer = rootMcp !== null && doc !== null && JSON.stringify(rootMcp?.mcpServers?.quay ?? null) === JSON.stringify(entry ?? null);
  ok(
    "codebuddy.packageFiles",
    strictJson && portableDist && hasMcpSubcommand && !machinePath && manifestExplicit && manifestMissing.length === 0 && manifestExtra.length === 0 && sameServer,
    `plugin/codebuddy/mcp_config.json: strictJson=${strictJson}, args=${JSON.stringify(args)}, portable stable dist=${portableDist}, mcp subcommand=${hasMcpSubcommand}, machine-absolute path=${machinePath}; manifest .codebuddy-plugin/plugin.json: explicit ./skills/<name> array=${manifestExplicit}, entries=${manifestSkills?.length ?? 0} (declared ${expectedNames.length})` + (manifestMissing.length > 0 ? `, MISSING ${manifestMissing.join(", ")}` : "") + (manifestExtra.length > 0 ? `, UNDECLARED ${manifestExtra.join(", ")}` : "") + `; package-root .mcp.json same mcpServers.quay=${sameServer}`
  );
  const missing = portable.filter((s) => !exists(path5.join(pkgDir, "skills", s.name, "SKILL.md")));
  const deliveryOk = settings.set === "portable" && settings.delivery === "package";
  ok(
    "codebuddy.skillsDelivered",
    deliveryOk && missing.length === 0,
    `hosts.codebuddy.skills=${JSON.stringify(settings)}; plugin/codebuddy/skills/ carries ${portable.length - missing.length}/${portable.length} declared skill(s)` + (missing.length === 0 ? "" : `; MISSING: ${missing.map((s) => s.name).join(", ")}`) + (deliveryOk ? "" : ' (\u26D4 declaration is not {set:"portable", delivery:"package"} \u2014 a `none` host delivers no skill)')
  );
  ok(
    "codebuddy.roleInteractive",
    h?.role === "interactive",
    `hosts.codebuddy.role=${JSON.stringify(h?.role ?? null)} (must stay "interactive" \u2014 the skills run their serial fallbacks; no driver, no cross-session delivery)`
  );
}
{
  const bad = [];
  const REQUIRED_HOSTS = ["claude code", ...Object.entries(hosts).filter(([id, v]) => id !== "claude" && (v?.skills?.delivery === "plugin" || v?.skills?.delivery === "package")).map(([id]) => id)];
  for (const s of portable) {
    const text = readText(path5.join(ROOT, "plugin", "skills", s.name, "SKILL.md"));
    if (text === null) {
      bad.push({ name: s.name, why: "unreadable" });
      continue;
    }
    const m = text.match(/^##\s+.*Host mapping.*$/im);
    if (!m) {
      bad.push({ name: s.name, why: 'no "## Host mapping" heading' });
      continue;
    }
    const start = (m.index || 0) + m[0].length;
    const rest = text.slice(start);
    const next = rest.search(/^##\s+/m);
    const body = next >= 0 ? rest.slice(0, next) : rest;
    const missingHosts = REQUIRED_HOSTS.filter((hName) => !body.toLowerCase().includes(hName));
    if (missingHosts.length > 0) bad.push({ name: s.name, why: `mapping omits ${missingHosts.join(", ")}` });
  }
  ok(
    "skills.hostMappingCoversAllHosts",
    bad.length === 0,
    bad.length === 0 ? `${portable.length}/${portable.length} portable skills map all ${REQUIRED_HOSTS.length} skill-delivering hosts (${REQUIRED_HOSTS.join(", ")})` : `${bad.length}/${portable.length} portable skills do not map all hosts: ${bad.map((b) => `${b.name} (${b.why})`).join("; ")}`
  );
}
{
  const limit = Number(hosts.agy?.skillBodyLimitBytes || 24e3);
  const oversized = portable.map((s) => ({ name: s.name, bytes: Buffer.byteLength(readText(path5.join(ROOT, "plugin", "skills", s.name, "SKILL.md")) || "", "utf8") })).filter((x) => x.bytes > limit);
  ok(
    "agy.skillBodyLimit",
    oversized.length === 0,
    oversized.length === 0 ? `all portable skills <= ${limit} B` : `${oversized.length} portable skill(s) exceed agy's ${limit} B loader limit: ${oversized.map((o) => `${o.name}(${o.bytes})`).join(", ")}`
  );
}
{
  let patterns = null;
  try {
    patterns = loadClosurePatterns(hostsJson, hostsPath);
  } catch (err) {
    push("codex.runtimeClosure", "not-evaluated", `cannot read the skillRuntimeClosure declaration: ${err?.message ?? err}`);
    push("agy.runtimeClosure", "not-evaluated", `cannot read the skillRuntimeClosure declaration: ${err?.message ?? err}`);
  }
  if (patterns) {
    const judge = (name, skillRoots, resolveRoots, label) => {
      const closure = deriveSkillRuntimeClosure(skillRoots, patterns);
      if (closure.references === 0) {
        push(name, "not-evaluated", `${label}: 0 runtime references derived from ${closure.skills} skill(s) \u2014 an empty closure cannot judge anything`);
        return;
      }
      const unresolved = (rels) => rels.filter((r) => !resolveRoots.some((root) => exists(path5.join(root, r))));
      const missingTs = unresolved(closure.prePublish);
      const missingJs = unresolved(closure.required);
      const missing = [...missingTs, ...missingJs];
      push(
        name,
        missing.length === 0 ? "passed" : "failed",
        missing.length === 0 ? `${label}: ${closure.references} runtime reference(s) in ${closure.carriers.length} file(s) of ${closure.skills} skill(s) resolve (${closure.required.length} published-form + ${closure.prePublish.length} source-form)` : `${label}: ${missing.length}/${closure.references} runtime reference(s) do NOT resolve \u2014 missing: ${missing.join(", ")}`
      );
    };
    judge(
      "codex.runtimeClosure",
      portable.map((s) => path5.join(ROOT, "plugin", "skills", s.name)),
      [path5.join(ROOT, "plugin")],
      "portable skills (canonical source)"
    );
    judge(
      "agy.runtimeClosure",
      portable.map((s) => path5.join(ROOT, "plugin", "agy", "skills", s.name)),
      [path5.join(ROOT, "plugin", "agy"), path5.join(ROOT, "plugin")],
      "agy package skill entries"
    );
  }
}
{
  const roots = ["packages/quay/src", "packages/quay-native/src"];
  const HOST_LITERALS = ["agy", "antigravity", "codebuddy"];
  const hits = [];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs5.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path5.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|js|mjs|cjs)$/.test(e.name)) {
        const src = readText(p);
        if (src === null) continue;
        for (const line of hostNameBranchLines(src, HOST_LITERALS)) hits.push(`${rel(p)}:${line}`);
      }
    }
  };
  for (const r of roots) walk(path5.join(ROOT, r));
  ok(
    "core.noAgyBranch",
    hits.length === 0,
    hits.length === 0 ? `0 ${HOST_LITERALS.join("/")} branch hits in Core (code positions + host-literal branch shapes)` : `${HOST_LITERALS.join("/")} branch hits: ${hits.slice(0, 8).join(", ")}${hits.length > 8 ? ` (+${hits.length - 8} more)` : ""}`
  );
}
{
  const agents = readText(path5.join(ROOT, "AGENTS.md")) || "";
  const claudeDoc = exists(path5.join(ROOT, "CLAUDE.md"));
  const mentionsCodebuddy = /\bCodeBuddy\b/i.test(agents);
  ok(
    "docs.agentsMd",
    claudeDoc && /\bCodex\b/.test(agents) && /\b(agy|Antigravity)\b/i.test(agents) && mentionsCodebuddy,
    `CLAUDE.md=${claudeDoc}, AGENTS.md mentions Codex=${/\bCodex\b/.test(agents)}, agy=${/\b(agy|Antigravity)\b/i.test(agents)}, CodeBuddy=${mentionsCodebuddy}`
  );
  const verifyCommands = Object.entries(hosts).map(([h, v]) => [h, String(v?.verify?.cmd || "")]);
  const missingVerify = [];
  for (const [h, cmd] of verifyCommands) {
    const m = cmd.match(/((?:plugin|scripts)\/\S+\.(?:ts|sh|mjs|js))/);
    if (!m || !exists(path5.join(ROOT, m[1]))) missingVerify.push(`${h}: ${cmd || "(none)"}`);
  }
  ok(
    "hosts.verifyEntryPoints",
    missingVerify.length === 0,
    missingVerify.length === 0 ? `${verifyCommands.length}/${verifyCommands.length} verify entry points exist` : `missing verify entry points: ${missingVerify.join("; ")}`
  );
}
{
  const startDrivers = path5.join(ROOT, "plugin", "scripts", "start-drivers.ts");
  const runReadout = (script, extra) => {
    const r = spawnSync2(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", script, "--print-cli", "--json", "--root", ROOT, ...extra],
      { encoding: "utf8", timeout: 12e4 }
    );
    let json = null;
    try {
      json = JSON.parse(String(r.stdout ?? "").trim());
    } catch {
      json = null;
    }
    return { code: r.status, json };
  };
  const entryOf = (j) => typeof j?.entry === "string" && j.entry !== "" ? j.entry : null;
  if (!exists(startDrivers)) {
    push("cli.startDriversResolves", "not-evaluated", `no ${rel(startDrivers)} \u2014 there is no entry point to resolve`);
    push("cli.startDriversRejectsMissingEntry", "not-evaluated", "depends on the reading above, which could not be taken");
  } else {
    const live = runReadout(startDrivers, []);
    const liveEntry = entryOf(live.json);
    const liveState = live.json === null ? "<no-report>" : String(live.json.state);
    ok(
      "cli.startDriversResolves",
      live.code === 0 && live.json?.state === "resolved" && liveEntry !== null && exists(liveEntry),
      liveEntry === null ? `start-drivers --print-cli named no entry (exit ${String(live.code)}; report ${liveState}) \u2014 /drivers would ENOENT` : `start-drivers resolves to ${liveEntry} (exists=${exists(liveEntry)}, source ${String(live.json?.source)})`
    );
    const bogus = path5.join(ROOT, ".quay", "definitely-no-such-quay-cli.js");
    const fixture = runReadout(path5.join(import.meta.dirname, "start-drivers.ts"), ["--cli", bogus]);
    const fixtureEntry = entryOf(fixture.json);
    const fixtureState = fixture.json === null ? "<no-report>" : String(fixture.json.state);
    const fixtureResolved = fixture.code === 0 && fixture.json?.state === "resolved" && fixtureEntry !== null && exists(fixtureEntry);
    ok(
      "cli.startDriversRejectsMissingEntry",
      !exists(bogus) && fixtureResolved === false,
      `fixture --cli ${bogus} \u21D2 exit ${String(fixture.code)}, report ${fixtureState}, named entry exists=${fixtureEntry !== null && exists(fixtureEntry)}`
    );
  }
}
{
  const GUIDE = "docs/references/host-onboarding-new-coding-agent.md";
  const CARRIERS = ["README.md", "plugin/README.md", "plugin/skills/init/references/host-install.md"];
  const texts = CARRIERS.map((p) => [p, readText(path5.join(ROOT, p))]);
  const guideText = readText(path5.join(ROOT, GUIDE));
  const unreadable = [...guideText === null ? [GUIDE] : [], ...texts.filter(([, t]) => t === null).map(([p]) => p)];
  if (unreadable.length > 0) {
    push(
      "docs.supportedHostPointers",
      "not-evaluated",
      `cannot read ${unreadable.length}/${CARRIERS.length + 1} doc(s): ${unreadable.join(", ")} \u2014 a pointer cannot be judged against a target that is not readable`
    );
  } else {
    const missing = texts.filter(([, t]) => !t.includes(GUIDE)).map(([p]) => p);
    push(
      "docs.supportedHostPointers",
      missing.length === 0 ? "passed" : "failed",
      missing.length === 0 ? `${CARRIERS.length}/${CARRIERS.length} docs point at ${GUIDE}, which is readable` : `${missing.length}/${CARRIERS.length} docs carry no pointer to ${GUIDE}: ${missing.join(", ")}`
    );
  }
}
function emitAndExit() {
  const failed = checks.some((c) => c.state === "failed");
  const notEval = checks.some((c) => c.state === "not-evaluated");
  const verdict = failed ? "incompatible" : notEval ? "not-evaluated" : "compatible";
  const exit = failed ? 1 : notEval ? 3 : 0;
  if (AS_JSON) {
    process.stdout.write(JSON.stringify({ root: ROOT, verdict, exit, checks }, null, 2) + "\n");
  } else {
    console.log(`host-parity-check \u2014 root: ${ROOT}`);
    for (const c of checks) {
      const mark = c.state === "passed" ? "PASS" : c.state === "failed" ? "FAIL" : "NOT-EVALUATED";
      console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`);
    }
    console.log(`
=== RESULT: ${verdict.toUpperCase()} (exit ${exit}) ===`);
  }
  process.exit(exit);
}
emitAndExit();
