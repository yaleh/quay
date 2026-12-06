// @test-group product
// task gap-routine-semantic-dedup-scan-provider-connect-quad — POSITIONAL regression for the
// resolve-config→connect-provider sequence.
//
// The routine `semantic-dedup-scan` (runId `semantic-dedup-scan-1796485979137`, finding
// `provider-connect-quad`, verdict `real-duplication`) reported the same resolution sequence
// copied four times (cli/shared.ts ×2, mcp-server.ts, serve/serve.ts). It now lives ONCE, in
// `packages/quay/src/provider-connect.ts` (`connectResolvedProvider`). This file is what keeps
// it there: it counts the two statement forms that ARE the resolution — across every `.ts` file
// under `packages/quay/src/` — and requires EXACTLY ONE occurrence of each.
//
// Judged by POSITION, not by keyword (硬规则 2): `buildNonCodeMask` (checker-lib.ts, the repo's
// comment/string/template/regex mask) blanks every non-code character before the lines are
// matched, so a future comment or doc string that quotes the block neither satisfies nor
// violates the count.
//
// FOUR ARMS (the third and fourth are why this is not a tautology):
//   ① the REAL tree has exactly one occurrence of each step, both in provider-connect.ts;
//   ② a synthetic second copy IS counted (the guard is takeable-false);
//   ③ the same text inside comments / string literals is NOT counted (position judgment);
//   ④ an unreadable scan surface is `evaluated:false`, NOT "0 duplicates" (硬规则 3b).
// Plus a behavioral arm: the extracted function really returns a live connection bound to the
// configured provider — the extraction did not silently change what the four callers get.
//
// Run (scoped): node --test packages/quay/test/provider-connect-single-copy.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { buildNonCodeMask } from "../../../plugin/scripts/checker-lib.ts";
import { QUAY_NATIVE_CLI } from "./helpers/cli-entry.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../..");
const SRC_ROOT = path.join(REPO_ROOT, "packages/quay/src");
const HOME_REL = "provider-connect.ts";

/** The two statements that ARE the resolve→connect sequence. Line-anchored so a mention that is
 *  not a statement of its own (e.g. inside a longer expression or a comment) cannot match. */
const RESOLUTION_STEPS = [
  { name: "providerMcpEntry-argv", re: /^\s*const \[command, \.\.\.args\] = providerMcpEntry\(provider\);$/ },
  { name: "resolveProviderEnv", re: /^\s*env: resolveProviderEnv\(cfg, provider\),$/ },
];

/** Every `.ts` file under `root`, relative, sorted. `node_modules`/`dist` never exist under a src
 *  tree but are skipped defensively so a future fixture cannot smuggle a counted copy. */
function listTsFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      const nextRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === "dist") continue;
        walk(full, nextRel);
      } else if (e.isFile() && e.name.endsWith(".ts")) {
        out.push(nextRel);
      }
    }
  };
  walk(root, "");
  return out.sort();
}

/** `src` with every non-code position blanked to a space, length-preserving — so offsets/lines
 *  still line up with the original file while comment/string text can never match. */
function blankNonCode(src) {
  const mask = buildNonCodeMask(src);
  let out = "";
  for (let i = 0; i < src.length; i++) out += mask[i] === 1 ? (src[i] === "\n" ? "\n" : " ") : src[i];
  return out;
}

/**
 * Count code-position occurrences of each RESOLUTION step under `root`.
 *
 * `evaluated:false` means the surface could not be READ (missing root / no `.ts` files) — a
 * distinct outcome from `evaluated:true` with zero hits (硬规则 3b: "could not read" must never
 * share an output shape with "read it and it was clean").
 */
function scanResolutionSteps(root) {
  const out = { evaluated: false, reason: null, scannedFiles: 0, hits: [] };
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    out.reason = `scan root missing or not a directory: ${root}`;
    return out;
  }
  const files = listTsFiles(root);
  if (files.length === 0) {
    out.reason = "scan surface has no .ts files — nothing was read, so nothing was verified";
    return out;
  }
  out.scannedFiles = files.length;
  for (const rel of files) {
    const lines = blankNonCode(fs.readFileSync(path.join(root, rel), "utf8")).split("\n");
    for (let i = 0; i < lines.length; i++) {
      for (const step of RESOLUTION_STEPS) {
        if (step.re.test(lines[i])) out.hits.push({ file: rel, line: i + 1, step: step.name });
      }
    }
  }
  out.evaluated = true;
  return out;
}

function hitsFor(scan, stepName) {
  return scan.hits.filter((h) => h.step === stepName);
}

// ① the REAL tree — exactly one implementation, in its declared home.
test("real tree: each resolve→connect step appears EXACTLY once, in provider-connect.ts", () => {
  const scan = scanResolutionSteps(SRC_ROOT);
  assert.equal(scan.evaluated, true, `scan surface unreadable: ${scan.reason}`);
  // A 0-hit count is anchor drift, never a pass: the one implementation MUST exist.
  for (const step of RESOLUTION_STEPS) {
    const hits = hitsFor(scan, step.name);
    assert.equal(
      hits.length,
      1,
      `expected exactly ONE code-position occurrence of '${step.name}' under packages/quay/src, got ${hits.length}: ` +
        JSON.stringify(hits) +
        " — 0 means this guard's anchor no longer matches (re-anchor it); >1 means the copy came back",
    );
    assert.equal(hits[0].file, HOME_REL, `'${step.name}' must live in ${HOME_REL}, found in ${hits[0].file}:${hits[0].line}`);
  }
});

