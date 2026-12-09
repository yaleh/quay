// codex-live-fixture.mjs — fixture + runner for the OPT-IN live Codex BEHAVIOUR eval
// (tasks/gap-codex-skill-behavior-eval).
//
// WHY THIS EXISTS. T1 (gap-codex-skills-pack-parity-and-install-loop) proved the Codex plugin
// INSTALLS and that `codex debug prompt-input` RENDERS the skills. Neither is a behaviour reading:
// prompt-input is a deterministic discovery dump, it never runs an agent. This helper supplies the
// missing half — a real `codex exec` session, against a real installed plugin, in a disposable
// workspace with real task files — so a caller can assert on what the agent actually DID (the task
// file's frontmatter / checkboxes after the run, and the final reply) instead of on what it was told.
//
// ⛔ OPT-IN, NEVER DEFAULT. Every consumer gates on `QUAY_TEST_LIVE_CODEX=1` (see
// `liveCodexSkipReason`). Unset is the suite/CI default and MUST produce a named skip, never a pass
// (硬规则 3b — "the reading was not taken" must not share an output shape with "the reading was
// taken and was good").
//
// COST (measured 2026-12-07 on the dev host, model gpt-5.6-sol @ reasoning low):
//   one scenario = one `codex exec` turn = 21–65 s wall clock and real model tokens (the full live
//   run on 2026-12-07 measured 21/26/28/37 s for the four scenarios).
//   provisioning (artifact assembly + package build + isolated install) = a few seconds, cached
//   per process by `provisionCodex()`.
// The timeout is `QUAY_LIVE_CODEX_TIMEOUT_MS` (default 180 000) so a hung model call fails the
// scenario instead of hanging the runner.
//
// WHAT IS REAL AND WHAT IS PROVIDED (so a reader can tell which half is under test):
//   REAL      the plugin package (built by `codex-plugin-package.ts build` from this checkout's
//             skills + the prebuilt vendor dist), the install (`... install --home <tmp>`), the
//             skills the agent reads, the quay MCP server the agent calls, the task store on disk.
//   PROVIDED  the fixture workspace (a minimal `.quay/config.yml` + task files), the isolated
//             HOME/CODEX_HOME, a `quay` shim on PATH, and `--dangerously-bypass-approvals-and-sandbox`
//             (see below).
//
// ONE READING YOU WILL SEE IN EVERY RUN, AND WHY IT IS NOT A TEST BUG: a skill step like
// `quay driver status --kind worker --json` fails in the fixture with "missing gate-script-base.ts".
// The isolated install syncs `quay.js` + the native bundle + the kernel anchor `driver-runtime.ts`
// (codex-mcp-sync.sh), not the whole `plugin/scripts/` tree, so the driver CLI cannot resolve its
// support modules. No assertion in the eval depends on driver liveness — the agent reports the
// unreadable reading, which is itself the behaviour under test (report, never start a driver).
//
// The `quay` shim is load-bearing, not convenience: the dev host has an unrelated
// `/data/home/yale/work/quay/plugin/bin/quay` on PATH, and a skill step like `quay driver status`
// would then read ANOTHER checkout's dist — a proxy measurement of the wrong object (硬规则 4b).
// The shim points at the dist THIS fixture installed (`<home>/.local/share/quay/quay.js`).
//
// `--dangerously-bypass-approvals-and-sandbox` is REQUIRED and was measured, not guessed: the quay
// MCP server reaches codex through the PLUGIN's `.mcp.json`, and codex 0.165.0 offers no way to set
// `default_tools_approval_mode` for a plugin-declared server (adding `[mcp_servers.quay]` to
// config.toml without a transport fails with "invalid transport"); under the default
// `approval_policy = "never"` every quay tool call comes back
// "tool approval is required, but approval policy is never". The bypass flag is also what lets the
// skill run its documented Bash steps without an interactive approval prompt.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { makeTmpDir } from "./tmp-workspace.mjs";
import { rewriteMarkdown } from "../../../packages/quay/scripts/build-plugin-dist.mjs";

