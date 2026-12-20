#!/usr/bin/env node --experimental-strip-types
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/host-doctor.ts
import fs7 from "node:fs";
import os2 from "node:os";
import path8 from "node:path";
import { spawnSync as spawnSync3 } from "node:child_process";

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

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codebuddy-plugin-package.ts
import fs5 from "node:fs";
import path5 from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codex-plugin-package.ts
import fs4 from "node:fs";
import os from "node:os";
import path4 from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/fs-walk.ts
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
  const isVisible = (abs, isDir2) => {
    if (!visible || !visibleDirs) return true;
    const rel = path2.relative(visible.root, abs).split(path2.sep).join("/");
    return isDir2 ? visibleDirs.has(rel) : visible.paths.has(rel);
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
      let isDir2;
      if (entryKind === "dirent") {
        isDir2 = e.isDirectory();
      } else {
        try {
          isDir2 = fs2.statSync(path2.join(dir, e.name)).isDirectory();
        } catch {
          continue;
        }
      }
      if (prune && prune(e.name, isDir2)) continue;
      const abs = path2.join(dir, e.name);
      if (!isVisible(abs, isDir2)) continue;
      if (isDir2) {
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

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/repo-root.ts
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

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codex-plugin-package.ts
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
  for (const rel of closure.required) {
    try {
      fs4.accessSync(path4.join(rootDir, rel));
    } catch {
      missing.push(rel);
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
function readSkillFrontmatter(skillFile2) {
  const text = fs4.readFileSync(skillFile2, "utf8");
  const nameMatch = text.match(/^name:\s*(\S+)\s*$/m);
  return { name: nameMatch ? nameMatch[1] : void 0, hasDescription: /^description:\s*\S/m.test(text) };
}
function buildPackage(opts) {
  const artifactRoot = path4.resolve(opts.artifactRoot);
  const outDir = path4.resolve(opts.outDir);
  const config = opts.config;
  const rel = path4.relative(artifactRoot, outDir);
  if (rel === "" || !rel.startsWith("..") && !path4.isAbsolute(rel)) {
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
  for (const rel2 of closure.required) {
    const src = path4.join(artifactRoot, rel2);
    let stat = null;
    try {
      stat = fs4.statSync(src);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile()) {
      throw new Error(
        `the artifact is missing the skill runtime file '${rel2}' referenced by the portable skills (looked at ${src}) \u2014 refusing to ship a package whose skill bodies point at a file it does not carry`
      );
    }
    const dest = path4.join(outDir, rel2);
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
    for (const rel of missingRuntimeFiles(packageDir, closure)) {
      failures.push(`skill runtime file '${rel}' is referenced by the package's portable skills but is absent from ${packageDir}`);
    }
  }
  if (manifest.skills !== `./${config.packageRootSkills}/`) {
    failures.push(`.codex-plugin/plugin.json "skills" is ${JSON.stringify(manifest.skills)}, expected ${JSON.stringify(`./${config.packageRootSkills}/`)}`);
  }
  if (manifest.mcpServers !== "./.mcp.json") {
    failures.push(`.codex-plugin/plugin.json "mcpServers" is ${JSON.stringify(manifest.mcpServers)}, expected "./.mcp.json"`);
  }
  for (const rel of [".mcp.json", path4.join(".codex-plugin", ".mcp.json")]) {
    const p = path4.join(packageDir, rel);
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

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codebuddy-plugin-package.ts
var SCRIPT_DIR2 = path5.dirname(fileURLToPath3(import.meta.url));
var STABLE_DIST_PREFIX2 = "~/.local/share/quay/";
var MANIFEST_REL = path5.join(".codebuddy-plugin", "plugin.json");
function loadConfig(configPath) {
  const raw = readJsonOrNull(configPath);
  if (raw === null) throw new Error(`${configPath} is unreadable or not JSON`);
  if (!Array.isArray(raw.portableSkills) || raw.portableSkills.length === 0) {
    throw new Error(`${configPath}: portableSkills must be a non-empty array`);
  }
  const skills = raw.portableSkills.map((entry, i) => {
    if (!entry || typeof entry.name !== "string" || entry.name.trim() === "") {
      throw new Error(`${configPath}: portableSkills[${i}] has no string name`);
    }
    return entry.name;
  });
  const dupe = skills.find((n, i) => skills.indexOf(n) !== i);
  if (dupe) throw new Error(`${configPath}: ${dupe} is declared twice`);
  const delivery = raw.hosts?.codebuddy?.skills;
  if (delivery?.set !== "portable" || delivery?.delivery !== "package") {
    throw new Error(
      `${configPath}: hosts.codebuddy.skills is ${JSON.stringify(delivery ?? null)} \u2014 this builder only serves a host declared {set:"portable", delivery:"package"}`
    );
  }
  const closure = loadClosurePatterns(raw, configPath);
  return { skills, configPath, closure };
}
function loadReferencePattern(configPath) {
  const raw = readJsonOrNull(configPath);
  const value = raw?.skillRuntimeClosure?.references;
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(
      `${configPath}: skillRuntimeClosure.references must be a non-empty pattern string \u2014 without it the references closure cannot be derived (a hand-written regex here would be the second copy this declaration exists to prevent)`
    );
  }
  return new RegExp(value, "g");
}
function deriveReferenceClosure(skillDirs, pattern) {
  const bySkill = {};
  let references = 0;
  for (const { name, dir } of skillDirs) {
    let text;
    try {
      text = fs5.readFileSync(path5.join(dir, "SKILL.md"), "utf8");
    } catch {
      continue;
    }
    const found = /* @__PURE__ */ new Set();
    for (const m of text.matchAll(pattern)) {
      const idx = m[0].indexOf("references/");
      if (idx < 0) continue;
      found.add(m[0].slice(idx));
      references++;
    }
    bySkill[name] = [...found].sort();
  }
  return { bySkill, references };
}
function readManifest(packageDir) {
  return readJsonOrNull(path5.join(packageDir, MANIFEST_REL));
}
function skillFrontmatter(skillFile2) {
  let text = "";
  try {
    text = fs5.readFileSync(skillFile2, "utf8");
  } catch {
    return { name: null, hasDescription: false };
  }
  const name = text.match(/^name:\s*(\S+)\s*$/m);
  return { name: name ? name[1] : null, hasDescription: /^description:\s*\S/m.test(text) };
}
function verifyPackage2(opts) {
  const checks = [];
  const push = (name, state2, detail) => checks.push({ name, state: state2, detail });
  const pkg = path5.resolve(opts.packageDir);
  const expected = opts.config.skills;
  const manifest = readManifest(pkg);
  if (manifest === null) {
    push("package.manifest", "failed", `${path5.join(pkg, MANIFEST_REL)} is missing or not JSON \u2014 CodeBuddy reads the manifest at .codebuddy-plugin/plugin.json`);
  } else {
    const rawSkills = manifest.skills;
    const asArray = Array.isArray(rawSkills) ? rawSkills.map(String) : [];
    const declaredNames = asArray.map((s) => s.replace(/^\.\/skills\//, ""));
    const missingFromManifest = expected.filter((n) => !declaredNames.includes(n));
    const extraInManifest = declaredNames.filter((n) => !expected.includes(n));
    const notExplicitPath = asArray.filter((s) => !/^\.\/skills\/[^/]+$/.test(s));
    const okShape = Array.isArray(rawSkills) && notExplicitPath.length === 0;
    push(
      "package.manifestSkills",
      okShape && missingFromManifest.length === 0 && extraInManifest.length === 0 ? "passed" : "failed",
      okShape ? `manifest skills is an explicit path array of ${asArray.length} entr(y/ies); declaration has ${expected.length}` + (missingFromManifest.length ? `; MISSING: ${missingFromManifest.join(", ")}` : "") + (extraInManifest.length ? `; UNDECLARED: ${extraInManifest.join(", ")}` : "") : `manifest skills must be an explicit ["./skills/<name>"] array (measured form, 2.191.2), got ${JSON.stringify(rawSkills ?? null)}` + (notExplicitPath.length ? `; entries that are not ./skills/<name>: ${notExplicitPath.join(", ")}` : "")
    );
    push(
      "package.manifestIdentity",
      typeof manifest.name === "string" && manifest.name.trim() !== "" && typeof manifest.version === "string" && manifest.version.trim() !== "" ? "passed" : "failed",
      `name=${JSON.stringify(manifest.name ?? null)}, version=${JSON.stringify(manifest.version ?? null)} (an install closure compares the version against the host's own plugin list)`
    );
  }
  const skillsDir = path5.join(pkg, "skills");
  const present = (() => {
    try {
      return fs5.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => e.name).sort();
    } catch {
      return null;
    }
  })();
  if (present === null) {
    push("package.skillsDelivered", "failed", `${skillsDir} is missing \u2014 the package carries no skills at its root`);
    push("package.skillFrontmatter", "not-evaluated", "there is no delivered tree to read frontmatter from");
  } else {
    const missing = expected.filter((n) => !present.includes(n));
    const extra = present.filter((n) => !expected.includes(n));
    push(
      "package.skillsDelivered",
      missing.length === 0 && extra.length === 0 ? "passed" : "failed",
      `${present.length - extra.length}/${expected.length} declared skills present` + (missing.length ? `; MISSING: ${missing.join(", ")}` : "") + (extra.length ? `; UNDECLARED: ${extra.join(", ")}` : "")
    );
    const bad = [];
    for (const name of expected) {
      if (!present.includes(name)) continue;
      const fm = skillFrontmatter(path5.join(skillsDir, name, "SKILL.md"));
      if (fm.name === null) bad.push(`${name}: no frontmatter name:`);
      else if (fm.name !== name) bad.push(`${name}: frontmatter name is ${fm.name} (canonical folders only \u2014 no packageName rename on this host)`);
      else if (!fm.hasDescription) bad.push(`${name}: no frontmatter description:`);
    }
    push(
      "package.skillFrontmatter",
      bad.length === 0 ? "passed" : "failed",
      bad.length === 0 ? `${expected.filter((n) => present.includes(n)).length}/${expected.length} delivered skills carry a matching name: and a description:` : `${bad.length} delivered skill(s) unreadable/incomplete: ${bad.join("; ")}`
    );
  }
  const deliveredDirs = expected.filter((n) => present?.includes(n)).map((n) => path5.join(skillsDir, n));
  const closure = deriveSkillRuntimeClosure(deliveredDirs, opts.config.closure);
  if (closure.references === 0) {
    push(
      "package.runtimeClosure",
      "not-evaluated",
      `0 runtime references derived from ${closure.skills} delivered skill(s) \u2014 an empty closure cannot judge this package`
    );
  } else {
    const resolveRoots = opts.selfContained ? [pkg] : [pkg, ...opts.siblingPluginRoot ? [opts.siblingPluginRoot] : []];
    const missing = [];
    for (const rel of [...closure.required, ...closure.prePublish]) {
      if (!resolveRoots.some((root) => fs5.existsSync(path5.join(root, rel)))) missing.push(rel);
    }
    push(
      "package.runtimeClosure",
      missing.length === 0 ? "passed" : "failed",
      missing.length === 0 ? `${closure.references} runtime reference(s) in ${closure.carriers.length} file(s) of ${closure.skills} skill(s) resolve against ${resolveRoots.length === 1 ? "the package itself" : `${resolveRoots.length} roots (package + sibling plugin root)`} (${closure.required.length} published-form + ${closure.prePublish.length} source-form)` : `${missing.length} runtime reference(s) do NOT resolve: ${missing.join(", ")}${opts.selfContained ? " \u2014 an ASSEMBLED package must carry its own runtime files" : ""}`
    );
  }
  let refClosure = null;
  try {
    const pattern = loadReferencePattern(opts.config.configPath);
    refClosure = deriveReferenceClosure(expected.map((n) => ({ name: n, dir: path5.join(skillsDir, n) })), pattern);
    const dead = [];
    for (const [name, refs] of Object.entries(refClosure.bySkill)) {
      for (const ref of refs) {
        if (!fs5.existsSync(path5.join(skillsDir, name, ref))) dead.push(`${name} -> ${ref}`);
      }
    }
    if (refClosure.references === 0) {
      push(
        "package.referencesClosure",
        "not-evaluated",
        "0 references/ pointers derived from the delivered skill bodies \u2014 nothing to resolve (\u26D4 not a pass)"
      );
    } else {
      push(
        "package.referencesClosure",
        dead.length === 0 ? "passed" : "failed",
        dead.length === 0 ? `${refClosure.references} references/ pointer(s) across ${Object.values(refClosure.bySkill).filter((r) => r.length > 0).length} skill(s) resolve inside their own skill directory` : `${dead.length}/${refClosure.references} references/ pointer(s) point at a file that did not travel: ${dead.join(", ")}`
      );
    }
  } catch (err) {
    push("package.referencesClosure", "not-evaluated", `the references/ closure could not be derived: ${err?.message ?? err}`);
  }
  const mcpTracked = path5.join(pkg, "mcp_config.json");
  const mcpPackage = path5.join(pkg, ".mcp.json");
  const readStrict = (file) => {
    let text = null;
    try {
      text = fs5.readFileSync(file, "utf8");
    } catch {
      text = null;
    }
    let doc = null;
    try {
      doc = text === null ? null : JSON.parse(text);
    } catch {
      doc = null;
    }
    const strict = text !== null && doc !== null && !/^\s*(?:\/\/|\/\*)/m.test(text);
    return { text, doc, strict };
  };
  const tracked = readStrict(mcpTracked);
  const packaged = readStrict(mcpPackage);
  const entryArgs = (doc) => Array.isArray(doc?.mcpServers?.quay?.args) ? doc.mcpServers.quay.args.map(String) : [];
  const stableDist = (doc) => entryArgs(doc)[0] === `${STABLE_DIST_PREFIX2}quay.js` && entryArgs(doc).includes("mcp");
  const machinePath = (text) => text !== null && /"(?:\/(?:home|Users|data|tmp)\/)/.test(text);
  const identicalContent = tracked.doc !== null && packaged.doc !== null && JSON.stringify(tracked.doc?.mcpServers?.quay ?? null) === JSON.stringify(packaged.doc?.mcpServers?.quay ?? null);
  push(
    "package.mcpDeclaration",
    tracked.strict && packaged.strict && stableDist(tracked.doc) && stableDist(packaged.doc) && !machinePath(tracked.text) && !machinePath(packaged.text) && identicalContent ? "passed" : "failed",
    `.mcp.json present=${packaged.text !== null} strict=${packaged.strict}; mcp_config.json strict=${tracked.strict}; stable dist (both)=${stableDist(tracked.doc)}/${stableDist(packaged.doc)}; no machine-absolute path=${!machinePath(tracked.text) && !machinePath(packaged.text)}; same mcpServers.quay=${identicalContent}`
  );
  const failed2 = checks.some((c) => c.state === "failed");
  const notEval = checks.some((c) => c.state === "not-evaluated");
  const state = failed2 ? "failed" : notEval ? "not-evaluated" : "passed";
  return { checks, state, exit: failed2 ? 1 : notEval ? 3 : 0 };
}
function readInstalledCandidates(configDir) {
  const dir = path5.resolve(configDir);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const record = readJsonOrNull(path5.join(dir, "plugins", "installed_plugins.json"));
  if (record && record.plugins && typeof record.plugins === "object") {
    for (const [id, entries] of Object.entries(record.plugins)) {
      if (!id.startsWith("quay@") || !Array.isArray(entries)) continue;
      const marketplace = id.slice("quay@".length);
      for (const e of entries) {
        if (!e || typeof e.installPath !== "string" || e.installPath === "") continue;
        const installPath = path5.resolve(e.installPath);
        if (seen.has(installPath)) continue;
        seen.add(installPath);
        const manifest = readManifest(installPath);
        out.push({
          id,
          marketplace,
          installPath,
          version: typeof e.version === "string" ? e.version : null,
          scope: typeof e.scope === "string" ? e.scope : null,
          manifestVersion: typeof manifest?.version === "string" ? manifest.version : null
        });
      }
    }
  }
  if (out.length > 0) return out;
  const cache = path5.join(dir, "plugins", "cache");
  let marketplaces = [];
  try {
    marketplaces = fs5.readdirSync(cache, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const mkt of marketplaces) {
    if (!mkt.isDirectory()) continue;
    const quayDir = path5.join(cache, mkt.name, "quay");
    let versions = [];
    try {
      versions = fs5.readdirSync(quayDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const v of versions) {
      if (!v.isDirectory()) continue;
      const installPath = path5.join(quayDir, v.name);
      const manifest = readManifest(installPath);
      if (manifest === null) continue;
      if (seen.has(installPath)) continue;
      seen.add(installPath);
      out.push({
        id: `quay@${mkt.name}`,
        marketplace: mkt.name,
        installPath,
        version: v.name,
        scope: null,
        manifestVersion: typeof manifest.version === "string" ? manifest.version : null
      });
    }
  }
  return out;
}
function readInstalledPackage(configDir, config, opts = {}) {
  const all = readInstalledCandidates(configDir);
  const candidates = opts.marketplace === void 0 ? all : all.filter((c) => c.marketplace === opts.marketplace);
  const why = opts.marketplace === void 0 ? "" : ` (marketplace ${JSON.stringify(opts.marketplace)})`;
  if (candidates.length === 0) {
    return {
      state: "not-evaluated",
      candidates: all,
      installPath: null,
      skillsPresent: 0,
      skillsExpected: config.skills.length,
      missing: [],
      checks: [],
      reason: `${path5.join(configDir, "plugins")} carries no installed quay package${why} \u2014 there is no install tree to read (\u26D4 an absent tree is not 0/${config.skills.length} delivered)`
    };
  }
  const chosen = candidates[candidates.length - 1];
  if (!fs5.existsSync(chosen.installPath)) {
    return {
      state: "not-evaluated",
      candidates: all,
      installPath: chosen.installPath,
      skillsPresent: 0,
      skillsExpected: config.skills.length,
      missing: [],
      checks: [],
      reason: `the host records ${chosen.id} at ${chosen.installPath}, but that path does not exist \u2014 the record and the tree disagree`
    };
  }
  const judged = verifyPackage2({ packageDir: chosen.installPath, config, selfContained: true, siblingPluginRoot: null });
  const present = (() => {
    try {
      return fs5.readdirSync(path5.join(chosen.installPath, "skills"), { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => e.name);
    } catch {
      return [];
    }
  })();
  const missing = config.skills.filter((n) => !present.includes(n));
  return {
    state: judged.state,
    candidates: all,
    installPath: chosen.installPath,
    skillsPresent: config.skills.length - missing.length,
    skillsExpected: config.skills.length,
    missing,
    checks: judged.checks,
    reason: `${config.skills.length - missing.length}/${config.skills.length} declared skills in ${chosen.id} at ${chosen.installPath}`
  };
}
function buildPackage2(opts) {
  const root = path5.resolve(opts.root);
  const layout = opts.layout ?? "repo";
  const pluginRoot = layout === "artifact" ? root : path5.join(root, "plugin");
  const outDir = path5.resolve(opts.outDir);
  if (layout === "repo") {
    const relToPlugin = path5.relative(pluginRoot, outDir);
    if (relToPlugin === "" || !relToPlugin.startsWith("..") && !path5.isAbsolute(relToPlugin)) {
      throw new Error(`--out must NOT be inside ${pluginRoot} (${outDir}); the repo tree is an INPUT \u2014 an assembled package is a different artifact`);
    }
  } else if (outDir === path5.join(pluginRoot, "codebuddy")) {
    throw new Error(`--out must not BE the artifact's source package (${outDir}); the source is an INPUT \u2014 assemble into a sibling directory (e.g. <artifact>/codebuddy-package)`);
  }
  const sourceManifest = readManifest(path5.join(pluginRoot, "codebuddy"));
  if (sourceManifest === null) throw new Error(`${path5.join(pluginRoot, "codebuddy", MANIFEST_REL)} is unreadable \u2014 the source package's identity (name/version) comes from it`);
  if (typeof sourceManifest.version !== "string" || sourceManifest.version.trim() === "") {
    throw new Error(`${path5.join(pluginRoot, "codebuddy", MANIFEST_REL)}: no "version" \u2014 the install closure compares it against the host's plugin list`);
  }
  fs5.rmSync(outDir, { recursive: true, force: true });
  fs5.mkdirSync(path5.join(outDir, "skills"), { recursive: true });
  fs5.mkdirSync(path5.join(outDir, ".codebuddy-plugin"), { recursive: true });
  for (const name of opts.config.skills) {
    const srcDir = path5.join(pluginRoot, "skills", name);
    if (!fs5.existsSync(path5.join(srcDir, "SKILL.md"))) {
      throw new Error(`declared skill ${name}: ${srcDir}/SKILL.md is absent \u2014 the declaration and the repo tree disagree (refusing to ship a package missing ${name})`);
    }
    const destDir = path5.join(outDir, "skills", name);
    fs5.cpSync(srcDir, destDir, { recursive: true, dereference: true });
    const fm = skillFrontmatter(path5.join(destDir, "SKILL.md"));
    if (fm.name !== name) throw new Error(`declared skill ${name}: copied SKILL.md frontmatter name is ${JSON.stringify(fm.name)} (canonical folders only)`);
    if (!fm.hasDescription) throw new Error(`declared skill ${name}: copied SKILL.md carries no description: line`);
  }
  const closure = deriveSkillRuntimeClosure(opts.config.skills.map((n) => path5.join(outDir, "skills", n)), opts.config.closure);
  if (closure.references === 0) {
    throw new Error(`0 runtime references derived from the ${opts.config.skills.length} copied skill(s) \u2014 an empty closure cannot judge this package (\u786C\u89C4\u5219 3b)`);
  }
  for (const rel of [...closure.required, ...closure.prePublish]) {
    const src = path5.join(pluginRoot, rel);
    let stat = null;
    try {
      stat = fs5.statSync(src);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile()) {
      throw new Error(`the repo does not carry the skill runtime file '${rel}' (looked at ${src}) \u2014 refusing to ship a package whose skill bodies point at a file it does not carry`);
    }
    const dest = path5.join(outDir, rel);
    fs5.mkdirSync(path5.dirname(dest), { recursive: true });
    fs5.copyFileSync(src, dest);
  }
  fs5.writeFileSync(path5.join(outDir, MANIFEST_REL), `${JSON.stringify({
    name: sourceManifest.name,
    version: sourceManifest.version,
    description: sourceManifest.description,
    skills: opts.config.skills.map((n) => `./skills/${n}`)
  }, null, 2)}
`, "utf8");
  const mcpText = fs5.readFileSync(path5.join(pluginRoot, "codebuddy", "mcp_config.json"), "utf8");
  fs5.writeFileSync(path5.join(outDir, ".mcp.json"), mcpText, "utf8");
  fs5.writeFileSync(path5.join(outDir, "mcp_config.json"), mcpText, "utf8");
  const marketplace = path5.join(pluginRoot, "codebuddy", ".codebuddy-plugin", "marketplace.json");
  if (fs5.existsSync(marketplace)) {
    const dest = path5.join(outDir, ".codebuddy-plugin", "marketplace.json");
    const declared = readJsonOrNull(marketplace);
    const want2 = typeof opts.marketplaceName === "string" && opts.marketplaceName !== "" ? opts.marketplaceName : null;
    if (want2 !== null && declared !== null && declared.name !== want2) {
      fs5.writeFileSync(dest, `${JSON.stringify({ ...declared, name: want2 }, null, 2)}
`, "utf8");
    } else {
      fs5.copyFileSync(marketplace, dest);
    }
  }
  const judged = verifyPackage2({
    packageDir: outDir,
    config: opts.config,
    selfContained: true,
    siblingPluginRoot: null
  });
  if (judged.exit !== 0) {
    const red = judged.checks.filter((c) => c.state !== "passed").map((c) => `${c.name}: ${c.detail}`);
    throw new Error(`the assembled package does not pass its own verify:
  - ${red.join("\n  - ")}`);
  }
  const refPattern = loadReferencePattern(opts.config.configPath);
  const refs = deriveReferenceClosure(opts.config.skills.map((n) => ({ name: n, dir: path5.join(outDir, "skills", n) })), refPattern);
  return {
    packageDir: outDir,
    skills: opts.config.skills,
    runtimeClosure: [...closure.required, ...closure.prePublish].sort(),
    references: refs.references,
    version: sourceManifest.version
  };
}
var USAGE2 = [
  "codebuddy-plugin-package \u2014 build/verify the CodeBuddy installable package",
  "",
  "usage: node --experimental-strip-types plugin/scripts/codebuddy-plugin-package.ts <verify|build> [options]",
  "",
  "  verify  --package <dir>    package to judge (default: <root>/plugin/codebuddy)",
  "  build   --out <dir>        assemble a SELF-CONTAINED package into <dir>",
  "",
  "  --root <dir>        repo root (default: this script's repo)",
  "  --hosts <file>      declaration (default: <root>/plugin/hosts.json)",
  "  --artifact-layout   --root is a PUBLISHED artifact tree (root == plugin root: skills/ +",
  "                      codebuddy/ at the top, dist-rewritten bodies) instead of a checkout",
  "  --marketplace <name> build: declare this marketplace name in the assembled package (default:",
  "                      the tracked `.codebuddy-plugin/marketplace.json` name). The CLI keys",
  "                      marketplaces by MANIFEST name, so two channels in one config dir need",
  "                      two DIFFERENT names \u2014 an `-n` alias alone makes the second one not ready.",
  "  --self-contained    judge an ASSEMBLED package: the runtime closure must resolve inside it",
  "  --json              machine-readable report",
  "",
  "Exit: 0 = every check passed \xB7 1 = at least one failed \xB7 2 = usage / unreadable input",
  "      3 = a check could not be evaluated (the reading is absent, not satisfied)"
].join("\n");
function main2(argv) {
  const parsed2 = parseArgs([process.execPath, "codebuddy-plugin-package.ts", ...argv], {
    minArgs: 0,
    usage: "<verify|build> [--package <dir>] [--out <dir>] [--root <dir>] [--hosts <file>] [--artifact-layout] [--self-contained] [--json]",
    flags: {
      package: { type: "string" },
      out: { type: "string" },
      root: { type: "string" },
      hosts: { type: "string" },
      "artifact-layout": { type: "boolean" },
      marketplace: { type: "string" },
      "self-contained": { type: "boolean" },
      json: { type: "boolean" }
    },
    help: "return",
    unknown: "reject"
  });
  if (parsed2.help) helpExit(USAGE2);
  if (parsed2.error) {
    console.error(parsed2.error);
    return 2;
  }
  const VERB = parsed2.args[0] ?? "verify";
  if (VERB !== "verify" && VERB !== "build") {
    console.error(`codebuddy-plugin-package: unknown verb ${JSON.stringify(VERB)} (expected verify|build)

${USAGE2}`);
    return 2;
  }
  const AS_JSON2 = parsed2.flags.json === true;
  const ROOT = path5.resolve(typeof parsed2.flags.root === "string" ? parsed2.flags.root : path5.join(SCRIPT_DIR2, "..", ".."));
  const LAYOUT = parsed2.flags["artifact-layout"] === true ? "artifact" : "repo";
  const PLUGIN_ROOT = LAYOUT === "artifact" ? ROOT : path5.join(ROOT, "plugin");
  const HOSTS = typeof parsed2.flags.hosts === "string" ? path5.resolve(parsed2.flags.hosts) : path5.join(PLUGIN_ROOT, "hosts.json");
  function emit2(report, exit2) {
    if (AS_JSON2) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
    } else {
      const checks = report.checks ?? [];
      console.log(`codebuddy-plugin-package \u2014 ${String(report.verb)} ${String(report.packageDir ?? report.outDir ?? "")}`);
      if (typeof report.error === "string") console.log(`  ERROR          ${String(report.error)}`);
      for (const c of checks) {
        const mark = c.state === "passed" ? "PASS" : c.state === "failed" ? "FAIL" : "NOT-EVALUATED";
        console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`);
      }
      if (report.built) {
        const b = report.built;
        console.log(`  built ${b.skills.length} skill(s), ${b.runtimeClosure.length} runtime file(s), ${b.references} references/ pointer(s), version ${b.version}`);
      }
      console.log(`
=== RESULT: ${String(report.verdict).toUpperCase()} (exit ${exit2}) ===`);
    }
    return exit2;
  }
  let config;
  try {
    config = loadConfig(HOSTS);
  } catch (err) {
    return emit2({ verb: VERB, verdict: "not-evaluated", exit: 3, hosts: HOSTS, error: err?.message ?? String(err), checks: [] }, 3);
  }
  if (VERB === "build") {
    const out = typeof parsed2.flags.out === "string" ? path5.resolve(parsed2.flags.out) : null;
    if (out === null) {
      console.error(`codebuddy-plugin-package build: --out <dir> is required (the repo's plugin/ tree is an input, never the output)

${USAGE2}`);
      return 2;
    }
    try {
      const built = buildPackage2({
        root: ROOT,
        outDir: out,
        config,
        layout: LAYOUT,
        marketplaceName: typeof parsed2.flags.marketplace === "string" ? parsed2.flags.marketplace : void 0
      });
      const judged = verifyPackage2({ packageDir: out, config, selfContained: true, siblingPluginRoot: null });
      return emit2({ verb: "build", verdict: judged.state, exit: judged.exit, hosts: HOSTS, outDir: out, packageDir: out, layout: LAYOUT, built, checks: judged.checks }, judged.exit);
    } catch (err) {
      return emit2({ verb: "build", verdict: "failed", exit: 1, hosts: HOSTS, outDir: out, layout: LAYOUT, error: err?.message ?? String(err), checks: [] }, 1);
    }
  }
  const packageDir = typeof parsed2.flags.package === "string" ? path5.resolve(parsed2.flags.package) : path5.join(PLUGIN_ROOT, "codebuddy");
  const result = verifyPackage2({
    packageDir,
    config,
    selfContained: parsed2.flags["self-contained"] === true,
    siblingPluginRoot: PLUGIN_ROOT
  });
  return emit2({ verb: "verify", verdict: result.state, exit: result.exit, hosts: HOSTS, packageDir, layout: LAYOUT, checks: result.checks }, result.exit);
}
if (isDirectEntrySafe("codebuddy-plugin-package")) process.exitCode = main2(process.argv.slice(2));

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codebuddy-plugin-channel.ts
import path7 from "node:path";
import { fileURLToPath as fileURLToPath4 } from "node:url";

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codebuddy-host-cli-lib.ts
import fs6 from "node:fs";
import path6 from "node:path";
import { spawnSync as spawnSync2 } from "node:child_process";
function resolveHostCli(candidate) {
  if (candidate.includes(path6.sep)) return fs6.existsSync(candidate) ? candidate : null;
  for (const dir of String(process.env.PATH ?? "").split(path6.delimiter)) {
    if (!dir) continue;
    const p = path6.join(dir, candidate);
    try {
      fs6.accessSync(p, fs6.constants.X_OK);
      return p;
    } catch {
    }
  }
  return null;
}
function runHostCli(bin, args, scope) {
  const r = spawnSync2(bin, args, {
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

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/codebuddy-plugin-channel.ts
var SCRIPT_DIR3 = path7.dirname(fileURLToPath4(import.meta.url));
var PLUGIN_NAME = "quay";
var RELEASE_MARKETPLACE = "quay";
var DEV_MARKETPLACE = "quay-dev";
function parsePluginList(text) {
  const rows = [];
  let current = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    const head = /^>\s*(\S+)\s*$/.exec(line);
    if (head) {
      const id = head[1];
      const at = id.lastIndexOf("@");
      current = {
        id,
        marketplace: at >= 0 ? id.slice(at + 1) : "",
        version: null,
        status: "unknown",
        scope: null
      };
      rows.push(current);
      continue;
    }
    if (current === null) continue;
    const field = /^(Version|Scope|Status):\s*(.+?)\s*$/.exec(line);
    if (!field) continue;
    if (field[1] === "Version") current.version = field[2];
    else if (field[1] === "Scope") current.scope = field[2];
    else current.status = field[2].toLowerCase();
  }
  return rows;
}
function classifyChannel(rows) {
  const ours = rows.filter((r) => r.id === PLUGIN_NAME || r.id.startsWith(`${PLUGIN_NAME}@`));
  const enabled = ours.filter((r) => r.status === "enabled");
  const summary = ours.length === 0 ? "no quay plugin row" : `quay rows: ${ours.map((r) => `${r.id}[${r.status}${r.version ? ` ${r.version}` : ""}]`).join(", ")}`;
  if (enabled.length > 1) {
    return { channel: "ambiguous", rows: ours, enabled, reason: `${enabled.length} quay channels enabled at once (${enabled.map((r) => r.id).join(", ")}) \u2014 two enabled copies load duplicated same-name skills` };
  }
  if (enabled.length === 0) {
    return { channel: "none", rows: ours, enabled, reason: `${summary}; none enabled` };
  }
  const only = enabled[0];
  const dev = /-dev$/.test(only.marketplace);
  return {
    channel: dev ? "dev" : "release",
    rows: ours,
    enabled,
    reason: `${summary}; enabled ${only.id}${only.version ? ` ${only.version}` : ""} (${dev ? "dev" : "release"} marketplace)`
  };
}
var USAGE3 = [
  "codebuddy-plugin-channel \u2014 read / switch the enabled quay channel on this CodeBuddy host",
  "",
  "usage: bash plugin/scripts/codebuddy-plugin-channel.sh --status [options]",
  "       bash plugin/scripts/codebuddy-plugin-channel.sh --dev     [--package <dir>] [options]",
  "       bash plugin/scripts/codebuddy-plugin-channel.sh --release [--artifact <dir>] [options]",
  "",
  "  --status            read the channel: release | dev | ambiguous | none | not-evaluated",
  "  --dev               install (if a source is given) + enable the DEV channel, disable the other",
  "  --release           install (if a source is given) + enable the RELEASE channel, disable the other",
  "  --package <dir>     --dev source: a package assembled from this checkout",
  "  --artifact <dir>    --release source: a published artifact dir (its codebuddy-package/ is used)",
  "  --codebuddy <path>  the CodeBuddy binary (default: $CODEBUDDY_BIN or `codebuddy` on PATH)",
  "  --config-dir <dir>  config dir (default: $CODEBUDDY_CONFIG_DIR or <home>/.codebuddy)",
  "  --home <dir>        HOME for the host CLI (default: $HOME)",
  "  --timeout <s>       per CLI call (default: 180)",
  "  --json              machine-readable verdict",
  "",
  "Exit: 0 = an unambiguous channel (release|dev|none) or a switch that took",
  "      1 = ambiguous, or a switch that could not be performed",
  "      2 = usage \xB7 3 = not-evaluated (no CLI, or the list could not be read)",
  "\u26D4 Reads/writes only the config dir you name; the operator's real ~/.codebuddy is untouched",
  "   unless you point --config-dir/--home at it deliberately."
].join("\n");
function hostScope(o) {
  return { home: o.home, configDir: o.configDir, timeoutMs: o.timeoutMs };
}
function emit(report, exit2, asJson) {
  if (asJson) process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
  else {
    for (const l of report.lines ?? []) console.log(l);
    console.log(`
=== CHANNEL: ${String(report.channel).toUpperCase()} (exit ${exit2}) ===`);
  }
  return exit2;
}
function readChannel(bin, o) {
  if (bin === null) {
    return {
      state: { channel: "not-evaluated", rows: [], enabled: [], reason: `the CodeBuddy CLI (${o.codebuddy}) is not on PATH \u2014 the enabled-channel reading cannot be taken` },
      lines: [`NOT-EVALUATED: the CodeBuddy CLI (${o.codebuddy}) is not on PATH \u2014 the enabled-channel reading cannot be taken`]
    };
  }
  const list = runHostCli(bin, ["plugin", "list"], hostScope(o));
  if (list.status !== 0) {
    return {
      state: { channel: "not-evaluated", rows: [], enabled: [], reason: `codebuddy plugin list exited ${String(list.status)}: ${list.out.split(/\r?\n/)[0] ?? ""}` },
      lines: [`NOT-EVALUATED: codebuddy plugin list exited ${String(list.status)}: ${list.out.split(/\r?\n/)[0] ?? ""}`]
    };
  }
  const state = classifyChannel(parsePluginList(list.out));
  const lines = state.rows.length === 0 ? [`PASS: ${state.reason}`] : state.rows.map((r) => `${r.status === "enabled" ? "ENABLED " : "        "} ${r.id}${r.version ? ` ${r.version}` : ""}${r.scope ? ` (${r.scope})` : ""}`);
  lines.push(`channel: ${state.channel} \u2014 ${state.reason}`);
  return { state, lines };
}
function switchTo(target, opts, bin, lines) {
  const AS_JSON2 = opts.json;
  const marketplace = target === "dev" ? DEV_MARKETPLACE : RELEASE_MARKETPLACE;
  const id = `${PLUGIN_NAME}@${marketplace}`;
  const source = target === "dev" ? opts.package : opts.artifact !== null ? path7.join(opts.artifact, "codebuddy-package") : null;
  if (bin === null) {
    lines.push(`FAIL: the CodeBuddy CLI (${opts.codebuddy}) is not on PATH \u2014 nothing can be switched`);
    return emit({ channel: "not-evaluated", action: target, lines }, 3, AS_JSON2);
  }
  let installed = parsePluginList(runHostCli(bin, ["plugin", "list"], hostScope(opts)).out).some((r) => r.id === id);
  if (!installed && source !== null) {
    const mk = runHostCli(bin, ["plugin", "marketplace", "add", source, "-n", marketplace], hostScope(opts));
    lines.push(`${mk.status === 0 ? "PASS" : "FAIL"}: plugin marketplace add ${source} -n ${marketplace} (exit ${String(mk.status)}) ${mk.out.trim().split(/\r?\n/).slice(-1)[0] ?? ""}`);
    if (mk.status !== 0 || /✘|failed to add|error:/i.test(mk.out)) return emit({ channel: "not-evaluated", action: target, lines }, 1, AS_JSON2);
    const ins = runHostCli(bin, ["plugin", "install", "-s", "user", id], hostScope(opts));
    lines.push(`${ins.status === 0 && !/failed to install|✘/i.test(ins.out) ? "PASS" : "FAIL"}: plugin install -s user ${id} (exit ${String(ins.status)}) ${ins.out.trim().split(/\r?\n/).slice(-1)[0] ?? ""}`);
    installed = parsePluginList(runHostCli(bin, ["plugin", "list"], hostScope(opts)).out).some((r) => r.id === id);
  }
  if (!installed) {
    lines.push(`FAIL: ${id} is not installed, so there is nothing to switch to. Install it first: ${target === "dev" ? "--dev --package <built package dir>" : "--release --artifact <published artifact dir>"}`);
    return emit({ channel: "none", action: target, lines }, 1, AS_JSON2);
  }
  const en = runHostCli(bin, ["plugin", "enable", id], hostScope(opts));
  lines.push(`${en.status === 0 ? "PASS" : "FAIL"}: plugin enable ${id} (exit ${String(en.status)})`);
  if (en.status !== 0) return emit({ channel: "not-evaluated", action: target, lines }, 1, AS_JSON2);
  const after = parsePluginList(runHostCli(bin, ["plugin", "list"], hostScope(opts)).out);
  for (const row of after) {
    if (row.status !== "enabled" || row.id === id) continue;
    const dis = runHostCli(bin, ["plugin", "disable", row.id], hostScope(opts));
    lines.push(`${dis.status === 0 ? "PASS" : "FAIL"}: plugin disable ${row.id} (exit ${String(dis.status)})`);
  }
  const reread = readChannel(bin, opts);
  lines.push(`re-read: ${reread.state.reason}`);
  const ok = reread.state.channel === target;
  if (!ok) lines.push(`FAIL: expected channel ${target} after the switch, read ${reread.state.channel}`);
  return emit({ channel: reread.state.channel, action: target, rows: reread.state.rows, lines }, ok ? 0 : 1, AS_JSON2);
}
function main3(argv) {
  const parsed2 = parseArgs([process.execPath, "codebuddy-plugin-channel.ts", ...argv], {
    minArgs: 0,
    usage: "(--status | --dev | --release) [--package <dir>] [--artifact <dir>] [--codebuddy <path>] [--config-dir <dir>] [--home <dir>] [--timeout <s>] [--json]",
    flags: {
      status: { type: "boolean" },
      dev: { type: "boolean" },
      release: { type: "boolean" },
      package: { type: "string" },
      artifact: { type: "string" },
      codebuddy: { type: "string" },
      "config-dir": { type: "string" },
      home: { type: "string" },
      timeout: { type: "string" },
      json: { type: "boolean" }
    },
    help: "return",
    unknown: "reject"
  });
  if (parsed2.help) helpExit(USAGE3);
  if (parsed2.error) {
    console.error(parsed2.error);
    return 2;
  }
  const verbs = [parsed2.flags.status === true, parsed2.flags.dev === true, parsed2.flags.release === true].filter(Boolean).length;
  if (verbs !== 1) {
    console.error(`codebuddy-plugin-channel: name exactly ONE of --status | --dev | --release (got ${verbs})

${USAGE3}`);
    return 2;
  }
  const home = typeof parsed2.flags.home === "string" ? path7.resolve(parsed2.flags.home) : process.env.HOME || "";
  const o = {
    status: parsed2.flags.status === true,
    dev: parsed2.flags.dev === true,
    release: parsed2.flags.release === true,
    package: typeof parsed2.flags.package === "string" ? path7.resolve(parsed2.flags.package) : null,
    artifact: typeof parsed2.flags.artifact === "string" ? path7.resolve(parsed2.flags.artifact) : null,
    codebuddy: typeof parsed2.flags.codebuddy === "string" ? parsed2.flags.codebuddy : process.env.CODEBUDDY_BIN || "codebuddy",
    configDir: path7.resolve(
      typeof parsed2.flags["config-dir"] === "string" ? parsed2.flags["config-dir"] : process.env.CODEBUDDY_CONFIG_DIR || path7.join(home, ".codebuddy")
    ),
    home,
    timeoutMs: Number(typeof parsed2.flags.timeout === "string" ? parsed2.flags.timeout : 180) * 1e3,
    json: parsed2.flags.json === true
  };
  const AS_JSON2 = o.json;
  const bin = resolveHostCli(o.codebuddy);
  const lines = [`codebuddy: ${bin ?? "<absent>"}, config dir: ${o.configDir}`];
  if (o.status) {
    const read = readChannel(bin, o);
    lines.push(...read.lines);
    const exit2 = read.state.channel === "not-evaluated" ? 3 : read.state.channel === "ambiguous" ? 1 : 0;
    return emit({ channel: read.state.channel, rows: read.state.rows, reason: read.state.reason, lines }, exit2, AS_JSON2);
  }
  return switchTo(o.dev ? "dev" : "release", o, bin, lines);
}
if (isDirectEntrySafe("codebuddy-plugin-channel")) process.exitCode = main3(process.argv.slice(2));

// .tmp-dist-publish-worktrees/publish-G1vs2E/scripts/host-doctor.ts
var USAGE4 = [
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
if (parsed.help) helpExit(USAGE4);
if (parsed.error) {
  console.error(parsed.error);
  process.exit(2);
}
var AS_JSON = parsed.flags.json === true;
var WORKSPACE = path8.resolve(typeof parsed.flags.workspace === "string" ? parsed.flags.workspace : process.cwd());
var HOME = path8.resolve(typeof parsed.flags.home === "string" ? parsed.flags.home : process.env.HOME || os2.homedir());
var ONLY = typeof parsed.flags.host === "string" ? parsed.flags.host : null;
function readText(file) {
  try {
    return fs7.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}
function exists(file) {
  try {
    fs7.accessSync(file);
    return true;
  } catch {
    return false;
  }
}
function isDir(file) {
  try {
    return fs7.statSync(file).isDirectory();
  } catch {
    return false;
  }
}
function expandHome(p) {
  return p.startsWith("~/") ? path8.join(HOME, p.slice(2)) : p;
}
function dirNames(dir) {
  try {
    return fs7.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => e.name).sort();
  } catch {
    return [];
  }
}
function run(cmd, args, opts = {}) {
  const r = spawnSync3(cmd, args, {
    cwd: opts.cwd || WORKSPACE,
    encoding: "utf8",
    timeout: opts.timeoutMs ?? 15e3,
    env: opts.env ? { ...process.env, ...opts.env } : process.env
  });
  if (r.error) return null;
  return { ok: r.status === 0, out: `${r.stdout || ""}${r.stderr || ""}` };
}
function which(cmd) {
  const dirs = (process.env.PATH || "").split(path8.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path8.join(dir, cmd);
    try {
      fs7.accessSync(candidate, fs7.constants.X_OK);
      if (fs7.statSync(candidate).isFile()) return true;
    } catch {
    }
  }
  return false;
}
var IS_DEV_WORKSPACE = exists(path8.join(WORKSPACE, "plugin", "hosts.json"));
var HOSTS_JSON = readJsonOrNull(path8.join(import.meta.dirname, "..", "hosts.json"));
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
  for (const root of [WORKSPACE, path8.join(import.meta.dirname, "..", "..")]) {
    const f = path8.join(root, "plugin", "skills", name, "SKILL.md");
    if (exists(f)) return f;
  }
  return null;
}
function stableDistVersion() {
  const dist = path8.join(HOME, ".local", "share", "quay", "quay.js");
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
  const proj = readJsonOrNull(path8.join(WORKSPACE, ".claude", "settings.json"));
  const local = readJsonOrNull(path8.join(WORKSPACE, ".claude", "settings.local.json"));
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
    const skills = dirNames(path8.join(installPath, "skills"));
    readings.installedSkills = skills;
    const want2 = allSkillNames().sort();
    const missing = want2.filter((s) => !skills.includes(s));
    checks.push(missing.length === 0 && skills.every((s) => want2.includes(s)) ? { name: "claude.installedSkillsMatch", state: "passed", detail: `${skills.length} skills == declared ${want2.length}` } : { name: "claude.installedSkillsMatch", state: "failed", detail: `installed ${skills.length} vs declared ${want2.length}; missing=${JSON.stringify(missing)}; extra=${JSON.stringify(skills.filter((s) => !want2.includes(s)))}` });
    const mcp = path8.join(installPath, ".mcp.json");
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
  const workspaceConfig = path8.join(WORKSPACE, h?.mcp?.projectConfig || ".codex/config.toml");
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
  const manifest = readJsonOrNull(path8.join(pluginDir, ".codex-plugin", "plugin.json"));
  readings.installedVersion = manifest?.version ?? null;
  if (!manifest) {
    checks.push({ name: "codex.installedPackage", state: "not-evaluated", detail: `no installed package at ${pluginDir}` });
  } else {
    checks.push({ name: "codex.installedPackage", state: "passed", detail: `quay ${manifest.version} at ${pluginDir}` });
    const skills = dirNames(path8.join(pluginDir, "skills"));
    const want2 = portableNames().map(packageName).sort();
    const missing = want2.filter((s) => !skills.includes(s));
    const extra = skills.filter((s) => !want2.includes(s));
    readings.installedSkills = skills;
    checks.push(missing.length === 0 && extra.length === 0 ? { name: "codex.installedSkillsMatch", state: "passed", detail: `${skills.length} skills == declared ${want2.length}` } : { name: "codex.installedSkillsMatch", state: "failed", detail: `installed ${skills.length} vs declared ${want2.length}; missing=${JSON.stringify(missing)}; extra=${JSON.stringify(extra)}` });
    const mcp = readJsonOrNull(path8.join(pluginDir, ".mcp.json"));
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
        const cwdDir = cwd ? path8.resolve(WORKSPACE, cwd) : null;
        checks.push(cwdDir && isDir(cwdDir) ? { name: "codex.devWorkspaceCwd", state: "passed", detail: `cwd=${cwd} resolves to ${cwdDir}` } : { name: "codex.devWorkspaceCwd", state: "failed", detail: cwd ? `cwd=${cwd} does not resolve to a directory (${cwdDir})` : "no cwd declared \u2014 the repo-root-relative args[0] resolves against the session cwd instead" });
      } else {
        checks.push(hasCommand ? { name: "codex.consumerProjectMcp", state: "failed", detail: `consumer project declares its own command/args (${JSON.stringify(args)}); user-space plugin should supply the server \u2014 keep only cwd + default_tools_approval_mode` } : { name: "codex.consumerProjectMcp", state: "passed", detail: "project-scoped [mcp_servers.quay] carries only the allowed keys (cwd / default_tools_approval_mode) \u2014 no server re-declaration (the shape `quay init` lays when no user-level MCP is detected)" });
        checks.push(!cwd ? { name: "codex.workspaceCwd", state: "passed", detail: "no project-scoped cwd (the user-level plugin supplies the server)" } : isDir(path8.resolve(WORKSPACE, cwd)) ? { name: "codex.workspaceCwd", state: "passed", detail: `cwd=${cwd} resolves to ${path8.resolve(WORKSPACE, cwd)}` } : { name: "codex.workspaceCwd", state: "failed", detail: `cwd=${cwd} does not resolve to a directory` });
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
  const dist = path8.join(HOME, ".local", "share", "quay", "quay.js");
  const mcp = readJsonOrNull(userMcp);
  const entry = mcp?.mcpServers?.quay;
  const arg0 = entry?.args?.[0];
  readings.userMcp = userMcp;
  readings.userMcpArg0 = arg0 ?? null;
  const devEntry = mcp?.mcpServers?.["quay-dev"];
  const devDistRel = String((h?.devWorkspace?.mcpArgs || ["plugin/vendor/quay/dist/quay.js", "mcp"])[0]);
  const devDist = path8.resolve(WORKSPACE, devDistRel);
  const registrationPath = (e) => {
    const a = e?.args?.[0];
    return typeof a === "string" && a ? path8.resolve(expandHome(a)) : null;
  };
  const releaseActive = Boolean(entry) && entry.disabled !== true;
  const devActive = Boolean(devEntry) && devEntry.disabled !== true;
  const channel = !mcp ? "not-evaluated" : releaseActive && devActive ? "ambiguous" : devActive ? registrationPath(devEntry) === devDist ? "dev" : "dev-other" : releaseActive ? registrationPath(entry) === path8.resolve(dist) ? "release" : "release-other" : "none";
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
  } else if (path8.resolve(expandHome(String(arg0))) !== path8.resolve(dist)) {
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
  const installedPath = listedPath && isDir(expandHome(listedPath)) ? path8.resolve(expandHome(listedPath)) : path8.join(pluginsDir, "quay");
  const agyManifest = readJsonOrNull(path8.join(installedPath, "plugin.json"));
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
  const pluginSkills = dirNames(path8.join(HOME, ".gemini", "config", "plugins", "quay", "skills"));
  const workspaceSkills = dirNames(path8.join(WORKSPACE, ".agents", "skills"));
  readings.pluginSkills = pluginSkills;
  readings.workspaceSkills = workspaceSkills;
  const want2 = portableNames().sort();
  if (pluginSkills.length === 0) {
    const pkgDir = path8.join(HOME, ".gemini", "config", "plugins", "quay");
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
  const declaredConfig = path8.resolve(expandHome(String(h?.mcp?.config ?? "~/.codebuddy/.mcp.json")));
  const configFile = envDir ? path8.join(path8.resolve(envDir), ".mcp.json") : declaredConfig;
  const dist = path8.join(HOME, ".local", "share", "quay", "quay.js");
  readings.configDirEnv = envKey;
  readings.configDirEnvValue = envDir ? path8.resolve(envDir) : null;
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
    const resolved = path8.resolve(expandHome(arg0));
    readings.resolvedArgv0 = resolved;
    if (!exists(resolved)) {
      checks.push({ name: "codebuddy.userMcp", state: "failed", detail: `quay args[0]=${arg0} does not resolve (${resolved})` });
    } else if (resolved === path8.resolve(dist)) {
      checks.push({ name: "codebuddy.userMcp", state: "passed", detail: `user-level quay -> the stable dist ${arg0} (${foreign.length} other entr${foreign.length === 1 ? "y" : "ies"} preserved)` });
    } else {
      checks.push({ name: "codebuddy.userMcp", state: "passed", detail: `user-level quay -> ${arg0} (readable; NOT the stable dist ${dist} \u2014 recorded as a reading, not a red)` });
    }
  }
  const cliPresent = which("codebuddy");
  readings.cliPresent = cliPresent;
  const cliEnv = { HOME, CODEBUDDY_CONFIG_DIR: path8.dirname(configFile) };
  const ver = cliPresent ? run("codebuddy", ["--version"], { cwd: WORKSPACE, timeoutMs: 2e4, env: cliEnv }) : null;
  readings.codebuddyVersion = ver ? ver.out.trim().split(/\r?\n/)[0] : null;
  if (!cliPresent) {
    checks.push({ name: "codebuddy.liveMcpList", state: "not-evaluated", detail: "codebuddy CLI absent \u2014 a missing client is not a pass" });
  } else {
    const list = run("codebuddy", ["mcp", "list"], { cwd: WORKSPACE, timeoutMs: 3e4, env: cliEnv });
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
  let pkgConfig = null;
  try {
    pkgConfig = loadConfig(path8.join(import.meta.dirname, "..", "hosts.json"));
  } catch (err) {
    readings.codebuddyPackageError = String(err?.message ?? err);
  }
  if (!cliPresent) {
    checks.push({ name: "codebuddy.skills", state: "not-evaluated", detail: "codebuddy CLI absent \u2014 a missing client is not a pass (the installed package cannot be judged)" });
  } else if (pkgConfig === null) {
    checks.push({ name: "codebuddy.skills", state: "not-evaluated", detail: `the declaration's portableSkills could not be read: ${String(readings.codebuddyPackageError)}` });
  } else {
    const installed = readInstalledPackage(path8.dirname(configFile), pkgConfig);
    readings.codebuddyInstalled = installed.installPath;
    readings.codebuddySkillCount = `${installed.skillsPresent}/${installed.skillsExpected}`;
    if (installed.installPath === null) {
      checks.push({ name: "codebuddy.skills", state: "not-evaluated", detail: installed.reason });
    } else if (installed.missing.length > 0 || installed.checks.some((c) => c.state === "failed")) {
      const red = installed.checks.filter((c) => c.state === "failed").map((c) => `${c.name}: ${c.detail}`);
      const named = installed.missing.length > 0 ? `MISSING: ${installed.missing.join(" ")}` : "";
      checks.push({ name: "codebuddy.skills", state: "failed", detail: `${installed.reason}${named ? ` \u2014 ${named}` : ""}${red.length ? ` \u2014 ${red.join(" | ")}` : ""}` });
    } else {
      const closures = installed.checks.filter((c) => c.name.startsWith("package."));
      const closureText = closures.map((c) => `${c.name}=${c.state}`).join(" ");
      checks.push({ name: "codebuddy.skills", state: "passed", detail: `${installed.reason}; package judgements \u2014 ${closureText}` });
    }
  }
  if (!cliPresent) {
    checks.push({ name: "codebuddy.channel", state: "not-evaluated", detail: "codebuddy CLI absent \u2014 the enabled-channel reading cannot be taken" });
  } else {
    const pluginList = run("codebuddy", ["plugin", "list"], { cwd: WORKSPACE, timeoutMs: 3e4, env: cliEnv });
    if (!pluginList) {
      checks.push({ name: "codebuddy.channel", state: "not-evaluated", detail: "`codebuddy plugin list` could not be executed" });
    } else {
      const chan = classifyChannel(parsePluginList(pluginList.out));
      readings.codebuddyChannel = chan.channel;
      readings.codebuddyChannelRows = chan.rows;
      checks.push(chan.channel === "ambiguous" ? { name: "codebuddy.channel", state: "failed", detail: `${chan.reason} \u2014 run codebuddy-plugin-channel.sh --release (or --dev) to leave exactly one enabled` } : { name: "codebuddy.channel", state: "passed", detail: chan.reason });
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
