import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/freshness-producer-coverage-check.ts
import fs3 from "node:fs";
import path3 from "node:path";

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/gate-script-base.ts
import fs from "node:fs";
import path from "node:path";

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/git-runner.ts
import { spawnSync } from "node:child_process";
function git(cwd, args, opts = {}) {
  const r = spawnSync("git", ["-C", cwd, "-c", "core.quotepath=false", ...args], {
    encoding: "utf8",
    ...opts.maxBuffer === void 0 ? {} : { maxBuffer: opts.maxBuffer },
    ...opts.timeout === void 0 ? {} : { timeout: opts.timeout }
  });
  return { status: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/gate-script-base.ts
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
function readJsonLines(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const v = JSON.parse(line);
      if (typeof v === "object" && v !== null && !Array.isArray(v)) rows.push(v);
    } catch {
    }
  }
  return rows;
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

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/source-text-lib.ts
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

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/fs-walk.ts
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
    const rel = path2.relative(visible.root, abs).split(path2.sep).join("/");
    return isDir ? visibleDirs.has(rel) : visible.paths.has(rel);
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

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/freshness-producer-coverage-check.ts
var DEFAULT_MAPPING_REL = "plugin/freshness-producers.json";
var BUILD_SHA_FIELD = "build_sha";
var BUILD_SHA_RE = /^[0-9a-f]{40}$/;
var CoverageMappingError = class extends Error {
};
function parseMapping(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new CoverageMappingError(`mapping is not valid JSON: ${e.message}`);
  }
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    throw new CoverageMappingError("mapping must be a JSON object");
  }
  const m = obj;
  for (const key of ["carrier", "margin_snapshot", "subject_id_pattern"]) {
    if (typeof m[key] !== "string" || !m[key].trim()) {
      throw new CoverageMappingError(`mapping.${key} must be a non-empty string`);
    }
  }
  if (typeof m.subject_requires_build_sha !== "boolean") {
    throw new CoverageMappingError("mapping.subject_requires_build_sha must be a boolean");
  }
  if (!Array.isArray(m.producers) || m.producers.length === 0) {
    throw new CoverageMappingError("mapping.producers must be a non-empty array");
  }
  const producers = [];
  for (const [i, raw] of m.producers.entries()) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new CoverageMappingError(`mapping.producers[${i}] must be an object`);
    }
    const p = raw;
    for (const key of ["id", "command"]) {
      if (typeof p[key] !== "string" || !p[key].trim()) {
        throw new CoverageMappingError(`mapping.producers[${i}].${key} must be a non-empty string`);
      }
    }
    if (typeof p.wallclock_hours !== "number" || !(p.wallclock_hours > 0)) {
      throw new CoverageMappingError(`mapping.producers[${i}].wallclock_hours must be a positive number`);
    }
    if (!Array.isArray(p.subjects) || p.subjects.length === 0 || !p.subjects.every((s) => typeof s === "string")) {
      throw new CoverageMappingError(`mapping.producers[${i}].subjects must be a non-empty array of strings`);
    }
    producers.push({
      id: p.id,
      command: p.command,
      wallclock_hours: p.wallclock_hours,
      subjects: p.subjects
    });
  }
  return {
    carrier: m.carrier,
    margin_snapshot: m.margin_snapshot,
    subject_id_pattern: m.subject_id_pattern,
    subject_requires_build_sha: m.subject_requires_build_sha,
    producers
  };
}
function observedSubjects(records, pattern, requireBuildSha) {
  const seen = [];
  for (const r of records) {
    const ac = r.ac;
    if (typeof ac !== "string" || !pattern.test(ac)) continue;
    if (requireBuildSha) {
      const sha = r[BUILD_SHA_FIELD];
      if (typeof sha !== "string" || !BUILD_SHA_RE.test(sha)) continue;
    }
    if (!seen.includes(ac)) seen.push(ac);
  }
  return seen.sort();
}
function judgeCoverage(input) {
  const { observedSubjects: obs, registeredSubjects: reg, marginSubjects: margin } = input;
  const findings = [];
  const has = (xs, v) => xs.includes(v);
  for (const s of obs) {
    if (!has(reg, s)) {
      findings.push({
        kind: "unregistered",
        subject: s,
        detail: "appears in the carrier with a build_sha, but no producer in the mapping declares it"
      });
    }
  }
  for (const s of reg) {
    if (!has(obs, s)) {
      findings.push({
        kind: "no_carrier_evidence",
        subject: s,
        detail: "registered to a producer, but the carrier holds no scoped record for it"
      });
    }
  }
  if (margin !== null) {
    for (const s of margin) {
      if (!has(reg, s)) {
        findings.push({
          kind: "margin_unregistered",
          subject: s,
          detail: "the AC-214 criterion tracks this subject, but no producer in the mapping declares it"
        });
      }
    }
    for (const s of reg) {
      if (!has(margin, s)) {
        findings.push({
          kind: "margin_orphan",
          subject: s,
          detail: "registered to a producer, but the AC-214 criterion does not track it"
        });
      }
    }
  }
  return findings;
}
function runCoverageCheck(opts) {
  const root = path3.resolve(opts.root);
  const mappingRel = opts.mappingRel ?? DEFAULT_MAPPING_REL;
  const mappingAbs = path3.isAbsolute(mappingRel) ? mappingRel : path3.join(root, mappingRel);
  if (!fs3.existsSync(mappingAbs)) {
    throw new CoverageMappingError(`mapping not found at ${mappingAbs}`);
  }
  const mapping = parseMapping(fs3.readFileSync(mappingAbs, "utf8"));
  const pattern = new RegExp(mapping.subject_id_pattern);
  const carrierRel = opts.carrierRel ?? mapping.carrier;
  const carrierAbs = path3.isAbsolute(carrierRel) ? carrierRel : path3.join(root, carrierRel);
  const registeredSubjects = [...new Set(mapping.producers.flatMap((p) => p.subjects))].sort();
  if (!fs3.existsSync(carrierAbs)) {
    return {
      evaluated: false,
      ok: true,
      observedSubjects: [],
      registeredSubjects,
      marginSubjects: null,
      findings: [],
      reason: `NOT-EVALUATED: carrier absent at ${path3.relative(root, carrierAbs) || carrierAbs} \u2014 nothing to judge (distinct from PASS)`
    };
  }
  const obs = observedSubjects(readJsonLines(carrierAbs), pattern, mapping.subject_requires_build_sha);
  const marginRel = opts.marginRel ?? mapping.margin_snapshot;
  const marginAbs = path3.isAbsolute(marginRel) ? marginRel : path3.join(root, marginRel);
  let marginSubjects = null;
  if (fs3.existsSync(marginAbs)) {
    try {
      const snap = JSON.parse(fs3.readFileSync(marginAbs, "utf8"));
      if (snap && typeof snap === "object" && snap.subjects && typeof snap.subjects === "object") {
        marginSubjects = Object.keys(snap.subjects).sort();
      }
    } catch {
      marginSubjects = null;
    }
  }
  const findings = judgeCoverage({ observedSubjects: obs, registeredSubjects, marginSubjects });
  const ok = findings.length === 0;
  const reason = ok ? `consistent \u2014 ${obs.length} observed subject(s), ${registeredSubjects.length} registered, margin snapshot ${marginSubjects === null ? "NOT-EVALUATED (unreadable/absent)" : `${marginSubjects.length} subject(s)`}` : `${findings.length} finding(s): ` + findings.map((f) => `${f.subject}[${f.kind}]`).join(", ");
  return { evaluated: true, ok, observedSubjects: obs, registeredSubjects, marginSubjects, findings, reason };
}
var DELIVERY_FACE_PACKAGE_JSON = "packages/quay/package.json";
var DELIVERY_FACE_EXTRA_ROOTS = ["plugin", "packages/quay-native/src"];
function deriveDeliveryFacePaths(root) {
  let files;
  try {
    files = JSON.parse(fs3.readFileSync(path3.join(root, DELIVERY_FACE_PACKAGE_JSON), "utf8")).files;
  } catch {
    return [];
  }
  if (!Array.isArray(files)) return [];
  const out = [];
  for (const f of files) {
    if (typeof f !== "string") continue;
    const rel = path3.posix.join("packages/quay", f);
    if (fs3.existsSync(path3.join(root, rel))) out.push(rel);
  }
  return out.concat([...DELIVERY_FACE_EXTRA_ROOTS]);
}
var HEX_RE = /^[0-9a-f]{40}$/;
function classifyMergeContribution(input) {
  if (input.cleanAutoMergeTree === null) return "content";
  return input.cleanAutoMergeTree === input.recordedTree ? "bookkeeping" : "content";
}
function deliveryFaceDistance(input) {
  let contentMerges = 0;
  let bookkeepingMerges = 0;
  for (const m of input.merges) {
    if (classifyMergeContribution(m) === "content") contentMerges++;
    else bookkeepingMerges++;
  }
  return { distance: input.contentCommits + contentMerges, contentMerges, bookkeepingMerges };
}
function git2(root, args) {
  const r = git(root, args);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
function measureDeliveryFaceDistance(q) {
  const root = path3.resolve(q.root);
  const tip = q.tip ?? "develop";
  const paths = q.paths ?? deriveDeliveryFacePaths(root);
  const empty = (reason, state) => ({
    state,
    distance: null,
    contentCommits: null,
    contentMerges: null,
    bookkeepingMerges: null,
    tip: null,
    paths,
    reason
  });
  if (paths.length === 0) {
    return empty(
      `delivery-face path set is EMPTY (derived from ${DELIVERY_FACE_PACKAGE_JSON} \`files\` + ${DELIVERY_FACE_EXTRA_ROOTS.join(", ")}) \u2014 a distance over it is structurally 0 and would read as PASS`,
      "empty-path-set"
    );
  }
  const rangeArgs = q.from !== void 0 ? [`${q.from}..${tip}`] : [tip];
  const label = q.from !== void 0 ? `${q.from}..${tip}` : `${tip} --since=${q.since ?? ""}`;
  const sinceArgs = q.since !== void 0 ? [`--since=${q.since}`] : [];
  const commits = git2(root, ["rev-list", "--count", "--no-merges", ...sinceArgs, ...rangeArgs, "--", ...paths]);
  if (commits.code !== 0) {
    return empty(`git rev-list failed for ${label} (rc=${commits.code}): ${commits.stderr.trim()}`, "not-evaluated");
  }
  const contentCommits = Number.parseInt(commits.stdout.trim() || "0", 10);
  if (!Number.isFinite(contentCommits)) {
    return empty(`git rev-list printed a non-numeric count for ${label}: ${JSON.stringify(commits.stdout)}`, "not-evaluated");
  }
  const mergeList = git2(root, ["rev-list", "--merges", ...sinceArgs, ...rangeArgs, "--", ...paths]);
  if (mergeList.code !== 0) {
    return empty(`git rev-list --merges failed for ${label} (rc=${mergeList.code}): ${mergeList.stderr.trim()}`, "not-evaluated");
  }
  const merges = [];
  for (const sha of mergeList.stdout.split("\n").map((s) => s.trim()).filter(Boolean)) {
    const rev = git2(root, ["rev-parse", `${sha}^{tree}`]);
    const recordedTree = rev.stdout.trim();
    if (rev.code !== 0 || !HEX_RE.test(recordedTree)) {
      return empty(`git rev-parse ${sha}^{tree} failed (rc=${rev.code})`, "not-evaluated");
    }
    const parentsOut = git2(root, ["rev-parse", `${sha}^@`]);
    const parents = parentsOut.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
    let cleanAutoMergeTree = null;
    if (parents.length === 2) {
      const auto = git2(root, ["merge-tree", "--write-tree", parents[0], parents[1]]);
      if (auto.code === 0) {
        const t = auto.stdout.split("\n")[0]?.trim() ?? "";
        if (!HEX_RE.test(t)) {
          return empty(`git merge-tree --write-tree printed no tree for ${sha} (rc=0): ${JSON.stringify(auto.stdout.slice(0, 200))}`, "not-evaluated");
        }
        cleanAutoMergeTree = t;
      } else if (auto.code !== 1) {
        return empty(
          `git merge-tree --write-tree unusable for ${sha} (rc=${auto.code}): ${auto.stderr.trim() || "unsupported invocation"}`,
          "not-evaluated"
        );
      }
    }
    merges.push({ cleanAutoMergeTree, recordedTree });
  }
  const { distance, contentMerges, bookkeepingMerges } = deliveryFaceDistance({ contentCommits, merges });
  return {
    state: "computed",
    distance,
    contentCommits,
    contentMerges,
    bookkeepingMerges,
    tip: git2(root, ["rev-parse", tip]).stdout.trim() || null,
    paths,
    reason: `${distance} = ${contentCommits} non-merge commit(s) touching the delivery face + ${contentMerges} merge(s) carrying independent content (${bookkeepingMerges} merge(s) proved content-free: tree identical to the parents' clean auto-merge) over ${label}`
  };
}
function readDeliveryFaceDeclaration(mappingText) {
  let obj;
  try {
    obj = JSON.parse(mappingText);
  } catch {
    return null;
  }
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) return null;
  const df = obj.delivery_face;
  if (typeof df !== "object" || df === null || Array.isArray(df)) return null;
  const d = df;
  if (typeof d.implementation !== "string" || !d.implementation.trim()) return null;
  if (typeof d.rule !== "string" || !d.rule.trim()) return null;
  if (!Array.isArray(d.command) || !d.command.every((c) => typeof c === "string")) return null;
  return { implementation: d.implementation.trim(), rule: d.rule.trim(), command: d.command };
}
var COUNTING_RULE_CODE_TOKENS = ["rev-list", "--count", "--no-merges", "--merges", "merge-tree", "--write-tree"];
function isCountingRuleCode(code) {
  const c = codeOnlyText(code);
  return COUNTING_RULE_CODE_TOKENS.every((t) => c.includes(t));
}
var COUNTING_RULE_SOURCE_EXTS = [".ts", ".js", ".mjs", ".cjs", ".sh"];
var COUNTING_RULE_SKIP_DIRS = /* @__PURE__ */ new Set(["node_modules", ".git", ".quay", "dist", "vendor", "archive", "coverage"]);
function listSourceFiles(root, exts = COUNTING_RULE_SOURCE_EXTS) {
  return walkFiles(path3.resolve(root), {
    absolute: true,
    sort: false,
    prune: (name, isDir) => isDir && (name.startsWith(".") || COUNTING_RULE_SKIP_DIRS.has(name)),
    include: (name, _ext, entry) => entry !== null && entry.isFile() && exts.includes(path3.extname(name).toLowerCase())
  });
}
function findCountingRuleImplementations(root) {
  const rootAbs = path3.resolve(root);
  return listSourceFiles(rootAbs).filter((abs) => {
    const rel = path3.relative(rootAbs, abs).split(path3.sep).join("/");
    if (/(^|\/)test(\/|$)/.test(rel)) return false;
    if (/\.(?:test|spec)\.[^.]+$/.test(rel)) return false;
    let text;
    try {
      text = fs3.readFileSync(abs, "utf8");
    } catch {
      return false;
    }
    return isCountingRuleCode(text);
  });
}
function runCountingRuleSingleImplementationCheck(root, mappingRel) {
  const rootAbs = path3.resolve(root);
  const rel = mappingRel ?? DEFAULT_MAPPING_REL;
  const mappingAbs = path3.isAbsolute(rel) ? rel : path3.join(rootAbs, rel);
  if (!fs3.existsSync(mappingAbs)) {
    return {
      evaluated: false,
      ok: true,
      declaredImplementation: null,
      declaredRule: null,
      implementations: [],
      findings: [],
      reason: `NOT-EVALUATED: mapping absent at ${path3.relative(rootAbs, mappingAbs) || mappingAbs} \u2014 nothing to judge (distinct from PASS)`
    };
  }
  const decl = readDeliveryFaceDeclaration(fs3.readFileSync(mappingAbs, "utf8"));
  if (decl === null) {
    throw new CoverageMappingError("mapping.delivery_face is missing/corrupt (needs `implementation` + `rule` + `command`)");
  }
  const impls = findCountingRuleImplementations(rootAbs).map((abs) => path3.relative(rootAbs, abs).split(path3.sep).join("/")).sort();
  const findings = [];
  if (impls.length === 0) {
    findings.push("no counting-rule implementation found in repo code (the declared implementation is missing or the signature drifted)");
  } else if (impls.length > 1) {
    findings.push(`${impls.length} counting-rule implementations found (exactly 1 required): ${impls.join(", ")}`);
  } else if (impls[0] !== decl.implementation) {
    findings.push(`the single counting-rule implementation ${impls[0]} is NOT the declared delivery_face.implementation ${decl.implementation}`);
  }
  const implAbs = path3.join(rootAbs, decl.implementation);
  if (!fs3.existsSync(implAbs)) {
    findings.push(`declared delivery_face.implementation '${decl.implementation}' does not exist`);
  } else {
    const src = fs3.readFileSync(implAbs, "utf8");
    const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
    if (!IDENT.test(decl.rule)) {
      findings.push(`declared delivery_face.rule '${decl.rule}' is not a valid JS identifier (cannot be an export name)`);
    } else {
      const ruleRe = new RegExp(`(?:^|\\n)\\s*export\\s+(?:function|const|let|var|async\\s+function)\\s+${decl.rule}\\b`);
      if (!ruleRe.test(src)) {
        findings.push(`declared delivery_face.rule '${decl.rule}' is not exported by ${decl.implementation}`);
      }
    }
  }
  if (!decl.command.includes(decl.implementation)) {
    findings.push(`delivery_face.command does not name the declared implementation (argv: ${JSON.stringify(decl.command)})`);
  }
  const ok = findings.length === 0;
  return {
    evaluated: true,
    ok,
    declaredImplementation: decl.implementation,
    declaredRule: decl.rule,
    implementations: impls,
    findings,
    reason: ok ? `exactly one counting-rule implementation (${impls[0]}), and it is the declared delivery_face implementation` : `${findings.length} finding(s): ${findings.join("; ")}`
  };
}
var USAGE = `usage: freshness-producer-coverage-check.ts [--root <dir>] [--mapping <rel>] [--carrier <rel>] [--margin <rel>] [--json]
       freshness-producer-coverage-check.ts --delivery-face-distance [<from>] [--from <rev>] [--since <spec>] [--tip <ref>] [--root <dir>] [--json]
       freshness-producer-coverage-check.ts --counting-rule-single-implementation [--root <dir>] [--mapping <rel>] [--json]
Judges whether every carrier-observed freshness subject has a registered producer (AC7 of
tasks/gap-ac214-upgrade-face-refresh-and-mechanical-freshness-trigger), and \u2014 with
--delivery-face-distance \u2014 measures the AC-214 freshness clock under the ONE counting rule shared by
that criterion and plugin/probes/freshness-refresh.md \u2462 (see the section comment above). With
--counting-rule-single-implementation it guards that the counting rule has EXACTLY ONE implementation
(gap-arbitrary-semantics-unenforced-carriers AC1).
Exit (coverage mode): 0 = judged+consistent (or carrier absent \u21D2 evaluated:false); 1 = findings; 2 = mapping missing/corrupt.
Exit (distance mode): 0 = state:"computed" (distance is an integer); 3 = state:"empty-path-set" | "not-evaluated" (distance is null); 2 = usage.
Exit (single-implementation mode): 0 = exactly one implementation AND it is the declared one (or mapping absent \u21D2 evaluated:false); 1 = findings; 2 = mapping corrupt/usage.`;
function main(argv) {
  const parsed = parseArgs(["node", "freshness-producer-coverage-check", ...argv], {
    minArgs: 0,
    usage: "[--root <dir>] [--mapping <rel>] [--carrier <rel>] [--margin <rel>] [--json]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      root: { type: "string" },
      mapping: { type: "string" },
      carrier: { type: "string" },
      margin: { type: "string" },
      json: { type: "boolean" },
      "delivery-face-distance": { type: "boolean" },
      "counting-rule-single-implementation": { type: "boolean" },
      from: { type: "string" },
      since: { type: "string" },
      tip: { type: "string" }
    }
  });
  if (parsed.help) return helpExit(USAGE);
  const str = (v) => typeof v === "string" ? v : void 0;
  const root = str(parsed.flags.root) ?? process.cwd();
  const mappingRel = str(parsed.flags.mapping);
  const carrierRel = str(parsed.flags.carrier);
  const marginRel = str(parsed.flags.margin);
  const json = parsed.flags.json === true;
  const distanceMode = parsed.flags["delivery-face-distance"] === true;
  const singleImplMode = parsed.flags["counting-rule-single-implementation"] === true;
  let from = str(parsed.flags.from);
  const since = str(parsed.flags.since);
  const tip = str(parsed.flags.tip);
  if (parsed.args.length > 0) {
    const pos = parsed.args[0];
    if (!(distanceMode && from === void 0 && parsed.args.length === 1 && !pos.startsWith("-"))) {
      return helpExit(`${parsed.error ?? `unknown argument: ${pos}`}
${USAGE}`);
    }
    from = pos;
  }
  if (parsed.error) return helpExit(`${parsed.error}
${USAGE}`);
  if (singleImplMode) {
    let report2;
    try {
      report2 = runCountingRuleSingleImplementationCheck(root, mappingRel);
    } catch (e) {
      const msg = e instanceof CoverageMappingError ? e.message : String(e);
      if (json) process.stdout.write(JSON.stringify({ evaluated: false, ok: false, error: msg }, null, 2) + "\n");
      else process.stderr.write(`freshness-producer-coverage-check: USAGE/ENV ERROR \u2014 ${msg}
`);
      return 2;
    }
    if (json) {
      process.stdout.write(JSON.stringify(report2, null, 2) + "\n");
    } else if (!report2.evaluated) {
      process.stdout.write(`counting-rule-single-implementation: NOT-EVALUATED \u2014 ${report2.reason}
`);
    } else {
      process.stdout.write(`counting-rule-single-implementation: ${report2.ok ? "PASS" : "FAIL"} \u2014 ${report2.reason}
`);
      for (const f of report2.findings) process.stdout.write(`  - ${f}
`);
    }
    if (!report2.evaluated) return 0;
    return report2.ok ? 0 : 1;
  }
  if (distanceMode) {
    if (from !== void 0 && since !== void 0) {
      return helpExit(`--from and --since are mutually exclusive
${USAGE}`);
    }
    const rep = measureDeliveryFaceDistance({ root, from, since, tip });
    if (json) {
      process.stdout.write(JSON.stringify(rep, null, 2) + "\n");
    } else if (rep.state === "computed") {
      process.stdout.write(
        `delivery-face-distance: state=computed distance=${rep.distance} over ${from !== void 0 ? `${from}..${tip ?? "develop"}` : `${tip ?? "develop"} --since=${since}`} (content-commits=${rep.contentCommits} content-merges=${rep.contentMerges} bookkeeping-merges=${rep.bookkeepingMerges}, paths=${rep.paths.length})
`
      );
    } else {
      process.stdout.write(`delivery-face-distance: state=${rep.state} distance=null \u2014 ${rep.reason}
`);
    }
    return rep.state === "computed" ? 0 : 3;
  }
  let report;
  try {
    report = runCoverageCheck({ root, mappingRel, carrierRel, marginRel });
  } catch (e) {
    const msg = e instanceof CoverageMappingError ? e.message : String(e);
    if (json) process.stdout.write(JSON.stringify({ evaluated: false, ok: false, error: msg }, null, 2) + "\n");
    else process.stderr.write(`freshness-producer-coverage-check: USAGE/ENV ERROR \u2014 ${msg}
`);
    return 2;
  }
  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else if (!report.evaluated) {
    process.stdout.write(`freshness-producer-coverage-check: NOT-EVALUATED \u2014 ${report.reason}
`);
  } else {
    process.stdout.write(`freshness-producer-coverage-check: ${report.ok ? "PASS" : "FAIL"} \u2014 ${report.reason}
`);
    for (const f of report.findings) {
      process.stdout.write(`  - ${f.subject} [${f.kind}]: ${f.detail}
`);
    }
  }
  return report.ok ? 0 : 1;
}
if (isDirectEntrySafe("freshness-producer-coverage-check")) process.exit(main(process.argv.slice(2)));
export {
  BUILD_SHA_FIELD,
  COUNTING_RULE_SKIP_DIRS,
  COUNTING_RULE_SOURCE_EXTS,
  CoverageMappingError,
  DEFAULT_MAPPING_REL,
  DELIVERY_FACE_EXTRA_ROOTS,
  DELIVERY_FACE_PACKAGE_JSON,
  classifyMergeContribution,
  deliveryFaceDistance,
  deriveDeliveryFacePaths,
  findCountingRuleImplementations,
  isCountingRuleCode,
  judgeCoverage,
  listSourceFiles,
  measureDeliveryFaceDistance,
  observedSubjects,
  parseMapping,
  readDeliveryFaceDeclaration,
  runCountingRuleSingleImplementationCheck,
  runCoverageCheck
};