// ② takeable-false: a second copy is counted.
test("fixture with a second copy: the guard counts 2 (takeable false)", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quay-pc-dup-"));
  try {
    fs.writeFileSync(
      path.join(root, "copy-a.ts"),
      "export async function a(cfg, providerId) {\n" +
        "  const provider = activeProvider(cfg, providerId);\n" +
        "  const [command, ...args] = providerMcpEntry(provider);\n" +
        "  return connectProvider({\n" +
        "    command,\n" +
        "    args,\n" +
        "    env: resolveProviderEnv(cfg, provider),\n" +
        "  });\n" +
        "}\n",
    );
    const once = scanResolutionSteps(root);
    assert.equal(once.evaluated, true);
    assert.equal(once.hits.length, 2, "one copy must yield one hit per step");
    fs.writeFileSync(
      path.join(root, "copy-b.ts"),
      "export async function b(cfg, providerId) {\n" +
        "  const provider = activeProvider(cfg, providerId);\n" +
        "  const [command, ...args] = providerMcpEntry(provider);\n" +
        "  return connectProvider({\n" +
        "    command,\n" +
        "    args,\n" +
        "    env: resolveProviderEnv(cfg, provider),\n" +
        "  });\n" +
        "}\n",
    );
    const twice = scanResolutionSteps(root);
    assert.equal(twice.evaluated, true);
    assert.equal(twice.hits.length, 4, "the second copy MUST be counted — a guard that cannot red is not a guard");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ③ position judgment: comment / string mentions never count.
test("fixture mentioning the steps only in comments and strings: 0 hits, evaluated:true", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quay-pc-nocode-"));
  try {
    fs.writeFileSync(
      path.join(root, "mentions.ts"),
      "// const [command, ...args] = providerMcpEntry(provider);\n" +
        "/* env: resolveProviderEnv(cfg, provider), */\n" +
        'const quoted = "env: resolveProviderEnv(cfg, provider),";\n' +
        "export const mentioned = quoted;\n",
    );
    const scan = scanResolutionSteps(root);
    assert.equal(scan.evaluated, true, "a readable surface is evaluated even when it has 0 hits");
    assert.equal(scan.hits.length, 0, `comment/string mentions must not count: ${JSON.stringify(scan.hits)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ④ hard rule 3b: an unreadable surface is a DISTINCT outcome, not a clean count of 0.
test("unreadable surface: evaluated:false, never 0-duplicates", () => {
  const missing = scanResolutionSteps(path.join(os.tmpdir(), "quay-pc-does-not-exist-xyz"));
  assert.equal(missing.evaluated, false);
  assert.match(String(missing.reason), /missing or not a directory/);
  assert.equal(missing.hits.length, 0);

  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "quay-pc-empty-"));
  try {
    const res = scanResolutionSteps(empty);
    assert.equal(res.evaluated, false);
    assert.match(String(res.reason), /no \.ts files/);
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});

// Behavior arm: the extraction preserves what the four call sites used to do — a LIVE connection
// to the resolved provider, with the resolved provider entry alongside it.
test("connectResolvedProvider returns a live connection + the resolved provider entry", async () => {
  const { loadConfig } = await import("../src/config.ts");
  const { connectResolvedProvider } = await import("../src/provider-connect.ts");

  const tasksDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-pc-tasks-"));
  const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "quay-pc-ws-"));
  const nativeProviderDir = path.join(REPO_ROOT, "packages", "quay-native", "bin");
  try {
    execFileSync("node", [QUAY_NATIVE_CLI, "task", "create", "PC-1", "--title", "connect smoke",
      "--status", "todo",
      "--body", "## Proposal\nA sufficiently long proposal section for the shape gate to accept.\n" +
                "## Plan\nA sufficiently long plan section for the shape gate to accept.\n" +
                "## AC\n- [ ] a sufficiently long acceptance criterion line here\n" +
                "## DoD\n- [ ] a sufficiently long definition-of-done line here\n"], {
      env: { ...process.env, QUAY_NATIVE_TASKS_DIR: tasksDir },
    });

    fs.mkdirSync(path.join(workspaceRoot, ".quay"), { recursive: true });
    fs.writeFileSync(
      path.join(workspaceRoot, ".quay", "config.yml"),
      [
        "providers:",
        "  native:",
        "    enabled: true",
        `    path: "${nativeProviderDir.replaceAll("\\", "\\\\")}"`,
        `    tasks_dir: "${tasksDir.replaceAll("\\", "\\\\")}"`,
        `    mcp_entry: ["node", "${QUAY_NATIVE_CLI.replaceAll("\\", "\\\\")}", "mcp"]`,
        "    env:",
        `      QUAY_NATIVE_TASKS_DIR: "${tasksDir.replaceAll("\\", "\\\\")}"`,
        "",
      ].join("\n"),
    );

    const cfg = loadConfig(workspaceRoot);
    const connected = await connectResolvedProvider(cfg, undefined);
    try {
      assert.equal(connected.provider.id, "native", "the default enabled provider must be resolved and returned");
      assert.equal(typeof connected.client.close, "function", "a live ProviderClient must come back");
      const listed = await connected.client.taskList();
      assert.deepEqual(listed.tasks.map((t) => t.id), ["PC-1"], "the connection must reach the configured task store");
    } finally {
      await connected.client.close();
    }
  } finally {
    fs.rmSync(tasksDir, { recursive: true, force: true });
    fs.rmSync(workspaceRoot, { recursive: true, force: true });
  }
});