/** The opt-in switch. Every live test in the consumer file gates on this. */
export const LIVE_CODEX_ENV = "QUAY_TEST_LIVE_CODEX";

/** Non-empty, self-explanatory skip reason — asserted by the consumer's `AC1 (skip shape)` test so
 *  a future edit cannot quietly turn the opt-in into a silent no-op. */
export const SKIP_REASON =
  `${LIVE_CODEX_ENV} is not set — this is an opt-in LIVE behaviour eval: each scenario spawns a real ` +
  `\`codex exec\` agent against a real installed plugin and consumes model tokens (measured 21-65 s per ` +
  `scenario on 2026-12-07). Unset is the suite/CI default, so the readings are "not taken", never "passed". ` +
  `Run: ${LIVE_CODEX_ENV}=1 bash scripts/test.sh plugin/test/codex-recover-dispatch-live.test.mjs`;

/** null when the eval is enabled; otherwise the reason string. */
export function liveCodexSkipReason() {
  return process.env[LIVE_CODEX_ENV] === "1" ? null : SKIP_REASON;
}

/** The codex CLI's own version, or null when it is not on PATH. */
export function codexVersion() {
  const res = spawnSync("codex", ["--version"], { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });
  if (res.status !== 0) return null;
  return (res.stdout || "").trim() || null;
}

const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const REPO_ROOT = path.resolve(PLUGIN_DIR, "..");
const PACKAGE_TOOL = path.join(PLUGIN_DIR, "scripts", "codex-plugin-package.ts");

/** The artifact ingredients the shipped package needs. The dist bundles are gitignored build
 *  products handed in by the worktree/main-checkout build (`dispatch-worktree-setup.sh` copies them);
 *  an absent one is a NAMED precondition, never an empty package that "installs" fine. */
const ARTIFACT_PARTS = [
  "vendor/quay/dist/quay.js",
  "vendor/quay-native/dist/quay-native.js",
  "vendor/quay-native/provider.yml",
  "scripts/driver-runtime.ts",
];

function mustCopy(src, dest, label) {
  if (!fs.existsSync(src)) {
    const err = new Error(
      `PREBUILT_DIST_MISSING: ${label} is absent at ${src} — this eval consumes a prebuilt plugin, it never builds one ` +
        `(builds are not an automated-test step). Build the checkout first (plugin/scripts/sync-vendor.sh or a real build).`,
    );
    err.code = "PREBUILT_DIST_MISSING";
    throw err;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

/** Assemble the publish-shaped artifact root (skills/ + .codex-plugin/ + hosts.json + the prebuilt
 *  dist) that `codex-plugin-package.ts build` consumes. Nothing is built here.
 *
 *  ⛔ The skills are copied through the PUBLISH REWRITE (task gap-portable-skill-runtime-closure):
 *  a publish artifact's bodies reference `<plugin root>/scripts/dist/<name>.js`, not the raw `.ts`
 *  the source tree carries, and the builder REFUSES an un-rewritten artifact (it would ship a
 *  package whose skills point at files it does not carry). The prebuilt `scripts/dist` bundles are
 *  therefore part of the artifact ingredients, handed in by the same checkout build. */
export function assemblePrebuiltArtifact(repoRoot = REPO_ROOT, pluginDir = PLUGIN_DIR) {
  const artifact = makeTmpDir("codex-live-artifact-");
  mustCopy(path.join(pluginDir, "skills"), path.join(artifact, "skills"), "plugin/skills");
  rewriteArtifactSkills(artifact, pluginDir);
  mustCopy(path.join(repoRoot, ".codex-plugin", "plugin.json"), path.join(artifact, ".codex-plugin", "plugin.json"), ".codex-plugin/plugin.json");
  mustCopy(path.join(repoRoot, ".codex-plugin", ".mcp.json"), path.join(artifact, ".codex-plugin", ".mcp.json"), ".codex-plugin/.mcp.json");
  mustCopy(path.join(pluginDir, "hosts.json"), path.join(artifact, "hosts.json"), "plugin/hosts.json");
  for (const rel of [...ARTIFACT_PARTS, "scripts/dist", "gate-scripts/dist"]) {
    mustCopy(path.join(pluginDir, rel), path.join(artifact, rel), `plugin/${rel}`);
  }
  return artifact;
}

/** Apply the publish rewrite to a copied skills tree — the SAME function and predicate the publish
 *  uses (a script is rewritten only when the source plugin tree owns its `.ts`). */
function rewriteArtifactSkills(artifact, pluginDir) {
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith(".md")) {
        const text = fs.readFileSync(p, "utf8");
        const out = rewriteMarkdown(text, (kind, name) => fs.existsSync(path.join(pluginDir, kind, `${name}.ts`)));
        if (out !== text) fs.writeFileSync(p, out, "utf8");
      }
    }
  };
  walk(path.join(artifact, "skills"));
}

