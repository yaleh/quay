#!/usr/bin/env node
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/threshold-scope-check.ts
import fs4 from "node:fs";

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/repo-root.ts
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
var MAX_DEPTH = 16;
function isProviderRootShape(dir) {
  if (fs.existsSync(path.join(dir, ".quay", "config.yml"))) return true;
  return fs.existsSync(path.join(dir, "package.json")) && fs.existsSync(path.join(dir, "plugin")) && fs.existsSync(path.join(dir, "scripts", "test.sh"));
}
function repoRoot(startDir = path.dirname(fileURLToPath(import.meta.url)), opts = {}) {
  let dir = path.resolve(startDir);
  for (let i = 0; i < MAX_DEPTH; i++) {
    if (opts.strict) {
      if (isProviderRootShape(dir)) return dir;
    } else {
      const hasPkg = fs.existsSync(path.join(dir, "package.json"));
      if (hasPkg && fs.existsSync(path.join(dir, "plugin")) && fs.existsSync(path.join(dir, "scripts", "test.sh"))) {
        return dir;
      }
      if (hasPkg && fs.existsSync(path.join(dir, ".quay", "config.yml"))) {
        return dir;
      }
      if (fs.existsSync(path.join(dir, ".git"))) {
        return dir;
      }
    }
    const parent = path.dirname(dir);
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

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/threshold-scope-check.ts
import path5 from "node:path";
import { spawnSync } from "node:child_process";

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/gate-script-base.ts
import path2 from "node:path";
function helpExit(usage) {
  process.stdout.write(usage.endsWith("\n") ? usage : usage + "\n");
  process.exit(0);
}
function parseArgs(argv, spec) {
  const result = { args: [], flags: {} };
  const raw = argv.slice(2);
  const flagDefs = spec.flags || {};
  const unknownMode = spec.unknown ?? (spec.strict ? "reject" : "accept");
  const scriptName = path2.basename(argv[1] || "script");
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
  return path2.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/fs-walk.ts
import fs2 from "node:fs";
import path3 from "node:path";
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
function readGitignoreBasenames(root) {
  const p = path3.join(root, ".gitignore");
  if (!fs2.existsSync(p)) return /* @__PURE__ */ new Set();
  const out = /* @__PURE__ */ new Set();
  for (const line of fs2.readFileSync(p, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const seg = t.split("/").pop() || "";
    const base = seg.replace(/[*?]/g, "").trim();
    const dot = base.lastIndexOf(".");
    if (dot > 0 && dot < base.length - 1 && /^[A-Za-z0-9_@-]/.test(base.slice(0, dot))) out.add(base);
  }
  return out;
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
    const rel = path3.relative(visible.root, abs).split(path3.sep).join("/");
    return isDir ? visibleDirs.has(rel) : visible.paths.has(rel);
  };
  const record = (abs) => {
    out.push(absolute ? abs : path3.relative(root, abs).split(path3.sep).join("/"));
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
          isDir = fs2.statSync(path3.join(dir, e.name)).isDirectory();
        } catch {
          continue;
        }
      }
      if (prune && prune(e.name, isDir)) continue;
      const abs = path3.join(dir, e.name);
      if (!isVisible(abs, isDir)) continue;
      if (isDir) {
        if (depth < maxDepth) walk(abs, depth + 1);
        continue;
      }
      const ext = path3.extname(e.name);
      if (!include || include(e.name, ext, entryKind === "dirent" ? e : null)) record(abs);
    }
  };
  walk(root, 1);
  return wantSort ? out.sort() : out;
}
function buildFileIndex(root) {
  const byBasename = /* @__PURE__ */ new Map();
  const byStem = /* @__PURE__ */ new Map();
  const skipDir = (name) => name.startsWith(".") || name === "node_modules" || name === "tmp" || name === "worktrees" || name === "milestones";
  for (const rel of walkFiles(root, { sort: false, prune: (name, isDir) => isDir && skipDir(name) })) {
    const name = path3.basename(rel);
    if (!byBasename.has(name)) byBasename.set(name, rel);
    const dot = name.lastIndexOf(".");
    if (dot > 0) {
      const stem = name.slice(0, dot);
      if (!byStem.has(stem)) byStem.set(stem, /* @__PURE__ */ new Set());
      byStem.get(stem).add(name.slice(dot + 1));
    }
  }
  return { byBasename, byStem };
}

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/path-scope.ts
var TOP_LEVELS = [
  "packages",
  "plugin",
  "scripts",
  "docs",
  "tasks",
  "orchestration",
  "experiments",
  "adr",
  "dist",
  ".github",
  ".quay",
  ".claude",
  "milestones",
  "src",
  "test"
];
var PATH_EXT_RE = /\.(ts|js|mjs|md|sh|json|yml|yaml|txt|env|tsx|jsx|css|html|png|py|lock|snapshot|jsonl)$/;
function pathCandidates(token) {
  const out = [];
  for (const w of token.split(/\s+/)) {
    let w2 = w.replace(/^[`'"(]+/, "").replace(/[),;.]+$/, "");
    w2 = w2.replace(/:\d+$/, "");
    if (w2.length < 3) continue;
    if (w2.startsWith("/") || w2.startsWith("~")) continue;
    if (!w2.includes("/")) {
      const dot = w2.lastIndexOf(".");
      if (dot <= 0 || dot === w2.length - 1) continue;
      const base = w2.slice(0, dot);
      const ext = w2.slice(dot + 1);
      if (!PATH_EXT_RE.test(`.${ext}`)) continue;
      if (!/^[A-Za-z0-9_@-]/.test(base)) continue;
      out.push(w2);
      continue;
    }
    if (w2.length <= 2) continue;
    const startsTop = TOP_LEVELS.some((t) => w2 === t || w2.startsWith(t + "/"));
    if (startsTop || PATH_EXT_RE.test(w2)) out.push(w2);
  }
  return out;
}

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/ratchet-baseline.ts
import fs3 from "node:fs";
import path4 from "node:path";
var BASELINE_COUNT_RE = /^#[ \t]*baseline-count:\s*(\d+)/m;
function parseBaselineCount(text) {
  const m = text.match(BASELINE_COUNT_RE);
  return m ? Number(m[1]) : null;
}
function parseRatchetEntryLines(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && !l.startsWith("#"));
}
function parseRatchetBaselineText(text) {
  return { baseline: new Set(parseRatchetEntryLines(text)), baselineCount: parseBaselineCount(text) };
}
function baselinePath(root, rel) {
  return path4.join(root, ...rel.split("/"));
}
function readRatchetBaseline(root, rel) {
  const p = baselinePath(root, rel);
  if (!fs3.existsSync(p)) return { baseline: /* @__PURE__ */ new Set(), baselineCount: null };
  return parseRatchetBaselineText(fs3.readFileSync(p, "utf8"));
}
function writeRatchetBaseline(root, rel, currentEntries, { reset = false, headerLines, entriesLabel, newEntryLabel, overCeilingAdvice }) {
  const p = baselinePath(root, rel);
  const { baseline, baselineCount } = readRatchetBaseline(root, rel);
  const ceiling = reset ? currentEntries.length : baselineCount ?? currentEntries.length;
  if (!reset && currentEntries.length > ceiling) {
    return { ok: false, reason: `current ${entriesLabel} (${currentEntries.length}) exceed the ratchet ceiling (${ceiling}) \u2014 the list can only get SHORTER; ${overCeilingAdvice}` };
  }
  if (!reset && baseline.size > 0) {
    const newOnes = currentEntries.filter((e) => !baseline.has(e));
    if (newOnes.length > 0) {
      return { ok: false, reason: `refusing to write: ${newOnes.length} NEW ${newEntryLabel} not in the baseline \u2014 the list can only get SHORTER: ${newOnes.slice(0, 5).join(", ")}${newOnes.length > 5 ? "\u2026" : ""}` };
    }
  }
  const lines = [
    ...headerLines,
    "# baseline-count: " + ceiling,
    "",
    ...currentEntries,
    ""
  ];
  fs3.mkdirSync(path4.dirname(p), { recursive: true });
  fs3.writeFileSync(p, lines.join("\n"));
  return { ok: true, reason: reset ? `ratchet baseline RESET to ${currentEntries.length} entry/entries (ceiling re-anchored to ${ceiling})` : `ratchet list written (${currentEntries.length} entry/entries; ceiling ${ceiling})` };
}

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/threshold-scope-check.ts
var DATA_FILE_REL = "docs/analysis/threshold-scope-violations.md";
var SCAN_DOCS = [
  "plugin/loop/fast-mode-loop-tick.md",
  "plugin/loop/orchestrator-loop-tick.md",
  "CLAUDE.md"
];
var QUANT_RE = /(?:≥|>=|超过)\s*\d+(?:\.\d+)?|\d+\s*次以上/;
var DURATION_AFTER_RE = /(?:分钟|秒|毫秒|ms|微秒|us|%|倍|核|档|MB|GB|天|小时|秒级|量级)/;
var WINDOW_RE = /窗口|窗口内|内新增|新增|近期|最近|本轮|本次|本 tick|本tick|每 tick|每tick|每次|连续|累计|时间窗|每步|每轮|该批|该轮|过去|同一|当轮|当日|当天|一段时间|同日|上一天|最近一轮/;
var TRIGGER_RE = /停止|停止派发|停派|不派发|停下|就停|该停|需要停|触发|判据|命中|分诊|不得|禁止|一律|只能|必须|不再|阻断|挡住|空转|起跑条件|停止条件|升级|中止|退回/;
var COUNT_SUBJECT_RE = /积压|backlog|新增|总数|失败|收尾|closed|in_flight|需求|pool|refusal|拒绝|次数/;
var MARKER_RE = /<!--\s*unmechanized:[\s\S]*?-->|<!--\s*unmechanizable:[\s\S]*?-->/;
var PLACEHOLDER_RE = /NNN|<[^>]*>|\*|\{/;
var STALE_ANNOT_RE = /(retired|superseded|RETIRED|SUPERSEDED|historical|ADR-022|退役|退休|废除|已退休|已废除|已删除|旧路径|never-existing|错误|不正确|incorrect|不再|不存在|NOT read|不是|未读|已修正|固定|gitignored|运行时|runtime|历史|作废|不可用|已随|改名|泛化|原\s*`|旧\s*`)/;
var STALE_STRONG_ANNOT_RE = /(retired|superseded|RETIRED|SUPERSEDED|ADR-022|退役|退休|已退休|已废除|已删除|废除|不可用|已随|作废)/;
function groupParagraphs(lines) {
  const paras = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== "") {
      if (!cur) cur = { start: i, end: i };
      cur.end = i;
    } else if (cur) {
      paras.push(cur);
      cur = null;
    }
  }
  if (cur) paras.push(cur);
  return paras;
}
function markParagraphs(lines, paras) {
  const marked = /* @__PURE__ */ new Set();
  let markerCount = 0;
  for (let pi = 0; pi < paras.length; pi++) {
    const p = paras[pi];
    const ptext = lines.slice(p.start, p.end + 1).join("\n");
    if (MARKER_RE.test(ptext)) {
      marked.add(pi);
      markerCount++;
      if (p.end === p.start) {
        if (pi > 0) marked.add(pi - 1);
        if (pi + 1 < paras.length) marked.add(pi + 1);
      }
    }
  }
  return { marked, markerCount };
}
function gitignoredPaths(root, missingPaths) {
  if (missingPaths.length === 0) return /* @__PURE__ */ new Set();
  const res = spawnSync("git", ["check-ignore", "--stdin"], {
    cwd: root,
    input: missingPaths.join("\n"),
    encoding: "utf8"
  });
  if (res.status !== 0 || !res.stdout) return /* @__PURE__ */ new Set();
  return new Set(res.stdout.split("\n").map((s) => s.trim()).filter(Boolean));
}
function scanDoc(text, rel, root, index, ignored, ignoredBasenames = /* @__PURE__ */ new Set()) {
  const lines = text.split("\n");
  const paras = groupParagraphs(lines);
  const { marked, markerCount } = markParagraphs(lines, paras);
  const fenced = /* @__PURE__ */ new Set();
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) {
      inFence = !inFence;
      continue;
    }
    if (inFence) fenced.add(i);
  }
  const violations = [];
  const stalePaths = [];
  lines.forEach((raw, i) => {
    if (fenced.has(i)) return;
    const paraIdx = paras.findIndex((p) => p.start <= i && i <= p.end);
    if (paraIdx !== -1 && marked.has(paraIdx)) return;
    const clean = raw.replace(/<!--[\s\S]*?-->/g, " ");
    const qm = clean.match(QUANT_RE);
    if (qm) {
      if (!WINDOW_RE.test(clean)) {
        const after = clean.slice(qm.index + qm[0].length, qm.index + qm[0].length + 8);
        if (!DURATION_AFTER_RE.test(after) && (TRIGGER_RE.test(clean) || COUNT_SUBJECT_RE.test(clean))) {
          violations.push({
            line: i + 1,
            hit: qm[0],
            snippet: raw.trim().replace(/\s+/g, " ").slice(0, 70)
          });
        }
      }
    }
    for (const bm of raw.matchAll(/`([^`\n]+)`/g)) {
      for (const cand of pathCandidates(bm[1])) {
        if (PLACEHOLDER_RE.test(cand)) continue;
        const exact = fs4.existsSync(path5.join(root, cand));
        const base = cand.split("/").pop() || cand;
        const dot = base.lastIndexOf(".");
        const stem = dot > 0 ? base.slice(0, dot) : base;
        const candExt = dot > 0 ? base.slice(dot + 1) : "";
        const sameStemDiffExt = dot > 0 && index.byStem.has(stem) && [...index.byStem.get(stem)].some((e) => e !== candExt);
        if (exact) continue;
        if (index.byBasename.has(base)) continue;
        let annotated = STALE_ANNOT_RE.test(raw);
        if (!annotated) {
          for (let j = Math.max(0, i - 1); j <= Math.min(lines.length - 1, i + 1); j++) {
            if (j === i) continue;
            if (STALE_STRONG_ANNOT_RE.test(lines[j])) {
              annotated = true;
              break;
            }
          }
        }
        if (annotated) continue;
        if (ignored.has(cand) || cand.startsWith(".quay/") || ignoredBasenames.has(base)) continue;
        stalePaths.push({
          line: i + 1,
          path: cand,
          kind: sameStemDiffExt ? "stale-path-ext" : "stale-path",
          snippet: raw.trim().replace(/\s+/g, " ").slice(0, 70)
        });
      }
    }
  });
  return { rel, violations, stalePaths, skippedByMarker: markerCount };
}
function thresholdKey(rel, v) {
  return `${rel}: unscoped-threshold: ${v.snippet}`;
}
function staleKey(rel, v) {
  return `${rel}: ${v.kind}: ${v.path}`;
}
function collectKeys(results) {
  const keys = [];
  for (const r of results) {
    for (const v of r.violations) keys.push(thresholdKey(r.rel, v));
    for (const s of r.stalePaths) keys.push(staleKey(r.rel, s));
  }
  return [...new Set(keys)].sort();
}
function readRatchet(root) {
  return readRatchetBaseline(root, DATA_FILE_REL);
}
var RATCHET_HEADER_LINES = [
  "# threshold-scope-violations.md \u2014 shrink-only ratchet list for the quantified stop-condition scope",
  "# and stale-path checks (tasks/gap-quantified-stop-conditions-have-no-scope). A violation here means",
  "# a scanned driver doc (plugin/loop/fast-mode-loop-tick.md / plugin/loop/orchestrator-loop-tick.md",
  "# / CLAUDE.md) carries a count-threshold stop/trigger condition without naming its window, or a",
  "# backtick-named path that cannot be resolved (three-layer judgment, placeholder-skipped).",
  "#",
  "# RATCHET: the list can ONLY get SHORTER. threshold-scope-check.ts exits 1 if a NEW violation",
  "# appears that is not already listed, or if the list would exceed the baseline-count ceiling.",
  "# Remove an entry only after the underlying doc is fixed (then run --write-ratchet to persist the",
  "# shrunken list). `--write-ratchet --reset-baseline` is the deliberate one-shot re-baseline after a",
  "# criterion fix; it re-anchors the ceiling to the current violation set.",
  "#",
  "# Format: one `<rel-file>: <code>: <detail>` per line (repo-root-relative, sorted)."
];
function writeRatchet(root, currentKeys, { reset = false } = {}) {
  return writeRatchetBaseline(root, DATA_FILE_REL, currentKeys, {
    reset,
    headerLines: RATCHET_HEADER_LINES,
    entriesLabel: "violations",
    newEntryLabel: "violation(s)",
    overCeilingAdvice: "fix the scanned docs, do not add violations"
  });
}
function runCli(argv) {
  const { args: positionals, flags } = parseArgs(argv, {
    minArgs: 0,
    strict: true,
    usage: "[--root <dir>] [--json] [--judge <j>] [--write-ratchet] [--reset-baseline]",
    flags: {
      root: { type: "string" },
      json: { type: "boolean" },
      judge: { type: "string" },
      "write-ratchet": { type: "boolean" },
      "reset-baseline": { type: "boolean" }
    }
  });
  if (positionals.length > 0) {
    console.error(`threshold-scope-check: unexpected positional: ${positionals[0]}`);
    return 2;
  }
  const root = typeof flags.root === "string" ? flags.root : null;
  const json = flags.json === true;
  if (flags.judge === "") {
    console.error("threshold-scope-check: --judge requires a <path>");
    return 2;
  }
  const judge = typeof flags.judge === "string" ? flags.judge : null;
  const writeRatchetFlag = flags["write-ratchet"] === true;
  const resetBaseline = flags["reset-baseline"] === true;
  if (resetBaseline && !writeRatchetFlag) {
    console.error("threshold-scope-check: --reset-baseline requires --write-ratchet (it is the write that re-anchors the ceiling)");
    return 2;
  }
  const wsRoot = root ? path5.resolve(root) : repoRoot();
  if (!fs4.existsSync(wsRoot)) {
    console.error(`threshold-scope-check: scan root not found: ${wsRoot}`);
    return 2;
  }
  if (judge !== null) {
    const abs = path5.isAbsolute(judge) ? judge : path5.join(wsRoot, judge);
    if (!fs4.existsSync(abs)) {
      console.error(`threshold-scope-check: --judge file not found: ${judge}`);
      return 2;
    }
    const rel = path5.isAbsolute(judge) ? path5.basename(abs) : judge.split(path5.sep).join("/");
    const text = fs4.readFileSync(abs, "utf8");
    const index2 = buildFileIndex(wsRoot);
    const res = scanDoc(text, rel, wsRoot, index2, /* @__PURE__ */ new Set(), readGitignoreBasenames(wsRoot));
    const flagged = res.violations.length > 0 || res.stalePaths.length > 0;
    if (json) {
      console.log(JSON.stringify({
        mode: "judge",
        file: rel,
        violations: res.violations.map((v) => ({ ...v, key: thresholdKey(rel, v) })),
        stalePaths: res.stalePaths.map((s) => ({ ...s, key: staleKey(rel, s) })),
        skippedByMarker: res.skippedByMarker,
        flagged
      }, null, 2));
    } else if (flagged) {
      console.log(`threshold-scope-check --judge ${rel}: ${res.violations.length} threshold + ${res.stalePaths.length} stale-path violation(s)`);
      for (const v of res.violations) console.log(`  ${rel}:${v.line}  [${v.hit}]  ${v.snippet}`);
      for (const s of res.stalePaths) console.log(`  ${rel}:${s.line}  [${s.kind}] ${s.path}  ${s.snippet}`);
      console.log(`skippedByMarker: ${res.skippedByMarker}`);
      console.log("FAIL: the judged doc carries a quantified stop-condition without a window, or an unresolvable path");
    } else {
      console.log(`threshold-scope-check --judge ${rel}: clean (skippedByMarker ${res.skippedByMarker})`);
    }
    return flagged ? 1 : 0;
  }
  const missing = SCAN_DOCS.filter((rel) => !fs4.existsSync(path5.join(wsRoot, rel)));
  if (missing.length > 0) {
    console.error(`threshold-scope-check: SCAN-SET INVARIANT BROKEN \u2014 the scanned doc set must stay identical across runs, but these scan targets are missing: ${missing.join(", ")}`);
    return 1;
  }
  const index = buildFileIndex(wsRoot);
  const results = [];
  const missingCandidates = /* @__PURE__ */ new Set();
  for (const rel of SCAN_DOCS) {
    const text = fs4.readFileSync(path5.join(wsRoot, rel), "utf8");
    for (const bm of text.matchAll(/`([^`\n]+)`/g)) {
      for (const cand of pathCandidates(bm[1])) {
        if (PLACEHOLDER_RE.test(cand)) continue;
        if (!fs4.existsSync(path5.join(wsRoot, cand))) missingCandidates.add(cand);
      }
    }
  }
  const ignored = gitignoredPaths(wsRoot, [...missingCandidates]);
  const ignoredBasenames = readGitignoreBasenames(wsRoot);
  for (const rel of SCAN_DOCS) {
    const text = fs4.readFileSync(path5.join(wsRoot, rel), "utf8");
    results.push(scanDoc(text, rel, wsRoot, index, ignored, ignoredBasenames));
  }
  const currentKeys = collectKeys(results);
  const skippedByMarker = results.reduce((n, r) => n + r.skippedByMarker, 0);
  const { baseline, baselineCount } = readRatchet(wsRoot);
  const firstBaseline = baselineCount === null;
  const newOnes = currentKeys.filter((k) => !baseline.has(k));
  const resolved = baseline.size > 0 ? [...baseline].filter((k) => !currentKeys.includes(k)).sort() : [];
  const growth = !firstBaseline && newOnes.length > 0 && !resetBaseline;
  let writeOutcome = null;
  if (writeRatchetFlag && !growth) {
    writeOutcome = writeRatchet(wsRoot, currentKeys, { reset: resetBaseline });
    if (!writeOutcome.ok) {
      console.log(JSON.stringify({ mode: "threshold-scope-docs", scanned: results.map((r) => r.rel), violations: [], stalePaths: [], skippedByMarker, ratchet: { baselineCount, currentCount: currentKeys.length, newViolations: newOnes, resolved, growth: true }, writeOutcome }, null, 2));
      return 1;
    }
  }
  const allViolations = results.flatMap((r) => r.violations.map((v) => ({ file: r.rel, line: v.line, hit: v.hit, snippet: v.snippet })));
  const allStale = results.flatMap((r) => r.stalePaths.map((s) => ({ file: r.rel, line: s.line, path: s.path, kind: s.kind })));
  if (json) {
    console.log(JSON.stringify({
      mode: "threshold-scope-docs",
      scanned: results.map((r) => r.rel),
      violations: allViolations,
      stalePaths: allStale,
      skippedByMarker,
      ratchet: {
        baselineCount,
        currentCount: currentKeys.length,
        newViolations: newOnes,
        resolved,
        growth
      },
      writeOutcome
    }, null, 2));
  } else {
    console.log(`threshold-scope-check \u2014 ${results.length} driver doc(s) scanned (fast-mode-loop-tick / orchestrator-loop-tick / CLAUDE.md)`);
    console.log(`violations (count-threshold stop-condition without a window): ${allViolations.length}`);
    for (const v of allViolations) console.log(`  ${v.file}:${v.line}  [${v.hit}]  ${v.snippet}`);
    console.log(`stalePaths: ${allStale.length}`);
    for (const s of allStale) console.log(`  ${s.file}:${s.line}  [${s.kind}] ${s.path}`);
    console.log(`skippedByMarker: ${skippedByMarker}${skippedByMarker ? " (marked paragraphs skipped \u2014 the skip is VISIBLE, not silent)" : ""}`);
    if (baselineCount !== null) {
      console.log(`ratchet ceiling: ${baselineCount}; new since baseline: ${newOnes.length}${newOnes.length ? ` (${newOnes.join(", ")})` : ""}; resolved: ${resolved.length}${resolved.length ? ` (${resolved.join(", ")})` : ""}`);
    }
    if (writeOutcome) console.log(`write: ${writeOutcome.reason}`);
  }
  return growth ? 1 : 0;
}
if (isDirectEntry(import.meta, void 0, "threshold-scope-check")) {
  process.exit(runCli(process.argv));
}
export {
  COUNT_SUBJECT_RE,
  DATA_FILE_REL,
  DURATION_AFTER_RE,
  MARKER_RE,
  PLACEHOLDER_RE,
  QUANT_RE,
  SCAN_DOCS,
  STALE_ANNOT_RE,
  STALE_STRONG_ANNOT_RE,
  TRIGGER_RE,
  WINDOW_RE,
  buildFileIndex,
  collectKeys,
  gitignoredPaths,
  markParagraphs,
  pathCandidates,
  readGitignoreBasenames,
  readRatchet,
  runCli,
  scanDoc,
  staleKey,
  thresholdKey,
  writeRatchet
};
