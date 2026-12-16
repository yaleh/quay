#!/usr/bin/env node
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/registry-bare-filename-scan.ts
import fs3 from "node:fs";
import os from "node:os";
import path4 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/source-text-lib.ts
function stripComments(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    if (src[i] === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (src[i] === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
    } else {
      out += src[i];
      i++;
    }
  }
  return out;
}
function lineOf(src, idx) {
  let line = 1;
  for (let i = 0; i < idx && i < src.length; i++) if (src[i] === "\n") line++;
  return line;
}
function snippetOf(src, idx, maxLen = Infinity) {
  let start = idx;
  while (start > 0 && src[start - 1] !== "\n") start--;
  let end = idx;
  while (end < src.length && src[end] !== "\n") end++;
  const line = src.slice(start, end).trim();
  return line.length > maxLen ? `${line.slice(0, maxLen - 3)}...` : line;
}
function maskComments(src) {
  const mask = new Uint8Array(src.length);
  let i = 0;
  const n = src.length;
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
        if (src[i] !== "\n") mask[i] = 1;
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
      i++;
      while (i < n) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        if (src[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (c === "#") {
      mask[i] = 1;
      i++;
      while (i < n && src[i] !== "\n") {
        mask[i] = 1;
        i++;
      }
      continue;
    }
    i++;
  }
  return mask;
}
function codeOnlyText(src) {
  const mask = maskComments(src);
  const chars = [];
  for (let i = 0; i < src.length; i++) {
    chars.push(mask[i] === 1 ? " " : src[i]);
  }
  return chars.join("");
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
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
function nonEmptyLines(s) {
  return s.split("\n").map((x) => x.trim()).filter((x) => x.length > 0);
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
function flagValue(argv, name) {
  const idx = argv.indexOf(name);
  return idx === -1 ? void 0 : argv[idx + 1];
}
function isDirectEntry(importMeta, argv1, expectedBase) {
  void importMeta;
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/repo-root.ts
import fs from "node:fs";
import path2 from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
var MAX_DEPTH = 16;
function isProviderRootShape(dir) {
  if (fs.existsSync(path2.join(dir, ".quay", "config.yml"))) return true;
  return fs.existsSync(path2.join(dir, "package.json")) && fs.existsSync(path2.join(dir, "plugin")) && fs.existsSync(path2.join(dir, "scripts", "test.sh"));
}
function repoRoot(startDir = path2.dirname(fileURLToPath(import.meta.url)), opts = {}) {
  let dir = path2.resolve(startDir);
  for (let i = 0; i < MAX_DEPTH; i++) {
    if (opts.strict) {
      if (isProviderRootShape(dir)) return dir;
    } else {
      const hasPkg = fs.existsSync(path2.join(dir, "package.json"));
      if (hasPkg && fs.existsSync(path2.join(dir, "plugin")) && fs.existsSync(path2.join(dir, "scripts", "test.sh"))) {
        return dir;
      }
      if (hasPkg && fs.existsSync(path2.join(dir, ".quay", "config.yml"))) {
        return dir;
      }
      if (fs.existsSync(path2.join(dir, ".git"))) {
        return dir;
      }
    }
    const parent = path2.dirname(dir);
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

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/fs-walk.ts
import fs2 from "node:fs";
import path3 from "node:path";
var EXEC_EXTENSIONS = /* @__PURE__ */ new Set([".ts", ".sh", ".mjs", ".js", ".cjs", ".bash"]);
var SCRIPTS_DIR_REL = "plugin/scripts";
function listScriptBasenames(root) {
  const dir = path3.join(root, SCRIPTS_DIR_REL);
  if (!fs2.existsSync(dir)) return [];
  return fs2.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && EXEC_EXTENSIONS.has(path3.extname(e.name))).map((e) => e.name).sort();
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/registry-bare-filename-scan.ts
var __dirname = path4.dirname(fileURLToPath2(import.meta.url));
var DEFAULT_ROOT = repoRoot();
var DEAD_SET_RESULT_REL = "docs/analysis/dead-set-recomputed.json";
var KNOWN_SAMPLE = "supervisor-bus-identity.sh";
var KNOWN_SAMPLE_CARRIER = "plugin/scripts/quay-deliver.ts";
var SELF_BASENAME = path4.basename(fileURLToPath2(import.meta.url));
var EXCLUDED_CARRIER_BASENAMES = /* @__PURE__ */ new Set(["capability-catalog-declarations.json", SELF_BASENAME]);
var TEST_FILE_RE = /\.test\.(mjs|ts|cjs|js)$/;
var SKIP_DIR_NAMES = /* @__PURE__ */ new Set([
  ".git",
  "node_modules",
  ".quay",
  ".archguard",
  "worktrees",
  "dist",
  "vendor",
  "archive",
  "docs",
  "measurements",
  "experiments",
  "packages",
  "tasks",
  ".claude",
  "fixtures"
]);
var REGISTRY_NAME_RE = /registry|manifest|deliver|allowlist|exempt|catalog|members|inventory/i;
var CODE_CARRIER_EXTENSIONS = /* @__PURE__ */ new Set([".ts", ".mjs", ".js", ".sh"]);
function extractBareFilenameLiterals(src, knownNames) {
  const mask = maskComments(src);
  const out = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c === "`") {
      i++;
      while (i < n) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        if (src[i] === "`") {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if ((c === '"' || c === "'") && mask[i] !== 1) {
      const q = c;
      const start = i;
      i++;
      let value = "";
      let closed = false;
      while (i < n) {
        if (src[i] === "\\") {
          value += src[i] + (src[i + 1] ?? "");
          i += 2;
          continue;
        }
        if (src[i] === q) {
          closed = true;
          i++;
          break;
        }
        value += src[i];
        i++;
      }
      if (closed && knownNames.has(value)) {
        out.push({ value, line: lineOf(src, start), snippet: snippetOf(src, start) });
      }
      continue;
    }
    i++;
  }
  return out;
}
function extractJsonBareFilenames(text, knownNames) {
  const out = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    if (text[i] === '"') {
      const start = i;
      i++;
      let value = "";
      let closed = false;
      while (i < n) {
        if (text[i] === "\\") {
          value += text[i] + (text[i + 1] ?? "");
          i += 2;
          continue;
        }
        if (text[i] === '"') {
          closed = true;
          i++;
          break;
        }
        value += text[i];
        i++;
      }
      if (closed && knownNames.has(value)) {
        out.push({ value, line: lineOf(text, start), snippet: snippetOf(text, start) });
      }
      continue;
    }
    i++;
  }
  return out;
}
function dirContainsSkip(root, fullDir) {
  const rel = path4.relative(root, fullDir);
  return rel.split(path4.sep).some((seg) => SKIP_DIR_NAMES.has(seg));
}
function listFiles(root, exts) {
  const out = [];
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs3.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path4.join(current, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (!SKIP_DIR_NAMES.has(e.name) && !dirContainsSkip(root, full)) stack.push(full);
      } else if (e.isFile() && exts.has(path4.extname(e.name))) {
        out.push(full);
      }
    }
  }
  return out.sort();
}
function listCarrierFiles(root) {
  const jsonFiles = listFiles(root, /* @__PURE__ */ new Set([".json"])).filter((f) => {
    const rel = path4.relative(root, f).split(path4.sep).join("/");
    const base = path4.basename(f);
    if (EXCLUDED_CARRIER_BASENAMES.has(base)) return false;
    if (rel === "package.json" || rel === "package-lock.json" || rel === "tsconfig.json") return false;
    return true;
  });
  const codeFiles = listFiles(root, CODE_CARRIER_EXTENSIONS).filter((f) => {
    const base = path4.basename(f);
    if (EXCLUDED_CARRIER_BASENAMES.has(base)) return false;
    if (TEST_FILE_RE.test(base)) return false;
    return REGISTRY_NAME_RE.test(base);
  });
  return [...jsonFiles, ...codeFiles].sort();
}
function scanCarrier(relFile, text, knownNames) {
  const isJson = relFile.endsWith(".json");
  const hits = isJson ? extractJsonBareFilenames(text, knownNames) : extractBareFilenameLiterals(text, knownNames);
  const out = [];
  for (const h of hits) {
    out.push({
      script: h.value,
      carrier: { file: relFile, line: h.line, snippet: h.snippet }
    });
  }
  return out;
}
function scanBareFilenameRefs(root) {
  const basenames = listScriptBasenames(root);
  const known = new Set(basenames);
  const carriers = listCarrierFiles(root);
  const byScript = /* @__PURE__ */ new Map();
  for (const abs of carriers) {
    const rel = path4.relative(root, abs).split(path4.sep).join("/");
    let text;
    try {
      text = fs3.readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    for (const hit of scanCarrier(rel, text, known)) {
      if (rel === `${SCRIPTS_DIR_REL}/${hit.script}`) continue;
      const list = byScript.get(hit.script) ?? [];
      list.push(hit.carrier);
      byScript.set(hit.script, list);
    }
  }
  const refs = [...byScript.entries()].map(([script, carriers2]) => ({ script, carriers: carriers2 })).sort((a, b) => a.script.localeCompare(b.script));
  const referencedScripts = refs.map((r) => r.script).sort();
  const extraRefs = collectExtraRefs(root, basenames);
  const allReferencedScripts = [.../* @__PURE__ */ new Set([...referencedScripts, ...extraRefs.map((r) => r.script)])].sort();
  return {
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    root,
    scriptCount: basenames.length,
    carrierCount: carriers.length,
    refs,
    referencedScripts,
    extraRefs,
    allReferencedScripts
  };
}
function stripQuotedContent(command) {
  let out = "";
  let i = 0;
  const n = command.length;
  while (i < n) {
    const c = command[i];
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      i++;
      while (i < n && command[i] !== q) {
        out += command[i];
        i++;
      }
      i++;
      continue;
    }
    out += c;
    i++;
  }
  return out.replace(/\s+/g, " ");
}
var EXECUTORS = /* @__PURE__ */ new Set([
  "node",
  "nodejs",
  "bun",
  "deno",
  "python",
  "python3",
  "ruby",
  "perl",
  "php",
  "bash",
  "sh",
  "dash",
  "zsh",
  "ksh",
  "fish",
  "tsx",
  "ts-node",
  "source"
]);
var WRAPPERS = /* @__PURE__ */ new Set(["env", "timeout", "sudo", "command", "exec", "nice", "nohup", "setsid", "stdbuf"]);
var INLINE_CODE_FLAGS = {
  node: /* @__PURE__ */ new Set(["-e", "--eval", "-p", "--print", "--input-type"]),
  nodejs: /* @__PURE__ */ new Set(["-e", "--eval", "-p", "--print", "--input-type"]),
  python: /* @__PURE__ */ new Set(["-c"]),
  python3: /* @__PURE__ */ new Set(["-c"]),
  bash: /* @__PURE__ */ new Set(["-c", "--command"]),
  sh: /* @__PURE__ */ new Set(["-c"]),
  dash: /* @__PURE__ */ new Set(["-c"]),
  zsh: /* @__PURE__ */ new Set(["-c"])
};
function basenameOf(token) {
  const t = token.replace(/^\.\//, "");
  return t.split("/").pop() ?? t;
}
function commandExecutesScript(command, script) {
  const cleaned = stripQuotedContent(command);
  for (const raw of cleaned.split(/(?:;|&&|\|\||\||\(|\)|\n)/)) {
    const argv = raw.trim().split(/\s+/).filter(Boolean);
    if (!argv.length) continue;
    let i = 0;
    while (i < argv.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i])) i++;
    let prog = argv[i] ?? "";
    let rest = argv.slice(i + 1);
    if (WRAPPERS.has(prog)) {
      let j = 0;
      while (j < rest.length) {
        const t = rest[j];
        if (t.startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t) || /^\d+(\.\d+)?$/.test(t)) {
          j++;
          continue;
        }
        break;
      }
      prog = rest[j] ?? "";
      rest = rest.slice(j + 1);
    }
    if (prog && basenameOf(prog) === script) return true;
    if (EXECUTORS.has(prog)) {
      const flags = INLINE_CODE_FLAGS[prog];
      if (flags && rest.some((a) => flags.has(a))) continue;
      for (const a of rest) if (basenameOf(a) === script) return true;
    }
  }
  return false;
}
function enumerateTranscriptFiles(sessionsDir) {
  const out = [];
  if (!fs3.existsSync(sessionsDir)) return out;
  for (const f of fs3.readdirSync(sessionsDir)) {
    if (f.endsWith(".jsonl")) out.push(path4.join(sessionsDir, f));
  }
  for (const d of fs3.readdirSync(sessionsDir)) {
    const sub = path4.join(sessionsDir, d, "subagents");
    let st;
    try {
      st = fs3.statSync(sub);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    try {
      for (const f of fs3.readdirSync(sub)) {
        if (f.endsWith(".jsonl")) out.push(path4.join(sub, f));
      }
    } catch {
    }
    const wf = path4.join(sub, "workflows");
    try {
      if (!fs3.statSync(wf).isDirectory()) continue;
      for (const run of fs3.readdirSync(wf)) {
        const runDir = path4.join(wf, run);
        let runSt;
        try {
          runSt = fs3.statSync(runDir);
        } catch {
          continue;
        }
        if (!runSt.isDirectory()) continue;
        try {
          for (const f of fs3.readdirSync(runDir)) {
            if (f.endsWith(".jsonl")) out.push(path4.join(runDir, f));
          }
        } catch {
        }
      }
    } catch {
    }
  }
  return out.sort();
}
function countExecutions(sessionsDir, since, until, scripts) {
  const counts = /* @__PURE__ */ new Map();
  for (const s of scripts) counts.set(s, 0);
  if (!fs3.existsSync(sessionsDir)) return counts;
  const sinceMs = Date.parse(since);
  for (const f of enumerateTranscriptFiles(sessionsDir)) {
    try {
      if (fs3.statSync(f).mtimeMs < sinceMs) continue;
    } catch {
      continue;
    }
    let content;
    try {
      content = fs3.readFileSync(f, "utf8");
    } catch {
      continue;
    }
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let rec;
      try {
        rec = JSON.parse(trimmed);
      } catch {
        continue;
      }
      const ts = rec?.timestamp;
      if (!ts || ts < since || ts >= until) continue;
      if (rec?.type !== "assistant") continue;
      const blocks = rec?.message?.content;
      if (!Array.isArray(blocks)) continue;
      for (const blk of blocks) {
        if (blk?.type !== "tool_use") continue;
        if (blk.name === "Bash" && typeof blk?.input?.command === "string") {
          for (const s of scripts) {
            if (commandExecutesScript(blk.input.command, s)) counts.set(s, (counts.get(s) ?? 0) + 1);
          }
        }
      }
    }
  }
  return counts;
}
function walkSourceFiles(root) {
  return listFiles(root, /* @__PURE__ */ new Set([".ts", ".mjs", ".js", ".sh", ".md", ".yml", ".yaml"]));
}
var IMPORT_SPEC_RE = /(?:import\s*\(\s*|require\s*\(\s*|from\s*|import\s*)(['"])([^'"]+)\1/g;
function extractModuleSpecifiers(cleaned) {
  const out = [];
  let m;
  IMPORT_SPEC_RE.lastIndex = 0;
  while ((m = IMPORT_SPEC_RE.exec(cleaned)) !== null) out.push(m[2]);
  return out;
}
var scriptAbsCache = /* @__PURE__ */ new Map();
function scriptAbsPath(root, script) {
  const key = root + ":" + script;
  let v = scriptAbsCache.get(key);
  if (v === void 0) {
    v = path4.join(root, SCRIPTS_DIR_REL, script);
    scriptAbsCache.set(key, v);
  }
  return v;
}
function buildAbsToScript(root, scripts) {
  const m = /* @__PURE__ */ new Map();
  for (const s of scripts) m.set(path4.resolve(root, SCRIPTS_DIR_REL, s), s);
  return m;
}
var PATH_REF_RE = /plugin\/scripts\/([A-Za-z0-9._-]+)/g;
var DIRNAME_JOIN_RE = /path\.join\(\s*__dirname\s*,\s*(['"])([A-Za-z0-9._-]+)\1\s*\)/g;
var SCRIPT_DIR_REF_RE = /(?:\$\{SCRIPT_DIR\}\/|\$SCRIPT_DIR\/)([A-Za-z0-9][A-Za-z0-9._-]*)/g;
var KERNEL_SIBLING_RE = /resolveKernelSibling\(\s*(['"])([A-Za-z0-9._-]+)\1\s*\)/g;
var KERNEL_PLUGIN_SCRIPTS_RE = /resolveKernelPluginRoot\(\s*\)\s*,\s*(['"])scripts\1\s*,\s*(['"])([A-Za-z0-9._-]+)\2/g;
var EXTRA_KIND_SAMPLES = [
  { script: "suite-slot-lib.sh", carrier: "scripts/test.sh", kind: "source-builtin" },
  { script: "loadbearing-test-gate.ts", carrier: "plugin/test/plugin-packaging.test.mjs", kind: "test-pin" },
  { script: "anti-gaming-guard.sh", carrier: ".quay/config.yml", kind: "config-gate" },
  { script: "drivable-workspace-check.sh", carrier: "plugin/scripts/drivable-workspace-check.ts", kind: "wrapper-delegate" }
];
var SOURCE_BUILTIN_RE = /(?:^|[;&|()\s])(?:source|\.)\s+(?:["'])?[^"'\s;&|()]*plugin\/scripts\/([A-Za-z0-9._-]+)/g;
var CONFIG_GATE_RE = /(?:script|command):\s*"[^"\n]*plugin\/scripts\/([A-Za-z0-9._-]+)/g;
function scanSourceBuiltinRefs(rel, text, scriptSet) {
  const ext = path4.extname(rel);
  const cleaned = ext === ".md" || ext === ".yml" || ext === ".yaml" ? text : codeOnlyText(text);
  const out = [];
  SOURCE_BUILTIN_RE.lastIndex = 0;
  let m;
  while ((m = SOURCE_BUILTIN_RE.exec(cleaned)) !== null) {
    if (!scriptSet.has(m[1])) continue;
    const nameIdx = cleaned.indexOf(m[1], m.index);
    out.push({
      script: m[1],
      carrier: { file: rel, line: lineOf(cleaned, nameIdx), snippet: snippetOf(cleaned, nameIdx) },
      kind: "source-builtin"
    });
  }
  return out;
}
function scanTestPinRefs(rel, text, scriptSet) {
  return extractBareFilenameLiterals(text, scriptSet).map((hit) => ({
    script: hit.value,
    carrier: { file: rel, line: hit.line, snippet: hit.snippet },
    kind: "test-pin"
  }));
}
function scanConfigGateRefs(rel, text, scriptSet) {
  const cleaned = text.split("\n").map((l) => /^\s*#/.test(l) ? "" : l).join("\n");
  const out = [];
  CONFIG_GATE_RE.lastIndex = 0;
  let m;
  while ((m = CONFIG_GATE_RE.exec(cleaned)) !== null) {
    if (!scriptSet.has(m[1])) continue;
    out.push({
      script: m[1],
      carrier: { file: rel, line: lineOf(cleaned, m.index), snippet: snippetOf(cleaned, m.index) },
      kind: "config-gate"
    });
  }
  return out;
}
function collectExtraRefs(root, scripts) {
  const out = [];
  const scriptSet = new Set(scripts);
  const add = (script, carrierFile, line, snippet, kind) => {
    if (!scriptSet.has(script)) return;
    out.push({ script, carrier: { file: carrierFile, line, snippet }, kind });
  };
  for (const abs of walkSourceFiles(root)) {
    const base = path4.basename(abs);
    if (EXCLUDED_CARRIER_BASENAMES.has(base)) continue;
    if (TEST_FILE_RE.test(base)) continue;
    const rel = path4.relative(root, abs).split(path4.sep).join("/");
    let text;
    try {
      text = fs3.readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    out.push(...scanSourceBuiltinRefs(rel, text, scriptSet));
  }
  const testDir = path4.join(root, "plugin", "test");
  if (fs3.existsSync(testDir)) {
    for (const abs of listFiles(testDir, /* @__PURE__ */ new Set([".mjs", ".ts", ".cjs", ".js"]))) {
      const rel = path4.relative(root, abs).split(path4.sep).join("/");
      let text;
      try {
        text = fs3.readFileSync(abs, "utf8");
      } catch {
        continue;
      }
      out.push(...scanTestPinRefs(rel, text, scriptSet));
    }
  }
  const cfgPath = path4.join(root, ".quay", "config.yml");
  if (fs3.existsSync(cfgPath)) {
    let cfg = "";
    try {
      cfg = fs3.readFileSync(cfgPath, "utf8");
    } catch {
    }
    out.push(...scanConfigGateRefs(".quay/config.yml", cfg, scriptSet));
  }
  const byBase = /* @__PURE__ */ new Map();
  for (const s of scripts) {
    const ext = path4.extname(s);
    if (ext !== ".sh" && ext !== ".ts") continue;
    const base = s.slice(0, -ext.length);
    const e = byBase.get(base) ?? {};
    if (ext === ".sh") e.sh = s;
    else e.ts = s;
    byBase.set(base, e);
  }
  for (const pair of byBase.values()) {
    if (!pair.sh || !pair.ts) continue;
    const shRel = path4.relative(root, scriptAbsPath(root, pair.sh)).split(path4.sep).join("/");
    const tsRel = path4.relative(root, scriptAbsPath(root, pair.ts)).split(path4.sep).join("/");
    let shText = "";
    try {
      shText = fs3.readFileSync(scriptAbsPath(root, pair.sh), "utf8");
    } catch {
      continue;
    }
    const shCleaned = codeOnlyText(shText);
    if (!shCleaned.includes(pair.ts)) continue;
    const idx = shCleaned.indexOf(pair.ts);
    const line = lineOf(shCleaned, idx);
    const snippet = snippetOf(shCleaned, idx);
    add(pair.ts, shRel, line, snippet, "wrapper-delegate");
    add(pair.sh, tsRel, 1, `wrapper-delegate pair: ${pair.sh} \u21C4 ${pair.ts}`, "wrapper-delegate");
  }
  const seen = /* @__PURE__ */ new Set();
  return out.filter((r) => {
    const k = `${r.script}|${r.carrier.file}|${r.kind}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).sort((a, b) => a.script.localeCompare(b.script) || a.kind.localeCompare(b.kind) || a.carrier.file.localeCompare(b.carrier.file));
}
function buildReferenceMap(root, scripts, bareRefs, includeBare, extraRefs = []) {
  const referrers = /* @__PURE__ */ new Map();
  const scriptSet = new Set(scripts);
  for (const s of scripts) referrers.set(s, /* @__PURE__ */ new Set());
  const absToScript = buildAbsToScript(root, scripts);
  for (const abs of walkSourceFiles(root)) {
    const base = path4.basename(abs);
    if (EXCLUDED_CARRIER_BASENAMES.has(base)) continue;
    if (TEST_FILE_RE.test(base)) continue;
    const ext = path4.extname(abs);
    let text;
    try {
      text = fs3.readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    if (ext === ".ts" || ext === ".mjs" || ext === ".js") {
      const cleaned = stripComments(text);
      for (const spec of extractModuleSpecifiers(cleaned)) {
        if (!spec.startsWith(".") && !spec.startsWith("/")) continue;
        const base2 = spec.startsWith("/") ? path4.join(root, spec.slice(1)) : path4.resolve(path4.dirname(abs), spec);
        for (const cand of [base2, `${base2}.ts`, `${base2}.tsx`, `${base2}.mjs`, `${base2}.js`, `${base2}.cjs`]) {
          const s = absToScript.get(path4.resolve(cand));
          if (s !== void 0) {
            if (path4.resolve(abs) !== scriptAbsPath(root, s)) referrers.get(s).add(abs);
            break;
          }
        }
      }
    }
    const cleanedCode = ext === ".md" || ext === ".yml" || ext === ".yaml" ? text : codeOnlyText(text);
    let m;
    PATH_REF_RE.lastIndex = 0;
    while ((m = PATH_REF_RE.exec(cleanedCode)) !== null) {
      const s = m[1];
      if (scriptSet.has(s) && path4.resolve(abs) !== scriptAbsPath(root, s)) referrers.get(s).add(abs);
    }
    const isCode = ext === ".ts" || ext === ".mjs" || ext === ".js" || ext === ".sh";
    if (isCode && path4.dirname(path4.relative(root, abs)).split(path4.sep).join("/") === SCRIPTS_DIR_REL) {
      let dm;
      DIRNAME_JOIN_RE.lastIndex = 0;
      while ((dm = DIRNAME_JOIN_RE.exec(cleanedCode)) !== null) {
        const s = dm[2];
        if (scriptSet.has(s) && path4.resolve(abs) !== scriptAbsPath(root, s)) referrers.get(s).add(abs);
      }
      SCRIPT_DIR_REF_RE.lastIndex = 0;
      while ((dm = SCRIPT_DIR_REF_RE.exec(cleanedCode)) !== null) {
        const s = dm[1];
        if (scriptSet.has(s) && path4.resolve(abs) !== scriptAbsPath(root, s)) referrers.get(s).add(abs);
      }
      KERNEL_SIBLING_RE.lastIndex = 0;
      while ((dm = KERNEL_SIBLING_RE.exec(cleanedCode)) !== null) {
        const s = dm[2];
        if (scriptSet.has(s) && path4.resolve(abs) !== scriptAbsPath(root, s)) referrers.get(s).add(abs);
      }
      KERNEL_PLUGIN_SCRIPTS_RE.lastIndex = 0;
      while ((dm = KERNEL_PLUGIN_SCRIPTS_RE.exec(cleanedCode)) !== null) {
        const s = dm[3];
        if (scriptSet.has(s) && path4.resolve(abs) !== scriptAbsPath(root, s)) referrers.get(s).add(abs);
      }
    }
  }
  if (includeBare) {
    for (const ref of bareRefs) {
      for (const c of ref.carriers) {
        const carrierAbs = path4.resolve(root, c.file);
        if (carrierAbs !== scriptAbsPath(root, ref.script)) referrers.get(ref.script).add(carrierAbs);
      }
    }
  }
  for (const r of extraRefs) {
    const carrierAbs = path4.resolve(root, r.carrier.file);
    if (carrierAbs !== scriptAbsPath(root, r.script)) referrers.get(r.script).add(carrierAbs);
  }
  return { referrers };
}
function isDeliverySurfaceFile(root, abs) {
  const rel = path4.relative(root, abs).split(path4.sep).join("/");
  return rel.startsWith("plugin/skills/") || rel.startsWith("plugin/workflows/") || rel.startsWith(".claude/workflows/") || rel.startsWith(".github/workflows/") || rel.startsWith("packages/") || rel === "orchestration/manager-tick-core.md" || rel === "orchestration/orchestrator-tick-core.md" || rel === "orchestration/fast-mode-tick-core.md" || rel.startsWith("plugin/loop/") || rel.endsWith(".json");
}
function computeKept(root, scripts, executed, bareRefs, includeBare, extraRefs = []) {
  const { referrers } = buildReferenceMap(root, scripts, bareRefs, includeBare, extraRefs);
  const scriptSet = new Set(scripts);
  const kept = /* @__PURE__ */ new Set();
  for (const s of scripts) if ((executed.get(s) ?? 0) > 0) kept.add(s);
  for (const r of extraRefs) if (r.kind !== "wrapper-delegate") kept.add(r.script);
  for (const s of scripts) {
    for (const f of referrers.get(s) ?? []) {
      if (!scriptSet.has(path4.basename(f)) && isDeliverySurfaceFile(root, f)) {
        kept.add(s);
        break;
      }
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const s of scripts) {
      if (kept.has(s)) continue;
      for (const f of referrers.get(s) ?? []) {
        const fb = path4.basename(f);
        if (scriptSet.has(fb) && kept.has(fb)) {
          kept.add(s);
          changed = true;
          break;
        }
      }
    }
  }
  return kept;
}
function recomputeDeadSet(root, sessionsDir, since, until, bareRefs, extraRefs = []) {
  const scripts = listScriptBasenames(root);
  const executed = countExecutions(sessionsDir, since, until, scripts);
  const keptBefore = computeKept(root, scripts, executed, bareRefs, false, extraRefs);
  const keptAfter = computeKept(root, scripts, executed, bareRefs, true, extraRefs);
  const deadBefore = scripts.filter((s) => !keptBefore.has(s)).sort();
  const deadAfter = scripts.filter((s) => !keptAfter.has(s)).sort();
  const bareByScript = /* @__PURE__ */ new Map();
  for (const ref of bareRefs) bareByScript.set(ref.script, ref);
  const extracted = deadBefore.filter((s) => bareByScript.has(s)).map((s) => bareByScript.get(s));
  return {
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    root,
    sessionsDir,
    method: "SPEC \xA712d (\u4E09\u5929\u96F6\u6267\u884C \u2227 \u65E0\u751F\u4EA7\u8C03\u7528\u8005) + \xA712e \u4F20\u9012\u95ED\u5305\uFF08\u8865 source/./\u6D4B\u8BD5\u5B58\u5728\u6027\u9489/config gate \u6CE8\u518C/wrapper-delegate \u56DB\u7C7B\u5F15\u7528\uFF09+ \xA712f \u88F8\u6587\u4EF6\u540D\u8FB9",
    executionDataSource: "manual 3-layer transcript census (AC4 method b; not runtime-usage-inventory.ts)",
    window: {
      since,
      until,
      hours: Math.round((Date.parse(until) - Date.parse(since)) / 36e5)
    },
    universe: scripts.length,
    before: { deadCount: deadBefore.length, dead: deadBefore },
    after: { deadCount: deadAfter.length, dead: deadAfter },
    extractedByBareFilenameScan: extracted
  };
}
var DELTA_BASE_CANDIDATES = ["develop", "origin/develop", "main", "origin/main", "master"];
var DELTA_SOURCE_EXTS = /* @__PURE__ */ new Set([".ts", ".mjs", ".js", ".sh", ".md", ".yml", ".yaml"]);
var ROOT_JSON_NON_CARRIERS = /* @__PURE__ */ new Set(["package.json", "package-lock.json", "tsconfig.json"]);
function resolveDeltaBase(root) {
  for (const ref of DELTA_BASE_CANDIDATES) {
    const r = git(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    const sha = r.stdout.trim();
    if (r.status === 0 && sha) return { ref, sha };
  }
  return null;
}
function collectDeltaFiles(root, base) {
  const diff = git(root, ["diff", "--name-only", `${base}...HEAD`]);
  if (diff.status !== 0) {
    return {
      ok: false,
      files: [],
      committed: 0,
      untracked: 0,
      error: diff.stderr.trim() || `git diff exit ${diff.status}`
    };
  }
  const committed = nonEmptyLines(diff.stdout);
  const un = git(root, ["ls-files", "--others", "--exclude-standard"]);
  const untracked = un.status === 0 ? nonEmptyLines(un.stdout) : [];
  const files = [...new Set([...committed, ...untracked].map(normalizeRepoRel))].filter(Boolean).sort();
  return { ok: true, files, committed: committed.length, untracked: untracked.length };
}
function normalizeRepoRel(p) {
  return String(p).replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
}
var EXIT_NOT_EVALUATED = 3;
function isDeltaScanObject(relFile) {
  const p = normalizeRepoRel(relFile);
  if (!p) return false;
  if (p === ".quay/config.yml") return true;
  const segs = p.split("/");
  const base = segs[segs.length - 1] ?? "";
  if (EXCLUDED_CARRIER_BASENAMES.has(base)) return false;
  if (segs.slice(0, -1).some((s) => SKIP_DIR_NAMES.has(s))) return false;
  const ext = path4.extname(base);
  if (ext === ".json") return !ROOT_JSON_NON_CARRIERS.has(p);
  if (CODE_CARRIER_EXTENSIONS.has(ext)) return true;
  return DELTA_SOURCE_EXTS.has(ext);
}
function scanDeltaObjects(root, relFiles) {
  const scripts = listScriptBasenames(root);
  const known = new Set(scripts);
  const byScript = /* @__PURE__ */ new Map();
  const extraRefs = [];
  const scannedFiles = [];
  const addRef = (script, carrier) => {
    const list = byScript.get(script) ?? [];
    list.push(carrier);
    byScript.set(script, list);
  };
  for (const raw of [...relFiles].map(normalizeRepoRel).sort()) {
    if (!isDeltaScanObject(raw)) continue;
    let text;
    try {
      text = fs3.readFileSync(path4.join(root, raw), "utf8");
    } catch {
      continue;
    }
    scannedFiles.push(raw);
    const base = path4.basename(raw);
    const ext = path4.extname(base);
    const isTestPin = TEST_FILE_RE.test(base) && raw.startsWith("plugin/test/");
    const isJsonCarrier = ext === ".json" && !ROOT_JSON_NON_CARRIERS.has(raw);
    const isCodeCarrier = CODE_CARRIER_EXTENSIONS.has(ext) && !TEST_FILE_RE.test(base) && REGISTRY_NAME_RE.test(base);
    if (isJsonCarrier || isCodeCarrier) {
      for (const hit of scanCarrier(raw, text, known)) {
        if (raw === `${SCRIPTS_DIR_REL}/${hit.script}`) continue;
        addRef(hit.script, hit.carrier);
      }
    }
    if (isTestPin) extraRefs.push(...scanTestPinRefs(raw, text, known));
    if (!TEST_FILE_RE.test(base) && ext !== ".json") {
      extraRefs.push(...scanSourceBuiltinRefs(raw, text, known));
    }
    if (raw === ".quay/config.yml") extraRefs.push(...scanConfigGateRefs(raw, text, known));
    if (path4.dirname(raw) === SCRIPTS_DIR_REL && ext === ".sh") {
      const tsName = `${base.slice(0, -3)}.ts`;
      if (known.has(tsName) && codeOnlyText(text).includes(tsName)) {
        extraRefs.push({
          script: tsName,
          carrier: { file: raw, line: 1, snippet: `wrapper-delegate pair: ${base} \u21C4 ${tsName}` },
          kind: "wrapper-delegate"
        });
      }
    }
  }
  const refs = [...byScript.entries()].map(([script, carriers]) => ({ script, carriers })).sort((a, b) => a.script.localeCompare(b.script));
  const allReferencedScripts = [
    .../* @__PURE__ */ new Set([...refs.map((r) => r.script), ...extraRefs.map((r) => r.script)])
  ].sort();
  return { scannedFiles, refs, extraRefs, allReferencedScripts };
}
function runDeltaCanaries(knownNames) {
  const out = [];
  const carrierText = `export const MEMBERS = [{ name: "canary", file: "${KNOWN_SAMPLE}", kind: "bash" }];
`;
  const carrierHits = scanCarrier("plugin/scripts/__delta-canary-manifest.ts", carrierText, knownNames).filter((h) => h.script === KNOWN_SAMPLE);
  out.push({
    name: "bare-carrier",
    ok: carrierHits.length === 1,
    detail: carrierHits.length === 1 ? `${KNOWN_SAMPLE} found in a synthetic manifest carrier (line ${carrierHits[0].carrier.line})` : `synthetic manifest carrier yielded ${carrierHits.length} hit(s) \u2014 the collector or the script universe is broken, not "no such ref"`
  });
  const pinHits = extractBareFilenameLiterals(`assertExists("${KNOWN_SAMPLE}");
`, knownNames).filter((h) => h.value === KNOWN_SAMPLE);
  out.push({
    name: "test-pin",
    ok: pinHits.length === 1,
    detail: pinHits.length === 1 ? `${KNOWN_SAMPLE} found in a synthetic test-pin (line ${pinHits[0].line})` : `synthetic test-pin yielded ${pinHits.length} hit(s) \u2014 the collector or the script universe is broken, not "no such ref"`
  });
  return out;
}
function evaluateDelta(root, baseArg) {
  const started = Date.now();
  const universe = listScriptBasenames(root);
  const canaries = runDeltaCanaries(new Set(universe));
  const shell = (v) => ({
    ...v,
    canaries,
    elapsedMs: Date.now() - started
  });
  const empty = {
    violations: [],
    refCount: 0,
    extraRefCount: 0,
    deadCount: null,
    scannedFiles: [],
    changedFiles: 0,
    committed: 0,
    untracked: 0
  };
  if (universe.length === 0) {
    return shell({ ...empty, state: "not-evaluated", reason: `no plugin/scripts universe under ${root}`, base: null, baseSha: null });
  }
  let baseRef;
  let baseSha;
  if (baseArg && baseArg.trim()) {
    const r = git(root, ["rev-parse", "--verify", "--quiet", `${baseArg.trim()}^{commit}`]);
    const sha = r.stdout.trim();
    if (r.status !== 0 || !sha) {
      return shell({ ...empty, state: "not-evaluated", reason: `base "${baseArg}" is not a resolvable commit`, base: baseArg, baseSha: null });
    }
    baseRef = baseArg.trim();
    baseSha = sha;
  } else {
    const b = resolveDeltaBase(root);
    if (!b) {
      return shell({
        ...empty,
        state: "not-evaluated",
        reason: `no base ref among [${DELTA_BASE_CANDIDATES.join(", ")}] resolves in this tree`,
        base: null,
        baseSha: null
      });
    }
    baseRef = b.ref;
    baseSha = b.sha;
  }
  const delta = collectDeltaFiles(root, baseRef);
  if (!delta.ok) {
    return shell({
      ...empty,
      state: "not-evaluated",
      reason: `git diff against ${baseRef} failed: ${delta.error}`,
      base: baseRef,
      baseSha
    });
  }
  const scan = scanDeltaObjects(root, delta.files);
  const counts = {
    changedFiles: delta.files.length,
    committed: delta.committed,
    untracked: delta.untracked,
    scannedFiles: scan.scannedFiles,
    refCount: scan.refs.length,
    extraRefCount: scan.extraRefs.length
  };
  if (scan.scannedFiles.length === 0) {
    return shell({
      ...empty,
      ...counts,
      state: "not-applicable",
      reason: `none of the ${delta.files.length} changed file(s) is a scan object`,
      base: baseRef,
      baseSha
    });
  }
  const brokenCanaries = canaries.filter((c) => !c.ok);
  if (brokenCanaries.length > 0) {
    return shell({
      ...empty,
      ...counts,
      state: "fail",
      reason: `delta predicate canary failed (${brokenCanaries.map((c) => `${c.name}: ${c.detail}`).join("; ")})`,
      base: baseRef,
      baseSha
    });
  }
  const resultPath = path4.join(root, DEAD_SET_RESULT_REL);
  if (!fs3.existsSync(resultPath)) {
    return shell({ ...empty, ...counts, state: "not-evaluated", reason: `${DEAD_SET_RESULT_REL} absent (dead-set not yet recomputed)`, base: baseRef, baseSha });
  }
  let deadSet;
  try {
    deadSet = JSON.parse(fs3.readFileSync(resultPath, "utf8"));
  } catch {
    return shell({ ...empty, ...counts, state: "not-evaluated", reason: `${DEAD_SET_RESULT_REL} unparseable`, base: baseRef, baseSha });
  }
  const dead = new Set(deadSet.after?.dead ?? []);
  const violations = [];
  for (const ref of scan.refs) {
    for (const c of ref.carriers) {
      if (dead.has(ref.script)) violations.push({ script: ref.script, kind: "bare-carrier", carrier: c });
    }
  }
  for (const r of scan.extraRefs) {
    if (dead.has(r.script)) violations.push({ script: r.script, kind: r.kind, carrier: r.carrier });
  }
  return shell({
    ...counts,
    state: violations.length > 0 ? "fail" : "pass",
    reason: violations.length > 0 ? "referenced script(s) in the dead set" : "no delta reference is in the dead set",
    deadCount: (deadSet.after?.dead ?? []).length,
    violations,
    base: baseRef,
    baseSha
  });
}
function formatDeltaVerdict(v) {
  const head = `base=${v.base ?? "\u2205"}${v.baseSha ? `@${v.baseSha.slice(0, 8)}` : ""} changed=${v.changedFiles}(committed=${v.committed} untracked=${v.untracked}) scanned=${v.scannedFiles.length} refs=${v.refCount} extra=${v.extraRefCount} ms=${v.elapsedMs}`;
  if (v.state === "pass") {
    return `PASS: delta bare-filename scan ${head} \u2014 no delta reference is in the dead set (after=${v.deadCount})`;
  }
  if (v.state === "not-applicable") {
    return `not-applicable: delta bare-filename scan ${head} \u2014 ${v.reason}; NOT a pass (nothing was judged)`;
  }
  if (v.state === "not-evaluated") {
    return `NOT-EVALUATED: delta bare-filename scan ${head} \u2014 ${v.reason}`;
  }
  const lines = [`RED: delta bare-filename scan ${head} \u2014 ${v.reason}`];
  for (const x of v.violations) {
    lines.push(`  ${x.script}  \u2190 [${x.kind}] ${x.carrier.file}:${x.carrier.line}  ${x.carrier.snippet}`);
  }
  return lines.join("\n");
}
function usage() {
  return `registry-bare-filename-scan.ts \u2014 AC156 \u88F8\u6587\u4EF6\u540D\u5F15\u7528\u626B\u63CF + \u6B7B\u96C6\u91CD\u7B97
usage:
  node --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts [--scan] [--root <dir>] [--json]
  node --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --dead-set [--root <dir>] [--sessions-dir <dir>] [--since <iso>] [--until <iso>] [--write <path>] [--json]
  node --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check [--root <dir>]
  node --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check-delta [<base>] [--root <dir>] [--json]
      (scoped gate: judge ONLY the references carried by the files this change touched; four readings \u2014
       pass exit 0 / fail exit 1 / not-applicable exit 3 / not-evaluated exit 3)
`;
}
function printScan(result) {
  const lines = [];
  lines.push(`registry-bare-filename-scan: ${result.refs.length} script(s) referenced by bare filename in ${result.carrierCount} carrier(s) (universe ${result.scriptCount})`);
  for (const ref of result.refs) {
    lines.push(`  ${ref.script}  \u2190 ${ref.carriers.length} carrier(s)`);
    for (const c of ref.carriers.slice(0, 3)) {
      lines.push(`      ${c.file}:${c.line}  ${c.snippet}`);
    }
    if (ref.carriers.length > 3) lines.push(`      \u2026 (+${ref.carriers.length - 3} more)`);
  }
  const sample = result.refs.find((r) => r.script === KNOWN_SAMPLE);
  if (sample) {
    lines.push(`known-sample ${KNOWN_SAMPLE}: ${sample.carriers.length} hit(s)`);
    for (const c of sample.carriers.slice(0, 3)) lines.push(`  ${c.file}:${c.line}  ${c.snippet}`);
  } else {
    lines.push(`known-sample ${KNOWN_SAMPLE}: 0 hits \u2014 \u5224\u8C13\u8BCD\u5199\u9519\uFF0C\u26D4 \u4E0D\u5224\u300C\u65E0\u6B64\u7C7B\u5F15\u7528\u300D`);
  }
  return lines.join("\n");
}
function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(usage());
    return 0;
  }
  const root = path4.resolve(flagValue(argv, "--root") ?? DEFAULT_ROOT);
  const json = argv.includes("--json");
  const mode = argv.includes("--check-delta") ? "check-delta" : argv.includes("--check") ? "check" : argv.includes("--dead-set") ? "dead-set" : "scan";
  if (mode === "check-delta") {
    const rawBase = flagValue(argv, "--check-delta");
    const baseArg = rawBase && !rawBase.startsWith("--") && rawBase.trim() !== "" ? rawBase.trim() : void 0;
    const verdict = evaluateDelta(root, baseArg);
    const code = verdict.state === "pass" ? 0 : verdict.state === "fail" ? 1 : EXIT_NOT_EVALUATED;
    const text = formatDeltaVerdict(verdict);
    if (json) process.stdout.write(`${JSON.stringify(verdict, null, 2)}
`);
    else if (verdict.state === "pass") process.stdout.write(`${text}
`);
    else process.stderr.write(`${text}
`);
    return code;
  }
  if (mode === "scan") {
    const result2 = scanBareFilenameRefs(root);
    if (json) process.stdout.write(`${JSON.stringify(result2, null, 2)}
`);
    else process.stdout.write(printScan(result2) + "\n");
    return 0;
  }
  if (mode === "dead-set") {
    const scan = scanBareFilenameRefs(root);
    const bareRefs = scan.refs;
    const extraRefs = scan.extraRefs;
    const now = /* @__PURE__ */ new Date();
    const until = flagValue(argv, "--until") ?? now.toISOString();
    const since = flagValue(argv, "--since") ?? new Date(now.getTime() - 72 * 36e5).toISOString();
    const sessionsDir = path4.resolve(
      flagValue(argv, "--sessions-dir") ?? path4.join(os.homedir(), ".claude", "projects", "-home-yale-work-quay")
    );
    const result2 = recomputeDeadSet(root, sessionsDir, since, until, bareRefs, extraRefs);
    if (!json) {
      const extractedNames = result2.extractedByBareFilenameScan.map((e) => e.script);
      process.stdout.write(
        `dead-set recompute: before=${result2.before.deadCount} \u2192 after=${result2.after.deadCount} (extracted ${extractedNames.length}: ${extractedNames.join(", ") || "\u2205"})
window ${result2.window.since} \u2192 ${result2.window.until} (${result2.window.hours}h); universe ${result2.universe}
`
      );
    }
    const writePath = path4.resolve(flagValue(argv, "--write") ?? path4.join(root, DEAD_SET_RESULT_REL));
    fs3.mkdirSync(path4.dirname(writePath), { recursive: true });
    fs3.writeFileSync(writePath, `${JSON.stringify(result2, null, 2)}
`);
    process.stdout.write(`wrote ${path4.relative(root, writePath)}
`);
    if (json) process.stdout.write(`${JSON.stringify(result2, null, 2)}
`);
    return 0;
  }
  const result = scanBareFilenameRefs(root);
  const sample = result.refs.find((r) => r.script === KNOWN_SAMPLE);
  const resultPath = path4.join(root, DEAD_SET_RESULT_REL);
  if (!sample) {
    process.stderr.write(
      `RED: known-sample ${KNOWN_SAMPLE} not found by scan (carrier ${KNOWN_SAMPLE_CARRIER} drifted or scanner broken)
`
    );
    return 1;
  }
  const fromKnownCarrier = sample.carriers.some((c) => c.file === KNOWN_SAMPLE_CARRIER);
  if (!fromKnownCarrier) {
    process.stderr.write(
      `RED: ${KNOWN_SAMPLE} referenced but not by ${KNOWN_SAMPLE_CARRIER} (sample carrier drifted)
`
    );
    return 1;
  }
  if (!fs3.existsSync(resultPath)) {
    process.stderr.write(`NOT-EVALUATED: ${DEAD_SET_RESULT_REL} absent (dead-set not yet recomputed)
`);
    return 3;
  }
  let deadSet;
  try {
    deadSet = JSON.parse(fs3.readFileSync(resultPath, "utf8"));
  } catch {
    process.stderr.write(`NOT-EVALUATED: ${DEAD_SET_RESULT_REL} unparseable
`);
    return 3;
  }
  const afterDead = new Set(deadSet.after?.dead ?? []);
  for (const s of EXTRA_KIND_SAMPLES) {
    const carrierAbsPath = path4.join(root, s.carrier);
    if (!fs3.existsSync(carrierAbsPath)) {
      process.stderr.write(
        `NOT-EVALUATED: ${s.kind} known-sample carrier ${s.carrier} absent from this checkout (e.g. gitignored, never bootstrapped here) \u2014 cannot exercise this collector, not a predicate failure
`
      );
      return 3;
    }
    const hit = result.extraRefs.find((r) => r.script === s.script && r.kind === s.kind && r.carrier.file === s.carrier);
    if (!hit) {
      process.stderr.write(
        `RED: ${s.kind} known-sample ${s.script} not found by collector (expected carrier ${s.carrier}; predicate broken, not "no such ref")
`
      );
      return 1;
    }
    process.stdout.write(
      `known-sample[${s.kind}] ${s.script} \u2190 ${hit.carrier.file}:${hit.carrier.line}  ${hit.carrier.snippet}
`
    );
  }
  const violations = result.allReferencedScripts.filter((s) => afterDead.has(s));
  if (violations.length > 0) {
    process.stderr.write(`RED: referenced script(s) still in dead set: ${violations.join(", ")}
`);
    return 1;
  }
  process.stdout.write(
    `PASS: bare-filename scan found ${result.refs.length} referenced script(s) + ${result.extraRefs.length} extra-kind ref(s); ${KNOWN_SAMPLE} hits ${KNOWN_SAMPLE_CARRIER}; none in dead set (after=${deadSet.after?.deadCount})
`
  );
  return 0;
}
if (isDirectEntry(import.meta, void 0, "registry-bare-filename-scan")) {
  process.exitCode = main(process.argv.slice(2));
}
export {
  DEAD_SET_RESULT_REL,
  DEFAULT_ROOT,
  DELTA_BASE_CANDIDATES,
  EXIT_NOT_EVALUATED,
  EXTRA_KIND_SAMPLES,
  KNOWN_SAMPLE,
  KNOWN_SAMPLE_CARRIER,
  SCRIPTS_DIR_REL,
  buildReferenceMap,
  collectDeltaFiles,
  collectExtraRefs,
  commandExecutesScript,
  computeKept,
  countExecutions,
  enumerateTranscriptFiles,
  evaluateDelta,
  extractBareFilenameLiterals,
  extractJsonBareFilenames,
  formatDeltaVerdict,
  isDeltaScanObject,
  listCarrierFiles,
  listScriptBasenames,
  main,
  maskComments,
  recomputeDeadSet,
  resolveDeltaBase,
  runDeltaCanaries,
  scanBareFilenameRefs,
  scanCarrier,
  scanConfigGateRefs,
  scanDeltaObjects,
  scanSourceBuiltinRefs,
  scanTestPinRefs
};
