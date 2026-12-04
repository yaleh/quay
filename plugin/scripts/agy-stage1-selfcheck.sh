#!/usr/bin/env bash
# agy-stage1-selfcheck.sh — DIR-121 Stage-1 analogue for the Google Antigravity CLI (`agy`):
# "can an INSTALLED agy, launched from a NESTED project directory, discover quay's canonical
# operator skill AND bring up the existing provider-neutral quay MCP server?"
# (gap-agy-cli-quay-mcp-stage1, AC3/AC4/AC5.)
#
# ── WHAT THIS PROVES, AND WHAT IT DELIBERATELY DOES NOT ───────────────────────────────────────────
# The stage-1 deliverable is measured, not asserted. This check wires the four mechanical readings
# that together mean "agy really did it":
#   1. STATIC packaging shape    — plugin/agy/ is an agy plugin (manifest + MCP config) whose skill
#      entry is a SYMLINK into plugin/skills (one policy, no second copy) and whose MCP declaration
#      names the SAME server as plugin/.mcp.json (no second server definition).
#   2. `agy plugin validate --strict` — the installed validator's own verdict (strict = warnings fail).
#   3. a REAL install            — staged with the shared-skill symlink DEREFERENCED, because
#      `agy plugin install` refuses any symlink that escapes the plugin root (measured, 1.5.22);
#      the `~` prefix in the tracked MCP config is expanded in the INSTALLED copy only (agy does not
#      expand `~` in `args`, and a tracked file must not pin one machine's $HOME).
#   4. a REAL session            — `agy` is launched from a nested directory and must leave behind its
#      OWN record of the MCP handshake: `~/.gemini/antigravity-cli/mcp/<server>/<tool>.json`, one file
#      per tool it listed. That is a direct reading (agy writes it only after a successful connect +
#      tools/list), so a server that fails to initialize cannot pass as "configured".
#
# ⛔ Deliberately OUT of scope (Stage 1): resident sessions, ACP, dispatch, automated lifecycle
#    authority, model/reasoning/sandbox/approval defaults, and any agy/x provider branch in Core
#    (the last one is asserted below — Core must stay host-agnostic).
#
# Exit: 0 = every check passed · 1 = a check failed · 3 = could not evaluate (agy §stable dist absent)
#
# Usage: bash plugin/scripts/agy-stage1-selfcheck.sh [--json] [--no-install] [--no-register]
#        [--keep-installed] [--unregister] [--timeout <seconds>] [--agy <path>]

if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"
  if [ -f "$_gap_help_lib" ]; then . "$_gap_help_lib"; tool_help "$0"; else echo "用法: bash $(basename "$0") [参数…]"; fi
  exit 0
fi
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd -P)"
PLUGIN_AGY="$REPO_ROOT/plugin/agy"
SKILL_LINK="$PLUGIN_AGY/skills/quay-task-operator"
CANONICAL_SKILL="$REPO_ROOT/plugin/skills/quay-task-operator"
STABLE_DIST="${HOME}/.local/share/quay/quay.js"
AGY="${AGY_BIN:-agy}"
NESTED="$REPO_ROOT/packages/quay/src"
[ -d "$NESTED" ] || NESTED="$REPO_ROOT"

# Coexist with agy's own name for dev/prod side by side; the plugin name is the install identity.
PLUGIN_NAME="quay"
TIMEOUT_SEC=180
JSON=0
DO_INSTALL=1
DO_REGISTER=1
KEEP_INSTALLED=0
UNREGISTER=0
while [ $# -gt 0 ]; do
  case "$1" in
    --json) JSON=1; shift ;;
    --no-install) DO_INSTALL=0; shift ;;
    --no-register) DO_REGISTER=0; shift ;;
    --keep-installed) KEEP_INSTALLED=1; shift ;;
    --unregister) UNREGISTER=1; shift ;;
    --timeout) TIMEOUT_SEC="$2"; shift 2 ;;
    --agy) AGY="$2"; shift 2 ;;
    *) echo "agy-stage1-selfcheck: unknown argument: $1" >&2; exit 2 ;;
  esac
