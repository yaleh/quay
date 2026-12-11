#!/usr/bin/env node
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/codex-plugin-package.ts
import fs3 from "node:fs";
import os from "node:os";
import path4 from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/fs-walk.ts
import fs from "node:fs";
import path from "node:path";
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
  if (!fs.existsSync(root)) return out;
  const isVisible = (abs, isDir) => {
    if (!visible || !visibleDirs) return true;
    const rel = path.relative(visible.root, abs).split(path.sep).join("/");
    return isDir ? visibleDirs.has(rel) : visible.paths.has(rel);
  };
  const record = (abs) => {
    out.push(absolute ? abs : path.relative(root, abs).split(path.sep).join("/"));
  };
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      let isDir;
      if (entryKind === "dirent") {
        isDir = e.isDirectory();
      } else {
        try {
          isDir = fs.statSync(path.join(dir, e.name)).isDirectory();
        } catch {
          continue;
        }
      }
      if (prune && prune(e.name, isDir)) continue;
      const abs = path.join(dir, e.name);
      if (!isVisible(abs, isDir)) continue;
      if (isDir) {
        if (depth < maxDepth) walk(abs, depth + 1);
        continue;
      }
      const ext = path.extname(e.name);
      if (!include || include(e.name, ext, entryKind === "dirent" ? e : null)) record(abs);
    }
  };
  walk(root, 1);
  return wantSort ? out.sort() : out;
}

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/gate-script-base.ts
import path2 from "node:path";
function isDirectEntry(importMeta, argv1, expectedBase) {
  void importMeta;
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path2.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}
function isDirectEntrySafe(expectedBase) {
  try {
    return isDirectEntry(void 0, void 0, expectedBase);
  } catch {
    return false;
  }
}

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/repo-root.ts
import fs2 from "node:fs";
import path3 from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
var MAX_DEPTH = 16;
function isProviderRootShape(dir) {
  if (fs2.existsSync(path3.join(dir, ".quay", "config.yml"))) return true;
  return fs2.existsSync(path3.join(dir, "package.json")) && fs2.existsSync(path3.join(dir, "plugin")) && fs2.existsSync(path3.join(dir, "scripts", "test.sh"));
}
function repoRoot(startDir = path3.dirname(fileURLToPath(import.meta.url)), opts = {}) {
  let dir = path3.resolve(startDir);
  for (let i = 0; i < MAX_DEPTH; i++) {
    if (opts.strict) {
      if (isProviderRootShape(dir)) return dir;
    } else {
      const hasPkg = fs2.existsSync(path3.join(dir, "package.json"));
      if (hasPkg && fs2.existsSync(path3.join(dir, "plugin")) && fs2.existsSync(path3.join(dir, "scripts", "test.sh"))) {
        return dir;
      }
      if (hasPkg && fs2.existsSync(path3.join(dir, ".quay", "config.yml"))) {
        return dir;
      }
      if (fs2.existsSync(path3.join(dir, ".git"))) {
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

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/codex-plugin-package.ts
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
      if (!fs3.statSync(root).isDirectory()) continue;
    } catch {
      continue;
    }
    skills++;
    for (const file of walkFiles(root, { absolute: true, entryKind: "stat", sort: false })) {
      if (!SKILL_TEXT_RE.test(file)) continue;
      let text;
      try {
        text = fs3.readFileSync(file, "utf8");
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
      fs3.accessSync(path4.join(rootDir, rel));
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
    raw = fs3.readFileSync(configPath, "utf8");
  } catch (err) {
    throw new NotEvaluated("hosts-json-unreadable", `${configPath} unreadable: ${err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new NotEvaluated("hosts-json-unparsable", `${configPath} is not JSON: ${err.message}`);
  }
  if (!Array.isArray(parsed.portableSkills) || parsed.portableSkills.length === 0) {
    throw new NotEvaluated("hosts-json-no-portable-skills", `${configPath}: portableSkills must be a non-empty array (it IS the Codex include set)`);
  }
  const include = parsed.portableSkills.map((entry, i) => {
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
  if (parsed.hostOnlySkills === null || typeof parsed.hostOnlySkills !== "object" || Array.isArray(parsed.hostOnlySkills)) {
    throw new NotEvaluated("hosts-json-no-host-only-skills", `${configPath}: hostOnlySkills must be an object (it is what carries the exclusion reasons)`);
  }
  const exclude = Object.entries(parsed.hostOnlySkills).map(([name, reason]) => {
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
  const rootSkills = parsed.hosts?.codex?.skills?.packageRoot;
  if (typeof rootSkills !== "string" || rootSkills.trim() === "") {
    throw new NotEvaluated("hosts-json-no-codex-package-root", `${configPath}: hosts.codex.skills.packageRoot must be a non-empty string`);
  }
  const codexMcpSource = parsed.hosts?.codex?.mcp?.packageMcp;
  if (typeof codexMcpSource !== "string" || codexMcpSource.trim() === "") {
    throw new NotEvaluated("hosts-json-no-codex-mcp-source", `${configPath}: hosts.codex.mcp.packageMcp must be a non-empty string`);
  }
  const closure = loadClosurePatterns(parsed, configPath);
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
      if (fs3.statSync(c).isFile()) return c;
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
    raw = fs3.readFileSync(file, "utf8");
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
  const text = fs3.readFileSync(skillFile, "utf8");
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
  fs3.rmSync(outDir, { recursive: true, force: true });
  fs3.mkdirSync(path4.join(outDir, config.packageRootSkills), { recursive: true });
  fs3.mkdirSync(path4.join(outDir, ".codex-plugin"), { recursive: true });
  const skills = [];
  for (const entry of config.include) {
    const srcDir = path4.join(artifactRoot, "skills", entry.source);
    const srcSkill = path4.join(srcDir, "SKILL.md");
    if (!fs3.existsSync(srcSkill)) {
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
    fs3.cpSync(srcDir, destDir, { recursive: true });
    const destSkill = path4.join(destDir, "SKILL.md");
    if (entry.name !== entry.source) {
      const text = fs3.readFileSync(destSkill, "utf8");
      const rewritten = text.replace(/^name:\s*\S+\s*$/m, `name: ${entry.name}`);
      if (rewritten === text) {
        throw new Error(`include ${entry.name}: could not rewrite the frontmatter "name:" line in ${destSkill}`);
      }
      fs3.writeFileSync(destSkill, rewritten, "utf8");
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
      stat = fs3.statSync(src);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile()) {
      throw new Error(
        `the artifact is missing the skill runtime file '${rel2}' referenced by the portable skills (looked at ${src}) \u2014 refusing to ship a package whose skill bodies point at a file it does not carry`
      );
    }
    const dest = path4.join(outDir, rel2);
    fs3.mkdirSync(path4.dirname(dest), { recursive: true });
    fs3.copyFileSync(src, dest);
  }
  const excludedAbsent = [];
  for (const ex of config.exclude) {
    const landed = path4.join(outDir, config.packageRootSkills, ex.name);
    if (fs3.existsSync(landed)) {
      throw new Error(
        `excluded skill ${ex.name} landed in the package anyway (source ${path4.join(artifactRoot, "skills", ex.name)}) \u2014 it is declared excluded because: ${ex.reason}`
      );
    }
    excludedAbsent.push(ex.name);
  }
  if (fs3.existsSync(path4.join(outDir, ".codex-plugin", "skills"))) {
    throw new Error(`refusing to write ${outDir}/.codex-plugin/skills \u2014 codex does not read that directory (skills belong in the package root)`);
  }
  fs3.writeFileSync(path4.join(outDir, ".codex-plugin", "plugin.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  const mcpBody = JSON.stringify(mcp, null, 2) + "\n";
  fs3.writeFileSync(path4.join(outDir, ".mcp.json"), mcpBody, "utf8");
  fs3.writeFileSync(path4.join(outDir, ".codex-plugin", ".mcp.json"), mcpBody, "utf8");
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
  if (!fs3.existsSync(skillsDir)) {
    failures.push(`${skillsDir} missing \u2014 the package carries no skills at its root`);
  } else {
    const present = fs3.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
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
  if (fs3.existsSync(skillsDir)) {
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
    if (!fs3.existsSync(p)) {
      failures.push(`${p} missing (a codex-form .mcp.json must be present at the package root AND its source location)`);
      continue;
    }
    try {
      failures.push(...validateCodexMcp(readJsonFile(p, "package-mcp-unreadable"), p));
    } catch (err) {
      failures.push(`${p}: ${err.message}`);
    }
  }
  if (fs3.existsSync(path4.join(packageDir, ".codex-plugin", "skills"))) {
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
  if (!fs3.existsSync(distJs)) {
    throw new NotEvaluated("dist-root-has-no-dist", `${distRoot} carries no vendor/quay/dist/quay.js \u2014 the stable dist would not be synced from the artifact under test`);
  }
  requireCodex(packageDir);
  const mktRoot = path4.join(codexHome, "quay-marketplace");
  const dest = path4.join(mktRoot, "plugins", "quay");
  fs3.mkdirSync(path4.join(mktRoot, ".agents", "plugins"), { recursive: true });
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
  if (fs3.existsSync(marketplaceJson)) {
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
    fs3.writeFileSync(marketplaceJson, JSON.stringify(desiredMarketplace, null, 2) + "\n", "utf8");
  }
  const configToml = path4.join(codexHome, "config.toml");
  const section = `[marketplaces.${marketplace}]`;
  const existingToml = fs3.existsSync(configToml) ? fs3.readFileSync(configToml, "utf8") : "";
  if (!existingToml.split("\n").some((l) => l.trim() === section)) {
    const prefix = existingToml.length > 0 && !existingToml.endsWith("\n") ? "\n" : "";
    fs3.appendFileSync(configToml, `${prefix}
${section}
source_type = "local"
source = "${mktRoot}"
`, "utf8");
  }
  if (failures.length > 0) return { readings: emptyReadings(packageDir, codexHome, marketplace, version), failures };
  fs3.rmSync(dest, { recursive: true, force: true });
  fs3.mkdirSync(path4.dirname(dest), { recursive: true });
  fs3.cpSync(packageDir, dest, { recursive: true });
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
      return JSON.parse(fs3.readFileSync(installedMcp, "utf8"))?.mcpServers?.quay?.args?.[0];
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
      const parsed = JSON.parse(list.stdout);
      const installed = Array.isArray(parsed.installed) ? parsed.installed : [];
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
  if (!fs3.existsSync(cacheSkillsDir)) {
    failures.push(`installed cache root ${cacheSkillsDir} is missing \u2014 the install did not land where codex reads skills`);
  } else {
    cacheSkills = fs3.readdirSync(cacheSkillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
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
      const parsed = JSON.parse(mcpList.stdout);
      mcpNames = (Array.isArray(parsed) ? parsed : []).map((s) => s?.name).filter((n) => typeof n === "string");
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
  if (fs3.existsSync(claudeRoot)) {
    const versions = fs3.readdirSync(claudeRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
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
      if (fs3.statSync(c).isFile()) return c;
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
export {
  NotEvaluated,
  buildPackage,
  deriveSkillRuntimeClosure,
  extractRenderedQuaySkills,
  installPackage,
  loadClosurePatterns,
  loadSkillsConfig,
  missingRuntimeFiles,
  readJsonFile,
  resolveConfigPath,
  validateCodexMcp,
  verifyPackage
};