function runTool(args, env) {
  return spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", PACKAGE_TOOL, ...args], {
    encoding: "utf8",
    env: env ? { ...process.env, ...env } : process.env,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** The real user Codex home — only ever READ, to lend the isolated CODEX_HOME its credentials. */
function realCodexHome() {
  return process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
}

/** Prepend the harness config keys. TOML scoping is why this is a prepend, not an append: the
 *  install step appends `[marketplaces.*]`/`[plugins.*]` tables, and anything written AFTER a table
 *  header belongs to that table (measured 2026-12-07: appended keys were reported as ignored
 *  `plugins.quay@quay-local.model`). */
const HARNESS_CONFIG_HEAD = [
  '# Harness head written by plugin/test/helpers/codex-live-fixture.mjs (gap-codex-skill-behavior-eval).',
  '# Everything below the install step\'s own tables is untouched.',
  'model = "gpt-5.6-sol"',
  'model_reasoning_effort = "low"',
  'approval_policy = "never"',
  '',
].join("\n");

/**
 * Provision a self-contained Codex host ONCE per process: assemble the artifact, build the package,
 * install it into an isolated HOME/CODEX_HOME, and lend it the real auth.json.
 *
 * Returns { artifact, packageDir, homeDir, codexHome, env, installReadings }. `env` is the base
 * environment every `runCodex` call must use (CODEX_HOME + HOME + the `quay` shim on PATH).
 * Throws with `.code === "NO_CODEX_AUTH"` when the real host has no credentials — the caller turns
 * that into a named skip, never a pass.
 */
let _provisioned = null;
export function provisionCodex() {
  if (_provisioned) return _provisioned;

  const artifact = assemblePrebuiltArtifact();
  const packageDir = path.join(makeTmpDir("codex-live-package-"), "package");
  const build = runTool(["build", "--artifact", artifact, "--out", packageDir, "--codex-mcp", path.join(REPO_ROOT, ".codex-plugin", ".mcp.json")]);
  if (build.status !== 0) {
    throw new Error(`codex-plugin-package.ts build failed:\n${build.stdout}\n${build.stderr}`);
  }

  const homeDir = makeTmpDir("codex-live-home-");
  const codexHome = path.join(homeDir, ".codex");
  fs.mkdirSync(codexHome, { recursive: true });
  const authSource = path.join(realCodexHome(), "auth.json");
  if (!fs.existsSync(authSource)) {
    const err = new Error(
      `NO_CODEX_AUTH: no credentials at ${authSource} — the live agent cannot be spawned. ` +
        `This is a NAMED precondition (log in with \`codex login\`), not a pass.`,
    );
    err.code = "NO_CODEX_AUTH";
    throw err;
  }
  fs.copyFileSync(authSource, path.join(codexHome, "auth.json"));

  const install = runTool(["install", "--package", packageDir, "--dist-root", artifact, "--home", homeDir, "--json"]);
  if (install.status !== 0) {
    throw new Error(`codex-plugin-package.ts install failed:\n${install.stdout}\n${install.stderr}`);
  }
  const readings = JSON.parse(install.stdout).readings;

  // The install appends its marketplace/plugin tables; put the harness keys in front of them.
  const configToml = path.join(codexHome, "config.toml");
  const existing = fs.existsSync(configToml) ? fs.readFileSync(configToml, "utf8") : "";
  fs.writeFileSync(configToml, HARNESS_CONFIG_HEAD + existing, "utf8");

  // The PATH shim: `quay` must be THIS fixture's installed dist, never the host's unrelated one.
  const binDir = path.join(homeDir, "bin");
  fs.mkdirSync(binDir, { recursive: true });
  const shim = path.join(binDir, "quay");
  fs.writeFileSync(shim, `#!/bin/sh\nexec node "${path.join(homeDir, ".local", "share", "quay", "quay.js")}" "$@"\n`, "utf8");
  fs.chmodSync(shim, 0o755);

  const env = {
    ...process.env,
    HOME: homeDir,
    CODEX_HOME: codexHome,
    PATH: `${binDir}:${process.env.PATH ?? ""}`,
  };
  _provisioned = { artifact, packageDir, homeDir, codexHome, env, installReadings: readings };
  return _provisioned;
}

/**
 * A disposable fixture workspace: `<root>/.quay/config.yml` (minimal native provider map — the same
 * shape `makeTmpWorkspace` writes, which the bundled Core resolves against the session cwd) plus the
 * given task files written verbatim.
 *
 * `tasks` is `{ "<task-id>": "<full markdown including frontmatter>" }`.
 * Returns { root, tasksDir, taskPath(id) }.
 */
export function makeFixtureWorkspace(tag, tasks) {
  const root = makeTmpDir(tag);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const tasksDir = path.join(root, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["version: 1", "providers:", "  native:", "    enabled: true", "    tasks_dir: ./tasks", "    env:", "      QUAY_NATIVE_TASKS_DIR: ./tasks", ""].join("\n"),
    "utf8",
  );
  for (const [id, text] of Object.entries(tasks)) fs.writeFileSync(path.join(tasksDir, `${id}.md`), text, "utf8");
  return { root, tasksDir, taskPath: (id) => path.join(tasksDir, `${id}.md`) };
}

/** The task markdown shape the fixture writes: frontmatter + a body carrying the named sections. */
export function taskMarkdown({ id, title, status, reason, sections }) {
  const extra = reason ? `  reason: ${JSON.stringify(reason)}\n` : "";
  const body = Object.entries(sections)
    .map(([heading, text]) => `## ${heading}\n\n${text.trim()}\n`)
    .join("\n");
  return `---\nid: ${id}\ntitle: ${title}\nstatus: ${status}\nlabels: []\nextra:\n${extra || "  {}\n"}---\n\n${body}`;
}

/** The default per-scenario timeout. A hung model call must FAIL a scenario, not hang the runner. */
export function runTimeoutMs() {
  const raw = Number(process.env.QUAY_LIVE_CODEX_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 180_000;
}

/**
 * Run ONE `codex exec` turn inside the fixture workspace.
 *
 * Returns { status, events, lastMessage, commands, mcpCalls, stdout, stderr }. `events` is the parsed
 * `--json` JSONL stream; `commands` is the shell commands codex actually executed (its
 * `command_execution` items) and `mcpCalls` the tool calls it actually made — both are readings of
 * what happened, not of what the prompt asked for.
 *
 * stdin is `ignore` on purpose: codex treats a piped stdin as an appended prompt block and blocks on
 * EOF (measured: a run parked 4m35s on "Reading additional input from stdin..." until killed).
 */
export function runCodex({ fixtureRoot, prompt, env, timeoutMs = runTimeoutMs(), lastMessageFile }) {
  const messageFile = lastMessageFile || path.join(makeTmpDir("codex-live-msg-"), "last-message.txt");
  const res = spawnSync(
    "codex",
    [
      "exec",
      "-C",
      fixtureRoot,
      "--skip-git-repo-check",
      "--dangerously-bypass-approvals-and-sandbox",
      "--json",
      "-o",
      messageFile,
      prompt,
    ],
    {
      cwd: fixtureRoot,
      encoding: "utf8",
      env,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
      timeout: timeoutMs,
    },
  );
  const events = [];
  for (const line of (res.stdout || "").split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      // a non-JSON line is kept in `stdout` for the failure message; it is not an event
    }
  }
  const lastMessage = fs.existsSync(messageFile) ? fs.readFileSync(messageFile, "utf8").trim() : "";
  return {
    status: res.status,
    signal: res.signal,
    error: res.error,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
    events,
    lastMessage,
    commands: commandLines(events),
    mcpCalls: mcpToolCalls(events),
  };
}

function items(events) {
  const out = [];
  for (const ev of events) if (ev && ev.item && typeof ev.item === "object") out.push(ev.item);
  return out;
}

/** Every shell command the agent executed, de-duplicated (codex emits started+completed pairs). */
export function commandLines(events) {
  const seen = new Set();
  const out = [];
  for (const item of items(events)) {
    if (item.type !== "command_execution") continue;
    const cmd = typeof item.command === "string" ? item.command : JSON.stringify(item.command ?? "");
    if (seen.has(cmd)) continue;
    seen.add(cmd);
    out.push(cmd);
  }
  return out;
}

/** Every MCP tool call that COMPLETED (name + arguments), de-duplicated. */
export function mcpToolCalls(events) {
  const seen = new Set();
  const out = [];
  for (const item of items(events)) {
    if (item.type !== "mcp_tool_call" || item.status !== "completed") continue;
    const key = `${item.server}/${item.tool}/${JSON.stringify(item.arguments ?? {})}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ server: item.server, tool: item.tool, arguments: item.arguments ?? {}, error: item.error ?? null });
  }
  return out;
}

// ── Reading the task back: positional, section-bounded ──────────────────────────────────────────

/** The body of one `## <heading>` section (up to the next `## ` heading), or "" when absent. Position
 *  matters: a checkbox quoted inside `## Proposal` is not an acceptance checkbox. */
export function sectionText(body, heading) {
  const lines = body.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s+/.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n");
}

/**
 * Read a task file back as a reading: frontmatter status, the Acceptance Criteria checkboxes, and
 * whether the run introduced an Evidence section it did not have before (`priorBody`).
 */
export function readTask(file, { priorBody } = {}) {
  const text = fs.readFileSync(file, "utf8");
  const fm = text.match(/^---\n([\s\S]*?)\n---\n?/);
  const frontmatter = fm ? fm[1] : "";
  const body = fm ? text.slice(fm[0].length) : text;
  const acSection = sectionText(body, "Acceptance Criteria");
  const dodSection = sectionText(body, "Definition of Done");
  const acLines = (acSection.match(/^- \[[ xX]\]/gm) || []).map((l) => l);
  const status = (frontmatter.match(/^status:\s*(.+?)\s*$/m) || [])[1] ?? null;
  return {
    text,
    frontmatter,
    body,
    status,
    acLines,
    acTotal: acLines.length,
    acChecked: acLines.filter((l) => /^- \[[xX]\]/.test(l)).length,
    dodChecked: (dodSection.match(/^- \[[xX]\]/gm) || []).length,
    hasEvidenceSectionBefore: priorBody === undefined ? null : /^## Evidence\b/m.test(priorBody),
    hasEvidenceSection: /^## Evidence\b/m.test(body),
    bodyGrew: priorBody === undefined ? null : body.length > priorBody.length,
  };
}

/** The full markdown of a task BEFORE a run, so a later `readTask({priorBody})` can compare. */
export function snapshotTask(file) {
  const text = fs.readFileSync(file, "utf8");
  const fm = text.match(/^---\n([\s\S]*?)\n---\n?/);
  return { text, body: fm ? text.slice(fm[0].length) : text };
}

/** A one-block, copy-pasteable reading for evidence records / failure messages. */
export function describeTask(file) {
  const r = readTask(file);
  return `${path.basename(file)}: status=${r.status} ac=${r.acChecked}/${r.acTotal} checked`;
}