done

RESULT_STATE="pass"
FAILURES=()
NOTES=()
pass() { printf 'PASS: %s\n' "$*"; }
bad() { printf 'FAIL: %s\n' "$*"; RESULT_STATE="fail"; FAILURES+=("$*"); }
skip() { printf 'SKIP: %s\n' "$*"; NOTES+=("$*"); }
note() { printf 'note: %s\n' "$*"; NOTES+=("$*"); }

echo "=== agy-stage1-selfcheck (repo root: $REPO_ROOT) ==="

# ── 0. the client on PATH (its ABSENCE is recorded, not fatal-by-omission: the static packaging
#      checks below still run and report, so a broken package never hides behind "agy missing").
AGY_VERSION="$("$AGY" --version 2>/dev/null | head -1 | tr -d '[:space:]')"
AGY_AVAILABLE=1
if [ -z "$AGY_VERSION" ]; then
  AGY_AVAILABLE=0
  skip "agy not installed at '${AGY}' — the live checks will be reported as NOT-EVALUATED"
else
  note "installed agy: $AGY_VERSION ($(command -v "$AGY" 2>/dev/null || echo "$AGY"))"
fi

# ── 1. static packaging shape ───────────────────────────────────────────────────────────────────
for f in plugin.json mcp_config.json; do
  if [ -s "$PLUGIN_AGY/$f" ]; then pass "plugin/agy/$f present"; else bad "plugin/agy/$f missing or empty"; fi
done

MANIFEST_SHAPE="$(node -e '
const fs = require("fs");
const p = process.argv[1];
try {
  const m = JSON.parse(fs.readFileSync(p, "utf8"));
  const ok = typeof m.name === "string" && m.name.length > 0 && typeof m.version === "string";
  process.stdout.write(ok ? "ok" : "bad");
} catch { process.stdout.write("bad"); }
' "$PLUGIN_AGY/plugin.json" 2>/dev/null)"
if [ "$MANIFEST_SHAPE" = "ok" ]; then pass "plugin.json carries name + version (agy strict mode requires a version)"; else bad "plugin.json missing name/version"; fi

MCP_SHAPE="$(node -e '
const fs = require("fs");
// agy accepts // and /* */ comments in mcp_config.json; strip them before parsing.
const raw = fs.readFileSync(process.argv[1], "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
try {
  const doc = JSON.parse(raw);
  const s = doc.mcpServers && doc.mcpServers.quay;
  if (!s || typeof s.command !== "string" || !Array.isArray(s.args)) { process.stdout.write("bad"); process.exit(0); }
  const args = s.args.map(String);
  const stable = args.some((a) => a.includes(".local/share/quay/"));
  const mcp = args.includes("mcp");
  process.stdout.write(stable && mcp ? "ok" : stable ? "no-mcp" : "no-stable");
} catch { process.stdout.write("bad"); }
' "$PLUGIN_AGY/mcp_config.json" 2>/dev/null)"
case "$MCP_SHAPE" in
  ok) pass "mcp_config.json declares mcpServers.quay -> the STABLE dist (~/.local/share/quay/...) with the mcp subcommand" ;;
  bad) bad "mcp_config.json does not declare a usable mcpServers.quay entry" ;;
  *) bad "mcp_config.json quay entry is malformed ($MCP_SHAPE)" ;;
esac

