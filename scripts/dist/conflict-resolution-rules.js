import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/conflict-resolution-rules.ts
import fs from "node:fs";
import path2 from "node:path";

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/gate-script-base.ts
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

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/conflict-resolution-rules.ts
var DUAL_COPY_DIRS = [
  { dir: ".claude/workflows", peer: "plugin/workflows" },
  { dir: "plugin/workflows", peer: ".claude/workflows" }
];
function dualCopyPeer(rel) {
  const norm = rel.split(path2.sep).join("/");
  for (const { dir, peer } of DUAL_COPY_DIRS) {
    const prefix = `${dir}/`;
    if (!norm.startsWith(prefix)) continue;
    const base = norm.slice(prefix.length);
    if (base === "" || base.includes("/") || base.includes("..") || base.includes("\\")) continue;
    return `${peer}/${base}`;
  }
  return null;
}
function isDualCopyFile(rel) {
  return dualCopyPeer(rel) !== null;
}
var TAKE_DEVELOP_DOC_RULES = [
  {
    id: "tick-doc",
    selector: /^orchestration\/[^/]*-tick-core\.md$/,
    note: "tick doc (orchestration/*-tick-core.md)",
    forbid: "\u26D4 do NOT hand-merge."
  },
  {
    id: "outline-doc",
    selector: "docs/proposals/quay-product-outline.md",
    note: "outline doc",
    forbid: "\u26D4 do NOT hand-merge the counts."
  }
];
function selectorMatches(selector, norm) {
  return typeof selector === "string" ? norm === selector : selector.test(norm);
}
function takeDevelopDocRule(rel) {
  const norm = rel.split(path2.sep).join("/");
  for (const rule of TAKE_DEVELOP_DOC_RULES) {
    if (selectorMatches(rule.selector, norm)) return rule;
  }
  return null;
}
function isTakeDevelopDoc(rel) {
  return takeDevelopDocRule(rel) !== null;
}
function renderTakeDevelopDocRule(rule) {
  const target = typeof rule.selector === "string" ? rule.selector : "<file>";
  return `${rule.note}: take the develop version (\`git checkout develop -- ${target}\`); ${rule.forbid}`;
}
function takeDevelopDocPromptRules() {
  return TAKE_DEVELOP_DOC_RULES.map(renderTakeDevelopDocRule);
}
var TICK_DOC_RULE_ID = "tick-doc";
function isTickDoc(rel) {
  return takeDevelopDocRule(rel)?.id === TICK_DOC_RULE_ID;
}
var DELETE_SIDE_CODES = /* @__PURE__ */ new Set(["DU", "UD"]);
function conflictAction(rel, status) {
  if (DELETE_SIDE_CODES.has(status)) {
    return {
      kind: "delete-side",
      reason: `modify/delete conflict (${status}) \u2014 accept the deletion with \`git rm\``,
      peer: null
    };
  }
  if (isDualCopyFile(rel)) {
    return {
      kind: "dual-copy-sync",
      reason: "dual-copy conflict \u2014 take develop's version, then re-sync BOTH copies byte-identical",
      peer: dualCopyPeer(rel)
    };
  }
  const takeDevelop = takeDevelopDocRule(rel);
  if (takeDevelop) {
    return {
      kind: "take-develop",
      reason: `${takeDevelop.note} conflict \u2014 take the develop version (rule: ${takeDevelop.id})`,
      peer: null
    };
  }
  return { kind: "manual", reason: "not a machine-decidable rule \u2014 resolve semantically", peer: null };
}
function resolveConflictMechanically(root, rel, status) {
  const action = conflictAction(rel, status);
  const norm = rel.split(path2.sep).join("/");
  switch (action.kind) {
    case "take-develop": {
      const r = git(root, ["checkout", "develop", "--", norm]);
      if (r.status !== 0) return { rel: norm, action: action.kind, resolved: false, reason: `git checkout develop -- ${norm} failed: ${r.stderr.trim()}` };
      return { rel: norm, action: action.kind, resolved: true, reason: `restored ${norm} from develop` };
    }
    case "delete-side": {
      const r = git(root, ["rm", norm]);
      if (r.status !== 0) return { rel: norm, action: action.kind, resolved: false, reason: `git rm ${norm} failed: ${r.stderr.trim()}` };
      return { rel: norm, action: action.kind, resolved: true, reason: `accepted the deletion of ${norm} (${status})` };
    }
    case "dual-copy-sync": {
      const checkout = git(root, ["checkout", "develop", "--", norm]);
      if (checkout.status !== 0) return { rel: norm, action: action.kind, resolved: false, reason: `git checkout develop -- ${norm} failed: ${checkout.stderr.trim()}` };
      const peer = action.peer;
      if (peer == null) return { rel: norm, action: action.kind, resolved: false, reason: "dual-copy peer could not be derived" };
      const abs = path2.join(root, norm);
      const peerAbs = path2.join(root, peer);
      try {
        const content = fs.readFileSync(abs, "utf8");
        fs.mkdirSync(path2.dirname(peerAbs), { recursive: true });
        fs.writeFileSync(peerAbs, content, "utf8");
      } catch (e) {
        return { rel: norm, action: action.kind, resolved: false, reason: `byte-identical re-sync failed: ${e.message}` };
      }
      const add = git(root, ["add", norm, peer]);
      if (add.status !== 0) return { rel: norm, action: action.kind, resolved: false, reason: `git add ${norm} ${peer} failed: ${add.stderr.trim()}` };
      return { rel: norm, action: action.kind, resolved: true, reason: `re-synced ${norm} \u2194 ${peer} byte-identical from develop` };
    }
    case "manual":
      return { rel: norm, action: action.kind, resolved: false, reason: "manual resolution required (not machine-decidable)" };
  }
}
var RESOLVE_ALL_FLAG = "--resolve-all";
var UNMERGED_CODES = /* @__PURE__ */ new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);
function listUnmergedFiles(root) {
  const r = git(root, ["status", "--porcelain", "-z"]);
  if (r.status !== 0) {
    return { files: [], error: `git status --porcelain failed (exit ${r.status}): ${r.stderr.trim() || "(no stderr)"}` };
  }
  const files = [];
  const records = r.stdout.split("\0");
  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (rec.length < 4) continue;
    const xy = rec.slice(0, 2);
    if (xy.startsWith("R") || xy.startsWith("C")) {
      i += 1;
      continue;
    }
    if (!UNMERGED_CODES.has(xy)) continue;
    files.push({ rel: rec.slice(3).split(path2.sep).join("/"), status: xy });
  }
  return { files, error: null };
}
function resolveAllConflictsMechanically(root) {
  const { files, error } = listUnmergedFiles(root);
  const batch = { root, resolved: [], manual: [], total: files.length };
  if (error) return { readError: error, batch };
  for (const f of files) {
    const action = conflictAction(f.rel, f.status);
    if (action.kind === "manual") {
      batch.manual.push({ rel: f.rel, action: "manual", resolved: false, reason: `[${f.status}] ${action.reason}` });
      continue;
    }
    const res = resolveConflictMechanically(root, f.rel, f.status);
    if (res.resolved) batch.resolved.push(res);
    else batch.manual.push(res);
  }
  return { readError: null, batch };
}
function formatBatchResolution(batch) {
  const lines = [
    `conflict-resolve-all ${batch.root}: ${batch.total} unmerged path(s) \u2014 ${batch.resolved.length} machine-resolved, ${batch.manual.length} need your judgment`
  ];
  for (const r of batch.resolved) lines.push(`  RESOLVED ${r.action}: ${r.rel} \u2014 ${r.reason}`);
  for (const m of batch.manual) lines.push(`  MANUAL ${m.rel} \u2014 ${m.reason}`);
  const deletions = batch.resolved.filter((r) => r.action === "delete-side");
  if (deletions.length > 0) {
    lines.push(
      `  NOTE accepted deletion(s): ${deletions.map((d) => d.rel).join(", ")} \u2014 develop's version is still at \`git show develop:<file>\`; if your branch deleted it intentionally, apply rule (5)'s absorb-then-rm judgment.`
    );
  }
  if (batch.manual.length > 0) {
    lines.push(`  \u21D2 handle ONLY the MANUAL files above (code semantic union / task-file per-hunk union / modify-delete judgment), then \`git add\` + \`git commit --no-edit\`.`);
  }
  return lines.join("\n");
}
function usage() {
  return "usage: conflict-resolution-rules.ts --judge <rel> <status> [--json]\n       conflict-resolution-rules.ts --resolve <root> <rel> <status> [--json]\n       conflict-resolution-rules.ts --resolve-all <root> [--json]\n       conflict-resolution-rules.ts --render-prompt-rules\nExit: 0 = definite machine action / resolved; 1 = manual (not machine-resolvable) / resolution failed; 2 = usage";
}
function main(argv) {
  const args = argv;
  if (args.includes("-h") || args.includes("--help")) {
    process.stdout.write(usage() + "\n");
    return 2;
  }
  const asJson = args.includes("--json");
  const rest = args.filter((a) => a !== "--json");
  const judgeIdx = rest.indexOf("--judge");
  const resolveIdx = rest.indexOf("--resolve");
  const resolveAllIdx = rest.indexOf(RESOLVE_ALL_FLAG);
  const renderIdx = rest.indexOf("--render-prompt-rules");
  if ([judgeIdx, resolveIdx, resolveAllIdx, renderIdx].filter((i) => i !== -1).length > 1) {
    process.stderr.write(usage() + "\n");
    return 2;
  }
  if (renderIdx !== -1) {
    for (const line of takeDevelopDocPromptRules()) process.stdout.write(line + "\n");
    return 0;
  }
  if (resolveAllIdx !== -1) {
    const root = rest[resolveAllIdx + 1];
    if (!root) {
      process.stderr.write(usage() + "\n");
      return 2;
    }
    const { readError, batch } = resolveAllConflictsMechanically(root);
    if (asJson) {
      process.stdout.write(JSON.stringify({ readError, ...batch }, null, 2) + "\n");
    } else if (readError) {
      process.stdout.write(`conflict-resolve-all ${root}: NOT EVALUATED \u2014 ${readError}
`);
    } else {
      process.stdout.write(formatBatchResolution(batch) + "\n");
    }
    if (readError) return 1;
    return batch.manual.length === 0 ? 0 : 1;
  }
  if (judgeIdx !== -1) {
    const rel = rest[judgeIdx + 1];
    const status = rest[judgeIdx + 2];
    if (!rel || !status) {
      process.stderr.write(usage() + "\n");
      return 2;
    }
    const action = conflictAction(rel, status);
    if (asJson) process.stdout.write(JSON.stringify(action, null, 2) + "\n");
    else process.stdout.write(`conflict-action: ${rel} [${status}] \u21D2 ${action.kind} \u2014 ${action.reason}${action.peer ? ` (peer: ${action.peer})` : ""}
`);
    return action.kind === "manual" ? 1 : 0;
  }
  if (resolveIdx !== -1) {
    const root = rest[resolveIdx + 1];
    const rel = rest[resolveIdx + 2];
    const status = rest[resolveIdx + 3];
    if (!root || !rel || !status) {
      process.stderr.write(usage() + "\n");
      return 2;
    }
    const res = resolveConflictMechanically(root, rel, status);
    if (asJson) process.stdout.write(JSON.stringify(res, null, 2) + "\n");
    else process.stdout.write(`conflict-resolve: ${rel} [${status}] \u21D2 ${res.resolved ? "resolved" : "not-resolved"} (${res.action}) \u2014 ${res.reason}
`);
    return res.resolved ? 0 : 1;
  }
  process.stderr.write(usage() + "\n");
  return 2;
}
if (isDirectEntrySafe("conflict-resolution-rules")) process.exit(main(process.argv.slice(2)));
export {
  DELETE_SIDE_CODES,
  DUAL_COPY_DIRS,
  RESOLVE_ALL_FLAG,
  TAKE_DEVELOP_DOC_RULES,
  UNMERGED_CODES,
  conflictAction,
  dualCopyPeer,
  formatBatchResolution,
  isDualCopyFile,
  isTakeDevelopDoc,
  isTickDoc,
  listUnmergedFiles,
  renderTakeDevelopDocRule,
  resolveAllConflictsMechanically,
  resolveConflictMechanically,
  takeDevelopDocPromptRules,
  takeDevelopDocRule
};