# One policy, not two: the packaged skill MUST be a symlink into the canonical skills dir.
if [ -L "$SKILL_LINK" ]; then
  TARGET="$(readlink "$SKILL_LINK")"
  if [ -f "$SKILL_LINK/SKILL.md" ]; then
    pass "plugin/agy/skills/quay-task-operator is a symlink (-> $TARGET) resolving to the canonical skill (no policy copy)"
    if [ "$(readlink -f "$SKILL_LINK")" = "$(readlink -f "$CANONICAL_SKILL")" ]; then
      pass "packaged skill resolves to plugin/skills/quay-task-operator (single source)"
    else
      bad "packaged skill resolves to $(readlink -f "$SKILL_LINK"), not the canonical plugin/skills path"
    fi
  else
    bad "packaged skill symlink does not resolve to a directory containing SKILL.md"
  fi
else
  bad "plugin/agy/skills/quay-task-operator is not a symlink — a real file here is a SECOND policy copy"
fi
if grep -rlsq --include=SKILL.md "PROHIBITED-AUTONOMOUS-ACTIONS" "$PLUGIN_AGY/skills/" 2>/dev/null | grep -vq "/$PLUGIN_NAME/skills/quay-task-operator/SKILL.md"; then
  bad "a second copy of the operator policy lives under plugin/agy/skills/"
else
  pass "no second operator-policy copy under plugin/agy/skills/"
fi

# Core must stay host-agnostic: no agy/antigravity branch in the product packages.
CORE_HOST_HITS="$(node --experimental-strip-types -e '
import fs from "node:fs";
import path from "node:path";
const { codeOnlyText } = await import(process.argv[1]);
const roots = process.argv.slice(2, 4).map((p) => path.resolve(p));
const hits = [];
const walk = (dir) => {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".git") walk(p); continue; }
    if (!/\.(ts|js|mjs|cjs)$/.test(e.name)) continue;
    const code = codeOnlyText(fs.readFileSync(p, "utf8"));
    if (/\b(agy|antigravity)\b/i.test(code)) hits.push(path.relative(roots[0], p));
  }
};
for (const r of roots) walk(r);
process.stdout.write(hits.join("\n"));
' "$SCRIPT_DIR/source-text-lib.ts" "$REPO_ROOT/packages/quay/src" "$REPO_ROOT/packages/quay-native/src" 2>/dev/null)"
if [ -z "$CORE_HOST_HITS" ]; then
  pass "Core (packages/quay/src, packages/quay-native/src) carries no agy/host branch"
else
  bad "Core carries agy/host branches: $(echo "$CORE_HOST_HITS" | tr '\n' ' ')"
fi

# ── 2. everything below needs the INSTALLED client. No client ⇒ NOT-EVALUATED (exit 3) — never a
#      pass, and never a fail that pretends the package was judged by a validator that never ran.
if [ "$AGY_AVAILABLE" -eq 0 ]; then
  for f in "${FAILURES[@]:-}"; do [ -n "$f" ] && printf 'FAILED: %s\n' "$f"; done
  if [ "$RESULT_STATE" = "fail" ]; then
    echo "=== RESULT: FAIL (static packaging) — agy missing, so no client-side check ran ==="
    exit 1
  fi
  echo "=== RESULT: NOT-EVALUATED (agy not installed at '${AGY}'; static packaging is green) ==="
  exit 3
fi

# ── 3. the installed validator, in strict mode ──────────────────────────────────────────────────
VALIDATE_JSON="$("$AGY" plugin validate --strict --json "$PLUGIN_AGY" 2>/dev/null)"
VALIDATE_EXIT=$?
if [ $VALIDATE_EXIT -eq 0 ]; then
  pass "agy plugin validate --strict plugin/agy exited 0"
else
  bad "agy plugin validate --strict plugin/agy exited $VALIDATE_EXIT: $(printf '%s' "$VALIDATE_JSON" | head -c 400)"
fi
COUNTS="$(printf '%s' "$VALIDATE_JSON" | node -e '
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
  try { const j = JSON.parse(s); const c = j.components || {}; process.stdout.write(`skills=${c.skills ?? 0} mcpServers=${c.mcpServers ?? 0}`); }
  catch { process.stdout.write("skills=0 mcpServers=0"); }
});
' 2>/dev/null)"
note "validator components: $COUNTS"
case "$COUNTS" in
  "skills=0"*) bad "the validator sees no skill in the package" ;;
  *"mcpServers=0"*) bad "the validator sees no MCP server in the package" ;;
  *) pass "the validator sees the shared skill and the MCP server ($COUNTS)" ;;
esac

# ── 4. real install (staged: symlink dereferenced, ~ expanded in the INSTALLED copy only) ───────
STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/agy-stage1-plugin-XXXXXX")"
cleanup() {
  if [ "${KEEP_INSTALLED}" -eq 0 ] && [ "${DO_INSTALL}" -eq 1 ]; then
    "$AGY" plugin uninstall "$PLUGIN_NAME" >/dev/null 2>&1 || true
  fi
  rm -rf "$STAGE_DIR"
}
trap cleanup EXIT

if [ "$DO_INSTALL" -eq 1 ]; then
  if cp -RL "$PLUGIN_AGY/." "$STAGE_DIR/" 2>/dev/null; then
    pass "staged the package with the shared-skill symlink dereferenced (agy install refuses escaping symlinks)"
  else
    bad "could not stage plugin/agy into $STAGE_DIR"
  fi
  # agy does NOT expand `~` in args (node is spawned directly) — expand it in the INSTALL copy.
  sed -i "s#\"~/.local/share/quay/#\"${HOME}/.local/share/quay/#g" "$STAGE_DIR/mcp_config.json"
  if grep -q "\"${HOME}/.local/share/quay/" "$STAGE_DIR/mcp_config.json"; then
    pass "expanded ~ -> \$HOME in the installed MCP config (per-machine; the tracked file stays portable)"
  else
    bad "could not expand the stable-dist path in the staged MCP config"
  fi
  INSTALL_OUT="$("$AGY" plugin install "$STAGE_DIR" 2>&1)"
  if [ $? -eq 0 ]; then
    pass "agy plugin install succeeded: $(printf '%s' "$INSTALL_OUT" | tr '\n' ' ' | sed 's/  */ /g' | head -c 200)"
  else
    bad "agy plugin install failed: $(printf '%s' "$INSTALL_OUT" | head -c 400)"
  fi
else
  skip "--no-install: the package was validated but not installed"
fi

# ── 5. the runtime the session will use: the STABLE dist, registered at USER level ──────────────
# Measured (agy 1.5.22): a USER-level server is spawned with the SESSION cwd, a PLUGIN-level server
# with the INSTALLED PLUGIN DIRECTORY. Only the user-level one can see `.quay/config.yml`, so the
# stage-1 runtime registration is user-level; the plugin carries the declaration for installability.
if [ ! -s "$STABLE_DIST" ]; then
  echo "=== RESULT: NOT-EVALUATED (no stable dist at ${STABLE_DIST}; run: bash plugin/scripts/codex-mcp-sync.sh --install-only) ==="
  exit 3
fi
if [ "$DO_REGISTER" -eq 1 ]; then
  if "$AGY" mcp list 2>/dev/null | grep -Eq "^${PLUGIN_NAME}[[:space:]]"; then
    pass "user-level MCP server '$PLUGIN_NAME' is registered (cwd = session dir, measured)"
  else
    ADD_OUT="$("$AGY" mcp add "$PLUGIN_NAME" node "$STABLE_DIST" mcp 2>&1)"
    if [ $? -eq 0 ]; then pass "registered the user-level MCP server: $(printf '%s' "$ADD_OUT" | head -c 160)"; else bad "agy mcp add failed: $ADD_OUT"; fi
  fi
else
  skip "--no-register: the user-level MCP server was not registered"
fi
if [ "$UNREGISTER" -eq 1 ]; then
  "$AGY" mcp remove "$PLUGIN_NAME" >/dev/null 2>&1 && note "removed the user-level '$PLUGIN_NAME' registration (--unregister)"
fi

# ── 6. REAL session from a NESTED directory: agy must leave its own MCP connect record ──────────
TOOLS_ROOT="${HOME}/.gemini/antigravity-cli/mcp"
USER_TOOLS="$TOOLS_ROOT/$PLUGIN_NAME"
PLUGIN_TOOLS="$TOOLS_ROOT/${PLUGIN_NAME}_${PLUGIN_NAME}"
rm -rf "$USER_TOOLS" "$PLUGIN_TOOLS"

if [ "$DO_REGISTER" -eq 1 ]; then
  echo "--- running agy from nested cwd: $NESTED ---"
  RUN_OUT="$(cd "$NESTED" && timeout "$TIMEOUT_SEC" "$AGY" --output-format stream-json --print-timeout "$((TIMEOUT_SEC / 2))s" -p='Reply with: ok' 2>&1)"
  RUN_EXIT=$?
  SESSION_CWD="$(printf '%s' "$RUN_OUT" | node -e '
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
  for (const line of s.split("\n")) { if (!line.trim()) continue; try { const e = JSON.parse(line); if (e.event === "init" && e.init && e.init.cwd) { process.stdout.write(String(e.init.cwd)); return; } } catch {} }
});
' 2>/dev/null)"
  if [ "$RUN_EXIT" -eq 0 ]; then pass "agy session completed (exit 0)"; else bad "agy session exited $RUN_EXIT"; fi
  if [ "$(readlink -f "$SESSION_CWD" 2>/dev/null)" = "$(readlink -f "$NESTED")" ]; then
    pass "agy reported the nested session cwd: $SESSION_CWD"
  else
    bad "agy reported session cwd '${SESSION_CWD}', expected $NESTED"
  fi

  USER_TOOL_COUNT="$(ls "$USER_TOOLS"/*.json 2>/dev/null | wc -l | tr -d ' ')"
  if [ "${USER_TOOL_COUNT:-0}" -gt 0 ]; then
    pass "agy connected to the user-level '$PLUGIN_NAME' server from the nested cwd and listed $USER_TOOL_COUNT tool(s)"
  else
    bad "agy left no tool schemas for '$PLUGIN_NAME' — the MCP server did not initialize in this session"
  fi
  if [ "$DO_INSTALL" -eq 1 ]; then
    PLUGIN_TOOL_COUNT="$(ls "$PLUGIN_TOOLS"/*.json 2>/dev/null | wc -l | tr -d ' ')"
    if [ "${PLUGIN_TOOL_COUNT:-0}" -gt 0 ]; then
      pass "the INSTALLED package also spawned its own server ('$PLUGIN_NAME\_$PLUGIN_NAME', $PLUGIN_TOOL_COUNT tool(s)) — the package is live, not merely valid"
      note "plugin-scoped servers run with the plugin directory as cwd (measured), so they see the bootstrap tools only — the workspace-aware path is the user-level registration above"
    else
      bad "the installed package's server (${PLUGIN_NAME}_${PLUGIN_NAME}) left no tool schemas — the package did not connect"
    fi
  fi
else
  skip "--no-register: no live session was run"
fi

# ── 7. the exact command a reader must be able to reproduce (AC5) ───────────────────────────────
note "reproduce with: bash plugin/scripts/agy-stage1-selfcheck.sh"
note "focused tests: node --test plugin/test/agy-stage1-adapter.test.mjs"

if [ "$JSON" -eq 1 ]; then
  node -e '
const payload = { agyVersion: process.argv[1], result: process.argv[2], failures: process.argv.slice(3) };
process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
' "$AGY_VERSION" "$RESULT_STATE" "${FAILURES[@]:-}"
fi

if [ "$RESULT_STATE" = "pass" ]; then
  echo "=== RESULT: PASS (agy $AGY_VERSION) ==="
  exit 0
fi
echo "=== RESULT: FAIL (agy $AGY_VERSION) ==="
exit 1
